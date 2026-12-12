# STATE

## Decisions

### AD-001
- **Decision**: Monorepo com três apps: Next.js (web), NestJS (API e orquestração) e um serviço de IA em Python, que conversa com o NestJS via HTTP.
- **Reason**: A equipe domina Node.js, e o ecossistema de IA é mais maduro em Python. Separar as três apps permite que os 3 devs trabalhem em paralelo.
- **Trade-off**: São duas runtimes para operar, e o contrato HTTP entre NestJS e Python precisa ser versionado.
- **Scope**: Todo o projeto.
- **Date**: 2026-12-07
- **Status**: active

### AD-002
- **Decision**: O repositório do code challenge é criado na conta GitHub do próprio candidato, a partir de um template por role, via Octokit.
- **Reason**: Decisão do usuário. O repositório fica no portfólio do candidato e poderá ser público como evidência do certificado.
- **Trade-off**: O candidato controla o repositório: workflows, histórico e webhook. A autoridade da nota precisa ficar fora dele (ver rodada 2).
- **Scope**: Code challenge, correção e certificado.
- **Date**: 2026-12-07
- **Status**: active

### AD-003
- **Decision**: A nota do code challenge vem só da API do GitHub, via Octokit: o run de `.github/workflows/grade.yml` do SHA avaliado e o artefato que ele gera. Ela nunca vem de um valor enviado pelo repositório ou pelo candidato. Um diff (via compare) que toque arquivos fora da lista permitida da etapa recusa o envio.
- **Reason**: O pipeline roda no repo do candidato (AD-002), e o candidato controla esse repo. Ler o resultado no GitHub e limitar os arquivos alteráveis impede que o candidato forje a nota.
- **Trade-off**: Os testes ficam públicos (repo público) e precisam ser parametrizados por seed. A plataforma depende da disponibilidade da API do GitHub.
- **Scope**: Code challenge, grader e evidências da verificação.
- **Date**: 2026-12-07
- **Status**: active

### AD-004
- **Decision**: A aplicação roda em Azure Container Apps (web, api e ai, um único ambiente `demo` com `DEMO_MODE=true`), com Azure Container Registry e Azure Key Vault, e o banco é PostgreSQL no Neon, plano Free, na região padrão.
- **Reason**: A equipe tem créditos na Azure e quer o banco no Neon gratuito. É um projeto de hackathon, então a região não importa e um ambiente de demo basta.
- **Trade-off**: O Neon não aceita mais projetos novos na Azure, então o banco fica na AWS, com latência entre nuvens. A cota do Free (100 CU-horas/mês por projeto, somando todas as branches) pode suspender o banco se acabar. Produção com tempos reais fica para depois.
- **Scope**: Todo o projeto: deploy, conexões com o banco e ambientes de dev (uma branch do Neon por dev).
- **Date**: 2026-12-08
- **Status**: active

### AD-005
- **Decision**: O NestJS é o único serviço que lê e grava no Postgres e roda a fila (pg-boss). O serviço Python não tem estado nem banco. Os clientes entre os serviços são gerados a partir do OpenAPI de quem é chamado.
- **Reason**: O estado fica num lugar só, o serviço Python é testável com entradas fixas, e uma mudança de contrato quebra o build de quem chama. Isso resolve o versionamento do contrato HTTP deixado em aberto no AD-001.
- **Trade-off**: Toda chamada ao Claude passa por um salto HTTP a mais, e o NestJS carrega toda a orquestração, os retries e os prazos.
- **Scope**: `apps/api`, `apps/ai`, `apps/web` e os pacotes `packages/api-client` e `packages/ai-client`.
- **Date**: 2026-12-08
- **Status**: superseded by AD-006

### AD-006
- **Decision**: O NestJS é o único serviço que lê e grava no Postgres e roda a fila (pg-boss); o serviço Python não tem estado nem banco. Os contratos vêm primeiro: `docs/contracts/api.openapi.yaml` (web ↔ api) e `docs/contracts/ai.openapi.yaml` (api ↔ ai) são escritos à mão no início, são a fonte da verdade, geram os clientes TypeScript e o mock do front, e o CI quebra quando o OpenAPI gerado pelo código diverge deles.
- **Reason**: Com um dev por app, o front e o serviço de IA começam no dia 1 sem esperar o back. O estado continua num lugar só, e o contrato versionado resolve o trade-off do AD-001.
- **Trade-off**: Meio dia no início para escrever e revisar os contratos, e toda mudança de contrato passa primeiro pelo YAML. Toda chamada ao Claude passa por um salto HTTP a mais.
- **Scope**: `apps/api`, `apps/ai`, `apps/web`, `docs/contracts/`, `packages/api-client`, `packages/ai-client`.
- **Date**: 2026-12-08
- **Status**: superseded by AD-008

