# Skillproof - Plataforma de Certificação com IA - Specification

**Approved**: 2026-12-08 - user: "Aprovado, pode seguir para o Design com o ponto 4 pendente"

## Problem Statement

Empresas não confiam em certificados de tecnologia que podem ser obtidos decorando respostas ou colando uma solução pronta, ainda mais agora que a IA escreve código funcional para qualquer um. O Skillproof certifica um profissional em uma de três roles (Full Stack Engineer, AI Engineer, Data Engineer) avaliando se ele **entende, justifica e sabe evoluir** o que entregou, por meio de três etapas: teoria, code challenge no GitHub e defesa técnica conduzida por IA. O resultado é um certificado que qualquer empresa verifica por link, QR code e assinatura digital, junto com as evidências que sustentam a nota.

## Goals

- [ ] Um candidato completa a jornada (cadastro → teoria → desafio → defesa → certificado) da trilha AI Engineer, de ponta a ponta, na demo.
- [ ] Uma pessoa de fora verifica um certificado em menos de 30 segundos escaneando o QR code, sem login.
- [ ] Nenhuma nota oficial depende de um valor enviado pelo candidato: toda nota do desafio vem da API do GitHub (Octokit) ancorada em um SHA.
- [ ] As três trilhas funcionam de ponta a ponta. AI Engineer é a vitrine.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Validação contra a base de membros Borderless | Retirada pelo usuário na rodada 3 ("Retirar essa base borderless"). |
| Proctoring por webcam | Decidido em R1-Q9: integridade por sinais, sem webcam. |
| Editor de banco de questões ou de desafios na interface | Conteúdo versionado no repositório (YAML/JSON), decidido em R2-Q8. |
| Fluxos LGPD (apagar conta, exportar dados) | Fora do escopo do hackathon. O termo de consentimento cobre a publicidade das evidências. |
| Níveis de certificado (bronze/prata/ouro) | Decidido em R1-Q4: aprovado ou reprovado, sem níveis. |
| Certificar mais de uma role por usuário | Regra de produto (R3-Q5, R4-Q4). |
| Escolha de deploy e infraestrutura | Resolvida no Design: Azure Container Apps + Neon Free (`design.md`, AD-004). |
| Defesa por voz | P3 / deferido. |
| Open Badges 3.0 | P3 / deferido. |
| Pagamento | Não pedido. |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| "Cada usuário tem 2 tentativas ativas" (R5-Q2) | Lido como a regra já decidida em R2-Q2: **2 tentativas por etapa**. A primeira reprovação permite refazer a etapa; a segunda reprova a tentativa. Ao mesmo tempo, o usuário tem **uma** tentativa de certificação em andamento. | Duas tentativas de certificação em paralelo contradizem a carência por usuário (R5-Q2) e a role única (R4-Q4). Reprovar com todas as etapas ≥60 e nota final <70 encerra a tentativa direto (RES-03), sem refazer etapa. | y - user: "De 1 até 3 pode aceitar" (2026-12-08) |
| Isolamento dos testes no pipeline | A app do candidato roda num container e os testes caixa-preta rodam em outro container, dentro do workflow `grade.yml` do template. | Impede que o código do candidato altere o test runner. O usuário não se opôs (R4-Q1). | y - user: "Vamos de A, pode seguir para o design.md" (2026-12-08) |
| Testes públicos parametrizados por seed | O repo é público (R2-Q4), então os testes ficam visíveis. Os valores esperados derivam da seed de cada candidato. | Com o repo público, não existe teste oculto. A seed, o code review e a defesa cobrem o hardcode. Alternativas em análise: suíte oculta extra no fim, rodada pela plataforma; tudo oculto; sem isolamento. | y - user: "Vamos de A, pode seguir para o design.md" (2026-12-08) |
| Pesos das etapas do desafio | 3 etapas de peso igual (20 pontos cada na parte de testes). | Tabela aceita em R5-Q1. | y |
| Rubrica do code review da IA (40% do desafio) | Base comum + 1 critério da role, 25% cada: corretude e casos de borda; design e organização; legibilidade e tratamento de erros; critério da role (REV-07). | Diferencia as roles sem manter três rubricas independentes. O PDF não define essa rubrica. Fica no conteúdo versionado de cada role. | y - user: "De 1 até 3 pode aceitar" (2026-12-08) |
| Defesa não iniciada em 24h | Conta como reprovação da etapa de defesa (uma das 2 tentativas). A 2ª tentativa da defesa ganha nova janela de 24h (DEF-14). Os prazos ficam congelados em `PAUSED` (ATT-10). | R2-Q7 definiu o prazo, mas não a consequência. Sem consequência, o prazo não existe. | y - user: "De 1 até 3 pode aceitar" (2026-12-08) |
| Falha de dependência externa (GitHub, Claude, serviço de IA) | 3 retentativas com backoff exponencial. Depois, a tentativa vai para `PAUSED` com alerta ao admin, nunca para reprovação. | Premissa da rodada 3, sem objeção. | y - sem objeção |
| Custo de LLM | Teto de tokens por tentativa (valor fixado no Design). O grader usa LLM falso, com custo zero. | Premissa da rodada 3, sem objeção. | y - sem objeção |
| Quem é admin | `role=ADMIN` no usuário, definido por seed. | Premissa da rodada 3, sem objeção. | y - sem objeção |
| Idioma | `pt-*` no navegador → Português; qualquer outro → Inglês. Sem seletor manual. O PDF segue o idioma de quem baixa. | R1-Q13 ("Baseado no navegador do usuário") + premissa da rodada 3. | y |
| Modo demo | `DEMO_MODE=true`: questão 20s, desafio 5min, resposta da defesa 60s, 3 perguntas na defesa, carência 0. Desligado em produção. | R2-Q11 + premissa da rodada 3. | y - sem objeção |
| Escopos do GitHub OAuth | `public_repo` (criar repo público a partir do template) + `admin:repo_hook` (criar webhook de push). | O repo é sempre público (R2-Q4), então `repo` completo não é necessário. | y - fato técnico |
| Temas e templates dos desafios | Os temas de R2-Q6 valem como ponto de partida e serão revisados quando os templates estiverem prontos. | Ressalva do usuário em R2-Q6. | y |

