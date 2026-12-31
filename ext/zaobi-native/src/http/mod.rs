//! Shared HTTP client with DoH + ECH, Cloudflare CIDR pre-routing,
//! 3-tier TLS fallback (ECH -> Plain TLS -> No-SNI TLS), and lazy ECH refresh.

mod client;

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use nsh_core::prelude::JsObject;
use reqwest::Method;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use url::Url;

use crate::ech::{
    self, CfIpRanges, CloudflareResolver, DEFAULT_BOOTSTRAP_DOHS, EchSession, EchStatus,
    ResolvedBootstrap, tls,
};
use crate::error::{NativeError, Result};

use client::{build_direct_client, build_ech_client, build_no_sni_client};

/// Refresh the shared ECH config after 1 hour.
const ECH_CONFIG_TTL: Duration = Duration::from_secs(60 * 60);
/// Wait 5 minutes before retrying a failed lazy ECH config refresh.
const ECH_REFRESH_RETRY: Duration = Duration::from_secs(5 * 60);
/// Cache per-host TLS fallback decisions for 10 minutes.
const TLS_FALLBACK_TTL: Duration = Duration::from_secs(10 * 60);
/// Default maximum concurrent in-flight HTTP requests allowed to the same site (host).
const DEFAULT_CONCURRENT_REQUESTS_PER_SITE: usize = 4;
/// Minimum allowed per-site concurrency limit.
const MIN_CONCURRENT_REQUESTS_PER_SITE: usize = 1;
/// Maximum allowed per-site concurrency limit.
const MAX_CONCURRENT_REQUESTS_PER_SITE: usize = 16;
/// Default full browser User-Agent attached when a caller does not specify one.
const DEFAULT_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/// Standard Chrome navigation headers attached to `Http.fetch` requests unless
/// overridden (case-insensitively) by the caller.
const DEFAULT_BROWSER_HEADERS: &[(&str, &str)] = &[
    ("user-agent", DEFAULT_USER_AGENT),
    (
        "accept",
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    ),
    ("accept-language", "zh-CN,zh;q=0.9,en;q=0.8"),
    (
        "sec-ch-ua",
        "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
    ),
    ("sec-ch-ua-mobile", "?0"),
    ("sec-ch-ua-platform", "\"macOS\""),
    ("sec-fetch-dest", "document"),
    ("sec-fetch-mode", "navigate"),
    ("sec-fetch-site", "none"),
    ("sec-fetch-user", "?1"),
    ("upgrade-insecure-requests", "1"),
];

/// Standard Chrome subresource headers attached to binary/image fetches unless
/// overridden (case-insensitively) by the caller.
const DEFAULT_ASSET_HEADERS: &[(&str, &str)] = &[
    ("user-agent", DEFAULT_USER_AGENT),
    (
        "accept",
        "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    ),
    ("accept-language", "zh-CN,zh;q=0.9,en;q=0.8"),
    (
        "sec-ch-ua",
        "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
    ),
    ("sec-ch-ua-mobile", "?0"),
    ("sec-ch-ua-platform", "\"macOS\""),
    ("sec-fetch-dest", "image"),
    ("sec-fetch-mode", "no-cors"),
    ("sec-fetch-site", "cross-site"),
];

fn has_header(headers: &BTreeMap<String, String>, name: &str) -> bool {
    headers.keys().any(|k| k.eq_ignore_ascii_case(name))
}

fn apply_default_headers(
    mut builder: reqwest::RequestBuilder,
    defaults: &[(&str, &str)],
    caller_headers: Option<&BTreeMap<String, String>>,
) -> reqwest::RequestBuilder {
    for &(name, value) in defaults {
        let overridden = caller_headers.is_some_and(|h| has_header(h, name));
        if !overridden {
            builder = builder.header(name, value);
        }
    }
    if let Some(headers) = caller_headers {
        for (name, value) in headers {
            builder = builder.header(name.as_str(), value.as_str());
        }
    }
    builder
}

/// Request payload passed from TSX to `Http.fetch`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct HttpFetchRequest {
    /// Target absolute URL (`http://` or `https://`).
    pub url: String,
    /// HTTP method (`"GET"`, `"POST"`, `"HEAD"`). Defaults to `"GET"`.
    pub method: Option<String>,
    /// Optional request headers.
    pub headers: Option<BTreeMap<String, String>>,
    /// Optional UTF-8 request body.
    pub body: Option<String>,
    /// Optional per-request timeout in milliseconds.
    pub timeout_ms: Option<u32>,
}

/// Response payload returned from `Http.fetch` to TSX.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct HttpFetchResponse {
    /// HTTP status code.
    pub status: u32,
    /// Final URL after any redirects.
    pub url: String,
    /// Response headers (lowercased names).
    pub headers: BTreeMap<String, String>,
    /// Response body decoded as UTF-8 text.
    pub body_text: String,
}

