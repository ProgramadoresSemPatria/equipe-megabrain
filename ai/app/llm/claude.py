"""Cliente do Claude (T44): implementa `LLMClient` sobre o SDK `anthropic`."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from anthropic import APIConnectionError, APIStatusError, AsyncAnthropic, transform_schema
from anthropic.types import Message
from pydantic import BaseModel, ValidationError

from app.llm.client import LLMRequest, LLMResult, LLMUsage


class LLMUpstreamError(Exception):
    """Falha da chamada ao Claude que o backend trata como erro 502, com retry na fila.

    `code` e `details` seguem o `Problem` do contrato (LLM_REFUSAL, LLM_MAX_TOKENS,
    LLM_INVALID_OUTPUT, LLM_UNAVAILABLE). `usage` é o consumo de uma resposta paga do Claude, que
    o backend soma no teto antes do retry (#98); `None` quando não há consumo conhecido.
    """

    def __init__(
        self,
        message: str,
        *,
        code: str = "LLM_INVALID_OUTPUT",
        details: dict[str, Any] | None = None,
        status_code: int = 502,
        usage: LLMUsage | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.details = details
        self.status_code = status_code
        self.usage = usage


@contextmanager
def known_usage(usage: LLMUsage) -> Iterator[None]:
    """Anexa o consumo de uma chamada já paga às recusas da saída feitas depois dela (#98)."""
    try:
        yield
    except LLMUpstreamError as error:
        if error.usage is None:
            error.usage = usage
        raise


@dataclass(frozen=True)
class Price:
    """US$ por milhão de tokens (equivale a micro-US$ por token)."""

    input: Decimal
    cache_write: Decimal  # cache de 5 minutos, o padrão de `cache_control: ephemeral`
    cache_read: Decimal
    output: Decimal


def _price(input: str, cache_write: str, cache_read: str, output: str) -> Price:
    return Price(Decimal(input), Decimal(cache_write), Decimal(cache_read), Decimal(output))


# Fonte: https://platform.claude.com/docs/en/about-claude/pricing (conferido em 2026-12-09).
# O Haiku 5.5 cobra mais quando o prompt (entrada + leitura + escrita de cache) passa de 100 mil.
LONG_PROMPT_TOKENS = 100_000
PRICES: dict[str, Price] = {
    "claude-haiku-5-5": _price("0.10", "0.125", "0.01", "0.50"),
    "claude-sonnet-5-5": _price("2", "2.50", "0.10", "10"),
}
LONG_PROMPT_PRICES: dict[str, Price] = {
    "claude-haiku-5-5": _price("0.50", "0.625", "0.05", "2.50"),
}


def cost_usd_micros(
    model: str, *, input: int, output: int, cache_read: int, cache_write: int
) -> int:
    prompt_tokens = input + cache_read + cache_write
    table = LONG_PROMPT_PRICES if prompt_tokens > LONG_PROMPT_TOKENS else PRICES
    price = table.get(model) or PRICES.get(model)
    if price is None:
        raise LLMUpstreamError(
            f"sem preço para o modelo {model}: adicione-o em PRICES",
            code="INTERNAL_ERROR",
            status_code=500,
        )
    total = (
        input * price.input
        + cache_write * price.cache_write
        + cache_read * price.cache_read
        + output * price.output
    )
    return round(total)


def _unavailable(error: APIStatusError | APIConnectionError) -> LLMUpstreamError:
    details = {"upstreamStatus": error.status_code} if isinstance(error, APIStatusError) else None
    return LLMUpstreamError(
        f"API da Anthropic indisponível: {error}", code="LLM_UNAVAILABLE", details=details
    )


def _stop_error(stop_reason: str | None, model: str) -> LLMUpstreamError:
    code = {"refusal": "LLM_REFUSAL", "max_tokens": "LLM_MAX_TOKENS"}.get(
        stop_reason or "", "LLM_INVALID_OUTPUT"
    )
    return LLMUpstreamError(
        f"o Claude parou com stop_reason={stop_reason}",
        code=code,
        details={"stopReason": stop_reason, "model": model},
    )


class ClaudeLLM:
    def __init__(self, client: AsyncAnthropic) -> None:
        self._client = client

    async def complete[OutputT: BaseModel](
        self, request: LLMRequest, output_type: type[OutputT]
    ) -> LLMResult[OutputT]:
        try:
            response: Message = await self._client.messages.create(
                model=request.model,
                max_tokens=request.max_tokens,
                system=[{"type": "text", "text": request.system}],
                messages=[
                    {
                        "role": "user",
                        "content": [
                            # O breakpoint cobre `system` + `context`: o prefixo estável.
                            {
                                "type": "text",
                                "text": request.context,
                                "cache_control": {"type": "ephemeral"},
                            },
                            {"type": "text", "text": request.prompt},
                        ],
                    }
                ],
                output_config={
                    "effort": request.effort,
                    "format": {"type": "json_schema", "schema": transform_schema(output_type)},
                },
            )
        except (APIStatusError, APIConnectionError) as error:
            raise _unavailable(error) from error

        # A resposta já foi paga: o consumo é calculado antes de qualquer recusa e vai junto (#98).
        usage = self._usage(request.model, response)
        with known_usage(usage):
            if response.stop_reason != "end_turn":
                raise _stop_error(response.stop_reason, request.model)

            text = next((block.text for block in response.content if block.type == "text"), "")
            try:
                output = output_type.model_validate_json(text)
            except ValidationError as error:
                raise LLMUpstreamError(
                    f"resposta fora do schema: {error}",
                    code="LLM_INVALID_OUTPUT",
                    details={"model": request.model},
                ) from error

        return LLMResult(output=output, usage=usage)

    async def count_tokens(self, *, model: str, system: str, content: str) -> int:
        extra: dict[str, Any] = {"system": [{"type": "text", "text": system}]} if system else {}
        try:
            counted = await self._client.messages.count_tokens(
                model=model, messages=[{"role": "user", "content": content}], **extra
            )
        except (APIStatusError, APIConnectionError) as error:
            raise _unavailable(error) from error
        return counted.input_tokens

    @staticmethod
    def _usage(model: str, response: Message) -> LLMUsage:
        usage = response.usage
        cache_read = usage.cache_read_input_tokens or 0
        cache_write = usage.cache_creation_input_tokens or 0
        return LLMUsage(
            input_tokens=usage.input_tokens,
            output_tokens=usage.output_tokens,
            cache_read_tokens=cache_read,
            cache_write_tokens=cache_write,
            cost_usd_micros=cost_usd_micros(
                model,
                input=usage.input_tokens,
                output=usage.output_tokens,
                cache_read=cache_read,
                cache_write=cache_write,
            ),
            model=model,
        )
