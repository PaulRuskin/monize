import { describe, it, expect } from 'vitest';
import {
  computeOwnerEquityBreakdown,
  ownerWeightOf,
} from './owner-weights';
import { UNASSIGNED_OWNER_ID } from '@/types/owner';

describe('owner-weights', () => {
  const alice = {
    ownerId: 'alice',
    ownerName: 'Alice',
    ownerColor: '#3B82F6',
    ownerIcon: null,
    sharePercent: 50,
  };
  const bob = {
    ownerId: 'bob',
    ownerName: 'Bob',
    ownerColor: '#10B981',
    ownerIcon: null,
    sharePercent: 50,
  };

  it('resolves weights for all, specific owner, and unassigned', () => {
    expect(ownerWeightOf({ ownerships: [alice, bob] }, null)).toBe(1);
    expect(ownerWeightOf({ ownerships: [alice, bob] }, 'alice')).toBe(0.5);
    expect(ownerWeightOf({ ownerships: [alice, bob] }, UNASSIGNED_OWNER_ID)).toBe(0);
    expect(ownerWeightOf({ ownerships: [] }, UNASSIGNED_OWNER_ID)).toBe(1);
    expect(ownerWeightOf({ ownerships: [] }, 'alice')).toBe(0);
  });

  it('computes per-owner equity breakdown for a 50/50 home and 50/50 mortgage', () => {
    const breakdown = computeOwnerEquityBreakdown(
      [alice, bob],
      [alice, bob],
      600_000,
      400_000,
    );
    expect(breakdown).toHaveLength(2);
    expect(breakdown[0]).toMatchObject({
      ownerId: 'alice',
      assetValueShare: 300_000,
      loanOwedShare: 200_000,
      equityShare: 100_000,
    });
    expect(breakdown[1]).toMatchObject({
      ownerId: 'bob',
      assetValueShare: 300_000,
      loanOwedShare: 200_000,
      equityShare: 100_000,
    });
  });

  it('handles asymmetric asset and loan ownership', () => {
    const breakdown = computeOwnerEquityBreakdown(
      [alice, bob],
      [{ ...alice, sharePercent: 100 }],
      600_000,
      400_000,
    );
    const aliceRow = breakdown.find((r) => r.ownerId === 'alice')!;
    const bobRow = breakdown.find((r) => r.ownerId === 'bob')!;
    expect(aliceRow.equityShare).toBe(-100_000);
    expect(bobRow.equityShare).toBe(300_000);
  });
});