/// Binary response returned internally for image and asset downloads.
pub(crate) struct HttpBytesResponse {
    pub content_type: Option<String>,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NetworkMode {
    /// Strict encryption: DoH + ECH / No-SNI only, never leaks plaintext SNI.
    Ech,
    /// Basic encryption: DoH + ECH with fallback to Plain TLS and No-SNI TLS.
    Partial,
    /// Plain direct connection using system DNS and standard TLS.
    Direct,
}

impl NetworkMode {
    fn as_str(self) -> &'static str {
        match self {
            NetworkMode::Ech => "ech",
            NetworkMode::Partial => "partial",
            NetworkMode::Direct => "direct",
        }
    }

    fn parse(raw: &str) -> Result<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "ech" | "strict" => Ok(NetworkMode::Ech),
            "partial" | "basic" => Ok(NetworkMode::Partial),
            "direct" => Ok(NetworkMode::Direct),
            other => Err(NativeError::InvalidInput {
                field: "mode",
                reason: format!("unsupported network mode: {other}"),
            }),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TlsFallback {
    Plain,
    NoSni,
}

#[derive(Debug, Clone, Copy)]
struct CachedFallback {
    mode: TlsFallback,
    until: Instant,
}

struct EchRuntime {
    session: Arc<EchSession>,
    resolver: Arc<CloudflareResolver>,
    cf_cidrs: Arc<CfIpRanges>,
    ech_client: reqwest::Client,
    plain_client: reqwest::Client,
    no_sni_client: Option<reqwest::Client>,
    expires_at: SystemTime,
    refresh_after: SystemTime,
}

struct PendingStartup {
    generation: u64,
    bootstrap: Option<ResolvedBootstrap>,
    used_default_list: bool,
    session: Option<Arc<EchSession>>,
}

struct ClientState {
    mode: NetworkMode,
    ech_control_generation: u64,
    ech_generation: u64,
    pending: Option<PendingStartup>,
    ech: Option<EchRuntime>,
    direct_client: Option<reqwest::Client>,
    tls_fallback_until: HashMap<String, CachedFallback>,
}

impl Default for ClientState {
    fn default() -> Self {
        Self {
            mode: NetworkMode::Ech,
            ech_control_generation: 0,
            ech_generation: 0,
            pending: None,
            ech: None,
            direct_client: None,
            tls_fallback_until: HashMap::new(),
        }
    }
}

struct SiteLimitersState {
    limit: usize,
    semaphores: HashMap<String, Arc<Semaphore>>,
}

/// Process-wide HTTP & ECH runtime manager.
pub(crate) struct HttpClient {
    state: Mutex<ClientState>,
    refresh: tokio::sync::Mutex<()>,
    site_limiters: Mutex<SiteLimitersState>,
}

impl Default for HttpClient {
    fn default() -> Self {
        Self::with_max_concurrent_per_site(DEFAULT_CONCURRENT_REQUESTS_PER_SITE)
    }
}

impl HttpClient {
    pub(crate) fn with_max_concurrent_per_site(limit: usize) -> Self {
        let clamped = limit.clamp(
            MIN_CONCURRENT_REQUESTS_PER_SITE,
            MAX_CONCURRENT_REQUESTS_PER_SITE,
        );
        Self {
            state: Mutex::new(ClientState::default()),
            refresh: tokio::sync::Mutex::new(()),
            site_limiters: Mutex::new(SiteLimitersState {
                limit: clamped,
                semaphores: HashMap::new(),
            }),
        }
    }

    pub(crate) fn max_concurrent_per_site(&self) -> Result<u32> {
        let limiters = self
            .site_limiters
            .lock()
            .map_err(|_| NativeError::Unexpected("site limiter lock poisoned".into()))?;
        Ok(limiters.limit as u32)
    }

    pub(crate) fn set_max_concurrent_per_site(&self, limit: u32) -> Result<u32> {
        let parsed = limit as usize;
        if !(MIN_CONCURRENT_REQUESTS_PER_SITE..=MAX_CONCURRENT_REQUESTS_PER_SITE).contains(&parsed)
        {
            return Err(NativeError::InvalidInput {
                field: "limit",
                reason: format!(
                    "must be between {MIN_CONCURRENT_REQUESTS_PER_SITE} and {MAX_CONCURRENT_REQUESTS_PER_SITE}"
                ),
            });
        }
        let mut limiters = self
            .site_limiters
            .lock()
            .map_err(|_| NativeError::Unexpected("site limiter lock poisoned".into()))?;
        if limiters.limit != parsed {
            limiters.limit = parsed;
            // In-flight requests retain their existing OwnedSemaphorePermit; new requests use fresh limiters.
            limiters.semaphores.clear();
        }
        Ok(limiters.limit as u32)
    }

