//! Native Rust extension (`nshm`) for `zaobi`.
//!
//! Exports `Ech` (4-stage DoH + ECH bootstrap & status) and `Http` (unified
//! `fetch` routed through DoH + ECH with CF CIDR pre-classification and
//! 3-tier TLS fallback).

mod db;
mod downloads;
mod ech;
mod ehentai;
mod error;
mod http;
mod image_cache;
mod jm;

use std::future::Future;
use std::sync::OnceLock;

use nsh_core::prelude::*;

pub use db::{
    BackupImportResult, DetailSnapshotRequest, DetailSnapshotRow, DownloadTaskRow, HistoryRow,
    HistoryWriteRequest, LibraryRow,
};
pub use downloads::{
    DownloadAssetInput, DownloadAssetsRequest, DownloadCoverRequest, DownloadEnqueueRequest,
    DownloadNovelRequest, DownloadStatusUpdate, DownloadTaskInput,
};
pub use ech::EchStatus;
pub use http::{HttpFetchRequest, HttpFetchResponse};
pub use image_cache::{
    ImageCacheLimitRequest, ImageCacheStats, ImagePrefetchItem, ImageResolveRequest,
    ImageSaveRequest, ImageSaveResult, ResolvedImage,
};

use db::Database;
use downloads::DownloadManager;
use error::{NativeError, Result};
use http::HttpClient;
use image_cache::ImageCacheManager;

#[native_module("zaobi-native")]
fn native(registry: &mut Registry) {
    registry
        .module::<Ech>()
        .module::<Http>()
        .module::<ImageCache>()
        .module::<Db>()
        .module::<Downloads>()
        .module::<Jm>();
}

fn http_client() -> &'static HttpClient {
    static CLIENT: OnceLock<HttpClient> = OnceLock::new();
    CLIENT.get_or_init(HttpClient::default)
}

fn image_cache() -> &'static ImageCacheManager {
    static CACHE: OnceLock<ImageCacheManager> = OnceLock::new();
    CACHE.get_or_init(ImageCacheManager::default)
}

fn database() -> Result<&'static Database> {
    static DB: OnceLock<std::result::Result<Database, String>> = OnceLock::new();
    let res = DB.get_or_init(|| Database::open_default().map_err(|error| error.to_string()));
    match res {
        Ok(db) => Ok(db),
        Err(msg) => Err(NativeError::Unexpected(msg.clone())),
    }
}

fn download_manager() -> &'static DownloadManager {
    static MANAGER: OnceLock<DownloadManager> = OnceLock::new();
    MANAGER.get_or_init(DownloadManager::default)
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
    let joined = runtime
        .spawn(future)
        .await
        .map_err(|error| JsError::Error(format!("background network task failed: {error}")))?;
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

    /// Switch active network encryption mode (`"ech"`, `"partial"`, or `"direct"`).
    pub async fn set_mode(mode: String) -> std::result::Result<EchStatus, JsError> {
        run_on_tokio(async move { http_client().ech_set_mode(&mode) }).await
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

    /// Return the current maximum concurrent requests allowed per site (host).
    pub async fn get_max_concurrent_per_site() -> std::result::Result<u32, JsError> {
        run_on_tokio(async move { http_client().max_concurrent_per_site() }).await
    }

    /// Update the maximum concurrent requests allowed per site (1..=16).
    pub async fn set_max_concurrent_per_site(limit: u32) -> std::result::Result<u32, JsError> {
        run_on_tokio(async move { http_client().set_max_concurrent_per_site(limit) }).await
    }
}

/// Disk-backed image cache routed through the native HTTP client.
#[module]
pub struct ImageCache;

#[module]
impl ImageCache {
    /// Download (if missing) and return local cache metadata for an image URL.
    pub async fn resolve(req: ImageResolveRequest) -> std::result::Result<ResolvedImage, JsError> {
        run_on_tokio(async move { image_cache().resolve(http_client(), req).await }).await
    }

    /// Warm the disk cache for upcoming images in the background.
    pub async fn prefetch(items: Vec<ImagePrefetchItem>) -> std::result::Result<(), JsError> {
        run_on_tokio(async move {
            let runtime = tokio_runtime()?;
            for item in items.into_iter().take(16) {
                runtime.spawn(async move {
                    let _ = image_cache().prefetch_one(http_client(), item).await;
                });
            }
            Ok(())
        })
        .await
    }

    /// Return entry count, directory path, and total disk size of cached images.
    pub async fn stats() -> std::result::Result<ImageCacheStats, JsError> {
        run_on_tokio(async move { image_cache().stats().await }).await
    }

    /// Delete all cached images and return the number of removed entries.
    pub async fn clear() -> std::result::Result<u32, JsError> {
        run_on_tokio(async move { image_cache().clear().await }).await
    }

