/** Limite do INT-02: acima disto, um único commit concentra o diff final. */
export const CONCENTRATION_LIMIT_PERCENT = 80;

export interface Concentration {
  percent: number;
  concentrated: boolean;
}

/** INT-02: a fatia do maior commit nas linhas alteradas por todos os commits. Exatamente 80% não gera o sinal. */
export function concentration(linesPerCommit: readonly number[]): Concentration {
  const total = linesPerCommit.reduce((sum, lines) => sum + lines, 0);
  if (total === 0) return { percent: 0, concentrated: false };
  const percent = (Math.max(...linesPerCommit) / total) * 100;
  return { percent, concentrated: percent > CONCENTRATION_LIMIT_PERCENT };
}

export interface PushRecord {
  sha: string;
  afterDeadline: boolean;
  receivedAt: Date;
}

/**
 * CHAL-17: o último SHA recebido dentro do prazo. Sem push registrado (webhook apagado, CHAL-21), vale o do último
 * envio aceito, porque a etapa já foi provada nele; sem nenhum dos dois, o desafio fecha sem SHA final.
 */
export function finalShaOf(pushes: readonly PushRecord[], lastAcceptedSha: string | null): string | null {
  const inTime = pushes.filter((p) => !p.afterDeadline);
  const last = inTime.reduce<PushRecord | null>((best, p) => (!best || p.receivedAt > best.receivedAt ? p : best), null);
  return last?.sha ?? lastAcceptedSha;
}