    async fn acquire_site_permit(&self, url: &Url) -> Result<OwnedSemaphorePermit> {
        let key = site_concurrency_key(url)?;
        let semaphore = {
            let mut limiters = self
                .site_limiters
                .lock()
                .map_err(|_| NativeError::Unexpected("site limiter lock poisoned".into()))?;
            let limit = limiters.limit;
            limiters
                .semaphores
                .entry(key)
                .or_insert_with(|| Arc::new(Semaphore::new(limit)))
                .clone()
        };
        semaphore
            .acquire_owned()
            .await
            .map_err(|_| NativeError::Unexpected("site concurrency semaphore closed".into()))
    }
    /// Stage 1: install crypto provider and open a fresh startup generation.
    pub(crate) fn ech_init(&self) -> Result<()> {
        tls::ensure_default_crypto_provider();
        let mut state = self.lock()?;
        state.ech_control_generation = state.ech_control_generation.wrapping_add(1);
        let generation = state.ech_control_generation;
        state.pending = Some(PendingStartup {
            generation,
            bootstrap: None,
            used_default_list: false,
            session: None,
        });
        Ok(())
    }

    /// Stage 2: resolve the custom or default bootstrap DoH endpoint.
    pub(crate) async fn ech_connect_bootstrap(&self, custom_doh: Option<String>) -> Result<String> {
        tls::ensure_default_crypto_provider();
        let generation = self.ensure_pending_generation()?;
        let used_default_list = custom_doh
            .as_deref()
            .is_none_or(|value| value.trim().is_empty());

        let resolved = ech::connect_bootstrap(custom_doh).await?;
        let url = resolved.url.clone();

        let mut state = self.lock()?;
        if let Some(pending) = state.pending.as_mut()
            && pending.generation == generation
        {
            pending.bootstrap = Some(resolved);
            pending.used_default_list = used_default_list;
        }
        Ok(url)
    }

    /// Stage 3: fetch `cloudflare-ech.com`'s ECH config and prepare `EchSession`.
    pub(crate) async fn ech_fetch_config(&self, bootstrap_doh: String) -> Result<()> {
        let (generation, staged_bootstrap, used_default_list) = {
            let state = self.lock()?;
            match state.pending.as_ref() {
                Some(pending) => (
                    pending.generation,
                    pending.bootstrap.clone(),
                    pending.used_default_list,
                ),
                None => (state.ech_control_generation, None, false),
            }
        };

        let session = match staged_bootstrap {
            Some(ref resolved) if resolved.url == bootstrap_doh => {
                match EchSession::from_resolved_bootstrap(resolved).await {
                    Ok(session) => session,
                    Err(first_error) if used_default_list => {
                        try_remaining_default_bootstraps(&bootstrap_doh, first_error).await?
                    }
                    Err(error) => return Err(error),
                }
            }
            _ => EchSession::bootstrap(&bootstrap_doh).await?,
        };

        let mut state = self.lock()?;
        if let Some(pending) = state.pending.as_mut()
            && pending.generation == generation
        {
            pending.session = Some(Arc::new(session));
        }
        Ok(())
    }

    /// Stage 4: verify ECH + Cloudflare DoH by fetching `api.cloudflare.com/client/v4/ips`,
    /// then activate the ECH runtime.
    pub(crate) async fn ech_verify_and_finish(&self) -> Result<EchStatus> {
        let (generation, session) = {
            let state = self.lock()?;
            let pending = state.pending.as_ref().ok_or_else(|| {
                NativeError::Unexpected("ECH startup has not been initialized".into())
            })?;
            let session = pending.session.clone().ok_or_else(|| {
                NativeError::Unexpected("ECH config has not been fetched yet".into())
            })?;
            (pending.generation, session)
        };

        let resolver = session.resolver();
        let ech_client = build_ech_client(&session, resolver.clone(), true)?;
        let plain_client = build_ech_client(&session, resolver.clone(), false)?;
        let no_sni_client = build_no_sni_client(&session, resolver.clone()).ok();

        // Stage 4 live verification + CF CIDR table fetch in one ECH request.
        let cf_cidrs = Arc::new(CfIpRanges::fetch(&ech_client).await?);

        let now = SystemTime::now();
        {
            let mut state = self.lock()?;
            if state.ech_control_generation != generation {
                return self.ech_status_from_state(&state);
            }
            if state.mode == NetworkMode::Direct {
                state.mode = NetworkMode::Ech;
            }
            state.pending = None;
            state.ech_generation = state.ech_generation.wrapping_add(1);
            state.tls_fallback_until.clear();
            state.ech = Some(EchRuntime {
                session,
                resolver,
                cf_cidrs,
                ech_client,
                plain_client,
                no_sni_client,
                expires_at: now + ECH_CONFIG_TTL,
                refresh_after: now + ECH_CONFIG_TTL,
            });
            self.ech_status_from_state(&state)
        }
    }

    /// Switch to plain direct mode (used when the user clicks "Skip" on startup).
    pub(crate) fn ech_use_direct(&self) -> Result<()> {
        tls::ensure_default_crypto_provider();
        let direct_client = build_direct_client()?;
        let mut state = self.lock()?;
        state.mode = NetworkMode::Direct;
        state.pending = None;
        state.tls_fallback_until.clear();
        state.direct_client = Some(direct_client);
        state.ech_control_generation = state.ech_control_generation.wrapping_add(1);
        Ok(())
    }

