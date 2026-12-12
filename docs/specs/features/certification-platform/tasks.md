# Skillproof - Plataforma de Certificação com IA - Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, the walk, check_proofs, the Verifier and the screens sub-agent).

**If the skill cannot be activated, STOP and tell the user - do not proceed without it.**

---

**Design**: `docs/specs/features/certification-platform/design.md`
**Status**: Approved
**Approved**: 2026-12-09 - user: "ok, pode ajustar as dependências e eu aprovo o plano"
**Atualização AD-007**: cada serviço tem dependências e lockfile próprios. Referências
abaixo a `packages/` e Turborepo são históricas: clientes
ficam no app consumidor; use `pnpm --dir backend` ou `pnpm --dir frontend`.
**Atualização AD-008**: serviços em `frontend/`, `backend/` e `ai/`; contratos em
`backend/contracts/api.openapi.yaml` e `ai/contracts/ai.openapi.yaml`.
**Build**: `pnpm build; pnpm typecheck; pnpm lint`
**Run api-unit**: `pnpm --dir backend exec vitest run --project unit --reporter=verbose`
**Run api-e2e**: `pnpm --dir backend exec vitest run --project e2e --reporter=verbose`
**Run ai**: `cd ai && uv run pytest -v`
**Run web**: `pnpm --dir frontend exec vitest run --reporter=verbose`

**Escopo deste plano:** todo o P1 e o painel admin (P2). Ficam fora, para depois do hackathon: modificação ao vivo na defesa (LIVE), verificação de e-mail e recuperação de senha (ACC), LinkedIn e página "Como usamos IA" (SHARE) e o P3.

**Convenção de nomes de teste:** todo teste que prova um critério começa pelo ID do requisito. Vitest: `it('ATT-02 bloqueia uma segunda tentativa ativa', …)`. Pytest: `def test_rev_02_justificativa_cita_arquivos(): …`. É o que os checks abaixo procuram na saída.

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec - confirm before Execute. Guidelines found: none - strong defaults applied. O repositório ainda não tem código nem testes; os tipos e comandos abaixo são propostos e passam a valer com a aprovação destas tarefas.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domínio da API (funções puras) | unit | Todos os ramos; 1:1 com os critérios da spec; todos os edge cases listados | `backend/src/**/domain/*.spec.ts` | `pnpm --dir backend exec vitest run --project unit --reporter=verbose` |
| Endpoints, jobs e webhooks da API (Postgres local, GitHub e `ai` simulados) | e2e | Todas as rotas e jobs do escopo: caminho feliz, cada edge case e cada erro | `backend/test/**/*.e2e-spec.ts` | `pnpm --dir backend exec vitest run --project e2e --reporter=verbose` |
| Cliente do GitHub e acesso a dados | integration | Cada método, com erros e rate limit | `backend/test/**/*.e2e-spec.ts` | `pnpm --dir backend exec vitest run --project e2e --reporter=verbose` |
| Serviço de IA (com `FakeLLM`) | unit | Cada endpoint e cada critério de REV/DEF que ele cobre; contrato contra o OpenAPI | `ai/tests/test_*.py` | `cd ai && uv run pytest -v` |
| Telas e hooks do web (com mock) | unit | Cada estado obrigatório da tabela Screens da spec que a tela cobre | `frontend/src/**/*.test.tsx` | `pnpm --dir frontend exec vitest run --reporter=verbose` |
| Grader dos templates | unit / integration | Gerador determinístico; testes passam na solução de referência e falham nos stubs e numa solução com resposta fixa | `templates/*/grader/tests/` | `cd templates/<trilha>/grader && uv run pytest -v` |
| Contratos, conteúdo, CI, Dockerfiles, infra | none | - (build gate; o conteúdo é validado pelo `content:sync`) | - | build gate only |

## Gate Check Commands

> Generated from codebase - confirm before Execute.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| quick-api | Tarefa com teste unitário no `backend` | `pnpm --dir backend exec vitest run --project unit` |
| quick-ai | Tarefa no `ai` | `cd ai && uv run pytest` |
| quick-web | Tarefa no `frontend` | `pnpm --dir frontend exec vitest run` |
| quick-grader | Tarefa no grader de um template | `cd templates/<trilha>/grader && uv run pytest` |
| full | Tarefa com teste e2e/integração no `backend` | `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e` |
| build | Fim de fase, tarefa de configuração ou sem teste | `pnpm build && pnpm typecheck && pnpm lint && pnpm test` |

---

## Execution Plan

As fases rodam em ordem para quem executa com a skill. Para o time, a divisão é por app (R2-Q10): depois da fase 2 (contratos), Vandilson segue para as fases 12 e 13 com o mock, Matheus para as fases 7, 10 e 11, e Caio para as fases 3 a 6, 8, 9 e 14. As dependências de cada tarefa são as reais, então cada dev começa assim que as dele estiverem prontas. Cada tarefa indica o dono.

### Phase 1: Fundação do monorepo

Base para os três apps. Bloqueia todo o resto.

```
T1 → T2
T1 → T3
T1 → T4
T2 → T5
T5 → T6
```

### Phase 2: Contratos (dia 1)

Contrato primeiro (AD-008). Revisado pelos três devs antes de seguir; depois disso o front e o serviço de IA trabalham em paralelo com o back.

```
T7 → T8
T8 → T9
T8 → T10
T10 → T11
T3 → T12
T8 → T12
```

O T10 também precisa do T1 (monorepo). O T12 compara o FastAPI com o `ai.openapi.yaml`, então depende do scaffold do `ai` e do contrato, não do T11. A fase 3 depende do T11, o teste de contrato do próprio `backend`.

### Phase 3: Domínio puro da API

Regras de negócio como funções puras, testadas 1:1 contra a spec. Testes nomeados começando pelo ID do requisito.

```
T13 → T14
T14 → T15
T13 → T16
T20 → T21
T17
T18
T19
T22
```

### Phase 4: API: conta, GitHub e tentativa

Endpoints testados em e2e contra Postgres local; GitHub simulado com nock.

```
T23 → T24
T24 → T25
T25 → T26
T26 → T27
T27 → T28
T28 → T29
T29 → T30
T30 → T31
```

### Phase 5: API: teoria e integridade

```
T32 → T33
T33 → T34
T34 → T35
```

### Phase 6: API: code challenge

GitHub simulado com nock nos testes; o fluxo real é conferido no walk.

```
T36 → T37
T37 → T38
T38 → T39
T39 → T40
T40 → T41
T41 → T42
T42 → T43
```

### Phase 7: Serviço de IA

Matheus, em paralelo com o back depois dos contratos. Todos os testes com `FakeLLM`.

```
T12 → T44
T44 → T45
T45 → T46
T46 → T47
T47 → T48
```

### Phase 8: API: análise, defesa, resultado e certificado

```
T49 → T50
T50 → T51
T51 → T52
T52 → T53
T53 → T54
T54 → T55
T55 → T56
```

### Phase 9: API: painel admin

P2.

```
T57 → T58
T58 → T59
T59 → T60
```

### Phase 10: Template AI Engineer e grader

Matheus. A trilha vitrine primeiro.

```
T61 → T62
T62 → T63
T63 → T64
T61 → T65
```

### Phase 11: Trilhas Full Stack e Data Engineer

Matheus, reaproveitando o grade.yml da trilha vitrine.

```
T66 → T67
T68 → T69
```

### Phase 12: Web: base, conta e painel

Vandilson, em paralelo com o back desde a fase de contratos, usando `pnpm mock:api`.

```
T70 → T71
T71 → T72
T72 → T73
T73 → T74
T74 → T75
T75 → T76
```

### Phase 13: Web: jornada do candidato

```
T77 → T78
T78 → T79
T79 → T80
T80 → T81
T81 → T82
T82 → T83
T83 → T84
T84 → T90
```

### Phase 14: Infra e entrega

```
T85 → T86
T86 → T87
T87 → T88
T88 → T89
```

---

## Task Breakdown

### Phase 1: Fundação do monorepo - tarefas

#### T1: Monorepo pnpm + Turborepo

**What**: Workspace pnpm com `apps/*` e `packages/*`, `turbo.json` com as tarefas build, typecheck, lint e test, `packages/config` (tsconfig, eslint, prettier) e os scripts da raiz.
**Where**: `package.json` (raiz), `pnpm-workspace.yaml`, `turbo.json`, `packages/config/`
**Depends on**: None
**Reuses**: -
**Requirement**: AD-001
**Owner**: Vandilson (Next.js), no lugar do Caio (`context.md`, "Início do web")

**Done when**:

- [x] `pnpm install` e `pnpm build` rodam na raiz sem erro
- [x] Scripts `build`, `typecheck`, `lint`, `test` na raiz delegam ao Turborepo

**Tests**: none
**Gate**: build

**Commit**: `chore: criar monorepo com pnpm e turborepo`

---

#### T2: Scaffold do backend

**What**: NestJS com Vitest em dois projetos (`unit` para `src/**/domain/*.spec.ts`, `e2e` para `test/**/*.e2e-spec.ts`), `GET /v1/health` e o módulo `config` lendo variáveis de ambiente validadas.
**Where**: `backend/`
**Depends on**: T1
**Reuses**: `packages/config`
**Requirement**: AD-006
**Owner**: Caio (NestJS)

**Done when**:

- [x] `GET /v1/health` responde 200 em teste e2e
- [x] Os dois projetos do Vitest rodam com `--reporter=verbose`
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): scaffold do NestJS com vitest`

---

#### T3: Scaffold do ai

**What**: FastAPI gerenciado com uv, pytest, ruff e mypy, `GET /healthz`, a interface `LLMClient` e o `FakeLLM` dos testes. Um `package.json` com scripts que chamam o uv, para o Turborepo incluir o app no build, lint e test.
**Where**: `ai/`
**Depends on**: T1 (só o `package.json` que liga o app ao Turborepo; a parte Python começa antes)
**Reuses**: -
**Requirement**: AD-006
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] `GET /healthz` testado com o cliente de teste do FastAPI
- [x] `FakeLLM` devolve respostas fixas e registra as chamadas
- [x] Gate passa: `cd ai && uv run pytest`

**Tests**: unit
**Gate**: quick-ai

**Commit**: `feat(ai): scaffold do fastapi com uv e pytest`

---

#### T4: Scaffold do frontend

**What**: Next.js (App Router), next-intl com idioma pelo `Accept-Language` (`pt*` → pt, resto → en), tema escuro com os tokens do `frontend/design/` em Tailwind CSS e Vitest + Testing Library.
**Where**: `frontend/`
**Depends on**: T1
**Reuses**: tokens de `frontend/design/skillproof.figcraft`
**Requirement**: I18N-01, I18N-02
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste do resolvedor de idioma: `pt-BR` → pt, `en-US` → en, `es` → en
- [x] Página inicial renderiza com o tema
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): scaffold do next.js com next-intl`

---

#### T5: Schema Prisma e migration inicial

**What**: Todos os modelos do design, a migration inicial com o índice único parcial `one_active_attempt`, o `docker-compose` de dev e teste com Postgres e a configuração de conexão (pooler no app, direta nas migrations).
**Where**: `backend/prisma/schema.prisma`
**Depends on**: T2
**Reuses**: Data Models do design
**Requirement**: ATT-02
**Owner**: Caio (NestJS)

**Done when**:

- [x] `prisma migrate dev` cria todas as tabelas no Postgres local
- [x] Teste de integração: inserir uma segunda tentativa ativa para o mesmo usuário falha no banco
- [x] `DATABASE_URL` e `DATABASE_URL_UNPOOLED` documentadas no `.env.example`
- [x] Gate passa no CI: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: integration
**Gate**: full

