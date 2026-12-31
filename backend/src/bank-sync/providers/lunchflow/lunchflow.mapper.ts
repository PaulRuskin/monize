import { isCalendarDate } from "../../../common/validators/is-calendar-date.validator";
import { FIAT_MONEY_DECIMALS, moneyUnits } from "../../../common/round.util";
import { NO_BANK_OPERATION } from "../../bank-operation";
import { BankSyncProviderError } from "../bank-sync-provider.errors";
import type {
  BankBalance,
  BankTransaction,
} from "../bank-sync-provider.interface";
import {
  lunchflowAccountHash,
  lunchflowTransactionKey,
} from "./lunchflow.identity";

export interface LunchflowRawAccount {
  id: string;
  connectionId: string;
  name: string | null;
  institutionName: string;
  provider: string | null;
  status: string;
  lastSyncedAt: string | null;
}

export interface LunchflowMappedTransactions {
  transactions: BankTransaction[];
  pending: number;
  nextCursor: string | null;
}

const ISO_CURRENCY = /^[A-Z]{3}$/;
const DECIMAL_TEXT = /^[+-]?\d+(?:\.\d+)?$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNonEmptyId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return String(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
  }
  return null;
}

function asTrimmedString(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function asIsoCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  return ISO_CURRENCY.test(upper) ? upper : null;
}

function asIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Converts a Lunch Flow JSON amount (number or decimal string) into a signed
 * canonical decimal string validated against `FIAT_MONEY_DECIMALS` (4 places)
 * and safe JS integer money units. Returns null for NaN, Infinity, non-numeric,
 * excess precision, or overflow.
 */
export function normalizeLunchflowDecimal(value: unknown): {
  signed: string;
  absolute: string;
  direction: "credit" | "debit" | "zero";
} | null {
  let raw: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    raw = value.toString();
    // Avoid scientific notation for very small/large numbers.
    if (/[eE]/.test(raw)) {
      raw = value.toFixed(FIAT_MONEY_DECIMALS);
    }
  } else if (typeof value === "string") {
    raw = value.trim();
  } else {
    return null;
  }
  if (!DECIMAL_TEXT.test(raw)) return null;

  const negative = raw.startsWith("-");
  const unsigned = raw.replace(/^[+-]/, "");
  const [wholeRaw, fracRaw = ""] = unsigned.split(".");
  const trimmedFrac = fracRaw.replace(/0+$/, "");
  if (trimmedFrac.length > FIAT_MONEY_DECIMALS) return null;

  const whole = BigInt(wholeRaw).toString();
  const absolute =
    trimmedFrac.length > 0 ? `${whole}.${trimmedFrac}` : whole;
  const numeric = Number(absolute);
  if (!Number.isFinite(numeric)) return null;
  if (!Number.isSafeInteger(moneyUnits(numeric, FIAT_MONEY_DECIMALS))) {
    return null;
  }
  const canonical = `${whole}.${trimmedFrac.padEnd(FIAT_MONEY_DECIMALS, "0")}`;
  if (numeric.toFixed(FIAT_MONEY_DECIMALS) !== canonical) return null;

  if (numeric === 0) {
    return { signed: "0", absolute: "0", direction: "zero" };
  }
  return {
    signed: negative ? `-${absolute}` : absolute,
    absolute,
    direction: negative ? "debit" : "credit",
  };
}

/** Maps `GET /api/v1/accounts` response payload. */
export function mapLunchflowAccounts(payload: unknown): LunchflowRawAccount[] {
  const root = asRecord(payload);
  if (!root || !Array.isArray(root.accounts)) {
    throw new BankSyncProviderError(
      "invalid_response",
      "Lunch Flow returned an unexpected accounts payload.",
    );
  }
  const results: LunchflowRawAccount[] = [];
  for (const item of root.accounts) {
    const row = asRecord(item);
    if (!row) continue;
    const id = asNonEmptyId(row.id);
    const connectionId = asNonEmptyId(row.connection_id);
    if (!id || !connectionId) continue;
    const institutionName =
      asTrimmedString(row.institution_name, 255) ?? "Lunch Flow";
    const status = (asTrimmedString(row.status, 64) ?? "UNKNOWN").toUpperCase();
    results.push({
      id,
      connectionId,
      name: asTrimmedString(row.name, 255),
      institutionName,
      provider: asTrimmedString(row.provider, 64),
      status,
      lastSyncedAt: asIsoTimestamp(row.last_synced_at),
    });
  }
  return results;
}

