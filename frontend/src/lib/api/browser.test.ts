import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFRESH_TIMEOUT_MS, createSessionApi, safeNext } from './browser';

const ORIGIN = window.location.origin;

type Handler = (request: Request) => Response | Promise<Response>;

/** `fetch` falso: registra cada chamada e responde pelo "METHOD /caminho". */
function fakeFetch(routes: Record<string, Handler | Handler[]>) {
  const calls: string[] = [];
  const queues = new Map(
    Object.entries(routes).map(([key, value]) => [key, Array.isArray(value) ? [...value] : [value]]),
  );
  const impl = vi.fn(async (input: Request) => {
    const key = `${input.method} ${new URL(input.url).pathname}`;
    calls.push(key);
    const queue = queues.get(key);
    const handler = queue && (queue.length > 1 ? queue.shift() : queue[0]);
    if (!handler) {
      throw new Error(`rota sem resposta no teste: ${key}`);
    }
    return handler(input);
  });
  return { impl, calls };
}

const unauthenticated = () =>
  Response.json({ code: 'UNAUTHENTICATED', message: 'JWT ausente ou expirado' }, { status: 401 });
const refreshed = () => new Response(null, { status: 204 });
const me = () => Response.json({ id: 'u1' });

function goTo(path: string) {
  window.history.pushState({}, '', path);
}

