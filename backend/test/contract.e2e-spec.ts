import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Controller, Get, Module, type ArgumentsHost, type INestApplication } from '@nestjs/common';
import { ApplicationConfig, NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { ApiExcludeEndpoint, DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/create-app';
import { ProblemDetailsFilter } from '../src/common/problem-details.filter';

const cookieParsers = vi.hoisted(() => new WeakMap<object, boolean>());

vi.mock('cookie-parser', async (importOriginal) => {
  const original = await importOriginal<{ default: typeof cookieParser }>();
  return {
    ...original,
    default: (...args: Parameters<typeof original.default>) => {
      const handler = original.default(...args);
      cookieParsers.set(handler, args.length === 0);
      return handler;
    },
  };
});

// Operações do contrato, com o status de sucesso esperado. T89: o teste falha se o
// YAML ganhar uma operação que não esteja aqui (ou seja, sem controller coberto).
const IMPLEMENTED_OPERATIONS: Array<{ method: 'get' | 'post'; path: string; status: string }> = [
  { method: 'get', path: '/v1/health', status: '200' },
  { method: 'post', path: '/v1/auth/signup', status: '201' },
  { method: 'post', path: '/v1/auth/login', status: '200' },
  { method: 'post', path: '/v1/auth/refresh', status: '204' },
  { method: 'post', path: '/v1/auth/logout', status: '204' },
  { method: 'get', path: '/v1/me', status: '200' },
  { method: 'get', path: '/v1/github/connect', status: '302' },
  { method: 'get', path: '/v1/github/callback', status: '302' },
  { method: 'post', path: '/v1/attempts', status: '201' },
  { method: 'get', path: '/v1/attempts/current', status: '200' },
  { method: 'get', path: '/v1/config', status: '200' },
  { method: 'post', path: '/v1/attempts/current/theory/start', status: '200' },
  { method: 'get', path: '/v1/attempts/current/theory', status: '200' },
  { method: 'post', path: '/v1/attempts/current/theory/answer', status: '200' },
  { method: 'post', path: '/v1/attempts/current/signals', status: '204' },
  { method: 'get', path: '/v1/attempts/current/analysis', status: '200' },
  { method: 'get', path: '/v1/attempts/current/defense', status: '200' },
  { method: 'post', path: '/v1/attempts/current/defense/start', status: '202' },
  { method: 'post', path: '/v1/attempts/current/defense/answer', status: '202' },
  { method: 'get', path: '/v1/attempts/current/challenge', status: '200' },
  { method: 'post', path: '/v1/attempts/current/challenge/start', status: '202' },
  { method: 'post', path: '/v1/attempts/current/challenge/retry-provision', status: '202' },
  { method: 'post', path: '/v1/attempts/current/challenge/steps/{n}/submit', status: '202' },
  { method: 'post', path: '/v1/attempts/current/challenge/finish', status: '202' },
  { method: 'get', path: '/v1/attempts/current/result', status: '200' },
  { method: 'post', path: '/webhooks/github', status: '202' },
  { method: 'get', path: '/.well-known/skillproof-signing-key', status: '200' },
  { method: 'get', path: '/v1/certificates/mine', status: '200' },
  { method: 'get', path: '/v1/certificates/{code}/pdf', status: '200' },
  { method: 'get', path: '/v1/verify/{code}', status: '200' },
  { method: 'get', path: '/v1/admin/attempts', status: '200' },
  { method: 'get', path: '/v1/admin/attempts/{id}', status: '200' },
  { method: 'post', path: '/v1/admin/certificates/{code}/revoke', status: '200' },
  { method: 'post', path: '/v1/admin/users/{id}/reset-cooldown', status: '204' },
  { method: 'post', path: '/v1/admin/attempts/{id}/resume', status: '200' },
];

// As duas que devolvem o shape `Me` no corpo (login, /me); signup é 201 sem corpo e
// sem cookies, refresh e logout são 204 sem corpo, health já tem seu próprio teste de schema.
const ME_SHAPED_OPERATIONS = IMPLEMENTED_OPERATIONS.filter(
  (op) => op.path === '/v1/auth/login' || op.path === '/v1/me',
);

// O Nest gera OpenAPI 3.0 (`enum`); o contrato oficial é 3.1 e usa `const`
// em valores fixos. Normaliza os dois pra comparar sem depender da palavra-
// chave usada.
function normalizeSchema(schema: Record<string, unknown>) {
  const properties = (schema.properties ?? {}) as Record<string, { type?: string; const?: unknown; enum?: unknown[] }>;
  return {
    required: [...((schema.required as string[] | undefined) ?? [])].sort(),
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, prop]) => [
        name,
        { type: prop.type, values: prop.const !== undefined ? [prop.const] : (prop.enum ?? null) },
      ]),
    ),
  };
}

// Só o conjunto de campos (obrigatórios + nomes), sem comparar o tipo
// interno de cada um — o suficiente pra pegar um campo renomeado/removido/
// adicionado no shape `Me` sem duplicar aqui o schema aninhado inteiro do
// YAML (user, activeAttempt, eligibility, ...).
function fieldSet(schema: Record<string, unknown>) {
  return {
    required: [...((schema.required as string[] | undefined) ?? [])].sort(),
    keys: Object.keys((schema.properties ?? {}) as Record<string, unknown>).sort(),
  };
}

