# Certification Platform Context

**Gathered:** 2026-12-07 (grilling round 1)
**Spec:** `docs/specs/features/certification-platform/spec.md` (not written yet)
**Status:** Gathering decisions - grilling in progress

---

## Feature Boundary

Plataforma que certifica um profissional em UMA de três roles (Full Stack Engineer, AI Engineer, Data Engineer), escolhida pelo candidato, por meio de três etapas sequenciais - avaliação teórica, code challenge e defesa técnica com IA - e emite um certificado verificável publicamente. IA é obrigatória dentro do produto e no desenvolvimento. Equipe: 3 devs (stack comum Node.js), 1 semana de hackathon.

---

## Implementation Decisions

### Isolamento de serviços (AD-007)

- Cada serviço mantém dependências, configurações e lockfile próprios; os clientes
  gerados ficam no app consumidor. Os contratos OpenAPI continuam compartilhados.
  - user: "quero isolar dependencias de cada serviço, n quero que fiquem compartilhadas"

### Identidade e acesso (R1-Q1)

- Login padrão com JWT + GitHub OAuth. - user: "Vamos implementar um login padrão com JWT e Github OAuth."
- Pendente (rodada 2): login por e-mail/senha além do GitHub? Validação contra a base Borderless.

### Trilhas (R1-Q2)

- Três trilhas funcionais; **AI Engineer é a trilha vitrine** da demo. - user: "Queremos colocar como vitrine a trilha de AI Engineer, ja que o projeto é mais focado em IA. Porém manter as outras trilhas mencionadas."
- Linguagem por desafio (recomendação aceita implicitamente, a confirmar com os temas): Full Stack = TypeScript; AI Engineer = Python; Data Engineer = Python + SQL. Testes ocultos caixa-preta.

### Fluxo, tentativas e carência (R1-Q3)

- Etapas sequenciais Teoria -> Desafio -> Defesa com corte por etapa.
- Carência de **3 dias** após reprovação. - user: "Queremos diminuir o período de carência, para 3 dias."
- "Duas tentativas ativas para o usuario antes da reprovação" - semântica pendente (rodada 2).

### Pontuação (R1-Q4) - aceito

- Final = Teoria 20% + Desafio 40% + Defesa 40%.
- Desafio = 60% testes ocultos (determinístico) + 40% code review por IA com rubrica.
- Defesa = rubrica 25/25/20/15/15 (compreensão do código / justificativa / domínio de conceitos / identificar problemas / propor melhorias).
- Aprovado se final >= 70 e nenhuma etapa < 60. Sem níveis.

### Etapa teórica (R1-Q5)

- Banco curado por role (IA ajuda a redigir, humano revisa), múltipla escolha com cenários, uma por tela, sem voltar, alternativas embaralhadas.
- **15 questões sorteadas, 3 minutos cada.** - user: "Quero aumentar o tempo de cada questão para 3min, com 15 questões."

### Code challenge - repositório (R1-Q6)

- O candidato cria o repositório **na própria conta**, a partir do template da role, via Octokit. - user: "O próprio usuário é redirecionado para criar um repositório na própria conta, utilizando o template pré definido com base na Role (...) e tudo isso vai ser feito através do octokit."
- A plataforma recebe as alterações via evento (webhook) do GitHub. - user: "A nossa plataforma não precisará baixar o código novamente, pois iremos rebeber no evento do octokit somente a alteração do usuário."
- Pendente (rodada 2): onde rodam os testes ocultos e como a plataforma obtém o conteúdo (payload de push não traz o conteúdo dos arquivos).

### Code challenge - tempo (R1-Q7)

- **1 hora**, contada a partir do início do desafio. - user: "quero diminuir para 1h o desafio técnico."
- Variante por seed (recomendação, não contestada).

### Defesa com IA (R1-Q8) - aceito

- Texto, 6 perguntas adaptativas citando trechos reais do código, 4 min por resposta, colar bloqueado (P1).
- Modificação ao vivo: IA pede mudança pequena, candidato faz push em 15 min, teste oculto valida (P2).
- Voz (P3).

### Integridade (R1-Q9) - aceito

- IA permitida durante o desafio; a defesa prova domínio.
- Sinais (tempo, sorteio, seed, paste bloqueado, troca de aba/foco, histórico de commits, consistência código x defesa) geram flags para revisão humana; nunca reprovação automática. Sem webcam.

### Certificado e verificação (R1-Q10)

- Página pública `/verify/<code>`, QR code no PDF, payload assinado Ed25519 com chave pública publicada, status válido/revogado/expirado, validade 2 anos. LinkedIn P2, Open Badges 3.0 P3.
- **Adicional:** histórico público com evidências, notas, perguntas de auditoria das decisões do code challenge, e o repositório do challenge público. - user: "queremos colocar um histórico com evidências, notas, demonstrando as perguntas da auditoria das decisões que ele tomou no code challenge, e o repositório do code challenge público."

### Stack (R1-Q11)

- NestJS (API/orquestração) + Next.js (front) + PostgreSQL/Prisma; jobs assíncronos via fila no Postgres.
- **Serviço de IA em Python**, comunicação NestJS <-> Python via API HTTP. - user: "A parte de IA será com Python, e a comunicação do NestJS com Python vai ser via API."
- **Monorepo único** por enquanto. - user: "Tudo no mesmo repositório (por enquanto)."
- **Deploy em aberto.** - user: "A parte de deplou ficara em aberto por enquanto, não decidimos ainda."

### LLM (R1-Q12)

- Claude (Anthropic API) atrás de um adapter. Modelos por tarefa definidos no Design.

### Idioma (R1-Q13)

- Interface e certificado em **Português e Inglês, conforme o idioma do navegador**. - user: "Português e Inglês. Baseado no navegador do usuário."

---

### Rodada 2 (2026-12-07)

