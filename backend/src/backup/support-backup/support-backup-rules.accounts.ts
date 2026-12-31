import { TableRules, keep, mask, scale } from "./support-backup-rule-kinds";

/**
 * De-identification rules for the tables that hang off an account outside the
 * loan area: reconciliation statements, owners, and account ownership shares.
 *
 * In their own file because `support-backup-rules.ts` sits at the
 * repository's 800-line ceiling. Merged back into the one `RULES` map, so the
 * golden test still reads a single registry and a column with no rule is still
 * dropped.
 */
export const ACCOUNT_RULES: Record<string, TableRules> = {
  account_statements: {
    id: keep,
    user_id: keep,
    account_id: keep,
    statement_date: keep,
    // A money figure in the account's currency, scaled like the account's
    // current_balance it is reconciled against.
    statement_balance: scale,
    created_at: keep,
    updated_at: keep,
  },
  owners: {
    id: keep,
    user_id: keep,
    name: mask,
    color: keep,
    icon: keep,
    sort_order: keep,
    created_at: keep,
    updated_at: keep,
  },
  account_ownerships: {
    id: keep,
    user_id: keep,
    account_id: keep,
    owner_id: keep,
    share_percent: keep,
    created_at: keep,
    updated_at: keep,
  },
};
