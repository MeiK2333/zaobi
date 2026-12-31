//! SQLite persistence for `zaobi` (media cache, library, reading history,
//! offline download tasks, key-value settings, and JSON backup import/export).

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use nsh_core::prelude::JsObject;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::error::{NativeError, Result};

const BACKUP_VERSION: u32 = 1;

/// Row returned by `Db.listLibrary`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct LibraryRow {
    pub media_id: String,
    pub category: String,
    pub added_at: f64,
    pub updated_at: f64,
    pub media_json: Option<String>,
}

/// Write payload for `Db.saveHistory`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct HistoryWriteRequest {
    pub media_id: String,
    pub chapter_id: Option<String>,
    pub chapter_title: Option<String>,
    pub position_json: String,
    pub last_read_at: Option<f64>,
}

/// Row returned by `Db.listHistory`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct HistoryRow {
    pub media_id: String,
    pub chapter_id: Option<String>,
    pub chapter_title: Option<String>,
    pub position_json: String,
    pub last_read_at: f64,
    pub updated_at: f64,
    pub media_json: Option<String>,
}

/// Write payload for `Db.saveDetailSnapshot`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DetailSnapshotRequest {
    pub media_id: String,
    pub item_json: String,
    pub chapters_json: Option<String>,
    pub images_json: Option<String>,
}

/// Row returned by `Db.getDetailSnapshot`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DetailSnapshotRow {
    pub media_id: String,
    pub item_json: Option<String>,
    pub chapters_json: Option<String>,
    pub images_json: Option<String>,
    pub updated_at: f64,
}

/// Row returned by `Downloads.list` and `Downloads.enqueue`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct DownloadTaskRow {
    pub id: String,
    pub media_id: String,
    pub kind: String,
    pub title: String,
    pub status: String,
    pub progress: u32,
    pub total: u32,
    pub local_dir: Option<String>,
    pub error_msg: Option<String>,
    pub updated_at: f64,
    pub chapter_id: Option<String>,
    pub chapter_external_id: Option<String>,
    pub chapter_index: u32,
    pub byte_size: f64,
    pub payload_json: Option<String>,
}

/// Summary returned by `Db.importBackupJson`.
#[derive(Debug, Clone, PartialEq, JsObject)]
pub struct BackupImportResult {
    pub media_count: u32,
    pub library_count: u32,
    pub history_count: u32,
    pub settings_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MediaPayload {
    id: String,
    #[serde(rename = "sourceId")]
    source_id: String,
    #[serde(rename = "externalId")]
    external_id: String,
    kind: String,
    title: String,
    #[serde(rename = "coverUrl")]
    cover_url: String,
    #[serde(rename = "updatedAt", default)]
    updated_at: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
struct BackupEnvelope {
    version: u32,
    exported_at: i64,
    media_items: Vec<BackupMediaRow>,
    library_entries: Vec<BackupLibraryRow>,
    read_history: Vec<BackupHistoryRow>,
    kv_settings: Vec<BackupSettingRow>,
}

#[derive(Debug, Serialize, Deserialize)]
struct BackupMediaRow {
    id: String,
    source_id: String,
    external_id: String,
    kind: String,
    title: String,
    cover_url: String,
    meta_json: String,
    updated_at: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct BackupLibraryRow {
    media_id: String,
    category: String,
    added_at: i64,
    updated_at: i64,
    deleted_at: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
struct BackupHistoryRow {
    media_id: String,
    chapter_id: Option<String>,
    chapter_title: Option<String>,
    position_json: String,
    last_read_at: i64,
    updated_at: i64,
}

#[derive(Debug, Serialize, Deserialize)]
struct BackupSettingRow {
    key: String,
    value_json: String,
    updated_at: i64,
}

/// Process-wide SQLite store.
pub(crate) struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub(crate) fn open_default() -> Result<Self> {
        Self::open_at(&default_db_path())
    }

    pub(crate) fn open_at(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| NativeError::Unexpected(format!("create db dir: {error}")))?;
        }
        let conn = Connection::open(path)
            .map_err(|error| NativeError::Unexpected(format!("open sqlite db: {error}")))?;
        Self::init_connection(conn)
    }

    #[cfg(test)]
    pub(crate) fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()
            .map_err(|error| NativeError::Unexpected(format!("open memory sqlite db: {error}")))?;
        Self::init_connection(conn)
    }

