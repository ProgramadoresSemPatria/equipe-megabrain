'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { Modal } from '@/components/modal';

/** Ações do admin que pedem confirmação simples (a revogação tem o próprio diálogo, com motivo). */
export type ConfirmAction = 'resume' | 'resetCooldown';

interface ConfirmDialogProps {
  action: ConfirmAction;
  candidate: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ action, candidate, pending, onConfirm, onCancel }: ConfirmDialogProps) {
  const t = useTranslations('Admin.confirm');
  const titleId = useId();

  return (
    <Modal labelledBy={titleId} onClose={onCancel} dismissible={!pending}>
      <h2 id={titleId} className="font-title text-title-3 font-bold">
        {t(`${action}.title`)}
      </h2>
      <p className="mt-1 text-caption text-fg-muted">{candidate}</p>
      <p className="mt-4 text-small text-fg-muted">{t(`${action}.body`)}</p>
      <div className="mt-5 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={pending}
          className="h-11 rounded-control border border-card-border px-5 text-small font-bold hover:bg-option disabled:opacity-60"
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={pending}
          className="h-11 rounded-control bg-purple px-5 text-small font-bold text-fg hover:opacity-90 disabled:opacity-60"
        >
          {t(`${action}.confirm`)}
        </button>
      </div>
    </Modal>
  );
}
