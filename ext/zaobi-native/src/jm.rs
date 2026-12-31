//! JM (JMComic) APP API signing, AES-256-ECB decryption, mirror rotation,
//! scramble threshold lookup, and page-image band descrambling.

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use aes::Aes256;
use aes::cipher::{BlockDecrypt, KeyInit};
use data_encoding::{BASE64, HEXLOWER};
use image::RgbImage;
use md5::{Digest, Md5};
use serde_json::Value;
use url::Url;

use crate::error::{NativeError, Result};
use crate::http::HttpClient;

const BUILTIN_APP_VERSION: &str = "2.1.12";
const TOKEN_SECRET: &str = "185Hcomic3PAPP7R";
const DATA_SECRET: &str = "185Hcomic3PAPP7R";
const SCRAMBLE_SECRET: &str = "18comicAPPContent";
pub(crate) const DEFAULT_SCRAMBLE_ID: i64 = 220_980;
const SCRAMBLE_268850: i64 = 268_850;
const SCRAMBLE_421926: i64 = 421_926;
const JPEG_QUALITY: u8 = 92;

pub(crate) const API_DOMAINS: &[&str] = &[
    "www.cdnhjk.net",
    "www.cdngwc.cc",
    "www.cdngwc.net",
    "www.cdngwc.club",
];

pub(crate) const IMAGE_DOMAINS: &[&str] = &[
    "cdn-msp.jmapiproxy1.cc",
    "cdn-msp.jmapiproxy2.cc",
    "cdn-msp2.jmapiproxy2.cc",
    "cdn-msp3.jmapiproxy2.cc",
    "cdn-msp.jmapinodeudzn.net",
    "cdn-msp3.jmapinodeudzn.net",
];

const APP_USER_AGENT: &str = "Mozilla/5.0 (Linux; Android 9; V1938CT Build/PQ3A.190705.11211812; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/91.0.4472.114 Safari/537.36";
const APP_ACCEPT_LANGUAGE: &str = "zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7";
const APP_REQUESTED_WITH: &str = "com.JMComic3.app";

static APP_VERSION: LazyLock<RwLock<String>> =
    LazyLock::new(|| RwLock::new(BUILTIN_APP_VERSION.to_string()));
static PREFERRED_DOMAIN: AtomicUsize = AtomicUsize::new(0);
static VERSION_SYNC: tokio::sync::OnceCell<()> = tokio::sync::OnceCell::const_new();
static SCRAMBLE_IDS: LazyLock<Mutex<HashMap<String, i64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn app_version() -> String {
    APP_VERSION
        .read()
        .map(|v| v.clone())
        .unwrap_or_else(|_| BUILTIN_APP_VERSION.to_string())
}

fn set_app_version(version: &str) {
    if let Ok(mut guard) = APP_VERSION.write() {
        *guard = version.to_string();
    }
}

fn version_is_newer(candidate: &str, current: &str) -> bool {
    fn parts(v: &str) -> Option<Vec<u64>> {
        v.split('.').map(|p| p.parse().ok()).collect()
    }
    let (Some(mut c), Some(mut cur)) = (parts(candidate), parts(current)) else {
        return false;
    };
    let len = c.len().max(cur.len());
    c.resize(len, 0);
    cur.resize(len, 0);
    c > cur
}

fn md5_hex(input: &str) -> String {
    HEXLOWER.encode(&Md5::digest(input.as_bytes()))
}

fn api_headers(host: &str, ts: u64, secret: &str) -> BTreeMap<String, String> {
    let mut headers = BTreeMap::new();
    headers.insert("user-agent".into(), APP_USER_AGENT.into());
    headers.insert("referer".into(), format!("https://{host}"));
    headers.insert("accept-language".into(), APP_ACCEPT_LANGUAGE.into());
    headers.insert("x-requested-with".into(), APP_REQUESTED_WITH.into());
    headers.insert("token".into(), md5_hex(&format!("{ts}{secret}")));
    headers.insert("tokenparam".into(), format!("{ts},{}", app_version()));
    headers
}

