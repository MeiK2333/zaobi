//! Long-lived ECH session: one shared `cloudflare-ech.com` config and one
//! Cloudflare DoH-over-ECH resolver with short-TTL in-memory DNS caching.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::dns::{Addrs, Name, Resolve, Resolving};

use crate::error::{NativeError, Result};

use super::bootstrap::{self, EchConfig as DohEchConfig, ResolvedBootstrap};
use super::doh::CloudflareDoh;
use super::tls;

const REQWEST_ALPN: &[&[u8]] = &[b"h2", b"http/1.1"];
const DNS_CACHE_TTL: Duration = Duration::from_secs(60);
const DNS_CACHE_MAX_ENTRIES: usize = 256;

/// The bootstrap DoH endpoint is only consulted while constructing this
/// session. All target resolution afterwards goes through Cloudflare DoH.
pub(crate) struct EchSession {
    config: DohEchConfig,
    doh: CloudflareDoh,
}

impl EchSession {
    pub(crate) async fn from_resolved_bootstrap(bootstrap: &ResolvedBootstrap) -> Result<Self> {
        let config = bootstrap::query_ech_config_resolved(bootstrap).await?;
        Self::from_config(config)
    }

    pub(crate) async fn bootstrap(bootstrap_doh: &str) -> Result<Self> {
        let config = bootstrap::query_ech_config(bootstrap_doh).await?;
        Self::from_config(config)
    }

    fn from_config(config: DohEchConfig) -> Result<Self> {
        let ech_tls = Arc::new(tls::build_ech_tls_config_with_alpn(
            &config.ech_config_list,
            REQWEST_ALPN,
        )?);
        let doh = CloudflareDoh::new(ech_tls)?;
        Ok(Self { config, doh })
    }

    pub(crate) async fn resolve(&self, domain: &str) -> Result<Vec<IpAddr>> {
        let domain = validate_domain(domain)?;
        self.doh.resolve(domain).await
    }

    pub(crate) fn reqwest_ech_tls(&self) -> Result<rustls::ClientConfig> {
        tls::build_ech_tls_config_with_alpn(&self.config.ech_config_list, REQWEST_ALPN)
    }

    pub(crate) fn reqwest_plain_tls(&self) -> Result<rustls::ClientConfig> {
        tls::build_plain_tls_config_with_alpn(REQWEST_ALPN)
    }

    pub(crate) fn reqwest_no_sni_tls(&self) -> Result<rustls::ClientConfig> {
        tls::build_no_sni_tls_config_with_alpn(REQWEST_ALPN)
    }

    pub(crate) fn resolver(self: &Arc<Self>) -> Arc<CloudflareResolver> {
        Arc::new(CloudflareResolver::new(self.clone()))
    }

    pub(crate) fn config_domain(&self) -> &str {
        &self.config.domain
    }

    pub(crate) fn bootstrap_doh(&self) -> &str {
        &self.config.doh_endpoint
    }
}

/// `reqwest::dns::Resolve` adapter over [`EchSession::resolve`] with a 60s
/// in-memory cache so CF CIDR classification and the subsequent `reqwest`
/// dial share the same DoH answer without a duplicate lookup.
pub(crate) struct CloudflareResolver {
    session: Arc<EchSession>,
    cache: Arc<Mutex<HashMap<String, CachedAddresses>>>,
}

struct CachedAddresses {
    ips: Vec<IpAddr>,
    expires_at: Instant,
}

impl CachedAddresses {
    fn is_fresh(&self, now: Instant) -> bool {
        now < self.expires_at
    }
}

impl CloudflareResolver {
    fn new(session: Arc<EchSession>) -> Self {
        Self {
            session,
            cache: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Resolve a domain (or parse an IP literal) using the shared 60s cache.
    pub(crate) async fn resolve_ips(&self, host: &str) -> Result<Vec<IpAddr>> {
        if let Ok(ip) = host.parse::<IpAddr>() {
            return Ok(vec![ip]);
        }

        let key = Self::cache_key(host);
        if let Some(ips) = self.cached(&key) {
            return Ok(ips);
        }

        let ips = self.session.resolve(host).await?;
        Self::store(&self.cache, key, ips.clone());
        Ok(ips)
    }

    fn address_list(ips: Vec<IpAddr>) -> Addrs {
        Box::new(ips.into_iter().map(|ip| SocketAddr::new(ip, 0)))
    }

    fn cache_key(domain: &str) -> String {
        domain.trim_end_matches('.').to_ascii_lowercase()
    }

    fn cached(&self, domain: &str) -> Option<Vec<IpAddr>> {
        let cache = self.cache.lock().ok()?;
        let entry = cache.get(domain)?;
        entry.is_fresh(Instant::now()).then(|| entry.ips.clone())
    }

    fn store(cache: &Mutex<HashMap<String, CachedAddresses>>, domain: String, ips: Vec<IpAddr>) {
        let Ok(mut cache) = cache.lock() else {
            return;
        };

        if cache.len() >= DNS_CACHE_MAX_ENTRIES {
            cache.clear();
        }

        cache.insert(
            domain,
            CachedAddresses {
                ips,
                expires_at: Instant::now() + DNS_CACHE_TTL,
            },
        );
    }
}

impl Resolve for CloudflareResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let domain = name.as_str().to_owned();
        let key = Self::cache_key(&domain);

        if let Some(ips) = self.cached(&key) {
            return Box::pin(async move { Ok(Self::address_list(ips)) });
        }

        let session = self.session.clone();
        let cache = self.cache.clone();

        Box::pin(async move {
            let ips = session
                .resolve(&domain)
                .await
                .map_err(|error| -> Box<dyn std::error::Error + Send + Sync> { Box::new(error) })?;
            Self::store(&cache, key, ips.clone());
            Ok(Self::address_list(ips))
        })
    }
}

fn validate_domain(domain: &str) -> Result<&str> {
    let domain = domain.trim().trim_end_matches('.');
    if domain.is_empty() || domain.parse::<IpAddr>().is_ok() {
        return Err(NativeError::InvalidInput {
            field: "domain",
            reason: "must be a DNS name, not an IP address".into(),
        });
    }
    Ok(domain)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_resolved_addresses_to_port_zero() {
        let addresses: Vec<SocketAddr> =
            CloudflareResolver::address_list(vec![IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)])
                .collect();
        assert_eq!(
            addresses,
            vec![SocketAddr::new(
                IpAddr::V4(std::net::Ipv4Addr::LOCALHOST),
                0
            )]
        );
    }

    #[test]
    fn normalizes_dns_cache_keys() {
        assert_eq!(CloudflareResolver::cache_key("Example.COM."), "example.com");
    }

    #[test]
    fn session_and_resolver_are_send_and_sync() {
        fn assert_send_sync<T: Send + Sync>() {}
        assert_send_sync::<EchSession>();
        assert_send_sync::<CloudflareResolver>();
    }
}
