import { isLoopbackUrl } from './public-url';

const JWT_SECRET_MIN_LENGTH = 32;

// Chave Ed25519 de dev/e2e, que está no repositório (`.env.example` e `setup-e2e.ts`): quem a tem assina
// certificados que a verificação pública aceita como válidos, então produção nunca pode usá-la.
export const DEV_CERT_SIGNING_KEY = 'MC4CAQAwBQYDK2VwBCIEIO9eaGTEv0IJRWBZeco1E6xWFneqQI6nGV3pa8vyCWtI';

// Em produção, cookie sem Secure, front em HTTP ou segredo JWT curto violam
// o contrato de sessão (httpOnly/Secure/SameSite=Lax; assinatura difícil de
// forjar); a exceção vale só para dev local.
export function assertProductionSafe(
  nodeEnv: string | undefined,
  cookieSecure: boolean,
  frontendOrigin: string,
  jwtSecret: string,
  certSigningKey?: string,
  publicApiUrl?: string,
): void {
  if (nodeEnv !== 'production') return;

  if (!cookieSecure) {
    throw new Error('COOKIE_SECURE não pode ser false em produção (NODE_ENV=production)');
  }
  if (!frontendOrigin.startsWith('https://')) {
    throw new Error(`FRONTEND_ORIGIN precisa ser https em produção (NODE_ENV=production): ${frontendOrigin}`);
  }
  if (jwtSecret.length < JWT_SECRET_MIN_LENGTH) {
    throw new Error(`JWT_SECRET precisa ter ao menos ${JWT_SECRET_MIN_LENGTH} caracteres em produção (NODE_ENV=production)`);
  }
  if (certSigningKey === DEV_CERT_SIGNING_KEY) {
    throw new Error('CERT_SIGNING_KEY não pode ser a chave de dev do repositório em produção (NODE_ENV=production)');
  }
  if (publicApiUrl !== undefined && isLoopbackUrl(publicApiUrl)) {
    throw new Error(`PUBLIC_API_URL precisa ser uma URL pública em produção (o GitHub não entrega webhook para localhost) (NODE_ENV=production): ${publicApiUrl}`);
  }
}
