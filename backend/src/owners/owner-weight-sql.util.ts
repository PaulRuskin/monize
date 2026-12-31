export interface OwnerWeightSqlFragment {
  /** INNER JOIN clause (empty string when unfiltered). */
  joinSql: string;
  /** SQL expression evaluating to the row's weight in (0, 1] (`"1"` when unfiltered). */
  weightExpr: string;
  /** Bound parameters to append starting at `startParamIndex`. */
  params: unknown[];
}

/**
 * Build a parameterized INNER JOIN against `(account_id, weight)` pairs for
 * proportional owner-weighted SQL aggregations.
 *
 * When `ownerWeights` is `undefined`, returns a no-op fragment (`joinSql = ""`,
 * `weightExpr = "1"`, `params = []`) so unfiltered queries remain byte-identical
 * (OWN-006). When `ownerWeights` is an empty map, `UNNEST(ARRAY[]::uuid[],
 * ARRAY[]::numeric[])` matches zero rows, yielding a known zero rather than an
 * unfiltered read.
 */
export function buildOwnerWeightJoinSql(
  ownerWeights: ReadonlyMap<string, number> | undefined,
  accountIdColumn: string,
  startParamIndex: number,
  alias = "_ow",
): OwnerWeightSqlFragment {
  if (!ownerWeights) {
    return { joinSql: "", weightExpr: "1", params: [] };
  }
  const ids: string[] = [];
  const weights: number[] = [];
  for (const [accountId, weight] of ownerWeights.entries()) {
    ids.push(accountId);
    weights.push(weight);
  }
  const pIds = `$${startParamIndex}`;
  const pWeights = `$${startParamIndex + 1}`;
  return {
    joinSql: `INNER JOIN UNNEST(${pIds}::uuid[], ${pWeights}::numeric[]) AS ${alias}(account_id, weight) ON ${alias}.account_id = ${accountIdColumn}`,
    weightExpr: `${alias}.weight`,
    params: [ids, weights],
  };
}
