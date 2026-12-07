# Bot com botões · hora da reunião · 🧾 por voz · cockpit do gerente (2026-12-07)

Entrega de cinco itens do roadmap, a pedido do usuário ("Faça o R308, R117, R085, R286 e R262; planeje no Fable, execute em outro modelo mais barato"):
**R286** (horas da reunião na hora em que ela começou), **R117** (botões no cartão do bot do Teams), **R308** (apontamento do bot confirmado com 1 toque),
**R085** (🧾 pelo bot e por voz) e **R262** (🧭 Meus projetos). Plano: `r308-plano/plano-fable.md` no scratchpad. Sete tarefas: T1 hora do convite, T2 links
do bot, T3 relato pelo chat, T4 voz, T5 servidor do cockpit, T6 tela do cockpit, T7 entrega textual.

## 1. O que entrou, por item

- **R286 🕘** O convite de apontamento guarda a hora real da reunião (`hora` = `HH:MM`, hora de SP). O worklog do organizador, o do convidado
  (`respondeConvite`) e o `clockworkDireto` saem nela, e a 📅 Agenda (📝 `agConfirma`, 🔁 `agAutoHoras`), as 📞 Ligações e o 📨 Convidar mandam a hora.
  O convite no 📥 Inbox e no ⏱ Apontar mostra o selo `.cv-hora` "🕘 14:00". Reunião de dia inteiro e convite antigo seguem às 09:00.
- **R117 🤖** A prévia de ticket do bot traz **✅ Criar** e **✕ Cancelar**; o pedido de horas traz **✕ Desistir**. São links assinados que abrem `/bot.html`.
  "sim" e "não" por mensagem continuam valendo, e o "sim" e o botão disputam a MESMA prévia (um pedido vira UM ticket).
- **R308 ✓** O pedido de horas do bot ("aponte 2h no COPEL-42") traz **✓ Confirmar agora**: abre o 📥 Inbox já no convite certo (`?cvc=<id>`), mostra
  `#cv-link-aviso` e **lança em 3 s** com o token da pessoa, passando pela 🚧 trava do planejamento; **Não lançar agora** cancela a contagem.
- **R085 🧾** "hoje fiz …" / "ontem fiz …" / "relato: …" no Teams devolve um cartão com a lista (a mesma análise do 🧾) e o botão **Conferir e confirmar**,
  que abre `/?v=meustickets&mtbot=1`. **🎙 Conduzir por voz** (`#mt-voz`) pergunta e escuta cada passo do 🧾; só a fala "confirmar" grava.
- **R262 🧭** Aba **Meus projetos** no 📁 Projetos (`?v=cockpit`): uma linha por projeto, o mais urgente primeiro, **🙋 Os que gerencio** × **👥 Todos**.

## 2. Decisões do usuário (todas as recomendadas)

| | Decisão |
|---|---|
| D1 | R308 = **link de 1 toque**: o worklog sai no usuário da pessoa, com o token dela e a trava do planejamento; nada de Clockwork. O zero clique ficou como R338. |
| D2 | R117 = **botões com link assinado** (`/bot.html`, 30 min, uso único); "sim"/"não" continuam. |
| D3 | R085 = o bot **lista** e o app **confirma**, mais o "🎙 Conduzir por voz" no 🧾. |
| D4 | R262 = aba "🧭 Meus projetos" no 📁 Projetos; "👥 Todos" aberto a qualquer pessoa identificada, sem R$. |

## 3. Formatos

- **Token do link** (`api/_lib/botLink.js`, formato v1 no cabeçalho): `base64url(JSON).base64url(HMAC-SHA256)`; JSON = `{t:'pv', k, n, exp}` (prévia de
  ticket: confirmar | cancelar | ver) ou `{t:'cv', id, a, exp}` (pedido de horas: cancelar | ver); 30 min; chave = `sha256('bot-link|' + (HUB_SEGREDO || TEAMS_BOT_SECRET || CRON_SECRET))`;
  sem nenhum segredo os cartões saem SEM botões. URL = `<painel>/bot.html#t=<token>&a=<acao>` — no fragmento (não vai a log nem a Referer).
