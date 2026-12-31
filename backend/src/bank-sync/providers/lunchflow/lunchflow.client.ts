import { Injectable, Logger } from "@nestjs/common";
import {
  describeFetchFailure,
  isTransportFailure,
} from "../../../common/http/fetch-failure.util";
import { isProviderUnavailable } from "../../../provider-health/provider-unavailable.error";
import { ProviderHealthService } from "../../../provider-health/provider-health.service";
import { BankSyncProviderError } from "../bank-sync-provider.errors";
import {
  buildLunchflowHttpError,
  parseRetryAfter,
  redactLunchflowSecret,
} from "./lunchflow.errors";
import {
  mapLunchflowAccounts,
  mapLunchflowBalance,
  mapLunchflowTransactionsPage,
  type LunchflowRawAccount,
} from "./lunchflow.mapper";
import type {
  BankBalance,
  BankTransaction,
} from "../bank-sync-provider.interface";

/** The id this client reports under. Must match `TRACKED_PROVIDERS`. */
export const LUNCHFLOW_PROVIDER = "lunchflow";

/**
 * Canonical Lunch Flow Personal REST API base URL.
 * Apex `lunchflow.app` returns 308 Permanent Redirect to `www.lunchflow.app`;
 * pinning `www.` allows rejecting redirects so `x-api-key` is never forwarded.
 */
export const LUNCHFLOW_BASE_URL = "https://www.lunchflow.app/api/v1";

export const LUNCHFLOW_REQUEST_TIMEOUT_MS = 30_000;
export const LUNCHFLOW_MAX_BODY_BYTES = 10 * 1024 * 1024;
export const LUNCHFLOW_MAX_TRANSACTION_ROWS = 50_000;
export const LUNCHFLOW_MAX_PAGES = 50;

const MAX_ERROR_BODY_BYTES = 4_096;

interface LunchflowErrorPayload {
  code: string | null;
  message: string | null;
}

@Injectable()
export class LunchflowClient {
  private readonly logger = new Logger(LunchflowClient.name);

  constructor(private readonly health: ProviderHealthService) {}

  async listAccounts(apiKey: string): Promise<LunchflowRawAccount[]> {
    const payload = await this.getJson(apiKey, "/accounts", "listAccounts");
    return mapLunchflowAccounts(payload);
  }

  async fetchBalance(
    apiKey: string,
    accountId: string,
    reportedAt: string | null = null,
  ): Promise<BankBalance | null> {
    const encoded = encodeURIComponent(accountId);
    const payload = await this.getJson(
      apiKey,
      `/accounts/${encoded}/balance`,
      "fetchBalance",
    );
    return mapLunchflowBalance(payload, reportedAt);
  }

  async fetchTransactions(
    apiKey: string,
    accountId: string,
  ): Promise<{ transactions: BankTransaction[]; pending: number }> {
    const encoded = encodeURIComponent(accountId);
    const all: BankTransaction[] = [];
    let pending = 0;
    let cursor: string | null = null;
    const seenCursors = new Set<string>();

    for (let page = 0; page < LUNCHFLOW_MAX_PAGES; page += 1) {
      const path = cursor
        ? `/accounts/${encoded}/transactions?cursor=${encodeURIComponent(cursor)}`
        : `/accounts/${encoded}/transactions`;
      const payload = await this.getJson(apiKey, path, "fetchTransactions");
      const mapped = mapLunchflowTransactionsPage(payload, accountId);
      all.push(...mapped.transactions);
      pending += mapped.pending;

      if (all.length + pending > LUNCHFLOW_MAX_TRANSACTION_ROWS) {
        throw new BankSyncProviderError(
          "invalid_response",
          "Lunch Flow returned more transactions than the supported limit.",
        );
      }

      if (!mapped.nextCursor) {
        return { transactions: all, pending };
      }
      if (seenCursors.has(mapped.nextCursor)) {
        throw new BankSyncProviderError(
          "invalid_response",
          "Lunch Flow returned a repeating pagination cursor.",
        );
      }
      seenCursors.add(mapped.nextCursor);
      cursor = mapped.nextCursor;
    }

    throw new BankSyncProviderError(
      "invalid_response",
      "Lunch Flow exceeded the maximum number of transaction pages.",
    );
  }