**Commit**: `feat(api): schema prisma e migration inicial`

---

#### T6: CI de build e testes

**What**: um workflow por app, em vez de um `ci.yml` único (acordado com o time para o web não esperar o back). `ci-web.yml` (Vandilson, já criado): typecheck, lint, test e build do `frontend/`. `ci-api.yml` (Caio): install, build, typecheck, lint e testes do api, com Postgres como serviço para os testes e2e. O `ci-ai.yml` fica com quem tocar o `ai/`.
**Where**: `.github/workflows/ci-web.yml`, `.github/workflows/ci-api.yml`
**Depends on**: T5
**Reuses**: -
**Requirement**: AD-006
**Owner**: Caio (NestJS)

**Done when**:

- [x] O CI roda em pull request e push na `main`
- [x] Falha quando qualquer gate falha

**Tests**: none
**Gate**: build

**Commit**: `ci: build, lint e testes dos tres apps`

---

### Phase 2: Contratos (dia 1) - tarefas

#### T7: Contrato web ↔ api

**What**: `backend/contracts/api.openapi.yaml` com todos os endpoints P1 e de admin do design, schemas de erro por código e exemplos nomeados por estado de tela.
**Where**: `backend/contracts/api.openapi.yaml`
**Depends on**: - (só arquivos YAML; adiantado para antes da fase 1)
**Reuses**: Components e Error Handling do design; estados das telas em `frontend/design/exports/`
**Requirement**: AD-006
**Owner**: Caio (NestJS)

**Done when**:

- [x] Cobre os endpoints listados em backend no design (as 36 rotas, conferidas em 2026-12-11)
- [x] Cada resposta com estados de tela tem exemplos nomeados (ex.: `tentativa-pausada`, `etapa-recusada-arquivos`); sem exemplo ficam só o PDF binário, o 401 do webhook e os 202/200 de `challenge/finish` e `admin resume`, que não desenham estado de tela
- [x] `redocly lint` passa (`@redocly/cli lint`, configuração recomendada, em 2026-12-11)
- [ ] Revisado pelos três devs

**Tests**: none
**Gate**: build

**Commit**: `docs(contracts): contrato openapi entre web e api`

---

#### T8: Contrato api ↔ ai

**What**: `ai/contracts/ai.openapi.yaml` com `/v1/review`, `/v1/defense/question`, `/v1/defense/evaluate` e `/healthz`, com os modelos de entrada, saída e `usage` do design.
**Where**: `ai/contracts/ai.openapi.yaml`
**Depends on**: T7
**Reuses**: ai no design
**Requirement**: AD-006
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Schemas batem com o design (critérios, citações, anchor, usage)
- [x] `redocly lint` passa (`@redocly/cli lint`, configuração recomendada, em 2026-12-11)
- [x] Revisado por Caio e Matheus (Caio aprovou o contrato inteiro no PR #148, em 2026-12-11)

**Status (2026-12-11)**: as quatro operações conferidas campo a campo contra o design (`ai (FastAPI)`): entrada, saída, critérios (4 da revisão, 0 a 10; 5 da defesa, `maxScore` 25/25/20/15/15), `citations`, `quotes`, `anchor` e `usage` batem. Duas divergências, resolvidas (decisão do Matheus, "Corrigir as duas"): (1) `previousQuestions` (DEF-12) estava no contrato e no código, mas não no design: o design passou a listá-lo; (2) o `ai` responde 413 em todas as rotas, como o design pede, mas o contrato só o declarava em `/v1/review`: o contrato passou a declará-lo nas duas rotas da defesa, e o `ai` deixou de esconder o 413 delas (testes de 413 nas duas rotas). `redocly lint` 2.91.0: válido, com as 2 exceções de `.redocly.lint-ignore.yaml` (`info-license` e o 4xx do `/healthz`). Revisão do Matheus feita; a do Caio foi feita no PR #148 (aprovado), porque o PR #10 entrou sem review.

**Tests**: none
**Gate**: build

**Commit**: `docs(contracts): contrato openapi entre api e ai`

---

#### T9: Cliente gerado e mock do api

**What**: `packages/api-client` gerado do `api.openapi.yaml` (tipos + cliente fetch) e o script `pnpm mock:api` com Prism.
**Where**: `packages/api-client/`
**Depends on**: T8
**Reuses**: `backend/contracts/api.openapi.yaml`
**Requirement**: AD-006
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] `pnpm build` gera o cliente a partir do YAML
- [x] `pnpm mock:api` responde aos exemplos nomeados via `Prefer: example=`

**Tests**: none
**Gate**: build

**Commit**: `build(contracts): cliente gerado e mock do api`

---

#### T10: Cliente gerado do ai

**What**: `backend/src/ai-client` gerado do `ai.openapi.yaml`, usado pelo `backend`.
**Where**: `backend/src/ai-client/` (AD-007)
**Depends on**: T1, T8
**Reuses**: `ai/contracts/ai.openapi.yaml`
**Requirement**: AD-006
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] `pnpm --dir backend build` gera o cliente a partir do YAML

**Tests**: none
**Gate**: build

**Commit**: `build(contracts): cliente gerado do servico de ia`

---

#### T11: Teste de contrato do backend

**What**: Teste que compara o OpenAPI gerado pelo Nest com `api.openapi.yaml`: toda operação implementada existe no YAML com os mesmos schemas.
**Where**: `backend/test/contract.e2e-spec.ts`, `backend/test/contract-schemas.e2e-spec.ts`
**Depends on**: T10
**Reuses**: `@nestjs/swagger`
**Requirement**: AD-006
**Owner**: Caio (NestJS)

**Done when**:

- [x] Falha quando um endpoint implementado diverge do YAML
- [x] Passa com o `GET /v1/health`
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `test(api): teste de contrato contra o openapi`

---

#### T12: Teste de contrato do ai

**What**: Teste pytest que compara `app.openapi()` do FastAPI com `ai.openapi.yaml`.
**Where**: `ai/tests/test_contract.py`
**Depends on**: T3, T8
**Reuses**: -
**Requirement**: AD-006
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Falha quando um endpoint implementado diverge do YAML
- [x] Gate passa: `cd ai && uv run pytest`

**Tests**: unit
**Gate**: quick-ai

**Commit**: `test(ai): teste de contrato contra o openapi`

---

### Phase 3: Domínio puro da API - tarefas

#### T13: Máquina de estados da tentativa

**What**: `transition(state, event)` com as transições de ATT-08 e `PAUSED` a partir dos estados assíncronos.
**Where**: `backend/src/attempts/domain/attempt-state.ts`
**Depends on**: T11
**Reuses**: -
**Requirement**: ATT-08
**Owner**: Caio (NestJS)

**Done when**:

- [x] Todas as transições válidas aceitas e as demais recusadas, em teste
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): maquina de estados da tentativa`

---

#### T14: Elegibilidade para iniciar tentativa

**What**: `canStartAttempt(user, now)`: tentativa ativa, carência, certificado válido e trava de role.
**Where**: `backend/src/attempts/domain/eligibility.ts`
**Depends on**: T13
**Reuses**: -
**Requirement**: ATT-01, ATT-02, ATT-03, ATT-05, CERT-05
**Owner**: Caio (NestJS)

**Done when**:

- [x] Um teste por requisito, mais carência terminando exatamente agora
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): regras para iniciar tentativa`

---

#### T15: Tentativas por etapa e carência

**What**: `registerStageFailure(attempt, stage, timing)`: 1ª reprovação permite refazer, 2ª encerra como `FAILED` e calcula o fim da carência (0 no modo demo).
**Where**: `backend/src/attempts/domain/stage-tries.ts`
**Depends on**: T14
**Reuses**: -
**Requirement**: ATT-04, ATT-06, ATT-07
**Owner**: Caio (NestJS)

**Done when**:

- [x] Um teste por requisito, mais carência 0 no modo demo
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): tentativas por etapa e carencia`

---

#### T16: Congelar e retomar prazos

**What**: `freezeDeadlines` e `resumeDeadlines` para `PAUSED`.
**Where**: `backend/src/attempts/domain/deadlines.ts`
**Depends on**: T13
**Reuses**: -
**Requirement**: ATT-10
**Owner**: Caio (NestJS)

**Done when**:

- [x] Prazo retomado com exatamente o tempo que faltava; prazo já vencido não volta
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): congelar prazos em pausa`

---

#### T17: Domínio da teoria

**What**: `drawQuestions` (15 do banco, nova seleção na refação), embaralhamento das alternativas por candidato e `scoreTheory`.
**Where**: `backend/src/theory/domain/theory.ts`
**Depends on**: T11
**Reuses**: -
**Requirement**: THEO-01, THEO-02, THEO-07, THEO-08, THEO-10
**Owner**: Caio (NestJS)

**Done when**:

- [x] Um teste por requisito; sorteio determinístico pela seed
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): sorteio e nota da teoria`

---

#### T18: Julgamento do envio de etapa

**What**: `judgeSubmission`: arquivos permitidos, run e artefato válidos, 100% dos testes, push dentro do prazo.
**Where**: `backend/src/challenge/domain/submission.ts`
**Depends on**: T11
**Reuses**: -
**Requirement**: CHAL-10, CHAL-12, CHAL-13, CHAL-14, CHAL-15, CHAL-16, CHAL-25
**Owner**: Caio (NestJS)

**Done when**:

- [x] Um teste por requisito, mais run de outro workflow, de outro SHA, de evento manual e de runner próprio recusados
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): regras do envio de etapa`

---

#### T19: Cálculo das notas

**What**: `challengeScore`, `defenseScore`, `finalScore` e a decisão de aprovação.
**Where**: `backend/src/results/domain/scores.ts`
**Depends on**: T11
**Reuses**: -
**Requirement**: CHAL-18, REV-04, REV-05, DEF-08, RES-01, RES-02
**Owner**: Caio (NestJS)

**Done when**:

- [x] Um teste por requisito, com os limites 59/60 e 69/70
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): calculo das notas`

---

#### T20: Assinatura do certificado

**What**: Código `SKP-XXXX-XXXX`, payload canônico (JCS), hash SHA-256 e assinatura/verificação Ed25519.
**Where**: `backend/src/certificates/domain/signing.ts`
**Depends on**: T11
**Reuses**: `node:crypto`
**Requirement**: CERT-01, CERT-02, VER-02
**Owner**: Caio (NestJS)

**Done when**:

- [x] Código não sequencial no formato; payload igual byte a byte para a mesma entrada; assinatura confere e falha com payload alterado
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): assinatura ed25519 do certificado`

---

#### T21: Status do certificado

**What**: `certificateStatus(cert, signatureValid, now)`.
**Where**: `backend/src/certificates/domain/status.ts`
**Depends on**: T20
**Reuses**: -
**Requirement**: VER-03, VER-12, ADM-03
**Owner**: Caio (NestJS)

**Done when**:

- [x] Válido, Revogado, Expirado e Assinatura inválida, com a precedência definida
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): status do certificado`

---

#### T22: Tempos normais e do modo demo

**What**: `timing(demoMode)` com os valores de DEMO-01.
**Where**: `backend/src/config/timing.ts`
**Depends on**: T11
**Reuses**: -
**Requirement**: DEMO-01
**Owner**: Caio (NestJS)

**Done when**:

- [x] Teste com os dois conjuntos de valores
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit`

**Tests**: unit
**Gate**: quick-api

**Commit**: `feat(api): tempos do modo demo`

---

### Phase 4: API: conta, GitHub e tentativa - tarefas

#### T23: Cadastro