    /// Switch between `"ech"` (strict), `"partial"` (basic), and `"direct"` modes.
    ///
    /// When switching to `"ech"` or `"partial"` before ECH has been bootstrapped,
    /// `ready` in the returned status will be `false` so the caller can run the
    /// 4-stage bootstrap flow.
    pub(crate) fn ech_set_mode(&self, raw_mode: &str) -> Result<EchStatus> {
        let target = NetworkMode::parse(raw_mode)?;
        if target == NetworkMode::Direct {
            self.ech_use_direct()?;
            return self.ech_status();
        }

        let mut state = self.lock()?;
        state.mode = target;
        if target == NetworkMode::Ech {
            // Never reuse cached Plain TLS fallbacks in strict mode.
            state.tls_fallback_until.clear();
        }
        self.ech_status_from_state(&state)
    }

    /// Return current ECH / Direct runtime status.
    pub(crate) fn ech_status(&self) -> Result<EchStatus> {
        let state = self.lock()?;
        self.ech_status_from_state(&state)
    }

    /// Execute an HTTP request using the active network mode.
    pub(crate) async fn fetch(&self, req: HttpFetchRequest) -> Result<HttpFetchResponse> {
        let url = Url::parse(req.url.trim()).map_err(|_| NativeError::InvalidInput {
            field: "url",
            reason: "must be an absolute http/https URL".into(),
        })?;
        if url.scheme() != "http" && url.scheme() != "https" {
            return Err(NativeError::InvalidInput {
                field: "url",
                reason: "scheme must be http or https".into(),
            });
        }

        let method = parse_method(req.method.as_deref())?;
        let timeout = req.timeout_ms.map(|ms| Duration::from_millis(ms as u64));
        let _site_permit = self.acquire_site_permit(&url).await?;

        let response = self
            .send(&url, |client| {
                let mut builder = apply_default_headers(
                    client.request(method.clone(), url.as_str()),
                    DEFAULT_BROWSER_HEADERS,
                    req.headers.as_ref(),
                );
                if let Some(body) = &req.body {
                    builder = builder.body(body.clone());
                }
                if let Some(timeout) = timeout {
                    builder = builder.timeout(timeout);
                }
                builder
            })
            .await?;

        let status = response.status().as_u16() as u32;
        let final_url = response.url().to_string();
        let mut headers = BTreeMap::new();
        for (name, value) in response.headers() {
            if let Ok(text) = value.to_str() {
                headers
                    .entry(name.as_str().to_owned())
                    .and_modify(|existing: &mut String| {
                        existing.push_str(", ");
                        existing.push_str(text);
                    })
                    .or_insert_with(|| text.to_owned());
            }
        }
        let body_text = response
            .text()
            .await
            .map_err(|error| NativeError::Network {
                url: final_url.clone(),
                reason: error.to_string(),
            })?;

        Ok(HttpFetchResponse {
            status,
            url: final_url,
            headers,
            body_text,
        })
    }

    /// Download raw bytes using the active network mode (DoH + ECH or Direct)
    /// with optional `Referer` injection.
    pub(crate) async fn fetch_bytes(
        &self,
        raw_url: &str,
        referer: Option<&str>,
        timeout_ms: Option<u32>,
    ) -> Result<HttpBytesResponse> {
        let mut headers = BTreeMap::new();
        if let Some(value) = referer.map(str::trim).filter(|v| !v.is_empty()) {
            headers.insert("referer".to_owned(), value.to_owned());
        }
        self.fetch_bytes_with_headers(raw_url, &headers, timeout_ms)
            .await
    }

    /// Download raw bytes with arbitrary request headers via the active network mode.
    pub(crate) async fn fetch_bytes_with_headers(
        &self,
        raw_url: &str,
        headers: &BTreeMap<String, String>,
        timeout_ms: Option<u32>,
    ) -> Result<HttpBytesResponse> {
        let url = Url::parse(raw_url.trim()).map_err(|_| NativeError::InvalidInput {
            field: "url",
            reason: "must be an absolute http/https URL".into(),
        })?;
        if url.scheme() != "http" && url.scheme() != "https" {
            return Err(NativeError::InvalidInput {
                field: "url",
                reason: "scheme must be http or https".into(),
            });
        }

        let timeout = timeout_ms.map(|ms| Duration::from_millis(ms as u64));
        let _site_permit = self.acquire_site_permit(&url).await?;

        let response = self
            .send(&url, |client| {
                let mut builder = apply_default_headers(
                    client.get(url.as_str()),
                    DEFAULT_ASSET_HEADERS,
                    Some(headers),
                );
                if let Some(timeout) = timeout {
                    builder = builder.timeout(timeout);
                }
                builder
            })
            .await?;

        let status = response.status();
        let final_url = response.url().to_string();
        if !status.is_success() {
            return Err(NativeError::HttpStatus {
                url: final_url,
                status: status.as_u16(),
            });
        }

        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(|value| {
                value
                    .split(';')
                    .next()
                    .unwrap_or(value)
                    .trim()
                    .to_ascii_lowercase()
            });

        let bytes = response
            .bytes()
            .await
            .map_err(|error| NativeError::Network {
                url: final_url.clone(),
                reason: error.to_string(),
            })?
            .to_vec();

        Ok(HttpBytesResponse {
            content_type,
            bytes,
        })
    }

