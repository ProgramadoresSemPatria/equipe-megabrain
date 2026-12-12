'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { Modal } from '@/components/modal';

/** Limites de `reason` em `POST /v1/admin/certificates/{code}/revoke`. */
const REASON_MIN = 3;
const REASON_MAX = 500;

interface RevokeDialogProps {
  code: string;
  candidate: string;
  track: string;
  pending: boolean;
  /** Código de erro da API para mostrar ao admin; `null` quando não houve erro. */
  error: string | null;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** Revogação exige motivo (ADM-03); a verificação pública passa a mostrar Revogado. */
export function RevokeDialog({ code, candidate, track, pending, error, onConfirm, onCancel }: RevokeDialogProps) {
  const t = useTranslations('Admin.revoke');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const trimmed = reason.trim();
    if (trimmed.length < REASON_MIN) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onConfirm(trimmed);
  }

  return (
    <Modal labelledBy="revoke-title" onClose={onCancel} dismissible={!pending} initialFocus={field}>
      <h2 id="revoke-title" className="font-title text-title-3 font-bold">
        {t('title')}
      </h2>
      <p className="mt-1 text-caption text-fg-muted">
        <span className="font-mono">{code}</span> {candidate}, {track}
      </p>
      <p className="mt-4 text-small text-fg-muted">{t('warning')}</p>

      <label htmlFor="revoke-reason" className="mt-4 block text-small font-bold">
        {t('reason')}
      </label>
      <textarea
        id="revoke-reason"
        ref={field}
        value={reason}
        maxLength={REASON_MAX}
        rows={3}
        aria-invalid={invalid}
        aria-describedby="revoke-hint"
        onChange={(event) => setReason(event.target.value)}
        className="mt-2 w-full rounded-control border border-purple bg-canvas p-3 text-small aria-invalid:border-fail"
      />
      <p id="revoke-hint" className={`mt-2 text-caption ${invalid ? 'text-fail' : 'text-fg-subtle'}`}>
        {invalid ? t('required', { min: REASON_MIN }) : t('hint')}
      </p>

      {error ? (
        <p role="alert" className="mt-3 text-small text-fail">
          {t(error === 'ALREADY_REVOKED' ? 'alreadyRevoked' : 'error')}
        </p>
      ) : null}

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
          onClick={submit}
          disabled={pending}
          className="h-11 rounded-control bg-fail-bg px-5 text-small font-bold text-fail ring-1 ring-fail-border hover:opacity-90 disabled:opacity-60"
        >
          {t('confirm')}
        </button>
      </div>
    </Modal>
  );
}
