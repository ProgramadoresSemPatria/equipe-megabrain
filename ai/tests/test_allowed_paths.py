"""#91: `allowedPaths` com a mesma leitura do `backend` (`posix.matchesGlob` do Node).

Os casos ficam em `ai/contracts/allowed-paths.cases.json`, e o `matches` de cada um veio do Node.
O `backend/src/challenge/domain/submission.spec.ts` confere os mesmos casos.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.allowed_paths import is_allowed

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[1] / "contracts" / "allowed-paths.cases.json").read_text("utf-8")
)["cases"]


@pytest.mark.parametrize("case", CASES, ids=lambda case: f"{case['allowed']} ~ {case['path']}")
def test_cada_caso_de_referencia_tem_a_mesma_resposta_do_backend(case: dict[str, Any]) -> None:
    assert is_allowed(case["path"], [case["allowed"]]) is case["matches"]


def test_os_casos_cobrem_os_padroes_dos_challenge_yaml() -> None:
    allowed = {case["allowed"] for case in CASES}

    assert {"tests/test_mine_*.py", "tests/mine.*.test.ts"} <= allowed
    assert any(case["matches"] for case in CASES)
    assert any(not case["matches"] for case in CASES)


def test_basta_uma_entrada_da_lista_permitir_o_arquivo() -> None:
    allowed = ["src/retriever.py", "tests/test_mine_*.py"]

    assert is_allowed("tests/test_mine_busca.py", allowed)
    assert is_allowed("src/retriever.py", allowed)
    assert not is_allowed("vendor/lib.py", allowed)
    assert not is_allowed("qualquer.py", [])
