"""Compara o OpenAPI gerado pelo FastAPI com o contrato escrito à mão (AD-008).

Cada operação implementada precisa existir no contrato com o mesmo operationId, o mesmo corpo de
pedido e as mesmas respostas (status, media type e schema), e cada operação do contrato precisa
estar implementada. Os dois lados são normalizados antes: `$ref` resolvido, `allOf` achatado e
campos só de documentação ignorados.
"""

from pathlib import Path
from typing import Any

import yaml

CONTRACT_PATH = Path(__file__).resolve().parents[1] / "contracts" / "ai.openapi.yaml"

HTTP_METHODS = ("get", "put", "post", "delete", "options", "head", "patch", "trace")
DOC_ONLY_KEYS = {"title", "description", "examples", "example", "summary"}

Doc = dict[str, Any]


def load_contract() -> Doc:
    with CONTRACT_PATH.open(encoding="utf-8") as f:
        contract: Doc = yaml.safe_load(f)
    return contract


def _resolve(node: Any, doc: Doc) -> Any:
    while isinstance(node, dict) and "$ref" in node:
        target: Any = doc
        for part in node["$ref"].removeprefix("#/").split("/"):
            target = target[part]
        node = target
    return node


def _normalize(schema: Any, doc: Doc) -> Any:
    schema = _resolve(schema, doc)
    if isinstance(schema, list):
        return [_normalize(item, doc) for item in schema]
    if not isinstance(schema, dict):
        return schema
    if "allOf" in schema:
        merged: Doc = {"type": "object", "properties": {}, "required": []}
        for part in (_normalize(p, doc) for p in schema["allOf"]):
            merged["properties"].update(part.get("properties", {}))
            merged["required"] += part.get("required", [])
        merged["required"] = sorted(set(merged["required"]))
        return merged
    normalized: Doc = {}
    for key, value in schema.items():
        if key in DOC_ONLY_KEYS:
            continue
        if key == "properties":
            normalized[key] = {name: _normalize(prop, doc) for name, prop in value.items()}
        elif key == "required":
            normalized[key] = sorted(value)
        else:
            normalized[key] = _normalize(value, doc)
    return normalized


def _content(node: Any, doc: Doc) -> Doc:
    node = _resolve(node, doc) or {}
    return {
        media: _normalize(body.get("schema", {}), doc)
        for media, body in node.get("content", {}).items()
    }


def _diverges(name: str, what: str, generated: Any, expected: Any) -> str:
    return f"{name}: {what} diverge do contrato\n  gerado:   {generated}\n  contrato: {expected}"


def _operation_divergences(
    name: str, generated: Doc, gen_doc: Doc, expected: Doc, doc: Doc
) -> list[str]:
    divergences = []
    if generated.get("operationId") != expected.get("operationId"):
        divergences.append(
            f"{name}: operationId '{generated.get('operationId')}' difere do contrato "
            f"'{expected.get('operationId')}'"
        )
    gen_body = _content(generated.get("requestBody"), gen_doc)
    exp_body = _content(expected.get("requestBody"), doc)
    if gen_body != exp_body:
        divergences.append(_diverges(name, "corpo do pedido", gen_body, exp_body))
    gen_responses = generated.get("responses", {})
    exp_responses = expected.get("responses", {})
    for status in gen_responses:
        if status not in exp_responses:
            divergences.append(f"{name}: resposta {status} não existe no contrato")
            continue
        gen = _content(gen_responses[status], gen_doc)
        exp = _content(exp_responses[status], doc)
        if gen != exp:
            divergences.append(_diverges(name, f"resposta {status}", gen, exp))
    for status in exp_responses:
        if status not in gen_responses:
            divergences.append(f"{name}: resposta {status} do contrato não foi implementada")
    return divergences


def contract_divergences(generated: Doc, contract: Doc) -> list[str]:
    """Lista as divergências nos dois sentidos; vazia quando tudo bate.

    Primeiro as operações implementadas, depois as do contrato que faltam, na ordem do contrato.
    """
    divergences = []
    generated_paths = generated.get("paths", {})
    contract_paths = contract.get("paths", {})
    for path, item in generated_paths.items():
        for method in HTTP_METHODS:
            if method not in item:
                continue
            name = f"{method.upper()} {path}"
            expected = contract_paths.get(path, {}).get(method)
            if expected is None:
                divergences.append(f"{name}: não existe no contrato")
                continue
            divergences += _operation_divergences(name, item[method], generated, expected, contract)
    for path, item in contract_paths.items():
        for method in HTTP_METHODS:
            if method in item and method not in generated_paths.get(path, {}):
                divergences.append(
                    f"{method.upper()} {path}: existe no contrato e não foi implementada"
                )
    return divergences