- **Mapa `teams_bot`** (`jirainsight_config`): por pessoa `{n:<nonce>, nome, email, …a prévia, feito:<n>}`; `feito:<n>` marca a prévia já usada (idempotência).
  A prévia é reivindicada por escrita condicional ao `updated_at` (`botPendReivindica`) antes do `magicoCore`.
- **Linha `botrel_<accountId>`**: `{v:1, em, dia, texto(≤4000), ia, itens:[…], avisos:[…]}`, vale 2 h, uma por pessoa (o relato novo substitui o anterior);
  o painel lê só a própria por `POST /api/criar {meus:1, doBot:1}`.
- **Coluna `hora`** de `jirainsight_convites` (`supabase/migrations/20261207_convites_hora.sql`, aplicada à mão): texto `HH:MM`. Sem a coluna o insert/select
  cai (PGRST204 / 42703) e o convite sai sem hora; a resposta diz `horaGuardada:false`.
- **`GET /api/config?srs=1`**: `{ok, em, n, truncado, itens:{KEY:{saude, resumo(≤280), atualizadoEm, por, proximos, riscos, rev}}}` — nunca `hist`, nunca accountId.
- **`CKP_PESOS`** (`20f-cockpit.js`): bloqueio vencido 100, semáforo vermelho 90, bloqueio crítico 80, vencidos 60 (+2 por ticket, até +20), nunca atualizado 55,
  status report há 5 dias úteis ou mais 50 (+5 por dia, até +25), semáforo amarelo 40, escolhido mais otimista que o sugerido 35, parados 30 (+1, até +15),
  horas muito fora do planejado 25, consumo acima de 110% do vendido 20, horas fora do planejado 10. Crítico ≥ 90, atenção ≥ 30.

## 4. Regras que ficam

- O bot **continua sem gravar worklog e sem guardar token**: quem lança é o app, com o token da pessoa e a trava do planejamento.
- Abrir o link (GET) **nunca muda nada**; só um POST de `/bot.html`, com a aba visível e depois de 2 s. Prévia e botão disputam a mesma linha com escrita condicional.
- A voz só grava com a palavra **confirmar**; a trava do planejamento e o pedido de token ficam na tela.
- A tela do cockpit só lê, nunca mostra R$ e **nunca transforma dado faltando em 0** (… lendo, ? falhou).
- Convite sem a coluna `hora` segue às 09:00; o código funciona antes e depois do SQL.
- Rota nova do bot que precise saber quem é usa `identidade(...)`; o `POST {botlink}` do `api/teams.js` vem ANTES do gate do `CRON_SECRET` porque o token assinado é a prova.

## 5. Testes (scratchpad `r308-plano/`, números conferidos pelo orquestrador)

`r286-servidor-test` 19 (13 falham antes) · `r286-tela-test` 38 (17) · `botlink-test` 30 (29) · `botlink-tela-test` 59 (o bloco do `/bot.html` falha inteiro antes) ·
`botrelato-test` 26 (20) · `botrelato-tela-test` 31 (20) · `mtv-puro-test` 107 e `mtv-tela-test` 55 (módulo novo) · `srs-servidor-test` 15 (12) ·
`ckp-puro-test` 131 e `ckp-tela-test` 116 (tela nova). Regressão da entrega anterior: `acoes-servidor` 35, `lemb-servidor` 62, `lemb-tela` 106, `acoes-tela` 63/64 — o bloco
A10 do ranking falha também na `main` (depende da data: numa segunda o ranking lê a semana anterior), não é regressão.

## 6. O que ficou de fora (roadmap)

R333 (bot: "aponte … às 14h" e a hora no convite próprio) · R334 (botões que respondem no próprio chat, `Action.Submit`) · R335 (voz: corrigir/voltar, ditado contínuo, ler candidatos) ·
R336 (cockpit na 🏠 Início e no relatório de sexta com a mesma `CKP_PESOS`) · R337 (semáforo sugerido com os marcadores do 📋 e foto por projeto) · R338 (zero clique pelo Clockwork,
que era o R308). R182, R289, R309, R004, R118, R263, R274 e R257 foram reescritos.

