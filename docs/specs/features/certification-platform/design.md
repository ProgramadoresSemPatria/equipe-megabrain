# Skillproof - Plataforma de Certificação com IA - Design

**Spec**: `docs/specs/features/certification-platform/spec.md`
**Context**: `docs/specs/features/certification-platform/context.md` (rodadas D1 a D3 e ponto 4)
**Status**: Approved
**Approved**: 2026-12-08 - user: "Q1 sim, Q2 sim, pode seguir para as tasks"

---

## Architecture Overview

Monorepo com três apps e um banco (AD-001, AD-004, AD-008):

- **`frontend` (Next.js):** só apresentação. Renderiza o que a API devolve, envia ações e eventos de integridade. Nenhuma regra de negócio roda aqui.
- **`backend` (NestJS):** dona de todo o estado e de todas as regras. É o único serviço que lê e grava no Postgres. Roda a fila de jobs (pg-boss), recebe os webhooks do GitHub, fala com o GitHub via Octokit e chama o serviço de IA.
- **`ai` (FastAPI):** sem estado e sem banco. Recebe tudo na requisição, chama o Claude e devolve JSON validado por schema.
- **PostgreSQL no Neon (Free):** tabelas relacionais para o que é filtrado ou entra em regra; JSONB para documentos (questões, respostas, justificativas, resultados de testes).
- **Repositório do candidato (GitHub):** criado a partir do template da trilha. O `grade.yml` roda os testes a cada push; a API lê o resultado pela API do GitHub (AD-003).

```mermaid
flowchart LR
    subgraph Browser
        W[frontend<br/>Next.js]
    end
    subgraph Azure Container Apps - ambiente demo
        API[backend<br/>NestJS + pg-boss]
        AI[ai<br/>FastAPI<br/>ingress interno]
    end
    DB[(Neon Postgres<br/>branch demo)]
    KV[Azure Key Vault]
    GH[GitHub API<br/>Octokit]
    REPO[Repo público do candidato<br/>grade.yml no Actions]
    CL[Claude API<br/>Haiku 5.5]

    W -- HTTPS + cookies --> API
    API -- Prisma pooled / pg-boss direct --> DB
    API -- HTTP interno --> AI
    AI --> CL
    API -- REST --> GH
    GH --- REPO
    REPO -- webhook push / workflow_run --> API
    KV -. segredos .-> API
```

### Fluxo do code challenge: push, pipeline e envio de etapa

```mermaid
sequenceDiagram
    participant C as Candidato
    participant R as Repo do candidato
    participant A as API (NestJS)
    participant Q as pg-boss
    participant G as GitHub API

    C->>R: git push (branch padrão)
    R->>A: webhook push (HMAC por repo)
    A->>A: grava Push(sha, receivedAt, afterDeadline)
    R->>R: grade.yml roda (app e testes em containers separados)
    C->>A: POST /challenge/steps/:n/submit
    A->>Q: challenge.evaluate-step(submissionId)
    Q->>G: compare(baseSha...sha)
    alt arquivo fora da lista da etapa
        Q->>A: REJECTED_FILES + lista de arquivos (CHAL-10)
    else diff permitido
        Q->>G: runs de grade.yml para o sha
        alt run ainda rodando
            Q->>A: PENDING_PIPELINE (CHAL-11)
            R->>A: webhook workflow_run completed
            A->>Q: challenge.evaluate-step de novo
        else run concluído
            Q->>G: baixa artefato skillproof-results
            Q->>A: ACCEPTED (libera N+1) ou REJECTED_TESTS
        end
    end
```

### Fluxo da análise e da defesa

```mermaid
sequenceDiagram
    participant A as API
    participant Q as pg-boss
    participant G as GitHub API
    participant I as ai
    participant C as Candidato

    A->>Q: challenge.close (Finalizar ou prazo)
    Q->>A: fixa finalSha, INT-02, status ANALYZING
    Q->>G: árvore e arquivos do finalSha (REV-01)
    Q->>I: POST /v1/review
    I-->>Q: nota 0-40, critérios, pontos de investigação
    Q->>A: nota do desafio = testes + review → DEFENSE ou etapa reprovada
    C->>A: POST /defense/start
    loop 6 perguntas (3 no modo demo)
        A->>I: POST /v1/defense/question
        I-->>A: pergunta + trecho citado
        C->>A: resposta (ou expira em 4 min)
    end
    A->>Q: defense.evaluate
    Q->>I: POST /v1/defense/evaluate
    I-->>Q: notas e justificativas por critério
    Q->>A: nota final → APPROVED (emite certificado) ou FAILED (carência)
```

### Onde as regras rodam

Toda regra que muda o que o usuário vê roda em `backend`, em serviços de domínio escritos como funções puras sobre os dados (sem Nest, sem Prisma), testados com Vitest:

- máquina de estados da tentativa (ATT-08), tentativas por etapa, carência e trava de role;
- sorteio e embaralhamento das questões, correção e nota da teoria;
- regras do envio de etapa: arquivos permitidos, 100% dos testes, push fora do prazo;
- cálculo das notas (desafio, defesa, final) e decisão de aprovação;
- prazos e congelamento em `PAUSED`;
- status do certificado (Válido, Revogado, Expirado, Assinatura inválida);
- filtros e contagens do painel admin (ADM-01) e a contagem de sinais.

O `frontend` não filtra, não ordena e não calcula nada que apareça na tela. Recebe o resultado pronto da API.

---

## Code Reuse Analysis