### AD-007
- **Decision**: Cada serviço mantém suas próprias dependências, configurações e lockfile. Os clientes HTTP gerados ficam no serviço que os consome; não há `packages/` compartilhado.
- **Reason**: O time quer isolar os serviços para executá-los em containers separados.
- **Trade-off**: Algumas configurações de desenvolvimento são duplicadas e cada serviço precisa instalar suas próprias dependências.
- **Scope**: `apps/web`, `apps/api`, `apps/ai` e as referências aos caminhos de clientes da AD-006. Os contratos OpenAPI e a geração de clientes da AD-006 continuam obrigatórios.
- **Date**: 2026-12-09
- **Status**: active

### AD-008
- **Decision**: Os serviços ficam em `frontend/`, `backend/` e `ai/`. O NestJS continua sendo o único serviço que acessa o Postgres e executa a fila; o Python permanece sem estado e sem banco. Os contratos HTTP são escritos primeiro e mantidos pelo serviço que responde: `backend/contracts/api.openapi.yaml` e `ai/contracts/ai.openapi.yaml`. Eles continuam sendo a fonte da verdade para gerar os clientes TypeScript e o mock do front, e o CI deve detectar divergências em relação ao OpenAPI gerado pelo código.
- **Reason**: O time quer identificar e organizar cada serviço diretamente na raiz, mantendo dependências e lockfiles separados conforme AD-007.
- **Trade-off**: Gerar clientes e builds que os utilizem requer acesso ao contrato do serviço chamado; os contextos de futuros containers precisam incluí-lo.
- **Scope**: `frontend/`, `backend/`, `ai/` e as referências aos contratos das AD-006 e AD-007.
- **Date**: 2026-12-09
- **Status**: active

### AD-009
- **Decision**: Os repositórios-template das trilhas (AD-002) são publicados pelo `templates/publish.sh` na conta pessoal `matheuscostabeber`, como `skillproof-template-<trilha>`, públicos. As soluções de referência e os `test_blackbox.py` do grader ficam no repositório privado `ProgramadoresSemPatria/repo-privado-matheus`, junto dos bancos de questões, e saem do monorepo público.
- **Reason**: Ninguém do time pode criar repositório na organização. O template precisa ser público, porque o repositório do candidato é criado com o token dele, que não lê repositório privado da organização. As soluções no monorepo público entregavam a resposta do code challenge.
- **Trade-off**: Os templates dependem de uma conta pessoal até um admin transferi-los para a organização; o GitHub redireciona o endereço antigo. Conferir o grader exige copiar as soluções do repositório privado. As soluções continuam no histórico do git do monorepo, anterior a esta decisão.
- **Scope**: `templates/`, a configuração do backend que aponta para o template de cada trilha (`challenge.provision`) e o repositório privado.
- **Date**: 2026-12-11
- **Status**: active

### AD-010
- **Decision**: `POST /v1/auth/signup` só cria a conta: responde `201` sem corpo e sem `Set-Cookie`, e não emite refresh token. Quem abre a sessão é o `POST /v1/auth/login`. O web, depois de criar a conta, leva o usuário ao `/login` com um aviso de sucesso. O cadastro mostra as próprias mensagens de erro: e-mail já cadastrado vira "E-mail já cadastrado. Entre com a sua senha."; "E-mail ou senha inválidos" fica só no login.
- **Reason**: Cadastro e login são ações distintas, e o usuário pediu que o signup seja só signup. Isso também elimina a mensagem do login aparecendo no cadastro.
- **Trade-off**: Um passo a mais para o candidato (criar a conta e entrar). A mensagem de e-mail já cadastrado revela que o e-mail tem conta. Mudança de contrato (AD-008): `backend/contracts/api.openapi.yaml`, o cliente gerado do web, `signup.controller.ts` e `signup.service.ts`; os e2e que usavam o signup para obter sessão passam a fazer signup e login (`signupSession` em `backend/test/support/helpers.ts`). O Caio (api) precisa ser avisado, por ser área dele.
- **Scope**: `backend/src/auth/`, o contrato da API, `frontend/src/features/signup/` e AUTH-01/AUTH-02 do `spec.md`.
- **Date**: 2026-12-12
- **Status**: active