/** Maps `GET /api/v1/accounts/:id/balance` response payload. */
export function mapLunchflowBalance(
  payload: unknown,
  reportedAt: string | null = null,
): BankBalance | null {
  const root = asRecord(payload);
  const bal = root ? asRecord(root.balance) : null;
  if (!bal) return null;
  const currencyCode = asIsoCurrency(bal.currency);
  const amount = normalizeLunchflowDecimal(bal.amount);
  if (!currencyCode || !amount) return null;
  const referenceDate =
    reportedAt && isCalendarDate(reportedAt.slice(0, 10))
      ? reportedAt.slice(0, 10)
      : null;
  return {
    amount: amount.signed,
    currencyCode,
    referenceDate,
    balanceType: "closing",
    reportedAt,
  };
}

/** Maps one page of `GET /api/v1/accounts/:id/transactions`. */
export function mapLunchflowTransactionsPage(
  payload: unknown,
  accountId: string,
): LunchflowMappedTransactions {
  const root = asRecord(payload);
  if (!root || !Array.isArray(root.transactions)) {
    throw new BankSyncProviderError(
      "invalid_response",
      "Lunch Flow returned an unexpected transactions payload.",
    );
  }
  const transactions: BankTransaction[] = [];
  let pending = 0;

  for (const item of root.transactions) {
    const row = asRecord(item);
    if (!row) {
      transactions.push({
        refusalReason: "invalid_amount",
        entryReference: null,
        transactionId: null,
        bankReference: null,
        amount: null,
        currencyCode: null,
        direction: null,
        booked: true,
        bookingDate: null,
        valueDate: null,
        transactionDate: null,
        counterpartyName: null,
        remittance: [],
        operation: NO_BANK_OPERATION,
      });
      continue;
    }

    if (row.isPending === true) {
      pending += 1;
      continue;
    }

    const txId = asNonEmptyId(row.id);
    const dateRaw = typeof row.date === "string" ? row.date.trim() : null;
    const bookingDate = dateRaw && isCalendarDate(dateRaw) ? dateRaw : null;
    const currencyCode = asIsoCurrency(row.currency);
    const normalizedAmount = normalizeLunchflowDecimal(row.amount);
    const merchant = asTrimmedString(row.merchant, 255);
    const description = asTrimmedString(row.description, 1000);

    let refusalReason: BankTransaction["refusalReason"];
    if (!txId) {
      refusalReason = "missing_identity";
    } else if (!bookingDate) {
      refusalReason = "missing_date";
    } else if (!normalizedAmount || normalizedAmount.direction === "zero") {
      refusalReason = "invalid_amount";
    }

    transactions.push({
      refusalReason,
      externalKey: txId ? lunchflowTransactionKey(accountId, txId) : undefined,
      entryReference: txId,
      transactionId: txId,
      bankReference: null,
      amount: normalizedAmount ? normalizedAmount.absolute : null,
      currencyCode,
      direction:
        normalizedAmount && normalizedAmount.direction !== "zero"
          ? normalizedAmount.direction
          : null,
      booked: true,
      bookingDate,
      valueDate: null,
      transactionDate: null,
      counterpartyName: merchant,
      remittance: description ? [description] : [],
      operation: NO_BANK_OPERATION,
    });
  }

  const nextCursor = asTrimmedString(root.next_cursor, 512);
  return { transactions, pending, nextCursor };
}

export function toLunchflowAccountHash(
  connectionId: string,
  accountId: string,
): string {
  return lunchflowAccountHash(connectionId, accountId);
}
