//! Bootstrap ECH configuration from a caller-supplied DoH endpoint.
//!
//! AliDNS/360 are only used here: query `cloudflare-ech.com`'s HTTPS RR and
//! extract the shared ECHConfigList. Target domains are never resolved through
//! this module.

use std::net::IpAddr;
use std::sync::Arc;
use std::time::Duration;

use hickory_resolver::Resolver;
use hickory_resolver::config::{
    ConnectionConfig, NameServerConfig, ResolverConfig, ResolverOpts, ServerOrderingStrategy,
};
use hickory_resolver::net::runtime::TokioRuntimeProvider;
use hickory_resolver::proto::rr::{
    RData, Record, RecordType,
    rdata::svcb::{SvcParamKey, SvcParamValue},
};
use url::{Host, Url};

use crate::error::{NativeError, Result};

/// The HTTPS RRSet that publishes the ECHConfigList used when ECH is enabled.
pub(crate) const ECH_DOMAIN: &str = "cloudflare-ech.com";
const DEFAULT_DOH_PATH: &str = "/dns-query";
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(10);

/// One HTTPS record returned by the bootstrap DoH endpoint.
#[derive(Debug, Clone)]
pub(crate) struct HttpsRecord {
    pub priority: u16,
    #[allow(dead_code)]
    pub target: String,
    pub ech_config_list: Option<String>,
}

/// ECH configuration of [`ECH_DOMAIN`] as published over DoH.
#[derive(Debug, Clone)]
pub(crate) struct EchConfig {
    pub doh_endpoint: String,
    pub domain: String,
    pub ech_config_list: String,
    #[allow(dead_code)]
    pub records: Vec<HttpsRecord>,
}

/// Parsed and resolved bootstrap DoH endpoint ready for querying.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ResolvedBootstrap {
    pub url: String,
    pub host: String,
    pub port: u16,
    pub path: String,
    pub ips: Vec<IpAddr>,
}

/// Parse and resolve a bootstrap DoH endpoint to reachable IP addresses.
pub(crate) async fn connect_bootstrap(doh_endpoint: &str) -> Result<ResolvedBootstrap> {
    let endpoint = DohEndpoint::parse(doh_endpoint)?;
    let ips = endpoint.resolve().await?;
    Ok(ResolvedBootstrap {
        url: endpoint.url,
        host: endpoint.host,
        port: endpoint.port,
        path: endpoint.path,
        ips,
    })
}

/// Query `cloudflare-ech.com`'s HTTPS RR through an already-resolved bootstrap DoH endpoint.
pub(crate) async fn query_ech_config_resolved(bootstrap: &ResolvedBootstrap) -> Result<EchConfig> {
    let config = resolver_config_for(
        &bootstrap.host,
        bootstrap.port,
        &bootstrap.path,
        &bootstrap.ips,
    );
    query_with_config(ECH_DOMAIN, &bootstrap.url, config).await
}

/// Convenience helper that parses, resolves, and queries a bootstrap DoH endpoint in one step.
pub(crate) async fn query_ech_config(doh_endpoint: &str) -> Result<EchConfig> {
    let resolved = connect_bootstrap(doh_endpoint).await?;
    query_ech_config_resolved(&resolved).await
}

/// Decode the base64 `ech` SvcParam into the wire-format ECHConfigList that
/// rustls expects, including its two-byte list-length prefix.
pub(crate) fn decode_ech_config_list(base64: &str) -> Result<Vec<u8>> {
    data_encoding::BASE64
        .decode(base64.as_bytes())
        .map_err(|error| NativeError::Unexpected(format!("invalid ECHConfigList base64: {error}")))
}

fn resolver_config_for(host: &str, port: u16, path: &str, ips: &[IpAddr]) -> ResolverConfig {
    let name_servers = ips
        .iter()
        .map(|&ip| {
            let mut connection = ConnectionConfig::https(Arc::from(host), Some(Arc::from(path)));
            connection.port = port;
            NameServerConfig::new(ip, true, vec![connection])
        })
        .collect();

    ResolverConfig::from_name_servers(name_servers)
}

