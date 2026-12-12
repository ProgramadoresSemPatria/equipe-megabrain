import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/guards';
import { DomainError } from '../common/domain-error';
import { ApiContract } from '../common/openapi-contract';
import { SigningKeyService } from '../certificates/signing-key.service';
import { PrismaService } from '../prisma/prisma.service';
import { loadAttemptDetail } from './attempt-detail.loader';

@Controller('admin/attempts')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AttemptDetailController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: SigningKeyService,
  ) {}

  @Get(':id')
  @ApiContract('/v1/admin/attempts/{id}', 'get')
  async get(@Param('id') id: string) {
    const detail = await loadAttemptDetail(this.prisma, this.keys, id);
    if (!detail) throw new DomainError(404, 'NOT_FOUND', 'Tentativa não encontrada');
    return detail;
  }
}
