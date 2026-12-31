import { Injectable } from "@nestjs/common";
import { BankSyncProviderError } from "../bank-sync-provider.errors";
import type {
  BankAccountRead,
  BankBalance,
  BankReadProvider,
  BankSyncCredentials,
  PsuContext,
} from "../bank-sync-provider.interface";
import { LunchflowClient } from "./lunchflow.client";

/**
 * `BankReadProvider` adapter for Lunch Flow's Personal REST API.
 * Fetches booked transactions and current balance for one account, filtering
 * transactions to the requested inclusive calendar-date window.
 */
@Injectable()
export class LunchflowProvider implements BankReadProvider {
  readonly name = "lunchflow" as const;

  constructor(private readonly client: LunchflowClient) {}

  async readAccount(
    _userId: string,
    credentials: BankSyncCredentials,
    accountId: string,
    window: { dateFrom: string; dateTo: string },
    _psu?: PsuContext | null,
  ): Promise<BankAccountRead> {
    if (credentials.provider !== "lunchflow") {
      throw new BankSyncProviderError(
        "bad_request",
        "Lunch Flow provider requires Lunch Flow credentials.",
      );
    }

    const { transactions: allTransactions, pending } =
      await this.client.fetchTransactions(credentials.apiKey, accountId);

    const transactions = allTransactions.filter((row) => {
      if (!row.bookingDate) return true;
      return (
        row.bookingDate >= window.dateFrom && row.bookingDate <= window.dateTo
      );
    });

    let balance: BankBalance | null = null;
    let balanceFailure: unknown;
    try {
      balance = await this.client.fetchBalance(credentials.apiKey, accountId);
    } catch (error) {
      // Balance failure is non-fatal when transactions succeeded (spec section 10).
      balanceFailure = error;
    }

    const currencyCode =
      balance?.currencyCode ??
      transactions.find((row) => row.currencyCode !== null)?.currencyCode ??
      null;

    return {
      currencyCode,
      transactions,
      balance,
      pending,
      ...(balanceFailure !== undefined ? { balanceFailure } : {}),
    };
  }
}
