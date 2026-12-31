//! Disk-backed image cache with in-flight deduplication, bounded concurrency,
//! header dimension sniffing, and basic LRU eviction.
//!
//! All downloads go through the shared [`HttpClient`] so image fetches inherit
//! DoH + ECH routing, Cloudflare CIDR pre-classification, 3-tier TLS fallback,
//! and per-request `Referer` headers.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use nsh_core::image::header;
use nsh_core::prelude::JsObject;
use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;
use tokio::sync::{Notify, Semaphore};
use url::Url;

use crate::ehentai;
use crate::error::{NativeError, Result};
use crate::http::HttpClient;
use crate::jm;

/// Maximum concurrent remote image downloads.
const MAX_CONCURRENT_DOWNLOADS: usize = 6;
/// Maximum concurrent background prefetch downloads so visible images keep priority.
const MAX_CONCURRENT_PREFETCHES: usize = 2;
/// Default maximum disk cache size (256 MiB).
const DEFAULT_MAX_CACHE_BYTES: u64 = 256 * 1024 * 1024;
/// Lower bound accepted from configuration (16 MiB).
const MIN_MAX_CACHE_BYTES: u64 = 16 * 1024 * 1024;
/// Practical unlimited sentinel shared with the TypeScript bridge (Number.MAX_SAFE_INTEGER).
const MAX_MAX_CACHE_BYTES: u64 = 9_007_199_254_740_991;
/// Bytes read from a cached file to inspect image dimensions and MIME type.
const HEADER_SNIFF_BYTES: usize = 64 * 1024;
/// Known file extensions checked on disk cache lookup.
const KNOWN_EXTENSIONS: [&str; 8] = ["jpg", "png", "webp", "gif", "avif", "heic", "bmp", "bin"];

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Request payload for `ImageCache.resolve`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageResolveRequest {
    /// Absolute `http://` or `https://` image URL.
    pub url: String,
    /// Optional `Referer` header for hotlink-protected CDNs.
    pub referer: Option<String>,
    /// Optional download timeout in milliseconds.
    pub timeout_ms: Option<u32>,
}

/// Request item for `ImageCache.prefetch`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImagePrefetchItem {
    /// Absolute `http://` or `https://` image URL.
    pub url: String,
    /// Optional `Referer` header.
    pub referer: Option<String>,
}

/// Metadata returned when an image is resolved to the local disk cache.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ResolvedImage {
    /// Absolute local filesystem path.
    pub local_path: String,
    /// `file://` URL ready for `<Image src={...} />`.
    pub file_url: String,
    /// Intrinsic image width in pixels (`0` if header could not be parsed).
    pub width: u32,
    /// Intrinsic image height in pixels (`0` if header could not be parsed).
    pub height: u32,
    /// File size on disk in bytes.
    pub byte_size: f64,
    /// Detected MIME type (e.g. `"image/jpeg"`, `"image/png"`).
    pub mime_type: String,
    /// Whether the image was served from an existing local cache entry.
    pub cached: bool,
}

/// Summary statistics for the local image cache.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageCacheStats {
    /// Directory where cached images are stored.
    pub cache_dir: String,
    /// Number of cached image files.
    pub entry_count: u32,
    /// Combined size of cached image files in bytes.
    pub total_bytes: f64,
    /// Current maximum allowed disk cache size in bytes.
    pub max_bytes: f64,
}

/// Request payload for `ImageCache.setLimit`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageCacheLimitRequest {
    /// Maximum disk cache size in bytes. `0` disables persistent caching;
    /// `9007199254740991` (`Number.MAX_SAFE_INTEGER`) means unlimited.
    pub max_bytes: f64,
}

/// Request payload for `ImageCache.saveFile`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageSaveRequest {
    /// Cached image path previously returned by `ImageCache.resolve`.
    pub local_path: String,
    /// Target absolute file path chosen by the user.
    pub destination_path: String,
}

/// Result payload for `ImageCache.saveFile`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct ImageSaveResult {
    /// Written destination path.
    pub saved_path: String,
    /// Number of bytes copied.
    pub byte_size: f64,
}

