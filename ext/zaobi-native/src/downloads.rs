//! Background offline download queue backed by SQLite (`download_tasks`)
//! and the shared DoH + ECH `HttpClient`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use nsh_core::prelude::JsObject;
use sha2::{Digest, Sha256};
use url::Url;

use crate::db::{Database, DownloadTaskRow, default_data_dir, now_ms};
use crate::ehentai;
use crate::error::{NativeError, Result};
use crate::http::HttpClient;

/// Asset entry included in a download task.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadAssetInput {
    pub url: String,
    pub referer: Option<String>,
    pub file_name: Option<String>,
}

/// Request payload for `Downloads.enqueue`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadEnqueueRequest {
    pub id: String,
    pub media_id: String,
    pub kind: String,
    pub title: String,
    pub assets: Vec<DownloadAssetInput>,
}

/// Process-wide download queue coordinator.
pub(crate) struct DownloadManager {
    root_dir: PathBuf,
    cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl Default for DownloadManager {
    fn default() -> Self {
        Self {
            root_dir: default_data_dir().join("downloads"),
            cancel_flags: Mutex::new(HashMap::new()),
        }
    }
}

impl DownloadManager {
    pub(crate) fn enqueue(
        &self,
        db: &'static Database,
        http: &'static HttpClient,
        runtime: &tokio::runtime::Runtime,
        req: DownloadEnqueueRequest,
    ) -> Result<DownloadTaskRow> {
        if req.id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "id",
                reason: "must not be empty".into(),
            });
        }

        let dir_hash = data_encoding::HEXLOWER.encode(&Sha256::digest(req.id.as_bytes()));
        let task_dir = self.root_dir.join(&dir_hash[..24]);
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
        };
        db.upsert_download_task(&row)?;

        if total == 0 {
            return Ok(row);
        }

        let cancel_flag = Arc::new(AtomicBool::new(false));
        {
            let mut flags = self.lock_flags()?;
            if let Some(prev) = flags.insert(req.id.clone(), cancel_flag.clone()) {
                prev.store(true, Ordering::SeqCst);
            }
        }

        let task_id = req.id.clone();
        let assets = req.assets;
        runtime.spawn(async move {
            let _ = db.update_download_progress(&task_id, "downloading", 0, total, None);
            if let Err(error) = tokio::fs::create_dir_all(&task_dir).await {
                let _ = db.update_download_progress(
                    &task_id,
                    "failed",
                    0,
                    total,
                    Some(&format!("create download dir: {error}")),
                );
                return;
            }

            let mut completed = 0u32;
            for (index, asset) in assets.iter().enumerate() {
                if cancel_flag.load(Ordering::SeqCst) {
                    let _ = db.update_download_progress(&task_id, "paused", completed, total, None);
                    return;
                }

                let file_name = asset
                    .file_name
                    .as_deref()
                    .map(str::trim)
                    .filter(|name| !name.is_empty() && !name.contains('/') && !name.contains('\\'))
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("{:04}.bin", index + 1));
                let target_path = task_dir.join(file_name);

                if tokio::fs::try_exists(&target_path).await.unwrap_or(false) {
                    completed = completed.saturating_add(1);
                    let _ = db.update_download_progress(
                        &task_id,
                        "downloading",
                        completed,
                        total,
                        None,
                    );
                    continue;
                }

                let fetched = match Url::parse(asset.url.trim()) {
                    Ok(url) if ehentai::is_image_page(&url) => {
                        ehentai::fetch_image(http, &url, Some(20_000)).await
                    }
                    _ => {
                        http.fetch_bytes(&asset.url, asset.referer.as_deref(), Some(20_000))
                            .await
                    }
                };
                match fetched {
                    Ok(resp) => {
                        if let Err(error) = tokio::fs::write(&target_path, &resp.bytes).await {
                            let _ = db.update_download_progress(
                                &task_id,
                                "failed",
                                completed,
                                total,
                                Some(&format!("write file: {error}")),
                            );
                            return;
                        }
                        completed = completed.saturating_add(1);
                        let _ = db.update_download_progress(
                            &task_id,
                            "downloading",
                            completed,
                            total,
                            None,
                        );
                    }
                    Err(error) => {
                        let _ = db.update_download_progress(
                            &task_id,
                            "failed",
                            completed,
                            total,
                            Some(&error.to_string()),
                        );
                        return;
                    }
                }
            }

            let _ = db.update_download_progress(&task_id, "completed", completed, total, None);
        });

        Ok(row)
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

    fn lock_flags(&self) -> Result<std::sync::MutexGuard<'_, HashMap<String, Arc<AtomicBool>>>> {
        self.cancel_flags
            .lock()
            .map_err(|_| NativeError::Unexpected("download queue lock poisoned".into()))
    }
}
