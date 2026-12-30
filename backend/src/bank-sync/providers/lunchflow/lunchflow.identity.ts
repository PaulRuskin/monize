import { createHash } from "node:crypto";

function sha256Tuple(parts: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/**
 * Stable per-connection session identifier for a Lunch Flow `connection_id`.
 * Stored in `bank_sync_connections.external_session_id`.
 */
export function lunchflowSessionId(connectionId: string): string {
  return `lf1:${sha256Tuple(["connection", connectionId])}`;
}

/**
 * Stable per-account identification hash for a Lunch Flow account.
 * Stored in `bank_sync_accounts.identification_hash`.
 */
export function lunchflowAccountHash(
  connectionId: string,
  accountId: string,
): string {
  return `lf1:${sha256Tuple(["account", connectionId, accountId])}`;
}

/**
 * Stable transaction external key for a Lunch Flow booked transaction.
 * Accepted directly by `bank-transaction-planner.ts` (format `lunchflow:v1:<64 hex>`).
 */
export function lunchflowTransactionKey(
  accountId: string,
  transactionId: string,
): string {
  return `lunchflow:v1:${sha256Tuple([accountId, transactionId])}`;
}