/// Process-wide disk image cache manager.
pub(crate) struct ImageCacheManager {
    cache_dir: PathBuf,
    max_bytes: AtomicU64,
    semaphore: Arc<Semaphore>,
    prefetch_semaphore: Arc<Semaphore>,
    in_flight: Mutex<HashMap<String, Arc<Notify>>>,
}

impl Default for ImageCacheManager {
    fn default() -> Self {
        Self::new(default_cache_dir(), DEFAULT_MAX_CACHE_BYTES)
    }
}

impl ImageCacheManager {
    pub(crate) fn new(cache_dir: PathBuf, max_bytes: u64) -> Self {
        let _ = std::fs::remove_dir_all(cache_dir.join("transient"));
        Self {
            cache_dir,
            max_bytes: AtomicU64::new(max_bytes),
            semaphore: Arc::new(Semaphore::new(MAX_CONCURRENT_DOWNLOADS)),
            prefetch_semaphore: Arc::new(Semaphore::new(MAX_CONCURRENT_PREFETCHES)),
            in_flight: Mutex::new(HashMap::new()),
        }
    }

    /// Look up an already-cached image path on disk for `raw_url` without making any network call.
    pub(crate) async fn find_cached_file_for_url(&self, raw_url: &str) -> Option<PathBuf> {
        if self.max_bytes.load(Ordering::Relaxed) == 0 {
            return None;
        }
        let normalized_url = validate_image_url(raw_url).ok()?;
        let parsed_url = Url::parse(&normalized_url).ok()?;
        let key = cache_key(&cache_key_source(&parsed_url, &normalized_url));
        self.find_cached_file(&key).await
    }

    /// Warm the disk cache for a single upcoming image with bounded background concurrency.
    pub(crate) async fn prefetch_one(
        &self,
        http: &HttpClient,
        item: ImagePrefetchItem,
    ) -> Result<()> {
        if self.max_bytes.load(Ordering::Relaxed) == 0 {
            return Ok(());
        }
        let normalized_url = validate_image_url(&item.url)?;
        let parsed_url = Url::parse(&normalized_url).map_err(|_| NativeError::InvalidInput {
            field: "url",
            reason: "must be an absolute http/https URL".into(),
        })?;
        let key = cache_key(&cache_key_source(&parsed_url, &normalized_url));
        if self.find_cached_file(&key).await.is_some() {
            return Ok(());
        }

        let _prefetch_permit = self
            .prefetch_semaphore
            .acquire()
            .await
            .map_err(|_| NativeError::Unexpected("image prefetch semaphore closed".into()))?;

        let _ = self
            .resolve(
                http,
                ImageResolveRequest {
                    url: normalized_url,
                    referer: item.referer,
                    timeout_ms: Some(15_000),
                },
            )
            .await?;
        Ok(())
    }

