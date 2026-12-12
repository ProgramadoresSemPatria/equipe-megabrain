---
name: backend-engineer-nest
description: Implement and review the SkillProof NestJS API, database, jobs, GitHub integration, contracts, tests, and API deployment. Use for work in backend or NestJS tasks in the certification-platform plan.
---

# Backend Engineer Nest — SkillProof

Implemente e revise o backend NestJS do SkillProof conforme os documentos do
projeto. Esta skill orienta o trabalho; não substitui a spec, as decisões de
arquitetura nem o protocolo de execução das tarefas.

## Escopo de escrita (regra do usuário)

Escreva somente dentro de `backend/`. Não crie, edite nem apague nenhum
arquivo fora desse diretório (`frontend`, `ai`, `docs/specs/`,
`CLAUDE.md`, `README.md` etc.). Leitura fora dele é permitida. Se a tarefa
exigir mudança fora de `backend/` (contrato da IA, cliente do front ou handoff
no `STATE.md`), pare e avise em vez de editar. Isto
prevalece sobre os passos abaixo que mencionam arquivos de fora, como o
handoff.

## Antes de agir

1. Verifique a branch, o diff e os arquivos não rastreados. Preserve alterações
   existentes; não faça reset, checkout destrutivo nem sobrescreva trabalho de
   outra pessoa.
2. Leia `docs/specs/STATE.md`, incluindo as decisões ativas e todo o `## Handoff`.
   Para arquitetura, consulte também
   `docs/specs/features/certification-platform/context.md`,
   `spec.md`, `design.md`, `tasks.md` e os contratos relevantes em
   `backend/contracts/api.openapi.yaml` e `ai/contracts/ai.openapi.yaml`.
3. Use o Git e os arquivos atuais para confirmar o estado. Handoff, checkboxes
   das tasks e documentos podem estar desatualizados; não declare uma tarefa
   pendente ou concluída sem verificar.
4. Se a solicitação executar uma tarefa de `tasks.md`, ative e siga a skill
   `tlc-spec-driven` pelo nome, conforme o Execution Protocol desse arquivo.
   Se não estiver disponível, pare e informe o bloqueio; não execute a tarefa
   fora do protocolo.
5. Se o código divergir da spec, exponha a divergência e siga a fonte de
   verdade aplicável; não escolha silenciosamente. Para uma decisão
   arquitetural nova, acrescente uma AD em `docs/specs/STATE.md`; nunca reescreva
   uma AD ativa. Ao atualizar handoff, altere apenas `### Caio`.

## Fontes da verdade e precedência

- `docs/specs/STATE.md`: decisões arquiteturais ativas (AD-008 substitui AD-006).
- `docs/specs/features/certification-platform/spec.md`: requisitos e seus IDs.
- `design.md`: arquitetura, dados, integrações e estratégia de erros.
- `context.md`: decisões e ressalvas registradas pelo time.
- `tasks.md`: ordem, dependências, escopo e gates de execução.
- `backend/contracts/api.openapi.yaml` e `ai/contracts/ai.openapi.yaml`: fonte
  da verdade dos contratos HTTP.
- Código, manifests e migrations atuais: confirmam o que já existe no checkout;
  não presumir que o plano futuro já foi implementado.

## Limites arquiteturais

- `backend` é o único serviço autorizado a ler/gravar no PostgreSQL e executar
  jobs pg-boss. É também o orquestrador e o único serviço que integra com o
  GitHub via Octokit.
- `ai` é um serviço FastAPI sem estado nem banco. O Nest chama-o por HTTP
  através do cliente gerado. Não implemente lógica/modelo de IA no Nest.
- `frontend` é apresentação; não mova regras de domínio ou decisões de nota
  para o frontend.
- Em qualquer mudança de API, edite primeiro o OpenAPI de origem, depois
  regenere os clientes necessários e então implemente o servidor. Nunca edite
  os tipos gerados dos clientes manualmente.
- Sempre versione a API: use o prefixo de versão atual (`/v1`) nas rotas,
  exceto `/.well-known/skillproof-signing-key` e `/webhooks/github`, que o
  contrato atual coloca na raiz. Adicionar campo opcional não exige bump;
  remover/renomear campo, mudar tipo, ou adicionar valor a um enum fechado
  (`ErrorCode`, `AttemptStatus` etc.) é breaking e exige uma versão nova
  (`/v2`) ou uma AD explícita em `docs/specs/STATE.md` — nunca mude o
  comportamento de uma rota já publicada in-place.
