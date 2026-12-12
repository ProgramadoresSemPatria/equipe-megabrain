# Templates do code challenge

Cada pasta `templates/<trilha>/` é publicada como o repositório-template da
trilha (AD-009).

## Publicação

```bash
templates/publish.sh ai-engineer   # e full-stack, data-engineer
```

O script publica os arquivos versionados da pasta no `HEAD` em
`<dono>/skillproof-template-<trilha>`, público e marcado como template, com um commit só que
cita o SHA do monorepo. O dono padrão é a conta logada no `gh`; passe outro como segundo
argumento. Publicar de novo substitui o template; os repositórios de candidatos já criados não
mudam. Os templates de hoje:

| Trilha | Repositório-template |
|---|---|
| AI Engineer | `matheuscostabeber/skillproof-template-ai-engineer` |
| Full Stack | `matheuscostabeber/skillproof-template-full-stack` |
| Data Engineer | `matheuscostabeber/skillproof-template-data-engineer` |

## Soluções de referência

As soluções de referência e os testes do grader contra elas (`grader/unit/test_blackbox.py`, que
também trazem soluções parciais de cada etapa) ficam no repositório privado
`ProgramadoresSemPatria/repo-privado-matheus`: este repositório é público. Para conferir o
grader, copie-os de lá; os destinos, `templates/_solutions/<trilha>/` e
`templates/<trilha>/grader/unit/test_blackbox.py`, estão no `.gitignore`:

```bash
../repo-privado-matheus/instalar-solucoes.sh .
```

Sem eles, `uv run pytest` em `grader/` roda só os testes do gerador de dados.

## `ai-engineer`

### Interface que o grader testa (HTTP, porta 8000)

| Rota | Pedido | Resposta |
|---|---|---|
| `GET /health` | | `{"status":"ok"}` |
| `POST /index` | `{"documents":[{"id","text"}]}` (lista vazia limpa o índice) | `{"indexed":n}` |
| `POST /retrieve` | `{"query"}` | `{"chunks":[{"id","text","score"}]}` |
| `POST /answer` | `{"question"}` | campos da variante e `refused` |

Uma etapa não implementada responde 501 `{"error":"NOT_IMPLEMENTED"}`.

O modelo falso é servido pelo grader: com `LLM_URL`, o app envia
`POST {LLM_URL}/complete` com `{"prompt","maxTokens"}` e lê `{"text"}`. Assim o
grader controla as saídas inválidas e conta as chamadas.

### Dados do grader (CHAL-12)

`grader/datagen.py` gera, com `generate(seed, run_id)`, os documentos, as perguntas com o
documento esperado e as perguntas fora do assunto. A mesma seed e o mesmo run id dão os
mesmos dados. Com o embedding do template, o documento certo vem em primeiro e as perguntas
fora do assunto não se parecem com nenhum. Quem mudar `DIMENSIONS` ou a tokenização em
`src/embeddings.py` precisa mudar o `datagen.py` junto: os testes em `grader/unit/` acusam.

### Testes caixa-preta (CHAL-07, CHAL-12)

`grader/tests/step1` a `step3` falam com o app só por HTTP e servem o modelo falso.
Os testes de uma etapa não dependem das seguintes: quem está na etapa 2 passa sem a 3.
Rodar, com o app no ar e com `LLM_URL` apontando para o grader:

```bash
cd templates/ai-engineer/grader && APP_URL=http://127.0.0.1:8000 uv run pytest tests
```

| Variável | Padrão |
|---|---|
| `APP_URL` | `http://127.0.0.1:8000` |
| `GRADER_LLM_HOST`, `GRADER_LLM_PORT` | `0.0.0.0`, `9000` |
| `SKILLPROOF_CONFIG` | `../skillproof.config.json` |
| `RESULTS_PATH` | `skillproof-results.json` |
| `GITHUB_RUN_ID`, `GITHUB_SHA` | `local` |

O resultado traz as 3 etapas, e um teste que não chega a rodar conta como reprovado:

```json
{"seed": "…", "runId": "…", "sha": "…", "steps": [
  {"step": 1, "passed": 6, "total": 6,
   "tests": [{"name": "test_retrieves_top_k", "passed": true, "durationMs": 48}]}
]}
```

