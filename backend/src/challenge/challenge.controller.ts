import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { localeOf } from '../common/domain/locale';
import { JwtAuthGuard } from '../auth/guards';
import { ApiContract } from '../common/openapi-contract';
import { ChallengeService } from './challenge.service';

@Controller('attempts/current/challenge')
@UseGuards(JwtAuthGuard)
export class ChallengeController {
  constructor(private readonly challenge: ChallengeService) {}

  @Get()
  @ApiContract('/v1/attempts/current/challenge', 'get')
  state(@Req() req: Request) {
    return this.challenge.state(req.user!.sub, localeOf(req));
  }

  @Post('start')
  @HttpCode(202)
  @ApiContract('/v1/attempts/current/challenge/start', 'post')
  start(@Req() req: Request, @Body() body: unknown) {
    return this.challenge.start(req.user!.sub, body);
  }

  @Post('retry-provision')
  @HttpCode(202)
  @ApiContract('/v1/attempts/current/challenge/retry-provision', 'post')
  retryProvision(@Req() req: Request) {
    return this.challenge.retryProvision(req.user!.sub);
  }

  @Post('steps/:n/submit')
  @HttpCode(202)
  @ApiContract('/v1/attempts/current/challenge/steps/{n}/submit', 'post')
  submit(@Req() req: Request, @Param('n') n: string) {
    return this.challenge.submit(req.user!.sub, Number(n));
  }

  @Post('finish')
  @HttpCode(202)
  @ApiContract('/v1/attempts/current/challenge/finish', 'post')
  finish(@Req() req: Request) {
    return this.challenge.finish(req.user!.sub, localeOf(req));
  }
}
