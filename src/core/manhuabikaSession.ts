import { signal, Storage } from "nsh";

export interface ManhuabikaAccount {
  email: string;
  name: string;
}

export interface ManhuabikaSession {
  token: string;
  account: ManhuabikaAccount;
}

const STORAGE_KEY = "zaobi.manhuabika.session";

const current = signal<ManhuabikaSession | null>(null);

function parseAccount(value: unknown): ManhuabikaAccount {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { email: "", name: "" };
  }
  const record = value as { email?: unknown; name?: unknown };
  return {
    email: typeof record.email === "string" ? record.email : "",
    name: typeof record.name === "string" ? record.name : "",
  };
}

function parseSession(raw: string | null): ManhuabikaSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const record = value as { token?: unknown; account?: unknown };
    if (typeof record.token !== "string" || record.token.length === 0) return null;
    return { token: record.token, account: parseAccount(record.account) };
  } catch {
    return null;
  }
}

/** Saved sign-in state for the Manhuabika source, or null when signed out. */
export function manhuabikaSession(): ManhuabikaSession | null {
  return current();
}

/** Bearer token for Manhuabika requests; empty when signed out. */
export function manhuabikaToken(): string {
  return current()?.token ?? "";
}

/** Restore the persisted token once at startup. Malformed entries are ignored. */
export async function loadManhuabikaSession(): Promise<void> {
  const raw = await Storage.getItem(STORAGE_KEY).catch(() => null);
  current.set(parseSession(raw));
}

/**
 * Keep the new token in memory even when persistence fails, so the current session can still
 * read; the user simply signs in again after restarting.
 */
export async function saveManhuabikaSession(
  token: string,
  account: ManhuabikaAccount,
): Promise<void> {
  const next: ManhuabikaSession = { token, account };
  current.set(next);
  await Storage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
}

export async function clearManhuabikaSession(): Promise<void> {
  current.set(null);
  await Storage.removeItem(STORAGE_KEY).catch(() => undefined);
}
