//! Unified error types for `zaobi-native`.

use nsh_core::prelude::JsError;
use thiserror::Error;

pub(crate) type Result<T> = std::result::Result<T, NativeError>;

#[derive(Debug, Error)]
pub(crate) enum NativeError {
    #[error("invalid {field}: {reason}")]
    InvalidInput { field: &'static str, reason: String },

    #[error("network request to {url} failed: {reason}")]
    Network { url: String, reason: String },

    #[error("strict mode blocked the request to {url}: {reason}")]
    StrictModeBlocked { url: String, reason: String },

    #[error("HTTP {status} from {url}")]
    HttpStatus { url: String, status: u16 },

    #[error("resource not found: {resource}")]
    NotFound { resource: String },

    #[error("{0}")]
    Unexpected(String),
}

impl NativeError {
    fn code(&self) -> Option<&'static str> {
        match self {
            Self::StrictModeBlocked { .. } => Some("ERR_STRICT_MODE_BLOCKED"),
            Self::Network { .. } => Some("ERR_NETWORK"),
            Self::HttpStatus { .. } => Some("ERR_HTTP_STATUS"),
            _ => None,
        }
    }

    fn http_status(&self) -> Option<u16> {
        match self {
            Self::HttpStatus { status, .. } => Some(*status),
            _ => None,
        }
    }
}

impl From<NativeError> for JsError {
    fn from(error: NativeError) -> Self {
        let code = error.code();
        let status = error.http_status();
        let message = error.to_string();
        let error = match code {
            Some(code) => JsError::Error(message).with_code(code),
            None => JsError::Error(message),
        };
        match status {
            Some(status) => error.with("status", u64::from(status)),
            None => error,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_mode_failures_carry_a_stable_code() {
        let error: JsError = NativeError::StrictModeBlocked {
            url: "https://example.com/".into(),
            reason: "connect failed".into(),
        }
        .into();

        assert_eq!(error.code(), Some("ERR_STRICT_MODE_BLOCKED"));
        assert!(error.message().contains("strict mode"));
    }

    #[test]
    fn network_failures_carry_a_generic_code() {
        let error: JsError = NativeError::Network {
            url: "https://example.com/".into(),
            reason: "connect failed".into(),
        }
        .into();

        assert_eq!(error.code(), Some("ERR_NETWORK"));
        assert_eq!(
            error.message(),
            "network request to https://example.com/ failed: connect failed"
        );
    }

    #[test]
    fn http_status_failures_carry_the_status_for_the_ui() {
        let error: JsError = NativeError::HttpStatus {
            url: "https://example.com/".into(),
            status: 429,
        }
        .into();

        assert_eq!(error.code(), Some("ERR_HTTP_STATUS"));
        let JsError::Fields(fields) = error else {
            panic!("status errors should carry fields");
        };
        assert_eq!(
            fields.field("status").and_then(|status| status.as_u64()),
            Some(429)
        );
    }
}
