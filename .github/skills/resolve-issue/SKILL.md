---
name: issue
description: Resolve GitHub issues in the SkillProof NestJS backend with the smallest complete, tested change. Use when asked to implement or fix a backend issue.
---

# Resolver issue do backend

Combine as skills `backend-engineer-nest` e `ponytail`: ative ambas pelo nome
quando disponíveis e siga suas instruções. A spec, as decisões do projeto e os
critérios da issue prevalecem sobre uma simplificação que os contrarie.

## Escopo

Escreva somente em `backend/`. Se a solução exigir mudanças fora dele,
inclusive contrato da IA, cliente do frontend ou handoff, pare e informe o
bloqueio; não altere esses arquivos sem autorização explícita. Preserve as
alterações existentes no worktree.

## Fluxo

1. Leia a issue, comentários, critérios de aceite e eventuais dependências com
   `gh`. Confirme branch, diff e arquivos não rastreados. Leia as decisões e
   o handoff em `docs/specs/STATE.md` e os documentos e contratos relevantes.
   Compare tudo com o código atual; relate divergências.
2. Antes de começar a resolução, consulte as branches vinculadas com
   `gh issue develop <número> --list` e mude para a branch correspondente,
   buscando-a do remoto se necessário. Preserve alterações locais e não use
   checkout destrutivo nem stash automático. Se não houver branch vinculada,
   houver mais de uma ou a troca não for segura, pare e peça orientação.
3. Se a issue executar uma tarefa de `tasks.md`, ative `tlc-spec-driven` e
   siga o Execution Protocol. Se não estiver disponível, pare.
4. Trace o fluxo afetado, inclusive os chamadores. Para bugs, identifique a
   causa raiz e corrija no ponto compartilhado. Peça decisão ao usuário quando
   os critérios ou o comportamento necessário forem ambíguos.
5. Implemente a menor solução completa: reutilize código existente e recursos
   nativos antes de adicionar dependências ou abstrações. Não sacrifique
   validação, segurança, acessibilidade, concorrência ou tratamento de erros.
   Mudanças de API seguem contrato primeiro e regeneração dos clientes; nunca
   edite tipos gerados manualmente.
6. Adicione testes focados nos critérios e casos de borda afetados. Execute os
   gates apropriados de `backend-engineer-nest` e os linters existentes; testes
   e2e que apagam dados só usam PostgreSQL isolado. Não chame serviços de IA
   pagos nos testes. Informe qualquer validação não executada ou bloqueada.
7. À medida que cada item do checklist da issue for concluído e verificado,
   marque-o no GitHub. Preserve os demais itens e não marque trabalho parcial.
8. Quando o usuário pedir a criação de um PR, vincule-o à issue solicitada
   usando o vínculo nativo do GitHub e confirme o vínculo. Só use uma palavra
   de fechamento, como `Closes #<número>`, se o PR resolver a issue inteira;
   não presuma que o merge em `develop` fechará a issue automaticamente.
9. Após o merge do PR, confirme que o pipeline de testes está verde e verifique
   se a branch remota ainda existe, não é protegida, não é usada por outro PR
   aberto e não contém trabalho não incorporado. Informe ao usuário se pode
   apagá-la e por quê; se o pipeline falhar, estiver pendente ou ausente, ou
   houver outro impedimento, preserve a branch e informe o bloqueio. Não apague
   a branch sem autorização explícita. Verifique também os critérios de aceite,
   o checklist e as dependências da issue; informe se ela pode ser fechada e
   por quê. Não feche a issue sem pedido explícito.
10. Relate o resultado e somente as tasks concluídas nesta entrega, com
   evidências. Se nenhuma foi concluída, diga isso. Informe o que não foi
   verificado e os riscos relevantes.

Não faça commit, push, abra PR nem feche a issue sem pedido explícito. Para PRs,
siga o limite de tamanho, revisão e formato exigidos pelo projeto. Se uma task
ou o handoff precisar ser atualizado fora de `backend/`, peça autorização
antes de alterar esses arquivos.