## 7. Não verificado em produção

- Se o fluxo do Power Automate preserva os dois `Action.OpenUrl` e o fragmento `#t=` (no celular o Teams abre em navegador interno, sem a identidade no `localStorage`: o app pede e continua).
- **Safe Links** / prévia de URL podem abrir o `/bot.html`: o POST só sai com a aba visível e após 2 s. Pior caso: um ticket que a própria pessoa pediu há menos de 30 min é criado sem o clique dela (uso único).
- O SQL da coluna `hora` e o recarregamento do esquema do PostgREST.
- A **voz real** (`SpeechRecognition` só foi testada com objetos falsos; Chrome e Edge ok, Safari parcial, Firefox não tem).
- A IA real na análise do relato (os testes usam a análise simples por linhas).
- O gerente de cada projeto (`cfg.projGerentes`) está cadastrado — é ele que povoa "🙋 Os que gerencio".
- Segredo dos links = `CRON_SECRET` enquanto não houver `HUB_SEGREDO`/`TEAMS_BOT_SECRET`.

## 8. [Manual step]s

- **JI-869** — rodar o SQL da coluna `hora` (`alter table public.jirainsight_convites add column if not exists hora text; notify pgrst, 'reload schema';`).
- **JI-870** — testar os botões do cartão no Teams (Criar, Cancelar, Confirmar agora).
- **JI-871** — testar "hoje fiz …" e o botão Conferir e confirmar.
- **JI-872** — criar `TEAMS_BOT_SECRET` na Vercel e no fluxo (opcional, recomendado; redeploy).
- **JI-873** — testar o 🎙 Conduzir por voz no Chrome/Edge do computador e no celular.
- **JI-874** — conferir o gerente de cada projeto na ficha do 📁.

## 9. Jira e Notion

Histórias: R286 **JI-806**, R117 **JI-498**, R308 **JI-849**, R085 **JI-421**, R262 **JI-819**. Processos do Notion: TI-14-018 (bot), TI-14-007 (apontamento e convite com hora),
TI-14-010 (reuniões), TI-14-008 (🧾 voz) e TI-14-026 (cockpit no 📁 Projetos).

## 10. Revisão independente

**Revisão independente (2026-12-07, 10 achados corrigidos):** corrida do `?cvc=` (tocar em ✓ Apontar, ✕ ou Confirmar todos durante a contagem para a contagem e o convite em voo — `cvEmVoo` — nunca recebe um 2º pedido; `cvLinkLanca` sai com botão desligado/convite que já não é pendente) · a AÇÃO vale a do TOKEN (`ac` assinado; pedido diferente = só ver; no `/bot.html` cancelar/desistir nunca roda sozinho: `#bl-cancelar` exige o toque, só o criar tem a contagem de 2 s) · o token leva `sha256(chave)[:16]`, não o e-mail · falha ao criar grava `feito:<n>.erro` e o link diz "Não consegui criar — peça de novo ao bot" (try/catch nos dois caminhos) · a coluna `hora` só é dada como ausente com `PGRST204`/`42703` E a palavra hora · sem lookbehind no `14d-meus-voz.js` (Safari < 16.4) · cockpit devolve o foco ao controle da mesma linha e não apaga o `ckc=` antes do catálogo chegar · prévia que não pôde ser guardada sai sem botões ("⚠ Não consegui guardar a prévia — repita o pedido em instantes.") · leitura dos convites que falha diz "Não consegui ler os seus convites agora — tente de novo" (o `cvLink` fica para a próxima leitura) · `?srs=1` com `order=id`. Testes: `revisao-test` (`node --test`, 12 — 11 falham antes), `revisao-tela-test` (Playwright, 9 — 6 falham antes) e `revisao-cockpit-test` (Playwright, 6 — 5 falham antes); `botlink-test` 30 e `botlink-tela-test` 60 (A16–A18 e A25–A26 reescritos de propósito: cancelar agora espera o toque). **Limite conhecido (anterior à entrega, não corrigido):** a corrida entre APARELHOS no `respondeConvite` do `api/apontar.js` (dois aparelhos confirmando o mesmo convite ao mesmo tempo).
