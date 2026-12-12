import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { DomainError } from '../common/domain-error';
import { PrismaService } from '../prisma/prisma.service';
import type { AccessTokenClaims } from './domain/tokens';

declare module 'express' {
  interface Request {
    user?: AccessTokenClaims;
  }
}

/** AUTH-07: exige um `access_token` válido no cookie; 401 se ausente/expirado/inválido. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = req.cookies?.access_token as string | undefined;
    if (!token) {
      throw new DomainError(401, 'UNAUTHENTICATED', 'Sessão inválida');
    }

    try {
      req.user = await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw new DomainError(401, 'UNAUTHENTICATED', 'Sessão inválida');
    }
    return true;
  }
}

/**
 * A `role` do JWT só vale até o token expirar (15 min); rebaixar um admin não derruba o token. Por isso a role
 * que decide acesso de admin é a de agora, lida do banco por id (chave primária), só nas rotas de admin.
 */
export async function isAdminNow(prisma: PrismaService, userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  return user?.role === 'ADMIN';
}

/** ADM-05: exige que o usuário do token (já verificado por `JwtAuthGuard`) seja `ADMIN` agora, não só quando o token foi emitido. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    if (!req.user || !(await isAdminNow(this.prisma, req.user.sub))) {
      throw new DomainError(403, 'FORBIDDEN', 'Acesso restrito a administradores');
    }
    return true;
  }
}
