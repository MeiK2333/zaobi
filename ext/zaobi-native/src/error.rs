//! Unified error types for `zaobi-native`.

use nsh_core::prelude::JsError;
use thiserror::Error;

pub(crate) type Result<T> = std::result::Result<T, NativeError>;

#[derive(Debug, Error)]
pub(crate) enum NativeError {
    #[error("invalid {field}: {reason}")]
    InvalidInput {
        field: &'static str,
        reason: String,
    },

    #[error("network request to {url} failed: {reason}")]
    Network { url: String, reason: String },

    #[error("HTTP {status} from {url}")]
    HttpStatus { url: String, status: u16 },

    #[error("resource not found: {resource}")]
    NotFound { resource: String },

    #[error("{0}")]
    Unexpected(String),
}

impl From<NativeError> for JsError {
    fn from(error: NativeError) -> Self {
        JsError::Error(error.to_string())
    }
}