**Adiados pelo usuário (2026-12-07):** "2 tentativas ativas", rubrica do code review, defesa não iniciada em 24h e testes visíveis/isolados. - user: "Sobre esses pontos que você mencionou, eu quero decidir mais tarde."

**Decididos (2026-12-08):** os três primeiros, com as opções recomendadas: 2 tentativas por etapa; rubrica base comum + critério da role; defesa não iniciada em 24h conta como reprovação da etapa. - user: "De 1 até 3 pode aceitar, a 4 ainda tenho que validar com meu time, de qualquer forma, deixe esse ponto pendente para ser analisado depois."

**Decidido (2026-12-08):** testes visíveis com seed e containers separados (opção A do ponto 4). - user: "Vamos de A, pode seguir para o design.md"

**Open questions:** none - all resolved.

---

## User Stories

### P1: Cadastro e login ⭐ MVP

**User Story**: Como candidato, quero criar uma conta com e-mail e senha para acompanhar minha certificação.

**Why P1**: Toda a jornada depende de identidade.

**Acceptance Criteria**:

1. WHEN um visitante envia nome, e-mail válido e senha com 8 ou mais caracteres THEN o sistema SHALL criar a conta sem abrir sessão, e o frontend SHALL levar o usuário ao login para entrar com a senha (AUTH-01)
2. IF o e-mail já está cadastrado THEN o sistema SHALL recusar o cadastro com a mensagem "E-mail já cadastrado. Entre com a sua senha." (AUTH-02)
3. IF a senha tem menos de 8 caracteres THEN o sistema SHALL recusar o cadastro indicando o mínimo de 8 caracteres (AUTH-03)
4. The system SHALL armazenar senhas apenas como hash argon2id (AUTH-04)
5. WHEN o usuário faz login com credenciais corretas THEN o sistema SHALL emitir um JWT de acesso válido por 15 minutos e um refresh token (AUTH-05)
6. IF um e-mail acumula 5 senhas erradas consecutivas THEN o sistema SHALL bloquear novos logins desse e-mail por 15 minutos (AUTH-06)
7. WHEN uma rota autenticada recebe um JWT ausente ou expirado THEN o sistema SHALL responder 401 e o frontend SHALL levar o usuário para o login (AUTH-07)

**Independent Test**: Cadastrar, sair, entrar e ver o dashboard; errar a senha 5 vezes e ver o bloqueio.

---

### P1: Conectar conta do GitHub ⭐ MVP

**User Story**: Como candidato, quero conectar meu GitHub para que a plataforma crie o repositório do meu desafio.

**Why P1**: O desafio acontece no GitHub do candidato.

**Acceptance Criteria**:

1. WHEN o usuário autenticado usa "Conectar GitHub" THEN o sistema SHALL iniciar o OAuth do GitHub pedindo os escopos `public_repo` e `admin:repo_hook` (GH-01)
2. WHEN o OAuth retorna com sucesso THEN o sistema SHALL vincular o login do GitHub à conta e guardar o token criptografado (GH-02)
3. IF o usuário nega a autorização ou o OAuth falha THEN o sistema SHALL manter a conta sem vínculo e mostrar "Não foi possível conectar ao GitHub" com a opção de tentar de novo (GH-03)
4. IF a conta do GitHub já está vinculada a outro usuário THEN o sistema SHALL recusar o vínculo com a mensagem "Esta conta do GitHub já está em uso" (GH-04)

**Independent Test**: Conectar o GitHub e ver o login exibido no perfil.

---

### P1: Escolher role e iniciar tentativa ⭐ MVP

**User Story**: Como candidato, quero escolher a role em que quero me certificar e iniciar a jornada.

**Why P1**: É a porta de entrada das três etapas e onde vivem as regras de tentativa.

**Acceptance Criteria**:

1. WHEN o usuário sem tentativa ativa, sem carência e sem certificado válido escolhe uma das roles Full Stack Engineer, AI Engineer ou Data Engineer THEN o sistema SHALL criar uma tentativa nessa role no estado `THEORY` (ATT-01)
2. WHILE o usuário tem uma tentativa ativa o sistema SHALL impedir a criação de outra tentativa, em qualquer role (ATT-02)
3. WHILE o usuário está em carência o sistema SHALL impedir novas tentativas e mostrar a data e hora em que a carência termina (ATT-03)
4. WHEN uma tentativa termina reprovada THEN o sistema SHALL iniciar uma carência de 3 dias para o usuário, valendo para todas as roles (ATT-04)
5. WHILE o usuário tem um certificado válido o sistema SHALL impedir novas tentativas em qualquer role (ATT-05)
6. WHEN o usuário reprova pela primeira vez em uma etapa THEN o sistema SHALL permitir refazer essa mesma etapa uma vez (ATT-06)
7. WHEN o usuário reprova pela segunda vez na mesma etapa THEN o sistema SHALL encerrar a tentativa como `FAILED` (ATT-07)
8. The system SHALL aceitar apenas as transições de estado `THEORY → CHALLENGE → ANALYZING → DEFENSE → EVALUATING → APPROVED|FAILED`, mais `PAUSED` a partir de qualquer estado assíncrono, e recusar qualquer outra (ATT-08)
9. WHILE a tentativa está em `PAUSED` o sistema SHALL mostrar ao candidato "Sua avaliação está pausada por um problema técnico; nenhuma nota foi perdida" (ATT-09)
10. WHILE a tentativa está em `PAUSED` o sistema SHALL congelar todos os prazos da tentativa e, ao sair de `PAUSED`, retomá-los com o tempo que restava (ATT-10)

