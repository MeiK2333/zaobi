import { readFile, writeFile } from "fs/promises";
import { Clipboard, platform } from "nsh";
import * as Desktop from "nsh/desktop";
import type { BackupImportResult } from "./bridge";
import { exportBackupJson, importBackupJson } from "./store";

export type BackupExportOutcome =
  | { status: "saved"; path: string }
  | { status: "copied"; length: number }
  | { status: "cancelled" };

export async function exportBackup(): Promise<BackupExportOutcome> {
  const json = await exportBackupJson();

  if (platform.desktop) {
    const path = await Desktop.FileDialog.saveFile({
      fileName: "zaobi-backup.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (!path) {
      return { status: "cancelled" };
    }
    await writeFile(path, json);
    return { status: "saved", path };
  }

  await Clipboard.writeText(json);
  return { status: "copied", length: json.length };
}

export async function importBackupFromFile(): Promise<BackupImportResult | null> {
  if (!platform.desktop) return null;
  const path = await Desktop.FileDialog.openFile({
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!path) return null;
  const text = await readFile(path, "utf8");
  return importBackupJson(text);
}

export async function importBackupFromText(rawJson: string): Promise<BackupImportResult> {
  return importBackupJson(rawJson);
}
