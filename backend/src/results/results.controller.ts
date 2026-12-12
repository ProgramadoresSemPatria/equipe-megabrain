import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { localeOf } from '../common/domain/locale';
import { JwtAuthGuard } from '../auth/guards';
import { ApiContract } from '../common/openapi-contract';
import { ResultsService } from './results.service';

@Controller('attempts/current/result')
@UseGuards(JwtAuthGuard)
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  @Get()
  @ApiContract('/v1/attempts/current/result', 'get')
  get(@Req() req: Request) {
    return this.results.result(req.user!.sub, localeOf(req));
  }
}
