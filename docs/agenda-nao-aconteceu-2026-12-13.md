# 📅 Agenda — registrar que a reunião não aconteceu (2026-12-13)

## Pedido
GitHub **#266** (aberto pelo 🐞 Reportar; Jira **JI-934**), relatado por **Jéssica Cavalheiro**: "é possível inserir um campo para cancelar o ticket ou apenas registrar o cancelamento de reuniões recorrentes? Ex.: a reunião da Copel não aconteceu hoje…". Hoje a Agenda só sabia criar ou vincular o ticket da reunião; uma ocorrência que não rolou ficava como pendência para sempre, a automação 🔁 criava o ticket e lançava as horas, e o 📆 Hoje continuava descontando o horário.

## Decisões do usuário (todas as recomendadas)
- **D1** — marca para o time inteiro **e** cancelamento do ticket no Jira (caixa no diálogo, desmarcável).
- **D2** — qualquer participante identificado registra e desfaz.
- **D3** — os convites de apontamento pendentes da reunião naquele dia são cancelados; worklog **nunca** é apagado.
- **D4** — vale para ocorrências passadas, de hoje e futuras.

## Formato (trava v2)
A marca mora **só na 🔒 trava da reunião** (linha `agtk_<sha256(iCalUId)>` em `jirainsight_config`; nada na `cfg`). O `iCalUId` é diferente em cada ocorrência de uma recorrente, por isso a marca vale para "esta" e a série continua. A linha ganha o campo opcional **`canc: {acc, nome, em, motivo, nova?}`** (motivo ≤ 200), ortogonal ao `estado` (`ok` com ticket, `nao` sem ticket/lápide, ou linha que nem existia). `nova:true` = a linha nasceu do cancelamento (não havia trava). Linha sem `canc` é idêntica à v1. Formato descrito no cabeçalho de `api/_lib/agenda.js`.

## Rota
`POST /api/reunioes {agtrava:'cancelar', uid, titulo, dia, org[, motivo]}` (sem função serverless nova — continuam 12). Identidade verificada no Jira; o nome de quem registrou vem de lá.
- registra: `{ok:true, cancelada:true, trava, convites:{cancelados:n}|{erro}|null}` (convites só quando a reunião tem ticket);
- já estava registrada: `{ok:true, ja:true, trava}` (idempotente; não cancela convites de novo);
- alguém cria o ticket agora (reserva viva): `{ok:false, criando:{…, minha}}`;
- desfazer (`desfazer:1`): `{ok:true, desfeita:true, trava}` · sem marca `{ok:true, nada:true}`;
- sem banco: `{ok:false, semTrava:true, erro}`.
A escrita é condicional (INSERT, PATCH filtrado pelo `updated_at` lido, DELETE quando a linha nasceu do cancelamento); corrida perdida relê até 2 vezes. A reserva vencida (> 3 min) confere a label `agenda-uid-<hash>` no Jira antes de decidir (busca que falha = recusa).

**A marca vence:** `reservar`, `confirmar` e `horas` recusam a ocorrência cancelada com `{ok:false, cancelada, erro}` (é isso que barra a aba antiga e o outro aparelho). Exceções: `confirmar` do mesmo ticket já `ok` segue ok, e `soltar` da marca de horas continua valendo. `liberar {desvincular}` mantém o `canc`. `alertaFimDoDia` e `alertasLer` ignoram a cancelada.

## Convites
`convitesCancelaDe` (`api/apontar.js`) recusa os convites PENDENTES do **ticket + dia** casados por `comentario = "Reunião: <título>"` (o mesmo texto que o 📝 e a automação gravam, sem aparar o título) e `criado_por != 'bot:teams'`. Convite avulso (📨) do mesmo ticket e dia e pedido do bot não são desta reunião e ficam. Confirmados (worklog já lançado) nunca mudam. Quem tinha a lista aberta e confirma um convite já cancelado recebe `ja` com status `recusado`, e o 13 mostra "Convite cancelado — a reunião não aconteceu."

