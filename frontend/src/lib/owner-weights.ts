import type { Account } from '@/types/account';
import { UNASSIGNED_OWNER_ID, type AccountOwnership } from '@/types/owner';

/**
 * Ownership weight in [0, 1] for an account under a single-selection owner
 * filter (`null` = all, `'unassigned'` = unassigned, else owner UUID).
 */
export function ownerWeightOf(
  account: Pick<Account, 'ownerships'>,
  selectedOwnerId: string | null,
): number {
  if (!selectedOwnerId) return 1;
  const ownerships = account.ownerships ?? [];
  if (selectedOwnerId === UNASSIGNED_OWNER_ID) {
    return ownerships.length === 0 ? 1 : 0;
  }
  const match = ownerships.find((o) => o.ownerId === selectedOwnerId);
  return match ? Math.min(1, match.sharePercent / 100) : 0;
}

export interface OwnerEquityShare {
  ownerId: string;
  ownerName: string;
  ownerColor: string | null;
  assetSharePercent: number;
  loanSharePercent: number;
  assetValueShare: number;
  loanOwedShare: number;
  equityShare: number;
}

/**
 * Per-owner equity breakdown for an asset and its optional linked loan:
 * `equity(o) = assetValue * w_asset(o) - loanOwed * w_loan(o)`.
 * Returns an empty list when neither account has ownership rows.
 */
export function computeOwnerEquityBreakdown(
  assetOwnerships: readonly AccountOwnership[] | undefined,
  loanOwnerships: readonly AccountOwnership[] | undefined,
  assetValue: number,
  loanOwed: number,
): OwnerEquityShare[] {
  const assetList = assetOwnerships ?? [];
  const loanList = loanOwnerships ?? [];
  if (assetList.length === 0 && loanList.length === 0) return [];

  const byOwner = new Map<
    string,
    {
      ownerId: string;
      ownerName: string;
      ownerColor: string | null;
      assetSharePercent: number;
      loanSharePercent: number;
    }
  >();

  for (const o of assetList) {
    byOwner.set(o.ownerId, {
      ownerId: o.ownerId,
      ownerName: o.ownerName,
      ownerColor: o.ownerColor,
      assetSharePercent: o.sharePercent,
      loanSharePercent: 0,
    });
  }
  for (const o of loanList) {
    const existing = byOwner.get(o.ownerId);
    if (existing) {
      existing.loanSharePercent = o.sharePercent;
    } else {
      byOwner.set(o.ownerId, {
        ownerId: o.ownerId,
        ownerName: o.ownerName,
        ownerColor: o.ownerColor,
        assetSharePercent: 0,
        loanSharePercent: o.sharePercent,
      });
    }
  }

  return Array.from(byOwner.values())
    .map((entry) => {
      const assetValueShare = assetValue * (entry.assetSharePercent / 100);
      const loanOwedShare = loanOwed * (entry.loanSharePercent / 100);
      return {
        ...entry,
        assetValueShare,
        loanOwedShare,
        equityShare: assetValueShare - loanOwedShare,
      };
    })
    .sort(
      (a, b) =>
        b.assetSharePercent - a.assetSharePercent ||
        a.ownerName.localeCompare(b.ownerName),
    );
}
