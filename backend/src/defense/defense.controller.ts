import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { localeOf } from '../common/domain/locale';
import { JwtAuthGuard } from '../auth/guards';
import { ApiContract } from '../common/openapi-contract';
import { DefenseService } from './defense.service';

@Controller('attempts/current/defense')
@UseGuards(JwtAuthGuard)
export class DefenseController {
  constructor(private readonly defense: DefenseService) {}

  @Get()
  @ApiContract('/v1/attempts/current/defense', 'get')
  get(@Req() req: Request) {
    return this.defense.state(req.user!.sub, localeOf(req));
  }

  @Post('start')
  @HttpCode(202)
  @ApiContract('/v1/attempts/current/defense/start', 'post')
  start(@Req() req: Request) {
    return this.defense.start(req.user!.sub, localeOf(req));
  }

  @Post('answer')
  @HttpCode(202)
  @ApiContract('/v1/attempts/current/defense/answer', 'post')
  answer(@Req() req: Request, @Body() body: unknown) {
    return this.defense.answer(req.user!.sub, body, localeOf(req));
  }
}
