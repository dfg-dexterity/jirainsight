# 👥 Apontar reunião para várias pessoas: o tempo de cada uma (2026-12-13)

## Pedido

Issue **#267** do GitHub (aberto pelo 🐞 Reportar; ticket Jira **JI-935**), sugerido por **Gabriela Firmiano da Silva**:
"Apontar para várias pessoas poderia listar os nomes e, ao lado, campos para preencher o tempo de cada uma. Ex.: fizemos uma
reunião de 1h30. Participaram: Julian e Gabriela 1h30, Marcelo 1h, Diego 30m."

Até aqui o modal **👥 Apontar reunião p/ várias pessoas** do ⏱ Apontar tinha UM campo de tempo para todo mundo.

## Decisões do usuário (todas as recomendadas)

- **D1** — só o 👥 do ⏱ Apontar nesta entrega; o servidor aceita tempo por pessoa de **qualquer** tela (as outras telas ficam no R365).
- **D2** — o campo de cada pessoa nasce com o "Tempo da reunião" e o acompanha enquanto ninguém mexer nele; só se digita em quem
  foi diferente; botão **↺ igualar todos**.
- **D3** — campo vazio = tempo da reunião; "0" ou texto inválido bloqueia o envio citando o nome (para tirar alguém, desmarque).
- **D4** — os tempos não são lembrados: times salvos e a última seleção continuam guardando só as pessoas.

## Contrato do servidor (`api/apontar.js`, aditivo)

`POST /api/apontar { convidar:true, issue, segundos, inicio, hora?, comentario?, pessoas:[{accountId, nome, email?, segundos?}], … }`

- `segundos` geral continua obrigatório e validado como antes (1 min a 24 h): é o **tempo da reunião** e o **fallback**.
- `pessoas[i].segundos` é opcional. Ausente, `null` ou `''` usa o geral. Presente: arredondado; fora de 1 min a 24 h (ou não numérico)
  responde **400** `{erro:"Tempo inválido para <nome> (mínimo 1m, máximo 24h).", pessoa:"<accountId>"}` **antes** de qualquer
  chamada ao Jira ou ao Supabase — nada sai pela metade.
- Funções novas exportadas: `convitePessoas(lista, segGeral)` (pura: dedup por accountId, teto de 100, tempo de cada pessoa) e
  `fmtSeg(segundos)` (a formatação `1h30`/`45m`, antes copiada em dois lugares).
- Cada linha de `jirainsight_convites` nasce com o tempo da pessoa (a coluna já era por linha — sem SQL). O worklog do organizador
  e o direto do Clockwork usam o tempo da pessoa; o `pendente` leva `segundos`.
- Avisos: o DM do Teams e o push de cada convidado citam o **tempo dele** (`avisaTeamsIndividual` passa a ser por pessoa); o aviso de
  canal lista "Nome (tempo)" quando os tempos diferem e mantém o texto de sempre, byte a byte, quando são iguais.
- Resposta, só acrescentando: `porPessoa:true` (a tela detecta servidor desatualizado na janela do deploy) e
  `proprio:{ok, erro, segundos}` (o que foi lançado para quem pediu).
- Não mudou: `convitesCancelaDe` (#266, casa por `issue + inicio + pendente + comentario "Reunião: <título>" + não bot`, nunca por
  `segundos`), `respondeConvite`, `listarConvites`, `conviteProprio`, `sbInsertConvites`. Sem função serverless nova (12).

## Tela (`public/js/13-apontar.js`, `30-eventos-boot.js`, CSS)

- `rgLinhaHTML`/`rgListaHTML` (a linha deixa de estar duplicada), campo `[data-rg-t=ACC]` com `data-rg-auto` ("1" acompanha o
  tempo da reunião, "0" foi editado), `#rg-resumo` (pessoas, total e quantas diferem), `#rg-igualar`.
- **`rgSincroniza()` é a única função que acerta campos e resumo**: marcar, desmarcar, `#rg-todos`, `#rg-nenhum`, time salvo
  (`rgAplicaSelecao`), chip `[data-rg-chip]` e digitar o tempo da reunião chamam por ela. `rgColetaTempos()` lê os marcados e devolve
  `{itens:[{a,nome,seg}], erro}`; `rgTempoReuniao()` é o tempo da reunião válido ou `null`.
