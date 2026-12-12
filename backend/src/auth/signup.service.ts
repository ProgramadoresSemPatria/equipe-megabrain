import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../common/domain-error';
import { PrismaService } from '../prisma/prisma.service';
import type { SignupPayload } from './domain/signup-validation';
import { HashingService } from './hashing.service';

@Injectable()
export class SignupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hashing: HashingService,
  ) {}

  async signup(payload: SignupPayload) {
    const passwordHash = await this.hashing.hash(payload.password);

    try {
      // O UNIQUE do Postgres em `email` decide a corrida (AUTH-02); sem checagem prévia.
      await this.prisma.user.create({
        data: { name: payload.name, email: payload.email, passwordHash },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (error.meta?.target as string[] | undefined)?.includes('email')
      ) {
        throw new DomainError(409, 'EMAIL_TAKEN', 'E-mail já cadastrado');
      }
      throw error;
    }
  }
}