  private async getJson(
    apiKey: string,
    path: string,
    context: string,
  ): Promise<unknown> {
    const admission = this.admit();
    const url = `${LUNCHFLOW_BASE_URL}${path}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        redirect: "error",
        headers: {
          "x-api-key": apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(LUNCHFLOW_REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.reportFailure(admission, context, error);
      throw new BankSyncProviderError(
        "unavailable",
        `Lunch Flow did not answer: ${redactLunchflowSecret(describeFetchFailure(error), apiKey)}`,
      );
    }

    if (!response.ok) {
      if (response.status >= 500) {
        this.reportFailure(
          admission,
          context,
          new Error(`HTTP ${response.status}`),
        );
      } else {
        this.health.recordSuccess(LUNCHFLOW_PROVIDER);
      }
      const errBody = await this.readErrorBody(response);
      throw buildLunchflowHttpError({
        status: response.status,
        code: errBody.code,
        message: errBody.message,
        retryAfter: parseRetryAfter(response.headers.get("retry-after")),
        apiKey,
      });
    }

    let text: string;
    try {
      text = await this.readBoundedText(response, LUNCHFLOW_MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof BankSyncProviderError) {
        this.health.recordSuccess(LUNCHFLOW_PROVIDER);
        throw error;
      }
      this.reportFailure(admission, context, error);
      throw isTransportFailure(error)
        ? new BankSyncProviderError(
            "unavailable",
            `Lunch Flow did not finish responding: ${redactLunchflowSecret(describeFetchFailure(error), apiKey)}`,
          )
        : new BankSyncProviderError(
            "invalid_response",
            "Lunch Flow returned an unreadable response.",
            response.status,
          );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.health.recordSuccess(LUNCHFLOW_PROVIDER);
      throw new BankSyncProviderError(
        "invalid_response",
        "Lunch Flow returned invalid JSON.",
        response.status,
      );
    }
    this.health.recordSuccess(LUNCHFLOW_PROVIDER);
    return parsed;
  }

  private async readBoundedText(
    response: Response,
    maxBytes: number,
  ): Promise<string> {
    const contentLength = response.headers.get("content-length");
    if (contentLength && /^\d+$/.test(contentLength.trim())) {
      if (Number(contentLength.trim()) > maxBytes) {
        throw new BankSyncProviderError(
          "invalid_response",
          "Lunch Flow returned a response larger than the supported limit.",
          response.status,
        );
      }
    }
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new BankSyncProviderError(
        "invalid_response",
        "Lunch Flow returned a response larger than the supported limit.",
        response.status,
      );
    }
    return text;
  }

  private async readErrorBody(
    response: Response,
  ): Promise<LunchflowErrorPayload> {
    try {
      const raw = (await response.text()).slice(0, MAX_ERROR_BODY_BYTES);
      if (!raw.trim()) return { code: null, message: null };
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const rec = parsed as Record<string, unknown>;
        const code =
          typeof rec.code === "string"
            ? rec.code
            : typeof rec.error === "string"
              ? rec.error
              : null;
        const message =
          typeof rec.message === "string" ? rec.message : null;
        return { code, message };
      }
      return { code: null, message: null };
    } catch {
      return { code: null, message: null };
    }
  }

  private admit(): "open-gate" | "probe" {
    try {
      return this.health.assertAvailable(LUNCHFLOW_PROVIDER);
    } catch (error) {
      if (isProviderUnavailable(error)) {
        throw new BankSyncProviderError(
          "unavailable",
          "Lunch Flow is temporarily unavailable. Try again later.",
        );
      }
      throw error;
    }
  }

  private reportFailure(
    admission: "open-gate" | "probe",
    context: string,
    error: unknown,
  ): void {
    const counted = this.health.recordFailure(LUNCHFLOW_PROVIDER, error);
    if (!counted && admission === "probe") {
      this.health.releaseProbe(LUNCHFLOW_PROVIDER);
    }
    this.health.logFailure(this.logger, LUNCHFLOW_PROVIDER, context, error);
  }
}
