// T88 (ADM-05): cria o usuário admin do ambiente. `pnpm seed` com ADMIN_EMAIL e ADMIN_PASSWORD no
// ambiente (e ADMIN_NAME, opcional); nunca no código. Não mexe em quem já existe: o cadastro é público,
// então um e-mail que já é de um usuário comum pode ter sido criado por outra pessoa e o seed recusa em vez
// de promovê-lo. A validação é a do cadastro, para o login funcionar.
import { PrismaClient } from '@prisma/client';
import { validateSignup } from '../src/auth/domain/signup-validation';
import { HashingService } from '../src/auth/hashing.service';

export async function seedAdmin(prisma: PrismaClient, env: NodeJS.ProcessEnv = process.env): Promise<'created' | 'exists'> {
  const checked = validateSignup({ name: env.ADMIN_NAME ?? 'Admin', email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  if (!checked.ok) throw new Error(`ADMIN_EMAIL e ADMIN_PASSWORD inválidos (${checked.code})`);
  const { name, email, password } = checked.value;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role === 'ADMIN') return 'exists';
    throw new Error('ADMIN_EMAIL já é de um usuário comum; use outro e-mail ou remova essa conta');
  }
  await prisma.user.create({ data: { name, email, passwordHash: await new HashingService().hash(password), role: 'ADMIN' } });
  return 'created';
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedAdmin(prisma)
    .then((result) => console.log(`admin: ${result}`))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
