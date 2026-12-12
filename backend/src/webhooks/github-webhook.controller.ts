import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ApiContract } from '../common/openapi-contract';
import { GithubWebhookService } from './github-webhook.service';

@Controller('webhooks')
export class GithubWebhookController {
  constructor(private readonly webhook: GithubWebhookService) {}

  // Chamado pelo GitHub, sem sessão: a verificação é a assinatura HMAC (sem prefixo /v1, ver create-app).
  @Post('github')
  @HttpCode(202)
  @ApiContract('/webhooks/github', 'post')
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Headers('x-github-event') event?: string, @Headers('x-hub-signature-256') signature?: string) {
    await this.webhook.receive(event, req.rawBody, signature, req.body);
  }
}
