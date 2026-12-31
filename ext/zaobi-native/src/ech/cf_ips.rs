//! Cloudflare IP CIDR fetching and membership matching.
//!
//! During startup stage 4, `zaobi` fetches `https://api.cloudflare.com/client/v4/ips`
//! over the ECH + Cloudflare DoH client. That single request both proves ECH
//! connectivity end-to-end and populates the CIDR table used to decide whether
//! a target host should attempt ECH or go straight to plain TLS.

use std::net::IpAddr;

use ipnet::IpNet;
use serde::Deserialize;

use crate::error::{NativeError, Result};

pub(crate) const CF_IPS_URL: &str = "https://api.cloudflare.com/client/v4/ips";

#[derive(Debug, Clone, Default)]
pub(crate) struct CfIpRanges {
    nets: Vec<IpNet>,
}

#[derive(Debug, Deserialize)]
struct CfIpsResponse {
    success: bool,
    result: Option<CfIpsResult>,
}

#[derive(Debug, Deserialize)]
struct CfIpsResult {
    #[serde(default)]
    ipv4_cidrs: Vec<String>,
    #[serde(default)]
    ipv6_cidrs: Vec<String>,
}

impl CfIpRanges {
    /// Fetch and parse Cloudflare's IPv4/IPv6 CIDR list through an ECH-enabled client.
    pub(crate) async fn fetch(client: &reqwest::Client) -> Result<Self> {
        let response = client
            .get(CF_IPS_URL)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|error| NativeError::Network {
                url: CF_IPS_URL.to_owned(),
                reason: error.to_string(),
            })?;

        let status = response.status();
        if !status.is_success() {
            return Err(NativeError::HttpStatus {
                url: CF_IPS_URL.to_owned(),
                status: status.as_u16(),
            });
        }

        let body = response
            .text()
            .await
            .map_err(|error| NativeError::Network {
                url: CF_IPS_URL.to_owned(),
                reason: error.to_string(),
            })?;

        Self::from_json(&body)
    }

    pub(crate) fn from_json(body: &str) -> Result<Self> {
        let parsed: CfIpsResponse = serde_json::from_str(body).map_err(|error| {
            NativeError::Unexpected(format!("invalid Cloudflare IPs JSON: {error}"))
        })?;

        if !parsed.success {
            return Err(NativeError::Unexpected(
                "Cloudflare IPs API returned success=false".into(),
            ));
        }

        let result = parsed.result.ok_or_else(|| {
            NativeError::Unexpected("Cloudflare IPs API response missing result".into())
        })?;

        let mut nets = Vec::with_capacity(result.ipv4_cidrs.len() + result.ipv6_cidrs.len());
        for cidr in result.ipv4_cidrs.iter().chain(result.ipv6_cidrs.iter()) {
            let net: IpNet = cidr.parse().map_err(|error| {
                NativeError::Unexpected(format!("invalid CIDR '{cidr}': {error}"))
            })?;
            nets.push(net);
        }

        if nets.is_empty() {
            return Err(NativeError::Unexpected(
                "Cloudflare IPs API returned an empty CIDR list".into(),
            ));
        }

        Ok(Self { nets })
    }

    pub(crate) fn len(&self) -> usize {
        self.nets.len()
    }

    pub(crate) fn contains(&self, ip: IpAddr) -> bool {
        self.nets.iter().any(|net| net.contains(&ip))
    }

    pub(crate) fn any_matches(&self, ips: &[IpAddr]) -> bool {
        ips.iter().any(|&ip| self.contains(ip))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_JSON: &str = r#"{
        "result": {
            "ipv4_cidrs": ["104.16.0.0/13", "172.64.0.0/13"],
            "ipv6_cidrs": ["2606:4700::/32"]
        },
        "success": true
    }"#;

    #[test]
    fn parses_cidrs_and_matches_ips() {
        let ranges = CfIpRanges::from_json(SAMPLE_JSON).unwrap();
        assert_eq!(ranges.len(), 3);
        assert!(ranges.contains("104.16.248.249".parse().unwrap()));
        assert!(ranges.contains("2606:4700:4700::1111".parse().unwrap()));
        assert!(!ranges.contains("8.8.8.8".parse().unwrap()));
        assert!(ranges.any_matches(&["8.8.8.8".parse().unwrap(), "172.64.1.1".parse().unwrap(),]));
        assert!(!ranges.any_matches(&["1.1.1.1".parse().unwrap()]));
    }

    #[test]
    fn rejects_unsuccessful_or_empty_payloads() {
        assert!(CfIpRanges::from_json(r#"{"success": false}"#).is_err());
        assert!(
            CfIpRanges::from_json(r#"{"success": true, "result": {"ipv4_cidrs": []}}"#).is_err()
        );
    }
}