// Respostas de erro documentadas nesta rodada (exemplos reais do YAML,
// conferidos contra `Problem`, nunca contra `Me`).
const ERROR_RESPONSES: Array<{ method: 'get' | 'post'; path: string; status: string }> = [
  { method: 'post', path: '/v1/auth/signup', status: '400' },
  { method: 'post', path: '/v1/auth/signup', status: '409' },
  { method: 'post', path: '/v1/auth/login', status: '400' },
  { method: 'post', path: '/v1/auth/login', status: '401' },
  { method: 'post', path: '/v1/auth/login', status: '423' },
  { method: 'get', path: '/v1/me', status: '401' },
  { method: 'get', path: '/v1/github/connect', status: '401' },
  { method: 'post', path: '/v1/attempts', status: '400' },
  { method: 'post', path: '/v1/attempts', status: '401' },
  { method: 'post', path: '/v1/attempts', status: '409' },
  { method: 'get', path: '/v1/attempts/current', status: '401' },
  { method: 'get', path: '/v1/attempts/current', status: '404' },
  { method: 'post', path: '/v1/auth/refresh', status: '401' },
  { method: 'post', path: '/v1/attempts/current/theory/start', status: '401' },
  { method: 'post', path: '/v1/attempts/current/theory/start', status: '404' },
  { method: 'post', path: '/v1/attempts/current/theory/start', status: '409' },
  { method: 'post', path: '/v1/attempts/current/theory/start', status: '503' },
  { method: 'get', path: '/v1/attempts/current/theory', status: '401' },
  { method: 'get', path: '/v1/attempts/current/theory', status: '404' },
  { method: 'post', path: '/v1/attempts/current/theory/answer', status: '400' },
  { method: 'post', path: '/v1/attempts/current/theory/answer', status: '401' },
  { method: 'post', path: '/v1/attempts/current/theory/answer', status: '404' },
  { method: 'post', path: '/v1/attempts/current/theory/answer', status: '409' },
  { method: 'post', path: '/v1/attempts/current/signals', status: '400' },
  { method: 'post', path: '/v1/attempts/current/signals', status: '401' },
  { method: 'post', path: '/v1/attempts/current/signals', status: '404' },
  { method: 'get', path: '/v1/attempts/current/analysis', status: '401' },
  { method: 'get', path: '/v1/attempts/current/analysis', status: '404' },
  { method: 'get', path: '/v1/attempts/current/analysis', status: '409' },
  { method: 'get', path: '/v1/attempts/current/defense', status: '401' },
  { method: 'get', path: '/v1/attempts/current/defense', status: '404' },
  { method: 'get', path: '/v1/attempts/current/defense', status: '409' },
  { method: 'post', path: '/v1/attempts/current/defense/start', status: '401' },
  { method: 'post', path: '/v1/attempts/current/defense/start', status: '404' },
  { method: 'post', path: '/v1/attempts/current/defense/start', status: '409' },
  { method: 'post', path: '/v1/attempts/current/defense/answer', status: '400' },
  { method: 'post', path: '/v1/attempts/current/defense/answer', status: '401' },
  { method: 'post', path: '/v1/attempts/current/defense/answer', status: '404' },
  { method: 'post', path: '/v1/attempts/current/defense/answer', status: '409' },
  { method: 'get', path: '/v1/attempts/current/challenge', status: '401' },
  { method: 'get', path: '/v1/attempts/current/challenge', status: '404' },
  { method: 'post', path: '/v1/attempts/current/challenge/start', status: '400' },
  { method: 'post', path: '/v1/attempts/current/challenge/start', status: '401' },
  { method: 'post', path: '/v1/attempts/current/challenge/start', status: '404' },
  { method: 'post', path: '/v1/attempts/current/challenge/start', status: '409' },
  { method: 'post', path: '/v1/attempts/current/challenge/retry-provision', status: '401' },
  { method: 'post', path: '/v1/attempts/current/challenge/retry-provision', status: '404' },
  { method: 'post', path: '/v1/attempts/current/challenge/retry-provision', status: '409' },
  { method: 'post', path: '/v1/attempts/current/challenge/steps/{n}/submit', status: '401' },
  { method: 'post', path: '/v1/attempts/current/challenge/steps/{n}/submit', status: '404' },
  { method: 'post', path: '/v1/attempts/current/challenge/steps/{n}/submit', status: '409' },
  { method: 'post', path: '/v1/attempts/current/challenge/steps/{n}/submit', status: '503' },
  { method: 'post', path: '/v1/attempts/current/challenge/finish', status: '401' },
  { method: 'post', path: '/v1/attempts/current/challenge/finish', status: '404' },
  { method: 'post', path: '/v1/attempts/current/challenge/finish', status: '409' },
  { method: 'post', path: '/webhooks/github', status: '401' },
  { method: 'get', path: '/v1/attempts/current/result', status: '401' },
  { method: 'get', path: '/v1/attempts/current/result', status: '404' },
  { method: 'get', path: '/v1/certificates/mine', status: '401' },
  { method: 'get', path: '/v1/certificates/mine', status: '404' },
  { method: 'get', path: '/v1/certificates/{code}/pdf', status: '401' },
  { method: 'get', path: '/v1/certificates/{code}/pdf', status: '403' },
  { method: 'get', path: '/v1/certificates/{code}/pdf', status: '404' },
  { method: 'get', path: '/v1/verify/{code}', status: '404' },
  { method: 'get', path: '/v1/admin/attempts', status: '400' },
  { method: 'get', path: '/v1/admin/attempts', status: '401' },
  { method: 'get', path: '/v1/admin/attempts', status: '403' },
  { method: 'get', path: '/v1/admin/attempts/{id}', status: '401' },
  { method: 'get', path: '/v1/admin/attempts/{id}', status: '403' },
  { method: 'get', path: '/v1/admin/attempts/{id}', status: '404' },
  { method: 'post', path: '/v1/admin/certificates/{code}/revoke', status: '400' },
  { method: 'post', path: '/v1/admin/certificates/{code}/revoke', status: '401' },
  { method: 'post', path: '/v1/admin/certificates/{code}/revoke', status: '403' },
  { method: 'post', path: '/v1/admin/certificates/{code}/revoke', status: '404' },
  { method: 'post', path: '/v1/admin/users/{id}/reset-cooldown', status: '401' },
  { method: 'post', path: '/v1/admin/users/{id}/reset-cooldown', status: '403' },
  { method: 'post', path: '/v1/admin/users/{id}/reset-cooldown', status: '404' },
  { method: 'post', path: '/v1/admin/attempts/{id}/resume', status: '401' },
  { method: 'post', path: '/v1/admin/attempts/{id}/resume', status: '403' },
  { method: 'post', path: '/v1/admin/attempts/{id}/resume', status: '404' },
  { method: 'post', path: '/v1/admin/attempts/{id}/resume', status: '409' },
];

