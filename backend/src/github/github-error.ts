export type GithubErrorKind = 'RATE_LIMITED' | 'UNPROCESSABLE' | 'NOT_FOUND' | 'UNAUTHORIZED' | 'UNAVAILABLE' | 'REJECTED';

/**
 * Falha da API do GitHub. `retryable` é o que o `JobsService` lê: rede, 5xx e rate limit valem outra tentativa
 * (backoff de 2/8/32 s); 401, 404 e 422 não mudam sozinhos, então o job decide (ex.: provisão falha sem pausar).
 */
export class GithubApiError extends Error {
  constructor(
    message: string,
    readonly kind: GithubErrorKind,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'GithubApiError';
  }
}

interface RequestErrorLike {
  status?: number;
  message?: string;
  response?: { headers?: Record<string, string | number | undefined> };
}

export function toGithubError(error: unknown): GithubApiError {
  if (error instanceof GithubApiError) return error;
  const { status, message = 'erro desconhecido', response } = (error ?? {}) as RequestErrorLike;
  if (typeof status !== 'number') return new GithubApiError(`GitHub inacessível: ${message}`, 'UNAVAILABLE', null, true);

  const headers = response?.headers ?? {};
  const exhausted = String(headers['x-ratelimit-remaining']) === '0' || headers['retry-after'] !== undefined;
  if (status === 429 || (status === 403 && exhausted)) return new GithubApiError(message, 'RATE_LIMITED', status, true);
  if (status >= 500) return new GithubApiError(message, 'UNAVAILABLE', status, true);
  if (status === 401) return new GithubApiError(message, 'UNAUTHORIZED', status, false);
  if (status === 404) return new GithubApiError(message, 'NOT_FOUND', status, false);
  if (status === 422) return new GithubApiError(message, 'UNPROCESSABLE', status, false);
  return new GithubApiError(message, 'REJECTED', status, false);
}
