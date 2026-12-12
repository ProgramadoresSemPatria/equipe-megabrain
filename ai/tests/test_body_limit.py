"""#58: o limite de 2 MiB vale para o corpo recebido, não só para o `Content-Length` declarado."""

import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_llm
from app.errors import MAX_BODY_BYTES, BodySizeLimit
from app.llm.fake import FakeLLM
from app.main import app
from tests.contract import load_contract

CHUNK = 256 * 1024
EXPECTED_413 = load_contract()["components"]["responses"]["PayloadTooLarge"]["content"][
    "application/problem+json"
]["examples"]["corpo-grande"]["value"]


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield TestClient(app, raise_server_exceptions=False)
    app.dependency_overrides.clear()


def test_envio_em_partes_sem_content_length_acima_de_2_mib_recebe_413(
    client: TestClient,
) -> None:
    llm = FakeLLM([])
    app.dependency_overrides[get_llm] = lambda: llm

    def chunks() -> Iterator[bytes]:
        for _ in range(MAX_BODY_BYTES // CHUNK + 2):
            yield b"x" * CHUNK

    response = client.post(
        "/v1/review", content=chunks(), headers={"content-type": "application/json"}
    )

    assert response.status_code == 413
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json() == EXPECTED_413
    assert llm.calls == []


# ------------------------------------------------- direto no middleware ASGI


class Recorder:
    """App ASGI de dentro: guarda o corpo que recebeu e responde 200."""

    def __init__(self) -> None:
        self.called = False
        self.body = b""

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        self.called = True
        while True:
            message = await receive()
            self.body += message.get("body", b"")
            if not message.get("more_body", False):
                break
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})


async def call(
    body_parts: list[bytes], headers: list[tuple[bytes, bytes]] | None = None
) -> tuple[Recorder, list[dict[str, Any]], int]:
    """Roda o `BodySizeLimit`; devolve o app de dentro, as mensagens enviadas e as partes lidas."""
    inner = Recorder()
    sent: list[dict[str, Any]] = []
    read = 0

    async def receive() -> dict[str, Any]:
        nonlocal read
        read += 1
        if read > len(body_parts):
            return {"type": "http.disconnect"}
        return {
            "type": "http.request",
            "body": body_parts[read - 1],
            "more_body": read < len(body_parts),
        }

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    scope = {"type": "http", "method": "POST", "path": "/v1/review", "headers": headers or []}
    await BodySizeLimit(inner)(scope, receive, send)
    return inner, sent, read


def status_and_json(sent: list[dict[str, Any]]) -> tuple[int, Any]:
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return sent[0]["status"], json.loads(body) if sent[0]["status"] == 413 else body


async def test_para_de_ler_logo_depois_de_passar_do_limite() -> None:
    parts = [b"x" * CHUNK] * 40  # 10 MiB em 40 partes

    inner, sent, read = await call(parts)

    assert read == MAX_BODY_BYTES // CHUNK + 1
    assert not inner.called
    assert status_and_json(sent) == (413, EXPECTED_413)


async def test_content_length_falso_e_pequeno_nao_libera_corpo_grande() -> None:
    parts = [b"x" * CHUNK] * 12  # 3 MiB declarados como 10 bytes

    inner, sent, _ = await call(parts, headers=[(b"content-length", b"10")])

    assert not inner.called
    assert status_and_json(sent) == (413, EXPECTED_413)


async def test_corpo_de_exatamente_2_mib_chega_inteiro_na_rota() -> None:
    parts = [b"x" * CHUNK] * (MAX_BODY_BYTES // CHUNK)

    inner, sent, _ = await call(parts)

    assert inner.called
    assert inner.body == b"x" * MAX_BODY_BYTES
    assert sent[0]["status"] == 200


async def test_content_length_acima_do_limite_recebe_413_sem_ler_o_corpo() -> None:
    declared = str(MAX_BODY_BYTES + 1).encode()

    inner, sent, read = await call([b"{}"], headers=[(b"content-length", declared)])

    assert read == 0
    assert not inner.called
    assert status_and_json(sent) == (413, EXPECTED_413)
