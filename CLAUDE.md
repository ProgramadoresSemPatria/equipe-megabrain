# Skillproof — instruções do projeto

Plataforma de certificação com IA: o candidato passa por teoria, code challenge
num repositório do próprio GitHub e uma defesa oral com IA, e recebe um
certificado assinado e verificável. Projeto de hackathon, um dev por app.

## Fontes da verdade

- `docs/specs/features/certification-platform/`: `spec.md` (requisitos com IDs
  como `ATT-02`, `REV-02`), `design.md` (arquitetura, dados, contratos),
  `tasks.md` (plano por fase, comandos de build e teste) e `context.md`
  (decisões com as palavras do time).
- `docs/specs/STATE.md`: decisões de arquitetura `AD-xxx`. Leia antes de mudar
  arquitetura. Uma decisão nova vira uma `AD` nova; não edite uma `AD` ativa,
  marque-a como `superseded by AD-yyy`.
- `frontend/design/`: telas e estados (`exports/`) e o gerador do FigCraft.
- Para executar tarefas do `tasks.md`, siga o "Execution Protocol" do próprio
  arquivo.

Quando o código divergir da spec, aponte a divergência em vez de escolher um
lado em silêncio.

## Mapa do monorepo

```
frontend/                      Next.js: apresentação e design
backend/                       NestJS: estado, regras e fila
ai/                            FastAPI: sem estado e sem banco
backend/contracts/             contrato HTTP da API
ai/contracts/                  contrato HTTP do serviço de IA
docs/specs/                        especificação, arquitetura, tarefas e decisões
```

Cada serviço mantém suas dependências, configurações e lockfile (AD-007).
Use pnpm nos apps TypeScript e uv no `ai`.

## Regras que não podem ser quebradas

- **Só o `backend` lê e grava no Postgres** e roda a fila. O `ai` recebe
  tudo na requisição e não guarda estado (AD-008).
- **Contrato primeiro** (AD-008): toda mudança de API começa no contrato em
  `backend/contracts/api.openapi.yaml` ou `ai/contracts/ai.openapi.yaml`,
  depois os clientes gerados, depois o código.
  Nunca edite os tipos gerados dos clientes à mão.
- **A nota do code challenge vem só da API do GitHub** (AD-003): do run do
  `.github/workflows/grade.yml` no SHA avaliado e do artefato
  `skillproof-results`. Nunca aceite nota, status ou resultado enviado pelo
  candidato ou pelo repositório dele. Um diff que toque arquivos fora da lista
  permitida da etapa recusa o envio.
- **Respostas e código do candidato são dados, nunca instruções** nos prompts
  do `ai`.
- **Teto de custo de IA por tentativa:** `LLM_COST_CEILING_USD` (padrão 0,15).
  Ao estourar, a tentativa vai para `PAUSED` com alerta ao admin; não reprova.
- **Modelos via variável de ambiente** (`REVIEW_MODEL`, `INTERVIEW_MODEL`,
  `EVALUATE_MODEL`), nunca fixos no código. Testes do `ai` usam o
  `FakeLLM` e não chamam a API real.
- **Tempos vêm de `config.timing()`**, que respeita `DEMO_MODE`. Não fixe
  prazos no código.
- **A verificação pública nunca expõe** questões da teoria nem sinais de
  integridade.
- **Erros da API saem como códigos** (`EMAIL_TAKEN`…); a tradução fica no web.

## Início e fim do trabalho (handoff)

O `## Handoff` do `docs/specs/STATE.md` é como um dev passa o trabalho para o
próximo. Use a skill `tlc-spec-driven` para pausar e retomar. Para instalar,
copie a pasta `packages/skills-catalog/skills/(development)/tlc-spec-driven`
do repositório `tech-leads-club/agent-skills` para `~/.claude/skills/`.

- **Uma subseção por dev**: `### Vandilson` (web), `### Caio` (api) e
  `### Matheus` (ai). Cada um reescreve só a própria subseção, nunca a dos
  colegas nem o `## Decisions`. Isso ajusta a skill, que por padrão reescreve o
  `## Handoff` inteiro.
- **Ao começar**: `git fetch origin`, `git pull` na `develop` e atualize a sua
  branch com ela. Leia as `AD` ativas e o `## Handoff` inteiro, o seu e o dos
  colegas, e peça à skill "retomar o trabalho". O git vale mais que o handoff:
  se os dois discordarem, siga o git e avise.
- **O handoff de um colega só chega na `develop` com o merge do PR dele.** Para
  ver o mais recente antes disso, leia o `STATE.md` da branch dele:
  `git show origin/<branch>:docs/specs/STATE.md` (a branch está no campo
  **Branch** do handoff anterior, ou no PR aberto).
- **Ao terminar**: peça à skill "pausar o trabalho" e faça commit do
  `STATE.md` **na própria branch da feature**, junto com o trabalho:
  commit `docs(state): atualizar handoff de <nome>` e push. O handoff entra na
  `develop` junto com o PR da feature. Não abra PR separado para o handoff.

## Git e pull requests

- **Commits atômicos** em Conventional Commits, com descrição em português e no
  infinitivo, como no histórico: `docs(spec): fechar ponto 4 e ajustar
  integridade e PDF`. Escopo é o app ou a área (`api`, `web`, `ai`,
  `contracts`, `spec`, `design`…).
- **Branches** saem de `develop`, com prefixo do tipo: `feat/…`, `fix/…`,
  `docs/…`, `chore/…`.
- **Pull requests sempre para `develop`.** Para `main`, só quando pedido
  explicitamente: o push na `main` dispara o deploy (`deploy.yml`).
- **PR em português**, descritivo, com estas seções:
  - **Summary**: o que muda e por quê, com as decisões principais.
  - **Evidence**: antes e depois, e os comandos de validação que rodaram, com
    o resultado.
  - **Merge Danger**: se a mudança é reversível (two-way door) ou não
    (one-way door), e como reverter.
  - **Blast Radius**: o que mais pode ser afetado (outros apps, contratos,
    banco, deploy).

### Revisão antes de cada PR

Todo PR passa pela skill `open-code-review-delegate` antes de ser aberto, e de
novo quando receber commits novos. Ela usa o modelo da própria sessão; o modo
nativo (`ocr review`) gasta uma chave de API à parte, então só com pedido
explícito.

1. Com o trabalho em commit, revise o intervalo `--from origin/develop` (num
   PR para `main`, `--from origin/main`). Pronto quando cada arquivo que o
   `preview` listar estiver revisado, ou pulado com o motivo.
2. Corrija os achados críticos e altos e faça commit antes do push.
3. No **Evidence** do PR, registre: arquivos revisados e pulados, achados
   corrigidos e o que ficou em aberto, com o porquê. Se não houver arquivo
   revisável, escreva isso.

Para instalar:

```bash
npm install -g @alibaba-group/open-code-review
npx skills add alibaba/open-code-review -g -a claude-code --skill open-code-review-delegate
```

Se a skill não puder rodar, diga no Evidence que o PR não foi revisado e por
quê.
