//! rustls ECH, plain-TLS, and no-SNI TLS configurations.

use std::sync::{Arc, Once};

use rustls::client::{EchConfig, EchMode};
use rustls::pki_types::EchConfigListBytes;

use crate::ech::bootstrap::decode_ech_config_list;
use crate::error::{NativeError, Result};

static INSTALL_PROVIDER: Once = Once::new();

/// Install `ring` as the process default crypto provider once (used by
/// `hickory-resolver` / `reqwest` default TLS). ECH configs explicitly use
/// `aws-lc-rs` for HPKE support.
pub(crate) fn ensure_default_crypto_provider() {
    INSTALL_PROVIDER.call_once(|| {
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    });
}

/// Build an ECH-enabled `rustls::ClientConfig` with explicit ALPN protocols.
pub(crate) fn build_ech_tls_config_with_alpn(
    base64_ech_config: &str,
    alpn: &[&[u8]],
) -> Result<rustls::ClientConfig> {
    let ech_bytes = decode_ech_config_list(base64_ech_config)?;
    let ech = EchConfig::new(
        EchConfigListBytes::from(ech_bytes),
        rustls::crypto::aws_lc_rs::hpke::ALL_SUPPORTED_SUITES,
    )
    .map_err(|error| NativeError::Unexpected(format!("invalid ECH config: {error}")))?;

    let mut config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::aws_lc_rs::default_provider(),
    ))
    .with_ech(EchMode::Enable(ech))
    .map_err(|error| NativeError::Unexpected(format!("failed to enable ECH: {error}")))?
    .with_root_certificates(root_store())
    .with_no_client_auth();

    config.alpn_protocols = alpn.iter().map(|protocol| protocol.to_vec()).collect();
    Ok(config)
}

/// Plain-TLS counterpart of [`build_ech_tls_config_with_alpn`].
pub(crate) fn build_plain_tls_config_with_alpn(alpn: &[&[u8]]) -> Result<rustls::ClientConfig> {
    let mut config = rustls::ClientConfig::builder_with_provider(Arc::new(
        rustls::crypto::aws_lc_rs::default_provider(),
    ))
    .with_safe_default_protocol_versions()
    .map_err(|error| NativeError::Unexpected(format!("failed to select TLS versions: {error}")))?
    .with_root_certificates(root_store())
    .with_no_client_auth();

    config.alpn_protocols = alpn.iter().map(|protocol| protocol.to_vec()).collect();
    Ok(config)
}

/// Plain-TLS config whose ClientHello omits the SNI extension while keeping
/// full certificate verification against the request host.
pub(crate) fn build_no_sni_tls_config_with_alpn(alpn: &[&[u8]]) -> Result<rustls::ClientConfig> {
    let mut config = build_plain_tls_config_with_alpn(alpn)?;
    config.enable_sni = false;
    Ok(config)
}

fn root_store() -> rustls::RootCertStore {
    rustls::RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ECH_FIXTURE: &str = "AEX+DQBB3AAgACBqaORCMxC154Vcj7NCewasMUXDSfWaZ2y1zNZyrL7DbQAEAAEAAQASY2xvdWRmbGFyZS1lY2guY29tAAA=";

    #[test]
    fn builds_ech_tls_with_h2_alpn() {
        let config = build_ech_tls_config_with_alpn(ECH_FIXTURE, &[b"h2", b"http/1.1"]).unwrap();
        assert_eq!(
            config.alpn_protocols,
            vec![b"h2".to_vec(), b"http/1.1".to_vec()]
        );
    }

    #[test]
    fn builds_no_sni_tls_with_sni_disabled() {
        let config = build_no_sni_tls_config_with_alpn(&[b"h2", b"http/1.1"]).unwrap();
        assert!(!config.enable_sni);
        assert_eq!(
            config.alpn_protocols,
            vec![b"h2".to_vec(), b"http/1.1".to_vec()]
        );
    }

    #[test]
    fn rejects_invalid_ech_base64() {
        let err = build_ech_tls_config_with_alpn("not base64", &[b"h2"]).unwrap_err();
        assert!(matches!(err, NativeError::Unexpected(_)));
    }
}