## Handoff

### Vandilson

- **Feature**: certification-platform (`.specs/features/certification-platform/`)
- **Phase / Task**: signup sem sessão (AD-010, 2026-12-12): `POST /v1/auth/signup` só cria a conta (201 sem corpo e sem cookies), o web leva ao `/login?next=` com aviso de sucesso, e o e-mail já cadastrado mostra "E-mail já cadastrado. Entre com a sua senha." (o "E-mail ou senha inválidos" fica só no login). Contrato, backend, ~33 e2e (helper `signupSession`), web e spec mudaram; PR aberto para a `develop`, o Caio precisa revisar o contrato. Antes disso, integração web × backend real (2026-12-12). O fluxo real passou ponta a ponta no navegador, sem estado forçado, contra o backend com as T36 a T43: conta, teoria (15/15), desafio de código (3 etapas: 6/6, 7/7 e 5/5 testes no repositório público do candidato), finalizar, análise, defesa (6 respostas) e resultado (aprovada, nota 86, certificado emitido). A IA foi o mock Prism do contrato (`npx @stoplight/prism-cli mock ai/contracts/ai.openapi.yaml -p 8000`, sem custo), e os templates foram os do Matheus, sem túnel. Os achados do backend viraram os PRs #177 a #182 do Caio (feitos por mim por delegação) e estão mergeados na `develop`. Os achados do web viraram o PR #183
- **Completed**: Nesta rodada (signup sem sessão, AD-010): contrato, `SignupController`/`SignupService`, helper `signupSession` nos e2e, tela de cadastro, textos pt/en, spec/tasks/design/context e `pnpm dev` na raiz; validação: backend 285/285 unitários e 519/519 e2e, frontend 382/382, `redocly lint` ok; revisão `open-code-review-delegate` com 41 de 41 arquivos revisáveis revisados, achado corrigido (`start:dev` não abortava com build quebrado). PRs anteriores já mergeados: #145, #150, #157 a #163 (certificado, PDF, verificação pública, admin, teoria, a11y) e as branches de integração de análise/defesa/resultado, GitHub OAuth e passada de teste (sessão, admin, i18n). Nesta rodada, no backend (mergeados): #177 (provisão: 404 do passo CONFIG vira retentável, esgotado o retry o run vai a `FAILED`; `PUBLIC_API_URL` loopback pula o webhook e em `NODE_ENV=production` a API não sobe com ele), #178 (`ChallengeState` com `paused`/`pausedFrom`, `lastPush.pipeline`, `currentStep=3` e 409 `STAGE_NOT_AVAILABLE` no contrato), #179 (`DefenseState.paused`/`missedStartDeadline`, `attemptStatus`/`pausedFrom` em análise e resultado, 500 `DATA_CORRUPTED`), #180 (callback do GitHub sem sessão vai a `/login?next=`, `state`/`code` opcionais, `returnTo` por lista fechada), #181 (`resolveCertificate()` como fonte única do status, `AdminGuard` consulta a role no banco, `Accept-Language` pelo maior q) e #182 (migração `20261212120000_pipeline_do_ultimo_push`, job `challenge.record-pipeline`, `deadlineAt` nulo na pausa, campos públicos de `CHALLENGE_CLOSED`). No web: PR #183 mergeado na `develop` (branch `feat/web-integracao-contratos`, 8 commits, só `frontend/`): consome pausa, pipeline, estado da tentativa e `returnTo`; corrige a tela presa em "Confirmar e finalizar" (o `finish` responde 202 com o estado ainda `IN_PROGRESS`); a defesa deixa de consultar `/v1/me` a cada polling; "prazo perdido"; `DATA_CORRUPTED` sem botão de tentar de novo; `CHALLENGE_CLOSED` na verificação pública. Validação: typecheck, lint e vitest (24 arquivos, 382 testes); revisão `open-code-review-delegate` com 23 de 23 arquivos revisáveis revisados e 11 testes pulados por caminho padrão, sem achado crítico ou alto. Teste no navegador contra o back real, com a `develop` nova (2026-12-12): defesa pausada sem pergunta aberta, pausada com pergunta aberta e `deadlineAt` nulo (relógio some, caixa e botão desabilitados, "Tempo congelado" igual ao `frozenRemainingSeconds`), retomada (a tela sai da pausa sozinha em cerca de 8 s), pausa com a tela aberta e `POST .../defense/answer` pausado (409 `ATTEMPT_PAUSED`, nada gravado). Como subir o ambiente: `pnpm dev` na raiz sobe backend e frontend (o `start:dev` agora usa `tsc --watch` e `node --watch`, porque o `tsx` não emite os metadados dos decorators e a injeção do Nest falhava; `API_URL` padrão `http://localhost:3001`); depois de atualizar a `develop`, rode `pnpm exec prisma generate` e `prisma migrate deploy` no banco de dev **e** no de e2e (`DATABASE_URL_E2E`; sem isso 90 e2e falham com P2022), em `localhost:3000` (não `127.0.0.1`); o `.env` do backend precisa de `GITHUB_*`, `CERT_SIGNING_KEY*`, `AI_SERVICE_URL` e `LLM_COST_CEILING_USD` do `.env.example`; `PUBLIC_API_URL` só precisa de URL pública para o webhook (em loopback o webhook é pulado e o envio segue pelo SHA, CHAL-21); o banco de questões de verdade fica fora do repositório, então o dev usa questões falsas sincronizadas por `content:sync <dir>` (40 ou mais por trilha)
- **In-progress** (file:line): none
- **Next step**: (1) levar o PR do signup sem sessão (branch `feat/signup-sem-sessao`) até o merge, com o Caio revisando o contrato; testar no navegador o aviso "Conta criada…" depois do redirect ao `/login` (só passou em teste de componente) e decidir o texto dele com o time; (2) testar no navegador o que só passou em teste de componente: o clique de enviar na defesa com a tela já pausada (toast `pausedError`), `CLOSED` pausado, o painel `lastPush.pipeline` com um push real, "Encerrando o desafio…" e o redirecionamento por `attemptStatus` na análise e no resultado; (3) decidir os textos novos de pt/en (`Paused.*`, pipeline, "Encerrando o desafio…", "prazo perdido", `DATA_CORRUPTED`, linha do tempo do `CHALLENGE_CLOSED`) e a copy do erro do OAuth em `/attempt/challenge` (hoje diz "tente de novo na escolha da trilha"); (4) o estado `closing` do desafio não tem teto (se o servidor aceitar o `finish` e nunca encerrar, sem pausar, os botões ficam travados e o polling continua). Em aberto no ambiente local: o banco de dev tem a migração do #182 aplicada e a conta de teste `teste-pausa-1212@example.test`; o repositório público `skillproof-ai-engineer-adc7` na conta do GitHub do Vandilson precisa ser apagado à mão (o OAuth não pede `delete_repo`); as worktrees `.claude/worktrees/agent-*` seguem no disco. Cada teste do desafio cria um repositório PÚBLICO `skillproof-<trilha>-xxxx` na conta do candidato, com webhook
- **Blockers**: back, para o Caio (contrato primeiro, AD-008): `isLoopbackUrl` não cobre `0.0.0.0` nem faixas privadas; `pipelineOf` devolve `COMPLETED` com envio pendente de outra etapa; falta o teste e2e do envio sem webhook (CHAL-21); o ramo defensivo `pausedFrom=CHALLENGE` não tem teste; ATT-08 da spec não lista as voltas de refação que `attempt-state.ts` já implementa; o e2e `THEO-05` falha quando a fila `pg-boss` do banco de e2e acumula jobs (issue #123): apagar o schema `pgboss` do banco descartável antes da suíte. Divergências design × contrato ainda abertas: (1) `GET /analysis` não traz "Resultado dos testes: 3 de 3 etapas" nem as "3 tentativas" da revisão da IA; (2) o termo do desafio (13-08) mostra o repositório, mas ele só nasce no `start`; (3) `/v1/attempts/current/theory` não traz estado por questão nem tema e nível; (5) Certificados e Alertas técnicos no admin ficam fora por decisão de produto (2026-12-10); (7) `/v1/me` não traz as notas por etapa; (8) `design/` sem a logo correta; (9) T7 e T8 seguem desmarcados até o Caio revisar os contratos; (11) o `GET /defense` não traz notas por etapa, commit nem testes; (12) o estado da defesa não traz o nome do candidato nem a trilha; (13) o `GET /result` não traz "Testes das 3 etapas 60/60", e o `pdfUrl` só vem em `/v1/certificates/mine`; (15) o menu "Avaliação atual" depende do `AppShell` e do `/v1/me`; (16) `MyCertificate` não traz QR code nem os dados da "Assinatura digital"; (17) `VerificationEvidence.challenge` não traz o máximo dos testes e `defense.turns` não traz o total de perguntas; (18) `signature.publicKeyUrl` vem relativo; (24) a nota mínima 60 está fixa em `theory/result-view.tsx` e nos dois `retry-view.tsx`: ler `scoring.stageMinimum` do `GET /v1/config` quando a #57 existir; (25) o contrato não diz o que `signalCount` conta; (27) o exemplo `defesa` dá 3:12 por resposta e o `modo-demo` diz 60 s; (28) o contrato não diz como `steps` fica depois do fechamento; (29) `/tracks` deixa escolher FULL_STACK e DATA_ENGINEER, que no dev não têm questões: decidir esconder ou marcar; (30) `SERVICE_UNAVAILABLE` é o 503 e também o fallback de qualquer 500; (31) `/signup` e `/login` com sessão ativa não redirecionam (`context.md:245`); (32) resolvido: `EMAIL_TAKEN` no cadastro mostra "E-mail já cadastrado. Entre com a sua senha." (AD-010; revela que o e-mail tem conta, como o `409` já fazia); (33) o limite de login é de 10 por minuto por IP; (34) o custo de IA no admin não é comparado com `LLM_COST_CEILING_USD`; (36) o `Modal` põe `inert` em todos os irmãos do `body`, inclusive os toasts, e o foco cai no `body` quando o botão que abriu some (65: sem fallback de foco no `Modal` genérico); (43) `DefenseState.result` é `null` na reprovação por prazo, mas o web agora distingue por `missedStartDeadline`; (45) o título do resultado diz "emitida pelo Skillproof" mesmo com certificado em emissão ou revogado; (46) `scoreTone` pinta de verde a partir de 70 e não de 60; (47) o web não manda `Accept-Language`; (48) o Next dev bloqueia a hidratação em `127.0.0.1`; (51) o toast de `GITHUB_OAUTH_FAILED` não tem ação de tentar de novo e `GITHUB_IN_USE` não oferece trocar de conta (a GH-03 pede a opção); (53) o toast `connected` vem só da query; (58) `goToLogin` não avisa "sessão expirada"; (68) `/admin?page=99` mostra "Página 99 de 2"; (69) o motivo vazio do modal de revogar não devolve o foco ao campo; (70) a linha do tempo pública diz "UTC", mas a hora sai no fuso do navegador; (71) fixtures antigos têm `defense.turns[].index` 0-based; (72) o idioma do PDF vem do `Accept-Language`; (76) `RATE_LIMITED` e `LOGIN_LOCKED` sem `lockedUntil` caem no texto genérico; (77) alvos de toque abaixo de 44px no mobile; (78) o menu lateral do mobile não é `role="dialog"`; (79) datas em `en` ambíguas e plural errado no admin; (80) na defesa em 375x812 o campo de resposta começa abaixo da dobra; (86) num 409 de estado velho o web recarrega sem avisar. Resolvidos nesta rodada e fora da lista: 38 a 42, 44 (parcial), 49, 50, 52, 66, 67, 75, 81 a 85. Ainda sem teste: leitor de tela de verdade, teclado virtual cobrindo a defesa, `viewport` real de celular e o 401 do callback do GitHub. Em aberto da revisão da #145: a troca de chave invalida todos os certificados e derruba `GET /certificates/mine` e o PDF com 500; CJK, emoji, árabe e hebraico saem como `?` no PDF; faltam testes de colisão do código SKP e de dois `issue` concorrentes; o deploy e o `ci-backend.yml` precisam de `CERT_SIGNING_KEY` e `CERT_SIGNING_KEY_ID` próprios; não existe `backend/Dockerfile` (`tasks.md:2065`): quem criar precisa copiar `backend/assets/` e `backend/contracts/` ao lado de `dist/`. D5 fechado: o reuso de refresh antigo devolve 401 e o novo segue válido; revogar tudo no reuso seria uma `AD` nova
- **Uncommitted files**: none
- **Branch**: `feat/signup-sem-sessao` (PR aberto para a `develop`; a `feat/web-integracao-contratos` já foi mergeada no #183)

### Caio

- **Feature**: certification-platform (`.specs/features/certification-platform/`)
- **Phase / Task**: #125 (desafio de código com GitHub), T36 a T43 prontas e commitadas na branch, ainda sem push nem PR. Depois: #126 (T49–T56) e #127 (T57–T60), empilhadas
- **Completed**: T36 cliente do GitHub, T37 provisão do repositório, T38 webhook de push (HMAC), T39 envio e avaliação de etapa, T40 `workflow_run` e `challenge.pipeline-timeout`, T41 fechamento (`POST .../finish`, `deadline.challenge`, `challenge.close`, INT-02), T42 `GET .../challenge`, T43 refação (2ª tentativa com seed e repositório novos, dentro do `start`). Depois: auditoria `ponytail-audit`, revisão `open-code-review-delegate` (41 de 41 arquivos revisáveis, 8 pulados por extensão, lockfile e specs) e passe de segurança. Corrigido em `fix(api): fechamento do desafio…`: sinal INT-02 duplicado com "Finalizar" e prazo juntos, retry do fechamento que não reenfileirava a análise, envio com compare 404 que alertava o admin, um fechamento por consulta ao estado, conteúdo relido do disco a cada chamada. Validação local: `tsc --noEmit`, `eslint .`, 225 unitários e os e2e dos arquivos da #125 e do contrato (210 no último lote). O gate completo (suíte inteira e `pnpm build`) **não rodou local**: fica para o CI
- **In-progress** (file:line): none
- **Next step**: o diff contra a `develop` tem cerca de 3,5 mil linhas, acima das 900 por PR: decidir a divisão (a branch já tem um commit por task) antes de abrir o PR. Em seguida #126 e #127
- **Blockers**: `PUBLIC_API_URL` não está documentado na infra de produção: se faltar, o webhook aponta para `localhost` e nenhum push chega (o envio ainda funciona pelo SHA da branch, CHAL-21); definir no deploy. `pipeline` do `lastPush` não é gravado (null no contrato). Divergências com a spec: `baseSha` é o SHA do commit de configuração, não o HEAD do template; `provisionError` guardado como texto `CODIGO: mensagem`; `REJECTED_RUN` e `IGNORED_LATE` viram `REJECTED_TESTS`; a refação ficou em `start`, não em `retry.service.ts`; o contrato ganhou o 503 do envio sem push
- **Uncommitted files**: `.claude/skills/*` (trabalho à parte, não entra no commit)
- **Branch**: feat/api-desafio-codigo-125

### Matheus

- **Feature**: certification-platform (`.specs/features/certification-platform/`)
- **Phase / Task**: T48 (eval de qualidade da revisão) concluída; PR para a `develop` aberto. Não resta task minha no `tasks.md`
- **Completed**: T3, T8, T10, T12, T44 a T48, T61 a T69 (PRs #134, #136, #137, #139, #141, #142, #144 e #148) e o CI do `ai/` (PR #36). Na T48, o eval rodou com a API real: a revisão fica no Haiku 5.5 (Spearman 1,00 na última rodada; `context.md`, "Eval do Haiku, T48"). O eval achou 10% de `LLM_INVALID_OUTPUT` (critério faltando ou repetido); os critérios da saída do Claude viraram chaves fixas na revisão e na defesa, e a revisão exige citação e ponto de investigação no schema. Depois: 0 falhas em 80 revisões. O contrato HTTP não mudou
- **In-progress** (file:line): none
- **Next step**: acompanhar o PR da T48. Depois, ajudar a equipe no que faltar para a demo (deploy T87 com o repositório privado e a `ANTHROPIC_API_KEY` de produção)
- **Blockers**: Para o Caio: o `backend` repete 3 vezes uma chamada que recebeu 413 antes de pausar, e o design diz que não adianta repetir; o `deploy.yml` (T87) precisa clonar `ProgramadoresSemPatria/repo-privado-matheus` com uma credencial só de leitura e copiar os três bancos antes do sync, e o `ai` de produção precisa de uma `ANTHROPIC_API_KEY`; as instruções da AI Engineer usam `{{maxOutputTokens}}`; no CHAL-10, a união dos `allowedFiles` das etapas 1 a N vale para as três trilhas. No `ai`: o limite de 2 MB só olha o `Content-Length`, e um pedido sem esse header passa (o `backend` sempre o manda); uma citação com linha além do fim do arquivo ainda é recusada no código (1 em 130 no eval), e o `backend` repete a chamada. `EVALUATE_MODEL` e `INTERVIEW_MODEL` sem default
- **Uncommitted files**: none
- **Branch**: feat/eval-qualidade-t48
