'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { NumericInput } from '@/components/ui/NumericInput';
import { Select } from '@/components/ui/Select';
import { useNumberFormat } from '@/hooks/useNumberFormat';
import type { AccountOwnershipInput, Owner } from '@/types/owner';

interface AccountOwnershipEditorProps {
  owners: Owner[];
  value: AccountOwnershipInput[];
  onChange: (next: AccountOwnershipInput[]) => void;
}

const SHARE_SCALE = 10_000;
const FULL_UNITS = 100 * SHARE_SCALE;

export function totalOwnershipUnits(entries: readonly AccountOwnershipInput[]): number {
  return entries.reduce(
    (sum, item) => sum + Math.round((Number(item.sharePercent) || 0) * SHARE_SCALE),
    0,
  );
}

export function isOwnershipListValid(entries: readonly AccountOwnershipInput[]): boolean {
  if (entries.length === 0) return true;
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.ownerId)) return false;
    seen.add(entry.ownerId);
    const units = Math.round((Number(entry.sharePercent) || 0) * SHARE_SCALE);
    if (units <= 0 || units > FULL_UNITS) return false;
  }
  return totalOwnershipUnits(entries) === FULL_UNITS;
}

export function AccountOwnershipEditor({
  owners,
  value,
  onChange,
}: AccountOwnershipEditorProps) {
  const t = useTranslations('accounts.ownership');
  const { formatPercent } = useNumberFormat();

  const ownerMap = new Map(owners.map((o) => [o.id, o]));
  const usedIds = new Set(value.map((v) => v.ownerId));
  const availableOwners = owners.filter((o) => !usedIds.has(o.id));

  const totalUnits = totalOwnershipUnits(value);
  const totalPercent = totalUnits / SHARE_SCALE;
  const remainingPercent = (FULL_UNITS - totalUnits) / SHARE_SCALE;

  const handleAddOwner = (ownerId: string) => {
    if (!ownerId) return;
    if (value.length === 0) {
      onChange([{ ownerId, sharePercent: 100 }]);
      return;
    }
    const nextShare = remainingPercent > 0 ? remainingPercent : 0;
    onChange([...value, { ownerId, sharePercent: nextShare }]);
  };

  const handleShareChange = (ownerId: string, num: number | undefined) => {
    onChange(
      value.map((item) =>
        item.ownerId === ownerId
          ? { ...item, sharePercent: num ?? 0 }
          : item,
      ),
    );
  };

  const handleRemove = (ownerId: string) => {
    const next = value.filter((item) => item.ownerId !== ownerId);
    if (next.length === 1) {
      onChange([{ ...next[0], sharePercent: 100 }]);
    } else {
      onChange(next);
    }
  };

  const handleEqualSplit = () => {
    if (value.length === 0) return;
    const baseUnits = Math.floor(FULL_UNITS / value.length);
    const remainder = FULL_UNITS - baseUnits * value.length;
    onChange(
      value.map((item, idx) => ({
        ...item,
        sharePercent: (baseUnits + (idx === 0 ? remainder : 0)) / SHARE_SCALE,
      })),
    );
  };

  return (
    <div className="space-y-3 rounded-md border border-gray-200 dark:border-gray-700 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">
            {t('heading')}
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('hint')}
          </p>
        </div>
        {value.length >= 2 && (
          <Button type="button" variant="secondary" size="sm" onClick={handleEqualSplit}>
            {t('equalSplit')}
          </Button>
        )}
      </div>

      {owners.length === 0 ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {t('noOwnersPrefix')}{' '}
          <Link
            href="/settings#owners"
            className="text-blue-600 dark:text-blue-400 hover:underline"
          >
            {t('manageOwnersLink')}
          </Link>
        </p>
      ) : (
        <>
          {value.length > 0 && (
            <div className="space-y-2">
              {value.map((entry) => {
                const owner = ownerMap.get(entry.ownerId);
                return (
                  <div
                    key={entry.ownerId}
                    className="flex items-center gap-3"
                  >
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span
                        className="inline-block h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: owner?.color || '#64748B' }}
                        aria-hidden="true"
                      />
                      <span className="text-sm text-gray-900 dark:text-gray-100 truncate">
                        {owner?.name ?? entry.ownerId}
                      </span>
                    </div>
                    <div className="w-28">
                      <NumericInput
                        aria-label={t('sharePercentAria', {
                          name: owner?.name ?? entry.ownerId,
                        })}
                        value={entry.sharePercent}
                        onChange={(val) => handleShareChange(entry.ownerId, val)}
                        min={0}
                        max={100}
                        decimalPlaces={4}
                        suffix="%"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemove(entry.ownerId)}
                    >
                      {t('remove')}
                    </Button>
                  </div>
                );
              })}

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-gray-500 dark:text-gray-400">
                  {t('totalLabel', {
                    percent: formatPercent(totalPercent, 2),
                  })}
                </span>
                {totalUnits !== FULL_UNITS && (
                  <span className="text-red-600 dark:text-red-400 font-medium">
                    {t('mustSumTo100')}
                  </span>
                )}
              </div>
            </div>
          )}

          {availableOwners.length > 0 && (
            <Select
              aria-label={t('addOwnerLabel')}
              value=""
              onChange={(e) => handleAddOwner(e.target.value)}
              options={[
                { value: '', label: t('addOwnerPlaceholder') },
                ...availableOwners.map((o) => ({ value: o.id, label: o.name })),
              ]}
            />
          )}
        </>
      )}
    </div>
  );
}