    /// Resolve an image URL to a local cached file, downloading through `http` on miss.
    pub(crate) async fn resolve(
        &self,
        http: &HttpClient,
        req: ImageResolveRequest,
    ) -> Result<ResolvedImage> {
        let normalized_url = validate_image_url(&req.url)?;
        let parsed_url = Url::parse(&normalized_url).map_err(|_| NativeError::InvalidInput {
            field: "url",
            reason: "must be an absolute http/https URL".into(),
        })?;
        let key_source = cache_key_source(&parsed_url, &normalized_url);
        let key = cache_key(&key_source);
        let cache_enabled = self.max_bytes.load(Ordering::Relaxed) != 0;
        let storage_dir = if cache_enabled {
            self.cache_dir.clone()
        } else {
            self.cache_dir.join("transient")
        };

        tokio::fs::create_dir_all(&storage_dir)
            .await
            .map_err(|error| NativeError::Unexpected(format!("create image cache dir: {error}")))?;

        loop {
            if cache_enabled && let Some(existing) = self.find_cached_file(&key).await {
                return inspect_cached_file(&existing, true).await;
            }

            let wait_notify = {
                let mut map = self.lock_in_flight()?;
                if let Some(existing_notify) = map.get(&key) {
                    Some(existing_notify.clone())
                } else {
                    map.insert(key.clone(), Arc::new(Notify::new()));
                    None
                }
            };

            if let Some(notify) = wait_notify {
                notify.notified().await;
                continue;
            }

            let _guard = InFlightGuard {
                manager: self,
                key: key.clone(),
            };

            // Re-check disk after acquiring the in-flight slot.
            if cache_enabled && let Some(existing) = self.find_cached_file(&key).await {
                return inspect_cached_file(&existing, true).await;
            }

            let _permit =
                self.semaphore.acquire().await.map_err(|_| {
                    NativeError::Unexpected("image download semaphore closed".into())
                })?;

            let (bytes, mime, width, height) =
                fetch_image_bytes(http, &normalized_url, req.referer.as_deref(), req.timeout_ms)
                    .await?;
            let ext = extension_for_mime(&mime);
            let final_path = storage_dir.join(format!("{key}.{ext}"));

            let tmp_name = format!(
                "{key}.tmp.{}-{}",
                std::process::id(),
                TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
            );
            let tmp_path = storage_dir.join(tmp_name);

            tokio::fs::write(&tmp_path, &bytes)
                .await
                .map_err(|error| NativeError::Unexpected(format!("write cached image: {error}")))?;
            if let Err(error) = tokio::fs::rename(&tmp_path, &final_path).await {
                let _ = tokio::fs::remove_file(&tmp_path).await;
                return Err(NativeError::Unexpected(format!(
                    "commit cached image: {error}"
                )));
            }

            let byte_size = bytes.len() as f64;
            if cache_enabled {
                let _ = self.evict_if_needed().await;
            }

            return Ok(ResolvedImage {
                file_url: path_to_file_url(&final_path)?,
                local_path: final_path.to_string_lossy().into_owned(),
                width,
                height,
                byte_size,
                mime_type: mime,
                cached: false,
            });
        }
    }

    /// Return entry count and total byte size of the disk image cache.
    pub(crate) async fn stats(&self) -> Result<ImageCacheStats> {
        let mut entry_count = 0u32;
        let mut total_bytes = 0u64;

        if tokio::fs::try_exists(&self.cache_dir)
            .await
            .unwrap_or(false)
        {
            let mut entries = tokio::fs::read_dir(&self.cache_dir)
                .await
                .map_err(|error| NativeError::Unexpected(format!("read cache dir: {error}")))?;
            while let Some(entry) = entries
                .next_entry()
                .await
                .map_err(|error| NativeError::Unexpected(format!("read cache entry: {error}")))?
            {
                let path = entry.path();
                if !is_cache_entry_file(&path) {
                    continue;
                }
                if let Ok(meta) = entry.metadata().await
                    && meta.is_file()
                {
                    entry_count = entry_count.saturating_add(1);
                    total_bytes = total_bytes.saturating_add(meta.len());
                }
            }
        }

        Ok(ImageCacheStats {
            cache_dir: self.cache_dir.to_string_lossy().into_owned(),
            entry_count,
            total_bytes: total_bytes as f64,
            max_bytes: self.max_bytes.load(Ordering::Relaxed) as f64,
        })
    }

    /// Update the cache size limit and immediately evict excess entries.
    pub(crate) async fn set_max_bytes(&self, max_bytes: u64) -> Result<()> {
        if max_bytes == 0 {
            self.max_bytes.store(0, Ordering::Relaxed);
            self.clear().await?;
            return Ok(());
        }
        if !(MIN_MAX_CACHE_BYTES..=MAX_MAX_CACHE_BYTES).contains(&max_bytes) {
            return Err(NativeError::InvalidInput {
                field: "maxBytes",
                reason: format!(
                    "must be between {MIN_MAX_CACHE_BYTES} and {MAX_MAX_CACHE_BYTES} bytes"
                ),
            });
        }
        self.max_bytes.store(max_bytes, Ordering::Relaxed);
        let _ = tokio::fs::remove_dir_all(self.cache_dir.join("transient")).await;
        self.evict_if_needed().await
    }