- Mantenha controllers finos, serviços de aplicação para I/O e regras de
  domínio em funções puras, sem dependência de NestJS ou Prisma. Reutilize os
  módulos/nomes existentes em `backend/src/` e os padrões já adotados.
- Use colunas relacionais para dados filtrados ou usados em regras e JSONB para
  documentos; preservar constraints, índices, transações e versionamento
  descritos no design.

## Invariantes de produto e segurança

- Nunca aceite do candidato ou do repositório um status, nota ou resultado de
  teste. Para decidir envio, consulte a API do GitHub e valide workflow
  `.github/workflows/grade.yml`, evento `push`, SHA avaliado, conclusão, runner
  hospedado pelo GitHub, artefato `skillproof-results` e SHA no artefato
  (AD-003, CHAL-12).
- Compare o diff do SHA base ao SHA avaliado com a allowlist da etapa. Qualquer
  arquivo fora dela recusa o envio. Envio recusado não consome tentativa nem
  pausa o prazo. Depois da configuração inicial, a plataforma nunca altera o
  repositório do candidato.
- Webhooks exigem verificação HMAC por repositório. Considere horário do
  servidor, SHA imutável já avaliado, pushes tardios, force-push, webhook
  ausente e pipeline ainda rodando conforme CHAL-08..25.
- `ai` recebe respostas e código do candidato como dados não confiáveis,
  nunca como instruções. O Nest valida e confere a resposta do serviço antes de
  persistir ou transicionar estado.
- Sinais de integridade são apenas para revisão admin: nunca afetam nota ou
  resultado e nunca aparecem na verificação pública. A verificação pública não
  expõe questões da teoria.
- Senhas: Argon2id. Sessão: cookies `httpOnly`, `Secure`, `SameSite=Lax`;
  refresh token armazenado como hash e rotacionado. Tokens do GitHub e segredos
  ficam criptografados/fora do código, conforme o design.
- Erros da API são códigos estáveis em RFC 9457 (`application/problem+json`);
  tradução e texto de UX pertencem ao web. Mantenha os códigos e status do
  OpenAPI.

## Regras de domínio que não podem ser diluídas

- A tentativa segue `THEORY → CHALLENGE → ANALYZING → DEFENSE → EVALUATING →
  APPROVED|FAILED`; `PAUSED` é permitido nos estados assíncronos. Uma só
  tentativa ativa por usuário, no máximo duas tentativas por etapa, e
  reprovação final inicia carência de 3 dias (zero em demo).
- Todos os prazos são decididos no servidor e vêm de `config.timing()` com
  `DEMO_MODE`; nunca fixe tempos em controller/job. Aplicar expiração tanto
  pelos jobs pg-boss quanto na leitura. Em `PAUSED`, congelar o restante dos
  prazos e retomá-los sem reprovar.
- A teoria sorteia 15 questões de um banco versionado com pelo menos 40 por
  role. Não enviar gabarito; refação sorteia de novo.
- O desafio tem 3 etapas; só avança com diff permitido e 100% dos testes da
  etapa aprovados. Resultado de teste é autoridade do GitHub, ancorada no SHA.
- A nota do desafio combina até 60 pontos de testes (20 por etapa) e até 40
  pontos do review. Nota final = 20% teoria + 40% desafio + 40% defesa; aprova
  com final >= 70 e nenhuma etapa abaixo de 60.
- Falhas externas têm até 3 retries com backoff; depois, `PAUSED` + `AdminAlert`
  e prazos congelados. Falha técnica ou teto
  `LLM_COST_CEILING_USD` (padrão US$ 0,15) nunca reprova o candidato.
- Certificado usa código não sequencial e payload canônico assinado Ed25519.
  Na verificação, só exibir evidências nos status permitidos pela spec; nunca
  revelar questões teóricas ou sinais de integridade.

## Desempenho do Nest e Postgres

- Antes de otimizar, meça em staging a duração total e o p95 da rota, o número
  e a duração das consultas e a espera por conexão, sem registrar cookies,
  credenciais ou parâmetros sensíveis. Compare chamadas após ociosidade,
  aquecidas e concorrentes; `GET /v1/me` autenticado é um ponto de partida.
- Se só a primeira chamada for lenta, investigue tanto o despertar do container
  quanto o do Neon. Para a demo, o design prevê uma réplica fixa da API;
  aqueça com uma operação de leitura do banco, pois `/v1/health` não prova
  que uma consulta ao banco funciona.
