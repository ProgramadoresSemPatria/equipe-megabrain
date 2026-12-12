# syntax=docker/dockerfile:1
# API (NestJS). Contexto de build: a raiz do repositório, porque `pnpm build` gera os tipos do
# cliente da IA a partir de ai/contracts. Migrations e `content:sync` rodam no deploy, fora da imagem.
#   docker build -f infra/docker/api.Dockerfile -t skillproof-api .
FROM node:22-bookworm-slim AS build
# Sem openssl o `prisma generate` escolhe o engine errado (openssl-1.1.x) e a API não acha o Query Engine.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12
# O store do pnpm fica num cache mount: mudar o lockfile baixa só o que é novo.
ENV npm_config_store_dir=/pnpm/store
WORKDIR /repo
COPY ai/contracts ai/contracts
COPY backend/contracts backend/contracts
WORKDIR /repo/backend
COPY backend/package.json backend/pnpm-lock.yaml backend/pnpm-workspace.yaml ./
COPY backend/prisma prisma
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile
COPY backend/tsconfig.json backend/tsconfig.build.json ./
COPY backend/src src
RUN pnpm exec prisma generate && pnpm build
# Só as dependências de produção; o client do Prisma já gerado é copiado junto.
RUN pnpm prune --prod

FROM node:22-bookworm-slim
ENV NODE_ENV=production
# O engine do Prisma precisa do openssl, que a imagem slim não traz.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /repo/backend/node_modules node_modules
COPY --from=build /repo/backend/dist dist
COPY --from=build /repo/backend/package.json package.json
COPY backend/assets assets
COPY backend/contracts contracts
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]
