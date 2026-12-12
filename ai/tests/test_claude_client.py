"""T44: cliente do Claude, com o SDK simulado. Nenhum teste chama a API real."""

from types import SimpleNamespace
from typing import Any

import httpx2
import pytest
from anthropic import APIConnectionError, APIStatusError, transform_schema
from anthropic.types import Message, TextBlock, Usage
from pydantic import BaseModel, Field

from app.llm.claude import ClaudeLLM, LLMUpstreamError
from app.llm.client import LLMRequest, LLMUsage


class Verdict(BaseModel):
    score: int = Field(ge=0, le=40)
    summary: str


class FakeMessages:
    def __init__(self, response: Message, error: Exception | None = None, counted: int = 0) -> None:
        self._response = response
        self._error = error
        self._counted = counted
        self.calls: list[dict[str, Any]] = []
        self.count_calls: list[dict[str, Any]] = []

    async def create(self, **kwargs: Any) -> Message:
        self.calls.append(kwargs)
        if self._error:
            raise self._error
        return self._response

    async def count_tokens(self, **kwargs: Any) -> Any:
        self.count_calls.append(kwargs)
        if self._error:
            raise self._error
        return SimpleNamespace(input_tokens=self._counted)


class FakeAnthropic:
    def __init__(self, response: Message, error: Exception | None = None, counted: int = 0) -> None:
        self.messages = FakeMessages(response, error, counted)


def message(
    text: str = '{"score": 31, "summary": "ok"}',
    *,
    stop_reason: str = "end_turn",
    model: str = "claude-haiku-5-5",
    input_tokens: int = 10,
    output_tokens: int = 5,
    cache_read: int = 0,
    cache_write: int = 0,
) -> Message:
    return Message.model_construct(
        id="msg_1",
        type="message",
        role="assistant",
        model=model,
        content=[TextBlock(type="text", text=text, citations=None)],
        stop_reason=stop_reason,
        stop_sequence=None,
        usage=Usage(
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            cache_read_input_tokens=cache_read,
            cache_creation_input_tokens=cache_write,
        ),
    )


def request(model: str = "claude-haiku-5-5") -> LLMRequest:
    return LLMRequest(
        model=model,
        system="Você é o revisor.",
        context="<codigo>def f(): ...</codigo>",
        prompt="Revise o código.",
        effort="high",
        max_tokens=4000,
    )


async def test_envia_o_schema_do_pydantic_e_o_modelo_do_pedido() -> None:
    sdk = FakeAnthropic(message())
    await ClaudeLLM(sdk).complete(request(model="claude-sonnet-5-5"), Verdict)  # type: ignore[arg-type]

    sent = sdk.messages.calls[0]
    assert sent["model"] == "claude-sonnet-5-5"
    assert sent["max_tokens"] == 4000
    assert sent["output_config"]["effort"] == "high"
    assert sent["output_config"]["format"] == {
        "type": "json_schema",
        "schema": transform_schema(Verdict),
    }
    assert sent["output_config"]["format"]["schema"]["additionalProperties"] is False


async def test_cache_control_fica_no_prefixo_estavel_e_nao_no_prompt() -> None:
    sdk = FakeAnthropic(message())
    await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    sent = sdk.messages.calls[0]
    assert sent["system"] == [{"type": "text", "text": "Você é o revisor."}]
    context_block, prompt_block = sent["messages"][0]["content"]
    assert sent["messages"][0]["role"] == "user"
    assert context_block == {
        "type": "text",
        "text": "<codigo>def f(): ...</codigo>",
        "cache_control": {"type": "ephemeral"},
    }
    assert prompt_block == {"type": "text", "text": "Revise o código."}


async def test_devolve_a_saida_validada_e_o_consumo() -> None:
    sdk = FakeAnthropic(
        message(input_tokens=1000, output_tokens=500, cache_read=2000, cache_write=4000)
    )
    result = await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert result.output == Verdict(score=31, summary="ok")
    assert result.usage.input_tokens == 1000
    assert result.usage.output_tokens == 500
    assert result.usage.cache_read_tokens == 2000
    assert result.usage.cache_write_tokens == 4000
    assert result.usage.model == "claude-haiku-5-5"


async def test_custo_do_haiku_ate_100_mil_tokens_de_prompt() -> None:
    # US$/MTok = micro-US$/token: 1000*0,10 + 2000*0,01 + 4000*0,125 + 500*0,50
    sdk = FakeAnthropic(
        message(input_tokens=1000, output_tokens=500, cache_read=2000, cache_write=4000)
    )
    result = await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert result.usage.cost_usd_micros == 870


async def test_custo_do_haiku_acima_de_100_mil_tokens_de_prompt() -> None:
    # O prompt conta entrada, leitura e escrita de cache: 50 mil + 60 mil = 110 mil.
    # 50000*0,50 + 60000*0,05 + 1000*2,50
    sdk = FakeAnthropic(message(input_tokens=50_000, output_tokens=1000, cache_read=60_000))
    result = await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert result.usage.cost_usd_micros == 30_500


async def test_custo_do_sonnet_usa_a_tabela_do_proprio_modelo() -> None:
    # 1000*2 + 1000*0,10 + 1000*2,50 + 1000*10
    sdk = FakeAnthropic(
        message(
            model="claude-sonnet-5-5",
            input_tokens=1000,
            output_tokens=1000,
            cache_read=1000,
            cache_write=1000,
        )
    )
    result = await ClaudeLLM(sdk).complete(request("claude-sonnet-5-5"), Verdict)  # type: ignore[arg-type]

    assert result.usage.cost_usd_micros == 14_600


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
async def test_stop_reason_diferente_de_end_turn_vira_erro_502(stop_reason: str) -> None:
    sdk = FakeAnthropic(message(text="", stop_reason=stop_reason))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.status_code == 502
    assert stop_reason in str(error.value)