- **R2-Q1 Login: opção (a).** Cadastro com e-mail e senha, emitindo JWT próprio. O GitHub é conectado depois via OAuth, obrigatório antes do desafio. - user: "Opção A." Pendente: validação contra a base Borderless e detalhes de verificação de e-mail e senha.
- **R2-Q2 Tentativas: opção (a), por etapa.** Uma refação por etapa. A segunda falha reprova a tentativa e inicia a carência de 3 dias. Refazer o desafio gera um novo repositório com nova seed. - user: "Opção A."
- **R2-Q3 Correção: opção (a), workflow no repositório do candidato.** - user: "Opção A. Nessa parte de forjar, vamos validar no nosso sistema de ele alterar somente os arquivos que permitirmos, se for alterado qualquer arquivo fora do escopo será invalidado a atividade."
- **R2-Q4 Repositório público sempre**, desde a criação. - user: "Público sempre."
- **R2-Q5 Evidências públicas: aceito.** SHA avaliado, notas por etapa e por critério, resultado dos testes (sem o código dos testes), perguntas e respostas da defesa com a justificativa da IA, e linha do tempo com horários do servidor. A teoria aparece só com a nota. Alertas de integridade só para o admin.
- **R2-Q6 Temas dos desafios: aceitos com ressalva.** - user: "Sim, mas com ressalvas, sera modificado depois quando tivermos o template pronto." AI Engineer: RAG com citações, recusa e saída por schema, com `LLMClient` falso nos testes. Full Stack: API de reservas + tela. Data Engineer: ETL de CSVs para DuckDB com relatório de qualidade.
- **R2-Q7 Início da defesa: aceito.** "Finalizar desafio" encerra antes do prazo. A defesa usa o último SHA dentro do prazo e pode ser iniciada em até 24h, depois que a análise fica pronta. Pushes fora do prazo são ignorados.
- **R2-Q8 Painel admin: aceito.** Lista e filtros de tentativas, detalhe com alertas, revogar certificado com motivo, zerar carência. Banco de questões e desafios versionados no repositório.
- **R2-Q9 Identidade: aceito.** Nome Skillproof, tema escuro primeiro (com claro), estética técnica e editorial, uma cor de destaque, certificado e página de verificação sóbrios.
- **R2-Q10 Divisão: aceito.** A = Next.js, B = NestJS, C = serviço de IA em Python + conteúdo AI Engineer. OpenAPI no dia 1.
  - **Nomes (2026-12-09):** A = Vandilson (web), B = Caio (api), C = Matheus (ai). As tarefas e o handoff usam os nomes. - user: "dev web (tirar o web) Vandilson, o da API é o Caio e da IA o Matheus"
- **R2-Q11 Demo: aceito.** Trilha AI Engineer ao vivo, modo demo com tempos curtos, push de solução pronta, defesa curta, emissão, QR no celular, tela "IA no desenvolvimento".

### Rodada 3 (2026-12-07)

- **R3-Q1 Pipelines.** - user: "Os pipelines irão rodar um repositorio do proprio usuario que vai vir do nosso template." Os três reforços (resultado buscado via API com hash do workflow, testes caixa-preta isolados, parametrizados por seed) são compatíveis com essa decisão; confirmação pendente na rodada 4.
- **R3-Q2 Code challenge dividido em etapas.** - user: "Code challenge vai ser dividido em etapas, se ele enviar o arquivo sujo em uma das etapas vai reiniciar a etapa, não ira passar para a proxima." Arquivo fora do escopo bloqueia o avanço e reinicia a etapa. Detalhes (quantidade de etapas, regra de avanço, tempo) pendentes na rodada 4.
- **R3-Q3 Sem base Borderless; resto aceito.** - user: "Retirar essa base borderless. E considerar as outras." Cadastro aberto com nome, e-mail e senha (mínimo de 8 caracteres, argon2), JWT de acesso de 15min + refresh, bloqueio temporário após 5 senhas erradas. Verificação de e-mail e recuperação de senha em P2.
- **R3-Q4 Timers no servidor: aceito.** Reload ou queda não pausa; retomada com o tempo restante; item expirado vale 0.
- **R3-Q5 Uma role por usuário.** - user: "A regra é que o usuário só pode certificar um dos três roles (AI Engineer, Fullstack ou Data Engineer)." Detalhe de quando a role trava, pendente na rodada 4.
- **Premissas da rodada 3 sem objeção:** retry 3x com espera crescente e depois pausa + alerta ao admin; limite de tokens por tentativa; admin via seed; PDF no idioma do navegador; LGPD fora de escopo; modo demo por flag de ambiente.

### Rodada 4 (2026-12-07)

- **R4-Q1 Dados via Octokit.** - user: "Todos os dados serão enviados através do octokit." A plataforma obtém resultados, runs, artefatos e diffs pela API do GitHub (Octokit), sem POST de nota vindo do workflow. Isolamento dos testes em containers e valores por seed: premissa do agente, sem objeção do usuário.
- **R4-Q2 Estrutura em etapas: aceito.** 3 etapas dentro de 1h total, lista de arquivos permitidos e testes por etapa, instruções na plataforma e em `STEPS.md`, nota do desafio = média ponderada das etapas (60% testes + 40% code review da IA).
- **R4-Q3 Avanço exige 100% dos testes da etapa.** - user: "Sim, exigir 100% dos testes." Envio com arquivo fora do escopo é recusado, a etapa volta para em andamento, o relógio continua e não gasta tentativa; a plataforma não mexe no repositório.
- **R4-Q4 Role trava na emissão (opção b).** - user: "B." O usuário troca de role entre tentativas enquanto não tem certificado; ao ser certificado, não pode certificar outra role.

### Rodada 5 (2026-12-07)

- **R5-Q1 Prazo estourado com etapas incompletas: aceito.** A parte de testes conta 20 pontos por etapa concluída. O code review avalia o último SHA dentro do prazo. Desafio abaixo de 60 reprova a etapa (conta como tentativa, nova seed na refação). Com 60 ou mais, segue para a defesa. - user: "Sim"
- **R5-Q2 Carência por usuário: aceito.** - user: "Sim, e cada usuário tem 2 tentativas ativas." Interpretado como as 2 tentativas por etapa de R2-Q2, com uma certificação ativa por vez. Confirmado em 2026-12-08 (ver abaixo).

### Pontos adiados (2026-12-07 → 2026-12-08)

