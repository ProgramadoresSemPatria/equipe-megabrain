# Web (Next.js). Contexto de build: a raiz do repositório, porque `pnpm build` gera os tipos da API
# a partir de backend/contracts.
#   docker build -f infra/docker/web.Dockerfile --build-arg API_URL=https://<api> -t skillproof-web .
# shortcut: imagem de um estágio só, com as devDependencies, porque o `next start` precisa do
# `next.config.ts` e de `src/`; trocar por `output: standalone` só se o tamanho da imagem pesar.
FROM node:22-bookworm-slim
RUN npm install -g pnpm@12
WORKDIR /repo
COPY backend/contracts backend/contracts
WORKDIR /repo/frontend
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY frontend/ ./
# O `next.config.ts` lê API_URL ao montar os rewrites de /api/*, e o `next build` grava essa
# tabela no build. Por isso API_URL entra como argumento de build, não só como variável de execução.
ARG API_URL
ENV API_URL=$API_URL NODE_ENV=production
RUN pnpm build && chown -R node:node .next
USER node
EXPOSE 3000
CMD ["pnpm", "start"]