O monorepo já contém os três apps, os contratos e o design visual. Cada serviço
mantém dependências e configurações próprias (AD-007). Os componentes abaixo descrevem o reuso planejado e o que já
está disponível no repositório; `content/`, `templates/` e `infra/` são partes
planejadas que ainda não existem.

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| Telas e estados no FigCraft | `frontend/design/skillproof.figcraft`, `frontend/design/exports/*.png` | Referência visual das telas e dos 25 estados; tokens de cor e tipografia viram o tema do `frontend` |
| Octokit (`@octokit/rest`, `@octokit/webhooks`) | dependência do `backend` | Repositório a partir de template, conteúdo de arquivos, webhooks, compare, runs, artefatos, verificação de HMAC |
| pg-boss | dependência do `backend` | Fila no próprio Postgres: jobs com retry e backoff, jobs agendados para prazos |
| Prisma + `@prisma/adapter-neon` | dependência do `backend` | Acesso ao banco pela conexão com pooler; migrations pela conexão direta |
| SDK `anthropic` (Python) | dependência do `ai` | Chamadas ao Claude com saída estruturada e cache de prompt |
| `node:crypto` | runtime do `backend` | Ed25519 (assinar e verificar) e AES-256-GCM (token do GitHub) |
| `argon2` | dependência do `backend` | Hash de senha argon2id (AUTH-04) |
| next-intl | dependência do `frontend` | Idioma pelo `Accept-Language` (I18N-01, I18N-02) |
| Tailwind CSS | dependência do `frontend` | Tema escuro: cores e tipografia do `frontend/design/` viram tokens do Tailwind |
| `pdfkit` + `qrcode` | dependência do `backend` | PDF do certificado com QR code (CERT-04) |

### Integration Points

| System | Integration Method |
| --- | --- |
| GitHub OAuth | OAuth App com escopos `public_repo` e `admin:repo_hook` (GH-01). Token guardado com AES-256-GCM |
| GitHub REST | Octokit autenticado com o token do candidato: template, commit de configuração, webhook, compare, runs, artefatos |
| GitHub webhooks | `POST /webhooks/github`, eventos `push` e `workflow_run`, segredo HMAC próprio por repositório |
| Claude | API da Anthropic direto (D2-Q4), só a partir do `ai` |
| Neon | `DATABASE_URL` (pooler, app) e `DATABASE_URL_UNPOOLED` (migrations e pg-boss) |
| Azure Key Vault | Segredos referenciados pelos Container Apps: chave Ed25519, chave AES, segredo do JWT, OAuth do GitHub, chave da Anthropic, URLs do Neon |

---

## Components

### Monorepo

```
/
├── frontend/           Next.js (App Router), design visual
├── backend/            NestJS e contrato da API
├── ai/                 FastAPI (uv) e contrato da IA
├── docs/               PRD compartilhado
├── content/            # Planejado; ainda não existe
│   ├── ai-engineer/    questions.yaml, challenge.yaml, rubric.yaml
│   ├── full-stack/
│   └── data-engineer/
├── templates/          # Planejado; fonte dos repositórios-template
├── infra/              # Planejado; scripts de deploy e Docker
└── .github/workflows/  ci.yml, deploy.yml
```

- Cada app TypeScript instala suas dependências e mantém seu lockfile; o `ai` usa uv (AD-007).
- **Contrato primeiro (AD-008):** `backend/contracts/api.openapi.yaml` e `ai/contracts/ai.openapi.yaml` são escritos à mão no início do plano e revisados pelos três devs. São a fonte da verdade dos contratos.
  - O web gera seus tipos a partir do contrato da API. O cliente de IA será gerado dentro do Nest (T10).
  - `pnpm mock:api` sobe um mock (Prism) a partir do `api.openapi.yaml`. Cada resposta tem exemplos nomeados por estado de tela (tentativa em andamento, pausada, em carência, etapa recusada…), e o web escolhe o exemplo pelo header `Prefer: example=<nome>`.
  - O `backend` publica o OpenAPI do Nest (`@nestjs/swagger`) e o `ai` publica o do FastAPI. Um teste de contrato no CI compara cada um com seu contrato e falha quando há divergência.
  - Mudar um contrato começa pelo YAML. O CI mostra quem ficou para trás.

### frontend (Next.js)

- **Purpose**: telas do candidato, do admin e a verificação pública.
- **Location**: `frontend/`
- **Interfaces**:
  - Rotas: `/`, `/signup`, `/login`, `/dashboard`, `/attempt/theory`, `/attempt/challenge`, `/attempt/analysis`, `/attempt/defense`, `/attempt/result`, `/certificate`, `/verify/[code]`, `/admin`, `/admin/attempts/[id]`.
  - `/verify/[code]` é renderizada no servidor e devolve 404 quando a API responde 404 (VER-04).
  - Captura de eventos de integridade: `visibilitychange`/`blur` na teoria e na defesa (INT-01) e `paste` bloqueado no campo de resposta da defesa (DEF-07), enviados para a API.
- Bloqueio de copiar, selecionar e menu de contexto na tela da teoria e da defesa (INT-05), com cada tentativa de copiar enviada como sinal.
- **Dependencies**: cliente da API local ao web, next-intl, Tailwind CSS.
- **Reuses**: tokens e telas do `frontend/design/`.

### backend (NestJS)

Módulos, cada um com controller fino, serviço de aplicação (Prisma, Octokit, fila) e domínio puro:

| Módulo | Responsabilidade | Requisitos |
| --- | --- | --- |
| `auth` | cadastro, login, refresh, bloqueio após 5 erros, guards | AUTH-01..07 |
| `github` | OAuth, token criptografado, cliente Octokit por usuário | GH-01..04 |
| `attempts` | criação, máquina de estados, tentativas por etapa, carência, trava de role, `PAUSED` e prazos congelados | ATT-01..10, CERT-05 |
| `theory` | sorteio, embaralhamento, timer por questão, correção | THEO-01..11 |
| `challenge` | provisão do repositório, pushes, envio de etapa, encerramento | CHAL-01..25 |
| `grading` | leitura de compare, run e artefato no GitHub | CHAL-10..14, CHAL-24..25 |
| `review` | coleta dos arquivos do SHA final e chamada ao `ai` | REV-01..07 |
| `defense` | perguntas, timer por resposta, avaliação | DEF-01..14 |
| `results` | nota final e decisão | RES-01..04 |
| `certificates` | emissão, assinatura, PDF, chave pública, revogação | CERT-01..04, ADM-03 |
| `verification` | página pública com evidências | VER-01..13 |
| `integrity` | sinais, o sinal de commit concentrado e o de resposta logo depois de voltar à aba | INT-01..06 |
| `admin` | lista, filtros, detalhe, zerar carência | ADM-01..05 |
| `content` | leitura das tabelas de questões e do conteúdo dos desafios | THEO-01, CHAL-07, REV-07 |
| `jobs` | registro das filas do pg-boss, retry, pausa por falha | REV-06 e a premissa de dependências externas |
| `config` | tempos normais ou do modo demo, teto de custo | DEMO-01..02 |
| `webhooks` | `POST /webhooks/github` com verificação de HMAC; no `workflow_run`, grava também o resultado do último push, só para exibição (`lastPush.pipeline`), sem decidir etapa | CHAL-08, CHAL-11 |

