import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DataSource, EntityManager, In } from "typeorm";
import { withScopedDb } from "../common/db/scoped-db";
import { lockAccountsForBalanceWrite } from "../common/db/locks";
import { tr } from "../i18n/translate";
import { Account } from "../accounts/entities/account.entity";
import { Owner } from "./entities/owner.entity";
import { AccountOwnership } from "./entities/account-ownership.entity";
import {
  AccountOwnershipInputDto,
  AccountOwnershipView,
} from "./dto/account-ownership.dto";
import { ParsedOwnerFilter } from "./owner-filter.util";

const SHARE_SCALE = 10_000;
const FULL_SHARE_UNITS = 100 * SHARE_SCALE;

@Injectable()
export class AccountOwnershipService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Pure validation for an account's ownership list (OWN-001):
   * - Empty list is valid (unassigned).
   * - Otherwise every ownerId is distinct, every sharePercent is in (0, 100],
   *   and the exact sum in 0.0001% units equals 100.0000%.
   */
  validateEntries(entries: readonly AccountOwnershipInputDto[]): void {
    if (entries.length === 0) return;

    const seen = new Set<string>();
    let totalUnits = 0;

    for (const entry of entries) {
      if (seen.has(entry.ownerId)) {
        throw new BadRequestException(
          tr(
            "errors.owners.duplicateAccountOwner",
            "An owner can only appear once per account",
          ),
        );
      }
      seen.add(entry.ownerId);

      const units = Math.round(Number(entry.sharePercent) * SHARE_SCALE);
      if (!Number.isFinite(units) || units <= 0 || units > FULL_SHARE_UNITS) {
        throw new BadRequestException(
          tr(
            "errors.owners.invalidSharePercent",
            "Each ownership share must be greater than 0 and at most 100",
          ),
        );
      }
      totalUnits += units;
    }

    if (totalUnits !== FULL_SHARE_UNITS) {
      throw new BadRequestException(
        tr(
          "errors.owners.sharesMustSumTo100",
          "Account ownership shares must sum to exactly 100%",
        ),
      );
    }
  }

  /**
   * Replace an account's ownership rows inside the caller's transaction.
   * Mirrors identically to the account's linked investment half (OWN-002),
   * locking both account rows in deterministic id order first.
   */
  async setAccountOwnerships(
    manager: EntityManager,
    userId: string,
    accountId: string,
    entries: readonly AccountOwnershipInputDto[],
  ): Promise<AccountOwnershipView[]> {
    this.validateEntries(entries);

    const accountRepo = manager.getRepository(Account);
    const account = await accountRepo.findOne({
      where: { id: accountId, userId },
      select: ["id", "userId", "linkedAccountId"],
    });
    if (!account) {
      throw new NotFoundException(
        tr("errors.accounts.notFound", "Account not found"),
      );
    }

    const targetAccountIds =
      account.linkedAccountId && account.linkedAccountId !== account.id
        ? [account.id, account.linkedAccountId]
        : [account.id];

    await lockAccountsForBalanceWrite(manager, targetAccountIds);

    const ownerMap = new Map<string, Owner>();
    if (entries.length > 0) {
      const ownerIds = entries.map((e) => e.ownerId);
      const owners = await manager.getRepository(Owner).find({
        where: { userId, id: In(ownerIds) },
      });
      for (const owner of owners) {
        ownerMap.set(owner.id, owner);
      }
      if (ownerMap.size !== ownerIds.length) {
        throw new NotFoundException(
          tr("errors.owners.notFound", "Owner not found"),
        );
      }
    }

    const ownershipRepo = manager.getRepository(AccountOwnership);
    for (const targetId of targetAccountIds) {
      await ownershipRepo.delete({ userId, accountId: targetId });
      if (entries.length > 0) {
        const rows = entries.map((entry) =>
          ownershipRepo.create({
            userId,
            accountId: targetId,
            ownerId: entry.ownerId,
            sharePercent:
              Math.round(Number(entry.sharePercent) * SHARE_SCALE) /
              SHARE_SCALE,
          }),
        );
        await ownershipRepo.save(rows);
      }
    }

    return entries
      .map((entry) => {
        const owner = ownerMap.get(entry.ownerId)!;
        return {
          ownerId: owner.id,
          ownerName: owner.name,
          ownerColor: owner.color,
          ownerIcon: owner.icon,
          sharePercent:
            Math.round(Number(entry.sharePercent) * SHARE_SCALE) / SHARE_SCALE,
        };
      })
      .sort(
        (a, b) =>
          b.sharePercent - a.sharePercent ||
          a.ownerName.localeCompare(b.ownerName),
      );
  }

  /**
   * Load ownership views for a batch of accounts in one query.
   */
  async getOwnershipsForAccounts(
    manager: EntityManager,
    userId: string,
    accountIds: readonly string[],
  ): Promise<Map<string, AccountOwnershipView[]>> {
    const result = new Map<string, AccountOwnershipView[]>();
    if (accountIds.length === 0) return result;

    const rows: Array<{
      account_id: string;
      owner_id: string;
      owner_name: string;
      owner_color: string | null;
      owner_icon: string | null;
      share_percent: string;
    }> = await manager.query(
      `SELECT ao.account_id,
              ao.owner_id,
              o.name AS owner_name,
              o.color AS owner_color,
              o.icon AS owner_icon,
              ao.share_percent
         FROM account_ownerships ao
         JOIN owners o ON o.id = ao.owner_id AND o.user_id = ao.user_id
        WHERE ao.user_id = $1
          AND ao.account_id = ANY($2::uuid[])
        ORDER BY ao.share_percent DESC, o.sort_order ASC, LOWER(o.name) ASC`,
      [userId, [...accountIds]],
    );

    for (const row of rows) {
      const list = result.get(row.account_id) ?? [];
      list.push({
        ownerId: row.owner_id,
        ownerName: row.owner_name,
        ownerColor: row.owner_color,
        ownerIcon: row.owner_icon,
        sharePercent: Number(row.share_percent),
      });
      result.set(row.account_id, list);
    }

    return result;
  }

  /**
   * Resolve per-account ownership weight in (0, 1] for an active owner filter.
   * Accounts with weight 0 are omitted from the returned map.
   *
   * - If `account` has ownership rows matching `filter.ownerIds`, its weight is
   *   `sum(share_percent) / 100` (clamped at 1).
   * - If `filter.includeUnassigned` is true and `account` has zero ownership
   *   rows, its weight is `1`.
   */
  async resolveAccountWeights(
    userId: string,
    filter: ParsedOwnerFilter,
    manager?: EntityManager,
  ): Promise<Map<string, number>> {
    const run = async (m: EntityManager): Promise<Map<string, number>> => {
      const weights = new Map<string, number>();

      if (filter.ownerIds.length > 0) {
        const rows: Array<{ account_id: string; total_share: string }> =
          await m.query(
            `SELECT account_id, SUM(share_percent)::text AS total_share
               FROM account_ownerships
              WHERE user_id = $1
                AND owner_id = ANY($2::uuid[])
              GROUP BY account_id`,
            [userId, filter.ownerIds],
          );

        for (const row of rows) {
          const share = Number(row.total_share);
          if (share > 0) {
            weights.set(row.account_id, Math.min(1, share / 100));
          }
        }
      }

      if (filter.includeUnassigned) {
        const unassignedRows: Array<{ id: string }> = await m.query(
          `SELECT a.id
             FROM accounts a
            WHERE a.user_id = $1
              AND NOT EXISTS (
                SELECT 1 FROM account_ownerships ao
                 WHERE ao.account_id = a.id AND ao.user_id = a.user_id
              )`,
          [userId],
        );
        for (const row of unassignedRows) {
          weights.set(row.id, 1);
        }
      }

      return weights;
    };

    if (manager) {
      return run(manager);
    }
    return withScopedDb(this.dataSource, run);
  }
}