// Rotas na raiz, fora do /v1 (CERT-03).
// Rotas fora do /v1 e o método que o contrato documenta nelas; o Nest monta o fallback de 404 para os outros métodos.
const ROOT_ROUTES = [
  { path: '/.well-known/skillproof-signing-key', method: 'get' },
  { path: '/webhooks/github', method: 'post' },
];

interface RouteLayer {
  rawPath?: string | string[];
  route?: { path: string | string[]; methods: Record<string, boolean> };
  handle?: { stack?: RouteLayer[]; handle?: unknown };
}

type ExpressServer = { router: { stack: RouteLayer[] } };

interface StaticAssets {
  root: string;
  options: Record<string, unknown>;
  handle: RouteLayer['handle'];
  mounts: string[];
}

const staticAssets = new WeakMap<RouteLayer, StaticAssets>();
let infrastructureStaticAssets: StaticAssets[];

interface CorsMiddleware {
  valid: boolean;
  handle: RouteLayer['handle'];
  mounts: string[];
}

const corsMiddleware = new WeakMap<RouteLayer, CorsMiddleware>();
let infrastructureCors: CorsMiddleware[];
let infrastructureCookieMounts: string[][];

interface ParserMiddleware {
  prefix: string | undefined;
  rawBody: boolean | undefined;
  handle: RouteLayer['handle'];
  mounts: string[];
}

const parserMiddleware = new WeakMap<RouteLayer, ParserMiddleware>();
let infrastructureParsers: ParserMiddleware[];

interface SwaggerRoute {
  method: string;
  path: string;
  handle: RouteLayer['handle'];
}

// Identifica pelas rotas de fato criadas por SwaggerModule.setup (capturadas
// via spy abaixo), não por uma whitelist de caminho: uma rota de aplicação
// que colida com um desses caminhos (ex.: /v1/docs-json) nunca é marcada
// aqui e permanece sujeita à checagem de cobertura.
const swaggerRoutes = new WeakMap<RouteLayer, SwaggerRoute>();
let infrastructureSwaggerRoutes: SwaggerRoute[];

function paths(value: string | string[] | undefined): string[] {
  if (value === undefined) return ['/'];
  const result = Array.isArray(value) ? value : [value];
  if (!result.every((path) => typeof path === 'string')) {
    throw new Error('Não é possível verificar uma rota Express com caminho não textual');
  }
  return result;
}

function middlewareSignatures(layer: RouteLayer, prefix = ''): string[] {
  if (!layer.handle) throw new Error('Middleware Express sem handler');
  return paths(layer.rawPath).map((mount) =>
    `${`${prefix}/${mount}`.replace(/\/+/g, '/')}\n${String(layer.handle)}`,
  );
}

function isRouter(handler: RouteLayer['handle'], routerPrototype: object): handler is { stack: RouteLayer[]; handle?: unknown } {
  return !!handler && Array.isArray(handler.stack) &&
    Object.prototype.isPrototypeOf.call(routerPrototype, handler) &&
    handler.handle === Reflect.get(routerPrototype, 'handle');
}