**Interfaces principais (REST, prefixo `/v1`, exceto `/.well-known/skillproof-signing-key` e `/webhooks/github`, que ficam na raiz):** o contrato completo, com schemas e exemplos por estado de tela, está em `backend/contracts/api.openapi.yaml` (AD-008).

- `POST /auth/signup` (201 sem corpo e sem cookies: cria a conta e não abre sessão, AD-010), `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`
- `GET /github/connect`, `GET /github/callback`
- `GET /me` (usuário, tentativa ativa, carência, certificado), `GET /config` (modo demo e tempos)
- `POST /attempts {track}`
- `POST /attempts/current/theory/start` (sorteio e timer da 1ª questão; também "Refazer a teoria"), `GET /attempts/current/theory`, `POST /attempts/current/theory/answer {questionIndex, optionId}`
- `POST /attempts/current/challenge/start {acceptTerms: true}`, `POST /attempts/current/challenge/retry-provision`, `GET /attempts/current/challenge`, `POST /attempts/current/challenge/steps/:n/submit`, `POST /attempts/current/challenge/finish`
- `GET /attempts/current/analysis`
- `POST /attempts/current/defense/start`, `GET /attempts/current/defense`, `POST /attempts/current/defense/answer {turnIndex, text}`
- `GET /attempts/current/result`
- `POST /attempts/current/signals {kind, stage, at}`
- `GET /certificates/mine`, `GET /certificates/:code/pdf` (idioma pelo `Accept-Language`)
- `GET /verify/:code` (público), `GET /.well-known/skillproof-signing-key` (público, CERT-03)
- `GET /admin/attempts?track&status&hasSignals&page`, `GET /admin/attempts/:id`, `POST /admin/certificates/:code/revoke {reason}`, `POST /admin/users/:id/reset-cooldown`, `POST /admin/attempts/:id/resume`
- `POST /webhooks/github`

**Domínio puro (exemplos de assinatura):**

- `transition(attempt: AttemptState, event: AttemptEvent): AttemptState | TransitionError`
- `canStartAttempt(user: UserState, now: Date): Ok | Blocked{reason, until?}`
- `drawQuestions(bank: QuestionRef[], seed: string, n = 15): DrawnQuestion[]`
- `scoreTheory(answers: TheoryAnswer[]): number`
- `judgeSubmission(input: {changedFiles, allowedFiles, run?, results?, pushReceivedAt, deadline}): SubmissionVerdict`
- `challengeScore(stepsDone: number, reviewScore: number): number`
- `defenseScore(criteria: CriterionScore[]): number`
- `finalScore(theory, challenge, defense): {score, approved}`
- `freezeDeadlines(deadlines: Deadline[], pausedAt: Date): FrozenDeadline[]` e `resumeDeadlines(frozen, resumedAt)`
- `certificateStatus(cert, signatureValid: boolean, now: Date): 'VALID' | 'REVOKED' | 'EXPIRED' | 'INVALID_SIGNATURE'`

**Autenticação:** o cadastro não abre sessão; só o login define os cookies (AD-010). JWT de acesso de 15 min e refresh token rotativo, ambos em cookies `httpOnly`, `Secure`, `SameSite=Lax`, definidos pela API. O refresh fica gravado como hash e é rotacionado a cada uso. O bloqueio de login é por e-mail: contador de erros e `lockedUntil` (AUTH-06).

**Dependencies**: Prisma, pg-boss, Octokit, cliente de IA local à API, `argon2`, `pdfkit`, `qrcode`.

### Prazos e congelamento

- Todo prazo é uma coluna `...DeadlineAt` no banco, contada no servidor.
- Ao criar um prazo, a API agenda um job no pg-boss para o instante do vencimento (`deadline.theory-question`, `deadline.challenge`, `deadline.defense-start`, `deadline.defense-answer`). O job confere uma versão gravada junto com o prazo e não faz nada se o prazo mudou (idempotente).
- Toda leitura também aplica o vencimento: se `now > deadlineAt`, o serviço processa o vencimento antes de responder. Assim a regra vale mesmo quando o job atrasa ou a API ficou desligada (ver Risks).
- `PAUSED` (ATT-10): ao pausar, a API grava em `Attempt.frozenDeadlines` (JSONB) quanto faltava de cada prazo ativo e cancela os jobs. Ao retomar, recria os prazos com o tempo que restava e reagenda os jobs.

### Filas (pg-boss)

| Fila | Disparo | O que faz |
| --- | --- | --- |
| `challenge.provision` | "Iniciar desafio" | cria o repo a partir do template, grava `skillproof.config.json` e `STEPS.md`, registra o SHA base, cria o webhook; só então inicia o prazo de 1 h (CHAL-02..06) |
| `challenge.evaluate-step` | envio de etapa, `workflow_run` concluído | aplica `judgeSubmission` com compare, run e artefato (CHAL-09..14) |
| `challenge.pipeline-timeout` | 10 min após o envio | sem run para o SHA, marca "Pipeline não encontrado" (CHAL-24) |
| `challenge.close` | "Finalizar", prazo, ou etapa 3 concluída e candidato finaliza | fixa o SHA final, calcula INT-02, vai para `ANALYZING` (CHAL-17) |
| `analysis.run` | entrada em `ANALYZING` | coleta os arquivos de código da solução, chama `/v1/review`, grava os arquivos usados, calcula a nota do desafio (REV-01..05) |
| `defense.question` | início da defesa, resposta registrada | chama `/v1/defense/question` |
| `defense.evaluate` | última resposta | chama `/v1/defense/evaluate`, calcula a nota (DEF-08..11) |
| `results.finalize` | defesa avaliada | nota final, `APPROVED` ou `FAILED`, carência (RES-01..03) |
| `certificates.issue` | `APPROVED` | código, payload canônico, assinatura, trava de role (CERT-01..05) |
| `deadline.*` | agendados | vencimentos descritos acima |

