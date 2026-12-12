# syntax=docker/dockerfile:1
# Serviço de IA (FastAPI), sem estado e sem banco. Contexto de build: a raiz do repositório.
#   docker build -f infra/docker/ai.Dockerfile -t skillproof-ai .
FROM python:3.12-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
WORKDIR /app
COPY ai/pyproject.toml ai/uv.lock ./
# O cache do uv fica num cache mount: mudar o lockfile baixa só o que é novo.
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

# Sem o uv nem o cache: só o ambiente virtual e o código.
FROM python:3.12-slim
WORKDIR /app
COPY --from=build /app/.venv .venv
COPY ai/app app
ENV PATH="/app/.venv/bin:$PATH"
USER nobody
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
