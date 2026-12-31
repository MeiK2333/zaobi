import { t } from "./i18n";

/** The native client refused to fall back to plain TLS because strict mode is active. */
export const STRICT_MODE_BLOCKED = "ERR_STRICT_MODE_BLOCKED";

/** A request failed before an HTTP response was received. */
export const NETWORK_ERROR = "ERR_NETWORK";

/** A response arrived with a non-success HTTP status. */
export const HTTP_STATUS_ERROR = "ERR_HTTP_STATUS";

/** A content source requires the user to sign in before it returns this resource. */
export const SOURCE_LOGIN_REQUIRED = "ERR_SOURCE_LOGIN_REQUIRED";

/** A content source rejected the supplied sign-in credentials. */
export const SOURCE_INVALID_CREDENTIALS = "ERR_SOURCE_INVALID_CREDENTIALS";

/** Read the stable failure code attached to a native or source error. */
export function requestErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** Read the HTTP status attached to a response failure. */
export function requestHttpStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599
    ? status
    : undefined;
}

/** Build the shared error for a non-successful HTTP response. */
export function httpStatusError(status: number, url: string): Error & { code: string; status: number } {
  const error = new Error(`HTTP ${status} from ${url}`) as Error & { code: string; status: number };
  error.code = HTTP_STATUS_ERROR;
  error.status = status;
  return error;
}

function httpStatusMessage(status: number): string {
  switch (status) {
    case 401:
      return t("network.error.httpUnauthorized");
    case 403:
      return t("network.error.httpForbidden");
    case 404:
      return t("network.error.httpNotFound");
    case 408:
      return t("network.error.httpTimeout");
    case 410:
      return t("network.error.httpGone");
    case 429:
      return t("network.error.httpRateLimited");
    default:
      if (status >= 500) {
        return t("network.error.httpServer", { status: String(status) });
      }
      if (status >= 400) {
        return t("network.error.httpClient", { status: String(status) });
      }
      return t("network.error.httpStatus", { status: String(status) });
  }
}

/** User-facing load failure text, keeping other errors as their original diagnostic. */
export function requestErrorMessage(error: unknown): string {
  const code = requestErrorCode(error);
  if (code === STRICT_MODE_BLOCKED) {
    return t("network.error.strictModeBlocked");
  }
  const status = requestHttpStatus(error);
  if (status !== undefined) {
    return httpStatusMessage(status);
  }
  if (code === NETWORK_ERROR) {
    return t("network.error.connectionFailed");
  }
  if (code === SOURCE_LOGIN_REQUIRED) {
    return t("network.error.sourceLoginRequired");
  }
  if (code === SOURCE_INVALID_CREDENTIALS) {
    return t("network.error.sourceInvalidCredentials");
  }

  const message = error instanceof Error ? error.message : String(error);
  const storedStatus = /^HTTP (\d{3})\b/.exec(message);
  if (storedStatus) {
    return httpStatusMessage(Number(storedStatus[1]));
  }
  if (message.startsWith("strict mode blocked the request to ")) {
    return t("network.error.strictModeBlocked");
  }
  if (message.startsWith("network request to ")) {
    return t("network.error.connectionFailed");
  }
  return message;
}
