/**
 * Porta de leitura do código do candidato (REV-01). A T49 depende só desta interface; a T36
 * a implementa sobre o Octokit (`GithubCodeSource`) e a registra no token `CHALLENGE_CODE_SOURCE`.
 * Nos testes ela é simulada por um provider fake, sem rede.
 *
 * Contrato:
 * - `listFiles` devolve todos os arquivos (blobs) da árvore do repositório no `sha`, com o tamanho em bytes.
 * - `readFile` devolve o conteúdo UTF-8 de um desses arquivos no mesmo `sha`.
 * - Falha de rede ou do GitHub: lançar o erro; o job faz o retry e depois pausa a tentativa (REV-06).
 * - O `sha` é sempre o SHA final já decidido pela API (AD-003); a porta nunca escolhe a ref.
 */
export interface RepoRef {
  owner: string;
  name: string;
  sha: string;
}

export interface RepoFileEntry {
  path: string;
  size: number;
}

export interface ChallengeCodeSource {
  listFiles(ref: RepoRef): Promise<RepoFileEntry[]>;
  readFile(ref: RepoRef, path: string): Promise<string>;
}

export const CHALLENGE_CODE_SOURCE = Symbol('CHALLENGE_CODE_SOURCE');