    fn init_connection(conn: Connection) -> Result<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = OFF;

             CREATE TABLE IF NOT EXISTS media_items (
               id           TEXT PRIMARY KEY,
               source_id    TEXT NOT NULL,
               external_id  TEXT NOT NULL,
               kind         TEXT NOT NULL,
               title        TEXT NOT NULL,
               cover_url    TEXT NOT NULL,
               meta_json    TEXT NOT NULL,
               updated_at   INTEGER NOT NULL
             );

             CREATE TABLE IF NOT EXISTS library_entries (
               media_id     TEXT PRIMARY KEY,
               category     TEXT NOT NULL DEFAULT 'default',
               added_at     INTEGER NOT NULL,
               updated_at   INTEGER NOT NULL,
               deleted_at   INTEGER
             );

             CREATE TABLE IF NOT EXISTS read_history (
               media_id       TEXT PRIMARY KEY,
               chapter_id     TEXT,
               chapter_title  TEXT,
               position_json  TEXT NOT NULL,
               last_read_at   INTEGER NOT NULL,
               updated_at     INTEGER NOT NULL
             );

             CREATE TABLE IF NOT EXISTS download_tasks (
               id                  TEXT PRIMARY KEY,
               media_id            TEXT NOT NULL,
               kind                TEXT NOT NULL,
               title               TEXT NOT NULL DEFAULT '',
               status              TEXT NOT NULL,
               progress            INTEGER NOT NULL DEFAULT 0,
               total               INTEGER NOT NULL DEFAULT 0,
               local_dir           TEXT,
               error_msg           TEXT,
               updated_at          INTEGER NOT NULL,
               chapter_id          TEXT,
               chapter_external_id TEXT,
               chapter_index       INTEGER NOT NULL DEFAULT 0,
               byte_size           INTEGER NOT NULL DEFAULT 0,
               payload_json        TEXT
             );

             CREATE TABLE IF NOT EXISTS media_snapshots (
               media_id      TEXT PRIMARY KEY,
               chapters_json TEXT,
               images_json   TEXT,
               updated_at    INTEGER NOT NULL
             );