**Independent Test**: Escolher AI Engineer e cair na teoria; tentar iniciar outra role e ser bloqueado.

---

### P1: Etapa 1 - Avaliação teórica ⭐ MVP

**User Story**: Como candidato, quero responder questões de cenário da minha role para demonstrar fundamentos.

**Why P1**: Primeira das três etapas obrigatórias.

**Acceptance Criteria**:

1. WHEN a etapa teórica começa THEN o sistema SHALL sortear 15 questões de múltipla escolha do banco da role, que tem 40 ou mais questões (THEO-01)
2. The system SHALL mostrar uma questão por vez, com as alternativas em ordem embaralhada por candidato (THEO-02)
3. The system SHALL dar 3 minutos por questão, contados no servidor (THEO-03)
4. WHEN o candidato confirma uma resposta THEN o sistema SHALL registrá-la e mostrar a próxima questão, sem permitir voltar à anterior (THEO-04)
5. IF o tempo de uma questão acaba sem resposta THEN o sistema SHALL registrar a questão como errada e mostrar a próxima (THEO-05)
6. WHEN o candidato recarrega a página ou volta depois de perder a conexão THEN o sistema SHALL mostrar a questão atual com o tempo restante contado no servidor (THEO-06)
7. WHEN a 15ª questão é respondida ou expira THEN o sistema SHALL calcular a nota como acertos / 15 × 100 (THEO-07)
8. IF a nota teórica é menor que 60 THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (THEO-08)
9. WHEN a nota teórica é 60 ou maior THEN o sistema SHALL mover a tentativa para `CHALLENGE` (THEO-09)
10. WHEN o candidato refaz a etapa teórica THEN o sistema SHALL sortear um novo conjunto de 15 questões (THEO-10)
11. The system SHALL nunca enviar ao navegador o gabarito de uma questão (THEO-11)

**Independent Test**: Responder 15 questões, ver a nota e avançar (ou refazer).

---

### P1: Etapa 2 - Code challenge em etapas no GitHub ⭐ MVP

**User Story**: Como candidato, quero resolver um desafio prático em 1 hora, no meu próprio repositório, avançando etapa por etapa.

**Why P1**: É a evidência prática que sustenta a defesa.

**Acceptance Criteria**:

1. IF o usuário não conectou o GitHub THEN o sistema SHALL bloquear o início do desafio e oferecer "Conectar GitHub" (CHAL-01)
2. WHEN o candidato aceita o termo de publicidade ("o repositório e as evidências da avaliação serão públicos") e usa "Iniciar desafio" THEN o sistema SHALL criar, via Octokit, um repositório **público** na conta do candidato a partir do template da role (CHAL-02)
3. WHEN o repositório é criado THEN o sistema SHALL gravar no repositório a configuração derivada da seed da tentativa e o `STEPS.md` personalizado, e registrar o SHA base do template (CHAL-03)
4. WHEN o repositório é criado THEN o sistema SHALL criar, via Octokit, um webhook de push apontando para a API (CHAL-04)
5. WHEN o repositório e o webhook estão prontos THEN o sistema SHALL iniciar um prazo de 1 hora contado no servidor e mostrar o tempo restante (CHAL-05)
6. IF a criação do repositório ou do webhook falha THEN o sistema SHALL não iniciar o prazo e mostrar o erro com a opção de tentar de novo (CHAL-06)
7. The system SHALL dividir o desafio em 3 etapas sequenciais, cada uma com instruções, lista de arquivos permitidos e testes próprios (CHAL-07)
8. WHEN o webhook recebe um push na branch padrão THEN o sistema SHALL registrar o SHA e o horário de recebimento no servidor (CHAL-08)
9. WHEN o candidato usa "Enviar etapa N" THEN o sistema SHALL avaliar o último SHA registrado para essa tentativa (CHAL-09)
10. IF o diff entre o SHA base e o SHA avaliado, obtido via API de compare do GitHub, contém um arquivo fora da lista permitida da etapa N THEN o sistema SHALL recusar o envio, listar os arquivos proibidos e manter a etapa N em andamento (CHAL-10)
11. WHILE o workflow `.github/workflows/grade.yml` do SHA avaliado ainda está rodando o sistema SHALL mostrar "Aguardando pipeline" na etapa N (CHAL-11)
12. The system SHALL obter o resultado dos testes somente pela API do GitHub, lendo o run de `.github/workflows/grade.yml` daquele SHA e o artefato de resultados, e nunca de um valor enviado ao sistema pelo repositório ou pelo candidato (CHAL-12)
13. IF algum teste da etapa N falhou THEN o sistema SHALL recusar o avanço, listar os nomes dos testes que falharam e manter a etapa N em andamento (CHAL-13)
14. WHEN o diff está dentro da lista permitida e 100% dos testes da etapa N passaram THEN o sistema SHALL marcar a etapa N como concluída e liberar a etapa N+1 (CHAL-14)
15. The system SHALL não contar envios recusados como tentativa e não pausar o prazo por causa deles (CHAL-15)
16. IF um push chega depois do prazo, pelo horário de recebimento ou pelo `created_at` do run THEN o sistema SHALL registrá-lo e ignorá-lo na avaliação (CHAL-16)
17. WHEN o candidato usa "Finalizar desafio" ou o prazo termina THEN o sistema SHALL encerrar o desafio, fixar o último SHA recebido dentro do prazo como SHA final e mover a tentativa para `ANALYZING` (CHAL-17)
18. The system SHALL calcular a parte de testes do desafio como 20 pontos por etapa concluída, até 60 (CHAL-18)
19. WHEN o candidato refaz a etapa de desafio THEN o sistema SHALL criar um novo repositório com uma nova seed (CHAL-19)
20. The system SHALL nunca alterar o conteúdo do repositório do candidato depois do commit de configuração inicial (CHAL-20)

