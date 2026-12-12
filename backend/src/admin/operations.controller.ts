import { Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdminGuard, JwtAuthGuard } from '../auth/guards';
import { DomainError } from '../common/domain-error';
import { ApiContract } from '../common/openapi-contract';
import { SigningKeyService } from '../certificates/signing-key.service';
import { PrismaService } from '../prisma/prisma.service';
import { DefenseService } from '../defense/defense.service';
import { AnalysisService } from '../review/analysis.service';
import type { AttemptStatus } from '../attempts/domain/attempt-state';
import { loadAttemptDetail } from './attempt-detail.loader';
import { planResume } from './domain/resume-attempt';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class OperationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analysis: AnalysisService,
    private readonly defense: DefenseService,
    private readonly keys: SigningKeyService,
  ) {}

  @Post('users/:id/reset-cooldown')
  @HttpCode(204)
  @ApiContract('/v1/admin/users/{id}/reset-cooldown', 'post')
  async resetCooldown(@Param('id') id: string): Promise<void> {
    // `updateMany` não falha em linha ausente: o `count` distingue usuário inexistente de carência já vazia.
    const { count } = await this.prisma.user.updateMany({ where: { id }, data: { cooldownUntil: null } });
    if (count === 0) throw new DomainError(404, 'NOT_FOUND', 'Usuário não encontrado');
  }

  @Post('attempts/:id/resume')
  @HttpCode(200)
  @ApiContract('/v1/admin/attempts/{id}/resume', 'post')
  async resume(@Param('id') id: string) {
    const now = new Date();
    let resumedTo: AttemptStatus | undefined;

    await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.attempt.findUnique({ where: { id } });
      if (!attempt) throw new DomainError(404, 'NOT_FOUND', 'Tentativa não encontrada');

      const plan = planResume(attempt, now);
      if (!plan.ok) throw new DomainError(409, 'INVALID_TRANSITION', 'Ação inválida para o estado atual', { status: plan.status });

      // O `status: PAUSED` no filtro torna a retomada atômica: de duas requisições simultâneas só uma altera a linha.
      const resumed = await tx.attempt.updateMany({
        where: { id, status: 'PAUSED' },
        data: { status: plan.status, pausedFrom: null, frozenDeadlines: Prisma.DbNull },
      });
      if (resumed.count === 0) throw new DomainError(409, 'INVALID_TRANSITION', 'Ação inválida para o estado atual', { status: 'PAUSED' });

      const defense = await tx.defenseSession.findFirst({ where: { attemptId: id, finishedAt: null }, orderBy: { tryNumber: 'desc' } });
      if (defense) {
        // Nova versão: os jobs `deadline.*` agendados antes da pausa deixam de valer (idempotência por versão).
        await tx.defenseSession.update({
          where: { id: defense.id },
          data: {
            deadlineVersion: { increment: 1 },
            ...(plan.deadlines.defenseStartAt && { startDeadlineAt: plan.deadlines.defenseStartAt }),
            ...(plan.deadlines.defenseAnswerAt && { answerDeadlineAt: plan.deadlines.defenseAnswerAt }),
          },
        });
      }
      await tx.adminAlert.updateMany({ where: { attemptId: id, resolvedAt: null }, data: { resolvedAt: now } });
      resumedTo = plan.status;
    });

    // O job que falhou ou parou no teto de custo não volta sozinho: a retomada reenfileira o trabalho do estado.
    if (resumedTo === 'ANALYZING') await this.analysis.enqueue(id);
    if (resumedTo === 'DEFENSE' || resumedTo === 'EVALUATING') await this.defense.afterResume(id);

    return loadAttemptDetail(this.prisma, this.keys, id, now);
  }
}