// A referência contém apenas os middlewares do Nest e a infraestrutura configurada abaixo.
function infrastructureSignatures(layers: RouteLayer[], routerPrototype: object, prefix = ''): string[] {
  return layers.flatMap((layer) => {
    if (layer.route) return [];
    if (isRouter(layer.handle, routerPrototype)) {
      return paths(layer.rawPath).flatMap((mount) =>
        infrastructureSignatures(layer.handle!.stack!, routerPrototype, `${prefix}/${mount}`.replace(/\/+/g, '/').replace(/\/$/, '')),
      );
    }
    if (staticAssets.has(layer) || corsMiddleware.has(layer) || parserMiddleware.has(layer) || (layer.handle && cookieParsers.has(layer.handle))) return [];
    return middlewareSignatures(layer, prefix);
  });
}

let infrastructureMiddleware: string[];
const problemFilterCatch = ProblemDetailsFilter.prototype.catch;
const problemFilterToProblem = Reflect.get(ProblemDetailsFilter.prototype, 'toProblem');

function registeredOperations(app: INestApplication): string[] {
  const config = app.get(ApplicationConfig);
  if (
    config.getGlobalRequestFilters().length ||
    config.getGlobalFilters().some((filter) =>
      Object.getPrototypeOf(filter) !== ProblemDetailsFilter.prototype ||
      Reflect.ownKeys(filter).length > 0 ||
      filter.catch !== problemFilterCatch ||
      Reflect.get(ProblemDetailsFilter.prototype, 'toProblem') !== problemFilterToProblem,
    )
  ) {
    throw new Error('Filtro global não reconhecido');
  }
  const server = app.getHttpAdapter().getInstance() as ExpressServer;
  const routerPrototype = Object.getPrototypeOf(Object.getPrototypeOf(server.router)) as object;
  const operations: string[] = [];
  const allowedMiddleware = [...infrastructureMiddleware];
  const allowedStaticAssets = [...infrastructureStaticAssets];
  const allowedCors = [...infrastructureCors];
  const allowedCookieMounts = [...infrastructureCookieMounts];
  const allowedParsers = [...infrastructureParsers];
  const allowedSwaggerRoutes = [...infrastructureSwaggerRoutes];
  let notFoundHandlers = 0;

  function collect(layers: RouteLayer[], prefix = '') {
    for (const layer of layers) {
      if (layer.route) {
        for (const routePath of paths(layer.route.path)) {
          // Rota excluída do prefixo (`setGlobalPrefix(..., { exclude })`): o Nest monta nela o handler de 404 para os
          // outros métodos. É o fallback interno, como o `*path` do /v1; a rota real (GET) continua sendo coletada.
          if (!prefix && ROOT_ROUTES.some((root) => root.path === routePath && Object.entries(layer.route!.methods).some(([m, on]) => on && m !== root.method))) continue;
          for (const [method, enabled] of Object.entries(layer.route.methods)) {
            if (!enabled) continue;
            // O Nest registra esse wildcard interno para responder 404.
            if (prefix === '/v1' && routePath === '*path' && method === '_all') {
              notFoundHandlers += 1;
              continue;
            }
            const path = `${prefix}/${routePath}`.replace(/\/+/g, '/').replace(/:([A-Za-z0-9_]+)/g, '{$1}');
            const swaggerRoute = swaggerRoutes.get(layer);
            if (swaggerRoute) {
              const index = allowedSwaggerRoutes.findIndex(
                (expected) => expected.method === swaggerRoute.method && expected.path === swaggerRoute.path,
              );
              if (index === -1 || swaggerRoute.handle !== layer.handle) {
                throw new Error(`Middleware não reconhecido: ${method} ${path}`);
              }
              allowedSwaggerRoutes.splice(index, 1);
              continue;
            }
            operations.push(`${method} ${path}`);
          }
        }
      } else if (isRouter(layer.handle, routerPrototype)) {
        for (const mount of paths(layer.rawPath)) {
          collect(layer.handle.stack, `${prefix}/${mount}`.replace(/\/+/g, '/').replace(/\/$/, ''));
        }
      } else {
        const parser = parserMiddleware.get(layer);
        if (parser) {
          const index = allowedParsers.findIndex((expected) =>
            expected.prefix === parser.prefix &&
            expected.rawBody === parser.rawBody &&
            isDeepStrictEqual(expected.mounts, parser.mounts),
          );
          if (prefix || index === -1 || parser.handle !== layer.handle || !isDeepStrictEqual(paths(layer.rawPath), parser.mounts)) {
            throw new Error(`Middleware não reconhecido: ${prefix}/${paths(layer.rawPath).join(',')}`.replace(/\/+/g, '/'));
          }
          allowedParsers.splice(index, 1);
          continue;
        }
        const cookieParserAllowed = layer.handle && cookieParsers.get(layer.handle);
        if (cookieParserAllowed !== undefined) {
          const index = allowedCookieMounts.findIndex((mounts) => isDeepStrictEqual(mounts, paths(layer.rawPath)));
          if (prefix || index === -1 || !cookieParserAllowed) {
            throw new Error(`Middleware não reconhecido: ${prefix}/${paths(layer.rawPath).join(',')}`.replace(/\/+/g, '/'));
          }
          allowedCookieMounts.splice(index, 1);
          continue;
        }
        const cors = corsMiddleware.get(layer);
        if (cors) {
          const index = allowedCors.findIndex((expected) => isDeepStrictEqual(expected.mounts, cors.mounts));
          if (prefix || index === -1 || !cors.valid || cors.handle !== layer.handle || !isDeepStrictEqual(paths(layer.rawPath), cors.mounts)) {
            throw new Error(`Middleware não reconhecido: ${prefix}/${paths(layer.rawPath).join(',')}`.replace(/\/+/g, '/'));
          }
          allowedCors.splice(index, 1);
          continue;
        }
        const assets = staticAssets.get(layer);
        if (assets) {
          const index = allowedStaticAssets.findIndex((expected) =>
            expected.root === assets.root &&
            isDeepStrictEqual(expected.options, assets.options) &&
            isDeepStrictEqual(expected.mounts, assets.mounts),
          );
          if (prefix || index === -1 || assets.handle !== layer.handle || !isDeepStrictEqual(paths(layer.rawPath), assets.mounts)) {
            throw new Error(`Middleware não reconhecido: ${prefix}/${paths(layer.rawPath).join(',')}`.replace(/\/+/g, '/'));
          }
          allowedStaticAssets.splice(index, 1);
          continue;
        }
        for (const signature of middlewareSignatures(layer, prefix)) {
          const index = allowedMiddleware.indexOf(signature);
          if (index === -1) throw new Error(`Middleware não reconhecido: ${signature.split('\n')[0]}`);
          allowedMiddleware.splice(index, 1);
        }
      }
    }
  }

  collect(server.router.stack);
  if (notFoundHandlers > 1) throw new Error('Rota wildcard adicional coincide com o fallback interno do Nest');
  return [...new Set(operations)].sort();
}

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