`uv run pytest` em `grader/` testa o próprio grader contra a referência, os stubs, as
etapas parciais e uma resposta fixa.

As variantes ficam dentro dos limites do schema (`topK` 2 a 7, `minScore` 0,1 a 0,3,
`maxAttempts` 2 a 5): fora deles os dados gerados não garantem que uma solução correta passe.

### Correção (CHAL-11, CHAL-12)

`.github/workflows/grade.yml` roda a cada push na `main` do repositório do candidato:
constrói a imagem do app (`Dockerfile.app`) e a do grader (`grader/Dockerfile.grader`),
liga as duas numa rede sem internet e publica o artefato `skillproof-results`, com ou sem
teste reprovado. Só o container do grader monta a pasta do resultado.

O workflow não usa `concurrency`: a API recusa run cancelado, e cada SHA precisa do seu.

### O que a plataforma grava ao criar o repositório (CHAL-03)

- `skillproof.config.json`, válido contra `skillproof.config.schema.json`.
- `STEPS.md` com os marcadores trocados: `{{variant}}`, `{{seed}}`, `{{topK}}`,
  `{{minScore}}`, `{{answerField}}`, `{{citationsField}}`, `{{maxAttempts}}` e
  `{{refusalMessage}}`.

## `full-stack`

API de reservas de salas em TypeScript, rodada pelo Node 24 removendo os tipos (sem build
nem framework). `src/server.ts`, `src/config.ts`, `src/errors.ts`, `src/store.ts` e
`src/types.ts` são protegidos; o candidato implementa `src/validation.ts`,
`src/reservations.ts`, `src/conflicts.ts` e `src/idempotency.ts`.

### Interface que o grader testa (HTTP, porta 8000)

| Rota | Pedido | Resposta |
|---|---|---|
| `GET /health` | | `{"status":"ok"}` |
| `POST /reset` | `{"rooms":[{"id","name"}]}` | `{"rooms":n}`; apaga reservas e chaves |
| `POST /reservations` | `{"roomId","guest","start","end"}`, header `Idempotency-Key` opcional | `201` com a reserva (`id`, os 4 campos, datas ISO em UTC) |
| `GET /reservations` | `?roomId=` opcional | `{"reservations":[...]}` por `start` |
| `DELETE /reservations/:id` | | `204` |

Erros saem como `{"error": código, ...detalhes}`: `400 VALIDATION_ERROR` com `field`,
`404 ROOM_NOT_FOUND`, `409 RESERVATION_CONFLICT` com `conflictId`, `404 NOT_FOUND` e
`422 IDEMPOTENCY_KEY_REUSED`. Uma etapa não implementada responde 501
`{"error":"NOT_IMPLEMENTED"}`.

### Dados e testes (CHAL-07, CHAL-12)

`grader/datagen.py` gera, com `generate(seed, run_id)`, as salas, as pessoas e o dia da
execução. `grader/tests/step1` a `step3` (8, 5 e 5 testes) falam com o app só por HTTP e
gravam o `skillproof-results.json` no mesmo formato da trilha AI Engineer. Os testes de uma
etapa não dependem das seguintes. Rodar, com o app no ar:

```bash
cd templates/full-stack/grader && APP_URL=http://127.0.0.1:8000 uv run pytest tests
```

`uv run pytest` em `grader/` testa o próprio grader com o Node do PATH (22.6 ou mais novo)
contra a referência (`templates/_solutions/full-stack/`, ver "Soluções de referência"), os stubs, as etapas parciais, uma
resposta fixa e os limites das variantes.

As variantes ficam dentro dos limites do schema (`slotMinutes` 15 ou 30,
`maxDurationMinutes` 120, 180 ou 240, `openHour` 6 a 10, `closeHour` 17 a 22,
`bufferMinutes` 0, 15, 30 ou 60): os testes montam horários a partir desses valores e
supõem esses limites.

### Correção

O `.github/workflows/grade.yml` é o da trilha AI Engineer, sem o `LLM_URL`.

### O que a plataforma grava ao criar o repositório (CHAL-03)

