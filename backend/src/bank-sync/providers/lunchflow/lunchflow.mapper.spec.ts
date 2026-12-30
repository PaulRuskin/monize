import {
  mapLunchflowAccounts,
  mapLunchflowBalance,
  mapLunchflowTransactionsPage,
  normalizeLunchflowDecimal,
} from "./lunchflow.mapper";
import { lunchflowTransactionKey } from "./lunchflow.identity";

describe("lunchflow.mapper", () => {
  describe("normalizeLunchflowDecimal", () => {
    it("normalizes signed numbers and decimal strings without float drift", () => {
      expect(normalizeLunchflowDecimal(-120072.71)).toEqual({
        signed: "-120072.71",
        absolute: "120072.71",
        direction: "debit",
      });
      expect(normalizeLunchflowDecimal(20000)).toEqual({
        signed: "20000",
        absolute: "20000",
        direction: "credit",
      });
      expect(normalizeLunchflowDecimal(0.7)).toEqual({
        signed: "0.7",
        absolute: "0.7",
        direction: "credit",
      });
      expect(normalizeLunchflowDecimal(0)).toEqual({
        signed: "0",
        absolute: "0",
        direction: "zero",
      });
      expect(normalizeLunchflowDecimal(" -12.3400 ")).toEqual({
        signed: "-12.34",
        absolute: "12.34",
        direction: "debit",
      });
    });

    it("rejects non-finite, malformed, or excess-precision values", () => {
      expect(normalizeLunchflowDecimal(Number.NaN)).toBeNull();
      expect(normalizeLunchflowDecimal(Number.POSITIVE_INFINITY)).toBeNull();
      expect(normalizeLunchflowDecimal("12.34567")).toBeNull();
      expect(normalizeLunchflowDecimal("abc")).toBeNull();
      expect(normalizeLunchflowDecimal(null)).toBeNull();
    });
  });

  describe("mapLunchflowAccounts", () => {
    it("maps accounts returned by GET /accounts", () => {
      const accounts = mapLunchflowAccounts({
        accounts: [
          {
            id: 62282,
            connection_id: 40717,
            name: "ZERO CREDIT CARD",
            institution_name: "Santander Personal",
            provider: "gocardless",
            status: "ACTIVE",
            last_synced_at: "2026-12-30T16:27:07.335Z",
          },
        ],
        total: 1,
      });
      expect(accounts).toEqual([
        {
          id: "62282",
          connectionId: "40717",
          name: "ZERO CREDIT CARD",
          institutionName: "Santander Personal",
          provider: "gocardless",
          status: "ACTIVE",
          lastSyncedAt: "2026-12-30T16:27:07.335Z",
        },
      ]);
    });

    it("throws on malformed payload", () => {
      expect(() => mapLunchflowAccounts({ accounts: "nope" })).toThrow();
    });
  });

  describe("mapLunchflowBalance", () => {
    it("maps balance amount, currency, and reference date", () => {
      expect(
        mapLunchflowBalance(
          { balance: { amount: 0, currency: "gbp" } },
          "2026-12-30T16:27:07.335Z",
        ),
      ).toEqual({
        amount: "0",
        currencyCode: "GBP",
        referenceDate: "2026-12-30",
        balanceType: "closing",
        reportedAt: "2026-12-30T16:27:07.335Z",
      });
    });

    it("returns null for missing or invalid currency/amount", () => {
      expect(
        mapLunchflowBalance({ balance: { amount: 10, currency: "INVALID" } }),
      ).toBeNull();
      expect(mapLunchflowBalance({})).toBeNull();
    });
  });

  describe("mapLunchflowTransactionsPage", () => {
    it("maps booked transactions, excludes pending rows, and builds stable keys", () => {
      const result = mapLunchflowTransactionsPage(
        {
          transactions: [
            {
              id: "tx-1",
              accountId: 62283,
              amount: -12.34,
              currency: "GBP",
              date: "2026-10-29",
              merchant: "COFFEE SHOP",
              description: "CARD PAYMENT COFFEE SHOP",
              isPending: false,
            },
            {
              id: "tx-pending",
              accountId: 62283,
              amount: -5.0,
              currency: "GBP",
              date: "2026-10-30",
              merchant: "PENDING",
              description: "PENDING",
              isPending: true,
            },
          ],
          total: 2,
        },
        "62283",
      );

      expect(result.pending).toBe(1);
      expect(result.nextCursor).toBeNull();
      expect(result.transactions).toHaveLength(1);
      expect(result.transactions[0]).toMatchObject({
        refusalReason: undefined,
        externalKey: lunchflowTransactionKey("62283", "tx-1"),
        amount: "12.34",
        currencyCode: "GBP",
        direction: "debit",
        booked: true,
        bookingDate: "2026-10-29",
        counterpartyName: "COFFEE SHOP",
        remittance: ["CARD PAYMENT COFFEE SHOP"],
      });
      expect(result.transactions[0].externalKey).toMatch(
        /^lunchflow:v1:[a-f0-9]{64}$/,
      );
    });

    it("flags missing id, invalid date, or zero amount as refusals", () => {
      const result = mapLunchflowTransactionsPage(
        {
          transactions: [
            {
              id: "",
              amount: 10,
              currency: "GBP",
              date: "2026-10-29",
              isPending: false,
            },
            {
              id: "tx-bad-date",
              amount: 10,
              currency: "GBP",
              date: "not-a-date",
              isPending: false,
            },
            {
              id: "tx-zero",
              amount: 0,
              currency: "GBP",
              date: "2026-10-29",
              isPending: false,
            },
          ],
        },
        "62283",
      );

      expect(result.transactions.map((t) => t.refusalReason)).toEqual([
        "missing_identity",
        "missing_date",
        "invalid_amount",
      ]);
    });
  });
});
