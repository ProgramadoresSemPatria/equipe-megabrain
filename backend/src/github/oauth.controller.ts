import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Controller, Get, Inject, Query, Req, Res, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards';
import { ApiContract } from '../common/openapi-contract';
import { APP_CONFIG } from '../config/config.module';
import type { AppConfig } from '../config/config';
import type { AccessTokenClaims } from '../auth/domain/tokens';
import { DEFAULT_RETURN_TO, parseReturnTo } from './domain/return-to';
import { GithubOAuthService } from './oauth.service';

const STATE_COOKIE = 'github_oauth_state';
const RETURN_TO_COOKIE = 'github_oauth_return_to';
const STATE_TTL_MS = 10 * 60 * 1000;

function sameState(cookie: string | undefined, query: string | undefined): boolean {
  if (!cookie || !query || cookie.length !== query.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(cookie), Buffer.from(query));
}

@Controller('github')
export class GithubOAuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly oauth: GithubOAuthService,
    private readonly jwt: JwtService,
  ) {}

  private cookieOptions() {
    return { httpOnly: true, secure: this.config.cookieSecure, sameSite: 'lax' as const, path: '/' };
  }

  @Get('connect')
  @UseGuards(JwtAuthGuard)
  @ApiContract('/v1/github/connect', 'get')
  connect(@Res() res: Response, @Query('returnTo') returnTo?: unknown) {
    const state = randomBytes(32).toString('hex');
    res.cookie(STATE_COOKIE, state, { ...this.cookieOptions(), maxAge: STATE_TTL_MS });
    // Valor fora da lista é ignorado (o callback cai em /dashboard); só o caminho validado vira cookie.
    const accepted = parseReturnTo(returnTo);
    if (accepted) {
      res.cookie(RETURN_TO_COOKIE, accepted, { ...this.cookieOptions(), maxAge: STATE_TTL_MS });
    } else {
      res.clearCookie(RETURN_TO_COOKIE, this.cookieOptions());
    }
    res.redirect(302, this.oauth.authorizeUrl(state));
  }

  /**
   * Navegação do navegador: nunca responde JSON. Não usa `JwtAuthGuard`, que devolveria 401 com o
   * access token (15 min) expirado; a sessão é conferida aqui e a falha também vira redirecionamento.
   */
  @Get('callback')
  @ApiContract('/v1/github/callback', 'get')
  async callback(
    @Req() req: Request,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const expected = req.cookies?.[STATE_COOKIE] as string | undefined;
    // O cookie é do cliente: o valor é validado de novo contra a lista, nunca usado como veio.
    const returnTo = parseReturnTo(req.cookies?.[RETURN_TO_COOKIE]) ?? DEFAULT_RETURN_TO;
    res.clearCookie(STATE_COOKIE, this.cookieOptions());
    res.clearCookie(RETURN_TO_COOKIE, this.cookieOptions());

    const userId = await this.sessionUserId(req);
    if (!userId) {
      // Sem sessão o code não é trocado e o `state` morre aqui. O candidato entra de novo e vê a falha
      // (GH-03) com a opção de tentar outra vez; nada de `state`, code ou token vai para a URL.
      const next = encodeURIComponent(`${returnTo}?github=error&code=GITHUB_OAUTH_FAILED`);
      res.redirect(302, `${this.config.frontendOrigin}/login?next=${next}`);
      return;
    }

    const result =
      error || !code || !sameState(expected, state) ? 'GITHUB_OAUTH_FAILED' : await this.oauth.link(userId, code);
    const query = result === 'connected' ? 'github=connected' : `github=error&code=${result}`;
    res.redirect(302, `${this.config.frontendOrigin}${returnTo}?${query}`);
  }

  private async sessionUserId(req: Request): Promise<string | null> {
    const token = req.cookies?.access_token as string | undefined;
    if (!token) {
      return null;
    }
    try {
      return (await this.jwt.verifyAsync<AccessTokenClaims>(token)).sub;
    } catch {
      return null;
    }
  }
}