    /// Set the disk cache limit. `0` disables persistent caching; `9007199254740991`
    /// means unlimited. Lowering a limit immediately evicts excess entries.
    pub async fn set_limit(req: ImageCacheLimitRequest) -> std::result::Result<f64, JsError> {
        if !req.max_bytes.is_finite() || req.max_bytes.fract() != 0.0 {
            return Err(JsError::Error(
                "invalid maxBytes: must be a finite integer".into(),
            ));
        }
        let max_bytes = req.max_bytes as u64;
        run_on_tokio(async move {
            image_cache().set_max_bytes(max_bytes).await?;
            Ok(max_bytes as f64)
        })
        .await
    }

    /// Copy a cached image file to a user-selected absolute destination path.
    pub async fn save_file(req: ImageSaveRequest) -> std::result::Result<ImageSaveResult, JsError> {
        run_on_tokio(async move { image_cache().save_file(req).await }).await
    }
}

/// SQLite-backed persistence for media metadata, library, history, settings, and JSON backups.
#[module]
pub struct Db;

#[module]
impl Db {
    /// Insert or update a serialized `MediaItem` record.
    pub async fn upsert_media(item_json: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.upsert_media(&item_json) }).await
    }

    /// Persist a work's detail snapshot (metadata + chapters/images) for offline access.
    pub async fn save_detail_snapshot(
        req: DetailSnapshotRequest,
    ) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.save_detail_snapshot(req) }).await
    }

    /// Look up a cached detail snapshot by global media ID.
    pub async fn get_detail_snapshot(
        media_id: String,
    ) -> std::result::Result<Option<DetailSnapshotRow>, JsError> {
        run_on_tokio(async move { database()?.get_detail_snapshot(&media_id) }).await
    }

    /// Look up a cached `MediaItem` JSON string by global ID.
    pub async fn get_media(id: String) -> std::result::Result<Option<String>, JsError> {
        run_on_tokio(async move { database()?.get_media(&id) }).await
    }

    /// Add or restore a work in the user's library.
    pub async fn add_to_library(
        media_id: String,
        category: Option<String>,
    ) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.add_to_library(&media_id, category.as_deref()) })
            .await
    }

    /// Soft-delete a work from the user's library.
    pub async fn remove_from_library(media_id: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.remove_from_library(&media_id) }).await
    }

    /// Return whether a work is currently active in the user's library.
    pub async fn is_in_library(media_id: String) -> std::result::Result<bool, JsError> {
        run_on_tokio(async move { database()?.is_in_library(&media_id) }).await
    }

    /// List active library entries, optionally filtered by media kind.
    pub async fn list_library(
        kind: Option<String>,
    ) -> std::result::Result<Vec<LibraryRow>, JsError> {
        run_on_tokio(async move { database()?.list_library(kind.as_deref()) }).await
    }

    /// Insert or update the latest reading position for a work.
    pub async fn save_history(req: HistoryWriteRequest) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.save_history(req) }).await
    }

    /// List recent reading history entries, optionally filtered by media kind.
    pub async fn list_history(
        kind: Option<String>,
        limit: Option<u32>,
    ) -> std::result::Result<Vec<HistoryRow>, JsError> {
        run_on_tokio(async move { database()?.list_history(kind.as_deref(), limit) }).await
    }

    /// Remove a single reading history entry by media ID.
    pub async fn remove_history(media_id: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.remove_history(&media_id) }).await
    }

    /// Clear all reading history entries.
    pub async fn clear_history() -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.clear_history() }).await
    }

    /// Read a JSON-encoded setting value by key.
    pub async fn get_setting(key: String) -> std::result::Result<Option<String>, JsError> {
        run_on_tokio(async move { database()?.get_setting(&key) }).await
    }

    /// Persist a JSON-encoded setting value by key.
    pub async fn set_setting(key: String, value_json: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { database()?.set_setting(&key, &value_json) }).await
    }

    /// Export media metadata, library, history, and settings as a versioned JSON backup.
    pub async fn export_backup_json() -> std::result::Result<String, JsError> {
        run_on_tokio(async move { database()?.export_backup_json() }).await
    }

    /// Validate and merge a versioned JSON backup into SQLite.
    pub async fn import_backup_json(
        backup_json: String,
    ) -> std::result::Result<BackupImportResult, JsError> {
        run_on_tokio(async move { database()?.import_backup_json(&backup_json) }).await
    }
}

/// Offline download queue persisted in SQLite.
#[module]
pub struct Downloads;

