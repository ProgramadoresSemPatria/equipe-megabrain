'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import type { GithubReturn } from '@/lib/github';
import { notifyError, notifySuccess } from '@/lib/notify';

/**
 * O retorno do OAuth do GitHub chega pela URL (`?github=`); o resultado sai como toast, não dentro da tela.
 * Depois do aviso a query sai da URL, para que recarregar ou compartilhar o link não repita o toast.
 */
export function useGithubReturn(github?: GithubReturn) {
  const t = useTranslations('Dashboard.github');
  const status = github?.status;
  const code = github?.code;

  useEffect(() => {
    if (status === 'connected') {
      notifySuccess(t('connected'));
    } else if (status === 'error') {
      notifyError(code === 'GITHUB_IN_USE' ? t('errorInUse') : t('error'));
    } else {
      return;
    }
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [status, code, t]);
}
