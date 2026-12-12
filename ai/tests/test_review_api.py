"""T45: `POST /v1/review` pela API HTTP, com erros no formato do contrato (RFC 9457)."""

from collections.abc import Iterator
from copy import deepcopy
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_llm
from app.llm.claude import LLMUpstreamError
from app.llm.client import LLMUsage
from app.llm.fake import FakeLLM
from app.main import app
from tests.contract import load_contract

EXAMPLES = load_contract()["components"]["examples"]
REQUEST_EXAMPLE: dict[str, Any] = EXAMPLES["review-request"]["value"]
RESPONSE_EXAMPLE: dict[str, Any] = EXAMPLES["review-response"]["value"]
PROBLEM_JSON = "application/problem+json"
USAGE = LLMUsage(
    input_tokens=18450,
    output_tokens=1320,
    cache_read_tokens=0,
    cache_write_tokens=16200,
    cost_usd_micros=9800,
    model="claude-haiku-5-5",
)


def usage_json(usage: LLMUsage) -> dict[str, Any]:
    return {
        "inputTokens": usage.input_tokens,
        "outputTokens": usage.output_tokens,
        "cacheReadTokens": usage.cache_read_tokens,
        "cacheWriteTokens": usage.cache_write_tokens,
        "costUsdMicros": usage.cost_usd_micros,
        "model": usage.model,
    }


def model_output() -> dict[str, Any]:
    output = deepcopy(RESPONSE_EXAMPLE)
    for criterion in output["criteria"]:
        del criterion["maxScore"]
    for key in ("score", "omittedFiles", "usage"):
        del output[key]
    output["criteria"] = {criterion.pop("id"): criterion for criterion in output["criteria"]}
    return output


@pytest.fixture(autouse=True)
def review_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("REVIEW_MODEL", "claude-haiku-5-5")


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield TestClient(app, raise_server_exceptions=False)
    app.dependency_overrides.clear()


def use_llm(llm: FakeLLM) -> None:
    app.dependency_overrides[get_llm] = lambda: llm


def test_200_devolve_a_resposta_do_contrato_em_camel_case(client: TestClient) -> None:
    use_llm(FakeLLM([model_output()], usage=USAGE))

    response = client.post("/v1/review", json=REQUEST_EXAMPLE)

    assert response.status_code == 200
    assert response.json() == RESPONSE_EXAMPLE


def test_o_modelo_vem_da_variavel_de_ambiente_review_model(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("REVIEW_MODEL", "claude-sonnet-5-5")
    llm = FakeLLM([model_output()], usage=USAGE)
    use_llm(llm)

    client.post("/v1/review", json=REQUEST_EXAMPLE)

    assert llm.calls[0].request.model == "claude-sonnet-5-5"


def test_422_segue_o_formato_problem_json_do_contrato(client: TestClient) -> None:
    use_llm(FakeLLM([]))
    body = {**REQUEST_EXAMPLE, "files": []}

    response = client.post("/v1/review", json=body)

    assert response.status_code == 422
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json() == {
        "type": "about:blank",
        "title": "Invalid request body",
        "status": 422,
        "code": "VALIDATION_FAILED",
        "details": {"fields": [{"field": "files", "code": "MIN_ITEMS"}]},
    }


def test_413_para_corpo_acima_de_2_mb(client: TestClient) -> None:
    use_llm(FakeLLM([]))
    body = {**REQUEST_EXAMPLE, "statement": "x" * (2 * 1024 * 1024 + 1)}

    response = client.post("/v1/review", json=body)

    assert response.status_code == 413
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json() == {
        "type": "about:blank",
        "title": "Request body too large",
        "status": 413,
        "code": "PAYLOAD_TOO_LARGE",
        "details": {"maxBytes": 2097152},
    }


@pytest.mark.parametrize(
    ("error", "code", "details"),
    [
        (
            LLMUpstreamError("recusa", code="LLM_REFUSAL", details={"stopReason": "refusal"}),
            "LLM_REFUSAL",
            {"stopReason": "refusal"},
        ),
        (
            LLMUpstreamError(
                "truncou", code="LLM_MAX_TOKENS", details={"stopReason": "max_tokens"}
            ),
            "LLM_MAX_TOKENS",
            {"stopReason": "max_tokens"},
        ),
        (
            LLMUpstreamError("fora", code="LLM_UNAVAILABLE", details={"upstreamStatus": 529}),
            "LLM_UNAVAILABLE",
            {"upstreamStatus": 529},
        ),
    ],
)
def test_502_leva_o_codigo_da_falha_do_claude(
    client: TestClient, error: LLMUpstreamError, code: str, details: dict[str, Any]
) -> None:
    use_llm(FakeLLM([error]))

    response = client.post("/v1/review", json=REQUEST_EXAMPLE)

    assert response.status_code == 502
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    body = response.json()
    assert body["status"] == 502
    assert body["code"] == code
    assert body["details"] == details
    assert "usage" not in body  # sem consumo conhecido, o campo não vem (#98)


@pytest.mark.parametrize("code", ["LLM_REFUSAL", "LLM_MAX_TOKENS", "LLM_INVALID_OUTPUT"])
def test_502_com_resposta_paga_leva_o_consumo_conhecido(client: TestClient, code: str) -> None:
    use_llm(FakeLLM([LLMUpstreamError("paga", code=code, usage=USAGE)]))

    response = client.post("/v1/review", json=REQUEST_EXAMPLE)

    assert response.status_code == 502
    assert response.json()["code"] == code
    assert response.json()["usage"] == usage_json(USAGE)


def test_502_para_saida_invalida_do_modelo(client: TestClient) -> None:
    broken = model_output()
    broken["criteria"]["CORRECTNESS"]["citations"] = [
        {"path": "src/inexistente.py", "startLine": 1, "endLine": 1}
    ]
    use_llm(FakeLLM([broken], usage=USAGE))

    response = client.post("/v1/review", json=REQUEST_EXAMPLE)

    assert response.status_code == 502
    assert response.json()["code"] == "LLM_INVALID_OUTPUT"
    assert response.json()["usage"] == usage_json(USAGE)  # a chamada recusada foi paga (#98)


def test_500_internal_error_em_problem_json(client: TestClient) -> None:
    use_llm(FakeLLM([RuntimeError("bug")]))

    response = client.post("/v1/review", json=REQUEST_EXAMPLE)

    assert response.status_code == 500
    assert response.headers["content-type"].startswith(PROBLEM_JSON)
    assert response.json() == {
        "type": "about:blank",
        "title": "Internal error",
        "status": 500,
        "code": "INTERNAL_ERROR",
    }