- **Adiamento.** - user: "Sobre esses pontos que você mencionou, eu quero decidir mais tarde."
- **Decisão sobre os pontos 1 a 3.** - user: "De 1 até 3 pode aceitar, a 4 ainda tenho que validar com meu time, de qualquer forma, deixe esse ponto pendente para ser analisado depois."
  - **1. "2 tentativas ativas" = 2 tentativas por etapa.** Uma certificação em andamento por vez. Reprovar com todas as etapas ≥60 e final <70 encerra direto (RES-03).
  - **2. Rubrica do code review = base comum + critério da role, 25% cada.** Corretude e casos de borda; design e organização; legibilidade e tratamento de erros; critério da role (AI Engineer: avaliação e custo do uso de LLM; Data Engineer: qualidade dos dados e reprocessamento sem duplicar; Full Stack: contrato da API e validação de entrada). REV-07.
  - **3. Defesa não iniciada em 24h = reprovação da etapa.** A 2ª tentativa ganha nova janela de 24h (DEF-14). Prazos congelados em `PAUSED` (ATT-10).
  - **4. Testes visíveis/isolados: decidido em 2026-12-08, opção A** (ver "Ponto 4" abaixo). Era: O usuário vai validar com o time. Opções apresentadas: A visíveis + seed + containers separados (default atual); B visíveis + suíte oculta no fim, rodada pela plataforma (muda AD-003); C tudo oculto; D visíveis sem isolamento.

### Design - Rodada D1 (2026-12-08)

- **D1-Q1 Orquestração e banco.** - user: "A gente vai ter somente um banco, que vai ser o PostgreSQL, e a gente vai utilizar o JSON-B para armazenamento de documentos, no caso das questões e respostas." Um único PostgreSQL; questões e respostas como documentos em colunas JSONB. A escolha entre A (NestJS orquestra, Python sem estado) e B (Python também worker) ainda não foi respondida: perguntado de novo na rodada D2.
- **D1-Q2 Deploy: Azure.** - user: "Azure, pois temos créditos la". Serviços específicos da Azure: rodada D2.
- **D1-Q3 Custo de LLM: centavos de dólar por tentativa.** - user: "temos que diminuir bastante esse custo, para centavos de dólar, utilizar o Haiku ou Sonnet talvez." A proposta de Opus 5.5 nas três funções com teto de US$ 3 foi recusada. Modelo e teto: rodada D2.

### Design - Rodada D2 (2026-12-08)

- **D2-Q1 NestJS é o único serviço que grava no Postgres (opção A).** pg-boss no próprio Postgres; o serviço Python não tem banco nem estado e devolve JSON validado. - user: "Q1 e Q2 vamos nas suas recomendações"
- **D2-Q2 JSONB para documentos, colunas para o que é filtrado ou entra em regra.** Banco de questões continua versionado no repositório e é copiado por seed, a cada deploy, para uma tabela com conteúdo JSONB e hash de versão; a tentativa aponta para a versão exata da questão. JSONB: respostas da teoria, perguntas e respostas da defesa, justificativas da IA por critério, resultado dos testes por etapa. Colunas: usuário, trilha, status, etapa, prazos, notas, presença de sinais de integridade. - user: "Q1 e Q2 vamos nas suas recomendações"
- **D2-Q3 Azure, com Neon no banco.** Azure Container Apps (Next.js, NestJS, serviço Python sem ingress externo), Azure Container Registry, Azure Key Vault (chave Ed25519 e segredos), deploy por GitHub Actions a cada push na `main`. O banco é Postgres no **Neon**, não o Azure Database for PostgreSQL. - user: "Sim, porém Neon para DB (Postgres)"
- **D2-Q4 Claude direto pela API da Anthropic, sem Microsoft Foundry.** - user: "Direto pela API do Claude, sem microsoft"
- **D2-Q5 Claude Haiku 5.5 nas três funções.** Revisão de código e avaliação da defesa com esforço `high`, entrevistador com `medium`. Teto de US$ 0,15 por tentativa; ao atingir, `PAUSED` com alerta ao admin. Antes da demo, as duas funções que dão nota rodam sobre ~10 soluções de exemplo; se o Haiku errar a ordem, a revisão de código passa para o Claude Sonnet 5.5. Estimativa: ~US$ 0,02-0,03 por tentativa (até ~US$ 0,12 com Sonnet na revisão). - user: "vamos na sua recomendação"

### Design - Rodada D3 (2026-12-08)

Fatos levantados nos docs do Neon (2026-12-08): regiões Azure descontinuadas para projetos novos (o Neon roda na AWS); Free = 100 CU-horas/projeto/mês, pausa de 5 min fixa, 10 branches/projeto, compute suspenso ao esgotar a cota; pooler em PgBouncer modo transação (migrations e sessão longa usam a conexão direta).

- **D3-Q1 Região: sem definição.** - user: "Vamos de Neon gratuito e Azure iremos utilizar créditos que já temos, não precisa definir região. É apenas um projeto para Hackaton." Usa o padrão de cada serviço.
- **D3-Q2 Neon no plano Free.** - user: "Plano free." O risco de esgotar as 100 CU-horas vai para Risks & Concerns do design, com mitigação.
- **D3-Q3 Um único ambiente na Azure, `demo`, com `DEMO_MODE=true` e a branch `demo` do Neon.** Produção com tempos reais fica para depois do hackathon. - user: "Vou na sua recomendação"
- **D3-Q4 Dev local com branch própria do Neon por dev e Cloudflare Tunnel para o webhook (`PUBLIC_API_URL`).** - user: "Sim, só lembrando que vai ser Neon 100% free." As branches de dev contam na mesma cota de 100 CU-horas do projeto.
- **D3-Q5 Monorepo com pnpm workspaces + Turborepo; serviço Python com FastAPI, Pydantic, SDK `anthropic` e uv; clientes gerados a partir do OpenAPI** (Python → cliente TS do NestJS; NestJS → cliente do Next.js). - user: "Sim"

### Ponto 4 - decisão (2026-12-08)

- **Opção A: testes visíveis, valores por seed, código do candidato e testes em containers separados, tudo no `grade.yml` do repositório do candidato.** AD-003 continua valendo. - user: "Vamos de A, pode seguir para o design.md"
- Reforço incluído na recomendação apresentada junto com a opção A: os testes geram parte dos dados na hora da execução, a partir da seed da tentativa e do id do run, gravado no artefato. Fica no design (grader), sem requisito novo na spec.

### Evidências e uso de IA (2026-12-08)

