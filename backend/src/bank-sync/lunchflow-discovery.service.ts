import { ConflictException, Injectable } from "@nestjs/common";
import { DataSource } from "typeorm";
import { getActiveScopedManager, withScopedDb } from "../common/db/scoped-db";
import { tr } from "../i18n/translate";
import { User } from "../users/entities/user.entity";
import { BankSyncCredentialsService } from "./bank-sync-credentials.service";
import {
  BANK_SYNC_DEFAULT_NOTIFY_SUCCESS,
  BANK_SYNC_DEFAULT_TAG_OPERATION_TYPE,
} from "./bank-sync.constants";
import { BankSyncAccount } from "./entities/bank-sync-account.entity";
import { BankSyncConnection } from "./entities/bank-sync-connection.entity";
import { BankSyncCredential } from "./entities/bank-sync-credential.entity";
import { BankSyncProviderError } from "./providers/bank-sync-provider.errors";
import { LunchflowClient } from "./providers/lunchflow/lunchflow.client";
import {
  lunchflowAccountHash,
  lunchflowSessionId,
} from "./providers/lunchflow/lunchflow.identity";
import type { LunchflowRawAccount } from "./providers/lunchflow/lunchflow.mapper";
import type { BankBalance } from "./providers/bank-sync-provider.interface";

export type LunchflowReadError =
  | "unauthorized"
  | "payment_required"
  | "rate_limited"
  | "unavailable"
  | "invalid_response"
  | "no_accounts"
  | "partial_data";

export interface LunchflowDiscoveryView {
  ok: boolean;
  reviewRequired: boolean;
  errors: LunchflowReadError[];
  connections: Array<{
    id: string;
    name: string;
    accounts: Array<{
      id: string;
      name: string | null;
      currencyCode: string | null;
      balance: string | null;
      balanceAt: string | null;
    }>;
  }>;
}

function classifyDiscoveryError(error: unknown): LunchflowReadError {
  if (error instanceof BankSyncProviderError) {
    if (error.kind === "unauthorized") return "unauthorized";
    if (error.status === 402) return "payment_required";
    if (error.kind === "rate_limited") return "rate_limited";
    if (error.kind === "unavailable") return "unavailable";
  }
  return "invalid_response";
}

interface DiscoveredAccount {
  raw: LunchflowRawAccount;
  balance: BankBalance | null;
}

/**
 * Discovers institutions and accounts exposed by the user's Lunch Flow REST API
 * destination. Metadata-only: never links accounts, imports transactions, or
 * enables automatic sync.
 */
