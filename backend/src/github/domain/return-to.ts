/**
 * Telas do web que podem receber o retorno do OAuth do GitHub. Lista fechada e comparação
 * exata: nada de prefixo, query, fragmento, esquema, `//` nem `\`, para o `returnTo` nunca
 * virar um redirecionamento aberto.
 */
export const RETURN_TO_ALLOWED = ['/dashboard', '/tracks', '/attempt/challenge'] as const;

export type ReturnTo = (typeof RETURN_TO_ALLOWED)[number];

export const DEFAULT_RETURN_TO: ReturnTo = '/dashboard';

/** Devolve o caminho se ele estiver na lista; qualquer outro valor (ou tipo) vira `undefined`. */
export function parseReturnTo(raw: unknown): ReturnTo | undefined {
  return typeof raw === 'string' ? RETURN_TO_ALLOWED.find((allowed) => allowed === raw) : undefined;
}