    async fn send<F>(&self, url: &Url, build: F) -> Result<reqwest::Response>
    where
        F: Fn(&reqwest::Client) -> reqwest::RequestBuilder,
    {
        if url.scheme() == "https" {
            self.refresh_ech_if_due().await;
        }

        let snapshot = self.snapshot_ech_clients()?;
        let Some((mode, resolver, cf_cidrs, ech_client, plain_client, no_sni_client)) = snapshot
        else {
            let direct = self.direct_client()?;
            return build(&direct)
                .send()
                .await
                .map_err(|error| NativeError::Network {
                    url: url.to_string(),
                    reason: error.to_string(),
                });
        };

        // Plain HTTP requests still use CloudflareResolver without TLS fallback.
        if url.scheme() != "https" {
            return build(&plain_client)
                .send()
                .await
                .map_err(|error| NativeError::Network {
                    url: url.to_string(),
                    reason: error.to_string(),
                });
        }

        let host = url
            .host_str()
            .ok_or_else(|| NativeError::InvalidInput {
                field: "url",
                reason: "URL must include a host".into(),
            })?
            .to_ascii_lowercase();

        // Strict encryption ("ech"): never leak plaintext SNI via plain_client.
        if mode == NetworkMode::Ech {
            let ips = resolver.resolve_ips(&host).await?;
            let is_cloudflare = cf_cidrs.any_matches(&ips);
            if is_cloudflare {
                match build(&ech_client).send().await {
                    Ok(response) => return Ok(response),
                    Err(error) if is_tls_fallback_error(&error) => {
                        if let Some(no_sni) = no_sni_client.as_ref() {
                            return self
                                .try_no_sni(&host, no_sni, &build)
                                .await
                                .map_err(|error| strict_mode_error(url, error));
                        }
                        return Err(strict_mode_error(url, error));
                    }
                    Err(error) => return Err(network_error(url, error)),
                }
            }
            if let Some(no_sni) = no_sni_client.as_ref() {
                return self
                    .try_no_sni(&host, no_sni, &build)
                    .await
                    .map_err(|error| strict_mode_error(url, error));
            }
            return Err(NativeError::StrictModeBlocked {
                url: url.to_string(),
                reason: "strict mode requires ECH or No-SNI support".into(),
            });
        }

        // Basic encryption ("partial"): DoH + ECH with 3-tier fallback to Plain TLS & No-SNI.
        // 1. Honor cached per-host TLS fallback first.
        if let Some(cached_mode) = self.tls_fallback_mode(&host)? {
            match cached_mode {
                TlsFallback::Plain => match build(&plain_client).send().await {
                    Ok(response) => return Ok(response),
                    Err(error) if is_tls_fallback_error(&error) => {
                        self.clear_tls_fallback(&host);
                        if let Some(no_sni) = no_sni_client.as_ref() {
                            return self
                                .try_no_sni(&host, no_sni, &build)
                                .await
                                .map_err(|error| network_error(url, error));
                        }
                        return Err(network_error(url, error));
                    }
                    Err(error) => return Err(network_error(url, error)),
                },
                TlsFallback::NoSni => {
                    if let Some(no_sni) = no_sni_client.as_ref() {
                        match build(no_sni).send().await {
                            Ok(response) => return Ok(response),
                            Err(error) => {
                                self.clear_tls_fallback(&host);
                                return Err(network_error(url, error));
                            }
                        }
                    }
                    self.clear_tls_fallback(&host);
                }
            }
        }

        // 2. Resolve host via Cloudflare DoH (60s cache) and classify by CF CIDR.
        let ips = resolver.resolve_ips(&host).await?;
        let is_cloudflare = cf_cidrs.any_matches(&ips);

        // 3. CF hosts attempt ECH first; non-CF hosts skip straight to plain TLS.
        if is_cloudflare {
            match build(&ech_client).send().await {
                Ok(response) => return Ok(response),
                Err(error) if is_tls_fallback_error(&error) => {}
                Err(error) => return Err(network_error(url, error)),
            }
        }

        match build(&plain_client).send().await {
            Ok(response) => {
                let _ = self.cache_tls_fallback(&host, TlsFallback::Plain);
                Ok(response)
            }
            Err(error) if is_tls_fallback_error(&error) => {
                if let Some(no_sni) = no_sni_client.as_ref() {
                    self.try_no_sni(&host, no_sni, &build)
                        .await
                        .map_err(|error| network_error(url, error))
                } else {
                    Err(network_error(url, error))
                }
            }
            Err(error) => Err(network_error(url, error)),
        }
    }

    async fn try_no_sni<F>(
        &self,
        host: &str,
        no_sni: &reqwest::Client,
        build: &F,
    ) -> std::result::Result<reqwest::Response, reqwest::Error>
    where
        F: Fn(&reqwest::Client) -> reqwest::RequestBuilder,
    {
        let response = build(no_sni).send().await?;
        let _ = self.cache_tls_fallback(host, TlsFallback::NoSni);
        Ok(response)
    }

