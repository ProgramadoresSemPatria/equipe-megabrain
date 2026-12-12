"""Erros no formato RFC 9457 (`application/problem+json`) com `code`, como no contrato."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.llm.claude import LLMUpstreamError
from app.llm.client import LLMUsage

PROBLEM_JSON = "application/problem+json"
MAX_BODY_BYTES = 2 * 1024 * 1024

# Espelha `components.schemas.Problem` do contrato; o teste de contrato (T12) confere.
PROBLEM_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["type", "title", "status", "code"],
    "properties": {
        "type": {"type": "string", "format": "uri-reference", "default": "about:blank"},
        "title": {"type": "string"},
        "status": {"type": "integer", "minimum": 400, "maximum": 599},
        "detail": {"type": "string"},
        "code": {
            "type": "string",
            "enum": [
                "VALIDATION_FAILED",
                "PAYLOAD_TOO_LARGE",
                "INTERNAL_ERROR",
                "LLM_REFUSAL",
                "LLM_INVALID_OUTPUT",
                "LLM_MAX_TOKENS",
                "LLM_UNAVAILABLE",
            ],
        },
        "details": {"type": "object", "additionalProperties": True},
        "usage": {"$ref": "#/components/schemas/Usage"},
    },
}


def problem_response(description: str) -> dict[str, Any]:
    return {"description": description, "content": {PROBLEM_JSON: {"schema": PROBLEM_SCHEMA}}}


# Respostas de erro que toda rota do ai declara (o contrato as lista em cada operação).
ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    413: problem_response("Corpo acima de 2 MB"),
    422: problem_response("Corpo inválido"),
    500: problem_response("Erro inesperado no ai"),
    502: problem_response("Falha do Claude ou saída inválida"),
}

TITLES = {
    "VALIDATION_FAILED": "Invalid request body",
    "PAYLOAD_TOO_LARGE": "Request body too large",
    "INTERNAL_ERROR": "Internal error",
    "LLM_REFUSAL": "Model refused to answer",
    "LLM_INVALID_OUTPUT": "Model output failed schema validation",
    "LLM_MAX_TOKENS": "Model output truncated",
    "LLM_UNAVAILABLE": "Anthropic API unavailable",
}


class ApiError(Exception):
    def __init__(self, status: int, code: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
        self.details = details


def problem(
    status: int,
    code: str,
    details: dict[str, Any] | None = None,
    usage: LLMUsage | None = None,
) -> Response:
    body: dict[str, Any] = {
        "type": "about:blank",
        "title": TITLES[code],
        "status": status,
        "code": code,
    }
    if details is not None:
        body["details"] = details
    if usage is not None:  # consumo de uma resposta paga do Claude (#98)
        body["usage"] = {
            "inputTokens": usage.input_tokens,
            "outputTokens": usage.output_tokens,
            "cacheReadTokens": usage.cache_read_tokens,
            "cacheWriteTokens": usage.cache_write_tokens,
            "costUsdMicros": usage.cost_usd_micros,
            "model": usage.model,
        }
    return JSONResponse(body, status_code=status, media_type=PROBLEM_JSON)


FIELD_CODES = {
    "missing": "REQUIRED",
    "too_short": "MIN_ITEMS",
    "too_long": "MAX_ITEMS",
    "greater_than_equal": "TOO_SMALL",
    "less_than_equal": "TOO_LARGE",
}


def _field_error(error: Any) -> dict[str, str]:
    location = [str(part) for part in error["loc"] if part != "body"]
    return {"field": ".".join(location), "code": FIELD_CODES.get(error["type"], "INVALID")}


class BodySizeLimit:
    """Recusa com 413 o corpo acima de `MAX_BODY_BYTES`, declarado ou recebido (#58).

    O `Content-Length` acima do limite é recusado sem ler o corpo. Sem ele, em partes ou com um
    valor falso, o corpo é lido e contado aqui: ao passar do limite, a leitura para e a rota nunca
    roda. Até o limite, o corpo lido é entregue à rota, que o guardaria inteiro de todo modo.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        declared = Headers(scope=scope).get("content-length")
        if declared and declared.isdigit() and int(declared) > MAX_BODY_BYTES:
            await self._too_large(scope, receive, send)
            return

        body = bytearray()
        more_body = True
        while more_body:
            message = await receive()
            if message["type"] != "http.request":  # o cliente desconectou
                return
            body += message.get("body", b"")
            if len(body) > MAX_BODY_BYTES:
                await self._too_large(scope, receive, send)
                return
            more_body = message.get("more_body", False)

        delivered = False

        async def replay() -> Message:
            nonlocal delivered
            if delivered:
                return await receive()
            delivered = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, send)

    @staticmethod
    async def _too_large(scope: Scope, receive: Receive, send: Send) -> None:
        response = problem(413, "PAYLOAD_TOO_LARGE", {"maxBytes": MAX_BODY_BYTES})
        await response(scope, receive, send)


def install_error_handlers(app: FastAPI) -> None:
    app.add_middleware(BodySizeLimit)

    @app.exception_handler(RequestValidationError)
    async def on_validation_error(_: Request, error: RequestValidationError) -> Response:
        fields = [_field_error(e) for e in error.errors()]
        return problem(422, "VALIDATION_FAILED", {"fields": fields})

    @app.exception_handler(ApiError)
    async def on_api_error(_: Request, error: ApiError) -> Response:
        return problem(error.status, error.code, error.details)

    @app.exception_handler(LLMUpstreamError)
    async def on_llm_error(_: Request, error: LLMUpstreamError) -> Response:
        return problem(error.status_code, error.code, error.details, error.usage)

    @app.exception_handler(Exception)
    async def on_unexpected_error(_: Request, __: Exception) -> Response:
        return problem(500, "INTERNAL_ERROR")