**What**: `POST /v1/auth/signup` com argon2id e códigos de erro. Responde `201` sem corpo e sem cookies: não abre sessão, quem entra é o `POST /v1/auth/login` (AD-010).
**Where**: `backend/src/auth/signup.controller.ts`
**Depends on**: T22
**Reuses**: T5
**Requirement**: AUTH-01, AUTH-02, AUTH-03, AUTH-04
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito
- [x] Gate passa no PR #46: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): cadastro com argon2id`

---

#### T24: Login, refresh e bloqueio

**What**: `POST /v1/auth/login`, `/refresh`, `/logout`, cookies httpOnly, refresh rotativo e bloqueio após 5 erros.
**Where**: `backend/src/auth/session.controller.ts`
**Depends on**: T23
**Reuses**: -
**Requirement**: AUTH-05, AUTH-06
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: JWT de 15 min, refresh rotacionado, bloqueio de 15 min na 5ª senha errada
- [x] Gate passa no PR #49: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): login, refresh e bloqueio`

---

#### T25: Guards de autenticação e admin

**What**: Guard de JWT (401) e guard de `role=ADMIN` (403).
**Where**: `backend/src/auth/guards.ts`
**Depends on**: T24
**Reuses**: -
**Requirement**: AUTH-07, ADM-05
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: rota protegida sem token ou expirado → 401; rota admin com usuário comum → 403
- [x] Gate passa no PR #49: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): guards de autenticacao e admin`

---

#### T26: Conectar GitHub

**What**: `GET /v1/github/connect` e `/callback`: OAuth com os escopos, token AES-256-GCM, conta já vinculada recusada.
**Where**: `backend/src/github/oauth.controller.ts`
**Depends on**: T25
**Reuses**: -
**Requirement**: GH-01, GH-02, GH-03, GH-04
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e com nock: um teste por requisito
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): conectar conta do github`

---

#### T27: Fila e pausa por falha externa

**What**: Módulo `jobs` com pg-boss (conexão direta), retry 3x com backoff e o helper que leva a tentativa a `PAUSED` com `AdminAlert` e prazos congelados.
**Where**: `backend/src/jobs/jobs.module.ts`
**Depends on**: T26
**Reuses**: pg-boss, T16
**Requirement**: REV-06, ATT-09, ATT-10
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: job que falha 3 vezes pausa a tentativa, cria o alerta e congela os prazos
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): fila pg-boss com pausa por falha`

---

#### T28: Iniciar tentativa e /me

**What**: `POST /v1/attempts` e `GET /v1/me` com tentativa ativa, carência (data de fim) e certificado.
**Where**: `backend/src/attempts/attempts.controller.ts`
**Depends on**: T27
**Reuses**: T14
**Requirement**: ATT-01, ATT-02, ATT-03, ATT-05
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito, incluindo duas requisições simultâneas
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): iniciar tentativa`

---

#### T29: Estado pausado na leitura

**What**: `GET /v1/attempts/current` devolve `PAUSED` com a mensagem de ATT-09 e os prazos congelados.
**Where**: `backend/src/attempts/current.controller.ts`
**Depends on**: T28
**Reuses**: T27
**Requirement**: ATT-09
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: tentativa pausada devolve a mensagem e nenhum prazo corre
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): leitura da tentativa pausada`

---

#### T30: GET /config

**What**: Modo demo e tempos efetivos para o web.
**Where**: `backend/src/config/config.controller.ts`
**Depends on**: T29
**Reuses**: T22
**Requirement**: DEMO-01, DEMO-02
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e com `DEMO_MODE=true` e `false`
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): endpoint de configuracao`

---

#### T31: Sincronizar conteúdo

**What**: `pnpm content:sync`: valida os YAML de `content/`, exige 40+ questões e 3 etapas com arquivos e testes, e faz upsert versionado em `Question`.
**Where**: `backend/src/content/sync.ts`
**Depends on**: T30
**Reuses**: -
**Requirement**: THEO-01, CHAL-07
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: banco com 39 questões recusado; questão alterada vira nova versão; etapa sem arquivos permitidos recusada
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): sincronizacao do conteudo versionado`

---

### Phase 5: API: teoria e integridade - tarefas

#### T32: Responder a teoria

**What**: `GET /v1/attempts/current/theory` e `POST .../answer`: uma questão por vez, sem voltar, sem gabarito, tempo no servidor, aprovação leva a `CHALLENGE`.
**Where**: `backend/src/theory/theory.controller.ts`
**Depends on**: T31
**Reuses**: T17
**Requirement**: THEO-02, THEO-03, THEO-04, THEO-06, THEO-09, THEO-11
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito; a resposta da API nunca contém a alternativa correta
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): fluxo da teoria`

---

#### T33: Vencimento da questão

**What**: Job `deadline.theory-question` e aplicação do vencimento na leitura.
**Where**: `backend/src/theory/theory-deadline.job.ts`
**Depends on**: T32
**Reuses**: T27
**Requirement**: THEO-05, THEO-08
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: questão vencida conta como errada e a próxima aparece, com o job e sem ele (leitura); reprovação aplica ATT-06/07
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): vencimento da questao da teoria`

---

#### T34: Registrar sinais

**What**: `POST /v1/attempts/current/signals` para troca de aba, perda de foco, copiar e colar, atualizando `hasIntegritySignals`.
**Where**: `backend/src/integrity/signals.controller.ts`
**Depends on**: T33
**Reuses**: -
**Requirement**: INT-01, INT-03, INT-04, INT-05, DEF-07
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: sinais gravados com horário; nenhuma nota muda; sinais não aparecem em rotas do candidato nem na verificação
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): registro de sinais de integridade`

---

#### T35: Sinal de resposta logo depois de voltar à aba

**What**: Na confirmação da resposta da teoria, grava `QUICK_ANSWER_AFTER_RETURN` se a resposta veio até 10 s depois do retorno à aba.
**Where**: `backend/src/integrity/quick-answer.ts`
**Depends on**: T34
**Reuses**: T34
**Requirement**: INT-06
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: 9 s gera o sinal, 11 s não gera, sem troca de aba não gera
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): sinal de resposta rapida apos voltar a aba`

---

### Phase 6: API: code challenge - tarefas

#### T36: Cliente do GitHub

**What**: `GithubService` sobre Octokit: repo a partir de template, gravar arquivo, webhook, compare, runs, jobs, artefato e árvore de arquivos, com retry.
**Where**: `backend/src/github/github.service.ts`
**Depends on**: T35
**Reuses**: Octokit
**Requirement**: CHAL-02, CHAL-04, CHAL-12
**Owner**: Caio (NestJS)

**Done when**:

- [x] Integração com nock para cada método, incluindo erro 422 e rate limit
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: integration
**Gate**: full

**Commit**: `feat(api): cliente do github`

---

#### T37: Provisionar o desafio

**What**: `POST .../challenge/start` (termo aceito), `/retry-provision` e o job `challenge.provision`; o prazo de 1 h só começa com repo e webhook prontos.
**Where**: `backend/src/challenge/provision.job.ts`
**Depends on**: T36
**Reuses**: T36
**Requirement**: CHAL-01, CHAL-02, CHAL-03, CHAL-04, CHAL-05, CHAL-06
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito, incluindo falha na criação do webhook sem prazo iniciado
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): provisionar repositorio do desafio`

---

#### T38: Webhook de push

**What**: `POST /webhooks/github` com HMAC por repositório; grava `Push` com horário do servidor e marca os de fora do prazo.
**Where**: `backend/src/webhooks/github-webhook.controller.ts`
**Depends on**: T37
**Reuses**: `@octokit/webhooks`
**Requirement**: CHAL-08, CHAL-16, CHAL-22
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: HMAC inválido → 401; push dentro e fora do prazo; force-push não muda etapa já concluída
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): webhook de push`

---

#### T39: Enviar etapa

**What**: `POST .../steps/:n/submit` e o job `challenge.evaluate-step` usando `judgeSubmission`.
**Where**: `backend/src/challenge/evaluate-step.job.ts`
**Depends on**: T38
**Reuses**: T18, T36
**Requirement**: CHAL-09, CHAL-10, CHAL-12, CHAL-13, CHAL-14, CHAL-15, CHAL-20, CHAL-21, CHAL-23, CHAL-25
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito; nenhuma escrita no repositório depois do commit de configuração
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): envio e avaliacao de etapa`

---

#### T40: Pipeline em andamento e não encontrado

**What**: Reavaliação no webhook `workflow_run` e o job `challenge.pipeline-timeout` (10 min).
**Where**: `backend/src/challenge/pipeline-timeout.job.ts`
**Depends on**: T39
**Reuses**: T39
**Requirement**: CHAL-11, CHAL-24
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: run rodando → aguardando; run concluído reavalia; sem run em 10 min → não encontrado
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): acompanhamento do pipeline`

---

#### T41: Encerrar o desafio

**What**: `POST .../challenge/finish`, job `deadline.challenge` e `challenge.close`: SHA final, sinal de commit concentrado, `ANALYZING`.
**Where**: `backend/src/challenge/close.job.ts`
**Depends on**: T40
**Reuses**: T38
**Requirement**: CHAL-17, INT-02
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: finalizar e prazo vencido fixam o último SHA no prazo; commit com 81% das linhas gera o sinal e com 80% não
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): encerramento do desafio`

---

#### T42: Estado do desafio

**What**: `GET .../challenge` com tempo restante, etapas e status de cada envio.
**Where**: `backend/src/challenge/challenge.controller.ts`
**Depends on**: T41
**Reuses**: -
**Requirement**: CHAL-05, CHAL-11, CHAL-13
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: cada status de etapa aparece com os dados do contrato
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): estado do desafio`

---

#### T43: Refazer o desafio

