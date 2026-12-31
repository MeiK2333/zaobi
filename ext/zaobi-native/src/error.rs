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
            _ => None,
        }
    }
}

impl From<NativeError> for JsError {
    fn from(error: NativeError) -> Self {
        let code = error.code();
        let message = error.to_string();
        match code {
            Some(code) => JsError::Error(message).with_code(code),
            None => JsError::Error(message),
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
    fn ordinary_network_failures_keep_their_message() {
        let error: JsError = NativeError::Network {
            url: "https://example.com/".into(),
            reason: "connect failed".into(),
        }
        .into();

        assert_eq!(error.code(), None);
        assert_eq!(
            error.message(),
            "network request to https://example.com/ failed: connect failed"
        );
    }
}
