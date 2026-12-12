import 'reflect-metadata';
import cookieParser from 'cookie-parser';
import { RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import type { AppConfig } from './config/config';
import { APP_CONFIG } from './config/config.module';
import { ProblemDetailsFilter } from './common/problem-details.filter';
import { officialContract } from './common/openapi-contract';
import { swaggerSubmitMethods } from './config/domain/swagger-read-only';

export async function createApp() {
  const app = await NestFactory.create(AppModule, { rawBody: true }); // o HMAC do webhook é sobre o corpo cru
  // A chave pública (CERT-03) e o webhook do GitHub ficam em URLs fixas, fora do /v1.
  app.setGlobalPrefix('v1', {
    exclude: [
      { path: '.well-known/skillproof-signing-key', method: RequestMethod.GET },
      { path: 'webhooks/github', method: RequestMethod.POST },
    ],
  });
  app.use(cookieParser());
  app.useGlobalFilters(new ProblemDetailsFilter());

  const config = app.get<AppConfig>(APP_CONFIG);
  // CORS só importa quando o navegador chama o backend diretamente; a chamada
  // servidor-a-servidor do Next.js (rewrites via API_URL) não passa por CORS.
  app.enableCors({ origin: config.frontendOrigin, credentials: true });

  // Swagger só pra testar as rotas já implementadas localmente; em produção
  // fica só leitura (sem "try it out") — o schema vem dos mesmos decorators
  // que o teste de contrato (T11) valida contra api.openapi.yaml.
  const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('SkillProof API').setVersion('0.1.0').build());
  document.openapi = '3.1.0';
  document.components = {
    ...document.components,
    schemas: { ...officialContract.components.schemas, ...document.components?.schemas },
  };
  SwaggerModule.setup('v1/docs', app, document, { swaggerOptions: { supportedSubmitMethods: swaggerSubmitMethods(process.env.NODE_ENV) } });

  return app;
}