    async fn refresh_ech_if_due(&self) {
        if !self.refresh_is_due() {
            return;
        }

        let _guard = self.refresh.lock().await;
        let Some((generation, bootstrap_doh, cf_cidrs)) = self.refresh_target() else {
            return;
        };

        let session = match EchSession::bootstrap(&bootstrap_doh).await {
            Ok(session) => Arc::new(session),
            Err(_) => {
                self.postpone_refresh(generation);
                return;
            }
        };

        if self
            .install_refreshed_ech(generation, session, cf_cidrs)
            .is_err()
        {
            self.postpone_refresh(generation);
        }
    }

    fn refresh_is_due(&self) -> bool {
        let Ok(state) = self.lock() else {
            return false;
        };
        state
            .ech
            .as_ref()
            .is_some_and(|runtime| runtime.refresh_after <= SystemTime::now())
    }

    fn refresh_target(&self) -> Option<(u64, String, Arc<CfIpRanges>)> {
        let state = self.lock().ok()?;
        let runtime = state.ech.as_ref()?;
        if runtime.refresh_after > SystemTime::now() {
            return None;
        }
        Some((
            state.ech_generation,
            runtime.session.bootstrap_doh().to_owned(),
            runtime.cf_cidrs.clone(),
        ))
    }

    fn install_refreshed_ech(
        &self,
        generation: u64,
        session: Arc<EchSession>,
        cf_cidrs: Arc<CfIpRanges>,
    ) -> Result<()> {
        let resolver = session.resolver();
        let ech_client = build_ech_client(&session, resolver.clone(), true)?;
        let plain_client = build_ech_client(&session, resolver.clone(), false)?;
        let no_sni_client = build_no_sni_client(&session, resolver.clone()).ok();
        let now = SystemTime::now();

        let mut state = self.lock()?;
        if state.ech_generation != generation || state.ech.is_none() {
            return Ok(());
        }

        state.ech_generation = state.ech_generation.wrapping_add(1);
        state.ech = Some(EchRuntime {
            session,
            resolver,
            cf_cidrs,
            ech_client,
            plain_client,
            no_sni_client,
            expires_at: now + ECH_CONFIG_TTL,
            refresh_after: now + ECH_CONFIG_TTL,
        });
        Ok(())
    }

    fn postpone_refresh(&self, generation: u64) {
        let Ok(mut state) = self.lock() else {
            return;
        };
        if state.ech_generation != generation {
            return;
        }
        if let Some(runtime) = state.ech.as_mut() {
            runtime.refresh_after = SystemTime::now() + ECH_REFRESH_RETRY;
        }
    }

    fn snapshot_ech_clients(
        &self,
    ) -> Result<
        Option<(
            NetworkMode,
            Arc<CloudflareResolver>,
            Arc<CfIpRanges>,
            reqwest::Client,
            reqwest::Client,
            Option<reqwest::Client>,
        )>,
    > {
        let state = self.lock()?;
        if state.mode == NetworkMode::Direct {
            return Ok(None);
        }
        let mode = state.mode;
        Ok(state.ech.as_ref().map(|runtime| {
            (
                mode,
                runtime.resolver.clone(),
                runtime.cf_cidrs.clone(),
                runtime.ech_client.clone(),
                runtime.plain_client.clone(),
                runtime.no_sni_client.clone(),
            )
        }))
    }

    fn direct_client(&self) -> Result<reqwest::Client> {
        let mut state = self.lock()?;
        if let Some(client) = state.direct_client.as_ref() {
            return Ok(client.clone());
        }
        let client = build_direct_client()?;
        state.direct_client = Some(client.clone());
        Ok(client)
    }

    fn ensure_pending_generation(&self) -> Result<u64> {
        let mut state = self.lock()?;
        if let Some(pending) = state.pending.as_ref() {
            return Ok(pending.generation);
        }
        state.ech_control_generation = state.ech_control_generation.wrapping_add(1);
        let generation = state.ech_control_generation;
        state.pending = Some(PendingStartup {
            generation,
            bootstrap: None,
            used_default_list: false,
            session: None,
        });
        Ok(generation)
    }

    fn ech_status_from_state(&self, state: &ClientState) -> Result<EchStatus> {
        match (state.mode, state.ech.as_ref()) {
            (NetworkMode::Ech | NetworkMode::Partial, Some(runtime)) => {
                let expires_at = runtime
                    .expires_at
                    .duration_since(SystemTime::UNIX_EPOCH)
                    .ok()
                    .map(|duration| duration.as_secs() as f64);
                Ok(EchStatus {
                    mode: state.mode.as_str().into(),
                    ready: true,
                    config_domain: Some(runtime.session.config_domain().to_owned()),
                    bootstrap_doh: Some(runtime.session.bootstrap_doh().to_owned()),
                    cf_cidr_count: runtime.cf_cidrs.len() as u32,
                    expires_at,
                })
            }
            (NetworkMode::Direct, _) => Ok(EchStatus {
                mode: "direct".into(),
                ready: true,
                config_domain: None,
                bootstrap_doh: None,
                cf_cidr_count: 0,
                expires_at: None,
            }),
            (mode, None) => Ok(EchStatus {
                mode: mode.as_str().into(),
                ready: false,
                config_domain: None,
                bootstrap_doh: None,
                cf_cidr_count: 0,
                expires_at: None,
            }),
        }
    }