    /// Remove all cached image files and return how many entries were deleted.
    pub(crate) async fn clear(&self) -> Result<u32> {
        if !tokio::fs::try_exists(&self.cache_dir)
            .await
            .unwrap_or(false)
        {
            return Ok(0);
        }

        let mut removed = 0u32;
        let mut entries = tokio::fs::read_dir(&self.cache_dir)
            .await
            .map_err(|error| NativeError::Unexpected(format!("read cache dir: {error}")))?;
        while let Some(entry) = entries
            .next_entry()
            .await
            .map_err(|error| NativeError::Unexpected(format!("read cache entry: {error}")))?
        {
            let path = entry.path();
            if entry.metadata().await.is_ok_and(|meta| meta.is_file())
                && tokio::fs::remove_file(&path).await.is_ok()
                && is_cache_entry_file(&path)
            {
                removed = removed.saturating_add(1);
            }
        }

        let _ = tokio::fs::remove_dir_all(self.cache_dir.join("transient")).await;
        Ok(removed)
    }

    /// Copy a cached image file to a user-chosen destination path.
    pub(crate) async fn save_file(&self, req: ImageSaveRequest) -> Result<ImageSaveResult> {
        let src_raw = req.local_path.trim();
        let dst_raw = req.destination_path.trim();
        if src_raw.is_empty() {
            return Err(NativeError::InvalidInput {
                field: "localPath",
                reason: "must not be empty".into(),
            });
        }
        if dst_raw.is_empty() {
            return Err(NativeError::InvalidInput {
                field: "destinationPath",
                reason: "must not be empty".into(),
            });
        }

        let src_path = if src_raw.starts_with("file://") {
            Url::parse(src_raw)
                .ok()
                .and_then(|u| u.to_file_path().ok())
                .ok_or_else(|| NativeError::InvalidInput {
                    field: "localPath",
                    reason: "invalid file:// URL".into(),
                })?
        } else {
            PathBuf::from(src_raw)
        };

        let canonical_src =
            tokio::fs::canonicalize(&src_path)
                .await
                .map_err(|_| NativeError::NotFound {
                    resource: src_raw.to_owned(),
                })?;
        let in_cache = tokio::fs::canonicalize(&self.cache_dir)
            .await
            .is_ok_and(|dir| canonical_src.starts_with(&dir));
        let in_downloads =
            tokio::fs::canonicalize(crate::db::default_data_dir().join("downloads"))
                .await
                .is_ok_and(|dir| canonical_src.starts_with(&dir));
        if !in_cache && !in_downloads {
            return Err(NativeError::InvalidInput {
                field: "localPath",
                reason: "source path must be inside the image cache or downloads directory".into(),
            });
        }

        let dst_path = PathBuf::from(dst_raw);
        if !dst_path.is_absolute() {
            return Err(NativeError::InvalidInput {
                field: "destinationPath",
                reason: "must be an absolute path".into(),
            });
        }
        if let Some(parent) = dst_path.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|error| {
                NativeError::Unexpected(format!("create destination dir: {error}"))
            })?;
        }

        let bytes = tokio::fs::copy(&canonical_src, &dst_path)
            .await
            .map_err(|error| NativeError::Unexpected(format!("save image file: {error}")))?;

        Ok(ImageSaveResult {
            saved_path: dst_path.to_string_lossy().into_owned(),
            byte_size: bytes as f64,
        })
    }

    async fn find_cached_file(&self, key: &str) -> Option<PathBuf> {
        for ext in KNOWN_EXTENSIONS {
            let candidate = self.cache_dir.join(format!("{key}.{ext}"));
            if tokio::fs::try_exists(&candidate).await.unwrap_or(false) {
                return Some(candidate);
            }
        }
        None
    }

    async fn evict_if_needed(&self) -> Result<()> {
        if !tokio::fs::try_exists(&self.cache_dir)
            .await
            .unwrap_or(false)
        {
            return Ok(());
        }
        let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
        let mut total_bytes = 0u64;

        let mut entries = tokio::fs::read_dir(&self.cache_dir)
            .await
            .map_err(|error| NativeError::Unexpected(format!("read cache dir: {error}")))?;
        while let Some(entry) = entries
            .next_entry()
            .await
            .map_err(|error| NativeError::Unexpected(format!("read cache entry: {error}")))?
        {
            let path = entry.path();
            if !is_cache_entry_file(&path) {
                continue;
            }
            if let Ok(meta) = entry.metadata().await
                && meta.is_file()
            {
                let len = meta.len();
                let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                total_bytes = total_bytes.saturating_add(len);
                files.push((path, len, modified));
            }
        }

        if total_bytes <= self.max_bytes.load(Ordering::Relaxed) {
            return Ok(());
        }

        // Oldest modified files are evicted first until we fit under max_bytes.
        files.sort_by_key(|(_, _, modified)| *modified);
        for (path, len, _) in files {
            if total_bytes <= self.max_bytes.load(Ordering::Relaxed) {
                break;
            }
            if tokio::fs::remove_file(&path).await.is_ok() {
                total_bytes = total_bytes.saturating_sub(len);
            }
        }
        Ok(())
    }

    fn lock_in_flight(&self) -> Result<std::sync::MutexGuard<'_, HashMap<String, Arc<Notify>>>> {
        self.in_flight
            .lock()
            .map_err(|_| NativeError::Unexpected("image cache in-flight lock poisoned".into()))
    }
}