**Independent Test**: Iniciar o desafio, fazer push de uma solução que passa a etapa 1, ver a etapa 2 liberada; fazer push alterando um arquivo proibido e ver o envio recusado.

---

### P1: Análise do código por IA (code review) ⭐ MVP

**User Story**: Como plataforma, quero que a IA avalie a qualidade do código entregue e prepare a defesa.

**Why P1**: Compõe 40% da nota do desafio e alimenta o entrevistador.

**Acceptance Criteria**:

1. WHEN a tentativa entra em `ANALYZING` THEN o sistema SHALL buscar via Octokit os arquivos do SHA final e enviá-los ao serviço de IA junto com o enunciado, a seed, o resultado dos testes e a rubrica (REV-01)
2. WHEN o serviço de IA conclui a análise THEN o sistema SHALL registrar uma nota de 0 a 40 por rubrica, com justificativa por critério que cite arquivos do código (REV-02)
3. WHEN a análise conclui THEN o sistema SHALL registrar os pontos de investigação da defesa, cada um ancorado a arquivo e linhas do código (REV-03)
4. WHEN a nota do desafio, testes + review, é 60 ou maior THEN o sistema SHALL mover a tentativa para `DEFENSE` (REV-04)
5. IF a nota do desafio é menor que 60 THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (REV-05)
6. IF o serviço de IA falha 3 vezes seguidas THEN o sistema SHALL mover a tentativa para `PAUSED` e criar um alerta para o admin (REV-06)
7. The system SHALL avaliar o código com a rubrica da role da tentativa, 25% por critério: corretude e casos de borda; design e organização; legibilidade e tratamento de erros; e o critério da role - AI Engineer: avaliação e custo do uso de LLM; Data Engineer: qualidade dos dados e reprocessamento sem duplicar; Full Stack Engineer: contrato da API e validação de entrada (REV-07)

**Independent Test**: Encerrar um desafio e ver a nota do review com justificativas e a defesa liberada.

---

### P1: Etapa 3 - Defesa técnica com IA ⭐ MVP

**User Story**: Como candidato, quero defender minhas decisões técnicas numa entrevista com IA sobre o meu próprio código.

**Why P1**: É o diferencial do produto e o principal mecanismo anti-cola.

**Acceptance Criteria**:

1. WHILE a tentativa está em `DEFENSE` e a defesa não começou o sistema SHALL mostrar o prazo de 24 horas para iniciá-la (DEF-01)
2. IF a defesa não é iniciada em 24 horas após a liberação THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (DEF-02)
3. WHEN o candidato inicia a defesa THEN o sistema SHALL conduzir 6 perguntas em texto, uma de cada vez (DEF-03)
4. The system SHALL gerar cada pergunta a partir do código do SHA final, citando arquivo e trecho, e das respostas anteriores do candidato (DEF-04)
5. The system SHALL dar 4 minutos por resposta, contados no servidor (DEF-05)
6. IF o tempo de uma resposta acaba THEN o sistema SHALL registrar a resposta vazia e seguir para a próxima pergunta (DEF-06)
7. The system SHALL bloquear colar no campo de resposta e registrar cada tentativa de colar como sinal de integridade (DEF-07)
8. WHEN a 6ª resposta é registrada THEN o sistema SHALL avaliar a defesa com a rubrica: compreensão do próprio código 25%, justificativa das decisões 25%, domínio dos conceitos 20%, identificar problemas 15%, propor melhorias 15% (DEF-08)
9. The system SHALL registrar para cada critério uma nota e uma justificativa que cite as respostas do candidato (DEF-09)
10. The system SHALL instruir o avaliador a julgar o conteúdo técnico, não a fluência, o tamanho ou a escrita da resposta (DEF-10)
11. IF a nota da defesa é menor que 60 THEN o sistema SHALL tratar a etapa como reprovada, conforme ATT-06 e ATT-07 (DEF-11)
12. WHEN o candidato refaz a defesa THEN o sistema SHALL gerar novas perguntas sobre o mesmo SHA final (DEF-12)
13. WHEN o candidato recarrega a página durante a defesa THEN o sistema SHALL mostrar a conversa até ali e a pergunta atual com o tempo restante (DEF-13)
14. WHEN o candidato ganha a 2ª tentativa da defesa THEN o sistema SHALL abrir uma nova janela de 24 horas para iniciá-la (DEF-14)

**Independent Test**: Responder 6 perguntas que citam o próprio código e ver as notas por critério com justificativas.

---

### P1: Resultado consolidado ⭐ MVP

