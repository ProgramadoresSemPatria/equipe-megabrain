import type { KeyObject } from 'node:crypto';
import { parsePrivateKey } from '../certificates/domain/signing-key';
import { assertProductionSafe } from './domain/production-safety';
import { parseOrigin } from './domain/origin';

// REV-06: 1 execução + 3 retries com backoff de 2 s, 8 s e 32 s.
export const DEFAULT_RETRY_DELAYS_SECONDS = [2, 8, 32];

export interface AppConfig {
  port: number;
  demoMode: boolean;
  jwtSecret: string;
  frontendOrigin: string;
  cookieSecure: boolean;
  github: { clientId: string; clientSecret: string; callbackUrl: string; tokenKey: Buffer };
  /** Conexão direta do pg-boss: sessão longa e advisory lock não passam pelo pooler. */
  jobsDatabaseUrl: string;
  /** Base do serviço de IA (`ai`); só o backend o alcança (AD-008). */
  aiServiceUrl: string;
  /** Teto de custo de IA por tentativa, em milionésimos de dólar (`LLM_COST_CEILING_USD`, padrão 0,15). */
  llmCostCeilingMicros: number;
  challenge: {
    /** Conta do GitHub que publica os repositórios-template `skillproof-template-<trilha>` (AD-009). */
    templateOwner: string;
    /** Origem pública da API, onde o GitHub entrega o webhook do repositório do candidato (CHAL-04). */
    publicApiUrl: string;
  };
  /** Chave Ed25519 que assina os certificados (CERT-02) e o id que a identifica no JWK público (CERT-03). */
  certSigning: { privateKey: KeyObject; keyId: string };
  /** Espera antes de cada retry dos jobs. Só os e2e mudam o padrão (`JOBS_RETRY_DELAYS_SECONDS`), para não esperar 42 s. */
  jobsRetryDelaysSeconds: number[];
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) {
    throw new Error(`${name} é obrigatório`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`PORT inválida: ${env.PORT}`);
  }
  const demo = env.DEMO_MODE ?? 'false';
  if (demo !== 'true' && demo !== 'false') {
    throw new Error(`DEMO_MODE deve ser true ou false: ${env.DEMO_MODE}`);
  }

  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET é obrigatório');
  }

  const frontendOriginRaw = env.FRONTEND_ORIGIN;
  if (!frontendOriginRaw) {
    throw new Error('FRONTEND_ORIGIN é obrigatório');
  }
  const frontendOrigin = parseOrigin(frontendOriginRaw);
  if (!frontendOrigin) {
    throw new Error(`FRONTEND_ORIGIN inválida (precisa ser uma origem http/https sem path/query/fragment): ${frontendOriginRaw}`);
  }

  const cookieSecureRaw = env.COOKIE_SECURE ?? 'true';
  if (cookieSecureRaw !== 'true' && cookieSecureRaw !== 'false') {
    throw new Error(`COOKIE_SECURE deve ser true ou false: ${env.COOKIE_SECURE}`);
  }
  const cookieSecure = cookieSecureRaw === 'true';

  const publicApiUrl = (env.PUBLIC_API_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
  assertProductionSafe(env.NODE_ENV, cookieSecure, frontendOrigin, jwtSecret, env.CERT_SIGNING_KEY, publicApiUrl);

  // Chave AES-256-GCM do token do GitHub (GH-02): 32 bytes em base64.
  const tokenKey = Buffer.from(required(env, 'GITHUB_TOKEN_KEY'), 'base64');
  if (tokenKey.length !== 32) {
    throw new Error('GITHUB_TOKEN_KEY deve ter 32 bytes em base64');
  }

  const ceilingUsd = Number(env.LLM_COST_CEILING_USD ?? '0.15');
  if (!Number.isFinite(ceilingUsd) || ceilingUsd <= 0) {
    throw new Error(`LLM_COST_CEILING_USD deve ser um número positivo: ${env.LLM_COST_CEILING_USD}`);
  }

  const certSigning = { privateKey: parsePrivateKey(required(env, 'CERT_SIGNING_KEY')), keyId: required(env, 'CERT_SIGNING_KEY_ID') };

  const retryDelays = env.JOBS_RETRY_DELAYS_SECONDS?.split(',').map(Number) ?? DEFAULT_RETRY_DELAYS_SECONDS;
  if (!retryDelays.length || retryDelays.some((d) => !Number.isFinite(d) || d < 0)) {
    throw new Error(`JOBS_RETRY_DELAYS_SECONDS deve ser uma lista de segundos separada por vírgula: ${env.JOBS_RETRY_DELAYS_SECONDS}`);
  }

  return {
    port,
    demoMode: demo === 'true',
    jwtSecret,
    frontendOrigin,
    cookieSecure,
    github: {
      clientId: required(env, 'GITHUB_CLIENT_ID'),
      clientSecret: required(env, 'GITHUB_CLIENT_SECRET'),
      callbackUrl: required(env, 'GITHUB_CALLBACK_URL'),
      tokenKey,
    },
    jobsDatabaseUrl: required(env, 'DATABASE_URL_UNPOOLED'),
    aiServiceUrl: env.AI_SERVICE_URL ?? 'http://localhost:8000',
    llmCostCeilingMicros: Math.round(ceilingUsd * 1_000_000),
    challenge: {
      templateOwner: env.CHALLENGE_TEMPLATE_OWNER ?? 'matheuscostabeber',
      publicApiUrl,
    },
    certSigning,
    jobsRetryDelaysSeconds: retryDelays,
  };
}
