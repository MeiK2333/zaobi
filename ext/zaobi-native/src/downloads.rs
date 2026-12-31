//! Persistent offline download manager backed by SQLite (`download_tasks`),
//! dedicated local storage (`downloads/`), the shared DoH + ECH `HttpClient`,
//! and cache-hit reuse from `ImageCacheManager`.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use nsh_core::prelude::JsObject;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::db::{Database, DownloadTaskRow, default_data_dir, now_ms};
use crate::error::{NativeError, Result};
use crate::http::HttpClient;
use crate::image_cache::{
    ImageCacheManager, extension_for_mime, fetch_image_bytes, inspect_cached_file, path_to_file_url,
};

const COVER_EXTENSIONS: [&str; 8] = ["jpg", "png", "webp", "gif", "avif", "heic", "bmp", "bin"];
const SPEED_WINDOW: Duration = Duration::from_secs(3);

/// Rolling-window throughput meter for active downloads.
#[derive(Default)]
struct SpeedMeter {
    samples: Mutex<VecDeque<(Instant, u64)>>,
}

impl SpeedMeter {
    fn record(&self, bytes: u64) {
        if bytes == 0 {
            return;
        }
        let now = Instant::now();
        if let Ok(mut guard) = self.samples.lock() {
            prune_old(&mut guard, now);
            guard.push_back((now, bytes));
        }
    }

    fn bytes_per_sec(&self) -> f64 {
        let now = Instant::now();
        let Ok(mut guard) = self.samples.lock() else {
            return 0.0;
        };
        prune_old(&mut guard, now);
        if guard.is_empty() {
            return 0.0;
        }
        let total_bytes: u64 = guard.iter().map(|(_, b)| *b).sum();
        let oldest = guard.front().map(|(t, _)| *t).unwrap_or(now);
        let elapsed = now.duration_since(oldest).as_secs_f64().clamp(1.0, SPEED_WINDOW.as_secs_f64());
        total_bytes as f64 / elapsed
    }
}

fn prune_old(samples: &mut VecDeque<(Instant, u64)>, now: Instant) {
    while let Some((ts, _)) = samples.front() {
        if now.duration_since(*ts) > SPEED_WINDOW {
            samples.pop_front();
        } else {
            break;
        }
    }
}

/// Asset entry included in a download task.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadAssetInput {
    pub url: String,
    pub referer: Option<String>,
    pub file_name: Option<String>,
}

/// Request payload for `Downloads.enqueue` (legacy one-shot background download).
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadEnqueueRequest {
    pub id: String,
    pub media_id: String,
    pub kind: String,
    pub title: String,
    pub assets: Vec<DownloadAssetInput>,
}

/// Task entry for `Downloads.upsertTasks` (lazy TSX-coordinated queue).
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadTaskInput {
    pub id: String,
    pub media_id: String,
    pub kind: String,
    pub title: String,
    pub chapter_id: Option<String>,
    pub chapter_external_id: Option<String>,
    pub chapter_index: Option<u32>,
    pub payload_json: Option<String>,
}

/// Request payload for `Downloads.updateStatus`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadStatusUpdate {
    pub id: String,
    pub status: String,
    pub progress: u32,
    pub total: u32,
    pub error_msg: Option<String>,
}

/// Request payload for `Downloads.downloadAssets` (awaited per chapter/image).
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadAssetsRequest {
    pub id: String,
    pub media_id: String,
    pub kind: String,
    pub title: String,
    pub assets: Vec<DownloadAssetInput>,
}

/// Request payload for `Downloads.saveNovelContent`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadNovelRequest {
    pub id: String,
    pub media_id: String,
    pub title: String,
    pub blocks_json: String,
    pub referer: Option<String>,
}