**User Story**: Como candidato, quero ver minha nota final e o motivo de aprovação ou reprovação.

**Why P1**: Fecha a jornada e dispara a emissão.

**Acceptance Criteria**:

1. WHEN a defesa é avaliada THEN o sistema SHALL calcular a nota final como 0,2 × teoria + 0,4 × desafio + 0,4 × defesa, arredondada para inteiro (RES-01)
2. WHEN a nota final é 70 ou maior e nenhuma etapa ficou abaixo de 60 THEN o sistema SHALL mover a tentativa para `APPROVED` (RES-02)
3. IF a nota final é menor que 70 THEN o sistema SHALL mover a tentativa para `FAILED` e iniciar a carência (RES-03)
4. WHEN o resultado é definido THEN o sistema SHALL mostrar ao candidato a nota de cada etapa, a nota final e as notas por critério (RES-04)

**Independent Test**: Concluir as três etapas e ver o resultado com a decomposição das notas.

---

### P1: Emissão do certificado ⭐ MVP

**User Story**: Como candidato aprovado, quero um certificado que eu possa compartilhar e que uma empresa consiga conferir.

**Why P1**: É o produto final.

**Acceptance Criteria**:

1. WHEN a tentativa entra em `APPROVED` THEN o sistema SHALL emitir um certificado com código único não sequencial, válido por 2 anos (CERT-01)
2. The system SHALL assinar com Ed25519 o payload canônico do certificado: código, nome, role, notas, datas, URL do repositório e SHA final (CERT-02)
3. The system SHALL publicar a chave pública de verificação em uma URL pública fixa (CERT-03)
4. WHEN o candidato usa "Baixar PDF" THEN o sistema SHALL gerar um PDF de uma página com nome, role, data, validade, nota final, nota de cada etapa, SHA final avaliado, código e um QR code que aponta para `/verify/<código>` (CERT-04)
5. WHEN um certificado é emitido THEN o sistema SHALL travar a role do usuário, impedindo a certificação em outra role (CERT-05)

**Independent Test**: Ser aprovado, baixar o PDF e escanear o QR code.

---

### P1: Verificação pública com evidências ⭐ MVP

**User Story**: Como recrutador, quero conferir que o certificado é verdadeiro e ver as evidências que o sustentam.

**Why P1**: É o que torna o certificado confiável para uma empresa.

**Acceptance Criteria**:

1. WHEN qualquer pessoa, sem login, abre `/verify/<código>` de um certificado existente THEN o sistema SHALL mostrar o status (Válido, Revogado ou Expirado), o nome, a role, as datas de emissão e validade e a nota final (VER-01)
2. WHEN a página de verificação carrega THEN o sistema SHALL verificar a assinatura Ed25519 e mostrar o resultado da verificação e o hash do payload (VER-02)
3. IF a assinatura não confere THEN o sistema SHALL mostrar o status "Assinatura inválida" no lugar de Válido (VER-03)
4. IF o código não existe THEN o sistema SHALL mostrar "Certificado não encontrado" com status HTTP 404 (VER-04)
5. The system SHALL mostrar na verificação o link do repositório e o SHA final avaliado (VER-05)
6. The system SHALL mostrar na verificação a nota de cada etapa e as notas e justificativas por critério do code review e da defesa (VER-06)
7. The system SHALL mostrar na verificação o resultado dos testes de cada etapa do desafio (nome do teste, passou ou falhou), sem mostrar o código dos testes (VER-07)
8. The system SHALL mostrar na verificação as perguntas da defesa, as respostas do candidato e a justificativa da IA (VER-08)
9. The system SHALL mostrar na verificação a linha do tempo da tentativa com horários do servidor: início, cada push aceito, envio de cada etapa, encerramento do desafio, defesa e emissão (VER-09)
10. The system SHALL mostrar da etapa teórica apenas a nota, nunca as questões (VER-10)
11. The system SHALL nunca mostrar sinais de integridade na verificação pública (VER-11)
12. WHEN o certificado passa da data de validade THEN o sistema SHALL mostrar o status Expirado (VER-12)

> Exceção a VER-05..09 (2026-12-09): com status Revogado ou Assinatura inválida, a página mostra só o cabeçalho com o status, sem evidências (telas `13-estados-21` e `13-estados-23`). Com Válido e Expirado, as evidências aparecem. - user: "pode aplicar todas as correções"

**Independent Test**: Abrir a URL de verificação numa aba anônima e ver status, evidências e assinatura válida.

---

### P1: Idioma pelo navegador ⭐ MVP

**User Story**: Como usuário, quero usar a plataforma no meu idioma sem configurar nada.

**Why P1**: Decisão de produto (R1-Q13). O público é brasileiro e as empresas são internacionais.

**Acceptance Criteria**:

1. WHEN o idioma preferido do navegador começa com `pt` THEN o sistema SHALL mostrar a interface, a página de verificação e o PDF em Português (I18N-01)
2. WHEN o idioma preferido do navegador não começa com `pt` THEN o sistema SHALL mostrar a interface, a página de verificação e o PDF em Inglês (I18N-02)

**Independent Test**: Abrir a verificação com o navegador em `en-US` e depois em `pt-BR`.

---

### P1: Sinais de integridade ⭐ MVP

**User Story**: Como admin, quero sinais de possível cola para revisar casos suspeitos sem punir ninguém automaticamente.

**Why P1**: É a resposta para "como garantir que ninguém colou", junto com a defesa.

**Acceptance Criteria**:

