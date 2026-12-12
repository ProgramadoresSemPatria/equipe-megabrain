import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { localeOf } from '../common/domain/locale';
import { JwtAuthGuard } from '../auth/guards';
import { ApiContract } from '../common/openapi-contract';
import { TheoryService } from './theory.service';

@Controller('attempts/current/theory')
@UseGuards(JwtAuthGuard)
export class TheoryController {
  constructor(private readonly theory: TheoryService) {}

  @Post('start')
  @HttpCode(200)
  @ApiContract('/v1/attempts/current/theory/start', 'post')
  start(@Req() req: Request) {
    return this.theory.start(req.user!.sub, localeOf(req));
  }

  @Get()
  @ApiContract('/v1/attempts/current/theory', 'get')
  get(@Req() req: Request) {
    return this.theory.state(req.user!.sub, localeOf(req));
  }

  @Post('answer')
  @HttpCode(200)
  @ApiContract('/v1/attempts/current/theory/answer', 'post')
  answer(@Req() req: Request, @Body() body: unknown) {
    return this.theory.answer(req.user!.sub, body, localeOf(req));
  }
}