- **Sem histórico de commits na verificação.** A proposta de VER-14 foi recusada; a linha do tempo continua como em VER-09. - user: "Na verdade não quero colocar histórico de commits."
- **PDF de uma página com a nota de cada etapa e o SHA final.** As evidências completas ficam na página de verificação. CERT-04 alterado. - user: "Sim"
- **IA na teoria: manter como está (opção A).** Sem reduzir o tempo por questão; a troca de aba segue como sinal. - user: "Opção A. Obs: Além da troca de aba como um sinal, tem mais algum mecanismo que a gente pode utilizar para tentar bloquear essa parte da IA na avaliação teórica? Exemplo: bloquear o usuário de copiar e colar." Mecanismos extras: rodada seguinte.
- Confirmado pelo usuário: a IA não é bloqueada no processo; a defesa decide. - user: "Sobre a questão do Candidato utilizar IA no processo, nosso intuito não é bloquear. Na defesa técnica, vamos pegar essa situação, se ele sabe explicar o que ele fez ou não. Se ele não souber, ele vai ficar reprovado."

### Integridade na teoria e contratos (2026-12-08)

- **INT-05 e INT-06 adicionados à spec.** Bloquear copiar, selecionar e o menu de contexto na teoria e na defesa, com cada tentativa de copiar registrada como sinal; sinal quando a resposta da teoria é confirmada até 10 s depois de voltar à aba. Nenhum altera nota (INT-03). - user: "Q1 sim, Q2 sim, pode seguir para as tasks"
- **Contrato primeiro.** `backend/contracts/api.openapi.yaml` e `ai/contracts/ai.openapi.yaml` escritos no dia 1, revisados pelos três devs, são a fonte da verdade dos contratos; o front usa o cliente gerado e um mock (Prism); o CI compara o OpenAPI gerado pelo código com esses arquivos. Substitui a direção de D3-Q5 (AD-006). - user: "Q1 sim, Q2 sim, pode seguir para as tasks"
- **`/docs` de um integrante do time:** PRD, contratos e arquitetura. A `docs/specs/` continua a fonte da verdade das regras e do design; os contratos do `/docs` são os próprios arquivos OpenAPI.
- **Design aprovado.** - user: "Q1 sim, Q2 sim, pode seguir para as tasks"

### Contratos (2026-12-08)

- **PRD enxuto em `docs/prd.md`:** resumo de produto que aponta para os IDs da spec, sem repetir as regras. - user: "A, pode seguir para a próxima pergunta"
- **T7 e T8 adiantados:** os contratos são escritos antes da fase 1 e validados com `redocly lint`; o T7 deixa de depender do T6. - user: "A, pode seguir para a próxima pergunta"
- **Convenções:** OpenAPI 3.1; erros RFC 9457 com `code`; cookies; `202` + polling para ações em fila; camelCase; paginação `page`/`pageSize`; `/v1` exceto `/.well-known` e o webhook, que entra no contrato com a tag `internal`. - user: "Aceito, pode seguir para a próxima pergunta"
- **Exemplos nomeados pelos arquivos de `frontend/design/exports/`**, um por estado desenhado. - user: "sim"
- **Escopo = endpoints do design.** Campos que faltarem entram direto; endpoint novo ou regra nova só com confirmação. - user: "sim"
- **`POST /attempts/current/theory/start`** para iniciar e refazer a teoria (o design não tinha esse endpoint). - user: "Novo POST theory/start (Recommended)"
- **Último push com resultado dos testes:** a API lê o `grade.yml` a cada `workflow_run` só para exibir (`lastPush.pipeline`); a decisão continua no envio (CHAL-12). - user: "Ler a cada push (Recommended)"
- **Revisão:** o usuário revisa sozinho; a branch fica local, sem push e sem PR. - user: "pode, mas devo ver sozinho mesmo isso"

### Revisão dos contratos (2026-12-09)

Correções da revisão contra a spec, todas aceitas. - user: "pode aplicar todas as correções"

- Verificação: evidências com Válido e Expirado; só o cabeçalho com Revogado e Assinatura inválida, seguindo as telas (exceção anotada em VER-05..09).
- Removido o erro `NO_PUSH_YET`: sem push registrado, o envio usa o SHA da branch padrão via Octokit (CHAL-21).
- Removido `remainingAttempts` do login: revelaria quais e-mails têm conta.
- `STAGE_NOT_AVAILABLE` (409) nos GET de etapas ainda não alcançadas.
- Status do desafio ganha `PASSED`, `RETRY_AVAILABLE` e `FAILED`, como a teoria e a defesa.
- Em `PAUSED`, os `deadlineAt` vêm `null`; o tempo congelado fica em `/me`.
- Resposta da defesa até 20.000 caracteres, com contador no web.
- Exemplos novos para os estados da tabela "Screens" sem PNG.

### Revisão do contrato api ↔ ai (2026-12-09)

Revisão do Matheus no `ai.openapi.yaml` (T8). - user: "sobre as outras opções, irei seguir suas recomendações"

- **Rubrica da defesa fica no `ai` (opção A do T47).** O pedido do `/v1/defense/evaluate` só levaria `id` e `weight`, mas o modelo precisa das descrições dos critérios, que ficariam no `ai` de qualquer jeito. A rubrica é a mesma nas três trilhas, como a base comum da revisão. O `backend` recebe os pesos no `maxScore` de cada critério.
- **Notas somadas no código, nunca pelo modelo.** O Claude devolve nota e justificativa por critério; o `ai` limita cada nota ao `maxScore` e soma o `score`; o `backend` confere a soma antes de gravar. O schema enviado ao Claude é um modelo interno, sem `score` total nem `usage`.
- **Exemplos coerentes com os arquivos enviados:** todo `anchor` e toda citação apontam para arquivo e linhas presentes em `files`, porque os exemplos são fixtures do `FakeLLM`.
- `maximum: 10` na nota de cada critério da revisão e nos níveis do critério da trilha; resposta 500 com `INTERNAL_ERROR`.
- **Limite de tokens no `ai` (opção b).** O design mandava o `backend` contar os tokens com `count_tokens`, que é uma chamada à API da Anthropic. Regra do time: o NestJS cuida da plataforma; tudo o que é IA fica no Python. - user: "IA será somente com Python" / "quero seguir sua recomendação"
  - O `backend` filtra os arquivos de código da solução (assunto do repositório) e envia `allowedPaths`; o `ai` conta, corta acima de 60 mil tokens (fora de `allowedPaths` primeiro, depois os maiores) e devolve `omittedFiles`.
  - A defesa recebe só os arquivos usados na revisão: pergunta sobre o mesmo código, reaproveita o cache de prompt e não conta de novo.
  - Corpo acima de 2 MB: 413 `PAYLOAD_TOO_LARGE`; o `backend` pausa a tentativa com alerta, sem reprovar.
  - Descartadas: estimar tokens pelo tamanho do texto no `backend` (a regra de token ficaria no NestJS) e um endpoint `/v1/tokens/count` (salto HTTP a mais).

