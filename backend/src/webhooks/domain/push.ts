import { createHmac, timingSafeEqual } from 'node:crypto';

/** CHAL-08: confere o `X-Hub-Signature-256` (HMAC-SHA256 do corpo cru com o segredo do repositório), em tempo constante. */
export function verifySignature(secret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!header || !/^sha256=[0-9a-f]{64}$/.test(header)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(header.slice('sha256='.length), 'hex'));
}

export interface PushEvent {
  owner: string;
  name: string;
  sha: string;
}

export interface PushPayload {
  ref?: unknown;
  after?: unknown;
  deleted?: unknown;
  repository?: { full_name?: unknown; default_branch?: unknown };
}

/** `owner/name` do repositório do evento, ou null se o payload não o traz. */
export function repoOf(payload: PushPayload | undefined): { owner: string; name: string } | null {
  const fullName = payload?.repository?.full_name;
  const [owner, name, ...rest] = typeof fullName === 'string' ? fullName.split('/') : [];
  return owner && name && !rest.length ? { owner, name } : null;
}

/** CHAL-08: só o push na branch padrão conta, com um SHA de verdade (branch apagada vem com o SHA zerado). */
export function defaultBranchSha(payload: PushPayload): string | null {
  const branch = payload.repository?.default_branch;
  if (typeof branch !== 'string' || payload.ref !== `refs/heads/${branch}` || payload.deleted === true) return null;
  const sha = payload.after;
  return typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha) && !/^0+$/.test(sha) ? sha : null;
}
