import { Controller, Get, Inject, Req, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { loadUserState } from '../attempts/user-state';
import { APP_CONFIG } from '../config/config.module';
import type { AppConfig } from '../config/config';
import { SigningKeyService } from '../certificates/signing-key.service';
import { PrismaService } from '../prisma/prisma.service';
import { responseExample } from '../common/openapi-contract';
import { problemSchema } from '../common/problem.schema';
import { buildMe } from './domain/me';
import { meResponseSchema } from './me.schema';
import { JwtAuthGuard } from './guards';

@Controller('me')
export class MeController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: SigningKeyService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiOkResponse({
    description: 'Estado do usuário',
    schema: meResponseSchema,
    examples: {
      'escolha-trilha-sem-github': {
        summary: 'escolha-trilha-sem-github',
        value: responseExample('/v1/me', 'get', '200', 'escolha-trilha-sem-github'),
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'JWT ausente ou expirado (AUTH-07)',
    content: {
      'application/problem+json': {
        schema: problemSchema,
        examples: { 'nao-autenticado': { summary: 'nao-autenticado', value: responseExample('/v1/me', 'get', '401', 'nao-autenticado') } },
      },
    },
  })
  async me(@Req() req: Request) {
    const userId = req.user!.sub;
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const state = await loadUserState(this.prisma, this.keys, userId, this.config.frontendOrigin);
    return buildMe({ id: user.id, name: user.name, email: user.email, role: user.role }, new Date(), state);
  }
}