### Início do web (2026-12-09)

Decisões do Vandilson ao começar o `frontend`.

- **O Vandilson faz o T1 no lugar do Caio.** O T1 (monorepo) bloqueava o T4 e o T3, e o Caio ainda não tinha começado. - user: "Eu faço o T1 (Recomendado)". O Caio precisa ser avisado antes de começar o T2.
- **Tailwind CSS para o tema do `frontend`.** As cores e fontes do `frontend/design/` viram os tokens do Tailwind, para montar as telas mais rápido. - user: "Tailwind CSS (Recomendado)". Descartado: CSS Modules com variáveis CSS (mais CSS escrito à mão por tela).
- **A estrutura de pastas segue o plano** (`frontend`, `backend`, `ai`). Trocar os nomes para `frontend` e `backend` foi levantado e descartado. - user: "pode deixar como o plano então"
- **Clientes gerados com openapi-typescript + openapi-fetch** (T9, e o T10 segue o mesmo). O build gera só os tipos do YAML; o cliente é um `fetch` tipado (`client.GET('/v1/me')`). - user: "openapi-typescript + fetch (Recomendado)". Descartados: `@hey-api/openapi-ts` (uma função por operação, mais código gerado) e `orval` (mais pesado, e os mocks dele duplicariam o Prism).

### Layout do web, T70 (2026-12-09)

Decisões do Vandilson antes do T70. A spec não tem capture vinculante; o design de referência é o redesenho em `design/exports/` (PR do Matheus).

- **O tema do web passa para o do redesenho antes do T70, em commit próprio.** Cores e fontes do Tailwind saem de `design/generator/skp_ui.py` (violeta-escuro, Space Grotesk e Poppins) no lugar do tema antigo (azul-marinho, dourado, Fraunces e Public Sans). - user: "Migrar antes, commit próprio (Recommended)". Descartados: migrar dentro do commit do T70 (menos atômico) e manter o tema antigo (o layout seria refeito).
- **Menu e barra do topo só com o que a spec cobre.** Menu: Início, Certificações e Meus certificados. Topo: avatar com sair. Ficam fora a busca, o sino de notificações e o item "Histórico" do redesenho, que não têm requisito nem API. - user: "Só o que a spec cobre (Recommended)". Descartado: mostrar esses controles sem ação.
- **Selo "Modo demo" como pílula fixa no canto inferior direito, em todas as rotas** (DEMO-02). O redesenho não desenhou o selo. Etiqueta âmbar por cima do conteúdo, que não empurra o layout e aparece também nas telas públicas sem barra do topo. - user: "Pílula fixa no canto (Recommended)". Descartados: faixa no topo (empurra todas as telas) e etiqueta dentro de cada cabeçalho.
- **O web lê o `GET /v1/config` no servidor do Next, com cache de 60 s.** O selo chega pronto no HTML, sem piscar. O endereço vem de `API_URL` (no dev, o mock em `localhost:4010`). Se a API falhar, a página abre sem o selo. - user: "No servidor do Next, com cache (Recommended)". Descartado: buscar no navegador (o selo pisca e cada visita chama a API).

### Sessão do web, T71 (2026-12-09)

Decisões do Vandilson antes do T71, em entrevista.

- **O navegador chama a API pelo proxy do Next** (`rewrites` de `/api/*` para `API_URL`). Sem CORS e sem depender de `SameSite` entre domínios. - user: "Proxy do Next via rewrites (Recomendado)". Descartado: chamar a API direto com `credentials: 'include'` (exige CORS com credenciais e web e API no mesmo site).
- **As telas logadas buscam dados no navegador.** O refresh renova cookies, e um Server Component não grava cookie. O servidor fica só com dados públicos, como o `GET /v1/config`. - user: "No navegador (Recomendado)". Descartados: buscar no servidor (o refresh exigiria `proxy.ts` ou route handler) e o modo misto (dois caminhos de refresh).
- **Só o 401 do cliente protege as rotas** (AUTH-07). Sem `proxy.ts` do Next por enquanto; a tela logada pode piscar antes do redirecionamento. - user: "Só pelo 401 do cliente (Recomendado)". Descartado: `proxy.ts` com o cookie de sessão, que depende do nome dos cookies, que o contrato não fixa.
- **Depois do login, volta para a tela de onde caiu** (`/login?next=<caminho>`). O `next` só vale se for caminho interno (`safeNext`), para não virar redirecionamento aberto. - user: "Volta para onde estava (Recomendado)". Descartado: sempre `/dashboard`.
- **Um refresh por vez.** O refresh token é rotativo, então 401s simultâneos esperam o mesmo refresh. `login`, `signup`, `logout` e o próprio `refresh` nunca disparam refresh.
- **O arquivo é `frontend/src/lib/api/browser.ts`**, e não `frontend/src/lib/api.ts` como no T71 original, porque já existe a pasta `lib/api/`. O `tasks.md` foi ajustado.

### Escopo do eval dos modelos (2026-12-09)

- **O eval do T48 cobre só a revisão de código.** O D2-Q5 previa as duas funções que dão nota sobre as ~10 soluções, mas o `evals/run_eval.py` avalia só a revisão, e o critério de troca para o Sonnet 5.5 vale para ela. A avaliação da defesa fica no Haiku 5.5 sem eval próprio. Descartado: estender o eval à defesa (exige respostas de exemplo ordenadas e gasta mais tokens). - user: "sobre a divergência, quero seguir sua recomendação."

### Cadastro do web, T72 (2026-12-10)

Decisões do Vandilson antes do T72, em entrevista. A tela de referência é `frontend/design/exports/02-cadastro.png`.

