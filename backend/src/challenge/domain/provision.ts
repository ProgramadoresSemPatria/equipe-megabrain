import { createHash } from 'node:crypto';

export type Variant = { id: string } & Record<string, unknown>;

/** Seed da tentativa (CHAL-03, CHAL-19): `xxxx-xxxx` em hexadecimal, a partir de bytes aleatórios. */
export function seedFrom(random: Buffer): string {
  const hex = random.toString('hex');
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

/** A seed escolhe a variante: a mesma seed dá sempre a mesma. */
export function pickVariant<T extends Variant>(seed: string, variants: readonly T[]): T {
  const n = createHash('sha256').update(seed).digest().readUInt32BE(0);
  return variants[n % variants.length]!;
}

/** `skillproof-<trilha>-<4 primeiros da seed>`: legível, e diferente a cada seed (CHAL-19). */
export function repoNameFor(trackDir: string, seed: string): string {
  return `skillproof-${trackDir}-${seed.slice(0, 4)}`;
}

/** Valores folha da variante, que os marcadores `{{nome}}` do `STEPS.md` usam; listas viram texto separado por vírgula. */
function markerValues(variant: Variant, seed: string): Record<string, string> {
  const values: Record<string, string> = { seed, variant: variant.id };
  const walk = (node: unknown, key?: string) => {
    if (Array.isArray(node)) values[key!] = node.join(', ');
    else if (node && typeof node === 'object') Object.entries(node).forEach(([k, v]) => walk(v, k));
    else if (key && key !== 'id') values[key] = String(node);
  };
  walk(Object.fromEntries(Object.entries(variant).filter(([k]) => k !== 'id')));
  return values;
}

/** `STEPS.md` do repositório: marcadores trocados pelos valores da variante. Marcador sem valor é erro, não texto solto. */
export function fillSteps(template: string, variant: Variant, seed: string): string {
  const values = markerValues(variant, seed);
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`STEPS.md: marcador sem valor: {{${name}}}`);
    return value;
  });
}

/** `skillproof.config.json` do repositório: o do template com a seed, a variante e os campos dela (CHAL-03). */
export function buildConfig(templateConfig: string, variant: Variant, seed: string): string {
  const { id, ...fields } = variant;
  return `${JSON.stringify({ ...JSON.parse(templateConfig), seed, variant: id, ...fields }, null, 2)}\n`;
}

export type ProvisionErrorCode = 'GITHUB_REPO_CREATE_FAILED' | 'GITHUB_CONFIG_COMMIT_FAILED' | 'GITHUB_WEBHOOK_CREATE_FAILED' | 'GITHUB_UNAVAILABLE';

/** `ChallengeRun.provisionError` é texto: `CODIGO: mensagem do GitHub`. */
export function encodeProvisionError(code: ProvisionErrorCode, message: string): string {
  return `${code}: ${message}`;
}

export function decodeProvisionError(stored: string | null): { code: ProvisionErrorCode; message: string } | null {
  if (!stored) return null;
  const i = stored.indexOf(': ');
  return { code: stored.slice(0, i) as ProvisionErrorCode, message: stored.slice(i + 2) };
}
