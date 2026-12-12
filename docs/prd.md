# Skillproof - PRD

> Resumo de produto. As regras exatas vivem na `docs/specs/`, que é a fonte da verdade:
> [`spec.md`](specs/features/certification-platform/spec.md) (requisitos com IDs),
> [`design.md`](specs/features/certification-platform/design.md) (arquitetura e dados),
> [`context.md`](specs/features/certification-platform/context.md) (decisões e quem decidiu) e
> [`STATE.md`](specs/STATE.md) (decisões de arquitetura).
> Este documento aponta para os IDs (ex.: `CHAL-10`) em vez de repetir o texto deles.
> Se algo aqui divergir da spec, vale a spec.

| | |
| --- | --- |
| **Produto** | Skillproof - plataforma de certificação técnica com IA |
| **Contexto** | Hackathon de 1 semana, 3 devs |
| **Status** | Spec e design aprovados em 2026-12-08; implementação em andamento |
| **Contratos** | [`backend/contracts/README.md`](../backend/contracts/README.md) |

---

## 1. Problema

Empresas não confiam em certificados de tecnologia que se conseguem decorando respostas ou colando uma solução pronta. Isso piorou agora que a IA escreve código funcional para qualquer pessoa. Um certificado só tem valor se mostrar que a pessoa **entende, justifica e sabe evoluir** o que entregou.

## 2. Proposta

O Skillproof certifica um profissional em **uma** de três roles: Full Stack Engineer, AI Engineer ou Data Engineer. A avaliação tem três etapas, em sequência:

1. **Teoria:** 15 questões de cenário, uma por vez, com tempo por questão.
2. **Code challenge:** 1 hora, em 3 etapas, num repositório público criado na conta GitHub do próprio candidato. A nota dos testes vem só da API do GitHub, nunca do candidato.
3. **Defesa técnica com IA:** uma entrevista em texto sobre o código que o candidato entregou. As perguntas citam arquivo e linhas do próprio repositório.

Quem passa recebe um certificado assinado digitalmente (Ed25519). Qualquer pessoa o confere por link ou QR code, sem login, e vê as evidências que sustentam a nota.

**A IA não é proibida durante a avaliação.** A defesa existe para descobrir se o candidato sabe explicar e modificar o que entregou. Quem não sabe é reprovado ali (`context.md`, "Evidências e uso de IA").

## 3. Personas

| Persona | O que quer | Onde aparece |
| --- | --- | --- |
| **Candidato** | Provar que domina uma role com um certificado que as empresas respeitem | Cadastro, as 3 etapas, resultado e certificado |
| **Recrutador ou empresa** | Conferir em segundos se o certificado é verdadeiro e o que ele prova | Página pública de verificação (sem login) |
| **Admin do Skillproof** | Revisar casos suspeitos, destravar tentativas pausadas e revogar certificados | Painel admin (P2) |

## 4. Objetivos e métricas

| Objetivo | Como medimos | Fonte |
| --- | --- | --- |
| Jornada AI Engineer de ponta a ponta na demo | Completa em menos de 15 min com `DEMO_MODE=true`, ao vivo | Goals e Success Criteria da spec |
| Verificação rápida para quem é de fora | Menos de 30 s do QR code ao status; a página abre em menos de 2 s com "Assinatura válida" | Goals, `VER-01..02` |
| Nenhuma nota depende de valor enviado pelo candidato | Nenhum endpoint aceita nota ou resultado de teste; um push que altera `grade.yml` ou os testes é sempre recusado | `CHAL-10`, `CHAL-12`, AD-003 |
| Três trilhas funcionando | AI Engineer é a vitrine; Full Stack e Data Engineer completam a jornada | Goals |

## 5. Jornada do candidato

```mermaid
flowchart LR
    A[Cadastro e login] --> B[Conectar GitHub]
    B --> C[Escolher role]
    C --> D[Teoria<br/>15 questões]
    D -->|≥ 60| E[Code challenge<br/>3 etapas, 1 h]
    E --> F[Análise do código<br/>pela IA]
    F -->|≥ 60| G[Defesa com IA<br/>6 perguntas]
    G --> H{Nota final ≥ 70<br/>e etapas ≥ 60?}
    H -->|sim| I[Certificado<br/>assinado]
    H -->|não| J[Carência<br/>de 3 dias]
    I --> K[Verificação pública<br/>link + QR code]
```

**Regras que o candidato sente** (detalhes em `ATT-*`, `THEO-*`, `CHAL-*`, `DEF-*` e `RES-*`):

- **Uma tentativa por vez, uma role por pessoa:** quem tem certificado válido não começa outra role (`ATT-02`, `ATT-05`, `CERT-05`).
- **2 chances por etapa:** a primeira reprovação permite refazer a etapa; a segunda encerra a tentativa (`ATT-06`, `ATT-07`).
- **Carência de 3 dias** depois de uma tentativa reprovada, valendo para todas as roles (`ATT-03`, `ATT-04`).
- **Prazos contados no servidor:** recarregar a página não ganha tempo (`THEO-06`, `CHAL-05`, `DEF-13`).
- **Pontuação:** a nota final é 20% teoria + 40% desafio + 40% defesa. A nota do desafio soma 60 pontos dos testes (20 por etapa) e 40 da revisão de código pela IA. Para aprovar, a final precisa ser 70 ou mais e nenhuma etapa pode ficar abaixo de 60 (`RES-01..03`, `CHAL-18`, `REV-02`).
- **Falha técnica nunca reprova:** se o GitHub, o serviço de IA ou o Claude falham 3 vezes, a tentativa fica **pausada** e os prazos congelam até um admin retomar (`ATT-09`, `ATT-10`, `REV-06`).

## 6. Escopo