/** `método /caminho` de cada operação de um documento OpenAPI. */
function operationKeys(paths: Record<string, object | undefined>): string[] {
  return Object.entries(paths).flatMap(([path, item]) => HTTP_METHODS.filter((method) => method in (item ?? {})).map((method) => `${method} ${path}`));
}

function uncoveredOperations(app: INestApplication, document: OpenAPIObject, covered: string[]): string[] {
  const coverage = new Set(covered);
  return registeredOperations(app).filter((operation) => {
    const separator = operation.indexOf(' ');
    const method = operation.slice(0, separator);
    const path = operation.slice(separator + 1);
    const item = document.paths[path];
    return !coverage.has(operation) || !item?.[method as keyof typeof item];
  });
}

@Controller('coverage-probe')
class CoverageProbeController {
  @Get('documented')
  documented() {
    return { ok: true };
  }

  @Get('undocumented')
  @ApiExcludeEndpoint()
  undocumented() {
    return { ok: true };
  }

  @Get('item/:id')
  item() {
    return { ok: true };
  }
}

@Module({ controllers: [CoverageProbeController] })
class CoverageProbeModule {}

describe('T11 contrato OpenAPI', () => {
  let app: INestApplication;
  let generated: OpenAPIObject;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let official: any;

  beforeAll(async () => {
    const registerParserMiddleware = ExpressAdapter.prototype.registerParserMiddleware;
    vi.spyOn(ExpressAdapter.prototype, 'registerParserMiddleware').mockImplementation(function (this: ExpressAdapter, prefix, rawBody) {
      const server = this.getInstance() as ExpressServer;
      const before = server.router.stack.length;
      registerParserMiddleware.call(this, prefix, rawBody);
      for (const layer of server.router.stack.slice(before)) {
        parserMiddleware.set(layer, { prefix, rawBody, handle: layer.handle, mounts: paths(layer.rawPath) });
      }
    });

    const enableCors = ExpressAdapter.prototype.enableCors;
    vi.spyOn(ExpressAdapter.prototype, 'enableCors').mockImplementation(function (this: ExpressAdapter, options) {
      const server = this.getInstance() as ExpressServer;
      const before = server.router.stack.length;
      const result = enableCors.call(this, options);
      const valid = typeof options === 'object' && options !== null &&
        typeof options.origin === 'string' && options.credentials === true &&
        Object.keys(options).sort().join(',') === 'credentials,origin';
      for (const layer of server.router.stack.slice(before)) {
        corsMiddleware.set(layer, { valid, handle: layer.handle, mounts: paths(layer.rawPath) });
      }
      return result;
    });

    const swaggerSetup = SwaggerModule.setup;
    vi.spyOn(SwaggerModule, 'setup').mockImplementation(function (...args: Parameters<typeof SwaggerModule.setup>) {
      const [, swaggerApp] = args;
      const server = swaggerApp.getHttpAdapter().getInstance() as ExpressServer;
      const before = server.router.stack.length;
      const result = swaggerSetup(...args);
      for (const layer of server.router.stack.slice(before)) {
        if (!layer.route) continue;
        for (const routePath of paths(layer.route.path)) {
          for (const [method, enabled] of Object.entries(layer.route.methods)) {
            if (enabled) swaggerRoutes.set(layer, { method, path: routePath.replace(/\/+/g, '/'), handle: layer.handle });
          }
        }
      }
      return result;
    });

    const useStaticAssets = ExpressAdapter.prototype.useStaticAssets;
    vi.spyOn(ExpressAdapter.prototype, 'useStaticAssets').mockImplementation(function (this: ExpressAdapter, root, options) {
      const server = this.getInstance() as ExpressServer;
      const before = server.router.stack.length;
      const result = useStaticAssets.call(this, root, options);
      for (const layer of server.router.stack.slice(before)) {
        staticAssets.set(layer, { root, options: { ...options }, handle: layer.handle, mounts: paths(layer.rawPath) });
      }
      return result;
    });

    const infrastructure = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      infrastructure.setGlobalPrefix('v1');
      infrastructure.use(cookieParser());
      infrastructure.enableCors({ origin: 'http://localhost:3000', credentials: true });
      const document = SwaggerModule.createDocument(infrastructure, new DocumentBuilder().setTitle('probe').setVersion('1').build());
      SwaggerModule.setup('v1/docs', infrastructure, document);
      await infrastructure.init();
      const server = infrastructure.getHttpAdapter().getInstance() as ExpressServer;
      const routerPrototype = Object.getPrototypeOf(Object.getPrototypeOf(server.router)) as object;
      infrastructureMiddleware = infrastructureSignatures(server.router.stack, routerPrototype);
      infrastructureStaticAssets = server.router.stack.flatMap((layer) => {
        const assets = staticAssets.get(layer);
        return assets ? [assets] : [];
      });
      infrastructureCors = server.router.stack.flatMap((layer) => {
        const cors = corsMiddleware.get(layer);
        return cors ? [cors] : [];
      });
      infrastructureCookieMounts = server.router.stack
        .filter((layer) => layer.handle && cookieParsers.get(layer.handle))
        .map((layer) => paths(layer.rawPath));
      infrastructureParsers = server.router.stack.flatMap((layer) => {
        const parser = parserMiddleware.get(layer);
        return parser ? [parser] : [];
      });
      infrastructureSwaggerRoutes = server.router.stack.flatMap((layer) => {
        const route = swaggerRoutes.get(layer);
        return route ? [route] : [];
      });
    } finally {
      await infrastructure.close();
    }

    app = await createApp();
    await app.init();
    const response = await request(app.getHttpServer()).get('/v1/docs-json').expect(200);
    generated = response.body as OpenAPIObject;
    official = parse(readFileSync(join(__dirname, '../contracts/api.openapi.yaml'), 'utf-8'));
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function officialResponseSchema(path: string, method: 'get' | 'post', status: string): any {
    const schema = official.paths[path][method].responses[status]?.content?.['application/json']?.schema;
    if (schema?.$ref) {
      const name = (schema.$ref as string).replace('#/components/schemas/', '');
      return official.components.schemas[name];
    }
    return schema;
  }

  function generatedResponseSchema(path: string, method: 'get' | 'post', status: string): Record<string, unknown> | undefined {
    const op = generated.paths[path]?.[method] as { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> };
    return op?.responses?.[status]?.content?.['application/json']?.schema as Record<string, unknown> | undefined;
  }

  function generatedResponseExamples(path: string, method: 'get' | 'post', status: string): Record<string, { value: Record<string, unknown> }> {
    const op = generated.paths[path]?.[method] as {
      responses?: Record<string, { content?: Record<string, { examples?: Record<string, { value: Record<string, unknown> }> }> }>;
    };
    return op?.responses?.[status]?.content?.['application/json']?.examples ?? {};
  }

  // Erros sempre em application/problem+json (RFC 9457) — o filtro real
  // (`ProblemDetailsFilter`) manda esse mime; sem fallback pra application/json,
  // pra pegar uma regressão no content-type do doc gerado.
  function generatedErrorExamples(path: string, method: 'get' | 'post', status: string): Record<string, { value: Record<string, unknown> }> {
    const op = generated.paths[path]?.[method] as {
      responses?: Record<string, { content?: Record<string, { examples?: Record<string, { value: Record<string, unknown> }> }> }>;
    };
    return op?.responses?.[status]?.content?.['application/problem+json']?.examples ?? {};
  }

  it('T11 versão dos metadados publicados coincide com o contrato', () => {
    expect(generated.info.version).toBe(official.info.version);
  });

  it('T11 todas as operações implementadas têm cobertura de contrato', () => {
    const covered = IMPLEMENTED_OPERATIONS.map(({ method, path }) => `${method} ${path}`);
    expect(operationKeys(generated.paths).sort()).toEqual(covered.sort());
  });

  it('T89 toda operação do YAML oficial está implementada e coberta pelo teste', () => {
    const covered = IMPLEMENTED_OPERATIONS.map(({ method, path }) => `${method} ${path}`);
    expect(operationKeys(official.paths).sort()).toEqual(covered.sort());
  });

  it('T89 uma operação nova no YAML, sem controller coberto, é apontada', () => {
    const covered = new Set(IMPLEMENTED_OPERATIONS.map(({ method, path }) => `${method} ${path}`));
    const withNew = { ...official.paths, '/v1/futura': { get: {} } };
    expect(operationKeys(withNew).filter((operation) => !covered.has(operation))).toEqual(['get /v1/futura']);
  });

  it('T11 toda rota implementada está documentada e coberta pelo teste de contrato', () => {
    const covered = IMPLEMENTED_OPERATIONS.map(({ method, path }) => `${method} ${path}`);
    expect(uncoveredOperations(app, generated, covered)).toEqual([]);
  });

  it('T11 detecta rota HTTP implementada ausente do Swagger e preserva rota documentada', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      await probe.init();
      const document = SwaggerModule.createDocument(probe, new DocumentBuilder().setTitle('probe').setVersion('1').build());
      const documented = 'get /v1/coverage-probe/documented';
      const undocumented = 'get /v1/coverage-probe/undocumented';
      const parameterized = 'get /v1/coverage-probe/item/{id}';

      await request(probe.getHttpServer()).get('/v1/coverage-probe/documented').expect(200, { ok: true });
      await request(probe.getHttpServer()).get('/v1/coverage-probe/undocumented').expect(200, { ok: true });
      await request(probe.getHttpServer()).get('/v1/coverage-probe/item/123').expect(200, { ok: true });
      expect(document.paths['/v1/coverage-probe/undocumented']).toBeUndefined();
      expect(uncoveredOperations(probe, document, [documented, undocumented, parameterized])).toEqual([undocumented]);
      expect(uncoveredOperations(probe, document, [undocumented, parameterized])).toEqual([documented, undocumented]);
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita filtro global que transforma rota inexistente em endpoint', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.useGlobalFilters({
        catch: (_exception: unknown, host: ArgumentsHost) => {
          host.switchToHttp().getResponse<{ status: (code: number) => { send: (body: string) => void } }>()
            .status(200).send('hidden');
        },
      });
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/hidden').expect(200, 'hidden');
      expect(() => registeredOperations(probe)).toThrow('Filtro global não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita filtro permitido com comportamento substituído', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      const filter = new ProblemDetailsFilter();
      filter.catch = (_exception, host) => {
        host.switchToHttp().getResponse<{ status: (code: number) => { send: (body: string) => void } }>()
          .status(200).send('hidden');
      };
      probe.useGlobalFilters(filter);
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/hidden').expect(200, 'hidden');
      expect(() => registeredOperations(probe)).toThrow('Filtro global não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 detecta rota da aplicação registrada em um caminho reservado ao Swagger', async () => {
    @Controller()
    class ShadowController {
      @Get('docs-json')
      shadow() {
        return { ok: true };
      }
    }
    @Module({ controllers: [ShadowController] })
    class ShadowModule {}

    const probe = await NestFactory.create(ShadowModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/docs-json').expect(200, { ok: true });
      // Sem SwaggerModule.setup neste probe: a rota não foi marcada pelo spy
      // e deve permanecer visível pra checagem de cobertura, mesmo
      // coincidindo com um caminho que o Swagger usaria.
      expect(registeredOperations(probe)).toContain('get /v1/docs-json');
    } finally {
      await probe.close();
    }
  });

  it.each(['/', '/v1/middleware-endpoint'])('T11 rejeita middleware não reconhecido em %s', async (mount) => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.use(mount, function cookieParser(_request: unknown, response: { end: (body: string) => void }) {
        response.end('ok');
      });
      await probe.init();
      const path = mount === '/' ? '/v1/middleware-endpoint' : mount;
      const document = SwaggerModule.createDocument(probe, new DocumentBuilder().setTitle('probe').setVersion('1').build());

      await request(probe.getHttpServer()).get(path).expect(200, 'ok');
      expect(document.paths[path]).toBeUndefined();
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita middleware de infraestrutura duplicado', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.use(cookieParser());
      probe.use(cookieParser());
      await probe.init();
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita middleware não reconhecido mesmo quando apenas encaminha a requisição', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.use('/v1/middleware', (_request: unknown, _response: unknown, next: () => void) => next());
      await probe.init();
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita endpoint em middleware de router aninhado', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      const router = new ExpressAdapter().getInstance().router;
      router.stack.length = 0;
      router.use('/hidden', (_request: unknown, response: { end: (body: string) => void }) => response.end('ok'));
      probe.use('/v1/group', router);
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/group/hidden').expect(200, 'ok');
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido: /v1/group/hidden');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita middleware que possui uma propriedade stack sem ser router', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      const handler = Object.assign(
        (_request: unknown, response: { end: (body: string) => void }) => response.end('ok'),
        { stack: [] },
      );
      probe.use('/v1/hidden', handler);
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/hidden').expect(200, 'ok');
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido: /v1/hidden');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita router com dispatch substituído', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      const router = new ExpressAdapter().getInstance().router;
      router.stack.length = 0;
      router.handle = (_request: unknown, response: { end: (body: string) => void }) => response.end('ok');
      probe.use('/v1/hidden', router);
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/hidden').expect(200, 'ok');
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido: /v1/hidden');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita configuração estática do Swagger que expõe outra pasta', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.use(cookieParser());
      probe.enableCors({ origin: 'http://localhost:3000', credentials: true });
      const document = SwaggerModule.createDocument(probe, new DocumentBuilder().setTitle('probe').setVersion('1').build());
      SwaggerModule.setup('v1/docs', probe, document, { customSwaggerUiPath: process.cwd() });
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/docs/package.json').expect(200);
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita configuração CORS que responde como endpoint', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.enableCors((
        req: { path: string; res: { end: (body: string) => void } },
        callback: (error: null, options: { origin: string; credentials: boolean }) => void,
      ) => {
        if (req.path === '/v1/hidden') req.res.end('ok');
        else callback(null, { origin: 'http://localhost:3000', credentials: true });
      });
      await probe.init();
      await request(probe.getHttpServer()).get('/v1/hidden').expect(200, 'ok');
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita configuração não aprovada do cookie parser', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      probe.use(cookieParser('different-secret'));
      await probe.init();
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita body parser configurado para responder como endpoint', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      const options = {
        limit: '1mb',
        verify: (req: { url?: string }, res: { end: (body: string) => void }) => {
          if (req.url === '/v1/hidden') res.end('ok');
        },
      };
      (probe.getHttpAdapter() as ExpressAdapter).useBodyParser('json', false, options);
      await probe.init();
      await request(probe.getHttpServer())
        .post('/v1/hidden')
        .set('Content-Type', 'application/json')
        .send({ ok: true })
        .expect(200, 'ok');
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
    }
  });

  it('T11 rejeita substituição de handler estático mesmo com código idêntico', async () => {
    const probe = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    const replacement = await NestFactory.create(CoverageProbeModule, { logger: false, rawBody: true });
    try {
      probe.setGlobalPrefix('v1');
      replacement.setGlobalPrefix('v1');
      const document = SwaggerModule.createDocument(probe, new DocumentBuilder().setTitle('probe').setVersion('1').build());
      SwaggerModule.setup('v1/docs', probe, document);
      SwaggerModule.setup('v1/docs', replacement, document, { customSwaggerUiPath: process.cwd() });
      await probe.init();
      await replacement.init();
      const originalStack = (probe.getHttpAdapter().getInstance() as ExpressServer).router.stack;
      const replacementStack = (replacement.getHttpAdapter().getInstance() as ExpressServer).router.stack;
      const original = originalStack.find((layer) => staticAssets.has(layer) && layer.rawPath === '/v1/docs');
      const alternate = replacementStack.find((layer) => staticAssets.has(layer) && layer.rawPath === '/v1/docs');
      if (!original || !alternate) throw new Error('Middleware estático do Swagger não encontrado');
      expect(String(original.handle)).toBe(String(alternate.handle));
      original.handle = alternate.handle;

      await request(probe.getHttpServer()).get('/v1/docs/package.json').expect(200);
      expect(() => registeredOperations(probe)).toThrow('Middleware não reconhecido');
    } finally {
      await probe.close();
      await replacement.close();
    }
  });

  it.each(IMPLEMENTED_OPERATIONS)('T11 $method $path responde $status no YAML e no documento gerado', ({ method, path, status }) => {
    expect(official.paths[path]?.[method]?.responses?.[status], `${path} sem resposta ${status} no YAML oficial`).toBeDefined();
    const op = generated.paths[path]?.[method] as { responses?: Record<string, unknown> } | undefined;
    expect(op?.responses?.[status], `${path} sem resposta ${status} no documento gerado pelo Nest`).toBeDefined();
  });

  it('T11 GET /v1/health: schema da resposta 200 bate com o contrato oficial', () => {
    const officialSchema = officialResponseSchema('/v1/health', 'get', '200');
    const generatedSchema = generatedResponseSchema('/v1/health', 'get', '200')!;
    expect(normalizeSchema(generatedSchema)).toEqual(normalizeSchema(officialSchema));
  });

  it.each(ME_SHAPED_OPERATIONS)(
    'T11 $method $path: corpo da resposta $status tem os mesmos campos do contrato (Me)',
    ({ method, path, status }) => {
      const officialSchema = officialResponseSchema(path, method, status);
      const generatedSchema = generatedResponseSchema(path, method, status)!;
      expect(fieldSet(generatedSchema)).toEqual(fieldSet(officialSchema));
    },
  );

  it.each(ME_SHAPED_OPERATIONS)(
    'T11 $method $path: exemplo de sucesso $status tem os campos obrigatórios do contrato (Me)',
    ({ method, path, status }) => {
      const required = officialResponseSchema(path, method, status).required as string[];
      const examples = Object.values(generatedResponseExamples(path, method, status));
      expect(examples.length, `${path} $status sem exemplo no documento gerado pelo Nest`).toBeGreaterThan(0);
      for (const example of examples) {
        for (const key of required) {
          expect(example.value, `exemplo de ${path} ${status} sem o campo obrigatório "${key}"`).toHaveProperty(key);
        }
      }
    },
  );

  it.each(ERROR_RESPONSES)('T11 $method $path: exemplo(s) de erro $status têm os campos obrigatórios do contrato (Problem) em application/problem+json', ({ method, path, status }) => {
    const required = official.components.schemas.Problem.required as string[];
    const examples = Object.values(generatedErrorExamples(path, method, status));
    expect(examples.length, `${path} ${status} sem exemplo em application/problem+json no documento gerado pelo Nest`).toBeGreaterThan(0);
    for (const example of examples) {
      for (const key of required) {
        expect(example.value, `exemplo de erro ${path} ${status} sem o campo obrigatório "${key}"`).toHaveProperty(key);
      }
    }
  });
});
