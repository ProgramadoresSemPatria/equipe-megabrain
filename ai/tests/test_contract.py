"""Teste de contrato (T12, AD-008): o OpenAPI do FastAPI contra ai/contracts/ai.openapi.yaml."""

from copy import deepcopy
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel

from app.main import app
from tests.contract import contract_divergences, load_contract

CONTRACT_OPERATIONS = [
    "GET /healthz",
    "POST /v1/review",
    "POST /v1/defense/question",
    "POST /v1/defense/evaluate",
]


def _openapi_of(fake_app: FastAPI) -> dict[str, Any]:
    return fake_app.openapi()


def _missing(*implemented: str) -> list[str]:
    """As operações do contrato que um app falso parcial não implementa, na ordem do contrato."""
    return [
        f"{operation}: existe no contrato e não foi implementada"
        for operation in CONTRACT_OPERATIONS
        if operation not in implemented
    ]


def test_endpoints_implementados_batem_com_o_contrato() -> None:
    assert contract_divergences(app.openapi(), load_contract()) == []


def test_falha_com_endpoint_fora_do_contrato() -> None:
    fake = FastAPI()

    @fake.get("/v1/extra", operation_id="getExtra")
    def extra() -> dict[str, str]:
        return {}

    divergences = contract_divergences(_openapi_of(fake), load_contract())

    assert divergences == ["GET /v1/extra: não existe no contrato", *_missing()]


def test_falha_com_operacao_contratada_ausente() -> None:
    generated = deepcopy(app.openapi())
    del generated["paths"]["/v1/defense/evaluate"]

    divergences = contract_divergences(generated, load_contract())

    assert divergences == ["POST /v1/defense/evaluate: existe no contrato e não foi implementada"]


def test_falha_com_metodo_trocado_no_mesmo_caminho() -> None:
    generated = deepcopy(app.openapi())
    review = generated["paths"]["/v1/review"]
    review["put"] = review.pop("post")

    divergences = contract_divergences(generated, load_contract())

    assert divergences == [
        "PUT /v1/review: não existe no contrato",
        "POST /v1/review: existe no contrato e não foi implementada",
    ]


def test_confere_todos_os_metodos_do_openapi() -> None:
    contract = deepcopy(load_contract())
    contract["paths"]["/healthz"]["head"] = {"operationId": "headHealthz", "responses": {}}
    generated = deepcopy(app.openapi())
    generated["paths"]["/v1/defense/question"]["options"] = {"operationId": "optionsQuestion"}

    divergences = contract_divergences(generated, contract)

    assert divergences == [
        "OPTIONS /v1/defense/question: não existe no contrato",
        "HEAD /healthz: existe no contrato e não foi implementada",
    ]


def test_falha_com_schema_de_resposta_divergente() -> None:
    class WrongHealth(BaseModel):
        state: str

    fake = FastAPI()

    @fake.get("/healthz", operation_id="getHealthz")
    def healthz() -> WrongHealth:
        return WrongHealth(state="ok")

    divergences = contract_divergences(_openapi_of(fake), load_contract())

    assert len(divergences) == 4
    assert divergences[0].startswith("GET /healthz: resposta 200 diverge do contrato")
    assert divergences[1:] == _missing("GET /healthz")


def test_falha_com_operation_id_divergente() -> None:
    fake = FastAPI()

    @fake.get("/healthz", operation_id="healthCheck")
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    divergences = contract_divergences(_openapi_of(fake), load_contract())

    assert "GET /healthz: operationId 'healthCheck' difere do contrato 'getHealthz'" in divergences


def test_falha_com_status_de_resposta_fora_do_contrato() -> None:
    class Health(BaseModel):
        status: str

    fake = FastAPI()

    @fake.get("/healthz", operation_id="getHealthz", responses={503: {"description": "Fora"}})
    def healthz() -> Health:
        return Health(status="ok")

    divergences = contract_divergences(_openapi_of(fake), load_contract())

    assert "GET /healthz: resposta 503 não existe no contrato" in divergences


def test_falha_com_corpo_do_pedido_divergente() -> None:
    class PartialReview(BaseModel):
        track: str

    fake = FastAPI()

    @fake.post("/v1/review", operation_id="reviewCode")
    def review(body: PartialReview) -> dict[str, str]:
        return {}

    divergences = contract_divergences(_openapi_of(fake), load_contract())

    assert any(
        d.startswith("POST /v1/review: corpo do pedido diverge do contrato") for d in divergences
    )