1. WHILE o candidato está na teoria ou na defesa o sistema SHALL registrar cada troca de aba ou perda de foco da janela, com horário (INT-01)
2. WHEN o desafio é encerrado THEN o sistema SHALL registrar um sinal se um único commit concentra mais de 80% das linhas alteradas do diff final (INT-02)
3. The system SHALL nunca alterar notas nem o resultado por causa de sinais de integridade (INT-03)
4. The system SHALL mostrar os sinais de integridade apenas para usuários admin (INT-04)
5. WHILE o candidato está na teoria ou na defesa o sistema SHALL bloquear copiar e selecionar o texto da questão ou da pergunta e o menu de contexto, e registrar cada tentativa de copiar como sinal de integridade (INT-05)
6. WHEN uma resposta da teoria é confirmada até 10 segundos depois de o candidato voltar à aba THEN o sistema SHALL registrar um sinal de integridade (INT-06)

**Independent Test**: Trocar de aba durante a teoria e ver o sinal no detalhe da tentativa como admin.

---

### P1: Modo demo ⭐ MVP

**User Story**: Como equipe, quero encurtar os tempos para demonstrar a jornada completa diante dos jurados.

**Why P1**: A apresentação do hackathon depende disso.

**Acceptance Criteria**:

1. WHERE `DEMO_MODE=true` the system SHALL usar 20 segundos por questão, 5 minutos de desafio, 60 segundos por resposta da defesa, 3 perguntas na defesa e carência zero (DEMO-01)
2. WHERE `DEMO_MODE=true` the system SHALL mostrar um selo "Modo demo" em todas as telas (DEMO-02)

**Independent Test**: Subir com `DEMO_MODE=true` e completar a jornada em menos de 15 minutos.

---

### P2: Painel administrativo

**User Story**: Como admin, quero revisar tentativas, alertas e revogar certificados.

**Why P2**: A operação real depende dele, mas a demo da jornada do candidato não.

**Acceptance Criteria**:

1. WHEN um admin abre o painel THEN o sistema SHALL listar as tentativas com filtros por role, status e presença de sinais de integridade (ADM-01)
2. WHEN um admin abre uma tentativa THEN o sistema SHALL mostrar etapas, notas, sinais de integridade e alertas técnicos (ADM-02)
3. WHEN um admin revoga um certificado informando um motivo THEN o sistema SHALL marcá-lo como Revogado e a verificação pública SHALL mostrar o status Revogado (ADM-03)
4. WHEN um admin zera a carência de um usuário THEN o sistema SHALL permitir que esse usuário inicie uma nova tentativa (ADM-04)
5. IF um usuário sem `role=ADMIN` acessa uma rota de admin THEN o sistema SHALL responder 403 (ADM-05)

**Independent Test**: Revogar um certificado e ver o status Revogado na verificação.

---

### P2: Modificação ao vivo na defesa

**User Story**: Como avaliador, quero pedir uma pequena alteração no código durante a defesa para confirmar que o candidato sabe modificá-lo.

**Why P2**: É o anti-cola mais forte, mas depende de todo o P1.

**Acceptance Criteria**:

1. WHERE a modificação ao vivo está habilitada para a role, WHEN a defesa chega ao ponto de modificação THEN o sistema SHALL apresentar uma alteração pedida pela IA e iniciar um prazo de 15 minutos (LIVE-01)
2. WHEN o candidato envia a modificação THEN o sistema SHALL validar o push com as mesmas regras de CHAL-10 e CHAL-12 e um teste específico da modificação (LIVE-02)

---

### P2: Conta - verificação de e-mail e recuperação de senha

**User Story**: Como usuário, quero confirmar meu e-mail e recuperar minha senha.

**Why P2**: Decisão R2/R3: fora do MVP.

**Acceptance Criteria**:

1. WHEN o usuário pede recuperação de senha THEN o sistema SHALL enviar um link de redefinição válido por 30 minutos (ACC-01)
2. WHEN o usuário se cadastra THEN o sistema SHALL enviar um link de confirmação de e-mail (ACC-02)

---

### P2: Compartilhar no LinkedIn e página "IA no desenvolvimento"

**User Story**: Como candidato, quero adicionar o certificado ao LinkedIn. Como equipe, quero mostrar aos jurados como a IA foi usada no desenvolvimento.

**Why P2**: Agrega valor, mas não bloqueia a jornada.

**Acceptance Criteria**:

1. WHEN o candidato aprovado usa "Adicionar ao LinkedIn" THEN o sistema SHALL abrir o fluxo de adicionar certificação do LinkedIn preenchido com nome, emissor, data e URL de verificação (SHARE-01)
2. WHEN alguém abre a página "Como usamos IA" THEN o sistema SHALL mostrar as specs, o CLAUDE.md e as decisões registradas do projeto (SHARE-02)

---

### P3: Defesa por voz e Open Badges 3.0

**User Story**: Como candidato, quero fazer a defesa falando. Como empresa, quero importar o certificado como credencial verificável.

**Why P3**: Caro e arriscado para uma semana.

**Acceptance Criteria**:

1. WHERE a defesa por voz está habilitada the system SHALL transcrever a resposta falada e avaliá-la com a mesma rubrica de DEF-08 (P3-01)
2. WHEN o candidato exporta o certificado THEN o sistema SHALL gerar uma credencial no formato Open Badges 3.0 (P3-02)

---

## Screens

Não há capture vinculante: o layout fica a cargo do design, que segue a direção aceita em R2-Q9 (escuro primeiro, com tema claro; estética técnica e editorial; uma cor de destaque; certificado e verificação sóbrios). Os estados que cada tela precisa cobrir:

