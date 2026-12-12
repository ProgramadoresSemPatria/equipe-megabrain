import { Controller, Get, Param, Req } from '@nestjs/common';
import type { Request } from 'express';
import { localeOf } from '../common/domain/locale';
import { ApiContract } from '../common/openapi-contract';
import { VerificationService } from './verification.service';

/** Verificação pública (VER-01..13): sem login, de propósito. */
@Controller('verify')
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get(':code')
  @ApiContract('/v1/verify/{code}', 'get')
  verify(@Param('code') code: string, @Req() req: Request) {
    return this.verification.verify(code, localeOf(req));
  }
}