- Retry: 3 tentativas com backoff exponencial (2 s, 8 s, 32 s) para falhas de GitHub, `ai` ou Claude. Esgotadas as tentativas, a tentativa vai para `PAUSED` e um `AdminAlert` é criado (REV-06). Nenhuma falha externa reprova o candidato.
- Os jobs de uma tentativa usam `singletonKey = attemptId` nas filas que mudam o estado da tentativa, para não rodarem em paralelo.

### ai (FastAPI)

- **Purpose**: as três funções de IA, sem estado.
- **Location**: `ai/`
- **Interfaces** (modelos Pydantic, publicados em OpenAPI):
  - `POST /v1/review` - entrada: `track`, `locale`, `statement`, `rubric`, `seed`, `files[{path, content}]`, `allowedPaths`, `testResults`. Saída: `criteria[{id, score, maxScore, justification, citations[{path, startLine, endLine}]}]`, `score` (0-40), `summary`, `investigationPoints[{path, startLine, endLine, topic}]`, `omittedFiles`, `usage`.
  - `POST /v1/defense/question` - entrada: `track`, `locale`, `files`, `investigationPoints`, `history[{question, answer}]`, `previousQuestions` (perguntas da tentativa anterior da defesa, para não repetir, DEF-12; vazio na 1ª), `index`, `total`. Saída: `question`, `anchor{path, startLine, endLine, snippet}`, `usage`.
  - `POST /v1/defense/evaluate` - entrada: `track`, `locale`, `files`, `turns[{index, question, anchor, answer}]`. A rubrica (descrições e pesos 25/25/20/15/15) fica no `ai`; o `backend` recebe os pesos no `maxScore` de cada critério. Saída: `criteria[{id, score, maxScore, justification, quotes[]}]`, `score` (0-100), `turnAssessments`, `usage`.
  - `usage`: `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `costUsdMicros`, `model`.
  - `GET /healthz`.
- **Modelos** (D2-Q5): `claude-haiku-5-5` nas três funções; `effort: high` na revisão e na avaliação, `medium` no entrevistador. O modelo de cada função vem de variável de ambiente (`REVIEW_MODEL`, `INTERVIEW_MODEL`, `EVALUATE_MODEL`), para trocar a revisão para `claude-sonnet-5-5` sem mudar código.
- **Saída estruturada:** `output_config.format` com o JSON Schema de um modelo Pydantic interno, só com o que o modelo gera (nota e justificativa por critério, citações); a resposta é validada de novo pelo Pydantic. O `ai` limita cada nota ao `maxScore` do critério e soma o `score` total no código, nunca pelo modelo; o `backend` confere a soma antes de gravar. `stop_reason` diferente de `end_turn` (inclusive `refusal` e `max_tokens`) vira erro 502 tipado, que a fila trata como falha com retry.
- **Cache de prompt:** o prefixo estável (instruções do sistema, rubrica, enunciado, arquivos do código) vem primeiro e recebe `cache_control`. Na defesa, as 6 perguntas e a avaliação reaproveitam esse prefixo; só o histórico muda no fim.
- **Tamanho do código enviado:** o `backend` envia só os arquivos de código da solução (sem `node_modules`, dados, lockfiles, binários) e a lista dos permitidos nas etapas (`allowedPaths`), sem contar tokens: tudo o que é do Claude fica no `ai`. No `/v1/review`, o `ai` conta os tokens com `count_tokens` e limita o código a 60 mil, o que mantém cada chamada abaixo dos 100 mil tokens a partir dos quais o Haiku 5.5 dobra de preço. Acima do limite, saem primeiro os arquivos fora de `allowedPaths`, depois os maiores, e os cortados voltam em `omittedFiles`. O `backend` grava a lista e, na defesa, envia só os arquivos usados na revisão, na mesma ordem: a defesa pergunta sobre o código que a revisão viu, o prefixo do cache se repete e não há nova contagem. Corpo acima de 2 MB recebe 413 (`PAYLOAD_TOO_LARGE`), tratado como falha que pausa a tentativa.
- **Instruções do avaliador:** julgar o conteúdo técnico, nunca fluência, tamanho ou escrita (DEF-10); cada justificativa cita arquivo e linhas (REV-02) ou trechos das respostas (DEF-09). As respostas do candidato entram como dados delimitados, nunca como instruções.
- **Testes:** um `FakeLLM` injetado devolve respostas fixas; os testes do `ai` não chamam a API real.
- **Avaliação de qualidade antes da demo** (D2-Q5): `ai/evals/` com cerca de 10 soluções de exemplo por trilha vitrine, ordenadas de boa a ruim. Um script roda a revisão e a avaliação sobre elas e confere se a ordem das notas se mantém. Se o Haiku errar a ordem, `REVIEW_MODEL` passa para `claude-sonnet-5-5`.
- **Dependencies**: SDK `anthropic`, FastAPI, Pydantic. Sem banco.

### Teto de custo por tentativa

- O `backend` soma o `usage.costUsdMicros` de cada resposta em `Attempt.llmCostUsdMicros`.
- Antes de cada chamada, compara o gasto acumulado mais uma estimativa da chamada com o teto (`LLM_COST_CEILING_USD`, padrão 0,15). Se passar, a tentativa vai para `PAUSED` com `AdminAlert`, sem reprovar (D2-Q5).
- Estimativa: cerca de US$ 0,02 a 0,03 por tentativa com Haiku 5.5; cerca de US$ 0,12 com Sonnet 5.5 na revisão.

### Template do desafio e grader

Cada trilha tem um repositório-template no GitHub (fonte em `templates/<trilha>`), publicado como template da organização.

```
<repo do candidato>/
├── .github/workflows/grade.yml     protegido
├── skillproof.config.json          protegido: seed, variante, etapa → arquivos permitidos
├── STEPS.md                        protegido: instruções personalizadas
├── Dockerfile.app                  protegido: como o código do candidato sobe
├── grader/                         protegido: testes caixa-preta e gerador de dados
│   ├── Dockerfile.grader
│   └── tests/step1 … step3
└── src/ …                          arquivos do candidato (lista por etapa no challenge.yaml)
```

**Opção A do ponto 4 (testes visíveis, seed, containers separados):**

1. O `grade.yml` roda em `push` na branch padrão. Constrói duas imagens: a do código do candidato (`Dockerfile.app`) e a dos testes (`Dockerfile.grader`).
2. O código do candidato roda num container, exposto só por HTTP (AI Engineer, Full Stack) ou como CLI que grava num volume compartilhado (Data Engineer). Os testes rodam em outro container e falam com o código só por essa interface. O código do candidato não alcança o processo do test runner, então não consegue alterar o resultado.
3. **Dados gerados na hora:** os testes geram parte das entradas a partir da seed da tentativa e do `GITHUB_RUN_ID`. Uma resposta fixa no código não passa; só passa quem implementa de verdade. O run id fica no artefato.
4. Os testes de todas as etapas rodam a cada push. O resultado sai em `skillproof-results.json` (por etapa: nome do teste, passou ou falhou, duração; mais seed, run id e SHA), publicado como artefato `skillproof-results`.
5. Na trilha AI Engineer, o código usa um `LLMClient` falso nos testes (custo zero), como manda a spec.
6. O `grade.yml` declara `permissions: contents: read`. Só o container dos testes monta a pasta onde o `skillproof-results.json` é escrito; o container do candidato não tem essa pasta nem acesso ao Docker.

**O que a API confere antes de aceitar um resultado (CHAL-10..14, AD-003):**

- `compare(baseSha...sha)`: todo arquivo alterado está na lista permitida da etapa. A lista é de permissões, então qualquer mudança em `grade.yml`, `grader/`, `Dockerfile.*` ou `skillproof.config.json` recusa o envio.
- O run é do workflow `.github/workflows/grade.yml`, evento `push`, `head_sha == sha`, concluído.
- Os jobs do run rodaram em runner hospedado pelo GitHub (`runner_group_name` da API de jobs), não num runner próprio que o candidato tenha registrado no repositório. Confirmar o campo na implementação.
- O artefato `skillproof-results` existe nesse run e o SHA dentro dele confere.
- O push foi recebido dentro do prazo, pelo horário do webhook ou pelo `created_at` do run (CHAL-16, CHAL-21, CHAL-25).
- A etapa só avança com 100% dos testes da etapa passando.

### Conteúdo versionado (`content/`)

- `questions.yaml` por trilha: 40 ou mais questões (THEO-01), cada uma com id estável, enunciado e alternativas em pt e en, alternativa correta e tags.
- `challenge.yaml`: variantes, as 3 etapas com título, instruções (pt e en), arquivos permitidos e nomes dos testes.
- `rubric.yaml`: o critério da trilha na revisão de código (REV-07) e a descrição de cada nível; a base comum e a rubrica da defesa ficam no `ai`.
- Um script de seed (`pnpm content:sync`) roda a cada deploy: valida os YAML, calcula um hash por questão e faz upsert na tabela `Question` (conteúdo em JSONB). Uma questão alterada vira uma nova versão; a tentativa guarda id e versão da questão que o candidato viu (D2-Q2).

### Certificado e verificação

- **Código:** `SKP-XXXX-XXXX`, 8 caracteres aleatórios em Crockford base32 (CERT-01, não sequencial), com checagem de unicidade.
- **Payload canônico** (CERT-02): código, nome, trilha, notas das três etapas e final, datas de emissão e validade, URL do repositório, SHA final. Serializado com JSON Canonicalization (RFC 8785), com hash SHA-256 e assinatura Ed25519 (`node:crypto`). Guarda `payload`, `payloadHash`, `signature` e `keyId`.
- **Chave pública** em `GET /.well-known/skillproof-signing-key` (JWK), URL fixa (CERT-03). A chave privada fica no Key Vault.
- **Verificação** (VER-01..13): a cada acesso a API recalcula o hash do payload guardado e confere a assinatura. Devolve o status (`certificateStatus`), o hash e as evidências: notas por etapa e por critério, testes por etapa (só nomes e resultado), perguntas, respostas e justificativas da defesa, linha do tempo. Nunca devolve questões da teoria nem sinais de integridade.
- **Evidências próprias:** tudo o que a página mostra vem do banco (`TimelineEvent`, `StepSubmission`, `CodeReview`, `DefenseSession`). A página continua igual se o repositório for apagado (VER-13).
- **PDF** (CERT-04): uma página, gerada pela API com `pdfkit`, no idioma do `Accept-Language`: nome, trilha, datas, nota final, nota de cada etapa, SHA final, código e QR code para `<WEB_URL>/verify/<código>`. As evidências completas ficam só na verificação, que mostra sempre o status atual.

### Idioma

- `frontend`: next-intl escolhe `pt` quando o idioma preferido do navegador começa com `pt`, senão `en` (I18N-01, I18N-02). Sem seletor.
- `backend`: erros saem como códigos (`EMAIL_TAKEN`, `PASSWORD_TOO_SHORT`, `GITHUB_IN_USE`…), traduzidos pelo web. O PDF e o `locale` enviado ao `ai` usam o `Accept-Language`.

### Modo demo

`config.timing()` devolve os tempos a partir de `DEMO_MODE`:

| | Normal | `DEMO_MODE=true` |
| --- | --- | --- |
| Questão da teoria | 3 min | 20 s |
| Desafio | 1 h | 5 min |
| Resposta da defesa | 4 min | 60 s |
| Perguntas da defesa | 6 | 3 |
| Carência | 3 dias | 0 |

`GET /config` informa o modo; o web mostra o selo "Modo demo" em todas as telas (DEMO-02).

### Infraestrutura (AD-004)

- **Azure Container Apps**, um único ambiente `demo` (D3-Q3) com `DEMO_MODE=true`:
  - `web`: ingress externo.
  - `api`: ingress externo (recebe os webhooks). Fica com 0 réplicas quando ocioso durante o desenvolvimento e com 1 réplica fixa no dia da demo (ver Risks).
  - `ai`: ingress interno, só o `api` chama. Escala a zero.
- **Azure Container Registry** para as imagens; **Azure Key Vault** para os segredos. Pagos com os créditos que a equipe já tem. Região: o padrão da assinatura (D3-Q1).
- **Neon Free** (D3-Q2): branch `demo` (padrão do projeto) e `dev-a`, `dev-b`, `dev-c` (D3-Q4).
- **Conexões:** o app usa `DATABASE_URL` (pooler, PgBouncer em modo transação) via `@prisma/adapter-neon`. As migrations e o pg-boss usam `DATABASE_URL_UNPOOLED` (conexão direta), porque o modo transação não aceita sessão longa nem advisory lock de sessão.
- **Deploy** (`.github/workflows/deploy.yml`, push na `main`): build e push das três imagens no ACR, `prisma migrate deploy` pela conexão direta, `pnpm content:sync`, atualização dos três Container Apps.
- **Dev local** (D3-Q4): cada dev roda os três apps localmente, com a própria branch do Neon e um Cloudflare Tunnel; `PUBLIC_API_URL` é o endereço usado ao criar o webhook do repositório.

---

## Data Models

Prisma, PostgreSQL. Colunas para o que é filtrado ou entra em regra; JSONB para documentos (D2-Q2).

```prisma
enum UserRole   { USER ADMIN }
enum Track      { AI_ENGINEER FULL_STACK DATA_ENGINEER }
enum AttemptStatus { THEORY CHALLENGE ANALYZING DEFENSE EVALUATING APPROVED FAILED PAUSED }
enum Stage      { THEORY CHALLENGE DEFENSE }
enum SubmissionStatus { PENDING_PIPELINE PIPELINE_NOT_FOUND REJECTED_FILES REJECTED_TESTS ACCEPTED }
enum SignalKind { TAB_SWITCH WINDOW_BLUR PASTE_ATTEMPT COPY_ATTEMPT QUICK_ANSWER_AFTER_RETURN CONCENTRATED_COMMIT }