struct InFlightGuard<'a> {
    manager: &'a ImageCacheManager,
    key: String,
}

impl Drop for InFlightGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut map) = self.manager.in_flight.lock()
            && let Some(notify) = map.remove(&self.key)
        {
            notify.notify_waiters();
        }
    }
}

fn default_cache_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("ZAOBI_IMAGE_CACHE_DIR")
        && !custom.trim().is_empty()
    {
        return PathBuf::from(custom);
    }

    #[cfg(target_os = "macos")]
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join("Library")
            .join("Caches")
            .join("com.example.zaobi")
            .join("images");
    }

    #[cfg(target_os = "windows")]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local_app_data)
            .join("zaobi")
            .join("cache")
            .join("images");
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    if let Ok(xdg_cache) = std::env::var("XDG_CACHE_HOME")
        && !xdg_cache.trim().is_empty()
    {
        return PathBuf::from(xdg_cache).join("zaobi").join("images");
    }

    std::env::temp_dir().join("zaobi-image-cache")
}

fn validate_image_url(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| NativeError::InvalidInput {
        field: "url",
        reason: "must be an absolute http/https URL".into(),
    })?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(NativeError::InvalidInput {
            field: "url",
            reason: "scheme must be http or https".into(),
        });
    }
    Ok(parsed.to_string())
}

fn cache_key(url: &str) -> String {
    let digest = Sha256::digest(url.as_bytes());
    data_encoding::HEXLOWER.encode(&digest)
}

/// Manhuagui signs image URLs with short-lived `e`/`m` query parameters. The
/// image path owns the content, so those parameters must not create new keys.
fn cache_key_source(parsed: &Url, normalized_url: &str) -> String {
    if let Some(key) = ehentai::cache_key_override(parsed) {
        return key;
    }
    if let Some(key) = jm::cache_key_override(parsed) {
        return key;
    }
    if parsed.host_str() == Some("i.hamreus.com") {
        let mut canonical = parsed.clone();
        let query = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs(
                parsed
                    .query_pairs()
                    .filter(|(key, _)| key != "e" && key != "m"),
            )
            .finish();
        canonical.set_query(if query.is_empty() { None } else { Some(&query) });
        return canonical.to_string();
    }
    normalized_url.to_owned()
}

