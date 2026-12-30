//! DoH + ECH bootstrap, Cloudflare DoH-over-ECH resolution, and CF CIDR routing.

pub(crate) mod bootstrap;
pub(crate) mod cf_ips;
mod doh;
pub(crate) mod session;
pub(crate) mod tls;

pub(crate) use bootstrap::ResolvedBootstrap;
pub(crate) use cf_ips::CfIpRanges;
pub(crate) use session::{CloudflareResolver, EchSession};

use nsh_core::prelude::JsObject;

use crate::error::{NativeError, Result};

/// Default bootstrap DoH endpoints tried in order when the caller does not
/// specify one.
pub(crate) const DEFAULT_BOOTSTRAP_DOHS: [&str; 2] = [
    "https://dns.alidns.com/dns-query",
    "https://doh.360.cn/dns-query",
];

/// Runtime status of the DoH + ECH layer reported to TSX.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct EchStatus {
    /// Active network mode: `"ech"` or `"direct"`.
    pub mode: String,
    /// Whether the active mode is initialized and ready for requests.
    pub ready: bool,
    /// Domain providing the shared ECH config (e.g. `"cloudflare-ech.com"`).
    #[prop(nullable)]
    pub config_domain: Option<String>,
    /// Bootstrap DoH endpoint that supplied the current ECH config.
    #[prop(nullable)]
    pub bootstrap_doh: Option<String>,
    /// Number of Cloudflare IPv4 + IPv6 CIDRs loaded for routing.
    pub cf_cidr_count: u32,
    /// Unix timestamp in seconds when the ECH config expires, or `null` in direct mode.
    #[prop(nullable)]
    pub expires_at: Option<f64>,
}

/// Connect to either the caller-supplied bootstrap DoH endpoint or the first
/// reachable endpoint in [`DEFAULT_BOOTSTRAP_DOHS`].
pub(crate) async fn connect_bootstrap(custom_doh: Option<String>) -> Result<ResolvedBootstrap> {
    if let Some(endpoint) = custom_doh.filter(|value| !value.trim().is_empty()) {
        return bootstrap::connect_bootstrap(&endpoint).await;
    }

    let mut last_error = None;
    for endpoint in DEFAULT_BOOTSTRAP_DOHS {
        match bootstrap::connect_bootstrap(endpoint).await {
            Ok(resolved) => return Ok(resolved),
            Err(error) => last_error = Some(error),
        }
    }

    Err(last_error.unwrap_or_else(|| {
        NativeError::Unexpected("no ECH bootstrap endpoint configured".into())
    }))
}
