import { config } from 'dotenv';
import { isSameDatabaseTarget } from '../../src/config/domain/db-url';

// Carrega o `.env` do backend e aponta DATABASE_URL para o banco exclusivo de
// e2e (DATABASE_URL_E2E). Se a variável estiver ausente ou apontar para o
// mesmo banco do dev, a suíte apaga dados reais (deleteMany sem filtro nos
// specs) — abortamos antes de qualquer teste rodar. A comparação é pelo
// destino real (host normalizado, porta, banco), não pelo texto bruto: URLs
// diferentes como `localhost` e `127.0.0.1` podem ser o mesmo banco.
config();

const devUrl = process.env.DATABASE_URL;
const e2eUrl = process.env.DATABASE_URL_E2E;

if (!e2eUrl) {
  throw new Error('DATABASE_URL_E2E não configurada: defina-a no .env antes de rodar a suíte e2e.');
}
if (devUrl) {
  let sameTarget: boolean;
  try {
    sameTarget = isSameDatabaseTarget(devUrl, e2eUrl);
  } catch {
    throw new Error('DATABASE_URL_E2E ou DATABASE_URL inválida: não é possível confirmar que o destino é um banco isolado.');
  }
  if (sameTarget) {
    throw new Error('DATABASE_URL_E2E aponta para o mesmo banco de DATABASE_URL: use um banco separado para e2e.');
  }
}

process.env.DATABASE_URL = e2eUrl;
process.env.DATABASE_URL_UNPOOLED = e2eUrl;

// OAuth do GitHub nos e2e: valores fixos (o GitHub é simulado com nock), para a
// suíte não depender de credenciais reais no `.env` nem no CI.
process.env.GITHUB_CLIENT_ID = 'test-client-id';
process.env.GITHUB_CLIENT_SECRET = 'test-client-secret';
process.env.GITHUB_CALLBACK_URL = 'http://localhost:3000/api/v1/github/callback';
process.env.GITHUB_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');

// O serviço de IA é sempre simulado (nock): nenhuma chamada real nem chave de API.
process.env.AI_SERVICE_URL = 'http://ai.test';
// O GitHub recusa webhook para localhost: o e2e usa uma origem pública (o loopback tem teste próprio).
process.env.PUBLIC_API_URL = 'https://api.skillproof.test';
// Sem espera entre retries (REV-06 usa 2 s, 8 s e 32 s de verdade em produção).
process.env.JOBS_RETRY_DELAYS_SECONDS = '0,0,0';

// Chave de assinatura só dos testes (Ed25519, PKCS#8 em base64).
process.env.CERT_SIGNING_KEY = 'MC4CAQAwBQYDK2VwBCIEIO9eaGTEv0IJRWBZeco1E6xWFneqQI6nGV3pa8vyCWtI';
process.env.CERT_SIGNING_KEY_ID = 'skp-test';
