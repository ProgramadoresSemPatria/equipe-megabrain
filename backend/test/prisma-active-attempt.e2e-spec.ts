import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function createUser() {
  const user = await prisma.user.create({
    data: {
      name: 'Teste',
      email: `${crypto.randomUUID()}@example.com`,
      passwordHash: 'hash',
    },
  });
  return user.id;
}

describe('ATT-02 índice único parcial one_active_attempt', () => {
  afterAll(() => prisma.$disconnect());

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.timelineEvent.deleteMany();
    await prisma.attempt.deleteMany();
    await prisma.user.deleteMany();
  });

  it('ATT-02 bloqueia uma segunda tentativa ativa em estado diferente do existente', async () => {
    const userId = await createUser();
    await prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'PAUSED' } });

    await expect(
      prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'THEORY' } }),
    ).rejects.toThrow();
  });

  it('ATT-02 permite uma nova tentativa quando a existente está APPROVED', async () => {
    const userId = await createUser();
    await prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'APPROVED' } });

    await expect(
      prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'THEORY' } }),
    ).resolves.toBeDefined();
  });

  it('ATT-02 permite uma nova tentativa quando a existente está FAILED', async () => {
    const userId = await createUser();
    await prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'FAILED' } });

    await expect(
      prisma.attempt.create({ data: { userId, track: 'FULL_STACK', status: 'THEORY' } }),
    ).resolves.toBeDefined();
  });
});