#[module]
impl Downloads {
    /// Persist and start a background offline download task (legacy one-shot API).
    pub async fn enqueue(
        req: DownloadEnqueueRequest,
    ) -> std::result::Result<DownloadTaskRow, JsError> {
        run_on_tokio(async move {
            let db = database()?;
            let runtime = tokio_runtime()?;
            download_manager().enqueue(db, http_client(), image_cache(), runtime, req)
        })
        .await
    }

    /// Persist a batch of queued download tasks for lazy TSX-coordinated execution.
    pub async fn upsert_tasks(
        tasks: Vec<DownloadTaskInput>,
    ) -> std::result::Result<Vec<DownloadTaskRow>, JsError> {
        run_on_tokio(async move { download_manager().upsert_tasks(database()?, tasks) }).await
    }

    /// Update a download task's status, progress, total, or error message.
    pub async fn update_status(req: DownloadStatusUpdate) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { download_manager().update_status(database()?, req) }).await
    }

    /// Download all image assets for a manga chapter or illustration task.
    pub async fn download_assets(
        req: DownloadAssetsRequest,
    ) -> std::result::Result<DownloadTaskRow, JsError> {
        run_on_tokio(async move {
            download_manager()
                .download_assets(database()?, http_client(), image_cache(), req)
                .await
        })
        .await
    }

    /// Persist a novel chapter's blocks JSON and download inline images.
    pub async fn save_novel_content(
        req: DownloadNovelRequest,
    ) -> std::result::Result<DownloadTaskRow, JsError> {
        run_on_tokio(async move {
            download_manager()
                .save_novel_content(database()?, http_client(), image_cache(), req)
                .await
        })
        .await
    }

    /// Persist a work's cover image in the offline downloads directory.
    pub async fn cache_cover(
        req: DownloadCoverRequest,
    ) -> std::result::Result<Option<String>, JsError> {
        run_on_tokio(async move {
            download_manager()
                .cache_cover(http_client(), image_cache(), req)
                .await
        })
        .await
    }

    /// Look up a persisted offline cover `file://` URL by media ID.
    pub async fn get_cover(media_id: String) -> std::result::Result<Option<String>, JsError> {
        run_on_tokio(async move { Ok(download_manager().get_cover(&media_id).await) }).await
    }

    /// Read the saved offline manifest (`manifest.json` or `novel.json`) for a completed task.
    pub async fn read_content(id: String) -> std::result::Result<Option<String>, JsError> {
        run_on_tokio(async move { download_manager().read_content(database()?, &id).await }).await
    }

    /// Pause an active or queued download task.
    pub async fn pause(id: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { download_manager().pause(database()?, &id) }).await
    }

    /// Pause all active or queued download tasks.
    pub async fn pause_all() -> std::result::Result<(), JsError> {
        run_on_tokio(async move { download_manager().pause_all(database()?) }).await
    }

    /// Resume a paused or failed download task back into the queue.
    pub async fn resume(id: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { download_manager().resume(database()?, &id) }).await
    }

    /// Resume all paused (and optionally failed) download tasks.
    pub async fn resume_all(include_failed: Option<bool>) -> std::result::Result<(), JsError> {
        run_on_tokio(async move {
            download_manager().resume_all(database()?, include_failed.unwrap_or(false))
        })
        .await
    }

    /// Cancel and remove a download task along with its local files.
    pub async fn remove(id: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move { download_manager().remove(database()?, &id).await }).await
    }

    /// Cancel and remove all download tasks and offline files for a work.
    pub async fn remove_media(media_id: String) -> std::result::Result<(), JsError> {
        run_on_tokio(async move {
            download_manager()
                .remove_media(database()?, &media_id)
                .await
        })
        .await
    }

    /// Cancel and remove all download tasks and offline files.
    pub async fn clear_all() -> std::result::Result<(), JsError> {
        run_on_tokio(async move { download_manager().clear_all(database()?).await }).await
    }

    /// List all persisted download tasks ordered by most recently updated.
    pub async fn list() -> std::result::Result<Vec<DownloadTaskRow>, JsError> {
        run_on_tokio(async move { database()?.list_download_tasks() }).await
    }

    /// Return the current rolling download speed in bytes per second.
    pub async fn speed_bytes_per_sec() -> std::result::Result<f64, JsError> {
        run_on_tokio(async move { Ok(download_manager().speed_bytes_per_sec()) }).await
    }
}

/// JM (JMComic) signed APP API client with AES-256-ECB decryption and mirror rotation.
#[module]
pub struct Jm;

#[module]
impl Jm {
    /// Perform a signed GET request against JM's APP API mirrors and return the decrypted JSON string.
    pub async fn api_get(path_and_query: String) -> std::result::Result<String, JsError> {
        run_on_tokio(async move { jm::api_get(http_client(), &path_and_query).await }).await
    }
}
