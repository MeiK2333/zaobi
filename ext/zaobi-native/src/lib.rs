//! Native Rust extension (`nshm`) for `zaobi`.
//!
//! Exports `Ech` (4-stage DoH + ECH bootstrap & status) and `Http` (unified
//! `fetch` routed through DoH + ECH with CF CIDR pre-classification and
//! 3-tier TLS fallback).

mod ech;
mod error;
mod http;

use std::future::Future;
use std::sync::OnceLock;

use nsh_core::prelude::*;

pub use ech::EchStatus;
pub use http::{HttpFetchRequest, HttpFetchResponse};

use error::{NativeError, Result};
use http::HttpClient;

#[native_module("zaobi-native")]
fn native(registry: &mut Registry) {
    registry.module::<Ech>().module::<Http>();
}

fn http_client() -> &'static HttpClient {
    static CLIENT: OnceLock<HttpClient> = OnceLock::new();
    CLIENT.get_or_init(HttpClient::default)
}

fn tokio_runtime() -> Result<&'static tokio::runtime::Runtime> {
    static RUNTIME: OnceLock<std::result::Result<tokio::runtime::Runtime, String>> =
        OnceLock::new();
    let res = RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .thread_name("zaobi-net")
            .build()
            .map_err(|error| format!("failed to start Tokio runtime: {error}"))
    });
    match res {
        Ok(rt) => Ok(rt),
        Err(msg) => Err(NativeError::Unexpected(msg.clone())),
    }
}

async fn run_on_tokio<F, T>(future: F) -> std::result::Result<T, JsError>
where
    F: Future<Output = Result<T>> + Send + 'static,
    T: Send + 'static,
{
    let runtime = tokio_runtime().map_err(JsError::from)?;
    let joined = runtime.spawn(future).await.map_err(|error| {
        JsError::Error(format!("background network task failed: {error}"))
    })?;
    joined.map_err(JsError::from)
}

/// DoH + ECH lifecycle and status.
#[module]
pub struct Ech;

#[module]
impl Ech {
    /// Stage 1: initialize TLS provider and reset staged startup state.
    pub async fn init() -> std::result::Result<(), JsError> {
        run_on_tokio(async move { http_client().ech_init() }).await
    }

    /// Stage 2: connect to a custom or default bootstrap DoH server and return its URL.
    pub async fn connect_bootstrap(
        bootstrap_doh: Option<String>,
    ) -> std::result::Result<String, JsError> {
        run_on_tokio(async move { http_client().ech_connect_bootstrap(bootstrap_doh).await }).await
    }

    /// Stage 3: fetch `cloudflare-ech.com`'s ECH config from the bootstrap DoH server.
    pub async fn fetch_config(bootstrap_doh: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { http_client().ech_fetch_config(bootstrap_doh).await }).await
    }

    /// Stage 4: verify ECH + Cloudflare DoH by fetching Cloudflare's IP CIDR list and activate ECH.
    pub async fn verify_and_finish() -> std::result::Result<EchStatus, JsError> {
        run_on_tokio(async move { http_client().ech_verify_and_finish().await }).await
    }

    /// Fall back to plain direct connections (used when skipping ECH startup).
    pub async fn use_direct() -> std::result::Result<(), JsError> {
        run_on_tokio(async move { http_client().ech_use_direct() }).await
    }

    /// Query the current DoH + ECH runtime status.
    pub async fn get_status() -> std::result::Result<EchStatus, JsError> {
        run_on_tokio(async move { http_client().ech_status() }).await
    }
}

/// Unified HTTP client backed by DoH + ECH (or direct mode when skipped).
#[module]
pub struct Http;

#[module]
impl Http {
    /// Perform an HTTP request through the native client.
    pub async fn fetch(req: HttpFetchRequest) -> std::result::Result<HttpFetchResponse, JsError> {
        run_on_tokio(async move { http_client().fetch(req).await }).await
    }
}
