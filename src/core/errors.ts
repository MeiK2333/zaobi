import { t } from "./i18n";

/** The native client refused to fall back to plain TLS because strict mode is active. */
export const STRICT_MODE_BLOCKED = "ERR_STRICT_MODE_BLOCKED";

/** Read the stable failure code attached to a native or source error. */
export function requestErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** User-facing load failure text, keeping other errors as their original diagnostic. */
export function requestErrorMessage(error: unknown): string {
  if (requestErrorCode(error) === STRICT_MODE_BLOCKED) {
    return t("network.error.strictModeBlocked");
  }
  return error instanceof Error ? error.message : String(error);
}