**What**: Refação cria novo `ChallengeRun` com nova seed e novo repositório.
**Where**: `backend/src/challenge/retry.service.ts`
**Depends on**: T42
**Reuses**: T15, T37
**Requirement**: CHAL-19
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: 2ª tentativa com seed e repo diferentes
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): refacao do desafio`

---

### Phase 7: Serviço de IA - tarefas

#### T44: Cliente do Claude

**What**: Wrapper do SDK `anthropic`: modelo por variável de ambiente, `output_config.format` com schema do Pydantic, `cache_control` no prefixo, custo em `usage`, `stop_reason` diferente de `end_turn` vira erro 502.
**Where**: `ai/app/llm/claude.py`
**Depends on**: T12
**Reuses**: SDK `anthropic`
**Requirement**: REV-06
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Testes com o SDK simulado: schema enviado, custo calculado, recusa vira erro
- [x] Gate passa: `cd ai && uv run pytest`

**Tests**: unit
**Gate**: quick-ai

**Commit**: `feat(ai): cliente do claude com saida estruturada`

---

#### T45: Revisão de código

**What**: `POST /v1/review`: rubrica base + critério da trilha, nota 0-40, citações de arquivo e linhas, pontos de investigação; contagem com `count_tokens` e corte em 60 mil tokens (fora de `allowedPaths` primeiro, depois os maiores), devolvendo `omittedFiles`.
**Where**: `ai/app/review.py`
**Depends on**: T44
**Reuses**: T44
**Requirement**: REV-02, REV-03, REV-07
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Um teste por requisito; critério da trilha muda com a trilha; código enviado como dado delimitado
- [x] Gate passa: `cd ai && uv run pytest`

**Tests**: unit
**Gate**: quick-ai

**Commit**: `feat(ai): revisao de codigo`

---

#### T46: Pergunta da defesa

**What**: `POST /v1/defense/question`: pergunta citando arquivo e trecho do código, considerando o histórico.
**Where**: `ai/app/defense_question.py`
**Depends on**: T45
**Reuses**: T44
**Requirement**: DEF-04
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Teste: anchor aponta para arquivo e linhas existentes; histórico entra no pedido
- [x] Gate passa: `cd ai && uv run pytest`

**Tests**: unit
**Gate**: quick-ai

**Commit**: `feat(ai): pergunta da defesa`

---

#### T47: Avaliação da defesa

**What**: `POST /v1/defense/evaluate`: nota por critério com justificativa citando as respostas; instrução para julgar só o conteúdo técnico.
**Where**: `ai/app/defense_evaluate.py`
**Depends on**: T46
**Reuses**: T44
**Requirement**: DEF-09, DEF-10
**Owner**: Matheus (IA, conteúdo e templates)

> **Decidido em 2026-12-09 (opção A):** a rubrica da defesa (DEF-08: descrições e pesos 25/25/20/15/15) fica no `ai`, e o `/v1/defense/evaluate` não recebe `rubric`. O `maxScore` de cada critério na resposta leva o peso ao `backend`. Registrado no `context.md`, "Revisão do contrato api ↔ ai".

**Done when**:

- [x] Um teste por requisito
- [x] Gate passa: `cd ai && uv run pytest`

**Tests**: unit
**Gate**: quick-ai

**Commit**: `feat(ai): avaliacao da defesa`

---

#### T48: Eval de qualidade do Haiku

**What**: `ai/evals/`: ~10 soluções de exemplo da trilha AI Engineer, ordenadas, e o script que confere se a ordem das notas se mantém. Roda à mão antes da demo, com a API real.
**Where**: `ai/evals/run_eval.py`
**Depends on**: T47
**Reuses**: T45, T47
**Requirement**: REV-07
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Script imprime a ordem esperada e a obtida; decisão Haiku/Sonnet registrada no `context.md`

**Tests**: none
**Gate**: build

**Commit**: `feat(ai): eval de qualidade dos avaliadores`

**Status (2026-12-11)**: o eval rodou com a API real (`claude-haiku-5-5`, 3 execuções por solução) e imprimiu as duas ordens; a última rodada saiu igual à esperada (Spearman 1,00, 0 falhas, US$ 0,05). A revisão fica no Haiku 5.5 (`context.md`, "Eval do Haiku, T48"). O eval achou 10% de saídas inválidas, com critério faltando ou repetido; a saída do Claude passou a ter os critérios em chaves fixas, nos dois avaliadores, e as falhas foram a 0 em 80 revisões. O script e as soluções são do PR #19.

---

### Phase 8: API: análise, defesa, resultado e certificado - tarefas

#### T49: Análise do código

**What**: Job `analysis.run` e `GET .../analysis`: arquivos de código do SHA final e `allowedPaths`, chamada ao `/v1/review` (o corte em 60 mil tokens é do `ai`), gravação de `omittedFiles`, nota do desafio, teto de custo.
**Where**: `backend/src/review/analysis.job.ts`
**Depends on**: T43, T47
**Reuses**: T19, T27, `packages/ai-client`
**Requirement**: REV-01, REV-04, REV-05, REV-06
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e com o `ai` simulado: um teste por requisito; teto de custo atingido pausa
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): analise do codigo pela ia`

---

#### T50: Conduzir a defesa

**What**: `POST .../defense/start`, `GET .../defense`, `POST .../defense/answer` e o job `defense.question`.
**Where**: `backend/src/defense/defense.controller.ts`
**Depends on**: T49
**Reuses**: `packages/ai-client`
**Requirement**: DEF-01, DEF-03, DEF-05, DEF-13
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: 6 perguntas uma por vez (3 no modo demo); recarregar mostra a conversa e o tempo restante
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): conducao da defesa`

---

#### T51: Prazos da defesa

**What**: Jobs `deadline.defense-start` (24 h) e `deadline.defense-answer`, também aplicados na leitura.
**Where**: `backend/src/defense/defense-deadline.job.ts`
**Depends on**: T50
**Reuses**: T15, T27
**Requirement**: DEF-02, DEF-06, DEF-14
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: defesa não iniciada em 24 h reprova a etapa; resposta vencida fica vazia; 2ª tentativa ganha nova janela
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): prazos da defesa`

---

#### T52: Avaliar a defesa

**What**: Job `defense.evaluate`: nota por critério, reprovação abaixo de 60 e refação com novas perguntas sobre o mesmo SHA.
**Where**: `backend/src/defense/evaluate.job.ts`
**Depends on**: T51
**Reuses**: T19
**Requirement**: DEF-08, DEF-09, DEF-11, DEF-12
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): avaliacao da defesa`

---

#### T53: Resultado final

**What**: Job `results.finalize` e `GET .../result` com a decomposição das notas.
**Where**: `backend/src/results/results.controller.ts`
**Depends on**: T52
**Reuses**: T19, T15
**Requirement**: RES-01, RES-02, RES-03, RES-04, INT-03
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: aprovado, reprovado por nota final, carência iniciada; sinais não alteram o resultado
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): resultado consolidado`

---

#### T54: Emitir certificado

**What**: Job `certificates.issue`, trava de role e `GET /.well-known/skillproof-signing-key`.
**Where**: `backend/src/certificates/issue.job.ts`
**Depends on**: T53
**Reuses**: T20
**Requirement**: CERT-01, CERT-02, CERT-03, CERT-05
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): emissao do certificado`

---

#### T55: PDF do certificado

**What**: `GET /v1/certificates/:code/pdf` com pdfkit e QR code, no idioma do `Accept-Language`.
**Where**: `backend/src/certificates/pdf.service.ts`
**Depends on**: T54
**Reuses**: `pdfkit`, `qrcode`
**Requirement**: CERT-04, I18N-01, I18N-02
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: PDF de uma página com nome, trilha, datas, notas por etapa, SHA, código e QR para `/verify/<código>`; textos em pt e en
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): pdf do certificado`

---

#### T56: Verificação pública

**What**: `GET /v1/verify/:code` sem login, com status, hash, assinatura conferida e evidências.
**Where**: `backend/src/verification/verification.controller.ts`
**Depends on**: T55
**Reuses**: T21
**Requirement**: VER-01, VER-02, VER-03, VER-04, VER-05, VER-06, VER-07, VER-08, VER-09, VER-10, VER-11, VER-12, VER-13
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: um teste por requisito; payload adulterado → assinatura inválida
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): verificacao publica com evidencias`

---

### Phase 9: API: painel admin - tarefas

#### T57: Lista de tentativas

**What**: `GET /v1/admin/attempts` com filtros por trilha, status e sinais, paginada.
**Where**: `backend/src/admin/attempts-list.controller.ts`
**Depends on**: T56
**Reuses**: T25
**Requirement**: ADM-01
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: cada filtro e a combinação deles
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): lista de tentativas do admin`

---

#### T58: Detalhe da tentativa

**What**: `GET /v1/admin/attempts/:id` com etapas, notas, sinais e alertas.
**Where**: `backend/src/admin/attempt-detail.controller.ts`
**Depends on**: T57
**Reuses**: -
**Requirement**: ADM-02, INT-04
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: detalhe completo para admin, 403 para usuário comum
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): detalhe da tentativa no admin`

---

#### T59: Revogar certificado

**What**: `POST /v1/admin/certificates/:code/revoke` com motivo obrigatório.
**Where**: `backend/src/admin/revoke.controller.ts`
**Depends on**: T58
**Reuses**: T21
**Requirement**: ADM-03
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: revogado aparece na verificação; sem motivo → 400 (o 400, o 404, o 409 e a gravação de `revokedAt` e do motivo estão em `admin-revoke.e2e-spec.ts`, o detalhe do admin mostra REVOKED, e "aparece na verificação" está provado em `verification.e2e-spec.ts` (ADM-03, T56): REVOKED com só o cabeçalho)
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): revogar certificado`

---

#### T60: Zerar carência e retomar pausa

