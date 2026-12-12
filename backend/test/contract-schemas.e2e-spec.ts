import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app';

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Objeto OpenAPI esperado');
  }
  return value as JsonObject;
}

function optionalObject(value: unknown): JsonObject {
  return value === undefined ? {} : object(value);
}

function dereference(document: JsonObject, value: unknown, seen: string[] = []): unknown {
  const entry = object(value);
  if (typeof entry.$ref !== 'string') return entry;
  const ref = entry.$ref;
  if (!ref.startsWith('#/') || seen.includes(ref)) throw new Error(`Referência OpenAPI inválida ou cíclica: ${ref}`);
  if (Object.keys(entry).some((key) => !['$ref', 'description', 'summary'].includes(key))) {
    throw new Error(`Referência OpenAPI com propriedades não suportadas: ${ref}`);
  }
  const target = ref.slice(2).split('/').reduce<unknown>(
    (current, key) => object(current)[key.replace(/~1/g, '/').replace(/~0/g, '~')],
    document,
  );
  return dereference(document, target, [...seen, ref]);
}

function normalizeSchema(document: JsonObject, value: unknown, seen: string[] = []): unknown {
  if (Array.isArray(value)) return value.map((item) => normalizeSchema(document, item, seen));
  if (!value || typeof value !== 'object') return value;
  const entry = object(value);
  if (typeof entry.$ref === 'string') {
    if (seen.includes(entry.$ref)) throw new Error(`Schema recursivo não suportado: ${entry.$ref}`);
    return normalizeSchema(document, dereference(document, entry), [...seen, entry.$ref]);
  }
  const normalized: JsonObject = {};
  for (const [key, item] of Object.entries(entry).sort(([a], [b]) => a.localeCompare(b))) {
    if (['title', 'description', 'example', 'examples'].includes(key)) continue;
    const name = key === 'const' && entry.enum === undefined ? 'enum' : key;
    let result: unknown = name === 'enum' && key === 'const' ? [item] : item;
    if (['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'].includes(key)) {
      result = Object.fromEntries(Object.entries(object(item)).map(([property, schema]) => [
        property, normalizeSchema(document, schema, seen),
      ]));
    } else if (['items', 'additionalProperties', 'unevaluatedProperties', 'unevaluatedItems', 'contains',
      'propertyNames', 'not', 'if', 'then', 'else', 'contentSchema', 'oneOf', 'anyOf', 'allOf', 'prefixItems'].includes(key)) {
      result = normalizeSchema(document, item, seen);
    }
    normalized[name] = Array.isArray(result) && ['required', 'enum', 'type', 'oneOf', 'anyOf', 'allOf'].includes(name)
      ? [...result].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
      : result;
  }
  return normalized;
}

function contentSchemas(document: JsonObject, value: unknown): JsonObject {
  return Object.fromEntries(Object.entries(optionalObject(value)).map(([media, item]) => [
    media,
    normalizeSchema(document, object(item).schema),
  ]));
}

function operationSchemas(document: JsonObject, path: string, method: string): JsonObject {
  const pathItem = object(object(document.paths)[path]);
  const operation = object(pathItem[method]);
  const body = operation.requestBody === undefined ? undefined : object(dereference(document, operation.requestBody));
  const parameters = [...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []), ...(Array.isArray(operation.parameters) ? operation.parameters : [])]
    .map((item) => {
      const parameter = object(dereference(document, item));
      return {
        in: parameter.in,
        name: parameter.name,
        required: parameter.required ?? false,
        schema: normalizeSchema(document, parameter.schema),
        content: contentSchemas(document, parameter.content),
      };
    })
    .sort((a, b) => `${a.in}:${a.name}`.localeCompare(`${b.in}:${b.name}`));
  const responses = Object.fromEntries(Object.entries(object(operation.responses)).map(([status, value]) => {
    const response = object(dereference(document, value));
    const headers = Object.fromEntries(Object.entries(optionalObject(response.headers)).map(([name, header]) => {
      const resolved = object(dereference(document, header));
      return [name.toLowerCase(), {
        required: resolved.required ?? false,
        schema: normalizeSchema(document, resolved.schema),
        content: contentSchemas(document, resolved.content),
      }];
    }));
    return [status, { headers, content: contentSchemas(document, response.content) }];
  }));
  return {
    parameters,
    requestBody: body && { required: body.required ?? false, content: contentSchemas(document, body.content) },
    responses,
  };
}

describe('T11 schemas do contrato OpenAPI', () => {
  let app: INestApplication;
  let generated: JsonObject;
  let official: JsonObject;

  beforeAll(async () => {
    app = await createApp();
    await app.init();
    generated = object((await request(app.getHttpServer()).get('/v1/docs-json').expect(200)).body);
    official = object(parse(readFileSync(join(__dirname, '../contracts/api.openapi.yaml'), 'utf-8')));
  });

  afterAll(() => app.close());

  it('T11 compara todos os schemas de cada operação publicada com o YAML', () => {
    expect(generated.openapi).toBe(official.openapi);
    const methods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
    const operations = Object.entries(object(generated.paths)).flatMap(([path, value]) =>
      methods.filter((method) => object(value)[method]).map((method) => ({ path, method })),
    );
    expect(operations.length).toBeGreaterThan(0);
    for (const { path, method } of operations) {
      expect(operationSchemas(generated, path, method), `${method} ${path}`).toEqual(operationSchemas(official, path, method));
    }
  });

  it('T11 detecta alteração de tipo aninhado no schema de uma resposta', () => {
    expect(operationSchemas(generated, '/v1/me', 'get')).toEqual(operationSchemas(official, '/v1/me', 'get'));
    const changed = structuredClone(generated);
    const components = object(object(changed.components).schemas);
    const user = object(components.User);
    object(object(user.properties).email).type = 'integer';
    expect(operationSchemas(changed, '/v1/me', 'get')).not.toEqual(operationSchemas(official, '/v1/me', 'get'));
  });

  it('T11 detecta propriedade aninhada cujo nome também é uma anotação OpenAPI', () => {
    expect(operationSchemas(generated, '/v1/me', 'get')).toEqual(operationSchemas(official, '/v1/me', 'get'));
    const changed = structuredClone(generated);
    const user = object(object(object(changed.components).schemas).User);
    object(user.properties).description = { type: 'string' };
    expect(operationSchemas(changed, '/v1/me', 'get')).not.toEqual(operationSchemas(official, '/v1/me', 'get'));
  });

  it('T11 detecta alteração de restrição no corpo de requisição', () => {
    expect(operationSchemas(generated, '/v1/auth/signup', 'post')).toEqual(operationSchemas(official, '/v1/auth/signup', 'post'));
    const changed = structuredClone(generated);
    const signup = object(object(object(changed.paths)['/v1/auth/signup']).post);
    const body = object(signup.requestBody);
    const schema = object(object(object(body.content)['application/json']).schema);
    object(object(schema.properties).password).minLength = 1;
    expect(operationSchemas(changed, '/v1/auth/signup', 'post')).not.toEqual(operationSchemas(official, '/v1/auth/signup', 'post'));
  });

  it('T11 detecta cabeçalho de resposta ausente', () => {
    expect(operationSchemas(generated, '/v1/auth/login', 'post')).toEqual(operationSchemas(official, '/v1/auth/login', 'post'));
    const changed = structuredClone(generated);
    const login = object(object(object(changed.paths)['/v1/auth/login']).post);
    const response = object(object(login.responses)['200']);
    delete response.headers;
    expect(operationSchemas(changed, '/v1/auth/login', 'post')).not.toEqual(operationSchemas(official, '/v1/auth/login', 'post'));
  });
});
