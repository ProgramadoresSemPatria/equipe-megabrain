# syntax=docker/dockerfile:1
# Web (Next.js). Contexto de build: a raiz do repositório, porque `pnpm build` gera os tipos da API
# a partir de backend/contracts.
#   docker build -f infra/docker/web.Dockerfile --build-arg API_URL=https://<api> -t skillproof-web .
FROM node:22-bookworm-slim AS base
RUN npm install -g pnpm@12
# O store do pnpm fica num cache mount: mudar o lockfile baixa só o que é novo.
ENV npm_config_store_dir=/pnpm/store

# Todas as dependências, para gerar os tipos e rodar o `next build`.
FROM base AS build
WORKDIR /repo
COPY backend/contracts backend/contracts
WORKDIR /repo/frontend
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile
COPY frontend/ ./
# O `next.config.ts` lê API_URL ao montar os rewrites de /api/*, e o `next build` grava essa
# tabela no build. Por isso API_URL entra como argumento de build, não só como variável de execução.
ARG API_URL
ENV API_URL=$API_URL NODE_ENV=production
RUN pnpm build

# Só as dependências de produção.
FROM base AS deps
WORKDIR /app
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --prod

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=build --chown=node:node /repo/frontend/.next .next
COPY --from=build /repo/frontend/package.json /repo/frontend/next.config.ts ./
COPY --from=build /repo/frontend/src/i18n src/i18n
COPY --from=build /repo/frontend/messages messages
ARG API_URL
ENV API_URL=$API_URL
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