**What**: `POST /v1/admin/users/:id/reset-cooldown` e `POST /v1/admin/attempts/:id/resume`.
**Where**: `backend/src/admin/operations.controller.ts`
**Depends on**: T59
**Reuses**: T16
**Requirement**: ADM-04, ATT-10
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: usuário sem carência inicia tentativa; retomada restaura os prazos (a retomada em `ANALYZING` reenfileira `analysis.run` desde a T49; a de `EVALUATING` reenfileira `defense.evaluate` desde a T52 e a da defesa reagenda os jobs de prazo desde a T51)
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): zerar carencia e retomar tentativa`

---

### Phase 10: Template AI Engineer e grader - tarefas

#### T61: Esqueleto do template AI Engineer

**What**: `templates/ai-engineer`: `src/` com os stubs das 3 etapas, `Dockerfile.app` (serviço HTTP), `STEPS.md` com marcadores, schema do `skillproof.config.json` e a solução de referência fora do template publicado.
**Where**: `templates/ai-engineer/`
**Depends on**: T6
**Reuses**: tema de R2-Q6
**Requirement**: CHAL-03, CHAL-07
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] `docker build -f Dockerfile.app` sobe o serviço com os stubs

**Tests**: none
**Gate**: build

**Commit**: `feat(templates): esqueleto do template ai engineer`

---

#### T62: Gerador de dados do grader

**What**: Gera corpus e perguntas a partir da seed e do run id.
**Where**: `templates/ai-engineer/grader/datagen.py`
**Depends on**: T61
**Reuses**: -
**Requirement**: CHAL-12
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Mesma seed e run id → mesmos dados; run id diferente → dados diferentes
- [x] Gate passa: `cd templates/<trilha>/grader && uv run pytest`

**Tests**: unit
**Gate**: quick-grader

**Commit**: `feat(templates): gerador de dados por seed e run`

---

#### T63: Testes caixa-preta das 3 etapas

**What**: Testes que chamam o app só por HTTP e gravam `skillproof-results.json` (por etapa, por teste, com seed, run id e SHA).
**Where**: `templates/ai-engineer/grader/tests/`
**Depends on**: T62
**Reuses**: T62
**Requirement**: CHAL-07, CHAL-12
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Contra a solução de referência todos passam; contra os stubs todos falham; contra uma solução com resposta fixa falham
- [x] Gate passa: `cd templates/<trilha>/grader && uv run pytest`

**Tests**: integration
**Gate**: quick-grader

**Commit**: `feat(templates): testes caixa-preta da trilha ai engineer`

---

#### T64: Workflow grade.yml

**What**: `.github/workflows/grade.yml` do template: duas imagens, containers separados, `permissions: contents: read`, artefato `skillproof-results`.
**Where**: `templates/ai-engineer/.github/workflows/grade.yml`
**Depends on**: T63
**Reuses**: T63
**Requirement**: CHAL-11, CHAL-12
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Num repositório de teste criado do template, um push gera o run e o artefato; o container do app não monta a pasta do resultado

**Tests**: none
**Gate**: build

**Commit**: `feat(templates): workflow de correcao`

---

#### T65: Conteúdo AI Engineer

**What**: `content/ai-engineer/questions.yaml` (40+ questões pt/en), `challenge.yaml` e `rubric.yaml`.
**Where**: `content/ai-engineer/`
**Depends on**: T61
**Reuses**: T31
**Requirement**: THEO-01, CHAL-07, REV-07
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] `pnpm content:sync` aceita o conteúdo

**Critério fechado (2026-12-11)**: com a T31 pronta, o `pnpm content:sync` recusou as 46 questões porque o formato divergia: o sync espera `answer` e alternativas com `text: {pt, en}`, e o banco usava `correct` e `pt`/`en` direto na alternativa. O banco privado e o `content/_example/questions.yaml` foram convertidos para o formato do sync (`context.md`, "Conteúdo AI Engineer, T65"). Com o banco copiado para `content/ai-engineer/questions.yaml`, o `pnpm content:sync` no Postgres de e2e gravou `AI_ENGINEER: 46 questões, 46 versões novas`; rodado de novo, `46 questões, 0 versões novas`. O `_example` sozinho segue recusado só pelo mínimo de 40.

**Status (2026-12-11)**: conteúdo entregue em `content/ai-engineer/`: 6 variantes do desafio e a rubrica. As 46 questões pt/en ficam fora do repositório público por causa do gabarito, no repositório privado `ProgramadoresSemPatria/repo-privado-matheus` (`ai-engineer/questions.yaml`; `context.md`, "Conteúdo AI Engineer, T65"). O `pnpm content:sync` ainda não existe (T31), então o critério fica aberto até a T31. Validação provisória, com um script fora do repositório: 40+ questões com ids únicos e `correct` entre as alternativas; 3 etapas com testes iguais aos do grader e `allowedFiles` iguais aos do `skillproof.config.json`; cada variante válida contra o `skillproof.config.schema.json`, e a solução de referência passando 18/18 em todas; níveis da rubrica de 0 a 10. O gate `build` passou.

**Tests**: none
**Gate**: build

**Commit**: `content: trilha ai engineer`

---

### Phase 11: Trilhas Full Stack e Data Engineer - tarefas

#### T66: Template e grader Full Stack

**What**: `templates/full-stack`: API de reservas em TypeScript, grader caixa-preta por HTTP e o mesmo `grade.yml`.
**Where**: `templates/full-stack/`
**Depends on**: T64
**Reuses**: T61-T64
**Requirement**: CHAL-07, CHAL-12
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Grader passa na solução de referência e falha nos stubs
- [x] Gate passa: `cd templates/<trilha>/grader && uv run pytest`

**Tests**: integration
**Gate**: quick-grader

**Commit**: `feat(templates): trilha full stack`

---

#### T67: Conteúdo Full Stack

**What**: `content/full-stack/` (questões, desafio, rubrica).
**Where**: `content/full-stack/`
**Depends on**: T66
**Reuses**: T65
**Requirement**: THEO-01, CHAL-07, REV-07
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] `pnpm content:sync` aceita o conteúdo

**Status (2026-12-11)**: `content/full-stack/challenge.yaml` com 6 variantes de `schedule` (slot, duração máxima, horário de funcionamento e intervalo) e as 3 etapas com instruções pt/en; `content/full-stack/rubric.yaml` com o critério da trilha, "Contrato da API e validação de entrada" (REV-07). As 46 questões pt/en ficam no repositório privado (`full-stack/questions.yaml`, commit `25c1e91`), no formato do sync (`answer`, `text: {pt, en}`). Validação: cada variante válida contra o `skillproof.config.schema.json` e a solução de referência passando 18/18 em todas; testes e `allowedFiles` de cada etapa iguais aos do grader e do `skillproof.config.json`; os cinco marcadores presentes no `STEPS.md` e nas instruções. No Postgres de e2e, com o banco copiado para `content/full-stack/`: `FULL_STACK: 46 questões, 46 versões novas` e, rodado de novo, `0 versões novas`.

**Tests**: none
**Gate**: build

**Commit**: `content: trilha full stack`

---

#### T68: Template e grader Data Engineer

**What**: `templates/data-engineer`: ETL de CSVs para DuckDB como CLI que grava num volume; grader lê o DuckDB em outro container.
**Where**: `templates/data-engineer/`
**Depends on**: T64
**Reuses**: T61-T64
**Requirement**: CHAL-07, CHAL-12
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] Grader passa na solução de referência e falha nos stubs
- [x] Gate passa: `cd templates/<trilha>/grader && uv run pytest`

**Tests**: integration
**Gate**: quick-grader

**Commit**: `feat(templates): trilha data engineer`

---

#### T69: Conteúdo Data Engineer

**What**: `content/data-engineer/` (questões, desafio, rubrica).
**Where**: `content/data-engineer/`
**Depends on**: T68
**Reuses**: T65
**Requirement**: THEO-01, CHAL-07, REV-07
**Owner**: Matheus (IA, conteúdo e templates)

**Done when**:

- [x] `pnpm content:sync` aceita o conteúdo

**Status (2026-12-11)**: `content/data-engineer/challenge.yaml` com 6 variantes (`csv`: separador de campos, separador decimal e formato de data; `statuses`, de 3 a 6) e as 3 etapas com instruções pt/en; os status válidos não têm marcador e ficam só no `skillproof.config.json`. `content/data-engineer/rubric.yaml` com o critério da trilha, "Qualidade dos dados e reprocessamento sem duplicar" (REV-07). As 46 questões pt/en ficam no repositório privado (`data-engineer/questions.yaml`, commit `3e7643d`), no formato do sync (`answer`, `text: {pt, en}`). Validação: cada variante válida contra o `skillproof.config.schema.json` (inclusive a regra de `,` só com decimal `.`) e a solução de referência passando 21/21 em todas; testes e `allowedFiles` de cada etapa iguais aos do grader e do `skillproof.config.json`; os três marcadores presentes no `STEPS.md` e nas instruções. No Postgres de e2e, com o banco copiado para `content/data-engineer/`: `DATA_ENGINEER: 46 questões, 46 versões novas` e, rodado de novo, `0 versões novas`.

**Tests**: none
**Gate**: build

**Commit**: `content: trilha data engineer`

---

### Phase 12: Web: base, conta e painel - tarefas

#### T70: Layout e selo do modo demo

**What**: Shell com sidebar e top bar do design e o selo "Modo demo" em todas as telas quando `GET /config` indica.
**Where**: `frontend/src/app/layout.tsx`
**Depends on**: T9
**Reuses**: telas de `frontend/design/exports/`
**Requirement**: DEMO-02
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: selo aparece com modo demo e some sem
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): layout e selo do modo demo`

---

#### T71: Sessão e redirecionamento

**What**: Cliente da API com cookies, refresh automático uma vez e redirecionamento para o login em 401.
**Where**: `frontend/src/lib/api/browser.ts`
**Depends on**: T70
**Reuses**: `frontend/src/lib/api/client.ts`
**Requirement**: AUTH-07
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: 401 tenta refresh e depois leva ao login
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): sessao e redirecionamento`

---

#### T72: Tela de cadastro

**What**: Formulário com as mensagens de e-mail duplicado ("E-mail já cadastrado. Entre com a sua senha.") e senha curta, que leva ao `/login` com um aviso de sucesso depois de criar a conta (AD-010), e o painel "Antes de começar". O cabeçalho público fica em `frontend/src/components/public-header.tsx` e o formulário em `frontend/src/features/signup/signup-form.tsx`.
**Where**: `frontend/src/app/signup/page.tsx`
**Depends on**: T71
**Reuses**: tela 02 do design
**Requirement**: AUTH-01, AUTH-02, AUTH-03
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: cada mensagem aparece para o código de erro da API
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela de cadastro`

---

#### T73: Tela de login

**What**: Formulário com o estado de login bloqueado e o horário de liberação (hora local, HH:mm; o botão reabilita sozinho na hora). O formulário fica em `frontend/src/features/login/login-form.tsx`.
**Where**: `frontend/src/app/login/page.tsx`
**Depends on**: T72
**Reuses**: estado 00 do design
**Requirement**: AUTH-05, AUTH-06
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: bloqueio mostra o horário
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela de login`

---

#### T74: Dashboard

**What**: Estados: sem tentativa, em andamento, em carência (data de fim), certificado emitido e pausada.
**Where**: `frontend/src/app/dashboard/page.tsx`
**Depends on**: T73
**Reuses**: estados 01-04 do design
**Requirement**: ATT-03, ATT-09
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: cada estado com o exemplo do mock
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): dashboard`

---

#### T75: Escolha da trilha e GitHub

**What**: Três trilhas, aviso de GitHub não conectado e mensagens do OAuth.
**Where**: `frontend/src/app/tracks/page.tsx`
**Depends on**: T74
**Reuses**: tela 03 do design
**Requirement**: ATT-01, GH-03, GH-04, CHAL-01
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: cada mensagem do OAuth; iniciar trilha chama a API
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): escolha da trilha e github`

---

#### T76: Telas do admin

**What**: Lista com filtros, detalhe, revogação com motivo e zerar carência.
**Where**: `frontend/src/app/admin/`
**Depends on**: T75
**Reuses**: estados 18-20 do design
**Requirement**: ADM-01, ADM-02, ADM-03, ADM-04
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: filtros viram parâmetros da API; revogar exige motivo
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): telas do admin`

---

### Phase 13: Web: jornada do candidato - tarefas

#### T77: Hook de integridade

**What**: `useIntegrity`: troca de aba e perda de foco (com horário de saída e de volta), bloqueio de copiar, selecionar e menu de contexto, e bloqueio de colar, enviando os sinais.
**Where**: `frontend/src/hooks/use-integrity.ts`
**Depends on**: T71
**Reuses**: -
**Requirement**: INT-01, INT-05, DEF-07
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: cada evento gera o sinal; copiar e colar são impedidos
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): hook de integridade`

---

#### T78: Tela da teoria

**What**: Questão com timer do servidor, sem voltar, estados de carregando, questão expirada e resultado da etapa.
**Where**: `frontend/src/app/attempt/theory/page.tsx`
**Depends on**: T77
**Reuses**: tela 04 v2 e estados 05-07 do design
**Requirement**: THEO-02, THEO-04, THEO-05, THEO-06
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: timer vem da API; questão expirada mostra o aviso; não há botão de voltar
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela da teoria`

---

#### T79: Tela do code challenge

**What**: Termo, criando repositório, erro de criação, etapas (bloqueada, em andamento, aguardando pipeline, recusada por arquivos, recusada por testes, concluída), timer e encerrado.
**Where**: `frontend/src/app/attempt/challenge/page.tsx`
**Depends on**: T78
**Reuses**: telas 05-06 e estados 08-12 do design
**Requirement**: CHAL-05, CHAL-06, CHAL-10, CHAL-11, CHAL-13, CHAL-24
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: cada estado com o exemplo do mock
- [x] Gate passa: `pnpm --dir frontend exec vitest run` (147 de 147; build, typecheck e lint verdes)

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela do code challenge`

---

#### T80: Tela da análise

**What**: Analisando e pausado.
**Where**: `frontend/src/app/attempt/analysis/page.tsx`
**Depends on**: T79
**Reuses**: estados 04 e 13 do design
**Requirement**: ATT-09
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: os dois estados
- [x] Gate passa: `pnpm --dir frontend exec vitest run` (163 de 163; build, typecheck e lint verdes)

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela da analise`

---

#### T81: Tela da defesa

**What**: Prazo de 24 h, conversa com timer por resposta, colar bloqueado e concluída.
**Where**: `frontend/src/app/attempt/defense/page.tsx`
**Depends on**: T80
**Reuses**: tela 07 e estados 14-15 do design
**Requirement**: DEF-01, DEF-07, DEF-13
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: prazo mostrado; recarregar mostra a conversa; colar bloqueado
- [x] Gate passa: `pnpm --dir frontend exec vitest run` (179 de 179; build, typecheck e lint verdes)

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela da defesa`

---

#### T82: Tela do resultado

**What**: Aprovado com CTA do certificado e reprovado com notas e data da carência.
**Where**: `frontend/src/app/attempt/result/page.tsx`
**Depends on**: T81
**Reuses**: tela 08 e estado 16 do design
**Requirement**: RES-04
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: os dois estados com a decomposição das notas
- [x] Gate passa: `pnpm --dir frontend exec vitest run` (187 de 187; build, typecheck e lint verdes)

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela do resultado`

