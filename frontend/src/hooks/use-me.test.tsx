import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Schemas } from '@/lib/api/client';
import { ME_TIMEOUT_MS, useMe } from './use-me';

const fetchMock = vi.fn<typeof fetch>();

// Espelha o exemplo `escolha-trilha` de `GET /v1/me` em backend/contracts/api.openapi.yaml.
const ME: Schemas['Me'] = {
  user: { id: '0f1e2d3c-4b5a-4968-8776-655443322110', name: 'Ana Ribeiro', email: 'ana@example.com', role: 'USER' },
  github: { login: 'anaribeiro' },
  activeAttempt: null,
  cooldownUntil: null,
  certificate: null,
  eligibility: { canStart: true, blockedReason: null, until: null },
  serverTime: '2026-12-12T13:57:00Z',
};

function problem(status: number, code: string) {
  return Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

describe('useMe', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it('busca /v1/me ao montar e devolve o usuário', async () => {
    fetchMock.mockResolvedValue(Response.json(ME));
    const { result } = renderHook(() => useMe());

    expect(result.current.me).toBeNull();
    await waitFor(() => expect(result.current.me).toEqual(ME));
    expect(result.current.failed).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new URL((fetchMock.mock.calls[0]?.[0] as Request).url).pathname).toBe('/api/v1/me');
  });

  it('marca a falha quando a API responde com erro', async () => {
    fetchMock.mockResolvedValue(problem(500, 'INTERNAL'));
    const { result } = renderHook(() => useMe());

    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.me).toBeNull();
  });

  it('marca a falha quando a rede cai', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useMe());

    await waitFor(() => expect(result.current.failed).toBe(true));
  });

  it('reload limpa a falha e busca de novo', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(Response.json(ME));
    const { result } = renderHook(() => useMe());
    await waitFor(() => expect(result.current.failed).toBe(true));

    await act(async () => {
      await result.current.reload();
    });

    expect(result.current.failed).toBe(false);
    expect(result.current.me).toEqual(ME);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uma chamada que nunca resolve cai no estado de erro depois do timeout', async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(
        (input) =>
          new Promise<Response>((_resolve, reject) => {
            (input as Request).signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      );
      const { result } = renderHook(() => useMe());
      expect(result.current.failed).toBe(false);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(ME_TIMEOUT_MS - 1);
      });
      expect(result.current.failed).toBe(false);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(result.current.failed).toBe(true);
      expect(result.current.me).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('em StrictMode busca /v1/me uma vez só e o reload continua funcionando', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(Response.json(ME));
    const { result } = renderHook(() => useMe(), { wrapper: StrictMode });

    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.me).toEqual(ME);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