pub(crate) fn image_headers() -> BTreeMap<String, String> {
    let mut headers = BTreeMap::new();
    headers.insert("user-agent".into(), APP_USER_AGENT.into());
    headers.insert("referer".into(), format!("https://{}", API_DOMAINS[0]));
    headers.insert("accept-language".into(), APP_ACCEPT_LANGUAGE.into());
    headers.insert("x-requested-with".into(), APP_REQUESTED_WITH.into());
    headers
}

pub(crate) fn is_jm_image_url(url: &Url) -> bool {
    url.host_str()
        .is_some_and(|host| IMAGE_DOMAINS.contains(&host))
        && url.path().starts_with("/media/")
}

pub(crate) fn image_alternates(url: &Url) -> Vec<String> {
    let Some(host) = url.host_str() else {
        return Vec::new();
    };
    if !is_jm_image_url(url) {
        return Vec::new();
    }
    IMAGE_DOMAINS
        .iter()
        .filter(|domain| **domain != host)
        .filter_map(|domain| {
            let mut candidate = url.clone();
            candidate.set_host(Some(domain)).ok()?;
            Some(candidate.to_string())
        })
        .collect()
}

/// Split a JM chapter page URL (`/media/photos/{photo_id}/{stem}.{ext}`) into `(photo_id, stem)`.
pub(crate) fn page_image_parts(url: &Url) -> Option<(String, String)> {
    if !is_jm_image_url(url) || !url.path().starts_with("/media/photos/") {
        return None;
    }
    let mut segs = url.path_segments()?;
    segs.next()?; // media
    segs.next()?; // photos
    let photo_id = segs.next()?;
    let filename = segs.next()?;
    let (stem, _ext) = filename.rsplit_once('.')?;
    if photo_id.is_empty() || !photo_id.chars().all(|c| c.is_ascii_digit()) || stem.is_empty() {
        return None;
    }
    Some((photo_id.to_owned(), stem.to_owned()))
}

/// Canonical cache key for JM media so interchangeable CDNs share one disk entry.
pub(crate) fn cache_key_override(url: &Url) -> Option<String> {
    if !is_jm_image_url(url) {
        return None;
    }
    if page_image_parts(url).is_some() {
        Some(format!("jm{}?decoded=v1", url.path()))
    } else {
        Some(format!("jm{}", url.path()))
    }
}

/// Execute a signed GET against JM's APP API mirrors and return the decrypted JSON payload
/// (or empty string if JM returned `data: []`).
pub(crate) async fn api_get(http: &HttpClient, path_and_query: &str) -> Result<String> {
    let trimmed = path_and_query.trim();
    if !trimmed.starts_with('/') {
        return Err(NativeError::InvalidInput {
            field: "pathAndQuery",
            reason: "must start with '/'".into(),
        });
    }

    // Best-effort one-time app version sync from `/setting`.
    let _ = VERSION_SYNC
        .get_or_try_init(|| async { sync_app_version(http).await })
        .await;

    api_get_raw(http, trimmed).await
}

async fn sync_app_version(http: &HttpClient) -> Result<()> {
    let decrypted = api_get_raw(http, "/setting").await?;
    if decrypted.is_empty() {
        return Ok(());
    }
    if let Ok(val) = serde_json::from_str::<Value>(&decrypted)
        && let Some(ver) = val
            .get("jm3_version")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|v| !v.is_empty())
        && version_is_newer(ver, &app_version())
    {
        set_app_version(ver);
    }
    Ok(())
}

async fn api_get_raw(http: &HttpClient, path_and_query: &str) -> Result<String> {
    let start = PREFERRED_DOMAIN.load(Ordering::Relaxed) % API_DOMAINS.len();
    let ts = now_secs();
    let mut last_error: Option<NativeError> = None;

    for offset in 0..API_DOMAINS.len() {
        let idx = (start + offset) % API_DOMAINS.len();
        let domain = API_DOMAINS[idx];
        let url = format!("https://{domain}{path_and_query}");
        let headers = api_headers(domain, ts, TOKEN_SECRET);

        match http
            .fetch_bytes_with_headers(&url, &headers, Some(15_000))
            .await
        {
            Ok(resp) => match decode_envelope(&resp.bytes, ts, &url) {
                Ok(decoded) => {
                    PREFERRED_DOMAIN.store(idx, Ordering::Relaxed);
                    return Ok(decoded);
                }
                Err(err) => {
                    last_error = Some(err);
                }
            },
            Err(err) => {
                last_error = Some(err);
            }
        }
    }

    Err(last_error.unwrap_or_else(|| NativeError::Unexpected("no JM API domains available".into())))
}

