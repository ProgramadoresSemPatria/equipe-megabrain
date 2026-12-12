'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { browserApi, REFRESH_TIMEOUT_MS } from '@/lib/api/browser';
import type { Schemas } from '@/lib/api/client';

type Me = Schemas['Me'];

/** Tempo máximo do `GET /v1/me`; estourado, cai no estado de erro com "Tentar de novo". Igual ao do refresh. */
export const ME_TIMEOUT_MS = REFRESH_TIMEOUT_MS;

export interface UseMeResult {
  /** `null` enquanto carrega ou depois de uma falha. */
  me: Me | null;
  /** A carga falhou: a tela mostra o erro e oferece `reload`. */
  failed: boolean;
  /** Busca `/v1/me` de novo, para o "Tentar de novo". */
  reload: () => Promise<void>;
}

/**
 * Busca `/v1/me` ao montar a tela. O 401 já é tratado pelo cliente da sessão (AUTH-07).
 * Não guarda cache entre telas: a `eligibility` muda logo depois de criar a tentativa.
 */
export function useMe(): UseMeResult {
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    setFailed(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ME_TIMEOUT_MS);
    try {
      const { data } = await browserApi().GET('/v1/me', { signal: controller.signal });
      if (data) {
        setMe(data);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
    }
  }, []);
  // O StrictMode (dev) monta o efeito duas vezes; a ref sobrevive e evita o `GET /v1/me` duplicado.
  const loadedOnMount = useRef(false);

  useEffect(() => {
    if (loadedOnMount.current) {
      return;
    }
    loadedOnMount.current = true;
    void reload();
  }, [reload]);

  return { me, failed, reload };
}