fn fqdn(domain: &str) -> String {
    if domain.ends_with('.') {
        domain.to_owned()
    } else {
        format!("{domain}.")
    }
}

fn resolver_options() -> ResolverOpts {
    let mut options = ResolverOpts::default();
    options.timeout = LOOKUP_TIMEOUT;
    options.attempts = 1;
    options.server_ordering_strategy = ServerOrderingStrategy::UserProvidedOrder;
    options.num_concurrent_reqs = 1;
    options
}

fn build_resolver(config: ResolverConfig) -> Result<Resolver<TokioRuntimeProvider>> {
    Resolver::builder_with_config(config, TokioRuntimeProvider::default())
        .with_options(resolver_options())
        .build()
        .map_err(|error| {
            NativeError::Unexpected(format!("failed to build the DoH resolver: {error}"))
        })
}

async fn query_with_config(
    domain: &str,
    endpoint_url: &str,
    config: ResolverConfig,
) -> Result<EchConfig> {
    let resolver = build_resolver(config)?;

    let lookup = resolver
        .lookup(fqdn(domain), RecordType::HTTPS)
        .await
        .map_err(|error| {
            if error.is_nx_domain() || error.is_no_records_found() {
                NativeError::NotFound {
                    resource: format!("HTTPS record for {domain}"),
                }
            } else {
                NativeError::Network {
                    url: endpoint_url.to_owned(),
                    reason: error.to_string(),
                }
            }
        })?;

    let mut records: Vec<HttpsRecord> = lookup.answers().iter().filter_map(https_record).collect();
    records.sort_by_key(|record| record.priority);

    let ech_config_list = records
        .iter()
        .find_map(|record| record.ech_config_list.clone())
        .ok_or_else(|| NativeError::NotFound {
            resource: format!("ech SvcParam for {domain}"),
        })?;

    Ok(EchConfig {
        doh_endpoint: endpoint_url.to_owned(),
        domain: domain.to_owned(),
        ech_config_list,
        records,
    })
}