pub(crate) async fn fetch_image_bytes(
    http: &HttpClient,
    raw_url: &str,
    referer: Option<&str>,
    timeout_ms: Option<u32>,
) -> Result<(Vec<u8>, String, u32, u32)> {
    let normalized_url = validate_image_url(raw_url)?;
    let parsed_url = Url::parse(&normalized_url).map_err(|_| NativeError::InvalidInput {
        field: "url",
        reason: "must be an absolute http/https URL".into(),
    })?;

    let mut response = if ehentai::is_image_page(&parsed_url) {
        ehentai::fetch_image(http, &parsed_url, timeout_ms).await?
    } else if jm::is_jm_image_url(&parsed_url) {
        let headers = jm::image_headers();
        let mut candidates = vec![normalized_url.clone()];
        candidates.extend(jm::image_alternates(&parsed_url));
        let mut last_err = None;
        let mut fetched = None;
        for candidate in candidates {
            match http
                .fetch_bytes_with_headers(&candidate, &headers, timeout_ms)
                .await
            {
                Ok(ok) => {
                    fetched = Some(ok);
                    break;
                }
                Err(err) => last_err = Some(err),
            }
        }
        match fetched {
            Some(ok) => ok,
            None => {
                return Err(last_err.unwrap_or_else(|| NativeError::Network {
                    url: normalized_url.clone(),
                    reason: "all JM CDN mirrors failed".into(),
                }));
            }
        }
    } else {
        http.fetch_bytes(&normalized_url, referer, timeout_ms)
            .await?
    };

    if let Some((photo_id, stem)) = jm::page_image_parts(&parsed_url) {
        let sid = jm::scramble_id(http, &photo_id).await;
        let segments = jm::segment_count(sid, &photo_id, &stem);
        if segments > 0 {
            response.bytes = jm::descramble_image(&response.bytes, segments)?;
            response.content_type = Some("image/jpeg".into());
        }
    }

    let mime = header::sniff(&response.bytes)
        .map(str::to_owned)
        .or(response.content_type)
        .unwrap_or_else(|| "application/octet-stream".into());
    let (width, height) = header::read_size(&response.bytes).unwrap_or((0, 0));
    Ok((response.bytes, mime, width, height))
}

pub(crate) fn extension_for_mime(mime: &str) -> &'static str {
    match mime {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/avif" => "avif",
        "image/heic" | "image/heif" => "heic",
        "image/bmp" => "bmp",
        _ => "bin",
    }
}

fn mime_for_extension(path: &Path) -> &'static str {
    match path.extension().and_then(|ext| ext.to_str()) {
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("avif") => "image/avif",
        Some("heic") | Some("heif") => "image/heic",
        Some("bmp") => "image/bmp",
        _ => "application/octet-stream",
    }
}

fn is_cache_entry_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| KNOWN_EXTENSIONS.contains(&ext))
}

pub(crate) fn path_to_file_url(path: &Path) -> Result<String> {
    Url::from_file_path(path)
        .map(|url| url.to_string())
        .map_err(|_| {
            NativeError::Unexpected(format!("convert path to file URL: {}", path.display()))
        })
}