             CREATE TABLE IF NOT EXISTS kv_settings (
               key          TEXT PRIMARY KEY,
               value_json   TEXT NOT NULL,
               updated_at   INTEGER NOT NULL
             );",
        )
        .map_err(|error| NativeError::Unexpected(format!("init sqlite schema: {error}")))?;

        // Migrate existing databases created before download metadata columns existed.
        for (column, col_type) in [
            ("chapter_id", "TEXT"),
            ("chapter_external_id", "TEXT"),
            ("chapter_index", "INTEGER NOT NULL DEFAULT 0"),
            ("byte_size", "INTEGER NOT NULL DEFAULT 0"),
            ("payload_json", "TEXT"),
        ] {
            let mut stmt = conn
                .prepare("PRAGMA table_info(download_tasks)")
                .map_err(db_err)?;
            let exists = stmt
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(db_err)?
                .filter_map(std::result::Result::ok)
                .any(|name| name == column);
            if !exists {
                conn.execute(
                    &format!("ALTER TABLE download_tasks ADD COLUMN {column} {col_type}"),
                    [],
                )
                .map_err(db_err)?;
            }
        }

        // On cold start, any previously active/queued tasks stay paused until resumed by the user.
        conn.execute(
            "UPDATE download_tasks SET status = 'paused' WHERE status IN ('queued', 'downloading')",
            [],
        )
        .map_err(db_err)?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub(crate) fn upsert_media(&self, item_json: &str) -> Result<()> {
        let parsed: MediaPayload =
            serde_json::from_str(item_json).map_err(|error| NativeError::InvalidInput {
                field: "itemJson",
                reason: format!("invalid media JSON: {error}"),
            })?;
        let now = now_ms();
        let updated_at = parsed.updated_at.unwrap_or(now);
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO media_items (id, source_id, external_id, kind, title, cover_url, meta_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
               source_id = excluded.source_id,
               external_id = excluded.external_id,
               kind = excluded.kind,
               title = excluded.title,
               cover_url = excluded.cover_url,
               meta_json = excluded.meta_json,
               updated_at = excluded.updated_at",
            params![
                parsed.id,
                parsed.source_id,
                parsed.external_id,
                parsed.kind,
                parsed.title,
                parsed.cover_url,
                item_json,
                updated_at
            ],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn save_detail_snapshot(&self, req: DetailSnapshotRequest) -> Result<()> {
        if req.media_id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "mediaId",
                reason: "must not be empty".into(),
            });
        }
        self.upsert_media(&req.item_json)?;
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO media_snapshots (media_id, chapters_json, images_json, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(media_id) DO UPDATE SET
               chapters_json = COALESCE(excluded.chapters_json, media_snapshots.chapters_json),
               images_json = COALESCE(excluded.images_json, media_snapshots.images_json),
               updated_at = excluded.updated_at",
            params![req.media_id, req.chapters_json, req.images_json, now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn get_detail_snapshot(&self, media_id: &str) -> Result<Option<DetailSnapshotRow>> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT s.media_id, m.meta_json, s.chapters_json, s.images_json, s.updated_at
             FROM media_snapshots s
             LEFT JOIN media_items m ON m.id = s.media_id
             WHERE s.media_id = ?1",
            params![media_id],
            |row| {
                Ok(DetailSnapshotRow {
                    media_id: row.get(0)?,
                    item_json: row.get(1)?,
                    chapters_json: row.get(2)?,
                    images_json: row.get(3)?,
                    updated_at: row.get::<_, i64>(4)? as f64,
                })
            },
        )
        .optional()
        .map_err(db_err)
    }

    pub(crate) fn get_media(&self, id: &str) -> Result<Option<String>> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT meta_json FROM media_items WHERE id = ?1",
            params![id],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(db_err)
    }

    pub(crate) fn add_to_library(&self, media_id: &str, category: Option<&str>) -> Result<()> {
        if media_id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "mediaId",
                reason: "must not be empty".into(),
            });
        }
        let cat = category
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or("default");
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO library_entries (media_id, category, added_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, ?3, NULL)
             ON CONFLICT(media_id) DO UPDATE SET
               category = excluded.category,
               updated_at = excluded.updated_at,
               deleted_at = NULL",
            params![media_id, cat, now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn remove_from_library(&self, media_id: &str) -> Result<()> {
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "UPDATE library_entries SET deleted_at = ?2, updated_at = ?2 WHERE media_id = ?1",
            params![media_id, now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn is_in_library(&self, media_id: &str) -> Result<bool> {
        let conn = self.lock()?;
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM library_entries WHERE media_id = ?1 AND deleted_at IS NULL",
                params![media_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_err)?;
        Ok(exists.is_some())
    }

    pub(crate) fn list_library(&self, kind: Option<&str>) -> Result<Vec<LibraryRow>> {
        let conn = self.lock()?;
        let filter_kind = kind.map(str::trim).filter(|v| !v.is_empty() && *v != "all");
        let mut rows_out = Vec::new();
        if let Some(kind_value) = filter_kind {
            let mut stmt = conn
                .prepare(
                    "SELECT l.media_id, l.category, l.added_at, l.updated_at, m.meta_json
                     FROM library_entries l
                     LEFT JOIN media_items m ON m.id = l.media_id
                     WHERE l.deleted_at IS NULL AND m.kind = ?1
                     ORDER BY l.added_at DESC",
                )
                .map_err(db_err)?;
            let mapped = stmt
                .query_map(params![kind_value], map_library_row)
                .map_err(db_err)?;
            for row in mapped {
                rows_out.push(row.map_err(db_err)?);
            }
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT l.media_id, l.category, l.added_at, l.updated_at, m.meta_json
                     FROM library_entries l
                     LEFT JOIN media_items m ON m.id = l.media_id
                     WHERE l.deleted_at IS NULL
                     ORDER BY l.added_at DESC",
                )
                .map_err(db_err)?;
            let mapped = stmt.query_map([], map_library_row).map_err(db_err)?;
            for row in mapped {
                rows_out.push(row.map_err(db_err)?);
            }
        }
        Ok(rows_out)
    }

    pub(crate) fn save_history(&self, req: HistoryWriteRequest) -> Result<()> {
        if req.media_id.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "mediaId",
                reason: "must not be empty".into(),
            });
        }
        let now = now_ms();
        let last_read = req.last_read_at.map(|v| v as i64).unwrap_or(now);
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO read_history (media_id, chapter_id, chapter_title, position_json, last_read_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(media_id) DO UPDATE SET
               chapter_id = excluded.chapter_id,
               chapter_title = excluded.chapter_title,
               position_json = excluded.position_json,
               last_read_at = excluded.last_read_at,
               updated_at = excluded.updated_at",
            params![
                req.media_id,
                req.chapter_id,
                req.chapter_title,
                req.position_json,
                last_read,
                now
            ],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn list_history(
        &self,
        kind: Option<&str>,
        limit: Option<u32>,
    ) -> Result<Vec<HistoryRow>> {
        let conn = self.lock()?;
        let filter_kind = kind.map(str::trim).filter(|v| !v.is_empty() && *v != "all");
        let limit_val = limit.unwrap_or(200) as i64;
        let mut rows_out = Vec::new();
        if let Some(kind_value) = filter_kind {
            let mut stmt = conn
                .prepare(
                    "SELECT h.media_id, h.chapter_id, h.chapter_title, h.position_json, h.last_read_at, h.updated_at, m.meta_json
                     FROM read_history h
                     LEFT JOIN media_items m ON m.id = h.media_id
                     WHERE m.kind = ?1
                     ORDER BY h.last_read_at DESC
                     LIMIT ?2",
                )
                .map_err(db_err)?;
            let mapped = stmt
                .query_map(params![kind_value, limit_val], map_history_row)
                .map_err(db_err)?;
            for row in mapped {
                rows_out.push(row.map_err(db_err)?);
            }
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT h.media_id, h.chapter_id, h.chapter_title, h.position_json, h.last_read_at, h.updated_at, m.meta_json
                     FROM read_history h
                     LEFT JOIN media_items m ON m.id = h.media_id
                     ORDER BY h.last_read_at DESC
                     LIMIT ?1",
                )
                .map_err(db_err)?;
            let mapped = stmt
                .query_map(params![limit_val], map_history_row)
                .map_err(db_err)?;
            for row in mapped {
                rows_out.push(row.map_err(db_err)?);
            }
        }
        Ok(rows_out)
    }

    pub(crate) fn remove_history(&self, media_id: &str) -> Result<()> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM read_history WHERE media_id = ?1",
            params![media_id],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn clear_history(&self) -> Result<()> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM read_history", [])
            .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT value_json FROM kv_settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(db_err)
    }

    pub(crate) fn set_setting(&self, key: &str, value_json: &str) -> Result<()> {
        if key.trim().is_empty() {
            return Err(NativeError::InvalidInput {
                field: "key",
                reason: "must not be empty".into(),
            });
        }
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO kv_settings (key, value_json, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = excluded.updated_at",
            params![key, value_json, now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn upsert_download_task(&self, task: &DownloadTaskRow) -> Result<()> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO download_tasks (
               id, media_id, kind, title, status, progress, total, local_dir, error_msg,
               updated_at, chapter_id, chapter_external_id, chapter_index, byte_size, payload_json
             )
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
             ON CONFLICT(id) DO UPDATE SET
               media_id = excluded.media_id,
               kind = excluded.kind,
               title = excluded.title,
               status = excluded.status,
               progress = excluded.progress,
               total = excluded.total,
               local_dir = COALESCE(excluded.local_dir, download_tasks.local_dir),
               error_msg = excluded.error_msg,
               updated_at = excluded.updated_at,
               chapter_id = COALESCE(excluded.chapter_id, download_tasks.chapter_id),
               chapter_external_id = COALESCE(excluded.chapter_external_id, download_tasks.chapter_external_id),
               chapter_index = excluded.chapter_index,
               byte_size = excluded.byte_size,
               payload_json = COALESCE(excluded.payload_json, download_tasks.payload_json)",
            params![
                task.id,
                task.media_id,
                task.kind,
                task.title,
                task.status,
                task.progress as i64,
                task.total as i64,
                task.local_dir,
                task.error_msg,
                task.updated_at as i64,
                task.chapter_id,
                task.chapter_external_id,
                task.chapter_index as i64,
                task.byte_size.max(0.0) as i64,
                task.payload_json,
            ],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn update_download_progress(
        &self,
        id: &str,
        status: &str,
        progress: u32,
        total: u32,
        error_msg: Option<&str>,
    ) -> Result<()> {
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "UPDATE download_tasks
             SET status = ?2, progress = ?3, total = ?4, error_msg = ?5, updated_at = ?6
             WHERE id = ?1",
            params![id, status, progress as i64, total as i64, error_msg, now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn update_download_completion(
        &self,
        id: &str,
        status: &str,
        progress: u32,
        total: u32,
        local_dir: Option<&str>,
        byte_size: u64,
        error_msg: Option<&str>,
    ) -> Result<()> {
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "UPDATE download_tasks
             SET status = ?2,
                 progress = ?3,
                 total = ?4,
                 local_dir = COALESCE(?5, local_dir),
                 byte_size = ?6,
                 error_msg = ?7,
                 updated_at = ?8
             WHERE id = ?1",
            params![
                id,
                status,
                progress as i64,
                total as i64,
                local_dir,
                byte_size as i64,
                error_msg,
                now
            ],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn get_download_task(&self, id: &str) -> Result<Option<DownloadTaskRow>> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, media_id, kind, title, status, progress, total, local_dir, error_msg,
                    updated_at, chapter_id, chapter_external_id, chapter_index, byte_size, payload_json
             FROM download_tasks WHERE id = ?1",
            params![id],
            map_download_row,
        )
        .optional()
        .map_err(db_err)
    }

    pub(crate) fn list_download_tasks(&self) -> Result<Vec<DownloadTaskRow>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, media_id, kind, title, status, progress, total, local_dir, error_msg,
                        updated_at, chapter_id, chapter_external_id, chapter_index, byte_size, payload_json
                 FROM download_tasks
                 ORDER BY updated_at DESC",
            )
            .map_err(db_err)?;
        let mapped = stmt.query_map([], map_download_row).map_err(db_err)?;
        let mut out = Vec::new();
        for row in mapped {
            out.push(row.map_err(db_err)?);
        }
        Ok(out)
    }

    pub(crate) fn list_download_tasks_by_media(&self, media_id: &str) -> Result<Vec<DownloadTaskRow>> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, media_id, kind, title, status, progress, total, local_dir, error_msg,
                        updated_at, chapter_id, chapter_external_id, chapter_index, byte_size, payload_json
                 FROM download_tasks
                 WHERE media_id = ?1
                 ORDER BY chapter_index ASC, updated_at DESC",
            )
            .map_err(db_err)?;
        let mapped = stmt
            .query_map(params![media_id], map_download_row)
            .map_err(db_err)?;
        let mut out = Vec::new();
        for row in mapped {
            out.push(row.map_err(db_err)?);
        }
        Ok(out)
    }

    pub(crate) fn pause_all_active_downloads(&self) -> Result<()> {
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "UPDATE download_tasks
             SET status = 'paused', updated_at = ?1
             WHERE status IN ('queued', 'downloading')",
            params![now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn resume_download_task(&self, id: &str) -> Result<()> {
        let now = now_ms();
        let conn = self.lock()?;
        conn.execute(
            "UPDATE download_tasks
             SET status = 'queued', error_msg = NULL, updated_at = ?2
             WHERE id = ?1 AND status IN ('paused', 'failed')",
            params![id, now],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn resume_all_downloads(&self, include_failed: bool) -> Result<()> {
        let now = now_ms();
        let conn = self.lock()?;
        if include_failed {
            conn.execute(
                "UPDATE download_tasks
                 SET status = 'queued', error_msg = NULL, updated_at = ?1
                 WHERE status IN ('paused', 'failed')",
                params![now],
            )
            .map_err(db_err)?;
        } else {
            conn.execute(
                "UPDATE download_tasks
                 SET status = 'queued', error_msg = NULL, updated_at = ?1
                 WHERE status = 'paused'",
                params![now],
            )
            .map_err(db_err)?;
        }
        Ok(())
    }

    pub(crate) fn delete_download_task(&self, id: &str) -> Result<()> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM download_tasks WHERE id = ?1", params![id])
            .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn delete_download_tasks_by_media(&self, media_id: &str) -> Result<()> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM download_tasks WHERE media_id = ?1",
            params![media_id],
        )
        .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn clear_download_tasks(&self) -> Result<()> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM download_tasks", [])
            .map_err(db_err)?;
        Ok(())
    }

    pub(crate) fn export_backup_json(&self) -> Result<String> {
        let conn = self.lock()?;

        let mut media_items = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT id, source_id, external_id, kind, title, cover_url, meta_json, updated_at FROM media_items")
                .map_err(db_err)?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(BackupMediaRow {
                        id: row.get(0)?,
                        source_id: row.get(1)?,
                        external_id: row.get(2)?,
                        kind: row.get(3)?,
                        title: row.get(4)?,
                        cover_url: row.get(5)?,
                        meta_json: row.get(6)?,
                        updated_at: row.get(7)?,
                    })
                })
                .map_err(db_err)?;
            for row in rows {
                media_items.push(row.map_err(db_err)?);
            }
        }

        let mut library_entries = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT media_id, category, added_at, updated_at, deleted_at FROM library_entries")
                .map_err(db_err)?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(BackupLibraryRow {
                        media_id: row.get(0)?,
                        category: row.get(1)?,
                        added_at: row.get(2)?,
                        updated_at: row.get(3)?,
                        deleted_at: row.get(4)?,
                    })
                })
                .map_err(db_err)?;
            for row in rows {
                library_entries.push(row.map_err(db_err)?);
            }
        }

        let mut read_history = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT media_id, chapter_id, chapter_title, position_json, last_read_at, updated_at FROM read_history")
                .map_err(db_err)?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(BackupHistoryRow {
                        media_id: row.get(0)?,
                        chapter_id: row.get(1)?,
                        chapter_title: row.get(2)?,
                        position_json: row.get(3)?,
                        last_read_at: row.get(4)?,
                        updated_at: row.get(5)?,
                    })
                })
                .map_err(db_err)?;
            for row in rows {
                read_history.push(row.map_err(db_err)?);
            }
        }

        let mut kv_settings = Vec::new();
        {
            let mut stmt = conn
                .prepare("SELECT key, value_json, updated_at FROM kv_settings")
                .map_err(db_err)?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(BackupSettingRow {
                        key: row.get(0)?,
                        value_json: row.get(1)?,
                        updated_at: row.get(2)?,
                    })
                })
                .map_err(db_err)?;
            for row in rows {
                kv_settings.push(row.map_err(db_err)?);
            }
        }

        let envelope = BackupEnvelope {
            version: BACKUP_VERSION,
            exported_at: now_ms(),
            media_items,
            library_entries,
            read_history,
            kv_settings,
        };

        serde_json::to_string_pretty(&envelope)
            .map_err(|error| NativeError::Unexpected(format!("serialize backup: {error}")))
    }

    pub(crate) fn import_backup_json(&self, raw: &str) -> Result<BackupImportResult> {
        let envelope: BackupEnvelope =
            serde_json::from_str(raw).map_err(|error| NativeError::InvalidInput {
                field: "backupJson",
                reason: format!("invalid backup JSON: {error}"),
            })?;
        if envelope.version == 0 || envelope.version > BACKUP_VERSION {
            return Err(NativeError::InvalidInput {
                field: "backupJson",
                reason: format!("unsupported backup version: {}", envelope.version),
            });
        }

        let mut conn = self.lock()?;
        let tx = conn.transaction().map_err(db_err)?;

        for item in &envelope.media_items {
            tx.execute(
                "INSERT INTO media_items (id, source_id, external_id, kind, title, cover_url, meta_json, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET
                   source_id = excluded.source_id,
                   external_id = excluded.external_id,
                   kind = excluded.kind,
                   title = excluded.title,
                   cover_url = excluded.cover_url,
                   meta_json = excluded.meta_json,
                   updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= media_items.updated_at",
                params![
                    item.id,
                    item.source_id,
                    item.external_id,
                    item.kind,
                    item.title,
                    item.cover_url,
                    item.meta_json,
                    item.updated_at
                ],
            )
            .map_err(db_err)?;
        }

        for entry in &envelope.library_entries {
            tx.execute(
                "INSERT INTO library_entries (media_id, category, added_at, updated_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(media_id) DO UPDATE SET
                   category = excluded.category,
                   added_at = excluded.added_at,
                   updated_at = excluded.updated_at,
                   deleted_at = excluded.deleted_at
                 WHERE excluded.updated_at >= library_entries.updated_at",
                params![
                    entry.media_id,
                    entry.category,
                    entry.added_at,
                    entry.updated_at,
                    entry.deleted_at
                ],
            )
            .map_err(db_err)?;
        }

        for row in &envelope.read_history {
            tx.execute(
                "INSERT INTO read_history (media_id, chapter_id, chapter_title, position_json, last_read_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(media_id) DO UPDATE SET
                   chapter_id = excluded.chapter_id,
                   chapter_title = excluded.chapter_title,
                   position_json = excluded.position_json,
                   last_read_at = excluded.last_read_at,
                   updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= read_history.updated_at",
                params![
                    row.media_id,
                    row.chapter_id,
                    row.chapter_title,
                    row.position_json,
                    row.last_read_at,
                    row.updated_at
                ],
            )
            .map_err(db_err)?;
        }

        for setting in &envelope.kv_settings {
            tx.execute(
                "INSERT INTO kv_settings (key, value_json, updated_at)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(key) DO UPDATE SET
                   value_json = excluded.value_json,
                   updated_at = excluded.updated_at
                 WHERE excluded.updated_at >= kv_settings.updated_at",
                params![setting.key, setting.value_json, setting.updated_at],
            )
            .map_err(db_err)?;
        }

        tx.commit().map_err(db_err)?;

        Ok(BackupImportResult {
            media_count: envelope.media_items.len() as u32,
            library_count: envelope.library_entries.len() as u32,
            history_count: envelope.read_history.len() as u32,
            settings_count: envelope.kv_settings.len() as u32,
        })
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| NativeError::Unexpected("SQLite connection lock poisoned".into()))
    }
}

