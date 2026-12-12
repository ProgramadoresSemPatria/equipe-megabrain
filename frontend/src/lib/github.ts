/** Início do OAuth do GitHub (GH-01): navegação do navegador, não `fetch`; o Next repassa `/api` à API. */
const GITHUB_CONNECT_PATH = '/api/v1/github/connect';

/** Telas para onde o callback do OAuth pode devolver a pessoa: a lista fechada do contrato (`returnTo`). */
export type GithubReturnTo = '/dashboard' | '/tracks' | '/attempt/challenge';

/** Link de "Conectar GitHub" que volta para a tela de onde a pessoa saiu. */
export function githubConnectHref(returnTo: GithubReturnTo): string {
  return `${GITHUB_CONNECT_PATH}?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Resultado do retorno do OAuth, lido de `?github=connected|error&code=...`. */
export type GithubReturn = { status: 'connected' | 'error'; code?: string };

export type GithubReturnParams = { github?: string | string[]; code?: string | string[] };

function single(value: string | string[] | undefined) {
  return typeof value === 'string' ? value : undefined;
}

/** Lê a query de retorno do OAuth; qualquer valor fora de `connected`/`error` é ignorado. */
export function parseGithubReturn({ github, code }: GithubReturnParams): GithubReturn | undefined {
  const status = single(github);
  return status === 'connected' || status === 'error' ? { status, code: single(code) } : undefined;
}