## Jira
Com a caixa marcada, **depois** de a marca ser gravada, a tela (token da PESSOA) lê as transições e só mexe se o ticket está em "reunião agendada" (`AG_RE_AGENDADA`, a mesma guarda do `agConcluiReuniao`), pega a transição de categoria `done` cujo nome casa `/cancel/` (preferindo a de "reunião") e nunca a de "Participar"; ticket já Cancelado, em outro status ou fluxo sem "Cancelar" ficam como estão e a tela diz por quê. Um comentário explicativo vai como nota interna (`interno:true`; a rota aplica a regra de nota interna dos projetos AMS). A caixa só nasce **marcada** quando o ticket está em reunião agendada e nenhuma outra reunião carregada usa o mesmo ticket. Jira que falha não desfaz a marca (botão "↻ tentar cancelar o ticket de novo"). **Desfazer não reabre o ticket** — o aviso diz isso.

## Telas
- **03b `public/js/03b-agenda-cancelar.js`** (prefixo `agc`): botão `[data-agc-abre]`, modal `#agc` (motivo, caixa `#agc-jira`, resultado), `[data-agc-desfaz]`, selo `.agc-selo` pela função única `agcSeloHTML`; a marca só aparece com o `ok` do servidor (sem otimista); uma `salvaCfg()` por ação.
- **03** `agCancDe`/`agCancelada`; `agClasse` testa `'canc'` PRIMEIRO (vale mais que `ok`), então pendências, contador, card da Início e Fechamento caem juntos; a automação 🔁 (`agAutoCria`, `agAutoHoras`) e o 📝 respeitam a marca; bloco **🚫 Não aconteceram** e KPI no 🎫 Controle; linha riscada com selo na 📅.
- **08** a Início mostra o selo em vez de "⚠ sem ticket". **24b** o 📆 Hoje tira a reunião da capacidade, das lacunas e das sugestões (horário livre) e a desenha riscada na linha do tempo. **14c** a 📞 Ligação não casa com ela (vira avulsa). **13** convite cancelado enquanto a lista estava aberta. CSS no `app.css` e blocos no `mobile.css`/`ipad.css`.

## REGRAS que ficam
1. A marca vive só na trava por iCalUId; nada na `cfg`.
2. `'canc'` vence `'ok'` em `agClasse` e em todos os leitores.
3. A marca vem antes de qualquer efeito (Jira, convites) e só aparece com o ok do servidor.
4. Reservar/confirmar/horas recusam com `cancelada` + `erro`.
5. Nada é apagado: worklog fica; ticket só muda de status, só se estava em reunião agendada; desfazer não reabre.
6. Tela nova que mostre a marca usa `agcSeloHTML`.
7. Convites cancelados são só os da reunião (`comentario` + não bot).

## Limites e não verificado
- WebKit real e Safari/iPad não foram exercitados (só Chromium/Playwright).
- A transição "Cancelar Reunião" foi conferida só nos projetos COP e PCHM; outros projetos podem não ter (a tela avisa).
- Aba aberta com o JS anterior não vê o selo e ainda manda convites manuais de reunião cancelada até recarregar (o servidor barra reservar/confirmar/horas).
- Horas já lançadas antes do registro ficam no Jira (R363). Cancelamento feito só no Outlook não é lido (R362).
- Os testes antigos da Agenda (`agenda-trava-test`, `auto-test`, `convite-test`, `servidor-mini.mjs`) se perderam; a cobertura nova da trava são os blocos J, K e N do `agcancel-tela-test`.

## Testes (fora do repositório, `agcancel-plano/` no scratchpad; contagens reais)
- `agcancel-servidor-test` 19 (15 falham na `main`) + `revisao-agcancel-test` 11 (9 falham antes da revisão) = **30/30** (`node --test`).
- `agcancel-tela-test` 115 (na `main` aborta no A4: `agcBotaoHTML is not defined`) · `agcancel-telas-test` 34 (na `main` 9 falham e o bloco T3 aborta) · `revisao-agcancel-tela-test` 34 (24 falham antes da revisão) · `rev-test` do revisor 3/3 (2 falhavam).
- Regressões verdes: `hoje-selo-test` 37, `revisao-is-test` 15+6, `dia-servidor-test` 3, `r286-tela-test` 38, `r286-servidor-test` 19, `botlink-tela-test` 60; `enter-periodo-test` 14/16 com 2 falhas pré-existentes (A8/A9, iguais na `main`).
- Auditorias mobile (393/360) e iPad: `ofens` 0 em `agenda`, `agcontrole` e `hoje`. Pixel-diff a 1440: com `semTrava:true` 0 px (só o relógio); com a trava ligada só o botão novo e o KPI deslocam a coluna de ação.
