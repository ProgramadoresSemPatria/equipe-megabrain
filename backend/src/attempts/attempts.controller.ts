import { Body, Controller, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards';
import { DomainError } from '../common/domain-error';
import { ApiContract } from '../common/openapi-contract';
import { APP_CONFIG } from '../config/config.module';
import type { AppConfig } from '../config/config';
import { SigningKeyService } from '../certificates/signing-key.service';
import { PrismaService } from '../prisma/prisma.service';
import { attemptSummary } from './domain/attempt-summary';
import { canStartAttempt, type Track } from './domain/eligibility';
import { loadUserState } from './user-state';

const TRACKS: Track[] = ['AI_ENGINEER', 'FULL_STACK', 'DATA_ENGINEER'];

function isActiveAttemptConflict(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

@Controller('attempts')
@UseGuards(JwtAuthGuard)
export class AttemptsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: SigningKeyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post()
  @HttpCode(201)
  @ApiContract('/v1/attempts', 'post')
  async create(@Req() req: Request, @Body() body: unknown) {
    const track = (body as { track?: unknown } | undefined)?.track;
    if (!TRACKS.includes(track as Track)) {
      throw new DomainError(400, 'VALIDATION_FAILED', 'Dados inválidos', { fields: [{ field: 'track', code: 'INVALID_ENUM' }] });
    }

    const userId = req.user!.sub;
    const now = new Date();
    const state = await loadUserState(this.prisma, this.keys, userId, this.config.frontendOrigin);
    const eligibility = canStartAttempt(
      { hasActiveAttempt: Boolean(state.activeAttempt), cooldownUntil: state.cooldownUntil, certifiedTrack: state.certifiedTrack, certificate: state.certificate },
      now,
      track as Track,
    );
    if (!eligibility.ok) {
      switch (eligibility.reason) {
        case 'ACTIVE_ATTEMPT':
          throw new DomainError(409, 'ATTEMPT_ALREADY_ACTIVE', 'Já existe uma tentativa em andamento');
        case 'COOLDOWN':
          throw new DomainError(409, 'COOLDOWN_ACTIVE', 'Em carência', { until: eligibility.until.toISOString() });
        default:
          // VALID_CERTIFICATE (ATT-05) e ROLE_LOCKED (CERT-05): o contrato só tem ALREADY_CERTIFIED.
          throw new DomainError(409, 'ALREADY_CERTIFIED', 'Usuário já certificado', { track: state.certifiedTrack ?? state.certificate?.track });
      }
    }

    try {
      // A criação e o evento da linha do tempo (VER-09) na mesma transação: nunca uma tentativa sem o seu início.
      const attempt = await this.prisma.$transaction(async (tx) => {
        const created = await tx.attempt.create({ data: { userId, track: track as Track, status: 'THEORY' } });
        await tx.timelineEvent.create({ data: { attemptId: created.id, kind: 'ATTEMPT_STARTED', at: created.createdAt, data: { track: created.track } } });
        return created;
      });
      return attemptSummary(attempt);
    } catch (error) {
      // Corrida entre duas requisições: o índice único parcial one_active_attempt barra a segunda (ATT-02).
      if (isActiveAttemptConflict(error)) {
        throw new DomainError(409, 'ATTEMPT_ALREADY_ACTIVE', 'Já existe uma tentativa em andamento');
      }
      throw error;
    }
  }
}
