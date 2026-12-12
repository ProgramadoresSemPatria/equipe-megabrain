import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiHeader, ApiParam, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { parse } from 'yaml';

// Único lugar que lê contracts/api.openapi.yaml em runtime: os exemplos dos
// decorators Swagger (signup/login/erros) vêm daqui pra nunca divergir do
// contrato oficial que o teste de contrato (T11) também usa como referência.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const officialContract: any = parse(readFileSync(join(__dirname, '../../contracts/api.openapi.yaml'), 'utf-8'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function resolveResponse(path: string, method: 'get' | 'post', status: string): any {
  const response = officialContract.paths[path][method].responses[status];
  if (response.$ref) {
    const name = (response.$ref as string).replace('#/components/responses/', '');
    return officialContract.components.responses[name];
  }
  return response;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function derefExample(example: { value?: unknown; $ref?: string }): any {
  if (example.$ref) {
    const name = example.$ref.replace('#/components/examples/', '');
    return officialContract.components.examples[name].value;
  }
  return example.value;
}

// Headers por `$ref` (`components.headers`) vão inline: o documento gerado pelo Nest não tem essa seção.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function derefHeaders(headers: Record<string, any> | undefined) {
  if (!headers) return undefined;
  return Object.fromEntries(
    Object.entries(headers).map(([name, header]) => [name, header.$ref ? officialContract.components.headers[(header.$ref as string).replace('#/components/headers/', '')] : header]),
  );
}

export function requestExample(path: string, method: 'get' | 'post', key: string): unknown {
  return derefExample(officialContract.paths[path][method].requestBody.content['application/json'].examples[key]);
}

export function responseExample(path: string, method: 'get' | 'post', status: string, key: string): unknown {
  const content = resolveResponse(path, method, status).content;
  const media = content['application/json'] ?? content['application/problem+json'];
  return derefExample(media.examples[key]);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withExamples(content: Record<string, any> | undefined) {
  if (!content) return undefined;
  return Object.fromEntries(
    Object.entries(content).map(([media, { schema, examples }]) => [
      media,
      {
        schema,
        examples:
          examples &&
          Object.fromEntries(
            Object.entries(examples).map(([key, example]) => [key, { summary: key, value: derefExample(example as { value?: unknown; $ref?: string }) }]),
          ),
      },
    ]),
  );
}

/**
 * Decorators Swagger de uma operação copiados do contrato oficial (respostas, headers,
 * corpo e query), para o documento gerado nunca divergir do YAML (T11).
 */
export function ApiContract(path: string, method: 'get' | 'post') {
  const operation = officialContract.paths[path][method];
  const responses = Object.keys(operation.responses).map((status) => {
    const response = resolveResponse(path, method, status);
    return ApiResponse({ status: Number(status), description: response.description, headers: derefHeaders(response.headers), content: withExamples(response.content) });
  });
  // Parâmetros por `$ref` (ex.: `Page`, `AttemptId`) vêm de `components.parameters`. Os de path também
  // são declarados aqui: sem isso o Nest documenta só `type: string` a partir do `@Param`, sem o formato do contrato.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const params = (operation.parameters ?? []).map((param: any) =>
    param.$ref ? officialContract.components.parameters[(param.$ref as string).replace('#/components/parameters/', '')] : param,
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const queries = params.filter((param: any) => param.in === 'query').map((param: any) =>
    ApiQuery({ name: param.name, required: param.required ?? false, description: param.description, schema: param.schema }),
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const paths = params.filter((param: any) => param.in === 'path').map((param: any) =>
    ApiParam({ name: param.name, required: true, description: param.description, schema: param.schema }),
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const headers = params.filter((param: any) => param.in === 'header').map((param: any) =>
    ApiHeader({ name: param.name, required: param.required ?? false, description: param.description, schema: param.schema }),
  );
  const body = operation.requestBody;
  const json = withExamples(body?.content)?.['application/json'];
  const bodies = json ? [ApiBody({ required: body.required ?? false, schema: json.schema, examples: json.examples })] : [];
  return applyDecorators(...responses, ...queries, ...paths, ...headers, ...bodies);
}