pub(crate) async fn scramble_id(http: &HttpClient, photo_id: &str) -> i64 {
    if let Some(cached) = SCRAMBLE_IDS
        .lock()
        .ok()
        .and_then(|map| map.get(photo_id).copied())
    {
        return cached;
    }

    let start = PREFERRED_DOMAIN.load(Ordering::Relaxed) % API_DOMAINS.len();
    let ts = now_secs();
    let mut found = None;

    for offset in 0..API_DOMAINS.len() {
        let idx = (start + offset) % API_DOMAINS.len();
        let domain = API_DOMAINS[idx];
        let url = format!(
            "https://{domain}/chapter_view_template?id={photo_id}&mode=vertical&page=0&app_img_shunt=1&express=off&v={ts}"
        );
        let headers = api_headers(domain, ts, SCRAMBLE_SECRET);
        if let Ok(resp) = http
            .fetch_bytes_with_headers(&url, &headers, Some(12_000))
            .await
            && let Some(id) = parse_scramble_id(&resp.bytes)
        {
            found = Some(id);
            break;
        }
    }

    let value = found.unwrap_or(DEFAULT_SCRAMBLE_ID);
    if let Ok(mut map) = SCRAMBLE_IDS.lock() {
        map.insert(photo_id.to_owned(), value);
    }
    value
}

fn parse_scramble_id(body: &[u8]) -> Option<i64> {
    let text = String::from_utf8_lossy(body);
    let marker = "var scramble_id = ";
    let idx = text.find(marker)?;
    let rest = &text[idx + marker.len()..];
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<i64>().ok()
}

fn decode_envelope(body: &[u8], ts: u64, url: &str) -> Result<String> {
    let envelope: Value = serde_json::from_slice(body)
        .map_err(|error| NativeError::Unexpected(format!("invalid JM JSON: {error}")))?;
    let code = envelope.get("code").and_then(Value::as_u64).unwrap_or(0);
    if code != 200 {
        if (400..=599).contains(&code) {
            return Err(NativeError::HttpStatus {
                url: url.to_owned(),
                status: code as u16,
            });
        }
        let msg = envelope
            .get("errorMsg")
            .or_else(|| envelope.get("msg"))
            .and_then(Value::as_str)
            .unwrap_or("unknown JM API error");
        return Err(NativeError::Unexpected(format!("JM API {code}: {msg}")));
    }

    match envelope.get("data") {
        Some(Value::String(encoded)) if !encoded.is_empty() => decrypt_ecb(encoded, ts),
        Some(obj @ Value::Object(_)) => serde_json::to_string(obj)
            .map_err(|error| NativeError::Unexpected(format!("serialize JM object: {error}"))),
        _ => Ok(String::new()),
    }
}

fn decrypt_ecb(encoded: &str, ts: u64) -> Result<String> {
    let bytes = BASE64
        .decode(encoded.as_bytes())
        .map_err(|error| NativeError::Unexpected(format!("JM payload base64 error: {error}")))?;
    if bytes.is_empty() || bytes.len() % 16 != 0 {
        return Err(NativeError::Unexpected(format!(
            "JM payload invalid length: {}",
            bytes.len()
        )));
    }

    let key = md5_hex(&format!("{ts}{DATA_SECRET}"));
    let cipher = Aes256::new_from_slice(key.as_bytes())
        .map_err(|_| NativeError::Unexpected("invalid JM AES-256 key length".into()))?;
    let mut plain = Vec::with_capacity(bytes.len());
    for chunk in bytes.chunks(16) {
        let mut block = aes::cipher::Block::<Aes256>::clone_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        plain.extend_from_slice(&block);
    }

    let pad = *plain
        .last()
        .ok_or_else(|| NativeError::Unexpected("empty JM payload".into()))? as usize;
    if pad == 0 || pad > 16 || pad > plain.len() {
        return Err(NativeError::Unexpected(format!(
            "invalid JM padding: {pad}"
        )));
    }
    plain.truncate(plain.len() - pad);

    String::from_utf8(plain)
        .map_err(|error| NativeError::Unexpected(format!("JM payload UTF-8 error: {error}")))
}