model User {
  id               String    @id @default(uuid())
  name             String
  email            String    @unique
  passwordHash     String                      // argon2id (AUTH-04)
  role             UserRole  @default(USER)    // admin por seed
  certifiedTrack   Track?                      // trava de role (CERT-05)
  cooldownUntil    DateTime?                   // carência (ATT-03, ATT-04)
  failedLogins     Int       @default(0)
  loginLockedUntil DateTime?                   // AUTH-06
  createdAt        DateTime  @default(now())
  github           GithubAccount?
  attempts         Attempt[]
  refreshTokens    RefreshToken[]
}

model RefreshToken {
  id         String    @id @default(uuid())
  userId     String
  tokenHash  String    @unique
  expiresAt  DateTime
  revokedAt  DateTime?
  user       User      @relation(fields: [userId], references: [id])
}

model GithubAccount {
  userId         String  @id
  githubId       BigInt  @unique                 // GH-04
  login          String
  tokenEncrypted Bytes                           // AES-256-GCM (GH-02)
  user           User    @relation(fields: [userId], references: [id])
}

model Attempt {
  id                 String        @id @default(uuid())
  userId             String
  track              Track
  status             AttemptStatus
  pausedFrom         AttemptStatus?
  frozenDeadlines    Json?         // ATT-10
  theoryTries        Int           @default(0)
  challengeTries     Int           @default(0)
  defenseTries       Int           @default(0)
  theoryScore        Int?
  challengeScore     Int?
  defenseScore       Int?
  finalScore         Int?
  hasIntegritySignals Boolean      @default(false)  // filtro ADM-01
  llmCostUsdMicros   Int           @default(0)
  createdAt          DateTime      @default(now())
  updatedAt          DateTime      @updatedAt
  endedAt            DateTime?
  user               User          @relation(fields: [userId], references: [id])
  theorySessions     TheorySession[]
  challengeRuns      ChallengeRun[]
  defenseSessions    DefenseSession[]
  certificate        Certificate?
  signals            IntegritySignal[]
  alerts             AdminAlert[]
  timeline           TimelineEvent[]
  @@index([status, track, hasIntegritySignals])
}
// Migration SQL: índice único parcial "uma tentativa ativa por usuário" (ATT-02):
// CREATE UNIQUE INDEX one_active_attempt ON "Attempt"("userId") WHERE status NOT IN ('APPROVED','FAILED');