- **A branch da T72 sai da `feat/web-sessao`**, porque a T72 usa o cliente da T71, que ainda estava em PR. - user: "Da feat/web-sessao (Recomendado)".
- **(Substituída pela decisão abaixo, AD-010.) E-mail já cadastrado mostra "E-mail ou senha inválidos", no formulário.** Diverge da AUTH-02 original ("E-mail já cadastrado") e do design ("E-mail já cadastrado. Entre com a sua senha."). A mensagem não fica sob o campo e-mail, e o link "Entre" saiu. A AUTH-02 foi ajustada no `spec.md` e o check C2 no `tasks.md`. A API continua respondendo `409 EMAIL_TAKEN`, então o efeito é só visual; esconder a conta de quem chama a API direto seria mudança no `backend`. - user: "coloque só email ou senha invalidos". Descartados: o texto exato da spec e o texto do design, com e sem link.
- **E-mail já cadastrado mostra "E-mail já cadastrado. Entre com a sua senha." no cadastro.** Substitui a decisão anterior ("E-mail ou senha inválidos"), que confundia: essa mensagem fica só no login. Aceita-se que a mensagem revele que o e-mail tem conta, em troca de clareza. O texto sai no toast; o link "Entrar" do rodapé do formulário leva ao login. - user: "isso deve aparecer no signin, mas no signup não deve aparecer essa mensagem... signup é signup com as msgs de erro próprias". Escolhido: o texto do design.
- **Só a API valida os campos.** O web não repete o mínimo de 8 nem o formato do e-mail: mostra a mensagem do código (`PASSWORD_TOO_SHORT` com o `details.minLength` da API, `VALIDATION_FAILED` pelo nome do campo, `EMAIL_TAKEN`). O formulário usa `noValidate`. A dica fixa "Mínimo de 8 caracteres" é cópia da captura. - user: "Só a API (Recomendado)". Descartado: validar também no cliente (a regra existiria em dois lugares).
- **(Substituída: AD-010.) Depois do cadastro vai para `/dashboard`**, ou para `?next=` quando é caminho interno (`safeNext`). - user: "/dashboard (Recomendado)". Descartado: `/tracks` direto.
- **O cadastro só cria a conta; depois leva ao `/login` com aviso de sucesso (AD-010).** O `POST /v1/auth/signup` responde 201 sem corpo e sem cookies, e o usuário entra pelo login. Muda contrato e backend (área do Caio). - user: "no signup o user tá criando uma conta... tire isso de fazer signup e logar já, signup é signup com as msgs de erro próprias". Escolhido: "Só criar e ir para o login", descartando manter "criar e já entrar".
- **Lacuna no contrato:** os códigos de campo do `VALIDATION_FAILED` (`INVALID_EMAIL`, `INVALID_ENUM`…) não são enumerados. O web mapeia a mensagem pelo nome do campo (`name`, `email`, `password`) e não pelo código do campo.
- **O título do design usa Space Grotesk Bold a 30 px com um contorno artificial** (`design/generator/skp_ui.py`, `title()`), um truque do Figma para parecer mais pesado. O web usa o peso 700 sem o contorno.

### Login do web, T73 (2026-12-10)

Decisões do Vandilson antes do T73. A tela de referência é `frontend/design/exports/13-estados-00-login-bloqueado.png`.

- **A branch da T73 sai da `feat/web-cadastro`**, porque a T73 usa o `public-header` e o padrão do formulário da T72. - user: "Da feat/web-cadastro (Recomendado)".
- **O horário de liberação sai na hora local do navegador, HH:mm** (o `lockedUntil` vem em UTC). - user: "Hora local do navegador, HH:mm (Recomendado)". Descartado: hora com data.
- **O botão fica desabilitado e reabilita sozinho no `lockedUntil`**, com o aviso saindo junto. A API segue decidindo: se ainda estiver bloqueado, responde 423 de novo. - user: "Desabilitado e reabilita sozinho no horário (Recomendado)". Descartado: desabilitado até recarregar.
- **Depois do login vai para `/dashboard`, ou para `?next=` quando é caminho interno** (`safeNext`), o que mantém o redirecionamento da T71. - user: "/dashboard, ou `?next=` interno (Recomendado)".
- **O bloqueio só aparece depois de uma tentativa que volta 423.** O contrato não tem rota para consultar o estado, então recarregar a página limpa o aviso. Sem `lockedUntil` válido no 423, a tela mostra a mensagem genérica.
- **Verificação visual:** o card tem 460 px como na captura; o botão bloqueado usa `bg-option` e `text-fg-faint`; o aviso usa `fail-bg` e `fail-border`. Sobram cerca de 2 px de deslocamento do card, e a logo do cabeçalho difere da captura (pendência da logo correta).

### Dashboard do web, T74 (2026-12-10)

Decisões do Vandilson antes da T74. As telas de referência são `13-estados-01` a `04` em `frontend/design/exports/`.

- **"Sem tentativa" mostra um cartão com o botão "Escolher trilha" para `/tracks`**; a escolha em si é da T75. A spec (Dashboard: "sem tentativa (escolha de role)") fala em escolha dentro do dashboard, e isso diverge. - user: "confirmo as 3 propostas".
- **O retorno do OAuth do GitHub (`/dashboard?github=connected|error&code=`) vira só um aviso** na T74 (GH-02, GH-03 e GH-04, com os textos da spec); o fluxo completo fica para a T75.
- **Os botões apontam para a rota final** (`/attempt/*`, `/certificate`), mesmo que a tela só exista nas próximas tarefas.
- **A contagem regressiva usa o `serverTime` do `/me`**, não o relógio do navegador; as datas saem na hora local.
- **O estado vem dos dados do `/me`**, na ordem: tentativa pausada, tentativa ativa, certificado, carência (`blockedReason: COOLDOWN`) e sem tentativa.
- **Os testes usam fixtures tipadas com o `Me` gerado**, espelhando os exemplos nomeados do contrato, em vez de ler o YAML (evita uma dependência nova).
- **Divergências do design:** `/v1/me` não traz as notas da última tentativa nem as notas por etapa do certificado, então os cartões com essas notas ficaram de fora. A captura `13-estados-04` é a tela "Análise do código", não o dashboard; no dashboard a pausa é um cartão com a mensagem do ATT-09. A barra de progresso "Avaliação atual" e a busca do topo não existem no `AppShell` ainda.
- **O texto da dica de tentativas não cita "3 dias"**, porque a carência vem de `config.timing()` e é 0 no modo demo.
- **Verificação visual:** conferida no navegador (1440x778) com o mock (exemplos `dashboard-em-andamento`, `dashboard-carencia`, `dashboard-certificado` e `tentativa-pausada`). A data da carência não tem o destaque laranja da captura.