pub(crate) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub(crate) fn default_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("ZAOBI_DATA_DIR")
        && !custom.trim().is_empty()
    {
        return PathBuf::from(custom);
    }

    #[cfg(target_os = "macos")]
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join("com.example.zaobi");
    }

    #[cfg(target_os = "windows")]
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local_app_data).join("zaobi");
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    if let Ok(xdg_data) = std::env::var("XDG_DATA_HOME")
        && !xdg_data.trim().is_empty()
    {
        return PathBuf::from(xdg_data).join("zaobi");
    }

    std::env::temp_dir().join("zaobi-data")
}

fn default_db_path() -> PathBuf {
    if let Ok(custom) = std::env::var("ZAOBI_DB_PATH")
        && !custom.trim().is_empty()
    {
        return PathBuf::from(custom);
    }
    default_data_dir().join("zaobi.db")
}

fn map_library_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<LibraryRow> {
    Ok(LibraryRow {
        media_id: row.get(0)?,
        category: row.get(1)?,
        added_at: row.get::<_, i64>(2)? as f64,
        updated_at: row.get::<_, i64>(3)? as f64,
        media_json: row.get(4)?,
    })
}

fn map_history_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<HistoryRow> {
    Ok(HistoryRow {
        media_id: row.get(0)?,
        chapter_id: row.get(1)?,
        chapter_title: row.get(2)?,
        position_json: row.get(3)?,
        last_read_at: row.get::<_, i64>(4)? as f64,
        updated_at: row.get::<_, i64>(5)? as f64,
        media_json: row.get(6)?,
    })
}

