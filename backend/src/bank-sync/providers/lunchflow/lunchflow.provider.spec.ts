import { LunchflowClient } from "./lunchflow.client";
import { LunchflowProvider } from "./lunchflow.provider";
import { UNKNOWN_BANK_OPERATION } from "../../bank-operation";

describe("LunchflowProvider", () => {
  const client = {
    fetchTransactions: jest.fn(),
    fetchBalance: jest.fn(),
  } as unknown as jest.Mocked<Pick<LunchflowClient, "fetchTransactions" | "fetchBalance">>;

  const provider = new LunchflowProvider(client as unknown as LunchflowClient);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("filters transactions to the requested window and returns balance", async () => {
    client.fetchTransactions.mockResolvedValue({
      pending: 1,
      transactions: [
        {
          entryReference: "t1",
          transactionId: "t1",
          bankReference: null,
          amount: "10",
          currencyCode: "GBP",
          direction: "debit",
          booked: true,
          bookingDate: "2026-10-01",
          valueDate: null,
          transactionDate: null,
          counterpartyName: "Old",
          remittance: [],
          operation: UNKNOWN_BANK_OPERATION,
        },
        {
          entryReference: "t2",
          transactionId: "t2",
          bankReference: null,
          amount: "20",
          currencyCode: "GBP",
          direction: "credit",
          booked: true,
          bookingDate: "2026-10-15",
          valueDate: null,
          transactionDate: null,
          counterpartyName: "InWindow",
          remittance: [],
          operation: UNKNOWN_BANK_OPERATION,
        },
      ],
    });
    client.fetchBalance.mockResolvedValue({
      amount: "150.5",
      currencyCode: "GBP",
      referenceDate: "2026-10-20",
      balanceType: "closing",
      reportedAt: "2026-10-20T10:00:00.000Z",
    });

    const result = await provider.readAccount(
      "user-1",
      { provider: "lunchflow", credentialId: "cred-1", apiKey: "lf_key_1234" },
      "62283",
      { dateFrom: "2026-10-10", dateTo: "2026-10-20" },
    );

    expect(result.currencyCode).toBe("GBP");
    expect(result.pending).toBe(1);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0].entryReference).toBe("t2");
    expect(result.balance?.amount).toBe("150.5");
  });

  it("tolerates balance failure when transactions succeed", async () => {
    client.fetchTransactions.mockResolvedValue({
      pending: 0,
      transactions: [
        {
          entryReference: "t2",
          transactionId: "t2",
          bankReference: null,
          amount: "20",
          currencyCode: "GBP",
          direction: "credit",
          booked: true,
          bookingDate: "2026-10-15",
          valueDate: null,
          transactionDate: null,
          counterpartyName: "InWindow",
          remittance: [],
          operation: UNKNOWN_BANK_OPERATION,
        },
      ],
    });
    client.fetchBalance.mockRejectedValue(new Error("balance down"));

    const result = await provider.readAccount(
      "user-1",
      { provider: "lunchflow", credentialId: "cred-1", apiKey: "lf_key_1234" },
      "62283",
      { dateFrom: "2026-10-10", dateTo: "2026-10-20" },
    );

    expect(result.balance).toBeNull();
    expect(result.currencyCode).toBe("GBP");
    expect(result.balanceFailure).toBeInstanceOf(Error);
  });
});
