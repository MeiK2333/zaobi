//! E-Hentai / ExHentai image pages resolve to short-lived H@H file URLs at
//! fetch time. The page URL is the stable identity: the image cache keys on
//! the page (ignoring its query string) and resolves the actual file only on a
//! cache miss. Without this, a cached image would expire with its keystamp.
//!
//! This is site parsing in Rust rather than TSX because resolution happens
//! inside the native image fetch, where the reader and downloads share it.

use std::collections::BTreeMap;

use url::Url;

use crate::error::{NativeError, Result};
use crate::http::{HttpBytesResponse, HttpClient};

const BASE_URL: &str = "https://e-hentai.org";
const REFERER_VALUE: &str = "https://e-hentai.org/";
const IMAGE_PAGE_HOSTS: &[&str] = &["e-hentai.org", "exhentai.org"];

pub(crate) fn is_image_page(url: &Url) -> bool {
    url.host_str().is_some_and(|host| {
        IMAGE_PAGE_HOSTS
            .iter()
            .any(|candidate| host.eq_ignore_ascii_case(candidate))
    }) && url.path().starts_with("/s/")
}

/// Cache identity for an image page: path only, independent of the host or
/// query string. Both gallery domains serve the same page and the query is
/// navigation noise.
pub(crate) fn cache_key_override(url: &Url) -> Option<String> {
    if !is_image_page(url) {
        return None;
    }
    Some(format!("{BASE_URL}{}", url.path()))
}

fn page_headers() -> BTreeMap<String, String> {
    let mut headers = BTreeMap::new();
    headers.insert("referer".into(), REFERER_VALUE.into());
    headers.insert(
        "accept".into(),
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8".into(),
    );
    headers.insert("accept-language".into(), "en-US,en;q=0.9".into());
    headers
}

fn image_headers() -> BTreeMap<String, String> {
    let mut headers = BTreeMap::new();
    headers.insert("referer".into(), REFERER_VALUE.into());
    headers.insert(
        "accept".into(),
        "image/avif,image/webp,image/apng,image/*,*/*;q=0.8".into(),
    );
    headers.insert("accept-language".into(), "en-US,en;q=0.9".into());
    headers
}

fn attr_value(tag: &str, name: &str) -> Option<String> {
    for token in tag.split_whitespace() {
        let token = token.trim_end_matches('/');
        let Some((key, value)) = token.split_once('=') else {
            continue;
        };
        if !key.eq_ignore_ascii_case(name) {
            continue;
        }
        let value = value.trim();
        let unquoted = value
            .strip_prefix('"')
            .and_then(|inner| inner.strip_suffix('"'))
            .or_else(|| {
                value
                    .strip_prefix('\'')
                    .and_then(|inner| inner.strip_suffix('\''))
            })
            .unwrap_or(value);
        return Some(unquoted.to_owned());
    }
    None
}

fn decode_html_entities(raw: &str) -> String {
    raw.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

fn extract_img_src(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let mut offset = 0usize;
    while let Some(relative) = lower[offset..].find("<img") {
        let tag_start = offset + relative;
        let attrs_start = tag_start + 4;
        let Some(end_relative) = lower[attrs_start..].find('>') else {
            break;
        };
        let end = attrs_start + end_relative;
        let attrs = &html[attrs_start..end];
        if attr_value(attrs, "id").as_deref() == Some("img")
            && let Some(src) = attr_value(attrs, "src")
        {
            let src = decode_html_entities(src.trim());
            if !src.is_empty() && !src.starts_with("data:") {
                return Some(src);
            }
        }
        offset = end + 1;
    }
    None
}

/// Read the full-size image URL from an E-Hentai `/s/...` page.
pub(crate) fn parse_image_page_url(body: &[u8]) -> Result<Url> {
    let html = String::from_utf8_lossy(body);
    let src = extract_img_src(&html).ok_or_else(|| NativeError::NotFound {
        resource: "E-Hentai image page".into(),
    })?;
    let raw = if let Some(rest) = src.strip_prefix("//") {
        format!("https:{rest}")
    } else if src.starts_with('/') {
        format!("{BASE_URL}{src}")
    } else {
        src
    };
    Url::parse(&raw)
        .map_err(|error| NativeError::Unexpected(format!("invalid E-Hentai image URL: {error}")))
}

/// Resolve an image page and download its H@H file with the headers both
/// E-Hentai image hosts expect.
pub(crate) async fn fetch_image(
    http: &HttpClient,
    page_url: &Url,
    timeout_ms: Option<u32>,
) -> Result<HttpBytesResponse> {
    let page = http
        .fetch_bytes_with_headers(page_url.as_str(), &page_headers(), timeout_ms)
        .await?;
    let image_url = parse_image_page_url(&page.bytes)?;
    http.fetch_bytes_with_headers(image_url.as_str(), &image_headers(), timeout_ms)
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(raw: &str) -> Url {
        Url::parse(raw).unwrap()
    }

    #[test]
    fn matches_image_pages_on_both_gallery_hosts_and_canonicalizes_the_key() {
        assert!(is_image_page(&url("https://e-hentai.org/s/abc/1-1")));
        assert!(is_image_page(&url("https://exhentai.org/s/abc/1-1")));
        assert!(!is_image_page(&url(
            "https://e-hentai.org/g/4286553/7752f150d6/"
        )));
        assert!(!is_image_page(&url("https://example.test/s/abc/1-1")));

        assert_eq!(
            cache_key_override(&url("https://e-hentai.org/s/abc/1-1?nl=1")),
            Some("https://e-hentai.org/s/abc/1-1".into())
        );
        assert_eq!(
            cache_key_override(&url("https://exhentai.org/s/abc/1-1")),
            Some("https://e-hentai.org/s/abc/1-1".into())
        );
        assert_eq!(
            cache_key_override(&url("https://ehgt.org/w/1/thumb.webp")),
            None
        );
    }

    #[test]
    fn parses_the_image_source_from_a_show_page() {
        let body = br#"
        <div id="i3"><a href="https://e-hentai.org/s/next/1-2">
          <img id="img" src="https://example.hath.network:1167/h/abc/keystamp=1/file.webp" />
        </a></div>
        "#;
        let parsed = parse_image_page_url(body).unwrap();
        assert_eq!(
            parsed.as_str(),
            "https://example.hath.network:1167/h/abc/keystamp=1/file.webp"
        );
    }

    #[test]
    fn handles_attribute_order_relative_sources_and_entities() {
        let body = br#"<img src="//example.hath.network/h/abc?a=1&amp;b=2" id="img">"#;
        let parsed = parse_image_page_url(body).unwrap();
        assert_eq!(
            parsed.as_str(),
            "https://example.hath.network/h/abc?a=1&b=2"
        );

        let relative = parse_image_page_url(br#"<img id='img' src='/img/file.webp'>"#).unwrap();
        assert_eq!(relative.as_str(), "https://e-hentai.org/img/file.webp");
    }

    #[test]
    fn rejects_a_page_without_an_image_source() {
        let error = parse_image_page_url(b"<html><body>This gallery is unavailable.</body></html>")
            .unwrap_err();
        assert!(matches!(error, NativeError::NotFound { .. }));
    }
}