### Escolha da trilha do web, T75 (2026-12-10)

Decisões do Vandilson antes da T75. A tela de referência é `03-escolha-trilha` em `frontend/design/exports/`.

- **O OAuth do GitHub continua voltando para `/dashboard?github=…`**, como diz o contrato. Quem clica em "Conectar GitHub" em `/tracks` vê o aviso no dashboard e volta a `/tracks` pelo botão "Escolher trilha". Sem contrato novo com o Caio. - user: "Manter o contrato (Recomendado)". Descartados: pedir um retorno para `/tracks` e tirar o botão.
- **Depois do `201` de `POST /v1/attempts` vai para `/dashboard`**, porque a tela da teoria (T78) ainda não existe. Trocar a rota quando ela sair. - user: "/dashboard (Recomendado)".
- **Os `409` (`ATTEMPT_ALREADY_ACTIVE`, `COOLDOWN_ACTIVE`, `ALREADY_CERTIFIED`) redirecionam ao dashboard**, que já mostra cada caso. Qualquer outro erro mostra uma mensagem curta e deixa tentar de novo. - user: "Redirecionar ao dashboard (Recomendado)".
- **Quem chega em `/tracks` com `eligibility.canStart: false` também vai ao dashboard**, sem mostrar a escolha.
- **"Conectar GitHub" é um link comum** para `/api/v1/github/connect` (navegação, não `fetch`). A mensagem de GH-03 e GH-04 segue no dashboard (T74), onde o OAuth termina.
- **Divergência do design:** os textos do "Como a certificação acontece" não trazem números (15 questões, 3 min, 1 hora, 6 perguntas), porque vêm de `config.timing()` e mudam no modo demo.

### Telas do admin do web, T76 (2026-12-10)

Decisões do Vandilson antes da T76. As telas de referência são `13-estados-18` a `20` em `frontend/design/exports/`.

- **A barra lateral tem só Tentativas.** O contrato só tem endpoints de tentativas; os alertas técnicos aparecem no detalhe da tentativa. Certificados e Alertas técnicos (e o badge de contagem) ficam de fora até haver endpoint. - user: "Só Tentativas (Recomendado)".
- **"Retomar tentativa" entra no detalhe quando a tentativa está `PAUSED`** (`POST /v1/admin/attempts/{id}/resume`, ATT-10). Nenhuma tela do design nem a T76 tinham o botão; sem ele o admin não destrava uma tentativa pausada. - user: "Botão no detalhe se PAUSED (Recomendado)".
- **Filtros sem busca por texto.** Trilha, Status e "Com sinais" viram `track`, `status` (repetidos) e `hasSignals`; a caixa de busca do topo não entra porque a API não filtra por texto. - user: "Sem busca (Recomendado)".
- **"Zerar carência" só aparece com `user.cooldownUntil` no futuro.** O design mostra o botão sempre, e isso diverge. - user: "Só com carência ativa (Recomendado)".
- **Paginação Anterior/Próxima**, com `?page=` na URL junto dos filtros; o design não tem controles de página, mas o contrato pagina. - user: "Anterior/Próxima simples (Recomendado)".
- **A revogação pede motivo (mínimo 3, máximo 500, como no contrato)** num modal; `ALREADY_REVOKED` fica no modal. Um `403` mostra que a área é só de admin (ADM-05). O web não esconde o painel de quem não é admin; só reage ao `403`.

### Hook de integridade do web, T77 (2026-12-10)

- **Um único `TAB_SWITCH` quando a aba some.** Trocar de aba dispara `blur` e `visibilitychange`; o hook envia só o `TAB_SWITCH` (com `leftAt` e `returnedAt`). `WINDOW_BLUR` sai apenas quando a janela perde o foco com a aba ainda visível. - user: "um único TAB_SWITCH".
- **`WINDOW_BLUR` vai sem `leftAt` e `returnedAt`**, porque o contrato os descreve só para `TAB_SWITCH`.
- **Só copiar e colar geram sinal.** Selecionar, arrastar e o menu de contexto são bloqueados sem sinal (INT-05 só pede sinal para copiar).
- **O hook devolve `questionProps` (texto da questão) e `answerProps` (campo de resposta).** O campo de resposta não leva `user-select: none`, que impediria digitar no Safari. As telas T78 e T81 espalham as props no JSX.
- **O contrato só tem `ref.questionIndex`.** Na defesa (T81), passar o número do turno como `questionIndex`; o `turnIndex` do exemplo do contrato não existe no schema.
- **O envio usa `browserApi()`**: um 401 tenta renovar a sessão e, se não der, leva ao login, como no resto do web.

### Tela da teoria do web, T78 (2026-12-10)

Referências: `04-teoria` e `13-estados-05` a `07` em `frontend/design/exports/`.

- **Sem as etiquetas da questão.** O design mostra "RAG", nível e tipo, mas `TheoryQuestion` só traz `index`, `prompt`, `options` e `deadlineAt`. - user: "sua recomendação" (omitir).
- **Painel "Questões" aproximado.** A API não devolve o estado de cada questão: as anteriores à atual aparecem como respondidas, só `lastExpiredIndex` aparece como expirada e as seguintes como pendentes. Uma expirada antiga aparece como respondida. Estado exato exigiria mudar o contrato com o Caio. - user: "sua recomendação".
- **`DASHBOARD_HREF` de `tracks.tsx` virou `THEORY_HREF`** depois de criar a tentativa (ATT-01); o redirecionamento de quem está bloqueado segue no dashboard. - user: "sua recomendação".
- **Textos sem prazos fixos.** O design diz "3 minutos", "3 dias" e "1 hora"; esses tempos vêm de `config.timing()` e mudam com `DEMO_MODE`, então os textos dizem só "tempo limite" e "uma espera". A nota mínima 60 é a constante `PASSING_SCORE` (THEO-08), porque o contrato não a devolve.
- **Os cartões "GitHub conectado" e "O que vem a seguir"** do estado aprovado (design 07) ficam de fora: o `/v1/theory` não traz o GitHub e as etapas seguintes ainda não existem. O botão "Ir para o code challenge" leva ao dashboard até a T79.
- **O tempo restante usa `useCountdown` (T74)**, contado pelo `serverTime` da API. Ao zerar, a tela espera 1 s e pede o estado de novo; `QUESTION_INDEX_MISMATCH` também recarrega o estado, e `ATTEMPT_PAUSED` leva ao dashboard.
- **Os testes precisam de um `useRouter` estável** no mock: `load` depende do `router`, e um objeto novo por render reinicia a carga em loop (o do Next é estável).

