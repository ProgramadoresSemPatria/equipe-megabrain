"""`allowedPaths` do `challenge.yaml`, lido como o `backend` lê (#91).

O `backend` (`backend/src/challenge/domain/submission.ts`) aceita um arquivo quando alguma entrada
da lista o permite: a entrada terminada em `/` é uma pasta (prefixo); as outras são globs do
`posix.matchesGlob` do Node. Aqui vale a mesma leitura: `*` e `?` não atravessam `/`, `**` como
segmento inteiro atravessa pastas, `[...]` e `{a,b}` funcionam, um curinga no começo do segmento
não casa nome que começa com ponto, e maiúsculas contam. Os casos de referência, com a resposta do
Node, estão em `ai/contracts/allowed-paths.cases.json` e são conferidos pelos dois serviços.

O `fnmatch` não serve: nele o `*` atravessa `/`. O `glob.translate` só existe a partir do 3.13.
"""

import re
from functools import lru_cache

_SEGMENT = r"(?!\.)[^/]+"  # um segmento que não começa com ponto


def is_allowed(path: str, allowed: list[str]) -> bool:
    """Diz se alguma entrada de `allowed` permite `path`, como `isAllowed` do `backend`."""
    return any(
        path.startswith(entry) if entry.endswith("/") else _glob(entry).fullmatch(path) is not None
        for entry in allowed
    )


@lru_cache(maxsize=256)
def _glob(pattern: str) -> re.Pattern[str]:
    return re.compile("|".join(f"(?:{_translate(item)})" for item in _expand_braces(pattern)))


def _expand_braces(pattern: str) -> list[str]:
    """`src/{a,b}.py` vira `src/a.py` e `src/b.py`; chaves sem vírgula ficam como texto."""
    start = pattern.find("{")
    while start != -1:
        depth, parts, last = 0, [], start + 1
        for index in range(start, len(pattern)):
            char = pattern[index]
            if char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    parts.append(pattern[last:index])
                    if len(parts) > 1:
                        head, tail = pattern[:start], pattern[index + 1 :]
                        return [
                            expanded
                            for part in parts
                            for expanded in _expand_braces(head + part + tail)
                        ]
                    break
            elif char == "," and depth == 1:
                parts.append(pattern[last:index])
                last = index + 1
        start = pattern.find("{", start + 1)
    return [pattern]


def _translate(pattern: str) -> str:
    segments = pattern.split("/")
    regex = ""
    for position, segment in enumerate(segments):
        last = position == len(segments) - 1
        if segment == "**":
            # Zero ou mais pastas (sem entrar em pasta com ponto); no fim, o resto do caminho.
            regex += f"(?:{_SEGMENT}(?:/{_SEGMENT})*)?" if last else f"(?:{_SEGMENT}/)*"
            continue
        regex += _translate_segment(segment) + ("" if last else "/")
    return regex


def _translate_segment(segment: str) -> str:
    if segment == "*":
        return _SEGMENT  # `*` sozinho não casa um segmento vazio
    out = "(?!\\.)" if segment[:1] in ("*", "?", "[") else ""
    index = 0
    while index < len(segment):
        char = segment[index]
        if char == "*":
            out += "[^/]*"
        elif char == "?":
            out += "[^/]"
        elif char == "[" and (end := segment.find("]", index + 2)) != -1:
            body = segment[index + 1 : end]
            negate = body[:1] in ("!", "^")
            body = body[1:] if negate else body
            escaped = "".join("-" if c == "-" else re.escape(c) for c in body)
            out += f"[^/{escaped}]" if negate else f"(?!/)[{escaped}]"
            index = end
        else:
            out += re.escape(char)
        index += 1
    return out
