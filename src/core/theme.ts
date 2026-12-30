import { colorScheme, setColorScheme, signal, Storage } from "nsh";

export type AppearancePreference = "system" | "light" | "dark";

const APPEARANCE_STORAGE_KEY = "zaobi.appearance";

const preference = signal<AppearancePreference>("system");

function isAppearancePreference(value: string | null): value is AppearancePreference {
  return value === "system" || value === "light" || value === "dark";
}

function applyPreference(next: AppearancePreference): void {
  preference.set(next);
  setColorScheme(next);
}

/** Current user appearance preference (`"system"` follows the OS appearance). */
export function appearancePreference(): AppearancePreference {
  return preference();
}

/** Apply and persist an appearance preference. */
export async function setAppearancePreference(next: AppearancePreference): Promise<void> {
  applyPreference(next);
  if (next === "system") {
    await Storage.removeItem(APPEARANCE_STORAGE_KEY);
  } else {
    await Storage.setItem(APPEARANCE_STORAGE_KEY, next);
  }
}

/** Load persisted appearance preference on startup. */
export async function loadSavedAppearance(): Promise<void> {
  try {
    const saved = await Storage.getItem(APPEARANCE_STORAGE_KEY);
    if (isAppearancePreference(saved)) {
      applyPreference(saved);
    }
  } catch {
    // Keep system appearance if storage is unavailable.
  }
}

export { colorScheme, setColorScheme };