pub(crate) async fn inspect_cached_file(path: &Path, cached: bool) -> Result<ResolvedImage> {
    let meta = tokio::fs::metadata(path)
        .await
        .map_err(|error| NativeError::Unexpected(format!("stat cached image: {error}")))?;
    let byte_size = meta.len() as f64;

    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|error| NativeError::Unexpected(format!("open cached image: {error}")))?;
    let read_len = (meta.len() as usize).min(HEADER_SNIFF_BYTES);
    let mut header_buf = vec![0u8; read_len];
    let n = file
        .read(&mut header_buf)
        .await
        .map_err(|error| NativeError::Unexpected(format!("read cached image header: {error}")))?;
    header_buf.truncate(n);

    let (width, height) = header::read_size(&header_buf).unwrap_or((0, 0));
    let mime_type = header::sniff(&header_buf)
        .unwrap_or_else(|| mime_for_extension(path))
        .to_owned();

    Ok(ResolvedImage {
        file_url: path_to_file_url(path)?,
        local_path: path.to_string_lossy().into_owned(),
        width,
        height,
        byte_size,
        mime_type,
        cached,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn sample_png(width: u32, height: u32) -> Vec<u8> {
        let mut rgba = vec![0u8; (width * height * 4) as usize];
        for chunk in rgba.chunks_exact_mut(4) {
            chunk[0] = 0x3b;
            chunk[1] = 0x5b;
            chunk[2] = 0xdb;
            chunk[3] = 0xff;
        }
        nsh_core::image::rgba_png(width, height, &rgba)
    }

    async fn spawn_image_server(
        body: Vec<u8>,
        expected_referer: Option<&'static str>,
    ) -> (String, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_clone = hits.clone();

        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                hits_clone.fetch_add(1, Ordering::SeqCst);
                let body = body.clone();
                tokio::spawn(async move {
                    let mut buf = vec![0u8; 4096];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
                    let referer_ok = match expected_referer {
                        Some(expected) => {
                            req.contains(&format!("referer: {}", expected.to_ascii_lowercase()))
                        }
                        None => true,
                    };
                    if referer_ok {
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = socket.write_all(header.as_bytes()).await;
                        let _ = socket.write_all(&body).await;
                    } else {
                        let _ = socket
                            .write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .await;
                    }
                });
            }
        });

        (format!("http://{addr}/page-1.png"), hits)
    }

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nonce = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "zaobi-image-cache-test-{label}-{}-{nonce}",
            std::process::id()
        ))
    }

    #[tokio::test]
    async fn resolves_caches_deduplicates_saves_and_clears_images() {
        let png = sample_png(48, 32);
        let (url, hits) = spawn_image_server(png.clone(), Some("https://example.test/")).await;

        let http = HttpClient::default();
        http.ech_use_direct().unwrap();

        let dir = unique_temp_dir("full");
        let cache = Arc::new(ImageCacheManager::new(dir.clone(), DEFAULT_MAX_CACHE_BYTES));

        // 1. Concurrent resolves for the same URL only download once.
        let req1 = ImageResolveRequest {
            url: url.clone(),
            referer: Some("https://example.test/".into()),
            timeout_ms: Some(5000),
        };
        let req2 = req1.clone();
        let (r1, r2) = tokio::join!(cache.resolve(&http, req1), cache.resolve(&http, req2));
        let first = r1.unwrap();
        let second = r2.unwrap();
        assert_eq!(hits.load(Ordering::SeqCst), 1);
        assert_eq!(first.width, 48);
        assert_eq!(first.height, 32);
        assert_eq!(first.mime_type, "image/png");
        assert!(first.file_url.starts_with("file://"));
        assert_eq!(first.local_path, second.local_path);
        assert!(first.cached != second.cached);

        // 2. Subsequent resolve hits disk without touching the server.
        let third = cache
            .resolve(
                &http,
                ImageResolveRequest {
                    url: url.clone(),
                    referer: None,
                    timeout_ms: Some(5000),
                },
            )
            .await
            .unwrap();
        assert!(third.cached);
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        // 3. Stats reflect the single cached file.
        let stats = cache.stats().await.unwrap();
        assert_eq!(stats.entry_count, 1);
        assert_eq!(stats.total_bytes as usize, png.len());

        // 4. Save file copies cached image to destination and rejects paths outside cache.
        let export_path = unique_temp_dir("export").join("saved.png");
        let saved = cache
            .save_file(ImageSaveRequest {
                local_path: third.local_path.clone(),
                destination_path: export_path.to_string_lossy().into_owned(),
            })
            .await
            .unwrap();
        assert_eq!(saved.byte_size as usize, png.len());
        assert_eq!(tokio::fs::read(&export_path).await.unwrap(), png);

        let escape = cache
            .save_file(ImageSaveRequest {
                local_path: export_path.to_string_lossy().into_owned(),
                destination_path: export_path.to_string_lossy().into_owned(),
            })
            .await;
        assert!(escape.is_err());

        // 5. Clear removes cached files.
        let removed = cache.clear().await.unwrap();
        assert_eq!(removed, 1);
        assert_eq!(cache.stats().await.unwrap().entry_count, 0);

        let _ = tokio::fs::remove_dir_all(&dir).await;
        let _ = tokio::fs::remove_dir_all(export_path.parent().unwrap()).await;
    }

    #[tokio::test]
    async fn enforces_referer_rejection_as_http_status_error() {
        let png = sample_png(16, 16);
        let (url, _) = spawn_image_server(png, Some("https://required.test/")).await;

        let http = HttpClient::default();
        http.ech_use_direct().unwrap();

        let dir = unique_temp_dir("referer");
        let cache = ImageCacheManager::new(dir.clone(), DEFAULT_MAX_CACHE_BYTES);

        let err = cache
            .resolve(
                &http,
                ImageResolveRequest {
                    url,
                    referer: None,
                    timeout_ms: Some(5000),
                },
            )
            .await
            .unwrap_err();
        assert!(matches!(err, NativeError::HttpStatus { status: 403, .. }));

        let _ = tokio::fs::remove_dir_all(&dir).await;
    }

    #[test]
    fn canonical_key_ignores_manhuagui_expiry_parameters() {
        let first = Url::parse("https://i.hamreus.com/chapter/1.jpg?e=1700000000&m=abc").unwrap();
        let second = Url::parse("https://i.hamreus.com/chapter/1.jpg?e=1800000000&m=xyz").unwrap();
        let other_path =
            Url::parse("https://i.hamreus.com/chapter/2.jpg?e=1700000000&m=abc").unwrap();
        let other_host =
            Url::parse("https://example.test/chapter/1.jpg?e=1700000000&m=abc").unwrap();

        assert_eq!(
            cache_key_source(&first, first.as_str()),
            "https://i.hamreus.com/chapter/1.jpg"
        );
        assert_eq!(
            cache_key_source(&first, first.as_str()),
            cache_key_source(&second, second.as_str())
        );
        assert_ne!(
            cache_key_source(&first, first.as_str()),
            cache_key_source(&other_path, other_path.as_str())
        );
        assert_eq!(
            cache_key_source(&other_host, other_host.as_str()),
            other_host.as_str()
        );
    }

    #[tokio::test]
    async fn lowering_cache_limit_evicts_excess_files() {
        let dir = unique_temp_dir("limit");
        tokio::fs::create_dir_all(&dir).await.unwrap();
        for name in ["a.jpg", "b.jpg"] {
            let file = tokio::fs::File::create(dir.join(name)).await.unwrap();
            file.set_len(9 * 1024 * 1024).await.unwrap();
        }
        let cache = ImageCacheManager::new(dir.clone(), 32 * 1024 * 1024);

        cache.set_max_bytes(16 * 1024 * 1024).await.unwrap();
        let stats = cache.stats().await.unwrap();
        assert_eq!(stats.max_bytes, (16 * 1024 * 1024) as f64);
        assert_eq!(stats.entry_count, 1);
        assert_eq!(stats.total_bytes, (9 * 1024 * 1024) as f64);

        assert!(cache.set_max_bytes(1).await.is_err());
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }

    #[tokio::test]
    async fn zero_limit_downloads_to_transient_storage_without_persistent_cache() {
        let png = sample_png(16, 16);
        let (url, hits) = spawn_image_server(png, None).await;
        let http = HttpClient::default();
        http.ech_use_direct().unwrap();
        let dir = unique_temp_dir("disabled");
        let cache = ImageCacheManager::new(dir.clone(), 16 * 1024 * 1024);
        cache.set_max_bytes(0).await.unwrap();

        let request = || ImageResolveRequest {
            url: url.clone(),
            referer: None,
            timeout_ms: Some(5000),
        };
        let first = cache.resolve(&http, request()).await.unwrap();
        let second = cache.resolve(&http, request()).await.unwrap();
        assert_eq!(hits.load(Ordering::SeqCst), 2);
        assert!(!first.cached);
        assert!(!second.cached);
        assert!(first.local_path.contains("/transient/"));
        let stats = cache.stats().await.unwrap();
        assert_eq!(stats.entry_count, 0);
        assert_eq!(stats.max_bytes, 0.0);

        cache.set_max_bytes(16 * 1024 * 1024).await.unwrap();
        assert!(
            !tokio::fs::try_exists(Path::new(&first.local_path))
                .await
                .unwrap()
        );
        let _ = tokio::fs::remove_dir_all(&dir).await;
    }
}