/// Number of horizontal bands a JM page was cut into.
pub(crate) fn segment_count(scramble_id: i64, photo_id: &str, stem: &str) -> u32 {
    let Ok(photo_num) = photo_id.parse::<i64>() else {
        return 0;
    };
    if photo_num < scramble_id {
        return 0;
    }
    if photo_num < SCRAMBLE_268850 {
        return 10;
    }
    let modulus = if photo_num < SCRAMBLE_421926 { 10 } else { 8 };
    let digest = md5_hex(&format!("{photo_id}{stem}"));
    let last = digest.as_bytes()[digest.len() - 1] as u32;
    (last % modulus) * 2 + 2
}

/// Decode, reorder horizontal bands bottom-up, and re-encode as JPEG.
pub(crate) fn descramble_image(bytes: &[u8], segments: u32) -> Result<Vec<u8>> {
    if segments == 0 {
        return Ok(bytes.to_vec());
    }
    let decoded = image::load_from_memory(bytes)
        .map_err(|error| NativeError::Unexpected(format!("decode JM page: {error}")))?;
    let reordered = reorder_bands(&decoded.to_rgb8(), segments);
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY)
        .encode_image(&reordered)
        .map_err(|error| NativeError::Unexpected(format!("encode JM page: {error}")))?;
    Ok(out)
}

fn reorder_bands(img: &RgbImage, segments: u32) -> RgbImage {
    let (width, height) = img.dimensions();
    if segments == 0 || height < segments || width == 0 {
        return img.clone();
    }
    let row_bytes = width as usize * 3;
    let source = img.as_raw();
    let mut output = vec![0u8; row_bytes * height as usize];
    let remainder = height % segments;
    let band = height / segments;

    for index in 0..segments {
        let source_y = height - band * (index + 1) - remainder;
        let rows = if index == 0 { band + remainder } else { band };
        let mut target_y = band * index;
        if index != 0 {
            target_y += remainder;
        }
        let start = source_y as usize * row_bytes;
        let len = rows as usize * row_bytes;
        let target = target_y as usize * row_bytes;
        output[target..target + len].copy_from_slice(&source[start..start + len]);
    }

    RgbImage::from_raw(width, height, output).expect("dimensions unchanged")
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    #[test]
    fn decrypts_known_jm_vector_and_parses_scramble_id() {
        const CIPHERTEXT: &str = "1rFYokqcUimA1uq3/1OafhLihszcnULNDGwyo84tfUQ=";
        assert_eq!(
            decrypt_ecb(CIPHERTEXT, 1_700_000_000).unwrap(),
            r#"{"id":1,"name":"test"}"#
        );
        assert_eq!(
            parse_scramble_id(b"<script>var scramble_id = 220980;</script>"),
            Some(220_980)
        );
    }

    #[test]
    fn computes_segments_and_reorders_bands() {
        assert_eq!(segment_count(220_980, "150000", "00001"), 0);
        assert_eq!(segment_count(220_980, "250000", "00001"), 10);
        assert_eq!(segment_count(220_980, "350235", "00001"), 10);

        let striped = ImageBuffer::from_fn(1, 11, |_, y| Rgb([y as u8, 0, 0]));
        let out = reorder_bands(&striped, 5);
        let rows: Vec<u8> = out.pixels().map(|p| p[0]).collect();
        assert_eq!(rows, vec![8, 9, 10, 6, 7, 4, 5, 2, 3, 0, 1]);
    }
}