/// Request payload for `Downloads.cacheCover`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadCoverRequest {
    pub media_id: String,
    pub url: String,
    pub referer: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct OfflineImageEntry {
    #[serde(rename = "fileName")]
    file_name: String,
    #[serde(rename = "fileUrl")]
    file_url: String,
    width: u32,
    height: u32,
    #[serde(rename = "byteSize")]
    byte_size: u64,
    #[serde(rename = "mimeType")]
    mime_type: String,
    #[serde(rename = "originalUrl")]
    original_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct OfflineImageManifest {
    kind: String,
    pages: Vec<OfflineImageEntry>,
}

/// Process-wide download queue coordinator.
pub(crate) struct DownloadManager {
    root_dir: PathBuf,
    cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
    speed: Arc<SpeedMeter>,
}

impl Default for DownloadManager {
    fn default() -> Self {
        Self::new(default_data_dir().join("downloads"))
    }
}

impl DownloadManager {
    pub(crate) fn new(root_dir: PathBuf) -> Self {
        Self {
            root_dir,
            cancel_flags: Mutex::new(HashMap::new()),
            speed: Arc::new(SpeedMeter::default()),
        }
    }

    pub(crate) fn speed_bytes_per_sec(&self) -> f64 {
        self.speed.bytes_per_sec()
    }

    fn task_dir_for(&self, task_id: &str) -> PathBuf {
        let dir_hash = data_encoding::HEXLOWER.encode(&Sha256::digest(task_id.as_bytes()));
        self.root_dir.join("tasks").join(&dir_hash[..24])
    }

    fn cover_stem_for(&self, media_id: &str) -> String {
        let hash = data_encoding::HEXLOWER.encode(&Sha256::digest(media_id.as_bytes()));
        hash[..24].to_owned()
    }

    fn covers_dir(&self) -> PathBuf {
        self.root_dir.join("covers")
    }

    fn register_cancel_flag(&self, task_id: &str) -> Result<Arc<AtomicBool>> {
        let flag = Arc::new(AtomicBool::new(false));
        let mut flags = self.lock_flags()?;
        if let Some(prev) = flags.insert(task_id.to_owned(), flag.clone()) {
            prev.store(true, Ordering::SeqCst);
        }
        Ok(flag)
    }

    fn clear_cancel_flag(&self, task_id: &str, flag: &Arc<AtomicBool>) {
        if let Ok(mut flags) = self.cancel_flags.lock()
            && flags.get(task_id).is_some_and(|cur| Arc::ptr_eq(cur, flag))
        {
            flags.remove(task_id);
        }
    }

    /// Persist a batch of queued tasks without immediately starting network fetches.
    pub(crate) fn upsert_tasks(
        &self,
        db: &Database,
        tasks: Vec<DownloadTaskInput>,
    ) -> Result<Vec<DownloadTaskRow>> {
        let mut out = Vec::with_capacity(tasks.len());
        let now = now_ms() as f64;
        for input in tasks {
            if input.id.trim().is_empty() {
                return Err(NativeError::InvalidInput {
                    field: "id",
                    reason: "must not be empty".into(),
                });
            }
            if let Some(existing) = db.get_download_task(&input.id)?
                && existing.status == "completed"
            {
                out.push(existing);
                continue;
            }
            let task_dir = self.task_dir_for(&input.id);
            let row = DownloadTaskRow {
                id: input.id.clone(),
                media_id: input.media_id,
                kind: input.kind,
                title: input.title,
                status: "queued".into(),
                progress: 0,
                total: 0,
                local_dir: Some(task_dir.to_string_lossy().into_owned()),
                error_msg: None,
                updated_at: now,
                chapter_id: input.chapter_id,
                chapter_external_id: input.chapter_external_id,
                chapter_index: input.chapter_index.unwrap_or(0),
                byte_size: 0.0,
                payload_json: input.payload_json,
            };
            db.upsert_download_task(&row)?;
            out.push(row);
        }
        Ok(out)
    }

    pub(crate) fn update_status(&self, db: &Database, req: DownloadStatusUpdate) -> Result<()> {
        db.update_download_progress(
            &req.id,
            &req.status,
            req.progress,
            req.total,
            req.error_msg.as_deref(),
        )
    }

    /// Legacy background enqueue (kept backwards-compatible for existing tests).
    pub(crate) fn enqueue(
        &self,
        db: &'static Database,
        http: &'static HttpClient,
        cache: &'static ImageCacheManager,
        runtime: &tokio::runtime::Runtime,
        req: DownloadEnqueueRequest,
    ) -> Result<DownloadTaskRow> {
        if req.id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "id",
                reason: "must not be empty".into(),
            });
        }
        let task_dir = self.task_dir_for(&req.id);
        let total = req.assets.len() as u32;
        let row = DownloadTaskRow {
            id: req.id.clone(),
            media_id: req.media_id.clone(),
            kind: req.kind.clone(),
            title: req.title.clone(),
            status: if total == 0 {
                "completed".into()
            } else {
                "queued".into()
            },
            progress: 0,
            total,
            local_dir: Some(task_dir.to_string_lossy().into_owned()),
            error_msg: None,
            updated_at: now_ms() as f64,
            chapter_id: Some(req.id.clone()),
            chapter_external_id: None,
            chapter_index: 0,
            byte_size: 0.0,
            payload_json: None,
        };
        db.upsert_download_task(&row)?;
        if total == 0 {
            return Ok(row);
        }

        let assets_req = DownloadAssetsRequest {
            id: req.id,
            media_id: req.media_id,
            kind: req.kind,
            title: req.title,
            assets: req.assets,
        };
        let cancel_flag = self.register_cancel_flag(&assets_req.id)?;
        let root_dir = self.root_dir.clone();
        let speed = self.speed.clone();
        runtime.spawn(async move {
            let _ = execute_image_download(
                &root_dir,
                db,
                http,
                cache,
                assets_req,
                cancel_flag,
                &speed,
            )
            .await;
        });

        Ok(row)
    }

    /// Download all image assets for a manga chapter or illustration task,
    /// reusing cached images on hit and writing `manifest.json`.
    pub(crate) async fn download_assets(
        &self,
        db: &Database,
        http: &HttpClient,
        cache: &ImageCacheManager,
        req: DownloadAssetsRequest,
    ) -> Result<DownloadTaskRow> {
        if req.id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "id",
                reason: "must not be empty".into(),
            });
        }
        let task_id = req.id.clone();
        let cancel_flag = self.register_cancel_flag(&task_id)?;
        let result = execute_image_download(
            &self.root_dir,
            db,
            http,
            cache,
            req,
            cancel_flag.clone(),
            &self.speed,
        )
        .await;
        self.clear_cancel_flag(&task_id, &cancel_flag);
        result
    }

    /// Save a novel chapter's `NovelBlock[]` JSON and download any inline images
    /// into the task's persistent directory.
    pub(crate) async fn save_novel_content(
        &self,
        db: &Database,
        http: &HttpClient,
        cache: &ImageCacheManager,
        req: DownloadNovelRequest,
    ) -> Result<DownloadTaskRow> {
        if req.id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "id",
                reason: "must not be empty".into(),
            });
        }

        let mut blocks: Vec<serde_json::Value> =
            serde_json::from_str(&req.blocks_json).map_err(|error| NativeError::InvalidInput {
                field: "blocksJson",
                reason: format!("invalid novel blocks JSON: {error}"),
            })?;

        let task_dir = self.task_dir_for(&req.id);
        let task_dir_str = task_dir.to_string_lossy().into_owned();
        if db.get_download_task(&req.id)?.is_none() {
            let row = DownloadTaskRow {
                id: req.id.clone(),
                media_id: req.media_id.clone(),
                kind: "novel".into(),
                title: req.title.clone(),
                status: "downloading".into(),
                progress: 0,
                total: 1,
                local_dir: Some(task_dir_str.clone()),
                error_msg: None,
                updated_at: now_ms() as f64,
                chapter_id: Some(req.id.clone()),
                chapter_external_id: None,
                chapter_index: 0,
                byte_size: 0.0,
                payload_json: None,
            };
            db.upsert_download_task(&row)?;
        }

        tokio::fs::create_dir_all(&task_dir)
            .await
            .map_err(|error| NativeError::Unexpected(format!("create download dir: {error}")))?;

        let image_indices: Vec<usize> = blocks
            .iter()
            .enumerate()
            .filter_map(|(idx, block)| {
                if block.get("type").and_then(|v| v.as_str()) == Some("image")
                    && block
                        .get("url")
                        .and_then(|v| v.as_str())
                        .is_some_and(|u| u.starts_with("http://") || u.starts_with("https://"))
                {
                    Some(idx)
                } else {
                    None
                }
            })
            .collect();

        let total_steps = (image_indices.len() as u32).saturating_add(1);
        let mut completed_steps = 0u32;
        let cancel_flag = self.register_cancel_flag(&req.id)?;
        let _ = db.update_download_progress(&req.id, "downloading", 0, total_steps, None);

        for (img_num, block_idx) in image_indices.into_iter().enumerate() {
            if cancel_flag.load(Ordering::SeqCst) {
                self.clear_cancel_flag(&req.id, &cancel_flag);
                let size = dir_byte_size(&task_dir).await;
                let _ = db.update_download_completion(
                    &req.id,
                    "paused",
                    completed_steps,
                    total_steps,
                    Some(&task_dir_str),
                    size,
                    None,
                );
                return db
                    .get_download_task(&req.id)?
                    .ok_or_else(|| NativeError::NotFound { resource: req.id });
            }

            let url = blocks[block_idx]
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_owned();
            let block_referer = blocks[block_idx]
                .get("referer")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned)
                .or_else(|| req.referer.clone());

            match persist_image_to_dir(
                &task_dir,
                &format!("img_{:04}", img_num + 1),
                &url,
                block_referer.as_deref(),
                http,
                cache,
                Some(&self.speed),
            )
            .await
            {
                Ok(entry) => {
                    if let Some(obj) = blocks[block_idx].as_object_mut() {
                        obj.insert("url".into(), serde_json::Value::String(entry.file_url));
                        if entry.width > 0 {
                            obj.insert("width".into(), serde_json::Value::from(entry.width));
                        }
                        if entry.height > 0 {
                            obj.insert("height".into(), serde_json::Value::from(entry.height));
                        }
                    }
                    completed_steps = completed_steps.saturating_add(1);
                    let _ = db.update_download_progress(
                        &req.id,
                        "downloading",
                        completed_steps,
                        total_steps,
                        None,
                    );
                }
                Err(error) => {
                    self.clear_cancel_flag(&req.id, &cancel_flag);
                    let size = dir_byte_size(&task_dir).await;
                    let _ = db.update_download_completion(
                        &req.id,
                        "failed",
                        completed_steps,
                        total_steps,
                        Some(&task_dir_str),
                        size,
                        Some(&error.to_string()),
                    );
                    return Err(error);
                }
            }
        }

        let novel_json = serde_json::to_string(&blocks)
            .map_err(|error| NativeError::Unexpected(format!("serialize novel json: {error}")))?;
        write_atomic(&task_dir.join("novel.json"), novel_json.as_bytes()).await?;
        self.speed.record(novel_json.len() as u64);
        completed_steps = total_steps;
        let total_bytes = dir_byte_size(&task_dir).await;
        self.clear_cancel_flag(&req.id, &cancel_flag);

        db.update_download_completion(
            &req.id,
            "completed",
            completed_steps,
            total_steps,
            Some(&task_dir_str),
            total_bytes,
            None,
        )?;

        db.get_download_task(&req.id)?
            .ok_or_else(|| NativeError::NotFound { resource: req.id })
    }

    /// Persist a work's cover image in `downloads/covers/` (reusing image cache on hit).
    pub(crate) async fn cache_cover(
        &self,
        http: &HttpClient,
        cache: &ImageCacheManager,
        req: DownloadCoverRequest,
    ) -> Result<Option<String>> {
        if req.media_id.trim().is_empty() || req.url.trim().is_empty() {
            return Ok(None);
        }
        if let Some(existing) = self.get_cover(&req.media_id).await {
            return Ok(Some(existing));
        }
        let covers_dir = self.covers_dir();
        tokio::fs::create_dir_all(&covers_dir)
            .await
            .map_err(|error| NativeError::Unexpected(format!("create covers dir: {error}")))?;
        let stem = self.cover_stem_for(&req.media_id);
        let entry = persist_image_to_dir(
            &covers_dir,
            &stem,
            &req.url,
            req.referer.as_deref(),
            http,
            cache,
            None,
        )
        .await?;
        Ok(Some(entry.file_url))
    }

    /// Return the `file://` URL of a persisted offline cover if present on disk.
    pub(crate) async fn get_cover(&self, media_id: &str) -> Option<String> {
        if media_id.trim().is_empty() {
            return None;
        }
        let covers_dir = self.covers_dir();
        let stem = self.cover_stem_for(media_id);
        for ext in COVER_EXTENSIONS {
            let candidate = covers_dir.join(format!("{stem}.{ext}"));
            if tokio::fs::try_exists(&candidate).await.unwrap_or(false) {
                return path_to_file_url(&candidate).ok();
            }
        }
        None
    }

    /// Read `manifest.json` (manga/illustration) or `novel.json` (novel) for a completed task.
    pub(crate) async fn read_content(&self, db: &Database, id: &str) -> Result<Option<String>> {
        let Some(task) = db.get_download_task(id)? else {
            return Ok(None);
        };
        if task.status != "completed" {
            return Ok(None);
        }
        let Some(local_dir) = task.local_dir else {
            return Ok(None);
        };
        let dir = PathBuf::from(local_dir);
        let target = if task.kind == "novel" {
            dir.join("novel.json")
        } else {
            dir.join("manifest.json")
        };
        if !tokio::fs::try_exists(&target).await.unwrap_or(false) {
            return Ok(None);
        }
        let raw = tokio::fs::read_to_string(&target)
            .await
            .map_err(|error| NativeError::Unexpected(format!("read offline content: {error}")))?;
        Ok(Some(raw))
    }

    pub(crate) fn pause(&self, db: &Database, id: &str) -> Result<()> {
        if let Some(flag) = self.lock_flags()?.remove(id) {
            flag.store(true, Ordering::SeqCst);
        }
        if let Some(existing) = db.get_download_task(id)?
            && (existing.status == "queued" || existing.status == "downloading")
        {
            db.update_download_progress(id, "paused", existing.progress, existing.total, None)?;
        }
        Ok(())
    }

    pub(crate) fn pause_all(&self, db: &Database) -> Result<()> {
        {
            let mut flags = self.lock_flags()?;
            for (_, flag) in flags.drain() {
                flag.store(true, Ordering::SeqCst);
            }
        }
        db.pause_all_active_downloads()
    }

    pub(crate) fn resume(&self, db: &Database, id: &str) -> Result<()> {
        db.resume_download_task(id)
    }

    pub(crate) fn resume_all(&self, db: &Database, include_failed: bool) -> Result<()> {
        db.resume_all_downloads(include_failed)
    }

    pub(crate) async fn remove(&self, db: &Database, id: &str) -> Result<()> {
        if let Some(flag) = self.lock_flags()?.remove(id) {
            flag.store(true, Ordering::SeqCst);
        }
        if let Some(existing) = db.get_download_task(id)?
            && let Some(dir) = existing.local_dir
        {
            let _ = tokio::fs::remove_dir_all(dir).await;
        }
        db.delete_download_task(id)
    }

    pub(crate) async fn remove_media(&self, db: &Database, media_id: &str) -> Result<()> {
        let tasks = db.list_download_tasks_by_media(media_id)?;
        {
            let mut flags = self.lock_flags()?;
            for task in &tasks {
                if let Some(flag) = flags.remove(&task.id) {
                    flag.store(true, Ordering::SeqCst);
                }
            }
        }
        for task in tasks {
            if let Some(dir) = task.local_dir {
                let _ = tokio::fs::remove_dir_all(dir).await;
            }
        }
        let covers_dir = self.covers_dir();
        let stem = self.cover_stem_for(media_id);
        for ext in COVER_EXTENSIONS {
            let candidate = covers_dir.join(format!("{stem}.{ext}"));
            let _ = tokio::fs::remove_file(candidate).await;
        }
        db.delete_download_tasks_by_media(media_id)
    }

    pub(crate) async fn clear_all(&self, db: &Database) -> Result<()> {
        {
            let mut flags = self.lock_flags()?;
            for (_, flag) in flags.drain() {
                flag.store(true, Ordering::SeqCst);
            }
        }
        if tokio::fs::try_exists(&self.root_dir).await.unwrap_or(false) {
            let _ = tokio::fs::remove_dir_all(&self.root_dir).await;
        }
        db.clear_download_tasks()
    }

    fn lock_flags(&self) -> Result<std::sync::MutexGuard<'_, HashMap<String, Arc<AtomicBool>>>> {
        self.cancel_flags
            .lock()
            .map_err(|_| NativeError::Unexpected("download queue lock poisoned".into()))
    }
}