fn https_record(record: &Record) -> Option<HttpsRecord> {
    let RData::HTTPS(https) = &record.data else {
        return None;
    };

    let svc = &https.0;
    let ech_config_list = svc.svc_params.iter().find_map(|(key, value)| {
        if *key != SvcParamKey::EchConfigList {
            return None;
        }
        let SvcParamValue::EchConfigList(config) = value else {
            return None;
        };
        Some(data_encoding::BASE64.encode(&config.0))
    });

    Some(HttpsRecord {
        priority: svc.svc_priority,
        target: svc.target_name.to_string(),
        ech_config_list,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct DohEndpoint {
    url: String,
    host: String,
    port: u16,
    path: String,
}

impl DohEndpoint {
    fn parse(raw: &str) -> Result<Self> {
        let url = Url::parse(raw.trim())
            .map_err(|_| invalid_endpoint("must be an absolute https URL"))?;

        if url.scheme() != "https" {
            return Err(invalid_endpoint("scheme must be https"));
        }
        if !url.username().is_empty() || url.password().is_some() {
            return Err(invalid_endpoint("must not include credentials"));
        }
        if url.query().is_some() {
            return Err(invalid_endpoint("must not include a query string"));
        }
        if url.fragment().is_some() {
            return Err(invalid_endpoint("must not include a fragment"));
        }

        let host = match url.host() {
            Some(Host::Ipv4(ip)) => ip.to_string(),
            Some(Host::Ipv6(_)) => {
                return Err(invalid_endpoint(
                    "IPv6 literal endpoints are not supported; use a hostname",
                ));
            }
            Some(Host::Domain(domain)) => domain.to_owned(),
            None => return Err(invalid_endpoint("host must not be empty")),
        };
        let path = match url.path() {
            "" | "/" => DEFAULT_DOH_PATH.to_owned(),
            path => path.to_owned(),
        };
        let port = url.port_or_known_default().unwrap_or(443);

        Ok(Self {
            url: url.to_string(),
            host,
            port,
            path,
        })
    }

    async fn resolve(&self) -> Result<Vec<IpAddr>> {
        if let Ok(ip) = self.host.parse::<IpAddr>() {
            return Ok(vec![ip]);
        }

        let addresses = tokio::time::timeout(
            LOOKUP_TIMEOUT,
            tokio::net::lookup_host((self.host.as_str(), self.port)),
        )
        .await
        .map_err(|_| NativeError::Network {
            url: self.url.clone(),
            reason: "resolving the DoH host timed out".into(),
        })?
        .map_err(|error| NativeError::Network {
            url: self.url.clone(),
            reason: format!("could not resolve the DoH host: {error}"),
        })?;

        let mut ips: Vec<IpAddr> = addresses.map(|address| address.ip()).collect();
        ips.sort();
        ips.dedup();

        if ips.is_empty() {
            return Err(NativeError::Network {
                url: self.url.clone(),
                reason: "the DoH host resolved to no addresses".into(),
            });
        }

        Ok(ips)
    }
}

fn invalid_endpoint(reason: impl Into<String>) -> NativeError {
    NativeError::InvalidInput {
        field: "bootstrapDoh",
        reason: reason.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    use hickory_resolver::proto::rr::{
        domain::Name,
        rdata::{
            https::HTTPS,
            svcb::{EchConfigList, SVCB},
        },
    };

    #[test]
    fn parses_doh_url_and_defaults_path() {
        let ep = DohEndpoint::parse("https://dns.alidns.com/dns-query").unwrap();
        assert_eq!(ep.host, "dns.alidns.com");
        assert_eq!(ep.port, 443);
        assert_eq!(ep.path, "/dns-query");

        let bare = DohEndpoint::parse("https://1.1.1.1").unwrap();
        assert_eq!(bare.path, DEFAULT_DOH_PATH);

        let custom = DohEndpoint::parse("https://dns.google:8443/custom").unwrap();
        assert_eq!(custom.port, 8443);
        assert_eq!(custom.path, "/custom");
    }

    #[test]
    fn rejects_invalid_doh_urls() {
        for raw in [
            "http://dns.alidns.com/dns-query",
            "dns.alidns.com",
            "https://user:pass@dns.alidns.com/dns-query",
            "https://dns.alidns.com/dns-query?name=cloudflare-ech.com",
            "https://dns.alidns.com/dns-query#frag",
            "https://[2606:4700:4700::1111]/dns-query",
        ] {
            let err = DohEndpoint::parse(raw).unwrap_err();
            assert!(
                matches!(err, NativeError::InvalidInput { .. }),
                "{raw}: {err}"
            );
        }
    }

    #[test]
    fn extracts_ech_svc_param_from_https_record() {
        let target = Name::from_str("cloudflare-ech.com.").unwrap();
        let svc = SVCB::new(
            1,
            target.clone(),
            vec![(
                SvcParamKey::EchConfigList,
                SvcParamValue::EchConfigList(EchConfigList(vec![0x00, 0x03, 0xaa, 0xbb, 0xcc])),
            )],
        );
        let record = Record::from_rdata(target, 300, RData::HTTPS(HTTPS(svc)));
        let parsed = https_record(&record).unwrap();
        assert_eq!(parsed.priority, 1);
        assert_eq!(parsed.ech_config_list.as_deref(), Some("AAOqu8w="));
    }

    #[test]
    fn ignores_non_https_records() {
        let target = Name::from_str("cloudflare-ech.com.").unwrap();
        let record = Record::from_rdata(target, 300, RData::A("104.18.10.118".parse().unwrap()));
        assert!(https_record(&record).is_none());
    }
}