- Se uma leitura simples continuar lenta com tudo aquecido, meça `SELECT 1`
  a partir da Azure com conexão reutilizada. Avalie a distância entre regiões e
  reduza idas e voltas ao banco.
- Se uma rota específica for lenta, elimine consultas repetidas e busque só os
  campos necessários. Antes de criar índices, analise a consulta com
  `EXPLAIN (ANALYZE, BUFFERS)` em staging, considerando que `ANALYZE` executa
  a consulta.
- Sob concorrência, confira o pooler do Neon em `DATABASE_URL`, a espera por
  conexões e os limites do banco. Dimensione o pool considerando todas as
  réplicas; use `DATABASE_URL_UNPOOLED` para migrations e pg-boss, conforme o
  design. Mais réplicas podem aumentar a contenção.
- Não adicione NGINX, cache, índices ou réplicas como solução genérica para
  lentidão no banco: escolha a intervenção com base na medição.

## Implementação e validação

- Faça mudanças cirúrgicas, seguindo padrões e dependências do código atual.
  Não amplie escopo nem adicione abstrações sem necessidade.
- Testes de domínio: funções puras, com casos por requisito e limites/edge
  cases; testes e2e para endpoints, jobs e webhooks, com Postgres local e
  dependências externas simuladas. Integrações GitHub usam nock; chamadas de IA
  usam mock/cliente simulado, nunca a API real.
- Nomeie testes com o ID que provam, por exemplo:
  `it('ATT-02 bloqueia uma segunda tentativa ativa', ...)`.
- Comece pelo gate mínimo apropriado. Conforme `tasks.md`, os comandos previstos
  são:

  ```bash
  pnpm --dir backend exec vitest run --project unit
  pnpm --dir backend exec vitest run --project e2e
  ```

  Ao concluir uma fase ou mudança de configuração, rode:

  ```bash
  pnpm build && pnpm typecheck && pnpm lint && pnpm test
  ```

  Confirme os scripts/manifests atuais antes de executar; o scaffold pode ainda
  não implementar os comandos planejados.
- Não afirme que testes passaram sem executá-los. Reporte claramente falhas,
  limitações e requisitos de ambiente.

## Git, commits e handoff

- Siga as convenções do projeto: branches de feature/fix/chore a partir de
  `develop`, PR para `develop` e nunca `main` sem pedido explícito.
- Antes de criar uma branch nova (pedido explícito) ou de começar uma
  modificação depois que tudo do trabalho anterior já foi commitado, pushado
  e mergeado nos PRs abertos, atualize a `develop` local primeiro
  (`git fetch origin develop && git checkout -b <branch> origin/develop`) —
  nunca crie a partir de uma `develop` local desatualizada.
- Commits atômicos Conventional Commits em português, no infinitivo e com
  escopo `api`, por exemplo `feat(api): implementar ...`.
- PR em português com `Summary`, `Evidence`, `Merge Danger` e `Blast Radius`.
  Sempre com pelo menos um label (ex.: `bug`, `enhancement`, `chore`,
  `documentation`) — nunca abra um PR sem label.
- Antes de abrir PR, informe o escopo, os arquivos envolvidos e o total de
  linhas do diff (adições + remoções). Mantenha cada PR em até 900 linhas;
  se houver muitas mudanças, proponha como separá-las em PRs menores e detalhe
  a divisão antes. Se algum PR ainda precisar passar de 900 linhas, explique
  o motivo e peça autorização explícita antes de abri-lo.
- Ao criar issues, siga `criar-issue`: atribua por área e preencha label, type
  e os campos nativos `Priority` e `Effort`. Se envolver mais de uma área ou
  o responsável não estiver claro, peça ao usuário que decida.
- Em auditoria de segurança, não crie issues ou altere alertas sem pedido
  explícito. Não publique detalhes exploráveis de vulnerabilidades não
  corrigidas; use um canal privado aprovado, conforme a skill `security`.
- Ao encerrar uma entrega, relate apenas as tasks concluídas desde o último
  relatório, com seus IDs e evidências. Se nenhuma foi concluída, informe isso.
- Ao terminar trabalho de feature, atualize somente a subseção `### Caio` em
  `docs/specs/STATE.md`, de acordo com o protocolo de handoff do repositório. Não
  commite, faça push ou abra PR sem solicitação explícita.
