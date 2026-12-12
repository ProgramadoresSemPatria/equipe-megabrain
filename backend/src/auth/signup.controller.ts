import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBody, ApiResponse } from '@nestjs/swagger';
import { DomainError } from '../common/domain-error';
import { requestExample, responseExample, officialContract } from '../common/openapi-contract';
import { problemSchema } from '../common/problem.schema';
import { validateSignup } from './domain/signup-validation';
import { SignupService } from './signup.service';

@Controller('auth')
export class SignupController {
  constructor(private readonly signupService: SignupService) {}

  @Post('signup')
  @HttpCode(201)
  @ApiBody({
    schema: officialContract.components.schemas.SignupRequest,
    examples: { cadastro: { summary: 'cadastro', value: requestExample('/v1/auth/signup', 'post', 'cadastro') } },
  })
  @ApiResponse({
    status: 201,
    description: 'Conta criada. Não abre sessão e não define cookies; o cliente entra pelo login',
  })
  @ApiResponse({
    status: 400,
    description: 'Validação falhou. Senha curta devolve sempre PASSWORD_TOO_SHORT, não o VALIDATION_FAILED genérico.',
    content: {
      'application/problem+json': {
        schema: problemSchema,
        examples: {
          'senha-curta': { summary: 'senha-curta', value: responseExample('/v1/auth/signup', 'post', '400', 'senha-curta') },
          'erro-validacao': { summary: 'erro-validacao', value: responseExample('/v1/auth/signup', 'post', '400', 'erro-validacao') },
        },
      },
    },
  })
  @ApiResponse({
    status: 409,
    description: 'E-mail já cadastrado',
    content: {
      'application/problem+json': {
        schema: problemSchema,
        examples: {
          'email-duplicado': { summary: 'email-duplicado', value: responseExample('/v1/auth/signup', 'post', '409', 'email-duplicado') },
        },
      },
    },
  })
  async signup(@Body() body: Record<string, unknown>) {
    const validation = validateSignup(body ?? {});
    if (!validation.ok) {
      const title = validation.code === 'PASSWORD_TOO_SHORT' ? 'Senha muito curta' : 'Dados inválidos';
      throw new DomainError(400, validation.code, title, validation.details);
    }

    await this.signupService.signup(validation.value);
  }
}