---

#### T83: Tela do certificado

**What**: Detalhes, Baixar PDF e copiar link de verificação.
**Where**: `frontend/src/app/certificate/page.tsx`
**Depends on**: T82
**Reuses**: estado 17 do design
**Requirement**: CERT-04
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: link de verificação e download do PDF
- [x] Gate passa: `pnpm --dir frontend exec vitest run` (197 de 197; build, typecheck e lint do frontend verdes)

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): tela do certificado`

---

#### T84: Página de verificação

**What**: `/verify/[code]` renderizada no servidor: Válido, Revogado, Expirado, Assinatura inválida, Não encontrado (404) e evidências com linha do tempo.
**Where**: `frontend/src/app/verify/[code]/page.tsx`
**Depends on**: T83
**Reuses**: tela 10 e estados 21-24 do design
**Requirement**: VER-01, VER-04, I18N-01, I18N-02
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: cada status; código inexistente devolve 404; idioma pelo navegador
- [x] Gate passa: `pnpm --dir frontend exec vitest run`

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): pagina de verificacao`

---

#### T90: Botões da página inicial

**What**: Na página inicial, os botões Criar conta (`/signup`), Entrar (`/login`) e Verificar um certificado, que abre o campo do código e leva a `/verify/<código>`. A landing completa da captura 01 (como funciona, trilhas, exemplo de certificado) e o atalho para o dashboard do usuário logado ficam para uma tarefa futura.
**Where**: `frontend/src/app/page.tsx`
**Depends on**: T84
**Reuses**: `CodeForm` de `frontend/src/features/verify/`, `PRIMARY_BUTTON` e `SECONDARY_BUTTON`, captura 01-landing
**Requirement**: Screens: Landing (estado visitante)
**Owner**: Vandilson (Next.js)

**Done when**:

- [x] Teste: visitante vê Criar conta, Entrar e Verificar um certificado com os destinos certos
- [x] Gate passa: `pnpm --dir frontend exec vitest run` (241 de 241; typecheck e lint do frontend verdes)

**Tests**: unit
**Gate**: quick-web

**Commit**: `feat(web): botoes de entrar, criar conta e verificar na pagina inicial`

---

### Phase 14: Infra e entrega - tarefas

#### T85: Imagens Docker dos apps

**What**: Dockerfiles de produção do web, api e ai.
**Where**: `infra/docker/`
**Depends on**: T84
**Reuses**: -
**Requirement**: AD-004
**Owner**: Caio (NestJS)

**Done when**:

- [x] As três imagens constroem e sobem localmente

**Tests**: none
**Gate**: build

**Commit**: `build: imagens docker dos tres apps`

---

#### T86: Provisionar a Azure

**What**: `infra/azure-setup.sh`: ambiente `demo` do Container Apps, os três apps (ai com ingress interno), ACR e Key Vault com os segredos.
**Where**: `infra/azure-setup.sh`
**Depends on**: T85
**Reuses**: -
**Requirement**: AD-004
**Owner**: Caio (NestJS)

**Done when**:

- [ ] Script idempotente cria o ambiente com os créditos da equipe

**Tests**: none
**Gate**: build

**Commit**: `build: provisionamento da azure`

---

#### T87: Deploy contínuo

**What**: `.github/workflows/deploy.yml`: build e push no ACR, `prisma migrate deploy` pela conexão direta, `pnpm content:sync`, atualização dos três apps.
**Where**: `.github/workflows/deploy.yml`
**Depends on**: T86
**Reuses**: T85, T86
**Requirement**: AD-004
**Owner**: Caio (NestJS)

**Done when**:

- [ ] Push na `main` publica o ambiente `demo`

**Tests**: none
**Gate**: build

**Commit**: `ci: deploy na azure`

---

#### T88: Seed do admin e dados da demo

**What**: Script que cria o usuário admin e dados de exemplo para o painel.
**Where**: `backend/prisma/seed.ts`
**Depends on**: T87
**Reuses**: -
**Requirement**: ADM-05
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e: admin do seed acessa rotas de admin
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `feat(api): seed do admin e da demo`

---

#### T89: Contrato completo

**What**: O teste de contrato passa a exigir que toda operação do `api.openapi.yaml` esteja implementada.
**Where**: `backend/test/contract.e2e-spec.ts` (modificar)
**Depends on**: T88
**Reuses**: T11
**Requirement**: AD-006
**Owner**: Caio (NestJS)

**Done when**:

- [x] e2e falha se faltar uma operação do YAML
- [x] Gate passa: `pnpm --dir backend exec vitest run --project unit && pnpm --dir backend exec vitest run --project e2e`

**Tests**: e2e
**Gate**: full

**Commit**: `test(api): contrato completo contra o openapi`

---

## Checks

**C1** - WHEN um visitante envia nome, e-mail válido e senha com 8 ou mais caracteres THEN o sistema SHALL criar a conta sem abrir sessão, e o frontend SHALL levar o usuário ao login para entrar com a senha (AUTH-01, AC 1)
Proof: run api-e2e | ✓ AUTH-01
Proof: run web | ✓ AUTH-01

**C2** - IF o e-mail já está cadastrado THEN o sistema SHALL recusar o cadastro com a mensagem "E-mail já cadastrado. Entre com a sua senha." (AUTH-02, AC 2)
Proof: run api-e2e | ✓ AUTH-02
Proof: run web | ✓ AUTH-02

**C3** - IF a senha tem menos de 8 caracteres THEN o sistema SHALL recusar o cadastro indicando o mínimo de 8 caracteres (AUTH-03, AC 3)
Proof: run api-e2e | ✓ AUTH-03
Proof: run web | ✓ AUTH-03

**C4** - The system SHALL armazenar senhas apenas como hash argon2id (AUTH-04, AC 4)
Proof: run api-e2e | ✓ AUTH-04

**C5** - WHEN o usuário faz login com credenciais corretas THEN o sistema SHALL emitir um JWT de acesso válido por 15 minutos e um refresh token (AUTH-05, AC 5)
Proof: run api-e2e | ✓ AUTH-05
Proof: run web | ✓ AUTH-05

**C6** - IF um e-mail acumula 5 senhas erradas consecutivas THEN o sistema SHALL bloquear novos logins desse e-mail por 15 minutos (AUTH-06, AC 6)
Proof: run api-e2e | ✓ AUTH-06
Proof: run web | ✓ AUTH-06

**C7** - WHEN uma rota autenticada recebe um JWT ausente ou expirado THEN o sistema SHALL responder 401 e o frontend SHALL levar o usuário para o login (AUTH-07, AC 7)
Proof: run api-e2e | ✓ AUTH-07
Proof: run web | ✓ AUTH-07

**C8** - WHEN o usuário autenticado usa "Conectar GitHub" THEN o sistema SHALL iniciar o OAuth do GitHub pedindo os escopos `public_repo` e `admin:repo_hook` (GH-01, AC 1)
Proof: run api-e2e | ✓ GH-01

**C9** - WHEN o OAuth retorna com sucesso THEN o sistema SHALL vincular o login do GitHub à conta e guardar o token criptografado (GH-02, AC 2)
Proof: run api-e2e | ✓ GH-02

**C10** - IF o usuário nega a autorização ou o OAuth falha THEN o sistema SHALL manter a conta sem vínculo e mostrar "Não foi possível conectar ao GitHub" com a opção de tentar de novo (GH-03, AC 3)
Proof: run api-e2e | ✓ GH-03
Proof: run web | ✓ GH-03

**C11** - IF a conta do GitHub já está vinculada a outro usuário THEN o sistema SHALL recusar o vínculo com a mensagem "Esta conta do GitHub já está em uso" (GH-04, AC 4)
Proof: run api-e2e | ✓ GH-04
Proof: run web | ✓ GH-04

**C12** - WHEN o usuário sem tentativa ativa, sem carência e sem certificado válido escolhe uma das roles Full Stack Engineer, AI Engineer ou Data Engineer THEN o sistema SHALL criar uma tentativa nessa role no estado `THEORY` (ATT-01, AC 1)
Proof: run api-e2e | ✓ ATT-01

**C13** - WHILE o usuário tem uma tentativa ativa o sistema SHALL impedir a criação de outra tentativa, em qualquer role (ATT-02, AC 2)
Proof: run api-e2e | ✓ ATT-02

**C14** - WHILE o usuário está em carência o sistema SHALL impedir novas tentativas e mostrar a data e hora em que a carência termina (ATT-03, AC 3)
Proof: run api-e2e | ✓ ATT-03

**C15** - WHEN uma tentativa termina reprovada THEN o sistema SHALL iniciar uma carência de 3 dias para o usuário, valendo para todas as roles (ATT-04, AC 4)
Proof: run api-unit | ✓ ATT-04

**C16** - WHILE o usuário tem um certificado válido o sistema SHALL impedir novas tentativas em qualquer role (ATT-05, AC 5)
Proof: run api-e2e | ✓ ATT-05

**C17** - WHEN o usuário reprova pela primeira vez em uma etapa THEN o sistema SHALL permitir refazer essa mesma etapa uma vez (ATT-06, AC 6)
Proof: run api-unit | ✓ ATT-06

**C18** - WHEN o usuário reprova pela segunda vez na mesma etapa THEN o sistema SHALL encerrar a tentativa como `FAILED` (ATT-07, AC 7)
Proof: run api-unit | ✓ ATT-07

**C19** - The system SHALL aceitar apenas as transições de estado `THEORY → CHALLENGE → ANALYZING → DEFENSE → EVALUATING → APPROVED|FAILED`, mais `PAUSED` a partir de qualquer estado assíncrono, e recusar qualquer outra (ATT-08, AC 8)
Proof: run api-unit | ✓ ATT-08

**C20** - WHILE a tentativa está em `PAUSED` o sistema SHALL mostrar ao candidato "Sua avaliação está pausada por um problema técnico; nenhuma nota foi perdida" (ATT-09, AC 9)
Proof: run api-e2e | ✓ ATT-09
Proof: run web | ✓ ATT-09

**C21** - WHILE a tentativa está em `PAUSED` o sistema SHALL congelar todos os prazos da tentativa e, ao sair de `PAUSED`, retomá-los com o tempo que restava (ATT-10, AC 10)
Proof: run api-unit | ✓ ATT-10

**C22** - WHEN a etapa teórica começa THEN o sistema SHALL sortear 15 questões de múltipla escolha do banco da role, que tem 40 ou mais questões (THEO-01, AC 1)
Proof: run api-e2e | ✓ THEO-01

**C23** - The system SHALL mostrar uma questão por vez, com as alternativas em ordem embaralhada por candidato (THEO-02, AC 2)
Proof: run api-unit | ✓ THEO-02

**C24** - The system SHALL dar 3 minutos por questão, contados no servidor (THEO-03, AC 3)
Proof: run api-e2e | ✓ THEO-03

**C25** - WHEN o candidato confirma uma resposta THEN o sistema SHALL registrá-la e mostrar a próxima questão, sem permitir voltar à anterior (THEO-04, AC 4)
Proof: run api-e2e | ✓ THEO-04

**C26** - IF o tempo de uma questão acaba sem resposta THEN o sistema SHALL registrar a questão como errada e mostrar a próxima (THEO-05, AC 5)
Proof: run api-e2e | ✓ THEO-05

