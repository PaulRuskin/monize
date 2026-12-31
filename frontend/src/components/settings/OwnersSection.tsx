'use client';

import { useState, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import toast from 'react-hot-toast';
import { CARD_CLASS } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { ownersApi } from '@/lib/owners';
import { getErrorMessage } from '@/lib/errors';
import { createLogger } from '@/lib/logger';
import type { Owner } from '@/types/owner';

const logger = createLogger('OwnersSection');

const COLOR_PRESETS = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#64748B',
];

export function OwnersSection() {
  const t = useTranslations('settings.owners');
  const [owners, setOwners] = useState<Owner[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Owner | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#3B82F6');
  const [isSaving, setIsSaving] = useState(false);

  const [deleting, setDeleting] = useState<Owner | null>(null);
  const [reassignToId, setReassignToId] = useState('');
  const [clearUnassigned, setClearUnassigned] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadOwners = useCallback(async () => {
    try {
      const list = await ownersApi.getAll();
      setOwners(list);
    } catch (error) {
      logger.error('Failed to load owners:', error);
      toast.error(getErrorMessage(error, t('toasts.loadFailed')));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadOwners();
  }, [loadOwners]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setColor(COLOR_PRESETS[owners.length % COLOR_PRESETS.length]);
    setFormOpen(true);
  };

  const openEdit = (owner: Owner) => {
    setEditing(owner);
    setName(owner.name);
    setColor(owner.color || COLOR_PRESETS[0]);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setIsSaving(true);
    try {
      if (editing) {
        await ownersApi.update(editing.id, { name: trimmed, color });
        toast.success(t('toasts.updated'));
      } else {
        await ownersApi.create({ name: trimmed, color });
        toast.success(t('toasts.created'));
      }
      setFormOpen(false);
      await loadOwners();
    } catch (error) {
      toast.error(getErrorMessage(error, t('toasts.saveFailed')));
    } finally {
      setIsSaving(false);
    }
  };

  const openDelete = (owner: Owner) => {
    setDeleting(owner);
    setReassignToId('');
    setClearUnassigned(false);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await ownersApi.delete(deleting.id, {
        reassignToOwnerId: reassignToId || undefined,
        clearUnassigned: !reassignToId && clearUnassigned ? true : undefined,
      });
      toast.success(t('toasts.deleted'));
      setDeleting(null);
      await loadOwners();
    } catch (error) {
      toast.error(getErrorMessage(error, t('toasts.deleteFailed')));
    } finally {
      setIsDeleting(false);
    }
  };

  const otherOwners = deleting ? owners.filter((o) => o.id !== deleting.id) : [];

  return (
    <section id="owners" className={`${CARD_CLASS} p-6 scroll-mt-6`}>
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {t('heading')}
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {t('description')}
          </p>
        </div>
        <Button onClick={openCreate} size="sm">
          {t('addButton')}
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('loading')}</p>
      ) : owners.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('empty')}</p>
      ) : (
        <ul className="divide-y divide-gray-200 dark:divide-gray-700">
          {owners.map((owner) => (
            <li
              key={owner.id}
              className="py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className="inline-block h-3.5 w-3.5 rounded-full shrink-0 border border-black/10"
                  style={{ backgroundColor: owner.color || '#64748B' }}
                  aria-hidden="true"
                />
                <span className="font-medium text-gray-900 dark:text-gray-100 truncate">
                  {owner.name}
                </span>
                <Badge variant="gray">
                  {t('accountCount', { count: owner.accountCount ?? 0 })}
                </Badge>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => openEdit(owner)}>
                  {t('editButton')}
                </Button>
                <Button variant="danger" size="sm" onClick={() => openDelete(owner)}>
                  {t('deleteButton')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? t('editModalTitle') : t('createModalTitle')}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Input
            label={t('nameLabel')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('namePlaceholder')}
            maxLength={100}
            required
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              {t('colorLabel')}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setColor(preset)}
                  aria-label={preset}
                  aria-pressed={color.toLowerCase() === preset.toLowerCase()}
                  className={`h-7 w-7 rounded-full border-2 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    color.toLowerCase() === preset.toLowerCase()
                      ? 'border-gray-900 dark:border-white scale-110'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: preset }}
                />
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setFormOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={isSaving || !name.trim()}>
              {editing ? t('save') : t('create')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('deleteModalTitle')}
      >
        {deleting && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {t('deleteConfirm', { name: deleting.name })}
            </p>
            {(deleting.accountCount ?? 0) > 0 && (
              <div className="space-y-3 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-3">
                <p className="text-sm text-amber-800 dark:text-amber-200">
                  {t('deleteInUseHint', { count: deleting.accountCount ?? 0 })}
                </p>
                {otherOwners.length > 0 && (
                  <Select
                    label={t('reassignLabel')}
                    value={reassignToId}
                    onChange={(e) => setReassignToId(e.target.value)}
                    options={[
                      { value: '', label: t('reassignNone') },
                      ...otherOwners.map((o) => ({ value: o.id, label: o.name })),
                    ]}
                  />
                )}
                {!reassignToId && (
                  <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="checkbox"
                      checked={clearUnassigned}
                      onChange={(e) => setClearUnassigned(e.target.checked)}
                      className="rounded border-gray-300 text-blue-600 focus-visible:ring-blue-500"
                    />
                    <span>{t('clearSoleOwnedLabel')}</span>
                  </label>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDeleting(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={handleDelete}
                disabled={isDeleting}
              >
                {t('deleteButton')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