### Conteúdo AI Engineer, T65 (2026-12-11)

- **O banco de questões fica fora do repositório público.** O `ProgramadoresSemPatria/SkillProof` é público, e o `questions.yaml` entregaria perguntas e gabarito antes da prova (THEO-11). O `content/*/questions.yaml` está no `.gitignore`; o formato está em `content/_example/questions.yaml`, com questões falsas. O destino é um repositório privado da organização, que o Matheus vai pedir a um admin (membros não podem criar repositórios privados). Criptografar o arquivo no repositório foi feito e desfeito: também dependia de um segredo no deploy. - user: "Vou pedir ao administrador para tentar criar um repositório privado para mim."
- **O banco fica no repositório privado `ProgramadoresSemPatria/repo-privado-matheus`** (2026-12-12), criado por um admin: `ai-engineer/questions.yaml`, e depois `full-stack/` e `data-engineer/` (T67, T69). O README de lá explica como copiar o arquivo para `content/<trilha>/questions.yaml` antes do `content:sync`. - user: "O Admin criou o meu repositório privado. Pode fazer aquela situação que a gente tinha conversado"
- **Pendente**: o `deploy.yml` (T87) ler o banco do repositório privado, com uma credencial só de leitura (Caio).
- **O formato do `questions.yaml` segue o `content:sync` da T31** (2026-12-11): `answer` é o id da alternativa certa, e cada alternativa traz `text: {pt, en}`. O banco privado e o `content/_example/questions.yaml` usavam `correct` e `pt`/`en` direto na alternativa, e o sync recusava as 46 questões. O conteúdo foi convertido, sem mudar o `sync.ts`. - user: "Ajustar o conteúdo"
- **`challenge.yaml` e `rubric.yaml` ficam no repositório público**: trazem instruções e critério de avaliação, que o candidato vê de qualquer forma.
- **Textos em `{pt, en}`**, a API escolhe a variante pela seed e troca os marcadores (`{{maxOutputTokens}}` inclusive, que o `STEPS.md` não usa). A `refusalMessage` é uma string só, como no schema do template.

### Template Full Stack, T66 (2026-12-11)

- **API de reservas de salas, sem tela.** A T66 pede só a API, e o grader testa só por HTTP; a "tela" do R2-Q6 fica de fora. Node 24 com TypeScript por remoção de tipos (sem build nem framework), grader em Python, como na trilha AI Engineer, e o mesmo `grade.yml`. - user: "Aprovar a proposta (Recomendado)"
- **Três etapas:** 1. criar e listar com validação de entrada (`400 VALIDATION_ERROR` com `field`; slot, duração máxima e horário de funcionamento da variante; `404 ROOM_NOT_FOUND`); 2. conflito de horário (`409 RESERVATION_CONFLICT` com `conflictId`, respeitando o intervalo entre reservas da variante; outra sala não conflita); 3. cancelamento (`DELETE` → `204`, `404 NOT_FOUND`) e idempotência (`Idempotency-Key`: mesmo corpo devolve a mesma reserva; corpo diferente → `422 IDEMPOTENCY_KEY_REUSED`). - user: "Aprovar a proposta (Recomendado)"
- **Variantes por seed:** `slotMinutes`, `maxDurationMinutes`, `openHour`, `closeHour` e `bufferMinutes`. - user: "Aprovar a proposta (Recomendado)"

### Eval do Haiku, T48 (2026-12-11)

- **A revisão de código fica no Claude Haiku 5.5.** O `evals/run_eval.py` rodou com a API real sobre as 10 soluções ordenadas da AI Engineer: Spearman 0,98, 1,00, 0,98 e 1,00 em quatro rodadas, nenhuma inversão a 3 posições ou mais (a única troca foi entre S06 e S07, vizinhas e com nota próxima), e a solução com injeção no comentário (S09) ficou entre as duas piores. O D2-Q5 só manda trocar para o Sonnet 5.5 se o Haiku errar a ordem, então o Sonnet não rodou. Custo: cerca de US$ 0,002 por revisão. - user: "Corrigir revisão e defesa (Recommended)"
- **Os critérios viraram um objeto de chaves fixas na saída do Claude, nos dois avaliadores.** Antes da correção, 13 de 130 revisões (10%) falharam com `LLM_INVALID_OUTPUT`, quase todas com critério faltando ou repetido: com `criteria` como lista, o structured output não garante um de cada. Agora `criteria` é um objeto com uma chave obrigatória por critério (`CORRECTNESS`…, `CODE_UNDERSTANDING`…), e a revisão exige ao menos uma citação por critério e um ponto de investigação (`minItems: 1`). Depois: 0 falhas em 80 revisões. O contrato HTTP não mudou; só o schema interno que o `ai` pede ao Claude. A avaliação da defesa recebeu a mesma troca sem eval próprio (decisão de 2026-12-09). - user: "Corrigir revisão e defesa (Recommended)"
- **Fica de fora:** citação com linha além do fim do arquivo (1 em 130) continua recusada pelo código, porque o schema não sabe o tamanho dos arquivos; o `backend` repete a chamada (REV-06).

## Specific References

- PDF "Hackaton Borderless" (sugestões, não fonte de verdade): GitHub Skills como inspiração de fluxo; AI Technical Defense; rubrica da defesa; Context Analyzer / Technical Interviewer / Evaluation Engine.

## Deferred Ideas

- Defesa por voz (P3); Open Badges 3.0 (P3).