describe('AUTH-07: sessão e redirecionamento ao login', () => {
  const navigate = vi.fn();

  beforeEach(() => {
    goTo('/dashboard/teoria?q=2');
  });

  afterEach(() => {
    navigate.mockReset();
  });

  it('AUTH-07 401 faz um refresh e refaz a chamada original com o resultado', async () => {
    const { impl, calls } = fakeFetch({
      'GET /api/v1/me': [unauthenticated, me],
      'POST /api/v1/auth/refresh': refreshed,
    });
    const api = createSessionApi({ fetch: impl, navigate });

    const { data, response } = await api.GET('/v1/me');

    expect(calls).toEqual(['GET /api/v1/me', 'POST /api/v1/auth/refresh', 'GET /api/v1/me']);
    expect(response.status).toBe(200);
    expect(data).toEqual({ id: 'u1' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('AUTH-07 refresh recusado leva ao login com a tela atual em next', async () => {
    const { impl, calls } = fakeFetch({
      'GET /api/v1/me': unauthenticated,
      'POST /api/v1/auth/refresh': unauthenticated,
    });
    const api = createSessionApi({ fetch: impl, navigate });

    const { response } = await api.GET('/v1/me');

    expect(calls).toEqual(['GET /api/v1/me', 'POST /api/v1/auth/refresh']);
    expect(response.status).toBe(401);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(`/login?next=${encodeURIComponent('/dashboard/teoria?q=2')}`);
  });

  it('AUTH-07 a chamada refeita ainda em 401 leva ao login, sem novo refresh', async () => {
    const { impl, calls } = fakeFetch({
      'GET /api/v1/me': unauthenticated,
      'POST /api/v1/auth/refresh': refreshed,
    });
    const api = createSessionApi({ fetch: impl, navigate });

    await api.GET('/v1/me');

    expect(calls).toEqual(['GET /api/v1/me', 'POST /api/v1/auth/refresh', 'GET /api/v1/me']);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('AUTH-07 vários 401 ao mesmo tempo dividem um único refresh', async () => {
    const { impl, calls } = fakeFetch({
      'GET /api/v1/me': [unauthenticated, unauthenticated, unauthenticated, me],
      'POST /api/v1/auth/refresh': async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return refreshed();
      },
    });
    const api = createSessionApi({ fetch: impl, navigate });

    const results = await Promise.all([api.GET('/v1/me'), api.GET('/v1/me'), api.GET('/v1/me')]);

    expect(calls.filter((call) => call === 'POST /api/v1/auth/refresh')).toHaveLength(1);
    expect(results.map(({ response }) => response.status)).toEqual([200, 200, 200]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('AUTH-07 um 401 no login (senha errada) não dispara refresh nem redireciona', async () => {
    const { impl, calls } = fakeFetch({
      'POST /api/v1/auth/login': () =>
        Response.json({ code: 'INVALID_CREDENTIALS', message: 'Credenciais inválidas' }, { status: 401 }),
    });
    const api = createSessionApi({ fetch: impl, navigate });

    const { response, error } = await api.POST('/v1/auth/login', {
      body: { email: 'ana@example.com', password: 'errada-123' },
    });

    expect(calls).toEqual(['POST /api/v1/auth/login']);
    expect(response.status).toBe(401);
    expect(error).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('AUTH-07 refresh que falha por rede leva ao login', async () => {
    const { impl } = fakeFetch({
      'GET /api/v1/me': unauthenticated,
      'POST /api/v1/auth/refresh': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const api = createSessionApi({ fetch: impl, navigate });

    const { response } = await api.GET('/v1/me');

    expect(response.status).toBe(401);
    expect(navigate).toHaveBeenCalledWith(`/login?next=${encodeURIComponent('/dashboard/teoria?q=2')}`);
  });

  it('AUTH-07 já na tela de login, o 401 não redireciona de novo', async () => {
    goTo('/login?next=%2Fdashboard');
    const { impl } = fakeFetch({
      'GET /api/v1/me': unauthenticated,
      'POST /api/v1/auth/refresh': unauthenticated,
    });
    const api = createSessionApi({ fetch: impl, navigate });

    await api.GET('/v1/me');

    expect(navigate).not.toHaveBeenCalled();
  });

  it('AUTH-07 as chamadas vão pelo proxy /api do domínio do web', async () => {
    const { impl } = fakeFetch({ 'GET /api/v1/me': me });
    const api = createSessionApi({ fetch: impl, navigate });

    await api.GET('/v1/me');

    const request = impl.mock.calls[0]?.[0];
    expect(request?.url).toBe(`${ORIGIN}/api/v1/me`);
    expect(request?.credentials).toBe('include');
  });
});

/** Cadeado em memória no lugar do `navigator.locks`: quem pede espera o anterior terminar, como entre abas. */
function memoryLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    request<T>(_name: string, callback: () => Promise<T>): Promise<T> {
      const run = tail.then(callback);
      tail = run.catch(() => undefined);
      return run;
    },
  };
}

describe('AUTH-07: renovação coordenada entre abas', () => {
  const navigateA = vi.fn();
  const navigateB = vi.fn();

  beforeEach(() => {
    goTo('/dashboard/teoria?q=2');
  });

  afterEach(() => {
    navigateA.mockReset();
    navigateB.mockReset();
  });

  /** Duas abas: cada uma com o próprio cliente e o próprio `fetch`, compartilhando só o cadeado e o "cookie". */
  function twoTabs(options: { refreshOk: boolean; coordinated?: boolean }) {
    const locks = options.coordinated === false ? undefined : memoryLocks();
    let cookie = 1; // versão do refresh token rotativo, que vale para as duas abas
    let inFlight = 0;
    let maxInFlight = 0;
    const refreshSent: number[] = [];
    const refresh: Handler = async () => {
      const sent = cookie;
      refreshSent.push(sent);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      // O servidor só aceita o token da versão atual; aceitar roda a versão.
      if (!options.refreshOk || sent !== cookie) {
        return unauthenticated();
      }
      cookie += 1;
      return refreshed();
    };
    const tab = (navigate: typeof navigateA) => {
      const { impl, calls } = fakeFetch({
        'GET /api/v1/me': [unauthenticated, me],
        'POST /api/v1/auth/refresh': refresh,
      });
      return { calls, api: createSessionApi({ fetch: impl, navigate, locks }) };
    };
    return { a: tab(navigateA), b: tab(navigateB), refreshSent, maxInFlight: () => maxInFlight };
  }

  it('AUTH-07 duas abas com 401 ao mesmo tempo renovam em fila e as duas refazem a chamada', async () => {
    const { a, b, refreshSent, maxInFlight } = twoTabs({ refreshOk: true });

    const [resultA, resultB] = await Promise.all([a.api.GET('/v1/me'), b.api.GET('/v1/me')]);

    expect(maxInFlight()).toBe(1);
    // A segunda aba manda o token já rotacionado pela primeira, nunca o antigo.
    expect(refreshSent).toEqual([1, 2]);
    expect(resultA.response.status).toBe(200);
    expect(resultB.response.status).toBe(200);
    expect(a.calls).toEqual(['GET /api/v1/me', 'POST /api/v1/auth/refresh', 'GET /api/v1/me']);
    expect(b.calls).toEqual(['GET /api/v1/me', 'POST /api/v1/auth/refresh', 'GET /api/v1/me']);
    expect(navigateA).not.toHaveBeenCalled();
    expect(navigateB).not.toHaveBeenCalled();
  });

  it('AUTH-07 sem cadeado as duas abas mandam o mesmo token e uma delas cai no login (o defeito da #76)', async () => {
    const { a, b, refreshSent } = twoTabs({ refreshOk: true, coordinated: false });

    await Promise.all([a.api.GET('/v1/me'), b.api.GET('/v1/me')]);

    expect(refreshSent).toEqual([1, 1]);
    expect(navigateA.mock.calls.length + navigateB.mock.calls.length).toBe(1);
  });

  it('AUTH-07 renovação recusada leva as duas abas ao login', async () => {
    const { a, b } = twoTabs({ refreshOk: false });

    await Promise.all([a.api.GET('/v1/me'), b.api.GET('/v1/me')]);

    expect(navigateA).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fteoria%3Fq%3D2');
    expect(navigateB).toHaveBeenCalledWith('/login?next=%2Fdashboard%2Fteoria%3Fq%3D2');
  });

  it('AUTH-07 duas chamadas na mesma aba continuam fazendo um único refresh', async () => {
    const locks = memoryLocks();
    const request = vi.spyOn(locks, 'request');
    const { impl, calls } = fakeFetch({
      'GET /api/v1/me': [unauthenticated, unauthenticated, me, me],
      'POST /api/v1/auth/refresh': refreshed,
    });
    const api = createSessionApi({ fetch: impl, navigate: navigateA, locks });

    await Promise.all([api.GET('/v1/me'), api.GET('/v1/me')]);

    expect(request).toHaveBeenCalledOnce();
    expect(calls.filter((call) => call.startsWith('POST'))).toHaveLength(1);
  });

  it('AUTH-07 refresh que trava é abortado no tempo limite e libera o cadeado para a outra aba', async () => {
    vi.useFakeTimers();
    try {
      const locks = memoryLocks();
      const hanging: Handler = (request) =>
        new Promise<Response>((_, reject) => {
          request.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        });
      const tab = (refresh: Handler, navigate: typeof navigateA) => {
        const { impl } = fakeFetch({
          'GET /api/v1/me': [unauthenticated, me],
          'POST /api/v1/auth/refresh': refresh,
        });
        return createSessionApi({ fetch: impl, navigate, locks });
      };
      const a = tab(hanging, navigateA);
      const b = tab(async () => refreshed(), navigateB);

      const pending = Promise.all([a.GET('/v1/me'), b.GET('/v1/me')]);
      await vi.advanceTimersByTimeAsync(REFRESH_TIMEOUT_MS - 1);
      expect(navigateA).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      const [, resultB] = await pending;

      expect(navigateA).toHaveBeenCalledOnce();
      expect(resultB.response.status).toBe(200);
      expect(navigateB).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('AUTH-07 se o cadeado falhar, renova sem ele em vez de derrubar a sessão', async () => {
    const broken = { request: () => Promise.reject(new Error('SecurityError')) };
    const { impl, calls } = fakeFetch({
      'GET /api/v1/me': [unauthenticated, me],
      'POST /api/v1/auth/refresh': refreshed,
    });
    const api = createSessionApi({ fetch: impl, navigate: navigateA, locks: broken });

    const { response } = await api.GET('/v1/me');

    expect(response.status).toBe(200);
    expect(calls).toEqual(['GET /api/v1/me', 'POST /api/v1/auth/refresh', 'GET /api/v1/me']);
    expect(navigateA).not.toHaveBeenCalled();
  });
});

describe('AUTH-07: safeNext aceita só caminhos internos', () => {
  it.each([
    ['/dashboard/teoria', '/dashboard/teoria'],
    ['/dashboard?q=2', '/dashboard?q=2'],
    ['/dashboard/teoria?q=2#topo', '/dashboard/teoria?q=2#topo'],
    ['/dashboard?github=error&code=GITHUB_OAUTH_FAILED', '/dashboard?github=error&code=GITHUB_OAUTH_FAILED'],
    ['/tracks?github=connected', '/tracks?github=connected'],
  ])('AUTH-07 mantém %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it.each([
    ['https://evil.example/x'],
    ['//evil.example/x'],
    ['/\\evil.example'],
    ['/\t/evil.example'],
    ['/\n/evil.example'],
    ['/\r/evil.example'],
    ['/\u0000/evil.example'],
    ['/\t\\evil.example'],
    ['/dashboard\\..\\evil'],
    ['\t//evil.example'],
    ['/.//evil.example'],
    ['/a/..//evil.example'],
    ['/%2e//evil.example'],
    ['javascript:alert(1)'],
    ['https://evil.example/dashboard?github=error&code=GITHUB_OAUTH_FAILED'],
    ['///evil.example?github=error'],
    ['/dashboard?github=error&code=X\\evil'],
    ['?github=error&code=GITHUB_OAUTH_FAILED'],
    ['dashboard'],
    [''],
    [null],
    [undefined],
  ])('AUTH-07 cai no /dashboard para %s', (input) => {
    expect(safeNext(input)).toBe('/dashboard');
  });
});