fn map_download_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<DownloadTaskRow> {
    Ok(DownloadTaskRow {
        id: row.get(0)?,
        media_id: row.get(1)?,
        kind: row.get(2)?,
        title: row.get(3)?,
        status: row.get(4)?,
        progress: row.get::<_, i64>(5)?.max(0) as u32,
        total: row.get::<_, i64>(6)?.max(0) as u32,
        local_dir: row.get(7)?,
        error_msg: row.get(8)?,
        updated_at: row.get::<_, i64>(9)? as f64,
        chapter_id: row.get(10)?,
        chapter_external_id: row.get(11)?,
        chapter_index: row.get::<_, i64>(12)?.max(0) as u32,
        byte_size: row.get::<_, i64>(13)?.max(0) as f64,
        payload_json: row.get(14)?,
    })
}

fn db_err(error: rusqlite::Error) -> NativeError {
    NativeError::Unexpected(format!("SQLite error: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_media_json(id: &str, kind: &str, title: &str) -> String {
        format!(
            r#"{{"id":"{id}","sourceId":"mangadex","externalId":"ext-1","kind":"{kind}","title":"{title}","coverUrl":"https://example.test/cover.jpg","authors":[],"tags":[],"updatedAt":1700000000000}}"#
        )
    }

    #[test]
    fn manages_library_history_settings_and_backup_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        let manga_json = sample_media_json("mangadex:1", "manga", "Demo Manga");
        let novel_json = sample_media_json("gutendex:2", "novel", "Demo Novel");

        db.upsert_media(&manga_json).unwrap();
        db.upsert_media(&novel_json).unwrap();
        assert_eq!(
            db.get_media("mangadex:1").unwrap(),
            Some(manga_json.clone())
        );

        // Library add, filter, soft-delete, re-add
        db.add_to_library("mangadex:1", Some("favorites")).unwrap();
        db.add_to_library("gutendex:2", None).unwrap();
        assert!(db.is_in_library("mangadex:1").unwrap());
        assert_eq!(db.list_library(None).unwrap().len(), 2);
        assert_eq!(db.list_library(Some("manga")).unwrap().len(), 1);

        db.remove_from_library("gutendex:2").unwrap();
        assert!(!db.is_in_library("gutendex:2").unwrap());
        assert_eq!(db.list_library(None).unwrap().len(), 1);

        // History save & query
        db.save_history(HistoryWriteRequest {
            media_id: "mangadex:1".into(),
            chapter_id: Some("mangadex:1:ch1".into()),
            chapter_title: Some("Chapter 1".into()),
            position_json: r#"{"kind":"manga","page":3,"total":20}"#.into(),
            last_read_at: Some(1700000005000.0),
        })
        .unwrap();
        let history = db.list_history(Some("manga"), Some(10)).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].chapter_title.as_deref(), Some("Chapter 1"));

        // Settings
        db.set_setting("reader", r#"{"mangaMode":"single-rtl"}"#)
            .unwrap();
        assert_eq!(
            db.get_setting("reader").unwrap().as_deref(),
            Some(r#"{"mangaMode":"single-rtl"}"#)
        );

        // Backup export & import into a fresh DB
        let backup = db.export_backup_json().unwrap();
        let db2 = Database::open_in_memory().unwrap();
        let summary = db2.import_backup_json(&backup).unwrap();
        assert_eq!(summary.media_count, 2);
        assert_eq!(summary.library_count, 2);
        assert_eq!(summary.history_count, 1);
        assert_eq!(summary.settings_count, 1);
        assert!(db2.is_in_library("mangadex:1").unwrap());
        assert!(!db2.is_in_library("gutendex:2").unwrap());
        assert_eq!(
            db2.get_setting("reader").unwrap().as_deref(),
            Some(r#"{"mangaMode":"single-rtl"}"#)
        );
    }
}
