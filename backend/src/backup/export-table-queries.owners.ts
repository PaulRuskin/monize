import type { ExportTableQuery } from "./export-table-queries";

/**
 * Household/economic owners and per-account ownership shares. Kept beside
 * `export-table-queries.ts` so that file stays under the line ceiling.
 */
export const OWNER_EXPORTS: readonly ExportTableQuery[] = [
  {
    key: "owners",
    sql: "SELECT * FROM owners WHERE user_id = $1",
  },
  {
    key: "account_ownerships",
    sql: "SELECT * FROM account_ownerships WHERE user_id = $1",
  },
];