**C27** - WHEN o candidato recarrega a página ou volta depois de perder a conexão THEN o sistema SHALL mostrar a questão atual com o tempo restante contado no servidor (THEO-06, AC 6)
Proof: run api-e2e | ✓ THEO-06

**C28** - WHEN a 15ª questão é respondida ou expira THEN o sistema SHALL calcular a nota como acertos / 15 × 100 (THEO-07, AC 7)
Proof: run api-unit | ✓ THEO-07

**C29** - IF a nota teórica é menor que 60 THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (THEO-08, AC 8)
Proof: run api-unit | ✓ THEO-08

**C30** - WHEN a nota teórica é 60 ou maior THEN o sistema SHALL mover a tentativa para `CHALLENGE` (THEO-09, AC 9)
Proof: run api-e2e | ✓ THEO-09

**C31** - WHEN o candidato refaz a etapa teórica THEN o sistema SHALL sortear um novo conjunto de 15 questões (THEO-10, AC 10)
Proof: run api-unit | ✓ THEO-10

**C32** - The system SHALL nunca enviar ao navegador o gabarito de uma questão (THEO-11, AC 11)
Proof: run api-e2e | ✓ THEO-11

**C33** - IF o usuário não conectou o GitHub THEN o sistema SHALL bloquear o início do desafio e oferecer "Conectar GitHub" (CHAL-01, AC 1)
Proof: run api-e2e | ✓ CHAL-01
Proof: run web | ✓ CHAL-01

**C34** - WHEN o candidato aceita o termo de publicidade ("o repositório e as evidências da avaliação serão públicos") e usa "Iniciar desafio" THEN o sistema SHALL criar, via Octokit, um repositório **público** na conta do candidato a partir do template da role (CHAL-02, AC 2)
Proof: run api-e2e | ✓ CHAL-02
Proof: run web | ✓ CHAL-02

**C35** - WHEN o repositório é criado THEN o sistema SHALL gravar no repositório a configuração derivada da seed da tentativa e o `STEPS.md` personalizado, e registrar o SHA base do template (CHAL-03, AC 3)
Proof: run api-e2e | ✓ CHAL-03

**C36** - WHEN o repositório é criado THEN o sistema SHALL criar, via Octokit, um webhook de push apontando para a API (CHAL-04, AC 4)
Proof: run api-e2e | ✓ CHAL-04

**C37** - WHEN o repositório e o webhook estão prontos THEN o sistema SHALL iniciar um prazo de 1 hora contado no servidor e mostrar o tempo restante (CHAL-05, AC 5)
Proof: run api-e2e | ✓ CHAL-05
Proof: run web | ✓ CHAL-05

**C38** - IF a criação do repositório ou do webhook falha THEN o sistema SHALL não iniciar o prazo e mostrar o erro com a opção de tentar de novo (CHAL-06, AC 6)
Proof: run api-e2e | ✓ CHAL-06
Proof: run web | ✓ CHAL-06

**C39** - The system SHALL dividir o desafio em 3 etapas sequenciais, cada uma com instruções, lista de arquivos permitidos e testes próprios (CHAL-07, AC 7)
Proof: run api-e2e | ✓ CHAL-07

**C40** - WHEN o webhook recebe um push na branch padrão THEN o sistema SHALL registrar o SHA e o horário de recebimento no servidor (CHAL-08, AC 8)
Proof: run api-e2e | ✓ CHAL-08

**C41** - WHEN o candidato usa "Enviar etapa N" THEN o sistema SHALL avaliar o último SHA registrado para essa tentativa (CHAL-09, AC 9)
Proof: run api-e2e | ✓ CHAL-09
Proof: run web | ✓ CHAL-09

**C42** - IF o diff entre o SHA base e o SHA avaliado, obtido via API de compare do GitHub, contém um arquivo fora da lista permitida da etapa N THEN o sistema SHALL recusar o envio, listar os arquivos proibidos e manter a etapa N em andamento (CHAL-10, AC 10)
Proof: run api-e2e | ✓ CHAL-10
Proof: run web | ✓ CHAL-10

**C43** - WHILE o workflow `.github/workflows/grade.yml` do SHA avaliado ainda está rodando o sistema SHALL mostrar "Aguardando pipeline" na etapa N (CHAL-11, AC 11)
Proof: run api-e2e | ✓ CHAL-11
Proof: run web | ✓ CHAL-11

**C44** - The system SHALL obter o resultado dos testes somente pela API do GitHub, lendo o run de `.github/workflows/grade.yml` daquele SHA e o artefato de resultados, e nunca de um valor enviado ao sistema pelo repositório ou pelo candidato (CHAL-12, AC 12)
Proof: run api-e2e | ✓ CHAL-12

**C45** - IF algum teste da etapa N falhou THEN o sistema SHALL recusar o avanço, listar os nomes dos testes que falharam e manter a etapa N em andamento (CHAL-13, AC 13)
Proof: run api-e2e | ✓ CHAL-13
Proof: run web | ✓ CHAL-13

**C46** - WHEN o diff está dentro da lista permitida e 100% dos testes da etapa N passaram THEN o sistema SHALL marcar a etapa N como concluída e liberar a etapa N+1 (CHAL-14, AC 14)
Proof: run api-e2e | ✓ CHAL-14

**C47** - The system SHALL não contar envios recusados como tentativa e não pausar o prazo por causa deles (CHAL-15, AC 15)
Proof: run api-e2e | ✓ CHAL-15

**C48** - IF um push chega depois do prazo, pelo horário de recebimento ou pelo `created_at` do run THEN o sistema SHALL registrá-lo e ignorá-lo na avaliação (CHAL-16, AC 16)
Proof: run api-e2e | ✓ CHAL-16

**C49** - WHEN o candidato usa "Finalizar desafio" ou o prazo termina THEN o sistema SHALL encerrar o desafio, fixar o último SHA recebido dentro do prazo como SHA final e mover a tentativa para `ANALYZING` (CHAL-17, AC 17)
Proof: run api-e2e | ✓ CHAL-17
Proof: run web | ✓ CHAL-17

**C50** - The system SHALL calcular a parte de testes do desafio como 20 pontos por etapa concluída, até 60 (CHAL-18, AC 18)
Proof: run api-unit | ✓ CHAL-18

**C51** - WHEN o candidato refaz a etapa de desafio THEN o sistema SHALL criar um novo repositório com uma nova seed (CHAL-19, AC 19)
Proof: run api-e2e | ✓ CHAL-19

**C52** - The system SHALL nunca alterar o conteúdo do repositório do candidato depois do commit de configuração inicial (CHAL-20, AC 20)
Proof: run api-e2e | ✓ CHAL-20

**C53** - WHEN a tentativa entra em `ANALYZING` THEN o sistema SHALL buscar via Octokit os arquivos do SHA final e enviá-los ao serviço de IA junto com o enunciado, a seed, o resultado dos testes e a rubrica (REV-01, AC 1)
Proof: run api-e2e | ✓ REV-01

**C54** - WHEN o serviço de IA conclui a análise THEN o sistema SHALL registrar uma nota de 0 a 40 por rubrica, com justificativa por critério que cite arquivos do código (REV-02, AC 2)
Proof: run ai | test_rev_02 PASSED

**C55** - WHEN a análise conclui THEN o sistema SHALL registrar os pontos de investigação da defesa, cada um ancorado a arquivo e linhas do código (REV-03, AC 3)
Proof: run ai | test_rev_03 PASSED

**C56** - WHEN a nota do desafio, testes + review, é 60 ou maior THEN o sistema SHALL mover a tentativa para `DEFENSE` (REV-04, AC 4)
Proof: run api-e2e | ✓ REV-04

**C57** - IF a nota do desafio é menor que 60 THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (REV-05, AC 5)
Proof: run api-e2e | ✓ REV-05

**C58** - IF o serviço de IA falha 3 vezes seguidas THEN o sistema SHALL mover a tentativa para `PAUSED` e criar um alerta para o admin (REV-06, AC 6)
Proof: run api-e2e | ✓ REV-06

**C59** - The system SHALL avaliar o código com a rubrica da role da tentativa, 25% por critério: corretude e casos de borda; design e organização; legibilidade e tratamento de erros; e o critério da role - AI Engineer: avaliação e custo do uso de LLM; Data Engineer: qualidade dos dados e reprocessamento sem duplicar; Full Stack Engineer: contrato da API e validação de entrada (REV-07, AC 7)
Proof: run ai | test_rev_07 PASSED

**C60** - WHILE a tentativa está em `DEFENSE` e a defesa não começou o sistema SHALL mostrar o prazo de 24 horas para iniciá-la (DEF-01, AC 1)
Proof: run api-e2e | ✓ DEF-01

**C61** - IF a defesa não é iniciada em 24 horas após a liberação THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (DEF-02, AC 2)
Proof: run api-e2e | ✓ DEF-02

**C62** - WHEN o candidato inicia a defesa THEN o sistema SHALL conduzir 6 perguntas em texto, uma de cada vez (DEF-03, AC 3)
Proof: run api-e2e | ✓ DEF-03

**C63** - The system SHALL gerar cada pergunta a partir do código do SHA final, citando arquivo e trecho, e das respostas anteriores do candidato (DEF-04, AC 4)
Proof: run ai | test_def_04 PASSED

**C64** - The system SHALL dar 4 minutos por resposta, contados no servidor (DEF-05, AC 5)
Proof: run api-e2e | ✓ DEF-05

**C65** - IF o tempo de uma resposta acaba THEN o sistema SHALL registrar a resposta vazia e seguir para a próxima pergunta (DEF-06, AC 6)
Proof: run api-e2e | ✓ DEF-06

**C66** - The system SHALL bloquear colar no campo de resposta e registrar cada tentativa de colar como sinal de integridade (DEF-07, AC 7)
Proof: run web | ✓ DEF-07
Proof: run api-e2e | ✓ DEF-07

**C67** - WHEN a 6ª resposta é registrada THEN o sistema SHALL avaliar a defesa com a rubrica: compreensão do próprio código 25%, justificativa das decisões 25%, domínio dos conceitos 20%, identificar problemas 15%, propor melhorias 15% (DEF-08, AC 8)
Proof: run api-unit | ✓ DEF-08

**C68** - The system SHALL registrar para cada critério uma nota e uma justificativa que cite as respostas do candidato (DEF-09, AC 9)
Proof: run ai | test_def_09 PASSED

**C69** - The system SHALL instruir o avaliador a julgar o conteúdo técnico, não a fluência, o tamanho ou a escrita da resposta (DEF-10, AC 10)
Proof: run ai | test_def_10 PASSED

**C70** - IF a nota da defesa é menor que 60 THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (DEF-11, AC 11)
Proof: run api-e2e | ✓ DEF-11

**C71** - WHEN o candidato refaz a defesa THEN o sistema SHALL gerar novas perguntas sobre o mesmo SHA final (DEF-12, AC 12)
Proof: run api-e2e | ✓ DEF-12

**C72** - WHEN o candidato recarrega a página durante a defesa THEN o sistema SHALL mostrar a conversa até ali e a pergunta atual com o tempo restante (DEF-13, AC 13)
Proof: run api-e2e | ✓ DEF-13

**C73** - WHEN o candidato ganha a 2ª tentativa da defesa THEN o sistema SHALL abrir uma nova janela de 24 horas para iniciá-la (DEF-14, AC 14)
Proof: run api-e2e | ✓ DEF-14

**C74** - WHEN a defesa é avaliada THEN o sistema SHALL calcular a nota final como 0,2 × teoria + 0,4 × desafio + 0,4 × defesa, arredondada para inteiro (RES-01, AC 1)
Proof: run api-unit | ✓ RES-01