### MVP (P1)

| Bloco | O que entrega | Requisitos |
| --- | --- | --- |
| Conta | Cadastro e login com e-mail e senha, JWT em cookie, bloqueio após 5 erros | `AUTH-01..07` |
| GitHub | OAuth com `public_repo` e `admin:repo_hook`, uma conta GitHub por usuário | `GH-01..04` |
| Tentativa | Escolha de role, máquina de estados, carência, pausa | `ATT-01..10` |
| Teoria | 15 de 40+ questões, alternativas embaralhadas, 3 min cada, sem voltar, sem gabarito no navegador | `THEO-01..11` |
| Code challenge | Repositório a partir de template, 3 etapas com arquivos permitidos, nota pela API do GitHub | `CHAL-01..25` |
| Revisão de código | IA avalia o SHA final com uma rubrica de 4 critérios e prepara a defesa | `REV-01..07` |
| Defesa | 6 perguntas sobre o próprio código, 4 min por resposta, colar bloqueado | `DEF-01..14` |
| Resultado | Nota final e decomposição por etapa e por critério | `RES-01..04` |
| Certificado | Código não sequencial, assinatura Ed25519, PDF de 1 página com QR code, validade de 2 anos | `CERT-01..05` |
| Verificação | Página pública com status, assinatura, notas, testes, defesa e linha do tempo | `VER-01..13` |
| Integridade | Sinais (troca de aba, copiar ou colar, commit concentrado) só para o admin; nunca mudam a nota | `INT-01..06` |
| Idioma | Português se o navegador estiver em `pt-*`; senão, inglês | `I18N-01..02` |
| Modo demo | Tempos curtos e selo "Modo demo" | `DEMO-01..02` |

### Depois do MVP

| Prioridade | Item | Requisitos |
| --- | --- | --- |
| P2 | Painel admin: lista, detalhe, revogar, zerar carência, retomar tentativa pausada (**já no contrato e nas tarefas**) | `ADM-01..05` |
| P2 | Modificação ao vivo durante a defesa | `LIVE-01..02` |
| P2 | Verificação de e-mail e recuperação de senha | `ACC-01..02` |
| P2 | Adicionar ao LinkedIn e página "Como usamos IA" | `SHARE-01..02` |
| P3 | Defesa por voz e Open Badges 3.0 | `P3-01..02` |

### Fora de escopo

Proctoring por webcam, editor de questões na interface (o conteúdo é versionado no repositório), níveis de certificado, mais de uma role por pessoa, fluxos LGPD (apagar ou exportar dados) e pagamento. Os motivos estão na tabela "Out of Scope" da spec.

## 7. Como garantimos que a nota é confiável

| Risco | Defesa | Requisitos |
| --- | --- | --- |
| Candidato forja o resultado dos testes | A API lê o run de `grade.yml` e o artefato direto do GitHub, ancorados no SHA; o código do candidato e os testes rodam em containers separados | AD-003, `CHAL-12` |
| Candidato altera os testes ou o pipeline | Cada etapa tem uma lista de arquivos permitidos; um diff fora dela recusa o envio | `CHAL-10` |
| Resposta fixa no código (hardcode) | Os dados dos testes saem da seed da tentativa e do id do run | design, "Template do desafio e grader" |
| Código gerado sem entendimento | Defesa com perguntas sobre o próprio código, avaliando conteúdo técnico, não fluência | `DEF-04`, `DEF-10` |
| Cola na teoria | Tempo por questão, copiar e colar bloqueados, sinais para o admin | `THEO-03`, `INT-01`, `INT-05`, `INT-06` |
| Certificado falsificado | Payload canônico assinado com Ed25519 e chave pública em URL fixa | `CERT-02`, `CERT-03`, `VER-02` |

## 8. Arquitetura em uma frase

Um monorepo com três apps: **Next.js** (só apresentação), **NestJS** (dono de todo o estado, das regras, da fila pg-boss e da integração com o GitHub) e **FastAPI** (IA sem estado, chamando o Claude Haiku 5.5). O banco é **Postgres no Neon**, e tudo roda em **Azure Container Apps**. Os contratos entre os apps são OpenAPI escritos primeiro ([contratos](../backend/contracts/README.md), AD-008). Detalhes em `design.md`.

## 9. Riscos de produto

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| Cota do Neon Free esgotada durante a semana | A demo cai | API em 0 réplicas quando ociosa e consumo acompanhado todo dia (design, "Risks") |
| A IA avalia mal (nota fora de ordem) | Certificado injusto | Avaliação offline com cerca de 10 soluções ordenadas por trilha; trocar a revisão para Sonnet 5.5 se o Haiku errar (design, `ai`) |
| Custo de LLM | Gasto descontrolado | Teto de US$ 0,15 por tentativa; acima dele, a tentativa pausa (design, "Teto de custo") |
| GitHub fora do ar no dia da demo | A jornada trava | Retry com backoff, depois pausa sem reprovar (`ATT-09`) |
| Testes públicos no repositório | Candidato lê os testes | Seed por candidato, revisão de código e defesa (decisão do ponto 4, opção A) |

## 10. Dependências externas e custo

| Dependência | Uso | Custo |
| --- | --- | --- |
| GitHub (OAuth, REST, Actions) | Repositório, webhook, pipeline de notas | Gratuito (repositórios públicos) |
| Anthropic (Claude Haiku 5.5) | Revisão, perguntas e avaliação da defesa | ~US$ 0,02 a 0,03 por tentativa; teto de US$ 0,15 |
| Neon Postgres Free | Banco | Gratuito, com cota de 100 CU-h por mês |
| Azure Container Apps, ACR, Key Vault | Hospedagem e segredos | Créditos que a equipe já tem |