model Question {
  id        String   // id estável do YAML
  version   String   // hash do conteúdo
  track     Track
  content   Json     // enunciado e alternativas pt/en, alternativa correta, tags
  active    Boolean  @default(true)
  @@id([id, version])
  @@index([track, active])
}

model TheorySession {
  id              String    @id @default(uuid())
  attemptId       String
  tryNumber       Int
  questions       Json      // [{questionId, version, optionOrder}] (THEO-01, THEO-02)
  answers         Json      // [{index, optionId|null, correct, answeredAt, expired}]
  currentIndex    Int       @default(0)
  questionDeadlineAt DateTime?
  deadlineVersion Int       @default(0)
  score           Int?
  startedAt       DateTime  @default(now())
  finishedAt      DateTime?
  attempt         Attempt   @relation(fields: [attemptId], references: [id])
  @@unique([attemptId, tryNumber])
}

model ChallengeRun {
  id              String    @id @default(uuid())
  attemptId       String
  tryNumber       Int
  seed            String
  variant         String
  repoOwner       String?
  repoName        String?
  repoUrl         String?
  baseSha         String?
  webhookId       BigInt?
  webhookSecretEnc Bytes?
  provisionStatus String    // PENDING | READY | FAILED (CHAL-06)
  provisionError  String?
  deadlineAt      DateTime?
  deadlineVersion Int       @default(0)
  currentStep     Int       @default(1)
  stepsDone       Int       @default(0)
  finalSha        String?
  closedAt        DateTime?
  attempt         Attempt   @relation(fields: [attemptId], references: [id])
  pushes          Push[]
  submissions     StepSubmission[]
  review          CodeReview?
  @@unique([attemptId, tryNumber])
}