- `skillproof.config.json`, válido contra `skillproof.config.schema.json`.
- `STEPS.md` com os marcadores trocados: `{{variant}}`, `{{seed}}`, `{{slotMinutes}}`,
  `{{maxDurationMinutes}}`, `{{openHour}}`, `{{closeHour}}` e `{{bufferMinutes}}`.

## `data-engineer`

ETL de CSVs de pedidos para DuckDB, em Python. Não há servidor: o código do candidato roda como
linha de comando, `python -m src.cli --input <lote> --db <arquivo>`, uma vez por lote.
`src/cli.py`, `src/config.py`, `src/models.py` e `src/schema.sql` são protegidos; o candidato
implementa `src/parse.py`, `src/quality.py`, `src/merge.py` e `src/pipeline.py`.

### Interface que o grader testa (o banco)

`src/cli.py` cria as tabelas de `src/schema.sql` e roda `run()` numa transação: saída 0 quando
deu certo, 3 com etapa não implementada e 1 em outro erro.

| Tabela | Chave | Etapa |
|---|---|---|
| `orders` (`order_id`, `customer_id`, `order_date`, `amount`, `status`, `updated_at`) | `order_id` | 1 |
| `rejected_rows` (`source_file`, `line_number`, `reason`, `raw`) | arquivo e linha | 2 |
| `load_report` (`source_file`, `rows_read`, `rows_loaded`, `rows_rejected`) | arquivo | 2 |

Motivos de recusa, nesta ordem: `MISSING_FIELD`, `INVALID_DATE`, `INVALID_AMOUNT` e
`UNKNOWN_STATUS`.

### Dados e testes (CHAL-07, CHAL-12)

`grader/datagen.py` gera, com `generate(seed, run_id, formato)`, quatro cenários: `step1`,
`step2`, `step3-rerun` (o mesmo lote duas vezes) e `step3-updates` (lote 1, lote 2 e de novo o
lote 1). Cada linha gerada já traz o pedido que deve entrar ou o motivo da recusa, e os testes
comparam o banco com isso. `grader/prepare.py` escreve os CSVs e o `plan.txt`; os testes em
`grader/tests/step1` a `step3` (6, 8 e 7 testes) leem o `warehouse.duckdb` de cada cenário e
exigem saída 0 em todas as execuções dele. O banco é lido de uma cópia, sem acesso a arquivos nem
a extensões. Os testes de uma etapa não dependem das seguintes.

`uv run pytest` em `grader/` roda tudo como o workflow, com o ETL num processo local, contra a
referência (`templates/_solutions/data-engineer/`, ver "Soluções de referência"), os stubs, as etapas parciais, um ETL que
apaga tudo antes de cada lote, uma resposta fixa e outras variantes.

As variantes ficam dentro dos limites do schema: `delimiter` `,`, `;` ou `|`; `decimalSeparator`
`.` ou `,` (com `delimiter` `,`, só `.`); `dateFormat` `YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`
ou `DD.MM.YYYY`; `statuses` com 3 a 6 palavras em minúsculas. O duckdb do `requirements.txt` e o
do grader têm a mesma versão: o grader abre o arquivo que o ETL gravou.

### Correção

O `.github/workflows/grade.yml` constrói as duas imagens e roda tudo sem rede:

1. O grader escreve os lotes e o `plan.txt` em `$RUNNER_TEMP/work`.
2. Para cada linha do plano, o container do ETL (sistema de arquivos só leitura) monta só o lote,
   em `/input:ro`, e a pasta do banco do cenário, em `/output`. O código de saída vai para
   `run-<n>.exit`, fora do que o ETL enxerga.
3. O grader monta `work` só leitura e a pasta do resultado, e publica `skillproof-results` no
   mesmo formato das outras trilhas.

### O que a plataforma grava ao criar o repositório (CHAL-03)

- `skillproof.config.json`, válido contra `skillproof.config.schema.json`.
- `STEPS.md` com os marcadores trocados: `{{variant}}`, `{{seed}}`, `{{delimiter}}`,
  `{{decimalSeparator}}` e `{{dateFormat}}`. Os status válidos ficam só no
  `skillproof.config.json`.
