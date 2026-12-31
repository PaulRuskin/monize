import { buildOwnerWeightJoinSql } from "./owner-weight-sql.util";

describe("buildOwnerWeightJoinSql", () => {
  it("returns an inert fragment when unfiltered", () => {
    expect(buildOwnerWeightJoinSql(undefined, "t.account_id", 4)).toEqual({
      joinSql: "",
      weightExpr: "1",
      params: [],
    });
  });

  it("builds a parameterized UNNEST join with account weights", () => {
    const weights = new Map<string, number>([
      ["11111111-1111-4111-8111-111111111111", 1],
      ["22222222-2222-4222-8222-222222222222", 0.5],
    ]);
    const frag = buildOwnerWeightJoinSql(weights, "t.account_id", 5);
    expect(frag.joinSql).toBe(
      "INNER JOIN UNNEST($5::uuid[], $6::numeric[]) AS _ow(account_id, weight) ON _ow.account_id = t.account_id",
    );
    expect(frag.weightExpr).toBe("_ow.weight");
    expect(frag.params).toEqual([
      [
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ],
      [1, 0.5],
    ]);
  });

  it("handles empty weights map without leaking unfiltered rows", () => {
    const frag = buildOwnerWeightJoinSql(new Map(), "a.id", 3);
    expect(frag.joinSql).toContain("INNER JOIN UNNEST($3::uuid[], $4::numeric[])");
    expect(frag.params).toEqual([[], []]);
  });
});