async fn execute_image_download(
    root_dir: &Path,
    db: &Database,
    http: &HttpClient,
    cache: &ImageCacheManager,
    req: DownloadAssetsRequest,
    cancel_flag: Arc<AtomicBool>,
    speed: &SpeedMeter,
) -> Result<DownloadTaskRow> {
    let dir_hash = data_encoding::HEXLOWER.encode(&Sha256::digest(req.id.as_bytes()));
    let task_dir = root_dir.join("tasks").join(&dir_hash[..24]);
    let task_dir_str = task_dir.to_string_lossy().into_owned();
    let total = req.assets.len() as u32;

    if db.get_download_task(&req.id)?.is_none() {
        let row = DownloadTaskRow {
            id: req.id.clone(),
            media_id: req.media_id.clone(),
            kind: req.kind.clone(),
            title: req.title.clone(),
            status: "downloading".into(),
            progress: 0,
            total,
            local_dir: Some(task_dir_str.clone()),
            error_msg: None,
            updated_at: now_ms() as f64,
            chapter_id: Some(req.id.clone()),
            chapter_external_id: None,
            chapter_index: 0,
            byte_size: 0.0,
            payload_json: None,
        };
        db.upsert_download_task(&row)?;
    }

    if let Err(error) = tokio::fs::create_dir_all(&task_dir).await {
        let msg = format!("create download dir: {error}");
        let _ = db.update_download_completion(
            &req.id,
            "failed",
            0,
            total,
            Some(&task_dir_str),
            0,
            Some(&msg),
        );
        return Err(NativeError::Unexpected(msg));
    }

    let _ = db.update_download_progress(&req.id, "downloading", 0, total, None);

    let mut entries = Vec::with_capacity(req.assets.len());
    let mut completed = 0u32;

    for (index, asset) in req.assets.iter().enumerate() {
        if cancel_flag.load(Ordering::SeqCst) {
            let size = dir_byte_size(&task_dir).await;
            let _ = db.update_download_completion(
                &req.id,
                "paused",
                completed,
                total,
                Some(&task_dir_str),
                size,
                None,
            );
            return db
                .get_download_task(&req.id)?
                .ok_or_else(|| NativeError::NotFound { resource: req.id });
        }

        let stem = asset
            .file_name
            .as_deref()
            .map(str::trim)
            .filter(|name| !name.is_empty() && !name.contains('/') && !name.contains('\\'))
            .map(|name| {
                Path::new(name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or(name)
                    .to_owned()
            })
            .unwrap_or_else(|| format!("{:04}", index + 1));

        match persist_image_to_dir(
            &task_dir,
            &stem,
            &asset.url,
            asset.referer.as_deref(),
            http,
            cache,
            Some(speed),
        )
        .await
        {
            Ok(entry) => {
                entries.push(entry);
                completed = completed.saturating_add(1);
                let _ = db.update_download_progress(&req.id, "downloading", completed, total, None);
            }
            Err(error) => {
                let size = dir_byte_size(&task_dir).await;
                let _ = db.update_download_completion(
                    &req.id,
                    "failed",
                    completed,
                    total,
                    Some(&task_dir_str),
                    size,
                    Some(&error.to_string()),
                );
                return Err(error);
            }
        }
    }

    let manifest = OfflineImageManifest {
        kind: req.kind.clone(),
        pages: entries,
    };
    let manifest_json = serde_json::to_string(&manifest)
        .map_err(|error| NativeError::Unexpected(format!("serialize manifest: {error}")))?;
    write_atomic(&task_dir.join("manifest.json"), manifest_json.as_bytes()).await?;

    let total_bytes = dir_byte_size(&task_dir).await;
    db.update_download_completion(
        &req.id,
        "completed",
        completed,
        total,
        Some(&task_dir_str),
        total_bytes,
        None,
    )?;

    db.get_download_task(&req.id)?
        .ok_or_else(|| NativeError::NotFound { resource: req.id })
}

async fn persist_image_to_dir(
    dir: &Path,
    stem: &str,
    url: &str,
    referer: Option<&str>,
    http: &HttpClient,
    cache: &ImageCacheManager,
    speed: Option<&SpeedMeter>,
) -> Result<OfflineImageEntry> {
    // 1. Resume existing already-downloaded file in target directory if present.
    for ext in COVER_EXTENSIONS {
        let existing = dir.join(format!("{stem}.{ext}"));
        if tokio::fs::try_exists(&existing).await.unwrap_or(false)
            && let Ok(info) = inspect_cached_file(&existing, true).await
        {
            return Ok(OfflineImageEntry {
                file_name: format!("{stem}.{ext}"),
                file_url: info.file_url,
                width: info.width,
                height: info.height,
                byte_size: info.byte_size as u64,
                mime_type: info.mime_type,
                original_url: url.to_owned(),
            });
        }
    }

    // 2. Reuse from ImageCache on hit to avoid redundant network requests.
    if let Some(cached_path) = cache.find_cached_file_for_url(url).await
        && let Ok(info) = inspect_cached_file(&cached_path, true).await
    {
        let ext = extension_for_mime(&info.mime_type);
        let file_name = format!("{stem}.{ext}");
        let target_path = dir.join(&file_name);
        let tmp_path = dir.join(format!("{stem}.tmp"));
        if tokio::fs::copy(&cached_path, &tmp_path).await.is_ok()
            && tokio::fs::rename(&tmp_path, &target_path).await.is_ok()
        {
            return Ok(OfflineImageEntry {
                file_name,
                file_url: path_to_file_url(&target_path)?,
                width: info.width,
                height: info.height,
                byte_size: info.byte_size as u64,
                mime_type: info.mime_type,
                original_url: url.to_owned(),
            });
        }
        let _ = tokio::fs::remove_file(&tmp_path).await;
    }

    // 3. Fetch via shared HttpClient (including E-Hentai /s/ and JM descrambling).
    let (bytes, mime, width, height) = fetch_image_bytes(http, url, referer, Some(25_000)).await?;
    if let Some(meter) = speed {
        meter.record(bytes.len() as u64);
    }
    let ext = extension_for_mime(&mime);
    let file_name = format!("{stem}.{ext}");
    let target_path = dir.join(&file_name);
    write_atomic(&target_path, &bytes).await?;

    Ok(OfflineImageEntry {
        file_name,
        file_url: path_to_file_url(&target_path)?,
        width,
        height,
        byte_size: bytes.len() as u64,
        mime_type: mime,
        original_url: url.to_owned(),
    })
}

async fn write_atomic(target: &Path, bytes: &[u8]) -> Result<()> {
    let tmp = target.with_extension("tmp");
    tokio::fs::write(&tmp, bytes)
        .await
        .map_err(|error| NativeError::Unexpected(format!("write file: {error}")))?;
    if let Err(error) = tokio::fs::rename(&tmp, target).await {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(NativeError::Unexpected(format!("commit file: {error}")));
    }
    Ok(())
}

async fn dir_byte_size(dir: &Path) -> u64 {
    let mut total = 0u64;
    let Ok(mut entries) = tokio::fs::read_dir(dir).await else {
        return 0;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        if let Ok(meta) = entry.metadata().await
            && meta.is_file()
        {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image_cache::ImageResolveRequest;
    use std::sync::atomic::AtomicUsize;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn sample_png(width: u32, height: u32) -> Vec<u8> {
        let rgba = vec![0x88u8; (width * height * 4) as usize];
        nsh_core::image::rgba_png(width, height, &rgba)
    }

    async fn spawn_server(body: Vec<u8>) -> (String, Arc<AtomicUsize>) {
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
                    let mut buf = vec![0u8; 1024];
                    let _ = socket.read(&mut buf).await;
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(header.as_bytes()).await;
                    let _ = socket.write_all(&body).await;
                });
            }
        });
        (format!("http://{addr}/page.png"), hits)
    }

    #[tokio::test]
    async fn downloads_manga_reuses_image_cache_and_reads_manifest() {
        let tmp = std::env::temp_dir().join(format!("zaobi-dl-test-{}", now_ms()));
        let cache = ImageCacheManager::new(tmp.join("cache"), 10 * 1024 * 1024);
        let manager = DownloadManager::new(tmp.join("downloads"));
        let db = Database::open_in_memory().unwrap();
        let http = HttpClient::default();
        http.ech_use_direct().unwrap();

        let (url, hits) = spawn_server(sample_png(16, 24)).await;

        // Prime image cache first.
        let _ = cache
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
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        // Download should copy from cache with zero additional network hits.
        let row = manager
            .download_assets(
                &db,
                &http,
                &cache,
                DownloadAssetsRequest {
                    id: "src:1:ch1".into(),
                    media_id: "src:1".into(),
                    kind: "manga".into(),
                    title: "Chapter 1".into(),
                    assets: vec![DownloadAssetInput {
                        url: url.clone(),
                        referer: None,
                        file_name: Some("0001.png".into()),
                    }],
                },
            )
            .await
            .unwrap();
        assert_eq!(row.status, "completed");
        assert!(row.byte_size > 0.0);
        assert_eq!(hits.load(Ordering::SeqCst), 1);

        let manifest_raw = manager
            .read_content(&db, "src:1:ch1")
            .await
            .unwrap()
            .expect("manifest should exist");
        let manifest: OfflineImageManifest = serde_json::from_str(&manifest_raw).unwrap();
        assert_eq!(manifest.pages.len(), 1);
        assert_eq!(manifest.pages[0].width, 16);
        assert_eq!(manifest.pages[0].height, 24);
        assert!(manifest.pages[0].file_url.starts_with("file://"));

        // Clearing image cache must NOT affect downloaded files.
        let _ = cache.clear().await.unwrap();
        assert!(manager.read_content(&db, "src:1:ch1").await.unwrap().is_some());

        manager.remove_media(&db, "src:1").await.unwrap();
        assert!(db.list_download_tasks().unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn saves_novel_blocks_and_localizes_inline_images() {
        let tmp = std::env::temp_dir().join(format!("zaobi-novel-dl-test-{}", now_ms()));
        let cache = ImageCacheManager::new(tmp.join("cache"), 10 * 1024 * 1024);
        let manager = DownloadManager::new(tmp.join("downloads"));
        let db = Database::open_in_memory().unwrap();
        let http = HttpClient::default();
        http.ech_use_direct().unwrap();

        let (img_url, _) = spawn_server(sample_png(32, 32)).await;
        let blocks = serde_json::json!([
            { "type": "text", "text": "Hello offline novel." },
            { "type": "image", "url": img_url }
        ]);

        let row = manager
            .save_novel_content(
                &db,
                &http,
                &cache,
                DownloadNovelRequest {
                    id: "novel:1:ch1".into(),
                    media_id: "novel:1".into(),
                    title: "Ch 1".into(),
                    blocks_json: blocks.to_string(),
                    referer: None,
                },
            )
            .await
            .unwrap();
        assert_eq!(row.status, "completed");
        assert!(row.byte_size > 0.0);

        let saved = manager
            .read_content(&db, "novel:1:ch1")
            .await
            .unwrap()
            .expect("novel.json should exist");
        let parsed: Vec<serde_json::Value> = serde_json::from_str(&saved).unwrap();
        assert_eq!(parsed[0]["text"], "Hello offline novel.");
        assert!(
            parsed[1]["url"]
                .as_str()
                .unwrap()
                .starts_with("file://")
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