**C75** - WHEN a nota final é 70 ou maior e nenhuma etapa ficou abaixo de 60 THEN o sistema SHALL mover a tentativa para `APPROVED` (RES-02, AC 2)
Proof: run api-unit | ✓ RES-02

**C76** - IF a nota final é menor que 70 THEN o sistema SHALL mover a tentativa para `FAILED` e iniciar a carência (RES-03, AC 3)
Proof: run api-e2e | ✓ RES-03

**C77** - WHEN o resultado é definido THEN o sistema SHALL mostrar ao candidato a nota de cada etapa, a nota final e as notas por critério (RES-04, AC 4)
Proof: run api-e2e | ✓ RES-04

**C78** - WHEN a tentativa entra em `APPROVED` THEN o sistema SHALL emitir um certificado com código único não sequencial, válido por 2 anos (CERT-01, AC 1)
Proof: run api-unit | ✓ CERT-01

**C79** - The system SHALL assinar com Ed25519 o payload canônico do certificado: código, nome, role, notas, datas, URL do repositório e SHA final (CERT-02, AC 2)
Proof: run api-unit | ✓ CERT-02

**C80** - The system SHALL publicar a chave pública de verificação em uma URL pública fixa (CERT-03, AC 3)
Proof: run api-e2e | ✓ CERT-03

**C81** - WHEN o candidato usa "Baixar PDF" THEN o sistema SHALL gerar um PDF de uma página com nome, role, data, validade, nota final, nota de cada etapa, SHA final avaliado, código e um QR code que aponta para `/verify/<código>` (CERT-04, AC 4)
Proof: run api-e2e | ✓ CERT-04

**C82** - WHEN um certificado é emitido THEN o sistema SHALL travar a role do usuário, impedindo a certificação em outra role (CERT-05, AC 5)
Proof: run api-e2e | ✓ CERT-05

**C83** - WHEN qualquer pessoa, sem login, abre `/verify/<código>` de um certificado existente THEN o sistema SHALL mostrar o status (Válido, Revogado ou Expirado), o nome, a role, as datas de emissão e validade e a nota final (VER-01, AC 1)
Proof: run api-e2e | ✓ VER-01
Proof: run web | ✓ VER-01

**C84** - WHEN a página de verificação carrega THEN o sistema SHALL verificar a assinatura Ed25519 e mostrar o resultado da verificação e o hash do payload (VER-02, AC 2)
Proof: run api-e2e | ✓ VER-02

**C85** - IF a assinatura não confere THEN o sistema SHALL mostrar o status "Assinatura inválida" no lugar de Válido (VER-03, AC 3)
Proof: run api-e2e | ✓ VER-03

**C86** - IF o código não existe THEN o sistema SHALL mostrar "Certificado não encontrado" com status HTTP 404 (VER-04, AC 4)
Proof: run api-e2e | ✓ VER-04
Proof: run web | ✓ VER-04

**C87** - The system SHALL mostrar na verificação o link do repositório e o SHA final avaliado (VER-05, AC 5)
Proof: run api-e2e | ✓ VER-05

**C88** - The system SHALL mostrar na verificação a nota de cada etapa e as notas e justificativas por critério do code review e da defesa (VER-06, AC 6)
Proof: run api-e2e | ✓ VER-06

**C89** - The system SHALL mostrar na verificação o resultado dos testes de cada etapa do desafio (nome do teste, passou ou falhou), sem mostrar o código dos testes (VER-07, AC 7)
Proof: run api-e2e | ✓ VER-07

**C90** - The system SHALL mostrar na verificação as perguntas da defesa, as respostas do candidato e a justificativa da IA (VER-08, AC 8)
Proof: run api-e2e | ✓ VER-08

**C91** - The system SHALL mostrar na verificação a linha do tempo da tentativa com horários do servidor: início, cada push aceito, envio de cada etapa, encerramento do desafio, defesa e emissão (VER-09, AC 9)
Proof: run api-e2e | ✓ VER-09

**C92** - The system SHALL mostrar da etapa teórica apenas a nota, nunca as questões (VER-10, AC 10)
Proof: run api-e2e | ✓ VER-10

**C93** - The system SHALL nunca mostrar sinais de integridade na verificação pública (VER-11, AC 11)
Proof: run api-e2e | ✓ VER-11

**C94** - WHEN o certificado passa da data de validade THEN o sistema SHALL mostrar o status Expirado (VER-12, AC 12)
Proof: run api-unit | ✓ VER-12

**C95** - WHEN o idioma preferido do navegador começa com `pt` THEN o sistema SHALL mostrar a interface, a página de verificação e o PDF em Português (I18N-01, AC 1)
Proof: run web | ✓ I18N-01
Proof: run api-e2e | ✓ I18N-01

**C96** - WHEN o idioma preferido do navegador não começa com `pt` THEN o sistema SHALL mostrar a interface, a página de verificação e o PDF em Inglês (I18N-02, AC 2)
Proof: run web | ✓ I18N-02
Proof: run api-e2e | ✓ I18N-02

**C97** - WHILE o candidato está na teoria ou na defesa o sistema SHALL registrar cada troca de aba ou perda de foco da janela, com horário (INT-01, AC 1)
Proof: run web | ✓ INT-01
Proof: run api-e2e | ✓ INT-01

**C98** - WHEN o desafio é encerrado THEN o sistema SHALL registrar um sinal se um único commit concentra mais de 80% das linhas alteradas do diff final (INT-02, AC 2)
Proof: run api-e2e | ✓ INT-02

**C99** - The system SHALL nunca alterar notas nem o resultado por causa de sinais de integridade (INT-03, AC 3)
Proof: run api-e2e | ✓ INT-03

**C100** - The system SHALL mostrar os sinais de integridade apenas para usuários admin (INT-04, AC 4)
Proof: run api-e2e | ✓ INT-04

**C101** - WHILE o candidato está na teoria ou na defesa o sistema SHALL bloquear copiar e selecionar o texto da questão ou da pergunta e o menu de contexto, e registrar cada tentativa de copiar como sinal de integridade (INT-05, AC 5)
Proof: run web | ✓ INT-05
Proof: run api-e2e | ✓ INT-05

**C102** - WHEN uma resposta da teoria é confirmada até 10 segundos depois de o candidato voltar à aba THEN o sistema SHALL registrar um sinal de integridade (INT-06, AC 6)
Proof: run api-e2e | ✓ INT-06

**C103** - WHERE `DEMO_MODE=true` the system SHALL usar 20 segundos por questão, 5 minutos de desafio, 60 segundos por resposta da defesa, 3 perguntas na defesa e carência zero (DEMO-01, AC 1)
Proof: run api-unit | ✓ DEMO-01

**C104** - WHERE `DEMO_MODE=true` the system SHALL mostrar um selo "Modo demo" em todas as telas (DEMO-02, AC 2)
Proof: run web | ✓ DEMO-02

**C105** - WHEN um admin abre o painel THEN o sistema SHALL listar as tentativas com filtros por role, status e presença de sinais de integridade (ADM-01, AC 1)
Proof: run api-e2e | ✓ ADM-01

**C106** - WHEN um admin abre uma tentativa THEN o sistema SHALL mostrar etapas, notas, sinais de integridade e alertas técnicos (ADM-02, AC 2)
Proof: run api-e2e | ✓ ADM-02

**C107** - WHEN um admin revoga um certificado informando um motivo THEN o sistema SHALL marcá-lo como Revogado e a verificação pública SHALL mostrar o status Revogado (ADM-03, AC 3)
Proof: run api-e2e | ✓ ADM-03

**C108** - WHEN um admin zera a carência de um usuário THEN o sistema SHALL permitir que esse usuário inicie uma nova tentativa (ADM-04, AC 4)
Proof: run api-e2e | ✓ ADM-04

**C109** - IF um usuário sem `role=ADMIN` acessa uma rota de admin THEN o sistema SHALL responder 403 (ADM-05, AC 5)
Proof: run api-e2e | ✓ ADM-05

**C110** - IF o candidato apaga o webhook do próprio repositório THEN o sistema SHALL obter o SHA da branch padrão via Octokit no envio da etapa e usar o `created_at` do run como horário (CHAL-21, edge case)
Proof: run api-e2e | ✓ CHAL-21

**C111** - IF o candidato faz force-push depois de uma etapa concluída THEN o sistema SHALL manter a avaliação já registrada para o SHA avaliado (CHAL-22, edge case)
Proof: run api-e2e | ✓ CHAL-22

**C112** - IF o candidato apaga o repositório depois da certificação THEN o sistema SHALL continuar exibindo na verificação o SHA, as notas e as evidências registradas (VER-13, edge case)
Proof: run api-e2e | ✓ VER-13

**C113** - IF o candidato envia uma etapa sem nenhum push novo THEN o sistema SHALL avaliar o SHA mais recente já registrado (CHAL-23, edge case)
Proof: run api-e2e | ✓ CHAL-23

**C114** - IF o GitHub não tem nenhum run de `grade.yml` para o SHA avaliado 10 minutos após o push THEN o sistema SHALL mostrar "Pipeline não encontrado para este commit" e manter a etapa em andamento (CHAL-24, edge case)
Proof: run api-e2e | ✓ CHAL-24
Proof: run web | ✓ CHAL-24

**C115** - WHEN o prazo do desafio termina durante a execução de um pipeline THEN o sistema SHALL aceitar o resultado desse pipeline se o push foi recebido dentro do prazo (CHAL-25, edge case)
Proof: run api-e2e | ✓ CHAL-25

---

## Handoff

The feature's live state, written as it happens - a compaction gives no warning.

**Settled mid-build:** 2026-12-09: as tarefas do `ai` (T3, T12, T44 em diante) começam antes do T1, só com o gate `cd ai && uv run pytest`; o `**Build**:` da raiz é conferido quando o T1 chegar na `develop`. - user: "opção B, pode instalar o pnpm e começar o T3"; 2026-12-10: publicar o Swagger em OpenAPI 3.1 para comparar os schemas completos da T11. - user: "3.1"
**Settled mid-build:** 2026-12-10: T26-T60 do backend (sem T48) por sub-agentes, um lote por fase, uma branch por fase encadeada, commit local por task com tasks.md/spec.md marcados. - user: "scope=tudo, mode=subagents, commits=true, branches=por-fase"
**Settled mid-build:** 2026-12-10: falha externa = 1 execução + 3 retries com backoff 2 s/8 s/32 s; pausa após a 4ª falha (design e spec linha 43), corrigir a T27. - user: "design"
**Dispatched:** 2026-12-10 lote F4 (T26-T31) em feat/api-base-tentativa-t26-t31 a partir de 75bf29f - returned (24e06da..fea3e6a); lote F5 (T32-T35) a partir de fea3e6a - interrompido, parcial (T32-T33 em 0de8b9c; T34 revertida, T35 não iniciada). Pilha de PRs #116-#119 (stack #120); pendências na issue #121 e subissues #122-#127.
**Settled mid-build:** 2026-12-11: Vandilson assume T49-T56 (#126); T36-T43 ficam com o Caio; a T49 lê o código por uma porta `ChallengeCodeSource` simulada nos testes, que a T36 implementa sobre o Octokit; dois PRs (T49-T53 e T21+T54-T56). Precedência do status do certificado (T21): INVALID_SIGNATURE > REVOKED > EXPIRED > VALID. - user: "sim, pode seguir assim, precedência aprovada"
**Dispatched:** 2026-12-11 lote F8 (T49-T56 + T21) em feat/api-analise-defesa-certificado-126 a partir de aa080ca - em andamento.
**Walked:** none
