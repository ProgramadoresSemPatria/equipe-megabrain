import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Track } from '@prisma/client';
import { parse } from 'yaml';
import { TRACK_DIRS } from '../content/sync';
import type { Locale, Text } from './domain/review';

export const CONTENT_DIR = process.env.CONTENT_DIR ?? join(__dirname, '../../../content');

export interface ChallengeContent {
  /** Pasta da trilha em `content/` e sufixo do repositório-template (`skillproof-template-<dir>`). */
  dir: string;
  /** Valores sorteados pela seed (CHAL-03): `id` mais os campos que o template lê do `skillproof.config.json`. */
  variants: Array<{ id: string } & Record<string, unknown>>;
  statement: Text;
  steps: Array<{ number: number; title: Text; instructions: Text; allowedFiles: string[]; tests: string[] }>;
  trackCriterion: { label: Text; description: Text; levels: Array<{ minScore: number; description: Text }> };
}

function read(file: string): Record<string, unknown> {
  if (!existsSync(file)) throw new Error(`${file}: conteúdo ausente`);
  return parse(readFileSync(file, 'utf-8')) as Record<string, unknown>;
}

/** Enunciado, etapas e critério da trilha, de `content/<trilha>/{challenge,rubric}.yaml` (validados no `content:sync`). */
export function loadChallengeContent(track: Track, dir = CONTENT_DIR): ChallengeContent {
  const key = `${dir}\0${track}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const content = readChallengeContent(track, dir);
  cache.set(key, content);
  return content;
}

// O conteúdo só muda num deploy, e o estado do desafio é consultado várias vezes por minuto.
const cache = new Map<string, ChallengeContent>();

function readChallengeContent(track: Track, dir: string): ChallengeContent {
  const folder = Object.entries(TRACK_DIRS).find(([, t]) => t === track)?.[0];
  if (!folder) throw new Error(`Trilha sem conteúdo: ${track}`);
  const challenge = read(join(dir, folder, 'challenge.yaml')) as Pick<ChallengeContent, 'statement' | 'steps' | 'variants'>;
  const rubric = read(join(dir, folder, 'rubric.yaml')) as { trackCriterion: ChallengeContent['trackCriterion'] };
  return { dir: folder, variants: challenge.variants, statement: challenge.statement, steps: challenge.steps, trackCriterion: rubric.trackCriterion };
}

/** Todos os arquivos que o candidato pode alterar nas 3 etapas (`allowedPaths` do `/v1/review`). */
export function allowedPaths(content: ChallengeContent): string[] {
  return [...new Set(content.steps.flatMap((step) => step.allowedFiles))];
}

/** O enunciado já descreve as 3 etapas; os valores da variante estão no `skillproof.config.json` do repositório. */
export function statementFor(content: ChallengeContent, locale: Locale): string {
  return content.statement[locale].trim();
}
