'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Select } from '@/components/ui/Select';
import { ownersApi } from '@/lib/owners';
import { UNASSIGNED_OWNER_ID, type Owner } from '@/types/owner';

interface ReportOwnerSelectProps {
  value: string;
  onChange: (ownerId: string) => void;
  /** Optional preloaded owners list; if omitted, loads via `ownersApi.getAll()`. */
  owners?: Owner[];
  className?: string;
}

/**
 * Shared owner scope selector for report toolbars. Renders nothing when the
 * user has no configured owners so reports stay clean by default.
 */
export function ReportOwnerSelect({
  value,
  onChange,
  owners: providedOwners,
  className = 'w-full sm:w-48',
}: ReportOwnerSelectProps) {
  const t = useTranslations('reports');
  const [loadedOwners, setLoadedOwners] = useState<Owner[]>([]);

  useEffect(() => {
    if (providedOwners !== undefined) return;
    let cancelled = false;
    ownersApi
      .getAll()
      .then((list) => {
        if (!cancelled) setLoadedOwners(list);
      })
      .catch(() => {
        // Ignore in isolated tests that do not mock ownersApi
      });
    return () => {
      cancelled = true;
    };
  }, [providedOwners]);

  const owners = providedOwners ?? loadedOwners;
  if (owners.length === 0) return null;

  return (
    <div className={className}>
      <Select
        aria-label={t('netWorth.ownerFilter')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={[
          { value: '', label: t('netWorth.allOwners') },
          ...owners.map((o) => ({ value: o.id, label: o.name })),
          { value: UNASSIGNED_OWNER_ID, label: t('netWorth.unassigned') },
        ]}
      />
    </div>
  );
}