    fn tls_fallback_mode(&self, host: &str) -> Result<Option<TlsFallback>> {
        let mut state = self.lock()?;
        match state.tls_fallback_until.get(host).copied() {
            Some(CachedFallback { mode, until }) if until > Instant::now() => Ok(Some(mode)),
            Some(_) => {
                state.tls_fallback_until.remove(host);
                Ok(None)
            }
            None => Ok(None),
        }
    }

    fn cache_tls_fallback(&self, host: &str, mode: TlsFallback) -> Result<()> {
        let now = Instant::now();
        let mut state = self.lock()?;
        state
            .tls_fallback_until
            .retain(|_, cached| cached.until > now);
        state.tls_fallback_until.insert(
            host.to_owned(),
            CachedFallback {
                mode,
                until: now + TLS_FALLBACK_TTL,
            },
        );
        Ok(())
    }

    fn clear_tls_fallback(&self, host: &str) {
        if let Ok(mut state) = self.lock() {
            state.tls_fallback_until.remove(host);
        }
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, ClientState>> {
        self.state
            .lock()
            .map_err(|_| NativeError::Unexpected("HTTP client state lock poisoned".into()))
    }
}

async fn try_remaining_default_bootstraps(
    failed_url: &str,
    first_error: NativeError,
) -> Result<EchSession> {
    let mut last_error = first_error;
    for endpoint in DEFAULT_BOOTSTRAP_DOHS {
        if endpoint == failed_url {
            continue;
        }
        match EchSession::bootstrap(endpoint).await {
            Ok(session) => return Ok(session),
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

fn site_concurrency_key(url: &Url) -> Result<String> {
    let host = url
        .host_str()
        .ok_or_else(|| NativeError::InvalidInput {
            field: "url",
            reason: "URL must include a host".into(),
        })?
        .to_ascii_lowercase();
    match url.port() {
        Some(port) => Ok(format!("{host}:{port}")),
        None => Ok(host),
    }
}

fn parse_method(raw: Option<&str>) -> Result<Method> {
    match raw.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(Method::GET),
        Some(value) => match value.to_ascii_uppercase().as_str() {
            "GET" => Ok(Method::GET),
            "POST" => Ok(Method::POST),
            "HEAD" => Ok(Method::HEAD),
            other => Err(NativeError::InvalidInput {
                field: "method",
                reason: format!("unsupported HTTP method: {other}"),
            }),
        },
    }
}

fn is_tls_fallback_error(error: &reqwest::Error) -> bool {
    error.is_connect() || error.is_timeout()
}

fn network_error(url: &Url, error: reqwest::Error) -> NativeError {
    NativeError::Network {
        url: url.to_string(),
        reason: error.to_string(),
    }
}

fn strict_mode_error(url: &Url, error: reqwest::Error) -> NativeError {
    NativeError::StrictModeBlocked {
        url: url.to_string(),
        reason: error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direct_mode_clears_ech_and_reports_ready() {
        let http = HttpClient::default();
        assert!(!http.ech_status().unwrap().ready);
        assert_eq!(http.ech_status().unwrap().mode, "ech");

        http.ech_use_direct().unwrap();
        let status = http.ech_status().unwrap();
        assert_eq!(status.mode, "direct");
        assert!(status.ready);
        assert_eq!(status.cf_cidr_count, 0);
        assert!(status.expires_at.is_none());
    }

    #[test]
    fn caches_and_clears_host_tls_fallback() {
        let http = HttpClient::default();
        assert_eq!(http.tls_fallback_mode("example.com").unwrap(), None);

        http.cache_tls_fallback("example.com", TlsFallback::Plain)
            .unwrap();
        assert_eq!(
            http.tls_fallback_mode("example.com").unwrap(),
            Some(TlsFallback::Plain)
        );

        http.clear_tls_fallback("example.com");
        assert_eq!(http.tls_fallback_mode("example.com").unwrap(), None);
    }

    #[test]
    fn switches_between_strict_partial_and_direct_modes() {
        let http = HttpClient::default();
        assert_eq!(http.ech_status().unwrap().mode, "ech");
        assert!(!http.ech_status().unwrap().ready);

        // Switching to partial before bootstrap marks mode=partial, ready=false.
        let partial = http.ech_set_mode("partial").unwrap();
        assert_eq!(partial.mode, "partial");
        assert!(!partial.ready);

        // Plain TLS fallback cached in partial mode is cleared when switching back to strict.
        http.cache_tls_fallback("example.com", TlsFallback::Plain)
            .unwrap();
        let strict = http.ech_set_mode("ech").unwrap();
        assert_eq!(strict.mode, "ech");
        assert_eq!(http.tls_fallback_mode("example.com").unwrap(), None);

        // Direct mode is immediately ready.
        let direct = http.ech_set_mode("direct").unwrap();
        assert_eq!(direct.mode, "direct");
        assert!(direct.ready);

        assert!(http.ech_set_mode("proxy").is_err());
    }

    #[test]
    fn parses_supported_http_methods() {
        assert_eq!(parse_method(None).unwrap(), Method::GET);
        assert_eq!(parse_method(Some("post")).unwrap(), Method::POST);
        assert_eq!(parse_method(Some("HEAD")).unwrap(), Method::HEAD);
        assert!(parse_method(Some("DELETE")).is_err());
    }

    #[test]
    fn normalizes_site_concurrency_keys() {
        let https_default = Url::parse("https://Example.COM:443/a").unwrap();
        let https_plain = Url::parse("https://example.com/b").unwrap();
        let custom_port = Url::parse("http://127.0.0.1:8080/a").unwrap();
        assert_eq!(site_concurrency_key(&https_default).unwrap(), "example.com");
        assert_eq!(site_concurrency_key(&https_plain).unwrap(), "example.com");
        assert_eq!(
            site_concurrency_key(&custom_port).unwrap(),
            "127.0.0.1:8080"
        );
    }

    #[tokio::test]
    async fn limits_concurrent_requests_per_site() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let in_flight = Arc::new(AtomicUsize::new(0));
        let max_in_flight = Arc::new(AtomicUsize::new(0));

        let server_in_flight = in_flight.clone();
        let server_max = max_in_flight.clone();
        let server = tokio::spawn(async move {
            for _ in 0..6 {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let cur = server_in_flight.fetch_add(1, Ordering::SeqCst) + 1;
                server_max.fetch_max(cur, Ordering::SeqCst);
                let in_flight_ref = server_in_flight.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 1024];
                    let _ = socket.read(&mut buf).await;
                    tokio::time::sleep(Duration::from_millis(60)).await;
                    let _ = socket
                        .write_all(
                            b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
                        )
                        .await;
                    in_flight_ref.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });

        let http = Arc::new(HttpClient::with_max_concurrent_per_site(2));
        http.ech_use_direct().unwrap();

        let mut handles = Vec::new();
        for i in 0..6 {
            let client = http.clone();
            let url = format!("http://{addr}/item/{i}");
            handles.push(tokio::spawn(async move {
                client
                    .fetch(HttpFetchRequest {
                        url,
                        method: None,
                        headers: None,
                        body: None,
                        timeout_ms: Some(5000),
                    })
                    .await
                    .unwrap()
            }));
        }

        for handle in handles {
            let resp = handle.await.unwrap();
            assert_eq!(resp.status, 200);
            assert_eq!(resp.body_text, "ok");
        }
        server.await.unwrap();

        assert!(max_in_flight.load(Ordering::SeqCst) <= 2);
        assert!(max_in_flight.load(Ordering::SeqCst) >= 1);
    }

    #[test]
    fn updates_and_validates_site_concurrency_limit() {
        let http = HttpClient::default();
        assert_eq!(
            http.max_concurrent_per_site().unwrap(),
            DEFAULT_CONCURRENT_REQUESTS_PER_SITE as u32
        );
        assert_eq!(http.set_max_concurrent_per_site(8).unwrap(), 8);
        assert_eq!(http.max_concurrent_per_site().unwrap(), 8);
        assert!(http.set_max_concurrent_per_site(0).is_err());
        assert!(http.set_max_concurrent_per_site(17).is_err());
        assert_eq!(http.max_concurrent_per_site().unwrap(), 8);
    }

    #[test]
    fn attaches_standard_browser_headers_without_overriding_caller_headers() {
        let client = reqwest::Client::new();
        let mut custom = BTreeMap::new();
        custom.insert("Accept".to_string(), "application/json".to_string());
        custom.insert("X-Custom".to_string(), "1".to_string());

        let req = apply_default_headers(
            client.get("https://example.com/"),
            DEFAULT_BROWSER_HEADERS,
            Some(&custom),
        )
        .build()
        .unwrap();

        let headers = req.headers();
        assert_eq!(headers.get("accept").unwrap(), "application/json");
        assert_eq!(headers.get("x-custom").unwrap(), "1");
        assert_eq!(headers.get("user-agent").unwrap(), DEFAULT_USER_AGENT);
        assert_eq!(headers.get("sec-fetch-mode").unwrap(), "navigate");
        assert_eq!(headers.get("sec-ch-ua-mobile").unwrap(), "?0");
        assert_eq!(headers.get("upgrade-insecure-requests").unwrap(), "1");
    }

    #[tokio::test]
    #[ignore = "performs live DoH + ECH bootstrap and CF IPs verification"]
    async fn live_four_stage_startup_and_cf_routing() {
        let http = HttpClient::default();
        http.ech_init().unwrap();
        let doh = http.ech_connect_bootstrap(None).await.unwrap();
        http.ech_fetch_config(doh).await.unwrap();
        let status = http.ech_verify_and_finish().await.unwrap();

        assert_eq!(status.mode, "ech");
        assert!(status.ready);
        assert_eq!(status.config_domain.as_deref(), Some("cloudflare-ech.com"));
        assert!(status.cf_cidr_count > 0);
        assert!(status.expires_at.is_some());
    }
}
