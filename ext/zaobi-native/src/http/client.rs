//! Builders for ECH, plain-TLS, no-SNI, and direct `reqwest::Client` instances.

use std::sync::Arc;
use std::time::Duration;

use crate::ech::{CloudflareResolver, EchSession};
use crate::error::{NativeError, Result};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// Build a plain direct `reqwest::Client` (used when ECH startup is skipped).
pub(crate) fn build_direct_client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| {
            NativeError::Unexpected(format!("failed to build direct HTTP client: {error}"))
        })
}

/// Build an ECH or plain-TLS client backed by `CloudflareResolver` with `no_proxy`.
pub(crate) fn build_ech_client(
    session: &EchSession,
    resolver: Arc<CloudflareResolver>,
    use_ech: bool,
) -> Result<reqwest::Client> {
    let tls = if use_ech {
        session.reqwest_ech_tls()?
    } else {
        session.reqwest_plain_tls()?
    };

    reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .dns_resolver(resolver)
        .no_proxy()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| {
            NativeError::Unexpected(format!(
                "failed to build {} HTTP client: {error}",
                if use_ech { "ECH" } else { "plain-TLS" }
            ))
        })
}

/// Build the last-resort no-SNI client (still verifies certificates against the
/// request host and resolves DNS via Cloudflare DoH).
pub(crate) fn build_no_sni_client(
    session: &EchSession,
    resolver: Arc<CloudflareResolver>,
) -> Result<reqwest::Client> {
    let tls = session.reqwest_no_sni_tls()?;

    reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .dns_resolver(resolver)
        .no_proxy()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|error| {
            NativeError::Unexpected(format!("failed to build no-SNI HTTP client: {error}"))
        })
}