model Push {
  id             String   @id @default(uuid())
  challengeRunId String
  sha            String
  receivedAt     DateTime @default(now())  // horário do servidor (CHAL-08)
  afterDeadline  Boolean
  challengeRun   ChallengeRun @relation(fields: [challengeRunId], references: [id])
  @@index([challengeRunId, receivedAt])
}

model StepSubmission {
  id             String           @id @default(uuid())
  challengeRunId String
  step           Int
  sha            String
  status         SubmissionStatus
  forbiddenFiles Json?            // CHAL-10
  testResults    Json?            // por teste: nome, passou (VER-07)
  workflowRunId  BigInt?
  runCreatedAt   DateTime?
  createdAt      DateTime         @default(now())
  decidedAt      DateTime?
  challengeRun   ChallengeRun     @relation(fields: [challengeRunId], references: [id])
}

model CodeReview {
  id                  String   @id @default(uuid())
  challengeRunId      String   @unique
  score               Int      // 0-40
  criteria            Json     // por critério: nota, justificativa, citações (REV-02)
  investigationPoints Json     // REV-03
  omittedFiles        Json     // caminhos cortados pelo limite de tokens do ai; a defesa usa os demais
  model               String
  createdAt           DateTime @default(now())
  challengeRun        ChallengeRun @relation(fields: [challengeRunId], references: [id])
}

model DefenseSession {
  id               String    @id @default(uuid())
  attemptId        String
  tryNumber        Int
  unlockedAt       DateTime
  startDeadlineAt  DateTime            // 24 h (DEF-01, DEF-14)
  startedAt        DateTime?
  totalQuestions   Int                 // 6, ou 3 no modo demo
  turns            Json                // [{question, anchor, answer, answeredAt, expired}]
  currentIndex     Int       @default(0)
  answerDeadlineAt DateTime?
  deadlineVersion  Int       @default(0)
  evaluation       Json?               // por critério (DEF-09)
  score            Int?
  finishedAt       DateTime?
  attempt          Attempt   @relation(fields: [attemptId], references: [id])
  @@unique([attemptId, tryNumber])
}

model Certificate {
  id           String    @id @default(uuid())
  code         String    @unique
  attemptId    String    @unique
  payload      Json      // payload canônico (CERT-02)
  payloadHash  String
  signature    String
  keyId        String
  issuedAt     DateTime
  expiresAt    DateTime  // issuedAt + 2 anos
  revokedAt    DateTime?
  revokeReason String?
  attempt      Attempt   @relation(fields: [attemptId], references: [id])
}

model IntegritySignal {
  id         String     @id @default(uuid())
  attemptId  String
  kind       SignalKind
  stage      Stage
  detail     Json?      // questão/pergunta, % do commit
  occurredAt DateTime   @default(now())
  attempt    Attempt    @relation(fields: [attemptId], references: [id])
}

model AdminAlert {
  id         String    @id @default(uuid())
  attemptId  String
  kind       String    // AI_UNAVAILABLE, GITHUB_UNAVAILABLE, COST_CEILING…
  message    String
  createdAt  DateTime  @default(now())
  resolvedAt DateTime?
  attempt    Attempt   @relation(fields: [attemptId], references: [id])
}