@Injectable()
export class LunchflowDiscoveryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly credentials: BankSyncCredentialsService,
    private readonly client: LunchflowClient,
  ) {}

  async discover(userId: string): Promise<LunchflowDiscoveryView> {
    if (getActiveScopedManager()) {
      throw new Error(
        "Discover Lunch Flow accounts outside an active database transaction",
      );
    }

    const credential = await this.credentials.resolveCredentials(
      userId,
      "lunchflow",
    );

    let rawAccounts: LunchflowRawAccount[];
    try {
      rawAccounts = await this.client.listAccounts(credential.apiKey);
    } catch (error) {
      return this.failure(classifyDiscoveryError(error));
    }

    // Fetch balance for each account to obtain currency and latest reported balance.
    const discovered: DiscoveredAccount[] = [];
    let partial = false;
    for (const raw of rawAccounts) {
      let balance: BankBalance | null = null;
      try {
        balance = await this.client.fetchBalance(
          credential.apiKey,
          raw.id,
          raw.lastSyncedAt,
        );
      } catch {
        partial = true;
      }
      discovered.push({ raw, balance });
    }

    return withScopedDb(this.dataSource, async (m) => {
      const owner = await m.getRepository(User).findOne({
        where: { id: userId },
        lock: { mode: "pessimistic_write" },
      });
      if (!owner) {
        throw new ConflictException(
          tr(
            "errors.bankSync.lunchflowOwnerMissing",
            "The account for this Lunch Flow connection no longer exists.",
          ),
        );
      }

      const currentCred = await m.getRepository(BankSyncCredential).findOne({
        where: { id: credential.credentialId, userId, provider: "lunchflow" },
        lock: { mode: "pessimistic_write" },
      });
      if (!currentCred) return this.failure("unauthorized");

      const connectionsRepo = m.getRepository(BankSyncConnection);
      const accountsRepo = m.getRepository(BankSyncAccount);

      await m.query(
        "SELECT id FROM bank_sync_connections WHERE user_id = $1 AND provider = 'lunchflow' ORDER BY id FOR UPDATE",
        [userId],
      );
      const existingConnections = await connectionsRepo.find({
        where: { userId, provider: "lunchflow" },
      });

      const byConnectionId = new Map<string, DiscoveredAccount[]>();
      for (const item of discovered) {
        const list = byConnectionId.get(item.raw.connectionId) ?? [];
        list.push(item);
        byConnectionId.set(item.raw.connectionId, list);
      }

      const seenConnectionIds = new Set<string>();
      const viewConnections: LunchflowDiscoveryView["connections"] = [];
      let reviewRequired = false;

      for (const [remoteConnId, items] of byConnectionId.entries()) {
        const sessionId = lunchflowSessionId(remoteConnId);
        const institutionName = items[0].raw.institutionName;
        const anyNonActive = items.some((i) => i.raw.status !== "ACTIVE");
        const nonActiveError = anyNonActive
          ? tr(
              "errors.bankSync.lunchflowConnectionAttention",
              "Lunch Flow reports that this connection needs attention. Check the bank connection in Lunch Flow.",
            )
          : null;

        let conn = existingConnections.find(
          (row) => row.externalSessionId === sessionId,
        );

        if (!conn) {
          conn = await connectionsRepo.save(
            connectionsRepo.create({
              userId,
              provider: "lunchflow",
              institutionName,
              institutionCountry: "",
              psuType: "personal",
              status: anyNonActive ? "failed" : "active",
              authStateHash: null,
              authStartedAt: null,
              externalSessionId: sessionId,
              validUntil: null,
              autoSync: false,
              lastError: nonActiveError,
              notifySuccess: BANK_SYNC_DEFAULT_NOTIFY_SUCCESS,
              tagOperationType: BANK_SYNC_DEFAULT_TAG_OPERATION_TYPE,
            }),
          );
        } else if (conn.status !== "revoked") {
          conn.institutionName = institutionName;
          conn.status = anyNonActive ? "failed" : "active";
          conn.lastError = nonActiveError;
          await connectionsRepo.save(conn);
        }
        seenConnectionIds.add(conn.id);

        if (anyNonActive) reviewRequired = true;

        const existingAccounts = await accountsRepo.find({
          where: { userId, connectionId: conn.id },
        });
        const seenAccountIds = new Set<string>();
        const viewAccounts: LunchflowDiscoveryView["connections"][number]["accounts"] =
          [];

        for (const item of items) {
          const hash = lunchflowAccountHash(remoteConnId, item.raw.id);
          let acct =
            existingAccounts.find(
              (a) => a.externalAccountId === item.raw.id,
            ) ??
            existingAccounts.find((a) => a.identificationHash === hash);

          const balanceAmount = item.balance
            ? Number(item.balance.amount)
            : null;
          const balanceCurrency = item.balance?.currencyCode ?? null;
          const balanceDate = item.balance?.referenceDate ?? null;
          const balanceAt = item.balance?.reportedAt
            ? new Date(item.balance.reportedAt)
            : item.raw.lastSyncedAt
              ? new Date(item.raw.lastSyncedAt)
              : null;

          if (!acct) {
            acct = await accountsRepo.save(
              accountsRepo.create({
                userId,
                connectionId: conn.id,
                externalAccountId: item.raw.id,
                identificationHash: hash,
                displayName: item.raw.name,
                identifierMasked: null,
                accountIdentifier: null,
                cashAccountType: null,
                currencyCode: balanceCurrency,
                accountId: null,
                syncFromDate: null,
                bankBalance: balanceAmount,
                bankBalanceCurrency: balanceCurrency,
                bankBalanceDate: balanceDate,
                bankBalanceAt: balanceAt,
              }),
            );
          } else {
            acct.externalAccountId = item.raw.id;
            acct.identificationHash = hash;
            acct.displayName = item.raw.name;
            if (balanceCurrency && !acct.accountId) {
              acct.currencyCode = balanceCurrency;
            } else if (balanceCurrency && !acct.currencyCode) {
              acct.currencyCode = balanceCurrency;
            }
            if (balanceAmount !== null) {
              acct.bankBalance = balanceAmount;
              acct.bankBalanceCurrency = balanceCurrency;
              acct.bankBalanceDate = balanceDate;
              acct.bankBalanceAt = balanceAt;
            }
            await accountsRepo.save(acct);
          }

          seenAccountIds.add(acct.id);
          viewAccounts.push({
            id: acct.id,
            name: acct.displayName,
            currencyCode: acct.currencyCode,
            balance: item.balance?.amount ?? null,
            balanceAt: balanceAt ? balanceAt.toISOString() : null,
          });
        }

        // Linked accounts missing from discovery need review (e.g. toggled off in Account Access).
        const missingLinked = existingAccounts.some(
          (a) => !seenAccountIds.has(a.id) && a.accountId !== null,
        );
        if (missingLinked && conn.status !== "revoked") {
          reviewRequired = true;
          conn.status = "failed";
          conn.lastError = tr(
            "errors.bankSync.lunchflowAccountMissing",
            "A linked account was not returned by Lunch Flow. Check Account Access for your REST API destination in Lunch Flow.",
          );
          await connectionsRepo.save(conn);
        }

        viewConnections.push({
          id: conn.id,
          name: conn.institutionName,
          accounts: viewAccounts,
        });
      }

      // Existing active connections absent from discovery: mark failed, preserve mappings.
      for (const conn of existingConnections) {
        if (seenConnectionIds.has(conn.id) || conn.status === "revoked") {
          continue;
        }
        reviewRequired = true;
        conn.status = "failed";
        conn.lastError = tr(
          "errors.bankSync.lunchflowInstitutionMissing",
          "This institution was not returned by Lunch Flow. Check Account Access in Lunch Flow or stop syncing it here.",
        );
        await connectionsRepo.save(conn);
      }

      const errors: LunchflowReadError[] = [];
      if (discovered.length === 0) errors.push("no_accounts");
      if (partial) errors.push("partial_data");

      return {
        ok: true,
        reviewRequired: reviewRequired || errors.length > 0,
        errors,
        connections: viewConnections,
      };
    });
  }

  private failure(error: LunchflowReadError): LunchflowDiscoveryView {
    return {
      ok: false,
      reviewRequired: true,
      errors: [error],
      connections: [],
    };
  }
}