- Listeners novos (`input`, `change`, `focusout`, `keydown`) no fim do 13: digitar torna o campo manual; vazio ao sair volta ao tempo
  da reunião; Enter num campo de tempo não envia — leva ao próximo campo.
- `enviaReuniaoGrupo`: valida o tempo da reunião e o de cada pessoa **antes** de qualquer await (erro com o nome e foco no campo),
  **desliga o botão antes do `planGate`** (o duplo envio por Enter/clique durante a espera do plano mandava dois pedidos — o furo
  lateral do R345) e manda `pessoas[].segundos` sempre explícito. O otimista (`t.seg`, `registraExtraDia`) usa o **meu** tempo
  (`proprio.segundos`), não o da reunião. A mensagem diz o tempo registrado e, com tempos diferentes, a linha "Tempos: …". Servidor
  sem `porPessoa` + tempos diferentes = aviso e o otimista usa o geral. O 🗒 Histórico passou a receber `apontar-grupo`
  (`logAcao`, sem e-mail, sem `salvaCfg()`).
- CSS: `app.css` escopado em `#rg-pessoas` (a classe `.rg-pessoas` é usada por outras telas); `mobile.css` e `ipad.css` dentro dos blocos
  do grupo apontar (campo 16 px contra o zoom do iPhone, alvos de 36/44 px).

## Regras que ficam

1. O tempo de cada pessoa viaja em `pessoas[].segundos`; o `segundos` geral é o tempo da reunião e o fallback — tela nova que
   convide manda os dois.
2. A validação por pessoa acontece antes de qualquer escrita (400 com `pessoa`).
3. O otimista do organizador usa `proprio.segundos`, nunca o tempo geral.
4. O aviso do Teams e o push dizem o tempo da própria pessoa.
5. Times salvos e a última seleção guardam só pessoas.
6. `rgSincroniza()` é o único acertador do modal.
7. O `comentario` do convite não muda de formato (o 🚫 não aconteceu casa os convites por ele).
8. O botão de envio desliga antes de qualquer await; resposta ilegível ou 5xx é incerta — o botão fica desligado e a tela manda
   conferir antes de reenviar.

## Limites e não verificado

- Aba aberta com o JS anterior manda só o tempo geral (funciona como antes) até recarregar; na janela do deploy, JS novo com função
  antiga é detectado por `porPessoa` ausente.
- Não verificado: o fluxo real do Power Automate com texto diferente por pessoa (o POST já era um por pessoa; só o texto muda), o
  `clockworkDireto` real (depende de `CLOCKWORK_ESCRITA`, desligado) e o WebKit real.
- O servidor continua sem conferir o total do dia de cada convidado nem deduplicar convite repetido (R171, R367).
- Fica no roadmap: R365 (mesmo campo no 📝 da Agenda, no 📨 Convidar e nas 📞 Ligações), R366 (tempo pela presença do Teams) e
  R367 (lembrar por time salvo e conferir o dia).

## Revisão independente (1 defeito + 5 menores corrigidos)

O defeito: o ↺ igualar ficava escondido no iPad (o `display` do `ipad.css` vencia o `[hidden]`). Menores: o tempo da reunião vazio
passava a acusar todas as pessoas, o aviso de servidor desatualizado, o botão que ficava habilitado quando a resposta não podia ser
lida, o Enter que agora vai ao próximo campo e o `logAcao` sem `salvaCfg()`.

## Testes (contagens reais)

- `grupo-servidor-test` (`node --test`): 12/12 — 9 falham na `main`; os 3 de compatibilidade passam nos dois.
- `grupo-tempo-tela-test` (Playwright): 77/77 — na `main` aborta no 1º bloco (os campos não existem); 10 falhavam antes da revisão.
- `grupo-tempo-mobile-test` (Playwright, 390, 360, iPad em pé e paisagem): 33/33 — 2 falhavam antes da revisão.
- Regressões: `r286-tela-test` 38, `botlink-tela-test` 60, `agcancel-tela-test` 115, `agcancel-telas-test` 34,
  `revisao-agcancel-tela-test` 34, `agcancel-servidor-test` + `revisao-agcancel-test` 30, `enter-periodo-test` 14/16 (A8 e A9 também
  falham na `main`).
- Auditorias mobile 393/360 e iPad: `ofens` 0 no Apontar; pixel-diff a 1440 do Apontar sem o modal: só o relógio "Atualizado em".