model TimelineEvent {
  id        String   @id @default(uuid())
  attemptId String
  kind      String   // ATTEMPT_STARTED, THEORY_DONE, REPO_CREATED, STEP_ACCEPTED, CHALLENGE_CLOSED, DEFENSE_DONE, CERT_ISSUED
  at        DateTime @default(now())
  data      Json?
  attempt   Attempt  @relation(fields: [attemptId], references: [id])
  @@index([attemptId, at])
}
```

**Relationships**: um `User` tem várias `Attempt` (no máximo uma ativa); cada `Attempt` tem uma sessão por tentativa de etapa (`TheorySession`, `ChallengeRun`, `DefenseSession`, até 2 cada); um `ChallengeRun` tem pushes, envios e uma `CodeReview`; uma `Attempt` aprovada tem um `Certificate`.

- O gabarito fica só em `Question.content` e nunca sai na resposta da API ao candidato (THEO-11).
- INT-06: ao confirmar uma resposta da teoria, a API procura o último `TAB_SWITCH`/`WINDOW_BLUR` com retorno à aba; se a resposta veio até 10 s depois do retorno, grava `QUICK_ANSWER_AFTER_RETURN`. O web envia o horário de saída e o de volta no mesmo evento de troca de aba.
- `Attempt.hasIntegritySignals` é atualizado na mesma transação que grava um `IntegritySignal`, para o filtro ADM-01 rodar por coluna indexada.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Validação de cadastro (e-mail duplicado, senha curta) | 400/409 com código de erro | Mensagem no campo (AUTH-02, AUTH-03) |
| 5 senhas erradas | `loginLockedUntil = now + 15 min`, 423 | "Login bloqueado por 15 minutos" com horário (AUTH-06) |
| JWT ausente ou expirado | 401; o web tenta o refresh uma vez, senão vai ao login | Volta ao login (AUTH-07) |
| OAuth do GitHub negado ou falho | Conta sem vínculo, 400 com código | "Não foi possível conectar ao GitHub" + tentar de novo (GH-03) |
| Conta do GitHub já vinculada | 409 | "Esta conta do GitHub já está em uso" (GH-04) |
| Transição de estado inválida | 409 `INVALID_TRANSITION`, nada muda | Tela atual recarregada |
| Falha ao criar repositório ou webhook | `provisionStatus=FAILED`, prazo não inicia | Erro do GitHub + "Tentar de novo" (CHAL-06) |
| Envio com arquivo fora da lista | `REJECTED_FILES`, etapa segue em andamento, não gasta tentativa | Lista de arquivos e comando para reverter (CHAL-10, CHAL-15) |
| Pipeline rodando | `PENDING_PIPELINE`; reavaliado no `workflow_run` | "Aguardando pipeline" (CHAL-11) |
| Sem run em 10 min | `PIPELINE_NOT_FOUND`, etapa em andamento | "Pipeline não encontrado para este commit" (CHAL-24) |
| Testes falhando | `REJECTED_TESTS` com nomes | Lista dos testes que falharam (CHAL-13) |
| Push depois do prazo | Gravado com `afterDeadline=true`, ignorado | Aviso na tela de encerramento (CHAL-16) |
| Webhook com HMAC inválido | 401, nada gravado | Nenhum |
| GitHub, `ai` ou Claude indisponível | 3 retries com backoff; depois `PAUSED` + `AdminAlert` | "Sua avaliação está pausada por um problema técnico; nenhuma nota foi perdida" (ATT-09) |
| Resposta da IA inválida ou recusada | Tratada como falha da IA (retry, depois `PAUSED`) | Igual ao anterior |
| Teto de custo atingido | `PAUSED` + `AdminAlert` | Igual ao anterior |
| Cota do Neon esgotada | Banco suspenso (SQLSTATE 53000); API devolve 503 | Indisponibilidade geral (ver Risks) |
| Assinatura não confere | Status `INVALID_SIGNATURE` | "Assinatura inválida" (VER-03) |
| Código de certificado inexistente | 404 | "Certificado não encontrado" (VER-04) |
| Rota admin sem `role=ADMIN` | 403 | Nenhum acesso (ADM-05) |

---

## Risks & Concerns

| Concern | Location (file:line) | Impact | Mitigation |
| --- | --- | --- | --- |
| Cota do Neon Free (100 CU-horas/mês por projeto, somando a branch `demo` e as dos devs). O pg-boss consulta a fila continuamente, então o banco não pausa enquanto alguma API está ligada. Estimativa da semana: ~42 CU-h da `demo` ligada direto + ~40 CU-h das branches dos devs | infra (Neon) | Cota esgotada suspende o banco até o próximo mês: a demo cai | `api` da Azure com 0 réplicas quando ocioso até a véspera da demo; prazos aplicados também na leitura, então nada se perde com a API desligada; devs desligam a API local quando não estão usando; acompanhar o consumo no painel do Neon todo dia. Aumentar o intervalo do pg-boss não ajuda: qualquer consulta antes de 5 min mantém o banco ligado |
| Webhook com a `api` em 0 réplicas | infra (Container Apps) | O primeiro webhook acorda a réplica e pode levar alguns segundos | O GitHub reenvia em falha; o envio de etapa também consulta o GitHub direto (CHAL-21, CHAL-23); no dia da demo, 1 réplica fixa |
| Código do candidato executado no Actions | `templates/*/grade.yml` | Tentativa de alterar o resultado | Containers separados, lista de arquivos permitidos por etapa, run conferido por workflow, evento, SHA e artefato (opção A, AD-003) |
| Código feito para passar no teste | `templates/*/grader` | Nota de testes sem implementação real | Dados gerados na hora a partir da seed e do run id; revisão de código (40%) e defesa |
| Qualidade do Haiku 5.5 nas notas | `ai` | Notas fora de ordem entre soluções boas e ruins | Eval com ~10 soluções antes da demo; troca de `REVIEW_MODEL` para Sonnet 5.5 sem mudar código |
| Prompt injection pelo código ou pelas respostas do candidato | `ai` | Candidato tenta instruir o avaliador | Código e respostas entram como dados delimitados; schema fechado na saída; a nota é calculada pela API a partir dos critérios |
| Token do GitHub do candidato | `backend/github` | Vazamento daria acesso aos repositórios públicos e webhooks do candidato | AES-256-GCM com chave no Key Vault; escopos mínimos; token nunca sai da API |
| Limite de requisições do GitHub | `backend/grading` | 5.000 req/h por token; envios repetidos gastam cota | Uma avaliação por envio, reavaliação só no `workflow_run`; cache do compare por SHA |
| Neon fora da Azure (AWS) | infra | Latência entre nuvens em cada consulta | Projeto de hackathon; região padrão aceita (D3-Q1). Consultas por requisição ficam poucas e agrupadas |
| Três templates com containers separados em uma semana | `templates/` | Trabalho maior que testes simples | AI Engineer primeiro (vitrine); Full Stack e Data Engineer reusam o mesmo `grade.yml` com outra imagem |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Fila de jobs | pg-boss no próprio Postgres | Sem serviço extra; retry, backoff e jobs agendados; transacional com o banco |
| Prazos | Coluna `...DeadlineAt` + job agendado + aplicação na leitura | Vale mesmo com job atrasado ou API em 0 réplicas |
| Conexões com o Neon | App pelo pooler; migrations e pg-boss pela conexão direta | O pooler em modo transação não aceita sessão longa nem advisory lock de sessão |
| Uma tentativa ativa | Índice único parcial no Postgres | A regra ATT-02 vale mesmo com requisições simultâneas |
| Segredo do webhook | Um segredo HMAC por repositório | Um repositório não forja evento de outro |
| Assinatura | JCS (RFC 8785) + SHA-256 + Ed25519 | Payload estável byte a byte; verificação com a chave pública |
| PDF | Gerado na API com `pdfkit` | Fica junto dos dados assinados; um só lugar decide o conteúdo |
| Modelos de IA | Haiku 5.5 nas três funções, por variável de ambiente | Custo de centavos (D2-Q5); troca para Sonnet só na revisão, se o eval pedir |
| Rubrica da defesa e base da revisão | No `ai` | São iguais para todas as trilhas; o critério da trilha vem do `content/` |
| Grader | Opção A + dados gerados na hora | Decisão do ponto 4; fecha a fraude no resultado e reduz respostas fixas |

> Decisões de projeto registradas em `docs/specs/STATE.md`: AD-004 (infraestrutura), AD-007 (isolamento) e AD-008 (o NestJS é o único dono do estado e os contratos vêm primeiro).
