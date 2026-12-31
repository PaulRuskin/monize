import {
  BankSyncProviderError,
  type BankSyncProviderErrorKind,
} from "../bank-sync-provider.errors";

const MAX_CODE_LENGTH = 64;
const MAX_DETAIL_LENGTH = 180;

/**
 * Removes any occurrence of the user's API key (or a truncated prefix of at
 * least 8 characters at the end of a clipped error string) from text before it
 * is stored or shown.
 */
export function redactLunchflowSecret(text: string, apiKey: string): string {
  const key = apiKey.trim();
  if (!key || !text) return text;
  let out = text.split(key).join("[redacted]");
  if (key.length >= 8) {
    const maxSuffix = Math.min(key.length - 1, out.length);
    for (let len = maxSuffix; len >= 8; len -= 1) {
      if (out.endsWith(key.slice(0, len))) {
        out = `${out.slice(0, out.length - len)}[redacted]`;
        break;
      }
    }
  }
  return out;
}

/** Parses an HTTP `Retry-After` header (seconds or HTTP-date) into ISO 8601. */
export function parseRetryAfter(
  header: string | null,
  nowMs = Date.now(),
): string | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return new Date(nowMs + seconds * 1000).toISOString();
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function classifyLunchflowStatus(
  status: number,
): BankSyncProviderErrorKind {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 402) return "bad_request";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "bad_request";
}

export function buildLunchflowHttpError(params: {
  status: number;
  code: string | null;
  message: string | null;
  retryAfter: string | null;
  apiKey: string;
}): BankSyncProviderError {
  const kind = classifyLunchflowStatus(params.status);
  const safeCode = params.code
    ? redactLunchflowSecret(params.code.trim(), params.apiKey).slice(
        0,
        MAX_CODE_LENGTH,
      )
    : null;
  const safeMsg = params.message
    ? redactLunchflowSecret(params.message.trim(), params.apiKey).slice(
        0,
        MAX_DETAIL_LENGTH,
      )
    : null;

  const suffix =
    (safeCode ? `: ${safeCode}` : "") + (safeMsg ? ` (${safeMsg})` : "");
  const message = `Lunch Flow returned HTTP ${params.status}${suffix}`;
  return new BankSyncProviderError(kind, message, params.status, safeCode, {
    retryAt: kind === "rate_limited" ? params.retryAfter : null,
  });
}