| Tela | Estados obrigatórios |
| --- | --- |
| Landing | visitante; usuário logado (atalho para o dashboard) |
| Cadastro / Login | erro de validação; e-mail duplicado; bloqueio por tentativas |
| Dashboard | sem tentativa (escolha de role); tentativa em andamento (etapa atual + CTA); em carência (data de fim); certificado emitido; `PAUSED` |
| Escolha de role | 3 roles com descrição; GitHub não conectado (aviso) |
| Teoria | questão com timer; carregando; questão expirada; resultado da etapa (aprovado / refazer / reprovado) |
| Desafio | termo de publicidade; criando repositório; erro de criação; etapas 1-3 (bloqueada / em andamento / aguardando pipeline / recusada com arquivos proibidos / recusada com testes falhando / concluída); timer; encerrado |
| Análise | analisando (aguarde); pausado |
| Defesa | prazo de 24h para iniciar; conversa com timer por resposta; tentativa de colar bloqueada; concluída |
| Resultado | aprovado (CTA para o certificado); reprovado (notas + data da carência) |
| Certificado | detalhes + Baixar PDF + link de verificação |
| Verificação pública | Válido; Revogado; Expirado; Assinatura inválida; Não encontrado; evidências com timeline |
| Admin (P2) | lista com filtros; detalhe da tentativa; confirmação de revogação |

---

## Edge Cases

