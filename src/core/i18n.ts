import { signal, Storage } from "nsh";
import { availableLocales, setLocale, t } from "nsh/i18n";

export type { TranslationKey } from "nsh/i18n";

export type LocalePreference = "system" | "zh-CN" | "en";

const LOCALE_STORAGE_KEY = "zaobi.locale";

const preference = signal<LocalePreference>("system");

function isLocalePreference(value: string | null): value is LocalePreference {
  return value === "system" || value === "zh-CN" || value === "en";
}

function applyPreference(next: LocalePreference): void {
  preference.set(next);
  setLocale(next === "system" ? null : next);
}

/** Current user language preference (`"system"` follows the OS locale). */
export function localePreference(): LocalePreference {
  return preference();
}

/** Apply and persist a language preference. */
export async function setLocalePreference(next: LocalePreference): Promise<void> {
  applyPreference(next);
  if (next === "system") {
    await Storage.removeItem(LOCALE_STORAGE_KEY);
  } else {
    await Storage.setItem(LOCALE_STORAGE_KEY, next);
  }
}

/** Load persisted language preference on startup. */
export async function loadSavedLocale(): Promise<void> {
  try {
    const saved = await Storage.getItem(LOCALE_STORAGE_KEY);
    if (isLocalePreference(saved)) {
      applyPreference(saved);
    }
  } catch {
    // Keep system locale if storage is unavailable.
  }
}

export { availableLocales, setLocale, t };