async def test_resposta_fora_do_schema_vira_erro_502() -> None:
    sdk = FakeAnthropic(message(text='{"score": 99, "summary": "ok"}'))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.status_code == 502


async def test_modelo_sem_preco_na_tabela_e_erro_e_nunca_custo_zero() -> None:
    sdk = FakeAnthropic(message(model="claude-desconhecido"))

    with pytest.raises(LLMUpstreamError, match="claude-desconhecido"):
        await ClaudeLLM(sdk).complete(request("claude-desconhecido"), Verdict)  # type: ignore[arg-type]


# --- códigos e detalhes do `Problem` do contrato (consumidos pelo handler 502 do T45)


@pytest.mark.parametrize(
    ("stop_reason", "code"), [("refusal", "LLM_REFUSAL"), ("max_tokens", "LLM_MAX_TOKENS")]
)
async def test_o_erro_de_stop_reason_leva_o_codigo_e_os_detalhes_do_contrato(
    stop_reason: str, code: str
) -> None:
    sdk = FakeAnthropic(message(text="", stop_reason=stop_reason))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.code == code
    assert error.value.details == {"stopReason": stop_reason, "model": "claude-haiku-5-5"}


async def test_resposta_fora_do_schema_leva_o_codigo_llm_invalid_output() -> None:
    sdk = FakeAnthropic(message(text='{"score": 99, "summary": "ok"}'))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.code == "LLM_INVALID_OUTPUT"


# --- consumo conhecido nos erros (#98): a resposta paga leva o `usage` para o backend


KNOWN_USAGE = LLMUsage(
    input_tokens=1000,
    output_tokens=500,
    cache_read_tokens=2000,
    cache_write_tokens=4000,
    cost_usd_micros=870,
    model="claude-haiku-5-5",
)


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens", "pause_turn"])
async def test_erro_de_stop_reason_leva_o_consumo_informado_pelo_provedor(stop_reason: str) -> None:
    sdk = FakeAnthropic(
        message(
            text="",
            stop_reason=stop_reason,
            input_tokens=1000,
            output_tokens=500,
            cache_read=2000,
            cache_write=4000,
        )
    )

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.usage == KNOWN_USAGE


async def test_resposta_fora_do_schema_leva_o_consumo_informado_pelo_provedor() -> None:
    sdk = FakeAnthropic(
        message(
            text='{"score": 99, "summary": "ok"}',
            input_tokens=1000,
            output_tokens=500,
            cache_read=2000,
            cache_write=4000,
        )
    )

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.code == "LLM_INVALID_OUTPUT"
    assert error.value.usage == KNOWN_USAGE


async def test_api_fora_do_ar_nao_tem_consumo_conhecido() -> None:
    response = httpx2.Response(529, request=httpx2.Request("POST", "https://api.anthropic.com"))
    sdk = FakeAnthropic(message(), error=APIStatusError("overloaded", response=response, body=None))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.usage is None


async def test_api_da_anthropic_fora_do_ar_vira_502_llm_unavailable_com_o_status() -> None:
    response = httpx2.Response(529, request=httpx2.Request("POST", "https://api.anthropic.com"))
    sdk = FakeAnthropic(message(), error=APIStatusError("overloaded", response=response, body=None))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.status_code == 502
    assert error.value.code == "LLM_UNAVAILABLE"
    assert error.value.details == {"upstreamStatus": 529}


async def test_falha_de_conexao_vira_502_llm_unavailable_sem_status() -> None:
    connection = APIConnectionError(request=httpx2.Request("POST", "https://api.anthropic.com"))
    sdk = FakeAnthropic(message(), error=connection)

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).complete(request(), Verdict)  # type: ignore[arg-type]

    assert error.value.code == "LLM_UNAVAILABLE"
    assert error.value.details is None


async def test_count_tokens_conta_o_pedido_e_devolve_os_tokens_de_entrada() -> None:
    sdk = FakeAnthropic(message(), counted=12_345)

    counted = await ClaudeLLM(sdk).count_tokens(  # type: ignore[arg-type]
        model="claude-haiku-5-5", system="Instruções.", content="Conteúdo."
    )

    assert counted == 12_345
    assert sdk.messages.count_calls == [
        {
            "model": "claude-haiku-5-5",
            "system": [{"type": "text", "text": "Instruções."}],
            "messages": [{"role": "user", "content": "Conteúdo."}],
        }
    ]


async def test_count_tokens_sem_system_nao_envia_o_campo() -> None:
    sdk = FakeAnthropic(message(), counted=7)

    await ClaudeLLM(sdk).count_tokens(model="claude-haiku-5-5", system="", content="Só isto.")  # type: ignore[arg-type]

    assert "system" not in sdk.messages.count_calls[0]


async def test_count_tokens_com_a_api_fora_do_ar_vira_llm_unavailable() -> None:
    response = httpx2.Response(503, request=httpx2.Request("POST", "https://api.anthropic.com"))
    sdk = FakeAnthropic(message(), error=APIStatusError("down", response=response, body=None))

    with pytest.raises(LLMUpstreamError) as error:
        await ClaudeLLM(sdk).count_tokens(model="claude-haiku-5-5", system="", content="x")  # type: ignore[arg-type]

    assert error.value.code == "LLM_UNAVAILABLE"
    assert error.value.details == {"upstreamStatus": 503}