- IF o candidato apaga o webhook do próprio repositório THEN o sistema SHALL obter o SHA da branch padrão via Octokit no envio da etapa e usar o `created_at` do run como horário (CHAL-21)
- IF o candidato faz force-push depois de uma etapa concluída THEN o sistema SHALL manter a avaliação já registrada para o SHA avaliado (CHAL-22)
- IF o candidato apaga o repositório depois da certificação THEN o sistema SHALL continuar exibindo na verificação o SHA, as notas e as evidências registradas (VER-13)
- IF o candidato envia uma etapa sem nenhum push novo THEN o sistema SHALL avaliar o SHA mais recente já registrado (CHAL-23)
- IF o GitHub não tem nenhum run de `grade.yml` para o SHA avaliado 10 minutos após o push THEN o sistema SHALL mostrar "Pipeline não encontrado para este commit" e manter a etapa em andamento (CHAL-24)
- WHEN o prazo do desafio termina durante a execução de um pipeline THEN o sistema SHALL aceitar o resultado desse pipeline se o push foi recebido dentro do prazo (CHAL-25)

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| AUTH-01 | P1: Cadastro e login | Design | Pending |
| AUTH-02 | P1: Cadastro e login | Design | Pending |
| AUTH-03 | P1: Cadastro e login | Design | Pending |
| AUTH-04 | P1: Cadastro e login | Design | Pending |
| AUTH-05 | P1: Cadastro e login | Design | Pending |
| AUTH-06 | P1: Cadastro e login | Design | Pending |
| AUTH-07 | P1: Cadastro e login | Design | Pending |
| GH-01 | P1: Conectar GitHub | Design | Pending |
| GH-02 | P1: Conectar GitHub | Design | Pending |
| GH-03 | P1: Conectar GitHub | Design | Pending |
| GH-04 | P1: Conectar GitHub | Design | Pending |
| ATT-01 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-02 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-03 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-04 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-05 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-06 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-07 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-08 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-09 | P1: Escolher role e iniciar tentativa | Design | Pending |
| ATT-10 | P1: Escolher role e iniciar tentativa | Design | Pending |
| THEO-01 | P1: Avaliação teórica | Design | Pending |
| THEO-02 | P1: Avaliação teórica | Design | Pending |
| THEO-03 | P1: Avaliação teórica | Design | Pending |
| THEO-04 | P1: Avaliação teórica | Design | Pending |
| THEO-05 | P1: Avaliação teórica | Design | Pending |
| THEO-06 | P1: Avaliação teórica | Design | Pending |
| THEO-07 | P1: Avaliação teórica | Design | Pending |
| THEO-08 | P1: Avaliação teórica | Design | Pending |
| THEO-09 | P1: Avaliação teórica | Design | Pending |
| THEO-10 | P1: Avaliação teórica | Design | Pending |
| THEO-11 | P1: Avaliação teórica | Design | Pending |
| CHAL-01 | P1: Code challenge | Design | Pending |
| CHAL-02 | P1: Code challenge | Design | Pending |
| CHAL-03 | P1: Code challenge | Design | Pending |
| CHAL-04 | P1: Code challenge | Design | Pending |
| CHAL-05 | P1: Code challenge | Design | Pending |
| CHAL-06 | P1: Code challenge | Design | Pending |
| CHAL-07 | P1: Code challenge | Design | Pending |
| CHAL-08 | P1: Code challenge | Design | Pending |
| CHAL-09 | P1: Code challenge | Design | Pending |
| CHAL-10 | P1: Code challenge | Design | Pending |
| CHAL-11 | P1: Code challenge | Design | Pending |
| CHAL-12 | P1: Code challenge | Design | Pending |
| CHAL-13 | P1: Code challenge | Design | Pending |
| CHAL-14 | P1: Code challenge | Design | Pending |
| CHAL-15 | P1: Code challenge | Design | Pending |
| CHAL-16 | P1: Code challenge | Design | Pending |
| CHAL-17 | P1: Code challenge | Design | Pending |
| CHAL-18 | P1: Code challenge | Design | Pending |
| CHAL-19 | P1: Code challenge | Design | Pending |
| CHAL-20 | P1: Code challenge | Design | Pending |
| CHAL-21 | Edge case | Design | Pending |
| CHAL-22 | Edge case | Design | Pending |
| CHAL-23 | Edge case | Design | Pending |
| CHAL-24 | Edge case | Design | Pending |
| CHAL-25 | Edge case | Design | Pending |
| REV-01 | P1: Code review por IA | Design | Pending |
| REV-02 | P1: Code review por IA | Design | Pending |
| REV-03 | P1: Code review por IA | Design | Pending |
| REV-04 | P1: Code review por IA | Design | Pending |
| REV-05 | P1: Code review por IA | Design | Pending |
| REV-06 | P1: Code review por IA | Design | Pending |
| REV-07 | P1: Code review por IA | Design | Pending |
| DEF-01 | P1: Defesa técnica | Design | Pending |
| DEF-02 | P1: Defesa técnica | Design | Pending |
| DEF-03 | P1: Defesa técnica | Design | Pending |
| DEF-04 | P1: Defesa técnica | Design | Pending |
| DEF-05 | P1: Defesa técnica | Design | Pending |
| DEF-06 | P1: Defesa técnica | Design | Pending |
| DEF-07 | P1: Defesa técnica | Design | Pending |
| DEF-08 | P1: Defesa técnica | Design | Pending |
| DEF-09 | P1: Defesa técnica | Design | Pending |
| DEF-10 | P1: Defesa técnica | Design | Pending |
| DEF-11 | P1: Defesa técnica | Design | Pending |
| DEF-12 | P1: Defesa técnica | Design | Pending |
| DEF-13 | P1: Defesa técnica | Design | Pending |
| DEF-14 | P1: Defesa técnica | Design | Pending |
| RES-01 | P1: Resultado | Design | Pending |
| RES-02 | P1: Resultado | Design | Pending |
| RES-03 | P1: Resultado | Design | Pending |
| RES-04 | P1: Resultado | Design | Pending |
| CERT-01 | P1: Certificado | Design | Pending |
| CERT-02 | P1: Certificado | Design | Pending |
| CERT-03 | P1: Certificado | Design | Pending |
| CERT-04 | P1: Certificado | Design | Pending |
| CERT-05 | P1: Certificado | Design | Pending |
| VER-01 | P1: Verificação pública | Design | Pending |
| VER-02 | P1: Verificação pública | Design | Pending |
| VER-03 | P1: Verificação pública | Design | Pending |
| VER-04 | P1: Verificação pública | Design | Pending |
| VER-05 | P1: Verificação pública | Design | Pending |
| VER-06 | P1: Verificação pública | Design | Pending |
| VER-07 | P1: Verificação pública | Design | Pending |
| VER-08 | P1: Verificação pública | Design | Pending |
| VER-09 | P1: Verificação pública | Design | Pending |
| VER-10 | P1: Verificação pública | Design | Pending |
| VER-11 | P1: Verificação pública | Design | Pending |
| VER-12 | P1: Verificação pública | Design | Pending |
| VER-13 | Edge case | Design | Pending |
| I18N-01 | P1: Idioma | Design | Pending |
| I18N-02 | P1: Idioma | Design | Pending |
| INT-01 | P1: Integridade | Design | Pending |
| INT-02 | P1: Integridade | Design | Pending |
| INT-03 | P1: Integridade | Design | Pending |
| INT-04 | P1: Integridade | Design | Pending |
| DEMO-01 | P1: Modo demo | Design | Pending |
| DEMO-02 | P1: Modo demo | Design | Pending |
| ADM-01 | P2: Admin | - | Pending |
| ADM-02 | P2: Admin | - | Pending |
| ADM-03 | P2: Admin | - | Pending |
| ADM-04 | P2: Admin | - | Pending |
| ADM-05 | P2: Admin | - | Pending |
| LIVE-01 | P2: Modificação ao vivo | - | Pending |
| LIVE-02 | P2: Modificação ao vivo | - | Pending |
| ACC-01 | P2: Conta | - | Pending |
| ACC-02 | P2: Conta | - | Pending |
| SHARE-01 | P2: LinkedIn / IA no dev | - | Pending |
| SHARE-02 | P2: LinkedIn / IA no dev | - | Pending |
| P3-01 | P3: Voz | - | Pending |
| P3-02 | P3: Open Badges | - | Pending |

**Coverage:** 121 total (108 P1 incl. edge cases, 11 P2, 2 P3), 0 mapped to tasks (Tasks phase not started).

---

## Sources

- `docs/specs/features/certification-platform/context.md` - todas as decisões das rodadas 1 a 5, com as palavras do usuário.
- `docs/specs/STATE.md` - AD-001 (monorepo Next + Nest + Python), AD-002 (repo na conta do candidato), AD-003 (autoridade da nota via API do GitHub).
- PDF "Hackaton Borderless" - inspiração (o usuário disse: "Não trate tudo proposto no arquivo como fonte de verdade definitiva"). Dele vêm a rubrica da defesa e a separação Context Analyzer / Interviewer / Evaluation.

---

## Success Criteria

- [ ] Jornada AI Engineer completa em modo demo em menos de 15 minutos, ao vivo.
- [ ] A verificação pública abre em menos de 2s e mostra "Assinatura válida" para um certificado emitido.
- [ ] Um push que altera `.github/workflows/grade.yml` ou um arquivo de teste é sempre recusado (CHAL-10).
- [ ] Nenhum endpoint aceita nota ou resultado de teste enviado pelo candidato (CHAL-12).
