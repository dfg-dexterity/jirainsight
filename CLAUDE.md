# CLAUDE.md — Notas do projeto

Painel **"Dexterity Hub"** (antes "Insights de Uso (Jira + Clockwork)") da Dexterity IT.

- **🔔🚫📰🧟 Lote de quatro temas: lembrete das horas do dia + agendador na Vercel (R004) · estornar horas de reunião que não aconteceu (R363) · resumo do dia (R317) · fila de triagem dos tickets parados (R319) (2026-12-26, a pedido do usuário: "Faça agora os Id R004, R363, R317, R319"; planejado por um modelo e executado por outro; as quatro são sugestões de Jéssica Cavalheiro, GitHub #92, #266, #94 e #98/#99/#104; um plano por tema em `lote-gestor-plano/plano-*.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** triagem — o motivo mora no ticket do Jira (rótulo + comentário) e o "posto de lado" sai da conta e da cobrança dos parados · resumo — nomes no texto copiado, na DM e no canal dos gestores, nunca no canal do time · estorno — os da reunião já marcados, os outros da pessoa desmarcados. O resto seguiu a recomendação dos planos (dito ao usuário): lembrete desligado de fábrica, 17:30, abaixo de 6h; GitHub de reserva por uma semana; avisa só quem tem horas; resumo começa em "Só para mim", sem versão automática; encerrar em lote = gestor, admin ou gerente do projeto. Sem função serverless nova (12), sem SQL, nada novo na `cfg` além de `cfg.lembretes.fim`.
  **R004 — agendador:** o GitHub disparava 1 a 4 vezes por dia (deviam ser ~28) e metade morria nos 60 s. Agora `crons` no `vercel.json` (mesmos horários do workflow, em UTC), `maxDuration` 300 em `api/teams.js`, trava `cron_tique` (`api/_lib/tique.js`: `tiquePega`/`tiqueSolta`, 330 s, `hist` das últimas 60 rodadas com ms por fase e `morto:true`), cron reconhecido também pelo cabeçalho da Vercel (`reconheceCron`), `api/_lib/envio.js` (`semRespostaErro`/`semRespostaStatus`), `cartaoDoTique` (carimbo ANTES, 3 tentativas por dia em `teams_estado.cartoes`), `bloq_estado` com `falta`/`tent` por pessoa. **Lembrete:** `LEMB_TIPOS.fim` (hora 15:00–19:00, `limiarH` ∈ `'meta'`|1–10), `lembFimRoda`/`lembFimMsg`, marca `lbdia_.fim` `{em,n,ok,s,ms,al}` e `fimLido` (quem já passou do limite não é lido de novo); manual `?tipo=lembretes&qual=fim`.
  **R363:** `api/_lib/agendaHoras.js` (`aghClassifica`: certo · provável · dúvida · candidato), `POST /api/reunioes {agtrava:'lancadas'}` e `{aghoras:'ler'|'dispensar'}`, `POST /api/apontar {estornar:{uid, itens}}` e `{relancar:{uid,id}}`; linha `aghr_<accountId>` (cópias com `k` e `dia` próprios, 30 dias), `canc.av` e a hora da ocorrência no `canc`; tela `public/js/03c-agenda-horas.js` (prefixo `agh`), `#ib-agh` no 19 e a lápide do total do dia (`apEstornaLocal`, 13).
  **R317:** `api/_lib/resumoDia.js` (fonte ÚNICA de cálculo, texto, cartão, assinatura e envio; `rdgSemGestao` é a base do R267), `POST /api/config?resumodia=1 {acao:'previa'|'publicar'}`, marca `rdg_<dia>`; tela `public/js/20h-resumo-dia.js` (prefixo `rdg`, `rdgAbre({projetos,dia})`, `[data-rdg-abre]`, `navAcao('resumodia')`, URL `?rdg=1[&rdgp=][&rdgd=ant]`). `TEAMS_GESTORES_WEBHOOK_URL` não existe em produção: o destino nasce desabilitado.
  **R319:** `api/_lib/triagem.js` (formato v1 no cabeçalho), `GET /api/vencimentos?triagem=1[&dias][&projetos]`, `POST /api/transicao {triagem:{acao:'classificar'|'limpar'|'encerrar'|'conferir'}}`, `tg:{m,rev,vencida}` nas listas de abertos; vista `triagem` (aba do grupo 🚨 Alertas, `public/js/20i-triagem.js`, prefixo `trg`). A mudança de fluxo de **21/12/2026 01:31** alterou status e `updated` de ~1.500 tickets de uma vez: "parado há N dias" pelo `updated` ficou zerado, e `trgJqlSemMudanca` ignora esse dia (`TRG_IGNORA_PADRAO`/`TRIAGEM_IGNORA_DIAS`).
  **REGRAS que ficam:** (a) **nenhuma mensagem se repete**: marca antes do envio, só se tenta de novo o que com certeza não chegou, sem resposta = pode ter chegado (`envio.js`); (b) fase nova do cron roda dentro da trava do tique, mas continua marcando antes de enviar; GET sem `cron=1` nunca pode virar envio; link em mensagem do cron = `APP_URL`; a resposta do cron vai para o log PÚBLICO do GitHub: só contagens; (c) `gravaTeamsEstado` grava sobre leitura fresca — escritor novo do `teams_estado` usa a mesma função; (d) leitura de horas que falha, vem cortada ou vazia por 7 dias nunca vira 0 nem dispara aviso; (e) **o ÚNICO caminho que apaga worklog é `POST /api/apontar {estornar}`** — a própria pessoa, com a reunião em 🚫, cada um relido no Jira (autor, ticket, dia, minutos e hora vistos) e com a cópia gravada antes; nenhuma outra rota, tela, cron ou bot chama DELETE de worklog (substitui a regra (e) de 2026-12-13, "worklog nunca é apagado"); (f) o resumo só publica o que o servidor montou e assinou; nomes e títulos nunca no canal do time (`RDG_NOMES`); bloco que falhou = `null` e frase de falha, nunca 0; (g) motivo de triagem só por `trgEscreve`, só os 4 rótulos e o `triagem-revisar-<data>` entram ou saem (add/remove), comentário em AMS só com a categoria lida; "posto de lado" = `trgForaDaCobranca` nos dois lados; (h) lote: o que saiu só se confere, nunca se repete, e a confirmação é dentro do modal; encerrar nunca escolhe sozinho um status que não seja claramente de conclusão (PV = Ganha/Perdida, MKT = No ar).
  **Testes no repositório** (`tests/*.test.mjs`, dentro do `npm run check`, Node 20 e 22): 324 ao todo — `cron-tique` 28, `cron-envio` 24 e `lembrete-fim` 34 (R004), `agenda-horas` + `-estorno` + `-revisao` 64 (R363), `resumo-dia-puro` 46 e `-servidor` 25 (R317), `triagem` 47 (R319) e `roadmap-jira` 56. **De tela** (scratchpad `lote-gestor-plano/<tema>/`, cada pasta com `LEIA-ME.md`): `r004-tela` 60, `t3-tela` 104 e `t4-inbox` 40 (R363), `rdg-tela` 74 e `rdg-entrada` 37 (R317), `trg-tela` 142, `trg-encerrar` 52, `trg-selos` 21, `trg-mobile` 79 e `trg-revisao` 87 (R319). Regressões das outras entregas verdes; `enter-periodo` A8/A9 já falhavam na `main`.
  **Revisões independentes (tudo corrigido):** R004 — um destinatário de bloqueio que falhava fazia os OUTROS receberem a mesma mensagem a cada rodada (24 no dia, com o agendador novo) e a espera do lembrete segurava as outras fases; R363 — pelo Inbox a outra reunião igual do dia vinha marcada, relançar usava o ticket do aviso e não o da cópia, "Manter as horas" numa tela velha apagava a cópia e a lápide escondia hora relançada; R317 — nome no título do ticket chegava ao canal do time, horas de quem não é cobrado sumiam do total e cadastrar uma ausência não invalidava a prévia; R319 — o recém-classificado voltava à fila, encerrar não conferia a decisão de outra pessoa, a descrição só com os títulos do modelo ficava fora da consulta (achado da revisão automática do PR: agora lê todos os abertos com horas, teto de 1.000, e decide no código), "Nada a triar" com a lista cortada e o destino do encerramento caindo em "Perdida".
  **Não verificado:** o cron da Vercel (o 1º deploy é o teste; a documentação não diz se a query do `path` é repassada), DELETE de worklog em ticket Cancelado e a permissão por projeto, Teams/Power Automate, Clockwork, WebKit e iPad reais, a demora da fila com ~500 tickets e o fuso da conta de serviço na JQL. Nenhum push sai: as `VAPID_*` não existem na Vercel. **Limites conhecidos:** percentual do resumo não é limitado por pessoa (igual à Início); convites do dia novo de reunião remarcada não são cancelados; "encerrar em lote" é proteção de tela (a rota comum de status permite o mesmo, um a um); a base de abertos sem projeto lê 800 de ~2.800 (R404).
  **[Manual step]s:** JI-1037 (ligar o 🌙 lembrete e testar), JI-1038 (testar o estorno, inclusive com o ticket Cancelado), JI-1039 (permissão "Excluir os próprios registros de trabalho" nos projetos de reunião), JI-1040 (webhook do canal dos gestores), JI-1041 (testar o resumo e a regra de "sem gestão"), JI-1042 (1ª triagem real e quem tria). **Roadmap:** saem R004, R363, R317 e R319; entram R388–R404; atualizados R118, R008, R330, R332, R018, R021, R289, R311, R355, R201, R204, R362, R364, R288, R267, R257, R266, R318 e R320. **Notion a atualizar:** TI-14-015, 016, 007, 018 (lembrete e agendador), TI-14-010 (reuniões), TI-14-021 e 009 (resumo do dia, triagem), TI-14-026 (cockpit) + changelog do TI-14-001. Documento: `docs/lembrete-estorno-resumo-triagem-2026-12-26.md`.
- **🎫 Roadmap → Jira: transição escolhida pelo DESTINO + status Cancelado (R240, JI-529) (2026-12-25, a pedido do usuário; planejado por um modelo e executado por outro mais barato em 2 tarefas — T1 lib + testes, T2 textos e entrega —, plano em `roadmap-fluxo-plano/plano-fable.md` no scratchpad):** o fluxo do projeto `JI` mudou em **2026-12-22** — as transições globais 11/21/41 deixaram de existir (cada status tem as suas, com ids próprios) e nasceu o status **Cancelado** — e a `api/_lib/roadmapJira.js` ainda pedia os ids fixos (`RJ_TR`): `entregue` e `cancelar` pediam a 41 (erro — ou, de "Em Validação", "Devolver para ajustes"; o `cancelar` punha o rótulo `cancelado` ANTES e deixava a História "A fazer" com o rótulo), `transicao` pedia a 21 e `reabrir` a 11 (hoje "Iniciar"). **Decisões do usuário (todas as recomendadas):** entregue vai **direto para Concluído** ("Concluir sem validação") · **sem rótulo `cancelado`** no fluxo com o status (o rótulo só existe no caminho do fluxo antigo, posto depois da transição, e continua sendo reconhecido e tirado na reabertura) · testes **no repositório** · 2h na JI-529. **Como ficou:** `RJ_TR` saiu; **`rjEscolheTransicao(transicoes, destino)`** (pura; `andamento | concluir | cancelar | reabrir`) escolhe na lista do `GET /issue/{key}/transitions` **da própria História** — andamento = categoria `indeterminate` **com o nome** "Em andamento"/"Fazendo"/"In progress" (nunca "o único que sobrou": "Aguardando retorno" e "Em Validação" são da mesma categoria); concluir = categoria `done` sem "cancel" no nome; cancelar = categoria `done` com "cancel" no nome; reabrir = categoria `new` e, se o fluxo não tem essa volta (do Concluído só se sai para Em andamento, transição 81), o de andamento (`avisos.reabertaEmAndamento`; a `transicao` seguinte já está cumprida e ela não ganha `em-avaliacao`). **Sem transição = aviso, nunca erro** (`avisos.semTransicao` + `ids.semTransicao`; a ação não entra nas contagens, nada é escrito naquela História, as outras seguem e a resposta continua ok — exceção: `criar` de item `fazendo` cria e conta a História, o aviso é só da ida para em andamento; reabertura sem transição **ou com erro** faz o resto do plano daquela História esperar). **Cancelar:** status Cancelado com o "Motivo do cancelamento" (`RJ_CAMPO_MOTIVO` = `customfield_11694`, em ADF, só se a tela da transição o lista; 400 → repete sem o campo, `avisos.semMotivo`); a resolução "Won't Do" é da pós-função do fluxo. **`rjPlano`:** cancelada = rótulo `cancelado` **ou** `status done` + nome com "cancel"; a ação `reabrir` leva `rotulo: true|false`; `transicao` leva `para:'andamento'` (o destino, não um id); **as saídas (`entregue`/`cancelar`) vão PRIMEIRO no plano** (só existem na rodada do deploy) e a que não couber no orçamento é adiada sozinha, sem segurar o resto. **O app manda:** quem cancela no Jira um item que continua no array vê a História reabrir na rodada seguinte — para cancelar, tire o item do array. **Armadilhas:** (1) **cada ação cabe em no máximo 6 chamadas ao Jira** (`RJ_PIOR_CHAMADAS × 8 s ≤ 55 s`; com 7 a ação NUNCA começaria) — o GET das transições entrou na conta, por isso o fallback de resolução do `entregue` caiu para 2 nomes ("Done", "Itens concluídos") e `RJ_PIOR_CHAMADAS` é exportada e conferida por teste; (2) "reabrir = categoria `new`" não basta — do Concluído não há volta para "A fazer"; (3) a categoria sozinha não identifica "em andamento" (o primeiro desenho pegava "o único `indeterminate`" e iria para "Aguardando retorno" se a "Iniciar" sumisse); (4) no fluxo antigo, se o PUT do rótulo falhar depois da transição, a História fica concluída sem rótulo (vira erro da rodada, 502 — preço de pôr o rótulo depois); (5) a tela de edição do JI **não tem o campo Resolução** (`editmeta` lido em 2026-12-25), então o `PUT resolution:null` do `reabrir` deve ser recusado e virar `avisos.semLimparResolucao`: limpar depende da pós-função de "Reativar"/"Reabrir" no fluxo; tirar o rótulo ao reabrir também é melhor esforço (`avisos.semTirarRotulo`, sai na rodada seguinte). **Testes (agora no repositório):** `tests/roadmap-jira.test.mjs` + `tests/jira-falso.mjs` (Jira falso por HTTP com os fluxos NOVO, ANTIGO e SEM_SAIDA; `npm test`, dentro do `npm run check`) — **56 casos** (36 dos 41 primeiros falhavam no código antigo; 3 da revisão de quem orquestra e 5 da revisão independente falhavam antes da correção): a escolha com as listas reais dos dois fluxos, entregue, cancelar (rótulo só depois; motivo recusado; sem transição), em andamento, criar + fazendo, reabrir (3 variantes + sem transição), orçamento (chamadas reais ≤ declaradas; saída adiada sozinha), falhas HTTP no meio de `reabrir`/`cancelar` e o **handler real** de `api/teams.js` com `dry=1` (contagens do plano e só a busca no registro do falso). **Não conferido no Jira real:** nenhuma ESCRITA do código novo (as transições foram só LIDAS pelo conector em 2026-12-25, em JI-1014, JI-865, JI-450/JI-350, JI-145 e — por não haver História do JI nesses status — DD-162 "Em Validação" e COP-1136 "Aguardando retorno"); o envio do motivo em ADF e a limpeza da resolução ao reativar só rodaram no falso. As transições 11 → 51 foram feitas à mão pelo conector na JI-529 e na JI-1017: o fluxo gravou a resolução sozinho. **Visto em produção com o código antigo** (deploy do #282, 2026-12-25): os 5 `entregue` (R295, R307, R329, R334, R350) ficaram para a 2ª chamada, por virem no fim do plano, e todos deram HTTP 400 — as Histórias ficaram Em andamento. As que ninguém fechar à mão só saem com um disparo manual (`dry=0`, `antes=3d6c9e9`) depois deste deploy, porque `saidas` só vale no deploy que tirou o item (JI-1024). **O que fica:** as duas canceladas de antes (JI-350/R123 e JI-334/R026) seguem Concluído + rótulo (R376 as leva para Cancelado) · o id sem transição ainda não aparece no log da CI nem no aviso do Teams (R377; o workflow não foi mexido) · o disparo manual do workflow com `dry=1` só exercita o código novo depois do deploy. Detalhe em `docs/roadmap-jira-2026-12-02.md` ("Transições por destino").
- **⚡🤖📋⏳ Lote de cinco temas: leituras do servidor em paralelo (R295) · menos trabalho no aparelho (R350) · botões do bot no chat, DESLIGADOS (R334) · histórico do plano e resposta ao gestor (R307) · resumo de sexta com tendência e IA (R329) (2026-12-25, a pedido do usuário em 2026-12-24: cinco itens planejados por um modelo e executados por outro — dois deles, R074 e R103, já estavam entregues e viraram os desdobramentos R307 e R329; um plano por tema em `lote-perf-bot-plano/plano-*.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** R295 **D1** ritmo moderado · **D2** recorte por projeto no Portal E na Rentabilidade · R334 Power Automate, sem Azure, atrás de duas chaves · R307 **D1** Teams + push só para quem decidiu (push sem o texto) e, no app, junto do plano, em 💬 Respostas recentes e no histórico · **D2** dois botões ("Enviar resposta" e, no devolvido, "Responder e reenviar o plano") · R329 **D1** a IA recebe só o que a mensagem já mostra, menos o nome · **D2** o TIME liga o parágrafo (nasce desligado) e cada pessoa pode desligar o seu · R350 sem decisão. Sem função serverless nova (12) e sem SQL.
  **R295:** `api/_lib/rede.js` (peça comum: `pedeJson` com prazo e 429/503+`Retry-After` refeitos até 2×, `orcamento`, `emParalelo`, `fila`, `emVoo`, `erroHttp` = prazo 504 · limite 503 · rede 502 com `{erro, codigo}`); Clockwork até 3 páginas por vez na mesma ordem e o Jira enriquecendo enquanto chegam (`util.js`); `cacheOuCalcula`/`ctlDaRota` (`marcas.js`: pedidos iguais em voo dividem a leitura, `nocache` nunca pega carona, `cacheGrava` não sobrescreve entrada mais nova); `GET /api/tempo?…&proj=A,B`; atividade em fatias de dias (a mais recente por último); Analytics e Portal em paralelo; `portal.html` mostra aviso e "—" quando a leitura falha; `rpGaranteReal` (17b) pede `&proj=`. Variáveis opcionais (freio): `CLOCKWORK_PARALELO` 3 · `CLOCKWORK_PAGINA` 10000 · `CLOCKWORK_PRAZO_MS` 60000 · `JIRA_PARALELO` 6 · `JIRA_PARALELO_TOTAL` vazio · `JIRA_PRAZO_MS` 25000 · `ATIVIDADE_FATIA_DIAS` 1 (0 = como antes) · `ATIVIDADE_PARALELO` 4 · `TEMPO_ORCAMENTO_MS` 270000 · `ROTA_ORCAMENTO_MS` 50000 · `HORAS_RECORTE` 1 (0 desliga).
  **R350:** `12b` guarda a lista 🌐 e o texto normalizado enquanto a base é a mesma; a dica `[data-tip]` não é recriada a cada movimento (`tipSegue`, 01 e 30); o `sw.js` lê a cópia só até 2 MB (`dadosCorpoAteOTeto`; `VERSAO` `ji-pwa-v5` e `DADOS` `ji-dados-v2` não mudaram).
  **R334 (entra DESLIGADO):** só com `TEAMS_BOT_SUBMIT=1` E `"botoes":"chat"` mandado pelo fluxo; sem as duas os cartões saem byte a byte como antes. `api/_lib/botClique.js` (tabela de estados no cabeçalho), token com `via:'chat'` (`botLink.js`), núcleo comum `botLinkNucleo` e rota `POST /api/teams {botclique:{usuario, dados, diag?}}` com o `TEAMS_BOT_SECRET`; "✓ Confirmar agora" das horas e "Conferir e confirmar" do relato continuam abrindo o app. **Sem NOVIDADE de propósito** (o workflow marca o time todo): o texto pronto está no documento, para depois do teste.
  **R307:** o histórico já era gravado desde 2026-08-10 em `jirainsight_plan_hist` e nenhuma tela o mostrava. `POST /api/config?plan=1 {acao:'historico', accountId?, semana?}` (o próprio; o de outra pessoa só gestor; sem e-mail nem `snapshot`) e `{acao:'responder', chave, texto, rid}` (só o dono, só a decisão atual, 5 por decisão, 800 caracteres, linha `acao:'resposta'` que nunca altera o plano); `meu` ganhou `respostas`/`ultimaResposta`, `pendencias` ganhou `conversa`/`respostas`, e `enviar`/`retirar`/`reabrir`/`decidir` devolvem `hist:false` quando o registro falha. Tela `public/js/04b-plano-historico.js` (prefixo `mph`) com ganchos no 04, 19 e 29 (`?v=minhasemana&mpa=aprovacoes`).
  **R329:** `mtpTendencia` (4 semanas, das marcas `lbdia_`), `mtpIaFatos`, `mtpIaValida` e `mtpResumoMsg` em `api/_lib/meuTempo.js`; a onda de IA (`lembretes.js`, `LEMB_IA`: 8 juntas, 8 s cada, teto 12 s) roda ANTES da marca e só no tempo que sobra do envio de todos; a marca `lbdia_<dia>.resumo.p[acc]` ganhou `s,ms,pct,ia?,iaf?`; `cfg.lembretes.resumo.ia` (só `true` liga), `prefs.resumo.ia` (`false` desliga), `?lemb=1 {acao:'hist'}`; caixas `#cf-lemb-resumo-ia` e `[data-lmb-ia]` (31c) e cartão `#mtp-res` (09b, só a própria pessoa e só com o resumo do time ligado). O push não muda; nenhuma variável nova (`ANTHROPIC_API_KEY`).
  **REGRAS que ficam:** (a) leitura nova do Jira/Clockwork no servidor = `pedeJson`, nunca `fetch` solto; rota pesada = `cacheOuCalcula` + `ctlDaRota` + `erroHttp`; (b) falha nunca vira "sem dados" nem entra no cache; o JSON de sucesso não muda; (c) recorte por projeto só com a rede de segurança por `worklogDate`; variável de ambiente lida na hora da chamada; promessa disparada fora do `emParalelo` leva `.catch` na criação; (d) no `sw.js`, nunca `await` no `cancel()` de um ramo clonado, `clone()` síncrono antes de a página ler e só grava depois do fim do corpo; lista guardada da busca só vale com a mesma base; (e) bot: quem clicou vem SÓ do `usuario` que o fluxo monta, token de chat não vale no navegador nem o contrário, dono conferido antes de qualquer escrita, um pedido vira UM ticket, POST do `api/teams.js` com corpo ilegível = 400 e GET nunca muda nada; (f) dado de fora em ATRIBUTO = `escA`, nunca `esc` (o `esc()` não escapa aspas); (g) plano: `rid` do navegador reusado na nova tentativa, reenvio nunca adota base nova sozinho, leitura que falha = campo ausente (nunca 0); (h) confirmação de ação sem volta em tela nova = dentro do modal (`window.confirm` pode ser bloqueado na aba do Teams); (i) a IA só redige: o que vai a ela é montado SÓ em `mtpIaFatos` (campo novo = decisão de privacidade), número que não bate reprova, parágrafo guardado só vale com a mesma `iaf`, e ela nunca atrasa além do teto, impede ou duplica o envio.
  **Testes** (scratchpad `lote-perf-bot-plano/r295|r350|r334|r307|r329/`; contagens REAIS, entre parênteses as que falham no código anterior): R295 `rede` 31 (4 + 18 pulados), `horas` 31 (15), `rotas` 31 (18), `atividade` 37 (8), `analytics-portal` 43 (9), `apoio` 6 + 1 pulado, `portal-aviso-tela` 33 (20), `rentab-proj-tela` 18 (6), `revisao/correcoes` 31 (22 antes da revisão), regressão de 483 igual à `main` com as 4 falhas de lá (`botrelato-test` 6–8, `srs-servidor-test` 5) · R350 `busca` 63 (7), `dica` 58 (5), `sw-copia` 21 (4), `sw-real` 18 (2) · R334 `t1-cartoes` 24 (14), `t2-clique` 35 (34), `revisao` 23 (22), `paridade` 159 respostas idênticas · R307 `servidor` 57 (51), `tela` 99, `gestor-tela` 26, `mobile` 30 (os três abortam na `main`), `revisao/cor-servidor` 15 (11) e `cor-tela` 64 (42) antes da revisão, `r074` 28 + 34 iguais · R329 `puro` 84 (79), `servidor` 43 (39), `e2e` 12 (10), `lemb-tela` 48 (15), `meutempo-tela` 46 (12), `revisao/rev` 28 (22) e `valida` 70 (33) antes da revisão. Auditorias mobile/iPad `ofens` 0 em `inbox`, `minhasemana`, `config` e `meutempo`.
  **Revisões independentes (tudo corrigido):** R295 — ticket atualizado durante a leitura sumia da atividade, leitura antiga sobrescrevia o ↻, resposta 200 do Clockwork que não é lista virava "fim da leitura" (horas incompletas em silêncio), enriquecimento truncado calado; R334 — JSON quebrado em POST caía no ranking do time, "✕ Desistir" vencido mandava pedir de novo com o pedido ainda pendente, reivindicação com resposta perdida ficava presa (agora vira erro em 90 s, também no `/bot.html`); R307 — nome do gestor no `placeholder` com `esc` (segurança), reenvio passava por cima de uma devolução nova, `rid` só conferido depois do `mudou`, datas em UTC no Inbox e no Meu Planejamento; R329 — parágrafo antigo reusado com fatos novos, direção trocada em semana com feriado, texto de sexta reusado na recuperação de segunda; R350 — nenhum defeito. **Os commits de correção também foram revisados** (1 defeito + menores, corrigidos): Enter segurado confirmava o reenvio do plano sozinho (`keydown` com `repeat` barrado e `e.detail>1` não confirma), emoji composto se partia no texto gravado, e a validação da IA recusava "Parabéns, você…" e nomes de ferramenta (`revisao-final/`: `tela` 8, `fix-tela` 8, `fix-puro` 4).
  **Não verificado:** limites, demora e `worklogDate` reais do Jira/Clockwork e se a Vercel junta pedidos na mesma instância; WebKit/iPad reais; Teams e Power Automate reais (o roteiro e as expressões do documento nunca rodaram num fluxo); Supabase e push reais; a IA real (a `ANTHROPIC_API_KEY` existe na Vercel, em Production e Preview — conferido pelo nome, o valor não foi lido). **Limites conhecidos:** planos da Rentabilidade de projetos diferentes com a mesma janela não dividem mais o cache do servidor (R285); ticket recém-movido de projeto pode ficar fora do recorte até o índice atualizar; afirmação da IA sem número que contradiga os fatos escapa da validação; com mais de ~30 pessoas a IA pode não ser tentada (R332); `estado.inbox.planos` não é zerado na troca de identidade; conta de serviço com fuso a oeste de SP pode perder da atividade, de madrugada, um ticket atualizado durante a leitura.
  **[Manual step]s:** JI-1018 (acompanhar os registros da Vercel — 429/503/504 — por 3 dias) e JI-1019 (conferir o recorte por projeto com dados reais) (R295); JI-1020 (conferir no iPad/iPhone real) (R350); JI-1021 (ajustar o fluxo do Power Automate, criar `TEAMS_BOT_SUBMIT=1` e testar, depois do JI-870; então pedir a novidade) (R334); JI-1022 (testar a resposta ao gestor) (R307); JI-1023 (ligar o resumo do time — JI-860, já aberto — e a caixa ✨ e conferir a 1ª sexta) (R329). **Roadmap:** saem R295, R350, R334, R307 e R329; entram R378 (bot no Azure), R379 (horas recortadas na origem), R380 (cópia offline em fluxo), R381–R384 (versões do plano, conversa, devoluções, respostas no Inbox do gestor) e R385–R387 (títulos no parágrafo, tendência maior, resumo pelo bot); reescritos R285, R297, R344, R207, R348, R338, R374, R204, R257 e R332. **Jira:** Histórias JI-800 (R295), JI-929 (R350), JI-882 (R334), JI-802 (R307) e JI-865 (R329). **O fluxo do projeto JI mudou em 2026-12-22** (11 "Iniciar" → Em andamento · 21 "Enviar para validação" · 51 "Concluir sem validação" → Concluído · 101 "Cancelar" → Cancelado): os ids 21/41 citados nas seções antigas deste arquivo e o `RJ_TR` do `api/_lib/roadmapJira.js` estão desatualizados (a correção é uma tarefa à parte). **Notion a atualizar:** TI-14-016 (integrações e plataforma), TI-14-018 (bot), TI-14-011 (planejamento), TI-14-012 (⏳ Meu tempo), TI-14-015 (configuração), TI-14-022 (Portal do cliente) + changelog do TI-14-001. Documento: `docs/lote-desempenho-plano-resumo-bot-2026-12-25.md`.
- **🪪 Aviso de novidades de outro app da Dexterity sem copiar o `CRON_SECRET` (2026-12-25, a pedido do usuário: a Configuração TRM — repositório `sapimg` — passou a publicar as novidades dela no canal Avisos Gerais pelo `POST /api/teams {aviso}`, e o valor do `CRON_SECRET` não pôde ser recuperado: a Vercel e o GitHub não mostram segredo salvo; correção pequena feita direto, com revisão independente):** o workflow do outro repositório se identifica pelo **token OIDC que o GitHub Actions assina para a execução** (`permissions: id-token: write`, destino `dexterity-hub-avisos`). **`api/_lib/githubOidc.js` = fonte ÚNICA** (formato no cabeçalho; deps trocáveis em `GH_OIDC_DEPS`): `ghOidcValida(token)` confere RS256 pelo JWKS do GitHub (cache 6 h; kid desconhecido relê no máximo 1×/min), `iss`, `aud`, `exp`/`nbf`, `repository` na lista (`AVISOS_OIDC_REPOS`, padrão `dfg-dexterity/sapimg`; `nenhum` desliga), `repository_owner_id` (`AVISOS_OIDC_DONO_ID`), `ref = refs/heads/main`, `event_name` ∈ push · workflow_dispatch e `job_workflow_ref` = `<dono>/<repo>/.github/workflows/novidades-teams.yml@refs/heads/main` (só o workflow de novidades, não qualquer workflow do repositório); claims têm de ser texto (`exp` número). No `api/teams.js`, o gate do `CRON_SECRET` ganhou UMA exceção: `POST` com `aviso` objeto + Bearer com cara de JWT que passa no `ghOidcValida` → o pedido é respondido DENTRO do gate por `publicaAviso(res, av, {dry, webhook, deFora:true})` (a mesma função do caminho com o segredo), então não desce para nenhum outro ramo; com `deFora` a prévia `dry` devolve só a contagem, nunca o cartão (que traz nome e e-mail de quem seria marcado). 401 leva `motivo` só quando o token É do GitHub (`assinado`) ou quando o Hub não conseguiu ler as chaves do GitHub (`sem-chaves`), para o dono do workflow saber o que ajustar sem dar pista a estranhos. Chaves do GitHub: uma leitura em voo por vez, cópia antiga quando a releitura falha, falha a frio não repetida por 15 s. **REGRAS que ficam:** (a) outro app que queira avisar = uma entrada em `AVISOS_OIDC_REPOS` (variável na Vercel), nunca copiar o `CRON_SECRET`; (b) a identidade do GitHub **nunca** abre outra rota do `api/teams.js` — rota nova continua atrás do `CRON_SECRET` — e o app que avisa usa o arquivo `.github/workflows/novidades-teams.yml`; (c) conferência de token do GitHub só por `ghOidcValida`. **Testes** (fora do repo, scratchpad `avisos-oidc/hub-test.mjs`, `WT=<repo> node --test`, handler REAL + JWKS falso; contagem REAL): 23 (13 da lib, 10 do handler — na `main` o arquivo nem carrega: a lib não existe). **Revisão independente (mesmo dia, sem brecha achada; 5 endurecimentos aplicados, 7 dos 23 testes falham antes deles):** a prévia pela identidade devolvia o cartão com nomes e e-mails; qualquer workflow da main do repositório permitido entrava (agora só o de novidades); falha ao ler as chaves do GitHub virava 401 mudo e era repetida a cada pedido; claims em lista eram convertidas em texto; a garantia de "não abre outra rota" dependia da ordem dos ramos. **Não aplicado:** limitar o `link` do cartão a hosts conhecidos e amarrar o token ao corpo (o mesmo token vale ~5 min para mais de um aviso do mesmo workflow). **Roadmap:** nada entra nem sai. **Não verificado antes do merge:** um token REAL do GitHub (só dá para testar em produção: a 1ª execução do workflow do `sapimg` é o teste; recusa = 401 com o motivo no log).
- **🪟 Dexterity Hub como app do Microsoft Teams (2026-12-22, a pedido do usuário; planejado por um modelo e executado por outro mais barato, plano em `teams-plano/plano-fable.md` no scratchpad):** o que faltava para o Hub virar aba do Teams — a Microsoft recusa o authorize dentro de iframe (o "Entrar com a Microsoft" navegava o iframe), só `portal.html`/`bot.html` tinham CSP e o service worker guardaria qualquer navegação como a página inicial. **Decisões:** três abas pessoais (Início, Hoje, Apontar) · **código pronto para o Teams com `ENTRA_LOGIN` ainda desligado** (no Teams a pessoa informa e-mail + token uma vez na aba; o armazenamento do Teams é separado do navegador) · CSP libera Teams, Outlook e app Microsoft 365 · SSO silencioso fica para depois. **Login no Teams:** `?teams=1` → o `<head>` grava `sessionStorage jirainsight_teams`; o `lgEntrar` (13c) grava o `lg_ida` de sempre e, no Teams, chama `lgEntrarTeams` → `authentication.authenticate` abre `/teams/entrar.html?state&nonce&cc` (`public/teams/entrar.js`; o authorize vem SEMPRE de `?auth=cfg`); a volta chega em `/#code&state`, o `<head>` vê a marca `jirainsight_teams_popup` (30 min, uso único), limpa a URL e manda à `/teams/entrar.html`, que devolve **só {code,state}**; a aba grava `lg_volta` e usa o mesmo `lgVolta`. **Regras que ficam:** (a) o verifier nunca sai da aba que abriu a janela; (b) SDK (`public/teams/teams-js.min.js` = `@microsoft/teams-js` 2.60.0, copiado sem mudança) só carrega dentro do Teams; (c) nada do Teams em `public/js/` novo (o gate exige 1:1 com o `index.html`) — vai em `public/teams/`; (d) o `sw.js` ignora `/teams/`; (e) CSP em `vercel.json` com DUAS regras (`/` e `/:caminho(…)`, fora `portal.html` e `bot.html`, que seguem como eram). **Pacote:** `teams/` (manifesto v1.24, `color.png` = `icon-192`, `outline.png` branco, `dexterity-hub-teams.zip` commitado) e `scripts/gera-teams.mjs` (zip determinístico; `--icones`; `APP_URL` + `--saida` para testar outro endereço; `--check` no `npm run check`). **Testes** (scratchpad `teams-plano/hub/`, `WT=<repo> node teams-hub-test.mjs`, Microsoft e SDK falsos): 56/56 (A–L = 52); no código anterior passam 10 e falham 15 (A–L: 8 × 14; o que passa lá é a regressão — login fora do Teams, `portal`/`bot`, e-mail + token). **[Manual step]:** enviar o zip no Teams admin center e fixar o app (passo a passo em `docs/teams-app-2026-12-22.md`); ligar o login Microsoft (registrar `https://jirainsight.vercel.app/` no Entra e criar `ENTRA_LOGIN=1`) é opcional. **Não verificado:** Teams real (web, desktop, celular), `window.opener` na janela depois da ida à Microsoft, `confirm()` dentro do iframe, cabeçalhos na Vercel. **Revisão independente (mesmo dia, 1 defeito de segurança + 2 menores corrigidos):** (1) outro app do Teams podia abrir a nossa janela de login (basta pôr o domínio nos `validDomains` dele) e o Teams entrega o resultado a quem abriu — agora a janela pergunta ao Teams qual app a abriu (`app.getContext().app.appId`) na ida e na volta e só segue com o id do manifesto ou um id de `TEAMS_APP_IDS` (vírgula; devolvido em `GET /api/config?auth=cfg` como `teamsApps`, para o id do catálogo da empresa, que o Teams pode informar no lugar do do manifesto); sem id no contexto (alguns celulares) segue; outro app = `notifyFailure('app')` e a aba diz "não reconheceu este app"; (2) o pedido do login no Teams fica em memória na aba e só vira `lg_ida` na volta — as abas Início/Hoje/Apontar dividem o sessionStorage e uma segunda tentativa noutra aba trocava o state; (3) `gera-teams.mjs` com `import * as zlib` (a reserva do CRC só roda assim no Node < 20.15). `teams-hub-test` 67/67 (blocos Q e R novos; no commit anterior falham 6). **Regra que fica:** a janela `/teams/entrar.html` nunca entrega resultado sem conferir o app; publicar o app no catálogo da empresa pode exigir o id do catálogo em `TEAMS_APP_IDS` (o teste do [Manual step] mostra).
- **🧩 Tarefa vira sub-tarefa de outra tarefa num gesto só + ✕ tirar do épico (GitHub #276, JI-972, R157) (2026-12-17, a pedido do usuário: issue aberto pelo 🐞 Reportar na tela 📥 Inbox › 🚧 Pendências e bloqueios — #276 por Diego Gozer, "no Jira padrão eu não consigo atribuir uma tarefa a outra tarefa, é necessário que ela seja modificada para sub-tarefa e assim vinculada, preciso que esse processo seja feito de forma automática quando eu desejo fazer isso"; planejado por um modelo e executado por outro (Opus) em 3 tarefas — T1 servidor, T2 tela, T3 entrega —, plano em `subtarefa-plano/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1a** converter + "✕ tirar do épico" (o caminho de volta = R369) · **D2a** o app escolhe o tipo de sub-tarefa (Bug/defeito → o tipo com "bug"/"defeito" no nome; senão "Subtarefa"/"Sub-task"; senão o 1º) e mostra, com seletor quando há mais de um (COP: "Subtarefa" 10010 e "Bug - Sub Tarefa" 11214) · **D3a** tarefa com sub-tarefas = bloqueia e lista as chaves (levar junto = R370) · **D4a** recusa do Jira = texto do Jira em português + "↗ Abrir no Jira", nada muda (plano B pelo 🔗 Transferir = R371). **Conferido no Jira real com JI-973 (pai) e JI-974 (filho, no épico JI-307), pelo conector, como o Diego:** `PUT /issue {fields:{parent:null}}` tira do épico (a 2ª forma `update.parent set none` fica só de reserva); em *company-managed* a edição do tipo é recusada e o caminho é o **Mover** (`bulk-move`, `destProjectChanged:false`): mesma chave e id, comentário, responsável e status mantidos ("A fazer" existe no fluxo da sub-tarefa), saiu do épico; o Mover descarta os contadores, a "Classificação" (`customfield_10019`, posição no backlog) e o "Link Epic"; ticket com sub-tarefas = `SOURCE_HAS_SUBTASKS`; o tipo vai pelo ID (no JI o nome local é "Subtarefa", não "Sub-task"). **Contrato** (sub-rota do `POST /api/transicao`, sem função nova — 12; fonte ÚNICA `api/_lib/subtarefa.js`, formato v1 no cabeçalho, deps `ST_DEPS={fetch,espera,agora}`, tudo com o token da PESSOA): `{subtarefa:{acao:'conferir', pai[, tipoId]}, issue}` → `{ok, acao, pode, bloqueios:[{codigo,msg[,chaves]}], avisos, tipos:[{id,nome,ic,sugerido}], tipo, status:{de,para,muda}, de, para}` | `{ok:false, codigo, erro}` (leitura que falhou, nunca "pode"); `{acao:'converter'}` → `{ok, feito[, ja], issue, pai, tipo, status}` | `{ok, pendente, taskId}` | `{ok:false, codigo, erro[, bloqueios]}`; `{acao:'andamento', pai, taskId}` → as mesmas três; pai inválido/= o próprio, ação desconhecida, `tipoId`/`taskId` fora do formato = 400. Bloqueios `si-mesmo` · `ja-filho` (= `feito+ja` sem escrever) · `ja-sub` · `nivel-alvo` · `tem-filhos` · `pai-sub` · `pai-nivel` · `outro-projeto` · `sem-tipo` · `tipo-invalido` (no `converter` = `codigo:'bloqueado'` e ZERO escrita); avisos `pai-concluido` · `sai-do-epico` · `status-muda` · `campos`. Status atual que não existe no fluxo da sub-tarefa → o 1º de mesma categoria, mapeado explícito (`targetStatus`). Mover = `POST /rest/api/3/bulk/issues/move` (chave `"<PROJ>,<idTipoSub>,<CHAVE-DO-PAI>"`, um ticket por pedido, `sendBulkNotification:false`; 500 ou 400 citando classificação → 2ª tentativa com `inferClassificationDefaults:false`, JRACLOUD-98210); fila `GET /rest/api/3/bulk/queue/{taskId}` dentro do pedido até 20 s (`ST_ORCAMENTO_MS`), status desconhecido = em andamento; códigos `permissao` (cita "Mover itens" e a global "Fazer alterações em massa") · `sem-api` · `recusa` · `jira-fora` · `rede` · `nao-confirmado` · `token`; `converter` que submete roda em `comMarca`. "Tirar do épico" = `{epico:true, semPai:true, issues}` (`stSemPai`; resposta `paiKey:''`, `semPai:true`); sem `semPai` o ramo épico não mudou. **Tela** (`public/js/13b-apontar-pai.js`, o painel único — vale no ⏱ Apontar, 🛠 Gestão, ficha 🔍 aberta de qualquer tela, inclusive pelo `🔍` da 🚧 Pendências, e 📆 Hoje): ticket de nível 0 ganha as abas `[data-aph-modo="epico"|"sub"]` (Épico · ↳ Sub-tarefa de…; `_aphModo[k]` só em memória; `aphNivelLista(t, modo)` pede `nivel=0` no modo sub); escolher NUNCA grava: abre o cartão `.aph-conf` (`aphConvAbre` → `conferir`; "o que muda": tipo com `<select data-aph-conv-tipo>` só com > 1 tipo, pai, status se muda, "a chave, os comentários, anexos, vínculos e apontamentos continuam", avisos; bloqueio em `.aph-conf-bloq` com as chaves `[data-aph-ver]` e sem confirmar); `[data-aph-conv-ok]` → `aphConvExecuta` (trava SÍNCRONA por ticket `_aphConv[k].emVoo`, antes de qualquer await) → `converter` → `pendente` = `andamento` a cada 2 s até 90 s (`APH_CONV_POLL_MS`/`APH_CONV_MAX_MS`), depois "Não repita" + `[data-aph-conv-conferir]`; resposta ilegível/5xx/rede DEPOIS de enviar = **incerto** (o confirmar não volta; o "↻ Conferir no Jira" com `taskId` consulta `andamento` e sem ele usa `conferir` — só leitura, nunca outro Mover); `rede`/`jira-fora`/`nao-confirmado` (`APH_CONV_DUVIDA`) no `converter` ou no `andamento` também são **incerto** — fechar/reabrir o painel e trocar de aba não o largam; só sai pelo "Fechar", que aparece depois de um conferir que prova o estado final, ou pelo sucesso; estado no módulo (`_aphConv`, com `a` = o accountId de quem pediu): painel fechado no meio = a consulta continua e o resultado sai por toast; identidade trocada (aqui ou noutra aba) = a conversão da outra pessoa sai (`aphConvZera`, chamado pelo `idTrocou` do 13) e resposta atrasada é ignorada; sucesso — em segundo plano ou com o cartão à vista — não redesenha o ⏱ Apontar por baixo de quem digita noutra linha (`apEditando` medido sem o próprio painel; a ficha aberta repinta só o 🧩). Sucesso = `aphDepoisDeVincular([k], P, info, {conv})` (tipo/nível/ícone/status em todas as fontes e no `_aphVinculos`, reaplicado pelo `aphReaplica`) + `logAcao({acao:'subtarefa'}, false)` + UMA `salvaCfg()`. Caminho natural: na aba Épico, a recusa `hierarquia` de "outra chave" ganha `[data-aph-conv-oferta]` "↳ Transformar em sub-tarefa de P". `[data-aph-tira]` "✕ tirar de E": 1º clique arma (4 s), 2º grava → `aphDepoisDeVincular([k], '', null)` (sem nó vazio) + `logAcao({acao:'epico-tirar'}, false)` + UMA `salvaCfg()`. CSS `.aph-modos`, `.aph-conf*`, `.aph-tira` no `app.css`; alvos de 44 px e select de 16 px no bloco apontar do `mobile.css` e do `ipad.css`. **REGRAS que ficam:** (a) conversão = `stConverte` e o sucesso só existe pela RELEITURA do ticket (é sub-tarefa E `parent.key === pai`), nunca pelo status da fila; (b) `precisaToken` nunca depois de o Mover ser aceito (401 depois = `pendente`) nem depois de um POST do Mover de resultado incerto (5xx na 1ª tentativa → recusa da 2ª, 401 inclusive, = `nao-confirmado`); (c) o corpo do Mover só em `stMontaPayload` (o formato não pôde ser conferido na documentação — o que mudar muda ali); (d) tela nova com 🧩 reusa o painel (`[data-aph-host]`/`[data-aph-pai]`), nunca chama a rota direto; (e) mudança de tipo/nível em memória só por `aphDepoisDeVincular(…, {conv})`; (f) escolher nunca grava e o que já saiu só se confere, nunca se repete. **Testes** (scratchpad `subtarefa-plano/`; contagens REAIS): `subtarefa-servidor-test` 27 (`node --test`, handler real + Jira falso com estado e fila do Mover; 26 falham na `main`, o 27º é a guarda do ramo épico sem `semPai`) · `subtarefa-tela-test` 99 (Playwright, blocos A–L, `WT=<repo> bash ../grupo-tempo-plano/roda.sh 8813 …subtarefa-tela-test.mjs …servidor-subtarefa.mjs`; na `main` aborta no bloco A); regressões `plan80-tela` 26, `grupo-tempo-tela` 77, `bloq-tela` 40, `enter-periodo` 16, `bloq-servidor` 36, `agcancel-servidor` 19 + `revisao-agcancel` 11 e `plan80-servidor` 13 iguais à `main`; auditorias mobile 393/360 e iPad (820×1180, iPad Pro 11) do ⏱ Apontar com `ofens` 0. **Roadmap:** R157 sai (entregue); novos R369 (promover sub-tarefa a tarefa), R370 (levar as sub-tarefas junto e converter vários de uma vez), R371 (sub-tarefa de tarefa de outro projeto e plano B pelo 🔗 Transferir); R323 (sugestão de Diego Gozer, GitHub #214) relido e reescrito com o desdobramento — o "＋ nova sub-tarefa" no mesmo painel 🧩 (o R372 que a entrega tinha criado duplicava o R323 e saiu na revisão); R235–R238, R192 e R154 relidos (nada muda). **Jira:** JI-972 (o ticket do 🐞 Reportar: horas + Feito) e a História do R157 (`labels = roadmap-R157`) para Feito. **Notion:** TI-14-009 (Gestão de tickets — seção da hierarquia 🧩) e TI-14-007 (o 🧩 do cartão no Apontar) + changelog do TI-14-001. **Teams:** a NOVIDADE agradece Diego Gozer (o workflow publica no canal). **Não verificado:** o corpo exato do `POST bulk/issues/move` e do `targetStatus` contra o Jira real (o conector abstrai; a documentação oficial estava fora da rede desta sessão), uma pessoa SEM a permissão global "Fazer alterações em massa" (o Diego tem), projetos *team-managed* (ADM), o WebKit real. **Risco:** aba aberta com o JS anterior não tem as abas até recarregar (segue recebendo a recusa de hierarquia de sempre); a conversão pode passar dos 20 s do pedido (a tela acompanha por `andamento` até 90 s; aba fechada no meio = o Jira termina sozinho e a lista mostra na próxima leitura). Documento: `docs/subtarefa-automatica-2026-12-17.md`. **Revisão independente (mesmo dia, 1 defeito + 5 menores corrigidos):** (1, defeito) a dúvida do servidor (`rede`/`jira-fora`/`nao-confirmado`, HTTP 200) virava erro "certo" — fechar/reabrir o painel ou trocar de aba largava o estado e o confirmar voltava (2º Mover): agora é incerto (só "↻ Conferir"; o "Fechar" só depois de um conferir que prova o estado final); (2) 401 na 2ª tentativa depois de um 5xx no 1º POST do Mover não vira mais `precisaToken` (o painel repetiria o `converter`): vai como `nao-confirmado`, e qualquer recusa da 2ª depois de um 5xx também; (3) `stLeProgresso` lê os MOTIVOS de `failedAccessibleIssues` (id → [motivos]) — antes o "erro" era o número do ticket; (4) o acompanhamento guarda o accountId de quem pediu: identidade trocada para de consultar, ignora resposta atrasada (nada de `logAcao`/`salvaCfg`/redesenho em nome de outra pessoa) e `aphConvZera` limpa no `idTrocou`; (5) o `andamento` que acha o fim do Mover toca a marca de listas (`marcaToca`) — as outras instâncias não mostram a tarefa antiga por minutos; (6) sucesso com o cartão à vista não redesenha o ⏱ Apontar por baixo de quem digita noutra linha (o painel da conversão sai; o próximo desenho mostra). Roadmap: sai o R372 (duplicava o R323) e o R323 ganha a frase do desdobramento. Testes (contagens REAIS): `subtarefa-servidor-test` **33** (S28–S33 novos; no commit anterior falham 5 — S17, cuja fila falsa passou ao formato real id → motivos, S28, S29, S31 e S32) · `revisao-subtarefa-tela-test` **54** (Playwright, mesma fixture com `andErro`/`andAtrasoMs`; no commit anterior 26 asserções falham e 3 blocos abortam) · `subtarefa-tela-test` 99, `plan80-tela` 26 e `grupo-tempo-tela` 77 seguem verdes.
- **📋 Meu Planejamento: até 300 atividades por semana + itens do plano lidos em páginas (GitHub #273, JI-964) (2026-12-14, a pedido do usuário: issue aberto pelo 🐞 Reportar — #273 por Jéssica Cavalheiro, "para quebrar o rateio das minhas atividades preciso de mais de 80 campos"; o usuário esclareceu "ela quis dizer 80 atividades dentro de uma semana"; correção pequena feita direto, com revisão independente):** o `POST /api/config?plan=1 {acao:'salvar'}` recusava plano com mais de 80 itens. **`api/_lib/planItens.js` = fonte ÚNICA** do teto (`PLAN_MAX_ITENS` = 300; acima = 400 com `max` e a mensagem do teto) e da leitura dos itens (`planItensLe`): o PostgREST do Supabase corta TODA resposta no "Max rows" (padrão 1000) sem erro — o 📊 Planejamento do time, o ⏱ Horas do 📋 Status report, a foto de sexta e os KPIs do time (`lePlanos`) perdiam atividades em silêncio. A leitura pede `Prefer: count=exact`, anda por `offset` até o total do `Content-Range` (sem ele, até a página vazia), em ordem estável (plano · data · ordem · id), com os ids em grupos de 100; 416 depois da 1ª página (plano salvo no meio) recomeça o grupo uma vez; página que falha lança — nunca lista pela metade. O painel repete o teto em `MP_MAX_ITENS` (04) e `mpCabe(n)` avisa ANTES de acrescentar no formulário, duplicar, rotina e copiar a semana anterior (antes o rascunho ficava em "alterações pendentes" recusadas a cada gravação; o formulário continua aberto com o digitado). **REGRAS que ficam:** (a) leitura de vários itens de plano = `planItensLe`, nunca um GET solto em `jirainsight_plan_itens`; (b) mexeu no teto, mexa nos dois lados (`PLAN_MAX_ITENS` e `MP_MAX_ITENS`); (c) caminho novo que acrescente atividade ao plano chama `mpCabe` antes. **Testes** (scratchpad `plan80-plano/`; contagens REAIS): `plan80-servidor-test` 13 (`node --test`, handler real + PostgREST falso com "Max rows"; 12 falham na `main`, E1/E2 falhavam antes da revisão) · `plan80-tela-test` 26 (Playwright, `WT=<repo> bash ../grupo-tempo-plano/roda.sh 8812 …plan80-tela-test.mjs …servidor-plan80.mjs`; 14 falham na `main`); regressões `srreg` 49, `revisao-pf-servidor` 18, `lemb` 62, `resumo` 35, `acoes` 35 iguais na `main` (`srs-servidor-test` 14/15 também na `main`). **Roadmap:** R368 novo (colar o rateio de uma planilha, contador "N de 300", juntar linhas iguais); R012 reescrito. **Jira:** JI-964 (horas + Feito). **Teams:** a NOVIDADE agradece Jéssica Cavalheiro. **Não verificado:** o "Max rows" real do projeto Supabase do painel (não acessível daqui) e o 416 real do PostgREST.
- **👥 ⏱ Apontar reunião para várias pessoas: o tempo de cada uma (GitHub #267, JI-935) (2026-12-13, a pedido do usuário: issue aberto pelo 🐞 Reportar — #267 por Gabriela Firmiano da Silva, "listar os nomes e, ao lado, campos para preencher o tempo de cada uma" (ex.: reunião de 1h30, Julian e Gabriela 1h30, Marcelo 1h, Diego 30m); planejado por um modelo e executado por outro mais barato em 5 tarefas — T1 servidor, T2 tela, T3 celular/iPad, T4 (não feita: 📝 da Agenda, D1a), T5 entrega —, plano em `grupo-tempo-plano/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1** só o 👥 do ⏱ Apontar (o servidor aceita tempo por pessoa de qualquer tela) · **D2** campo por pessoa que nasce com o tempo da reunião e o acompanha até ser editado + "↺ igualar todos" · **D3** vazio = tempo da reunião; 0/inválido bloqueia citando o nome · **D4** os tempos não são lembrados. **Contrato** (aditivo, `api/apontar.js`): `POST /api/apontar {convidar:true, segundos, pessoas:[{accountId,nome,email?,segundos?}]}` — `segundos` geral = tempo da reunião e fallback; `pessoas[].segundos` opcional (ausente/`null`/`''` = o geral), fora de 1 min–24 h = **400** `{erro, pessoa}` ANTES de qualquer chamada ao Jira/Supabase; `convitePessoas(lista, segGeral)` (pura) e `fmtSeg` exportadas; cada linha de `jirainsight_convites` leva o tempo da pessoa (coluna já era por linha, sem SQL); o worklog do organizador e o direto do Clockwork usam o tempo da pessoa; DM do Teams e push citam o tempo DELA; o aviso de canal lista "Nome (tempo)" só quando os tempos diferem; resposta ganha `porPessoa:true` e `proprio.segundos`. **Telas:** no `13-apontar.js` `rgLinhaHTML`/`rgListaHTML`, campo `[data-rg-t=ACC]` com `data-rg-auto`, **`rgSincroniza()` = única função que acerta campos e resumo**, `rgColetaTempos()`, `rgTempoReuniao()`, `#rg-resumo`, `#rg-igualar` (listeners no `30-eventos-boot.js` e `input`/`change`/`focusout`/`keydown` no fim do 13); `enviaReuniaoGrupo` valida tudo antes do await, desliga o botão antes do `planGate` (fecha o duplo envio — R345) e usa o MEU tempo no otimista; o 🗒 Histórico recebe `apontar-grupo`; CSS escopado em `#rg-pessoas`. **REGRAS que ficam:** (a) `pessoas[].segundos` é opcional e validado por pessoa antes de qualquer escrita — quem manda só o geral (abas antigas, 📝, 📨, 📞) segue igual; (b) o `comentario` do convite não muda (o `convitesCancelaDe` do #266 casa por ele); (c) o botão trava antes de qualquer await e resposta ilegível/5xx = incerto, nunca reabre; (d) o otimista do organizador usa `proprio.segundos`; (e) tempos não são lembrados (times salvos e `RG_SEL_KEY` guardam só pessoas); (f) tela nova que convide manda o geral e o tempo de cada pessoa. **Testes** (scratchpad `grupo-tempo-plano/`; contagens REAIS): `grupo-servidor-test` 12 (9 falham na `main`) · `grupo-tempo-tela-test` 77 (na `main` aborta no 1º bloco; 10 falhavam antes da revisão) · `grupo-tempo-mobile-test` 33 (390, 360, iPad em pé e paisagem; 2 falhavam antes da revisão) · regressões `r286-tela-test` 38, `botlink-tela-test` 60, `agcancel-tela-test` 115, `agcancel-telas-test` 34, `revisao-agcancel-tela-test` 34, `agcancel-servidor-test`+`revisao-agcancel-test` 30, `enter-periodo-test` 14/16 (A8/A9 também na `main`); auditorias mobile 393/360 e iPad `ofens` 0 no Apontar; pixel-diff 1440 sem o modal = só o relógio. **Revisão independente (mesmo dia, 1 defeito + 5 menores):** ↺ igualar escondido no iPad, tempo da reunião vazio não acusa ninguém, aviso de servidor desatualizado, botão desligado em resposta ilegível, Enter vai ao próximo campo. **Roadmap:** novos R365 (mesmo campo no 📝 da Agenda, 📨 Convidar e 📞 Ligações), R366 (tempo pela presença do Teams), R367 (lembrar por time salvo e conferir o dia do convidado); R171, R006 e R290 reescritos; R037 relido. **Jira:** JI-935 (horas + Feito); **[Manual step]** JI-958 (testar com uma reunião real e tempos diferentes). **Notion:** TI-14-007 (Apontamento) + changelog do TI-14-001. **Teams:** a NOVIDADE agradece Gabriela Firmiano da Silva (o workflow publica no canal). **Não verificado:** o fluxo real do Power Automate com texto por pessoa, o Clockwork direto real (`CLOCKWORK_ESCRITA`) e o WebKit. **Risco:** aba aberta com o JS anterior manda só o tempo geral até recarregar. Documento: `docs/apontar-grupo-tempo-2026-12-13.md`.
- **🚫 📅 Agenda: registrar que a reunião (esta ocorrência) não aconteceu (GitHub #266, JI-934) (2026-12-13, a pedido do usuário: issue aberto pelo 🐞 Reportar — #266 por Jéssica Cavalheiro, "cancelar o ticket ou apenas registrar o cancelamento de reuniões recorrentes"; planejado por um modelo e executado por outro mais barato em 5 tarefas — T1 servidor, T2 tela da Agenda, T3 Início/Hoje/Ligações, T4 testes de ponta a ponta, T5 entrega —, plano em `agcancel-plano/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1** marca para o time + cancela o ticket no Jira (caixa) · **D2** qualquer participante identificado registra e desfaz · **D3** convites pendentes da reunião no dia são cancelados, worklog nunca é apagado · **D4** vale para passadas, hoje e futuras. **Formato:** a trava por `iCalUId` (linha `agtk_<sha256(uid)>`, formato v2 no cabeçalho de `api/_lib/agenda.js`) ganha `canc:{acc,nome,em,motivo,nova?}` — ortogonal ao `estado`; `nova:true` = a linha nasceu do cancelamento e desfazer a APAGA. **Rota** (sem função nova, 12): `POST /api/reunioes {agtrava:'cancelar', uid, titulo, dia, org[, motivo]}` → `{ok,cancelada,trava,convites}` | `{ok,ja}` | `{ok:false,criando}`; `desfazer:1` → `{ok,desfeita}` | `{ok,nada}`; escrita condicional ao `updated_at` (`travaCancelar`), reserva vencida confere a label antes; `reservar`/`confirmar`/`horas` recusam a ocorrência cancelada com `{ok:false, cancelada, erro}` (barra aba antiga e outro aparelho); `alertaFimDoDia`/`alertasLer` a ignoram; `convitesCancelaDe` (`api/apontar.js`) recusa só os convites PENDENTES do ticket+dia com `comentario = "Reunião: <título>"` (sem aparar) e `criado_por != 'bot:teams'`. **Telas:** `public/js/03b-agenda-cancelar.js` (prefixo `agc`: botão `[data-agc-abre]`, modal `#agc`, `[data-agc-desfaz]`, `agcSeloHTML`; caixa `#agc-jira` só nasce marcada com o ticket em "reunião agendada" e sem outra reunião no mesmo ticket; transição `done` que casa `/cancel/`, comentário como nota interna; desfazer não reabre o ticket), `agCancDe`/`agCancelada` e `agClasse 'canc'` no 03, bloco 🚫 Não aconteceram e KPI no 🎫 Controle, selo na 08 (Início), 24b (📆 Hoje: capacidade, lacunas e sugestões ignoram a cancelada, linha do tempo a desenha riscada), 14c (📞 não casa), 13 (convite cancelado com a lista aberta). **REGRAS que ficam:** (a) a marca vive só na trava por iCalUId, nada na `cfg`; (b) `'canc'` vence `'ok'` em `agClasse` e em todos os leitores; (c) a marca vem ANTES de qualquer efeito (Jira, convites) e só aparece com o ok do servidor; (d) reservar/confirmar/horas recusam com `cancelada`+`erro`; (e) registrar ou desfazer o 🚫 não apaga nada — o ticket só muda de status e só se estava em reunião agendada, desfazer não reabre (**desde 2026-12-26 (R363)** a própria pessoa pode estornar as horas dela por `POST /api/apontar {estornar}`: ver o bullet no topo); (f) tela nova que mostre a marca usa `agcSeloHTML`; (g) convites cancelados são só os da reunião (`comentario` + não bot). **Testes** (scratchpad `agcancel-plano/`; contagens REAIS): `agcancel-servidor-test` 19 (15 falham na `main`) + `revisao-agcancel-test` 11 (9 falham antes da revisão) = 30/30 · `agcancel-tela-test` 115 (na `main` aborta no A4) · `agcancel-telas-test` 34 (9 falham na `main`, o bloco T3 aborta) · `revisao-agcancel-tela-test` 34 (24 falham antes) · `rev-test` do revisor 3 (2 falhavam); regressões `hoje-selo-test` 37, `revisao-is-test` 15+6, `dia-servidor-test` 3, `r286-tela-test` 38, `r286-servidor-test` 19, `botlink-tela-test` 60 verdes (`enter-periodo-test` 14/16 com A8/A9 também na `main`); auditorias mobile/iPad `ofens` 0 em agenda, agcontrole e hoje; pixel-diff 1440 com `semTrava:true` 0 px. Os testes antigos da Agenda (`agenda-trava-test`, `auto-test`, `convite-test`, `servidor-mini.mjs`) se perderam — a cobertura nova são os blocos J/K/N. **Revisão independente (mesmo dia, 8 achados + menores corrigidos):** a caixa do ticket só nasce marcada em "reunião agendada" e sem outra reunião no ticket, os convites cancelados são só os da reunião, desfazer apaga a linha que nasceu do cancelamento, reserva vencida confere a label, comentário no Jira como nota interna (AMS), título sem aparar no casamento do comentário. **Roadmap:** novos R362 (esta e as próximas até a data + ler o cancelamento do Outlook), R363 (horas já lançadas: listar, estornar, avisar), R364 (não realizadas no status report e na sexta); R289 e R290 reescritos; R078 e R288 relidos. **Jira:** JI-934 (horas + Feito); **[Manual step]s** JI-952 (conferir/criar a transição "Cancelar Reunião"/status Cancelado nos projetos de reunião que não têm) e JI-953 (testar com uma ocorrência real da Copel: registrar, ver o ticket em Cancelado, desfazer). **Notion:** TI-14-010 (Reuniões) + changelog do TI-14-001. **Teams:** a NOVIDADE agradece Jéssica Cavalheiro (o workflow publica no canal). **Não verificado:** o WebKit real; a transição "Cancelar Reunião" só foi conferida no COP/PCHM. **Risco:** aba aberta com o JS anterior não vê o selo e ainda manda convites manuais de reunião cancelada até recarregar; horas já lançadas antes do registro ficam no Jira (R363). Documento: `docs/agenda-nao-aconteceu-2026-12-13.md`.
- **🩹 📆 Hoje: o selo 🌅/🌙 não some mais (GitHub #261, JI-911) · 🚧 bloqueio de ticket concluído e bloqueio ilegível não somem (GitHub #244, JI-660) (2026-12-12, a pedido do usuário: issues abertos pelo 🐞 Reportar — #261 por Julian Cidade, #244 por Jéssica Cavalheiro; planejado por um modelo e executado por outro mais barato em 4 tarefas — T1 Hoje, T2 bloqueios·servidor, T3 bloqueios·tela, T4 entrega —, plano em `issues-plano/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1** ticket concluído com bloqueio aberto aparece com selo, lembrete/escalonamento valem e o registro avisa antes de gravar · **D2** o bloqueio nunca some (linha "🏷 não consegui ler" + 🔄 Conferir; espelho só se necessário = R360) · **D3** o ritual do Hoje reaplica sobre a versão mais nova do servidor (1 tentativa) · **D4** mexer em dia fechado reabre com aviso. **Defeitos achados:** (#261) quatro corridas em `24b-hoje.js` — C1 leitura forçada atrasada trocava o dia já gravado, C2 o ritual gravava num objeto órfão depois de `await`, C3 gravação enfileirada depois de conflito devolvia sucesso falso, C4 identidade vazia por instantes zerava o dia (não reproduzido no Edge real, só na fixture); (#244) o CCDV-2 ficou em "Feito" (Done) de 11/08 a 02/12 com o bloqueio registrado e a lista excluía `statusCategory = Done`, e ticket com a etiqueta `bloqueio-aberto` cujo comentário a conta de serviço não lê (nota interna, apagado, erro) sumia em silêncio. **Contratos:** 📆 `hjToca(d)` (geração por dia), `hjPodeTrocar(x,g0,srv)` + `hjRevMaisVelha`, **`hjSalvarCom` = única porta de gravação do ritual** (relê, aplica, confere; reaplica 1× no conflito), `hjZera()` só ao sair/trocar de pessoa (`idTrocou`, 13), `hjRetoma()`, `hjReabre(dia,d,semAviso)`; servidor do Hoje INALTERADO (`plan1`/`fech1`, `dia_<acc>_<data>`). 🚧 lista v2 (só acrescenta; `meta.v` 1): `meta.formato:2`, `meta.concluidos`, `meta.ilegiveis`, item `concluido` e `ilegivel:'sem-evento'|'erro'` (`bloqueios` vazio, nunca lembrete/escalonamento); a etiqueta vale em qualquer status, só o flag SEM etiqueta segue restrito a ticket aberto; ação **`conferir`** no `POST /api/transicao {bloqueio:{acao:'conferir'},issue}` com o token da PESSOA (nunca comenta nem avisa; só tira etiqueta/flag quando leu ao menos um bloqueio e todos estão resolvidos; histórico truncado = não remove; `limpou`); toda escrita devolve `concluido`; tela `[data-bq-conferir]`, `.bq-concl`, `.bq-row-ileg`, `#bq-aviso-concl`. **REGRAS que ficam:** (a) o ritual do Hoje grava SÓ por `hjSalvarCom`; (b) leitura forçada nunca troca dia mais novo (`hjPodeTrocar`) e identidade vazia por instantes não zera o dia; (c) **bloqueio nunca some em silêncio** — etiqueta sem evento legível vira `ilegivel`, ticket concluído continua listado; (d) `conferir` lê com o token da pessoa e nunca remove etiqueta com histórico truncado ou sem evento legível; (e) texto de fora nas linhas novas sempre por `esc`/`escA`. **Testes** (scratchpad `issues-plano/`; contagens REAIS): `hoje-selo-test` 37 (15 falham na `main`) · `dia-servidor-test` 3 (servidor igual) · `bloq-servidor-test` 36 (28) · `bloq-tela-test` 40 (10 falham e 4 blocos abortam). **Roadmap:** R245 reescrito; novos R360 (espelho do bloqueio em nota interna, só se a conta de serviço não ler) e R361 (📆 Hoje: mescla item a item e histórico do dia); R246–R250 e R209–R213 relidos. **Jira:** os tickets do 🐞 Reportar **JI-911** (#261) e **JI-660** (#244) receberam as horas e foram para Feito; **[Manual step]s JI-948** (rodar `?tipo=bloqueios&dry=1` depois do merge — concluídos antigos com bloqueio aberto voltam a lembrar/escalar) e **JI-949** (conferir se a conta de serviço lê nota interna nos projetos de AMS; se não, papel de agente ou o R360). **Notion:** TI-14-025 (📆 Hoje) e TI-14-029 (bloqueios) + changelog do TI-14-001. **Teams:** as NOVIDADES agradecem pelo nome Julian Cidade e Jéssica Cavalheiro (o workflow publica no canal). **Não verificado:** o Edge real (o #261 só na fixture) e se a conta de serviço lê nota interna do JSM. **Risco:** tickets concluídos antigos com a etiqueta reaparecem e escalam uma vez — rodar `?tipo=bloqueios&dry=1` depois do merge; aba aberta com o JS anterior segue com as corridas. Documento: `docs/correcoes-2026-12-12.md`. **Revisão independente (mesmo dia, 8 achados corrigidos; `revisao-is-test` 21 — 16 falham antes — e `revisao-is-servidor-test` 3 — 3 falham antes):** o ritual 🌅/🌙 guarda a pessoa do início e confere `hjIdMudou(acc0)` depois de cada `await` (nunca grava o dia nem apontamento de outra pessoa); falha de rede sem conflito RESTAURA a cópia anterior do dia (`hjSalvarCom`; o selo só existe se gravou) e `hjLevaPara` ficou idempotente e confere os itens do destino antes de a origem marcar `movido`; `hjZera` cancela os timers; o 🔄 conferir sem evento legível não mexe no `bloq_idx`, ticket só do índice vem como ilegível e a ficha 🔍 considera índice/flag (`bloqIdx`/`bloqFlag`); mensagens do 🔄 dizem o que o Jira recusou e não prometem lista corrigida em nota interna. **Limite conhecido (não corrigido):** o 🔄 que lê só um bloqueio antigo resolvido e não enxerga um novo em nota interna ainda pode limpar a etiqueta.
- **📁 Projeto em foco × 🗂 Carteira + 📌 registro semanal do status report (2026-12-11, a pedido do usuário: "separe melhor na visão da entrega a visão de um projeto, por exemplo eu quero que a ficha portfolio e Ficha seja sempre focada em um projeto em si, por exemplo eu tenho uma aba ao lado meus projetos que é uma visão de vários projetos, a mesma coisa que o marcos e cronograma, eu preciso que também no status report você possa registrar um resumo do status report como principais riscos atividades para a próxima semana, tudo isso deve ficar gravado para consultas posteriormente"; planejado por um modelo e executado por outro mais barato em 5 tarefas — T1 servidor do registro, T2 projeto em foco, T3 registrar e consultar, T4 🧭 Meus projetos e auditorias, T5 entrega —, plano em `projetos-foco-plano/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1** dois grupos de abas — 🗂 **Carteira** (🧭 Meus projetos · 🗂 Portfólio, vista nova `portfolio` = o consolidado de antes, mesmos números) e 📁 **Projeto** (📁 Ficha · 📅 Marcos e Cronograma · 📋 Status report · 🧭 Pendências) — com UMA barra "📁 Projeto em foco" compartilhada · **D2** Marcos e Cronograma só do projeto em foco (marcos da carteira = R354) · **D3** um registro por projeto e por semana (seg→dom), refazível na semana corrente e na anterior, que também atualiza a situação (caixa desmarcável) · **D4** bloco 📚 Registros no 📋 (abrir, comparar com o anterior, copiar, imprimir) + último registro na 🧭 Meus projetos, **sem poda**. **Defeito achado:** a ficha do projeto nunca ia para a URL (F5 voltava ao consolidado) e só desenhava depois de o consolidado de todos os projetos chegar; agora vai em `fp` e não espera. **Formatos:** (1) **`strep_<KEY>_<AAAA-MM-DD>`** (segunda da semana) = `{v:1, proj, sem, de, ate, em, por:{accountId,nome}, n, idem, retro?, regs:[{em,por,saude}] (≤ 20), saude, saudeOrigem, saudeAuto, resumo, feito, riscos:[{t,nivel,acao,quem}] (≤ 12), atividades:[{t,quando,quem,k?}] (≤ 20), numeros:{vencidos,semana,proxima,bugs,mudos,total,horas|null}}` (inteiros ≥ 0 ou `null`; teto 24 KB) e **`strepx_<KEY>`** = índice `{v:1, proj, ult, itens:[{sem,em,por,saude,nR,nA,n}]}` (teto 1040), em `jirainsight_config`, nunca na `cfg`; (2) rotas do `api/config.js` (sem função nova — 12; `'srreg'` em `DADOS_PARAM_PROIBIDO` do `sw.js`): `GET ?srreg=KEY` (lista + `abertas`), `GET ?srreg=KEY&sem=` (um registro), `POST ?srreg=1 {acao:'registrar', proj, sem, idem, baseReg, baseSit, atualizarSituacao, dados}` (ordem registro → índice → situação por `srGravaSituacao`, extraída do `acao:'salvar'`; `idem` repetido = `ja:true`; `conflito` com `onde`; 400 semana fechada), `GET ?srs=1` ganhou `reg:{sem,em}|null` por projeto e `regOk`; (3) URL `fp` (+ `pfa`), `srw` (`cproj`/`srproj` deixam de ser gravados e seguem lidos; `?v=projetos` sem `fp` abre o `portfolio`). **Telas:** `public/js/02c-projeto-foco.js` (prefixo `pf`: `pfProj()` leitor, **`pfSet(k,o)` único escritor** que propaga ao campo de cada tela, `pfSincroniza(v)` no `render()` como rede de segurança, `PF_VISTAS=['projetos','cronograma','statusrep','gp']`, `estado.gp.varios` para a 🧭 em modo vários, barra `#pf-barra`/`#pf-proj`/`[data-pf-trocar]`/`[data-pf-carteira]`, estado vazio `[data-pf-vazio]`) e `public/js/20g-status-registro.js` (prefixo `srr`: card `#srr`, `[data-srr-registrar]`, formulário `#srr-form`, faixa `[data-srr-sem]`, `#srr-ver` com `[data-srr-comparar|copiar|imprimir|refazer]`; puras `srrRascunhoDe`, `srrSugereAtividades`, `srrNumeros`, `srrDif`, `srrTexto`); no 20f a célula `.ckp-reg`. **REGRAS que ficam:** (a) tela nova de UM projeto = entrar em `PF_VISTAS` e ler `pfProj()`; quem abre uma tela de projeto chama `pfSet` (ou `projAbreFicha`), **nunca escreve o campo da tela**; (b) linha nova em `jirainsight_config` **nunca começa por `sr`** (o `like.sr_*` casa `sr` + 1 caractere — por isso `strep`); (c) o registro nunca transforma em 0 o que não foi informado (`null` ≠ 0) e `regOk:false` nunca vira "sem registro"; (d) `ckpUrgencia`/`CKP_PESOS` não mudaram — registro é só informação; (e) ler registros exige identidade, nenhuma resposta traz accountId, e-mail ou R$; (f) `crLinhas` e o consolidado não mudaram (gates de paridade verdes). **Testes** (fora do repo, pasta do plano; contagens REAIS): `srreg-servidor-test` 49 (43 falham na `main`) · `srs-servidor-test` 15 · `foco-tela-test` 118 (63) · `menus-entrega-test` 50 (19) · `srr-puro-test` 70 · `srr-tela-test` 181 (41 falham antes da T3) · `ckp-reg-test` 34 · `ckp-puro-test` 148 · `ckp-tela-test` 116; auditorias mobile/iPad `ofens` 0 em `projetos`, `portfolio`, `cronograma`, `statusrep` (também com o 📌 aberto), `gp`, `cockpit`; pixel-diff 1440 0 em `apontar` e `gestao`, `rentab` com 12 px de antialiasing intermitente; corrigido o botão numérico do cockpit no cartão do celular (15×44 px). **Ficou de fora (roadmap):** R354 marcos da carteira, R355 lembrete "sem registro" e registro automático de sexta, R356 corrigir semana fechada e restaurar versão, R357 registros da carteira + PDF com a marca + cliente, R358 "sem registro" como fator do cockpit, R359 projeto em foco nas demais telas por projeto; R155, R178, R268, R174, R175, R336, R182, R173 e R272 reescritos. **Jira:** Tarefa **JI-936** sob o épico JI-304; **[Manual step] JI-937** (registrar o status report de um projeto real e conferir na 🧭 Meus projetos). **Notion:** processos TI-14-026 (📌 registro semanal do status report), TI-14-012 (🗂 Portfólio e 📅 Marcos e Cronograma do projeto em foco) e TI-14-019 (menu Entrega em Carteira × Projeto) + changelog do TI-14-001. **Revisão independente (mesmo dia, 13 achados corrigidos — 7 defeitos + 6 menores; `revisao-pf-test` 52, 27 falham antes, e `revisao-pf-servidor-test` 18, 12 falham antes):** Portfólio e Ficha com estado de carga/erro separados (`consCarr`/`consErro` × `fichaCarr[KEY]`/`erroFicha[KEY]`); o servidor só responde `ja` com o mesmo `idem` E o mesmo conteúdo (texto corrigido depois de resposta perdida grava); um `//` no meio da linha do 18c tinha engolido o `else vaiPara('analytics')`; `?v=gp&fp=K&resp=X` mantém a pessoa no F5 (`mantemResp`); o formulário 📌 fecha se a pessoa sai durante o preparo (o "Lendo…" tem Cancelar); resposta de registro de outro formulário (`fid`) só atualiza a lista daquele projeto; `GET ?srreg=KEY` reconstrói o índice `strepx_` a partir de `strep\_KEY\_*` e a tela avisa `indice:false`; horas sem plano = `null`; trocar o foco zera `cabErro`/`cabRev` e a caixa "atualizar a situação" só vale com a situação lida; `srPodeEditarSituacao` = gate único do `salvar` e do registro; nome público nunca é o accountId; `?srs=1` lê os índices em paralelo. **Não verificado:** a projeção PostgREST `select=ult:data->ult` (há queda para `select=data`), `window.print` no Safari/iPad, o WebKit real. **Risco:** aba aberta com o JS anterior não conhece `portfolio`, `fp` nem `?srreg` até recarregar; dois mecanismos de foco (`pfSet` + `pfSincroniza`) — escritor direto esquecido = "a aba abriu no projeto anterior". Documento: `docs/projetos-foco-registro-2026-12-11.md`.
- **🛡＋ AMS como área do Dexterity Negócio · ＋ Incluir projeto em qualquer contrato · catálogo do Jira que pode ser relido (2026-12-08, a pedido do usuário: "deixe primeiro explícito a área de AMS do Dexterity Negócio, isso aqui deve ser outro processo e hoje está tudo junto bagunçado. Cadastro de novos projetos em parceiro atual. Hoje (…) fui tentar atribuir um novo projeto a um contrato ativo que eu tenho, eu não consegui fazer isso. Além disso a tela e o processo é confuso (…) traga uma solução definitiva"; planejado por um modelo e executado por outro mais barato em 6 tarefas — T1 catálogo, T2 fluxo ＋ Incluir projeto, T3 telas de contrato, T4 área 🛡 AMS, T5 mobile/iPad, T6 entrega —, plano em `negocio-ams-plano/plano-fable.md` no scratchpad):** diagnóstico (reproduzido no navegador nos dois tipos de contrato; detalhe em `docs/negocio-ams-incluir-projeto-2026-12-08.md`) — **B1** projeto criado agora no Jira não existia para o app (catálogo 30 min no cache da função e a sessão inteira no navegador, sem botão de reler), **C1** a categoria era um muro que a busca não atravessava (🏢), **P2/P3** o `＋ Vincular projeto` só existia com a gaveta aberta e vinculava o MESMO projeto duas vezes (🤝), **C5** AMS sem projeto sumia da apuração, **C6** os chips 📑/🤝 da ficha do projeto só trocavam de tela. **Decisões do usuário (todas as recomendadas):** **D1** seção própria **🛡 AMS** no menu Negócio (grupo de abas 🛡 Painel do AMS · 🧮 Apuração por ciclo; a 💰 Bolsa de horas & projetos vira "Horas e projetos", sem abas) · **D2** os AMS de clientes continuam em 🏢 Clientes (um cadastro, duas portas; nenhum dado migra) · **D3** o AMS dos parceiros aparece no painel (o cadastro segue na 🤝) · **D4** o ＋ Incluir projeto em todo lugar onde se procuraria. **Formatos:** (1) `GET /api/projetos?nocache=1` (no máximo 1 a cada 20 s por instância) e a resposta ganhou `geradoEm`, `total`, `truncado` (`projetos` igual); `carregaCatalogoProjetos(nocache)` segue devolvendo o ARRAY e `catalogoMeta()` lê `{em,total,truncado}`; no navegador `garanteProjetos(true)` troca `_projetosCache`/`estado.planejar.projetos` e guarda `window._projetosMeta`; (2) ações novas no histórico (`logAcao`) `contrato-incluir-projeto` e `parc-incluir-projeto`; (3) `estado.admin` ganhou `ftipo`, `tipoIni`, `ciclosAbertos` e `estado.amp = {tempo, lendo, erro}`; **nenhum dado novo na `cfg`**. **Sem função serverless nova (12).** **Telas:** `public/js/16m-incluir-projeto.js` (prefixo `ipj`, modal `#ipj`, três passos na mesma tela ① contrato ② projeto ③ o que o contrato precisa; `ipjAbre({ct,pc,fid,proj,so,tipo,origem,depois})`, `[data-ipj-abre]` + `data-ipj-ct|pc|proj|so|tipo|fid`, `navAcao('incluirproj')`; puras `ipjContratos(so)`, `ipjOndeEsta`, `ipjProjetos`, `ipjSugTipoFrente`, `ipjValida`, `ipjAplica`; `ipjConfirma` = `logAcao(…,false)` + UMA `salvaCfg()`) e `public/js/16n-ams-painel.js` (prefixo `amp`, vista `amspainel`, `renderAmsPainel`; blocos `[data-amp-bloco="clientes"]` e `"parceiros"`, `[data-amp-ler]`, `[data-amp-apurar]`, `[data-amp-novo]`, `[data-amp-pre]`, `.amp-como`); no 16 o formulário da 🏢 abre acima da tabela, chips `[data-ad-ftipo]`, `＋ projeto`, busca sem o muro da categoria (`[data-ad-proj-mais]`, `[data-ad-proj-reler]`), 🗓 ciclos em `<details id="ad-ciclos-det">` e `renderAMS` mostra o AMS sem projeto (`[data-ams-sem-proj]`); no 16b o `＋ Incluir projeto` na linha, no cartão e no ③ (os handlers `data-pc-fr-vinc`/`-jira` ficam, com a guarda de duplicata); `projEspinhaVai` abre o fluxo com `so:'ct'` (📑) ou `so:'pc'` (🤝) para projeto sem contrato; botão na 📇 Ficha do cliente; menu Negócio em 4 seções (Contratos · 🛡 AMS · Horas e projetos · Resultado), NAVCAT `acao:incluirproj` e `amspainel`, `ABAS` com o grupo `amspainel`. **REGRAS que ficam:** (a) o 🛡 Painel do AMS **só lê** — nenhum `salvaCfg()`; o consumo do ciclo é lido SÓ no `[data-amp-ler]` (uma leitura `/api/tempo`, vale 5 min, janela até 124 dias); (b) **a categoria do Jira só ORDENA a lista de projetos, nunca esconde** (a busca atravessa tudo); (c) **duplicata:** o mesmo projeto no mesmo contrato é erro, em outro contrato é só aviso ("já está em CT/PC-00x"); (d) nada grava antes do botão **Incluir**, uma `salvaCfg()` por ação, leitores nunca criam objeto (`c.alocacao`/frentes só nascem ao incluir; abrir e fechar o modal não muda a `cfg`); (e) `so` = `'ams'` · `'ct'` · `'pc'` filtra os contratos oferecidos por quem abre o fluxo; (f) projeto de AMS na parceria nasce 🛠️ AMS (PAMS/DAMS) e o resto ⏱ alocação, sempre editável; (g) não mudaram a conta `consumoContrato`, `amsConsumoCiclo`, `ctHorasDoProjeto`, `ctContratoDe`, `pcFrPeriodo`, `pcPlanejamento*`, `pcPeriodos` nem os gates de paridade; (h) qualquer pessoa identificada inclui projeto (lente, nunca permissão — R045 segue). **Premissas (avisadas ao usuário):** horas abertas com o total esgotado — o projeto entra com 0 h e o fluxo oferece "aumentar o total"; projeto em outro contrato é avisado, não bloqueado; o mesmo projeto duas vezes na mesma parceria é bloqueado. **Testes** (fora do repo, scratchpad `negocio-ams-plano/`, `WT=<worktree> bash roda.sh <porta> <teste> servidor-negocio.mjs`; contagens REAIS): `t1-servidor-test` 6 (`node --test`) · `t1-tela-test` 9 · `ipj-tela-test` 59 (aborta na `main`: `ipjAbre` não existe) · `contratos-tela-test` 76 (32 falham na `main`) · `so-test` 3 · `ams-area-test` 86 (26 falham na `main`); auditorias `mobile-audit`/`ipad-audit` com `ofens` 0 e diferença 0 px no computador em `rentab`, `parctime` e `controladoria`. **Ficou de fora (roadmap):** R339 (consumo do painel sem clique e alerta de mínimo/teto), R340 (AMS de parceiro e de cliente na mesma apuração), R341 (mover/tirar projeto entre contratos), R342 (projeto novo sem contrato e catálogo > 500), R343 (formulário da 🏢 por tipo, em passos); R184, R215, R216, R155, R178, R311, R312, R219 e R045 reescritos. **Jira:** Tarefa **JI-914** sob o épico JI-305. **Notion:** processo novo **TI-14-031** "AMS: contratos, ciclo e apuração" (page id `430c6937-1e17-8121-983b-f82a5add8ff0`; linha `F('031', …)` em `AJUDA_FONTES` e `amspainel`/`ams` → TI-14-031 no `AJUDA_MAPA`) e atualizados TI-14-013 e TI-14-030. **Não verificado:** o catálogo real com mais de 500 projetos, se a conta de serviço enxerga um projeto recém-criado, o WebKit real. **[Manual step]s:** JI-915 (conferir que a conta de serviço do Jira enxerga o projeto novo; se não, dar "Navegar nos projetos") e JI-916 (incluir o projeto novo no contrato ativo real pelo ＋ Incluir projeto e conferir no 🛡 Painel do AMS). **Revisão independente (mesmo dia, 8 achados corrigidos, `revisao-ipj-test` 26 — 22 falham antes):** (1) com o formulário do 🏢 aberto, "Salvar alterações" apagava o projeto recém-incluído — `ipjSincronizaForm` marca projeto/alocação/total no formulário do mesmo contrato e `ctFormEstado` ressincroniza o que a pessoa não mexeu (`origMarc`/`origAloc`); (2) duas sessões incluindo projetos diferentes no mesmo contrato perdiam um — `ipjConfirma` relê a config (`carregaCfgRemota`) antes de aplicar, re-resolve o contrato e revalida; (3) a 🧮 Apuração listava AMS sem projeto mas ◀/▶ e "faturado" usavam a lista antiga — `amsListaTela()` única e a seleção padrão prefere AMS com projeto; (4) o painel criava `equipe`/`regras` ao ler — `pcFrPrevistoAuto` usa `pcEquipeR`/`pcRegrasR` (paridades verdes); (5) o limite de 20 s do `?nocache=1` só arma depois de leitura bem-sucedida e a resposta diz `limitado:true` (a tela diz "tente de novo em alguns segundos"); (6) `garanteProjetos` descarta resposta de leitura mais velha que uma releitura forçada; (7) `ipjContratos`/`ipjValida` respeitam `pcPodeEditar`/`clPodeEditar`; (8) `ipjTotalCom` = conta única do "aumentar o total". **Limite conhecido:** o mesmo projeto incluído ao mesmo tempo por duas sessões no MESMO contrato de parceria (a releitura só reduz a janela). **Risco:** aba aberta com o JS anterior não conhece o `amspainel` nem o `[data-ipj-abre]` até recarregar. Documento: `docs/negocio-ams-incluir-projeto-2026-12-08.md`.
- **🔎 Revisão de desempenho conferida (2026-12-08, a pedido do usuário: mandou o plano de desempenho de outra IA — 22 itens — e pediu para pôr no roadmap o que for relevante, sem aceitar nada sem conferir):** método — cada item foi lido no código (arquivo:linha) e, quando dava, **medido** com Playwright numa fixture (`perf-verif/servidor-perf.mjs` + `mede*.mjs` no scratchpad; sobre o commit 7806276), e só entrou no roadmap o que se confirmou. Resultado: **os 22 itens se confirmam, ao menos em parte** (nenhum errado, nenhum já resolvido), e a conferência achou **3 problemas que o documento não tinha**: (1) **Enter duas vezes no ⏱ Apontar gravava DOIS worklogs** (medido: 2 POSTs; o clique duplo no botão gravava um); (2) **toda abertura da 🏠 Início, do ⏱ Apontar e do 📆 Hoje relê as horas do time de 14 dias com `nocache=1`** (`aposLeituraDoPeriodo` marca `meusLogsSujo`); (3) **o ↻ não relê a lista que a tela mostra** (Apontar, Gestão, Início). Também medido: o período do topo trocado no meio da leitura deixava a tela com os dados do mês rotulados "7 dias". **Duas correções entraram junto, cada uma com teste que falha na `main`** — (a) **`fazApontamento` (13) trava a linha por TICKET, de forma síncrona antes de qualquer `await`** (`estado.apontar.travaK`, `finally` solta em toda saída; o corpo antigo virou `fazApontamentoEnvia`; o botão fica ocupado já no 1º envio); o mesmo furo foi fechado no 📆 Hoje (`hjApontaConfirma` olha o botão — o Enter não olhava), na 🛠 Gestão (`gxApontaConfirma` e o 📨 `cvEnviar` desligam o botão ANTES da espera do `planGate`); **conferidos e deixados como estavam**: 📞 `chmConfirma` (já tem `m.executando` antes do `await`) e ⚡ `qkConfirma` (cria ticket, não só horas); **não conferidos** (🧾 `mtExecuta`, reunião em grupo, transferir, vincular, reclassificar — viraram o R345); (b) **`carrega()` (01) ganhou número de pedido** (`_carregaSeq`; resposta ou erro de pedido velho vira `obsoleta` e o `recarrega()` da leitura nova é quem desenha — mesma ideia do `recarregaHoras`). **Testes** (scratchpad `perf-plano/`, fixture `servidor-perf.mjs`, `roda.sh <porta> enter-periodo-test.mjs servidor-perf.mjs`; contagens REAIS): `enter-periodo-test` 16 asserções passam na branch e **13 passam / 3 falham na `main`** (A1 Enter 3 vezes = 3 POSTs; B1 e B2 dados do mês no período "7 dias"); regressão `r003-smoke` 26, `r286-tela` 38 e `botlink-tela` 60 verdes. **Roadmap:** reescritos **R294, R139, R295, R297 e R073**; novos **R344** (abrir sem reler as horas do time sem cache), **R345** (o que sobrou da trava de envio e o retorno antes da espera do plano), **R346** (ficha do ticket com mais de 100 apontamentos), **R347** (↻ relê a lista da tela e recusar convite não relê horas), **R348** (menções e bloqueios lidos uma vez para o time), **R349** (ficha do cliente: status reports numa leitura), **R350** (busca 🎫, dica e cópia offline), **R351** (🏦 Controladoria sem o consolidado), **R352** (Gestão e Apontar sem redesenhar a lista a cada marca), **R353** (convite confirmado sem esperar o Teams). **Não verificado aqui:** latência real em produção, se a Vercel usa Fluid compute (decide o item da promessa em voo), o tamanho real da config compartilhada e picos de memória no servidor e no iPad.
- **🤖🕘🧾🎙🧭 Bot do Teams com botões e 1 toque · hora da reunião no convite · 🧾 por chat e por voz · cockpit do gerente (R286 · R117 · R308 · R085 · R262, 2026-12-07, a pedido do usuário: "Faça o R308 r117 R085 R286 e r262 planeje no fable execute em outro modelo mais barato"; planejado por um modelo e executado por outro mais barato em 7 tarefas — T1 hora do convite, T2 links do bot, T3 relato pelo chat, T4 voz, T5 servidor do cockpit, T6 tela do cockpit, T7 entrega —, plano em `r308-plano/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1** R308 = **link de 1 toque** (o worklog sai no usuário da pessoa, com o token dela e a 🚧 trava do planejamento; nada de Clockwork — o zero clique virou o R338) · **D2** R117 = **botões com link assinado** (`/bot.html`, 30 min, uso único; "sim"/"não" continuam) · **D3** R085 = o bot **lista** e o app **confirma**, mais "🎙 Conduzir por voz" no 🧾 · **D4** R262 = aba "🧭 Meus projetos" no 📁 Projetos, "👥 Todos" aberto a qualquer identificado (sem R$). **Formatos:** (1) token do link `base64url(JSON).base64url(HMAC)` com `{t:'pv', k:<hash 16 hex>, n, ac:'confirmar'|'cancelar', exp}` (prévia de ticket) ou `{t:'cv', id, a, ac:'cancelar', exp}` (pedido de horas), chave `sha256('bot-link|' + (HUB_SEGREDO || TEAMS_BOT_SECRET || CRON_SECRET))`, 30 min, URL `<painel>/bot.html#t=<token>&a=<confirmar|cancelar>` (no fragmento); sem segredo os cartões saem sem botões; (2) mapa `teams_bot` por pessoa com `n` (nonce), `nome`, `email` e `feito:<n>` (prévia já usada); (3) linha **`botrel_<accountId>`** = `{v:1, em, dia, texto, ia, itens, avisos}`, 2 h, só a própria pessoa lê (`POST /api/criar {meus:1, doBot:1}`); (4) coluna opcional **`hora`** (`HH:MM`) em `jirainsight_convites` (`supabase/migrations/20261207_convites_hora.sql`, aplicada à mão; sem ela o convite segue às 09:00 e a resposta diz `horaGuardada:false`); (5) `GET /api/config?srs=1` = `{ok, em, n, truncado, itens:{KEY:{saude, resumo, atualizadoEm, por, proximos, riscos, rev}}}` (nunca `hist`, nunca accountId); (6) **`CKP_PESOS`** (bloqueio vencido 100 · vermelho 90 · bloqueio crítico 80 · vencidos 60 · nunca atualizado 55 · status report velho 50 · amarelo 40 · divergente 35 · parados 30 · horas ruim 25 · consumo alto 20 · horas médio 10). **Servidor (sem função nova — 12):** `api/_lib/botLink.js` (fonte ÚNICA, formato v1 no cabeçalho) e `api/_lib/botRelato.js` (`botRelatoIntent` pura, `botRelato`, deps trocáveis); no `api/teams.js` `botPendMuta`/`botPendReivindica` (escrita condicional ao `updated_at`), `botCriaDaPrevia` e `botLinkRota` (`POST {botlink:{tok,acao}}` ANTES do gate do `CRON_SECRET`); `api/apontar.js` ganhou `sbInsertConvites` (cai sem a coluna `hora`) e `conviteRecusaBot`; `api/criar.js` exporta `meusAnalisa` e ganhou `doBot`; `api/config.js` a leitura `?srs=1` (`statusReportLote`, 1 consulta `id=like.sr_*`). **Tela:** `public/bot.html` (página estática: só um POST muda algo, com a aba visível e depois de 2 s), `?cvc=` e `?mtbot=1` no `29-url-topo.js`, `cvLinkTenta` no `13-apontar.js` (`#cv-link-aviso`, lança em 3 s, "Não lançar agora"), selo `.cv-hora` 🕘 no 13 e no 19, `mtItensDe`/`mtCarregaDoBot` e o aviso `.mt-bot-aviso` no `14b-meus-tickets.js`, **`public/js/14d-meus-voz.js`** (prefixo `mtv`, `#mt-voz`; puras `mtvNorm`/`mtvTempo`/`mtvIntent`/`mtvPergunta`) e **`public/js/20f-cockpit.js`** (prefixo `ckp`, vista `cockpit`, aba do 📁; `ckpLinhas` fonte ÚNICA, `ckpUrgencia` + `CKP_PESOS`, `ckpSaudeSug`; URL `cke/ckc/ckg/cko`). **REGRAS que ficam:** (a) o bot **continua sem gravar worklog e sem guardar token** — quem lança é o app, com o token da pessoa e a trava do planejamento; (b) a prévia e o botão disputam a MESMA linha com escrita condicional — um pedido vira UM ticket; (c) **GET nunca muda nada** no link: só o POST do `/bot.html`; (d) a voz só grava com a palavra **confirmar** (`mtExecuta`), a trava e o pedido de token ficam na tela; (e) a tela do cockpit só lê, nunca mostra R$ e **nunca transforma dado faltando em 0**; (f) convite sem a coluna `hora` segue às 09:00 (o código funciona antes e depois do SQL); (g) card/lista nova de urgência de projeto reusa `ckpUrgencia`/`CKP_PESOS`, nunca refaz a conta. **Testes** (fora do repo, scratchpad `r308-plano/`; contagens REAIS): `r286-servidor-test` 19 (13 falham antes) · `r286-tela-test` 38 (17) · `botlink-test` 30 (29) · `botlink-tela-test` 59 (o bloco do `/bot.html` falha inteiro antes) · `botrelato-test` 26 (20) · `botrelato-tela-test` 31 (20) · `mtv-puro-test` 107 e `mtv-tela-test` 55 (módulo novo) · `srs-servidor-test` 15 (12) · `ckp-puro-test` 131 e `ckp-tela-test` 116 (tela nova); regressão da entrega anterior `acoes-servidor` 35, `lemb-servidor` 62, `lemb-tela` 106, `acoes-tela` 63/64 (o bloco A10 do ranking falha também na `main`: depende da data, numa segunda o ranking lê a semana anterior). **Ficou de fora (roadmap):** R333 (bot: "aponte … às 14h" e a hora no convite próprio), R334 (botões que respondem no chat, `Action.Submit`), R335 (voz: corrigir/voltar, ditado contínuo, ler candidatos), R336 (cockpit na 🏠 Início e no relatório de sexta), R337 (semáforo sugerido com os marcadores do 📋 e foto por projeto), R338 (zero clique pelo Clockwork, que era o R308); R182, R289, R309, R004, R118, R263, R274 e R257 reescritos. **Jira:** R286 = História JI-806, R117 = JI-498, R308 = JI-849, R085 = JI-421, R262 = JI-819. **Notion:** processos TI-14-018 (bot), TI-14-007 (apontamento e convite com hora), TI-14-010 (reuniões), TI-14-008 (🧾 voz) e TI-14-026 (cockpit). **Não verificado em produção:** o fluxo do Power Automate preservando os botões e o `#t=`, Safe Links/prévia de URL abrindo o `/bot.html` (pior caso: um ticket que a pessoa pediu há < 30 min é criado sem o clique dela), o SQL da coluna `hora`, a voz real (`SpeechRecognition` só com objetos falsos), a IA real na análise do relato. **[Manual step]s:** JI-869 (SQL da coluna `hora`), JI-870 (testar os botões no Teams), JI-871 (testar "hoje fiz …"), JI-872 (criar `TEAMS_BOT_SECRET` na Vercel e no fluxo), JI-873 (testar a voz no Chrome/Edge e no celular), JI-874 (conferir o gerente de cada projeto). **Risco:** aba aberta com o JS anterior não entende `?cvc=`/`?mtbot=` nem o selo 🕘 até recarregar. Documento: `docs/bot-voz-cockpit-2026-12-07.md`. **Revisão independente (2026-12-07, 10 achados corrigidos):** corrida do `?cvc=` (tocar em ✓ Apontar, ✕ ou Confirmar todos durante a contagem para a contagem e o convite em voo — `cvEmVoo` — nunca recebe um 2º pedido; `cvLinkLanca` sai com botão desligado/convite que já não é pendente) · a AÇÃO vale a do TOKEN (`ac` assinado; pedido diferente = só ver; no `/bot.html` cancelar/desistir nunca roda sozinho: `#bl-cancelar` exige o toque, só o criar tem a contagem de 2 s) · o token leva `sha256(chave)[:16]`, não o e-mail · falha ao criar grava `feito:<n>.erro` e o link diz "Não consegui criar — peça de novo ao bot" (try/catch nos dois caminhos) · a coluna `hora` só é dada como ausente com `PGRST204`/`42703` E a palavra hora · sem lookbehind no `14d-meus-voz.js` (Safari < 16.4) · cockpit devolve o foco ao controle da mesma linha e não apaga o `ckc=` antes do catálogo chegar · prévia que não pôde ser guardada sai sem botões ("⚠ Não consegui guardar a prévia — repita o pedido em instantes.") · leitura dos convites que falha diz "Não consegui ler os seus convites agora — tente de novo" (o `cvLink` fica para a próxima leitura) · `?srs=1` com `order=id`. Testes: `revisao-test` (`node --test`, 12 — 11 falham antes), `revisao-tela-test` (Playwright, 9 — 6 falham antes) e `revisao-cockpit-test` (Playwright, 6 — 5 falham antes); `botlink-test` 30 e `botlink-tela-test` 60 (A16–A18 e A25–A26 reescritos de propósito: cancelar agora espera o toque). **Limite conhecido (anterior à entrega, não corrigido):** a corrida entre APARELHOS no `respondeConvite` do `api/apontar.js` (dois aparelhos confirmando o mesmo convite ao mesmo tempo).
- **⚡🔔⏳🧹 Histórico de ações leve (R296) · lembrete de planejar o dia (R210) · resumo semanal do ⏳ no Teams (R103) · órfãos da grade de parceiros (R299) (2026-12-06, a pedido do usuário: "planeje no Fable e execute em um modelo mais barato" as quatro funcionalidades; planejado por um modelo e executado por outro mais barato em 7 tarefas — T1 servidor do histórico, T2 tela do histórico, T3 lembretes (lib + cron), T4 resumo semanal, T5 tela dos lembretes, T7 órfãos, T6 entrega —, plano em `r296-r210-r103/plano-fable.md` no scratchpad):** **Decisões do usuário (todas as recomendadas):** **D1a** o histórico mora em linhas próprias `acoes_<dia>_<accountId>` em `jirainsight_config`, 180 dias, e as entradas antigas de `cfg.auditoria` ficam visíveis como "Anteriores" · **D2a** lembrete de planejar o dia com padrão do time **09:30**, cada pessoa muda a própria hora (07:00–12:00, de 30 em 30 min) ou desliga · **D3a** o gestor vê só a **CONTAGEM** ("🔔 Lembrete de planejar: enviado a N pessoa(s); M planejaram depois.") no cartão diário do Teams do dia seguinte, nunca nomes · **D4a** resumo semanal do ⏳ no último dia útil a partir das 16:30, DM + push, **sem IA**, cada pessoa pode desligar. **Premissas (avisadas ao usuário):** os lembretes nascem **DESLIGADOS** para o time (gestor/admin liga na ⚙️ Central › cartão do Teams › ⏰ Lembretes do time) · ler o histórico passa a **exigir identidade** (todo identificado continua vendo o de todos) · R299: mover **nunca soma** sobre dia que o destino já tem, e apagar guarda cópia na lixeira `pcrx_<contrato>` (sem tela de restaurar). **Formatos:** (1) **`acoes_<AAAA-MM-DD>_<accountId>`** = `{v:1, dia, a, nome, n, corte?, ev:[{i,q,acao,t?,de?,para?,motivo?,ok}]}` (`i` = id gerado no navegador, idempotente; ≤ 400 eventos por pessoa e dia, `n` segue contando; `a`/`nome` vêm da identidade, nunca do corpo; poda de 180 dias); (2) **`cfg.lembretes = {plano:{ativo,hora}, resumo:{ativo,hora}, por, em}`** (chave de PAPEL em `CHAVES_PAPEL`; ausente = tudo desligado); (3) **`lemb_<accountId>`** = `{v:1, plano:{on,hora}, resumo:{on}, em}` (preferências da pessoa; ausente = ligado e na hora do time; só ela grava); (4) **`lbdia_<AAAA-MM-DD>`** = `{v:1, dia, plano:{[acc]:{em,n,ok}}, resumo?:{sem, p:{[acc]:{em,n,ok,h?,nota?}}}}` (só o servidor grava; 60 linhas; `n` = tentativas, `ok:null` reivindicado e sem resultado, `ok:false` falhou e tenta de novo enquanto `n < 2`); (5) **`pcrx_<contrato>`** = `{v:1, ops:[{em, por, f, p, cel:{"f|p|dia": célula}}]}` (até 30 operações por contrato). **Servidor (sem função nova — 12):** `api/_lib/acoes.js` (fonte ÚNICA, formato v1 no cabeçalho: `acoesLimpa`, `acoesMescla` por `i`, `acoesGrava` — INSERT ou PATCH condicional ao `updated_at`, 3 tentativas —, `acoesLe`, `acoesConta`, `acoesPoda`, `acoesAtende`) e a sub-rota **`?acoes=1`** do `api/config.js` (`POST {evs:[≤ 50]}`; `GET ?de&ate[&a]` — padrão 7 dias, máx. 92, teto 2000 eventos com `truncado`; `GET ?conta=1&de&ate` — contagem por pessoa, máx. 180 dias; identidade **sem `exigeToken`**, porque o envio roda em segundo plano e não pode abrir o pedido de token; `no-store`; banco fora = 502); `api/_lib/lembretes.js` (**peça comum**, formato v1 no cabeçalho: tabela **`LEMB_TIPOS`**, `lembCfg` (leitor, nunca cria), `lembPrefsLimpa`/`lembPrefsMescla`, `lembHoraDe`, **`lembPlanoAlvos`** (dia útil · time ligou · `discPublico` · vigência · pessoa não desligou · `hora ≤ agora < hora + 150 min` · `discPlanoPessoa` ainda não planejou · sem marca ou marca que falhou com `n < 2`), `lembPlanoMsg`, `LEMB_MSGS`, `lembReivindica`/`lembConfirma`/`lembPoda`, `lembPlanoRoda`, `lembResumoJanela`, `lembResumoRoda` (grupos de 5, orçamento de 45 s), `lembAtende`, deps trocáveis em `LEMB_DEPS`) e a sub-rota **`?lemb=1`** (`GET` → `{prefs, time, tipos, canais}`; `POST {acao:'prefs', prefs}` só a PRÓPRIA linha, hora fora da lista = 400; `POST {acao:'testar', qual}` manda o exemplo só a quem pede, 1 por minuto); `api/_lib/meuTempo.js` (`mtpQualidade` = **porte literal** do 09b, `mtpResumoSemana`, `mtpResumoMsg`); `api/_lib/parcerias.js` ganhou `parcOrfas`/`parcOrfasPlano`/`parcOrfasExecuta`/`parcLeTudo` e as ações **`orfas`**, **`orfas-mover`** e **`orfas-apagar`** do `?parc=1` (só gestor/admin/negócio; `dry:true` devolve a prévia "N vão · M ficam"; o pedido leva `n` — quantas células a pessoa viu — e `mudou` = 409; ciclo apurado só gestor/admin). **Cron (`api/teams.js`):** fase **`lembretes`** (depois do teste de dia útil, ANTES do ranking; só entre 06:30 e 14:30, só se o time ligou, pula com o tique já gasto) e fase **`resumoPessoal`** (depois do relatório de sexta; pula com `pesado`; cursor `teams_estado.ultimoResumoPessoal` = a segunda da semana, só avança quando restam 0 e não houve falha; recuperação na segunda de manhã); o `blocosDisciplina` do cartão do ranking leva a linha da contagem do lembrete; manual **`?tipo=lembretes&qual=plano|resumo[&dry=1][&confirmar=1][&agora=HH:MM]`** exige `CRON_SECRET`, sem `dry` marca e envia, resposta só com contagens. **Tela:** `public/js/15-alertas.js` — **`logAcao`** põe o evento numa fila (memória + `localStorage jirainsight_acoes_fila_v1`, teto 200) com `i` próprio e `acoesEnvia` sobe em lotes de 50 com debounce de 1,5 s, nova tentativa em 60 s e `keepalive` ao esconder a aba; `abreLogAcoes`/`laCarrega` = modal com 7/30/90 dias (`[data-la-per]`), filtros `#la-pessoa`/`#la-acao`/`#la-busca`, linhas "enviando…" da fila e o legado em `#la-legado` ("Anteriores"); `public/js/11-ranking.js` conta as ações do período pelo servidor (`rkAcoesGarante`, TTL 5 min) mais o legado e as pendentes; `public/js/31c-lembretes.js` (prefixo `lmb`, `lmbCardHTML` = `#lmb-card` "⏰ Meus lembretes" com `[data-lmb-on]`, `[data-lmb-hora]`, `[data-lmb-testar]`, `[data-lmb-retry]`, e `lmbTimeHTML` = `#lmb-time` com `#cf-lemb-plano-ativo/-hora` e `#cf-lemb-resumo-ativo/-hora`; o leitor `lmbCfgTela` nunca cria `cfg.lembretes`, só o setter `lembCfgSet` cria e faz UMA `salvaCfg()`); tipo de push **`lembretes`** no `31b-push.js` e no `push.js`; `public/js/16k-parcerias-orfas.js` (prefixo `pto`, `ptoAbre`, modal `#pto`; botão `[data-ptg-orfas]` e selo "fora da equipe" na 🗓 grade, só para quem pode). **Textos das mensagens** em `lembPlanoMsg`/`mtpResumoMsg` (push sem link, e-mail nem R$; DM do Teams com o link do app e a linha "Para mudar o horário ou desligar: ⚙️ Central de configurações › ⏰ Meus lembretes."). **REGRAS que ficam:** (a) **`salvaCfg()` só sobe quando a cfg mudou** — guarda `cfgIgual(cfg,_cfgBase)` no `salvaCfgRemota` (01): chamada sem mudança é no-op, então os `salvaCfg()` espalhados depois de `logAcao(…, false)` não regravam mais a configuração inteira; (b) **histórico = `logAcao`, nunca `cfg.auditoria`** (campo só de leitura para o legado; tela nova que registre ação chama `logAcao` e ponto); (c) **lembrete novo = uma linha em `LEMB_TIPOS` + uma fase no cron; a marca (`lembReivindica`) vem ANTES do envio** — dois tiques ao mesmo tempo disputam a mesma linha por escrita condicional ao `updated_at` e quem perde sai com a lista vazia; o pior caso é um lembrete perdido, nunca em dobro; (d) **nota do ⏳ = `mtpQualidade` nos dois lados** (`09b-meu-tempo.js` e `api/_lib/meuTempo.js`), preso pelo gate de paridade `scripts/check-meutempo-paridade.mjs` (13 conjuntos, entrou no `npm run check`; 2 mutações reprovadas de propósito) — mexeu num, mexa no outro; (e) o lembrete e o resumo só saem em dia útil, fora de ausência e vigência, e a resposta de qualquer rota/cron traz **só contagens** (nenhum nome). **Defeitos achados:** (1) as entradas de `cfg.auditoria` **não tinham `id`**, então a mescla de três vias perdia ações de uma pessoa quando duas registravam ao mesmo tempo (agora cada evento tem `i` e vive fora da cfg); (2) em `public/js/09b-meu-tempo.js` um comentário `//` no MEIO da linha engolia `if(!w.e) segSemEpico+=s;` — a parte "épico" da nota de qualidade valia sempre 15 e o aviso/dica do épico nunca apareciam; agora quem tem horas sem épico vê a nota real (ex.: 78% das horas sem épico → de 100 vira 89); (3) horas de um projeto removido do contrato não apareciam em lugar nenhum da grade e a rota nem deixava apagar (R299). **Testes** (fora do repo, scratchpad `r296-r210-r103/`, fixtures `fixture-base.mjs` + `roda.sh`, `servidor-acoes.mjs`, `servidor-lemb.mjs`, `servidor-orfas.mjs` + `orfas-roda.sh`, `sb-falso.mjs`; contagens REAIS): `acoes-servidor-test` (`node --test`, 35 — 32 falham no código anterior) · `acoes-tela-test` (Playwright, 67 asserções — 51 falham antes) · `lemb-servidor-test` (62 — 57) · `lemb-tela-test` (Playwright, 106 — o código anterior aborta no 1º elemento ausente) · `resumo-servidor-test` (35 — 32) · `meutempo-invar-test` (18 — 12) · `orfas-servidor-test` (57 — 49) · `orfas-tela-test` (Playwright, 64 — 17 falham e blocos abortam) · gate `check-meutempo-paridade` (13 conjuntos, 2 mutações reprovadas). **Ficou de fora (roadmap):** R327 (tirar `cfg.auditoria` da config de vez e o servidor recusar cliente que ainda grava nela), R328 (histórico: exportar, filtrar por projeto, contagem do ranking além de 180 dias), R329 (resumo semanal com parágrafo de IA e tendência de 4 semanas), R330 (gestor ver os nomes dos lembrados na 🧭 — só se o usuário quiser; ele escolheu só a contagem), R331 (♻ restaurar da lixeira dos órfãos, liga ao R300); R004, R018, R021, R213, R209, R211, R300 e R301 reescritos. **Jira:** R296 = História JI-801 (épico JI-307), R210 = JI-491 (JI-308), R103 = JI-368 (JI-303), R299 = JI-788 (JI-305). **Notion:** processos TI-14-015 (Configuração), TI-14-016 (Integrações), TI-14-025 (📆 Hoje), TI-14-012 (Análises, ⏳ Meu tempo), TI-14-028 (iPad/push) e TI-14-030 (Parceiros). **Não verificado em produção:** a projeção JSON do PostgREST (`select=n:data->n`; há queda para `select=data`), o atraso do cron do GitHub (o lembrete tem janela de 150 min exatamente por isso) e o webhook de DM do Teams. **[Manual step]s:** ligar os lembretes do time na ⚙️ Central e escolher as horas; depois do merge rodar `?tipo=lembretes&qual=plano&dry=1` e `&qual=resumo&dry=1` com o `CRON_SECRET`; conferir que `TEAMS_DM_WEBHOOK_URL` está na Vercel e usar o "Enviar um exemplo" do cartão ⏰; abrir o 🧹 Órfãos de cada contrato real. **Risco:** aba aberta com o JS anterior ainda empilha em `cfg.auditoria` até recarregar (R327). **Revisão independente (mesmo dia, 9 achados corrigidos):** o evento do histórico guarda `a` (accountId de quem fez) e o envio só leva os da identidade atual — sem identidade o evento não entra, mais de 7 dias sai, o `a` não vai no POST e o ranking/modal só contam os pendentes meus · a fila do `localStorage` é gravada unindo por `i` com o que outra aba gravou · o `logAcao` dos órfãos vem ANTES de conferir `ptoAberto()` e o 409 de conflito traz `parcial:{movidas|apagadas,h,meses}` ("Parte foi feita: N células") · `orfas-mover/apagar` sem `dry` exigem `n` inteiro ≥ 0 · lembrete entregue só por push conta (`pushEnviaPara` devolve `okIds`; só-push sem inscrição não conta) · recusa do servidor à chave `lembretes` desfaz `cfg.lembretes` e avisa · preferência que falha desfaz só o campo dela · `acoesConta` pagina (10 páginas/mês) e devolve `truncado` (o ranking diz "⚠ contagem parcial") · recuperação de segunda do resumo só com cursor não vazio e o limite de 2 tentativas vale para a semana inteira (`previas`). Limites conhecidos (não corrigidos): resumo em time muito grande (leitura > ~25 s não envia nada naquele tique — R332) e ausente no dia do envio fica sem o resumo da semana, de propósito. Documento: `docs/lembretes-historico-orfaos-2026-12-06.md`.
- **🛠️ AMS do parceiro: pré-apuração pelos chamados do Jira (R108, 2026-12-03, a pedido do usuário: "os chamados de AMS das consultorias já têm as horas apontadas no Jira antes de a planilha do parceiro chegar — avaliar uma pré-apuração, substituída pela oficial quando a planilha for importada"; planejado por um modelo e executado por outro mais barato em 4 tarefas — motor, tela, grade/Odoo/caixa, aceite —, plano em `r108-plano/plano-fable.md` no scratchpad):** diagnóstico — a frente 🛠️ AMS previa só pela estimativa mensal (`f.estMes`), não tem profissional alocado (o realizado da grade exige alocação) e o Jira era só a dica ▫ casada pelo projeto INTEIRO; no DCP só 5 de 16 chamados seguem "Cast > Axia | INC…" (há RITM sem prefixo, números de 6 dígitos de outro sistema, reunião, não faturável), nenhum usa label/componente/Organização — um filtro só por prefixo perderia horas reais. **Decisões do usuário (todas as recomendadas):** **D1a** regra por texto no título + revisão ticket a ticket lembrada · **D2a** botão "Gravar como pré-apuração" que substitui a estimativa na previsão do ciclo, nas 🧾 próximas notas, no 💰 caixa e na comparação do Odoo, sempre marcada **◇ pré** (nunca "apurado") · **D3a** horas FATURÁVEIS dos chamados da frente, de quem apontou (por pessoa e chamado; subtarefa soma no principal; não faturável fora e informado) · **D4a** a oficial SEMPRE substitui a pré, a pré nunca sobrescreve oficial, a tela mostra a diferença Jira × oficial, ciclo em andamento = pré parcial até hoje + estimativa do resto. **Modelo (tudo na `cfg`, nenhum worklog nela):** `f.jira = {termos:'Cast > Axia; INC0', tk:{'DCP-14':1,'DCP-1':0}}` só em frente `ams` (`termos` = trechos do título separados por `;`, sem acento/caixa; `tk` = SÓ as exceções decididas à mão, 1 entra · 0 ignora nesta frente, como mapa para a mescla de três vias; teto `PC_PRE_TK_MAX`=300; leitores NÃO criam `f.jira`, só os setters `pcPreTermosSet`/`pcPreTkSet` e quem chama faz `salvaCfg()`; `pcCopia` leva os termos e não as exceções) e a pré gravada é **`c.apur[ym][fid] = {h, fonte:'jira', pre:true, n, em, por[, parcial, ate]}`** — o MESMO lugar das apurações, por isso `pcFrPeriodo`, nota, Odoo e caixa não mudaram de conta; a leitura do Jira só vive em memória (`estado.parcerias.pre`, TTL 5 min). **Funções:** no 16h (puras) `pcPreNorm`, `pcPreRegra`/`pcPreRegraCom`, `pcPreCasa`, `pcPreFrentesDoProjeto`, `pcPreDonoDe`/`pcPreDonoLista` (a MESMA classificação da dica ▫ da grade), **`pcPreCalc(c,f,per,tempo,o)` = fonte ÚNICA** (dono do chamado: `tk=1` › termo em exatamente 1 frente › ninguém; `tk=0` tira o termo desta frente; 2 frentes disputando = `conflitos`, não soma em nenhuma; só `w.p===f.proj` e dia em `[ini, min(fim,hoje)]`; faturável = `w.f` que o servidor já calcula "tipo E tipo do pai"; soma em segundos; resposta de `/api/tempo` que não é `custom` ou não cobre o ciclo = `fora-da-leitura`, nunca um número), `pcPreGrava` (não chama `salvaCfg`; `motivo` oficial · vazio · sem-regra), `pcApurOficial`; no 16b `pcFrPeriodo` devolve `pre`, `pcPlanejamentoFrentes` `nPre`/`soPre`, `PC_FONTE_ROT.pre`; **invariantes testados** I1 contrato sem `pre` e sem `f.jira` = JSON idêntico ao de antes (+ pixel-diff 0 da 🗓 e da 🤝 só com alocação) · I2 pré não sobrescreve oficial · I3 oficial vence sempre (`pcImpMescla` → `acao:'troca-pre'` para planilha parcial ou completa, modal ✔ apurar com a pré como placeholder — digitar o MESMO número grava a oficial —, ✔ Apurar pelo timesheet) · I4 pré completa NÃO trava o realizado de quem não é gestor (`pcGradeValida` e `parcApurFechada` do servidor `&& !pre`) · I5 ciclo em andamento `{parcial, ate:hoje}` · I6 Σ chamados = Σ pessoas = h e chamado nunca em duas frentes. **Tela** `public/js/16j-parcerias-pre.js` (prefixo `ppa`, modal `#ppa`, `ppaAbre(cid,fid,ym)`, estado `_ppa` zerado ao fechar, todo redesenho depois de `await` confere `ppaAberto()`): campo "Reconhecer no Jira" (`[data-pc-fr="cid|fid|jiraTermos"]`) em ⚙️ Dados do projeto da frente AMS, linha `.pc-pre-l [data-pc-pre-l]` + botão `[data-pc-pre]` no cartão (sem `f.proj`: "vincule ao projeto do Jira"), botão por ciclo na tabela 🧾 Previsão e apuração por ciclo (`data-pc-pre="cid||ym"`, marca `.pc-fc-pre` ◇ e aviso `.pc-so-pre`) e na faixa da 🗓 grade (`[data-ptg-pre]`, que também faz a dica ▫ da frente AMS com regra contar só os chamados da frente); no modal `[data-ppa-tot]`, ✅ `[data-ppa-tk]` (`[data-ppa-tira]`), ❓ `[data-ppa-sem]` (`[data-ppa-inclui]`/`[data-ppa-ignora]`), ⚠ `[data-ppa-conf]`, 🚫 `[data-ppa-ign]` (`[data-ppa-volta]`), `[data-ppa-nf]`, `[data-ppa-trunc]`, `[data-ppa-parcial]`, `[data-ppa-oficial]` (sem botão de gravar), `[data-ppa-gravar]` (UMA `salvaCfg()` + `pcLog` + `logAcao('parc-pre-apurar')`), `[data-ppa-salva]`, `[data-ppa-limpa]`; **nada grava antes do botão** (incluir/ignorar/termos mexem só em `_ppa`); 🧾 Odoo (16c) marca o item `◇ pré`, a descrição diz "pré-apuradas pelo Jira" (nunca "apuradas") e há aviso `.pc-plano-pre` antes do Aplicar (não bloqueia; o campo `pre` não vai ao servidor do Odoo); 💰 caixa (16f) marca `.pc-cx-pre` com legenda. **Leitura:** `GET /api/tempo?desde&ate` do ciclo (a MESMA URL da grade, divide o cache), só ao abrir o modal — nada é lido ao desenhar a 🤝; `nocache=1` só no ↻ e em `tkNocacheHoras()`; o único ajuste de servidor é `meta.truncado` em `api/tempo.js` (sem função nova). **Permissões:** ver = todos; gravar = `pcPodeEditar()` (sem identidade pede e continua). **Revisão do orquestrador:** a legenda "◇ pré-apuração pelo Jira" da tabela por ciclo só aparece com pré (`temPre||P.nPre`), senão mudava a 🤝 de quem não usa. Sem vista nova (NAVCAT, ABAS, menus e `AJUDA_MAPA` intactos); `GUIAS.parcerias` e `GUIAS.parctime` ganharam passo. **Testes** (fora do repo, scratchpad `r108-plano/`, `roda.sh <porta> <teste>`, fixture `servidor-r108.mjs` + `dcp-fixture.mjs` com o conjunto DCP): `r108-modelo-test` (node + vm, 129 — invariância por JSON contra o 16b/16h anteriores em 6 contratos), `r108-servidor-test` (`node --test`, 8), `r108-revisao-test` (Playwright, 36), `r108-tela-test` (Playwright, 97), `r108-grade-test` (Playwright, 72) e `r108-e2e-test` (Playwright, 75, duas pessoas: termos → pré do ciclo fechado → previsão/notas/caixa → Odoo → ciclo seguinte por outra pessoa → planilha parcial e completa → pré recusada → ↺ oficial e regravar → duas sessões na mescla de três vias → celular 390 por toque); regressão `parc-modelo` 148, `parc-servidor` 45, `parc-cadastro` 116, `parc-fontes` 75, `parc-digitado` 10, `ipad-negocio` 379, `contratos-manut` 122, `menus` 186, `check-rentab-paridade` e `check-kpi-paridade` verdes. **Revisão de código (mesmo dia, 8 achados corrigidos):** só disputam o chamado as frentes VIGENTES no ciclo (`pcPreVigente`; contrato renovado/⧉ não conflita com o antigo; conflito entre contratos leva o `PC-00n` no nome) · `pcNotasPendentes` leva `nPre`/`soPre` e as 🧾 Próximas notas e o 🏠 Fechamento mostram o chip "◇ pré-apuração — falta a oficial" · `data-pc-pre` abre o modal sem identidade (antes do `if(!gestor)`) · `pcApurMesclaGuarda` (chamada no `cfgAdotaRemoto`, 01, com a base) impede o híbrido pré × oficial na mescla — vale a oficial inteira, salvo quando a oficial veio da base sem mudança e o outro lado gravou a pré (tirou a oficial de propósito) · ↻ que falha mantém o aviso com dados antigos e desliga o gravar · o texto digitado em "Reconhecer no Jira" é rascunho (`_ppa.rasc`) · a grade (`ci.preH`) e o resumo do cartão (`T.pre`) separam "◇ pré" de "✔ apurado" · a pré guarda `ks` (chamados usados), "Salvar só as escolhas" a refaz na mesma gravação e `[data-ppa-sobrepoe]` avisa chamado que mudou de frente. Teste `r108-revisao-test` (Playwright, 36; 24 falham antes; R4e–R4f são da conferência do orquestrador). **Ficou de fora (roadmap):** R310 (linhas por pessoa e dia do AMS na grade a partir do Jira), R311 (pré automática no fechamento do ciclo + aviso "ciclo fechou sem planilha", cron), R312 (casar por label/Organização/"Número do Chamado Cliente" e convenção de nomes do DCP; podar `tk`), R313 (conferência chamado a chamado Jira × planilha e vários ciclos de uma vez); R053, R107 e R302 reescritos. **Risco:** aba aberta com o JS anterior não conhece `pre` (trataria a pré completa como apuração fechada) — some ao recarregar. Documento: `docs/ams-parceiro-pre-apuracao-2026-12-03.md`. **Notion:** processo **TI-14-030** (Parceiros). **[Manual step]:** no contrato da Cast, vincular a frente AMS Axia ao projeto DCP e preencher "Reconhecer no Jira"; decidir com o time a convenção de título dos chamados do DCP (parceiro > cliente | nº); classificar DCP-14, DCP-16, DCP-3/4 e DCP-1 na 1ª pré-apuração real.
- **🤖 Bot do Teams: apontar horas e consultar pelo chat (R116, 2026-12-02, a pedido do usuário; planejado por um modelo e executado por outro mais barato em 3 tarefas — servidor, tela, entrega — plano em `plano-r074-r116/plano-fable.md` no scratchpad):** o bot do Teams (2026-09-01, `botHandler` do `api/teams.js`) só criava tickets e o "⏱ Apontar" da prévia saía "no usuário do bot". **Decisões do usuário (todas as recomendadas):** **D1** o bot **NUNCA grava worklog** e nunca guarda token — "aponte…" cria um **convite para si mesmo** (a mesma linha de um convite de reunião em `jirainsight_convites`, `criado_por:'bot:teams'`, endereçada a quem pediu) que a pessoa confirma com **1 clique** no 📥 Inbox/⏱ Apontar, e o worklog sai **no usuário dela**, com o token dela e passando pela 🚧 trava do planejamento · **D2** "quanto eu apontei…?" é respondido **onde foi perguntado**, inclusive no canal (leitura pela conta de serviço, só as horas de quem perguntou, sem R$) · **D3** "responder a cobrança" fica fora (R004/R118, que citam o bot). **Regra de ouro:** intenção de horas **só com verbo no início + chave de ticket + tempo**; texto sem a chave segue para o mágico (criar ticket), como sempre — `botHorasIntent` devolve `null` e o `botHandler` segue o fluxo antigo. **Gramática:** `aponte|apontar|aponta|lance|registre… <tempo> no|em <CHAVE> [ontem|anteontem|segunda…domingo|dia 28|28/11|28/11/2026] [: comentário | - comentário]` (tempo `2h`, `1h30`, `45m`, `1:30`, `meia hora`; sem dia = hoje); consulta `quanto eu apontei hoje|ontem|na semana|semana passada|no dia X`, `quantas horas eu tenho/fiz…`, `minhas horas`, `meu dia`. **Validações** (cartão "🤖 Não apontei" com o motivo): ticket conferido no Jira pelas credenciais do bot (inexistente/sem permissão = recusa; concluído = aviso), **1 min a 24 h**, dia futuro recusado, **até 30 dias atrás** (`BOT_HORAS_MAX_DIAS`), total do dia (apontado + pendentes no Inbox + este) **> 24 h recusa** e > 12 h avisa, **pedido repetido em 10 min não duplica** (`BOT_HORAS_DUP_MS`, o cartão diz "Já está no seu Inbox"). **Código:** `api/_lib/botHoras.js` (fonte ÚNICA, formato v1 no cabeçalho: `botHorasIntent` PURA, `botHoras`, deps trocáveis em `BOT_HORAS_DEPS`); `api/apontar.js` exporta `conviteProprio` (insere o convite próprio), `convitesPendentesDe` (o SELECT dos pendentes, agora único entre o `GET ?convites=1` e o bot) e `CONVITE_ORIGEM_BOT`; `GET /api/apontar?convites=1` passou a devolver **`origem:'bot'`**; `api/criar.js` só exporta `magicoTempoSeg/magicoTempoFmt`; `api/teams.js` só mexe na seção BOT (chamada `botHoras(...)` antes do mágico e 2 linhas na ajuda do bot) — sem função serverless nova. **Tela:** selo **`.cv-bot` "🤖 pedido seu no Teams"** no lugar do "por …" nos convites do 📥 Inbox (19) e do ⏱ Apontar (13). **Nota de confiança:** o e-mail de quem pergunta vem do **fluxo do Power Automate** (`usuario.email`), autenticado pelo segredo do bot; quem tiver o segredo poderia se passar por outra pessoa — o pior caso deste desenho é **um convite pendente que a vítima recusa** (nunca um worklog), e a consulta devolve horas já visíveis no ranking. **Ficou de fora (roadmap):** R308 (lançar direto pelo Clockwork depois do "sim" — zero cliques, exige `CLOCKWORK_ESCRITA=1` validado, pula a trava e, com o segredo vazado, lançaria horas como qualquer pessoa; decisão pendente), R309 (sem a chave do ticket, várias linhas, "o de sempre"); R004 e R118 reescritos (a cobrança individual deve levar o exemplo do bot e o link do Inbox), R289 cita o convite próprio. **Testes** (fora do repo, scratchpad `plano-r074-r116/`): `bot-horas-test.mjs` (`node --test`, 37 — 32 falham no código antigo; os 5 guardas G1–G5 passam nos dois) e `bot-tela-test.mjs` (Playwright, 18 asserções, fixture `servidor-bot.mjs`, `roda-bot.sh 8807`; 7 falham no front antigo). Documento: `docs/bot-teams-horas-2026-12-02.md`. **Notion:** processos **TI-14-018** (principal, o bot) e **TI-14-007** (convite próprio no apontamento). **[Manual step]:** confirmar que o fluxo do Power Automate manda `usuario.email` e testar de verdade "aponte 15m no <ticket de teste>" e "quanto eu apontei hoje?".
- **📋 Plano aprovado ou devolvido no 📥 Inbox + motivo no Teams (R074, 2026-12-02, a pedido do usuário):** desde 2026-11-09 o dono do
  plano recebia DM do Teams + push quando o gestor decidia, mas o texto não levava o motivo e o 📥 Inbox não mostrava nada (só os cards
  da Início). Decisões do usuário — **(1)** a DM do Teams leva o **comentário do gestor (≤ 300 caracteres + "…") e o nome de quem
  decidiu**; o push segue SEM o comentário (tela bloqueada) · **(2)** plano **aprovado** também aparece no Inbox e conta no selo até
  "✓ Visto"/abrir ou 7 dias · **(3)** **devolvido** fica até reenviar, dispensar (✕) ou 21 dias · **(4)** o "visto" mora **no servidor,
  por pessoa** (vale em qualquer aparelho). **Servidor:** `api/_lib/planAviso.js` (funções PURAS, formato v1 no cabeçalho): `planDecisoesDe(rows,
  vistos, agoraMs)` → `{chave:"<planoId>|<emISO>", id, semana, status, em, por, comentario(≤800), versao}` (só o status ATUAL com o `em` dele,
  fora vistos e velhos, devolvido antes de aprovado, teto `PLAN_AVISO.MAX`=12), `planVistosMescla` (valida `RE_CHAVE_DECISAO`, poda 60 dias e 40
  chaves), `planTextoTeams`, `planNomeDe` (tira e-mail; vazio = "gestor"); no `api/config.js`: `planDecisoesMinhas` (lê os planos + a linha de
  vistos em paralelo) e `planAvisoMsgs` (monta o Teams COM comentário e o push SEM). O `acao:'meu'` devolve **`decisoes`** (`null` = não consegui ler;
  o plano responde mesmo assim); **`acao:'visto' {chaves[≤20]}`** fica ANTES da seção só-de-gestor, qualquer identificado, grava só a PRÓPRIA linha
  **`planav_<accountId>`** em `jirainsight_config` (`{v:1, vistos:{chave:ISO}}`, nunca a `default`, merge-duplicates). **Tela:** nenhuma leitura nova
  no boot — o Inbox reusa o MESMO `meu` da Início via `mpGaranteMeu` (04, guarda `mp.decisoes`, só quando a resposta traz lista); `mpDecisoes()` é
  leitor, `mpTiraDecisoes(plano)` tira a decisão ao enviar/retirar/reabrir; no 19, `inboxPlanoDecisoes()` (filtra o Set otimista `estado.inbox.pdVistos`),
  `inboxZeraPd()` (identidade trocada/esquecida zera tudo), `inboxPdVisto(chave)` (otimista, desfaz com aviso se o POST falha), seção **`#ib-pd`** (a
  PRIMEIRA do Inbox; `[data-ib-pd-abre]` → "Corrigir e reenviar →"/"Abrir o plano →", aprovado aberto já conta como visto; `[data-ib-pd-visto]` ✕ no
  devolvido, "✓ Visto" no aprovado; comentário do gestor só por `esc`), selo, KPI "📋 Decisões do seu plano" e `ABAS_N.inbox`. Na Início, "📥 Convites e
  aprovações" desconta a decisão DEVOLVIDA da semana atual (já conta no 💬 e no 📋 — não triplica). **Defeito achado:** o `.cv-lista` do modal de
  convite tinha `max-height:190px` com rolagem e cortava a 2ª decisão — `#ib-pd .cv-lista` anula (app.css); CSS móvel e iPad no bloco do grupo inbox.
  Testes (scratchpad `plano-r074-r116/`): `r074-servidor-test` (`node --test`, 21 — 20 falham no código anterior) e `r074-tela-test` (Playwright,
  33 asserções, fixture `servidor-r074.mjs`, `roda.sh 8805`; 15 falham no código anterior). Processo Notion: **TI-14-011** (Planejamento semanal e
  aprovação) atualizado. Roadmap: R074 entregue (saiu); R307 novo (histórico das decisões e resposta ao gestor pelo Inbox). Documento:
  `docs/plano-decisao-inbox-2026-12-02.md`.
- **🔔 Aviso no Teams do que a sincronização fecha ou reabre (R243, 2026-12-02, a pedido do usuário: o dono do roadmap quer saber quando o Jira
  muda sem ele ver; decisões — DM ao responsável das Histórias, hoje o Diego; avisa cancelou, reabriu, entregou-por-saída, freio 409 e criação
  em massa ≥ 10; sem teto de criação na 1ª rodada real: ≈60 Histórias novas no JI-307 com `sem-area`, classificadas por área depois):**
  (1) **Quem recebe:** `avisaTeamsDM` (o mesmo fluxo `TEAMS_DM_WEBHOOK_URL` dos convites) para `RJ_DONO` = `ROADMAP_JIRA_RESPONSAVEL` (accountId; padrão
  o do Diego); `ROADMAP_AVISO_EMAIL` (opcional) dispensa a busca do e-mail no Jira. (2) **Quando:** só em chamada que ESCREVE (sem `dry`) e só com um
  dos 5 gatilhos — `cancelar`, `reabrir`, `entregue` (saída), freio 409 (`bloqueado: saidas|edicoes`) ou `criar ≥ RJ_AVISO_CRIAR_MIN` (10);
  `rjAvisa` roda em `api/teams.js` depois do `rjSincroniza`, e o aviso lê só o que ESTA chamada fez (`rjEventosDe`), por isso cancelar/reabrir/entregue
  são únicos por natureza (a História só muda uma vez). (3) **Conteúdo:** só ids `R###`, chaves `JI-n`, contagens e o link de uma JQL — **nunca
  título, descrição ou segredo** (`rjAvisoMsg`; até 30 ids por grupo, o resto vira "+N"). (4) **Dedupe do freio:** assinatura (motivo + ids,
  `rjFreioAssin`) + dia em `teams_estado.roadmapJiraAviso.freio` — o 409 repete enquanto o corpo repetir, o aviso sai 1× por assinatura e dia
  (`freio-ja-avisado`). (5) **Não perder:** aviso que não saiu grava os ids em `teams_estado.roadmapJiraAviso.pend` (teto 100 por grupo) e a
  próxima chamada que escreve os soma (`rjEventosSoma`). (6) **Nunca derruba a sincronização:** `rjAvisa` não lança e não muda o HTTP; a resposta ganha
  `aviso:{enviado, motivo, n}` com motivo ∈ `''` · `dry` · `nada` · `freio-ja-avisado` · `sem-tempo` · `tempo` · `sem-webhook` · `sem-email` · `falha` ·
  `erro` (teto de 4,5 s no envio e orçamento da função de 60 s). `dry=1` não envia, não lê nem grava estado: devolve `aviso.previa` (título e texto).
  A CI (`roadmap-notion.yml`) imprime `aviso:{enviado,motivo,n}` e uma linha `::warning::` quando o aviso não saiu. (7) **Teste** (fora do repo,
  scratchpad `roadmap-aviso-plano/roadmap-aviso-test.mjs`, `node --test`, 20 casos). Documento: `docs/roadmap-jira-2026-12-02.md`. **[Manual step]s
  ainda abertos:** JI-525 (secret `CRON_SECRET` no GitHub), JI-526 (rodar o job `jira` com `dry=1` depois do merge e conferir contagens e `aviso.previa`),
  JI-527 (criar a variável do repositório `ROADMAP_JIRA_ESCREVER=1`) e JI-528 (status Cancelado no fluxo do JI, R240). Desdobramento: R306.
- **🎫 Roadmap do app → Jira, manutenção automática (escrita em 2026-11-18 no PR #233, que nunca foi mergeado; ENTREGUE na `main` em 2026-12-02, portada para a main de hoje, a pedido do usuário: "Sincronize o roadmap do Notion com o Jira, crie e
  mantenha sincronizado os dois; se não formos criar determinada funcionalidade do roadmap nós cancelamos no Jira"):** decisões do usuário —
  um **ÉPICO por área do app**, uma **HISTÓRIA por item do roadmap** (resumo `R### <título>`, rótulos `dexterity-hub`, `roadmap`,
  `roadmap-R###`), **SUBTAREFAS** com a construção; **cancelado = Feito + resolução "Won't Do"** (ou "Não será feito") **+ rótulo `cancelado`**
  (o fluxo do JI não tinha status Cancelado — **desde 2026-12-25 (R240) o cancelado é o status Cancelado, sem rótulo, e as transições são
  escolhidas pelo DESTINO: ver o bullet "🎫 Roadmap → Jira: transições por destino" no topo, que manda onde este diverge**). A carga inicial (épicos JI-303..JI-310, uma História por item)
  foi feita pelo MCP; esta entrega é a **manutenção**. (1) **Lib `api/_lib/roadmapJira.js`** = fonte ÚNICA (formato e regras no cabeçalho; deps
  trocáveis em `RJ_DEPS`, como `DISC_DEPS`): `rjPlano(itens, historias, saidas)` (PURA: ações `criar` · `transicao` · `rotulo` · `resumo` · `desc` ·
  `adotar` · `entregue` · `cancelar` · `reabrir` + `avisos`), `rjLeHistorias` (JQL `project = JI AND labels = roadmap AND labels = dexterity-hub AND
  issuetype = "História"`, paginada, pede a propriedade `dexhub.roadmap`; **lança se a leitura vier cortada**), `rjAplica` (em série, pausa curta,
  `AbortSignal.timeout(8 s)` em CADA chamada ao Jira, orçamento de 55 s contado do INÍCIO da requisição: a ação só começa se `agora + pior caso
  dela (chamadas × 8 s)` couber — o que sobra vira `avisos.adiadas` e a CI repete (20 s depois, máx. 3 vezes, repassando `criadas:{R###:JI-n}`; `criar` ainda
  faz uma busca ESPECÍFICA pelo rótulo `roadmap-R###` antes, porque a listagem pode não mostrar o recém-criado) —, Retry-After não numérico = 1 s; 429 só é retentado se `agora + espera + timeout` couber nos 55 s — senão a ação e as seguintes vão para `adiadas` (`avisos.motivo429`), sem virar erro, erro num item não para os outros, devolve só contagens + ids `R###`), `rjSincroniza` e
  o parser `literalDe`/`leRoadmapApp` (o `roadmap-notion.mjs` o importa). **Regras do plano:** item sem história → `criar` no épico **JI-307** com
  `sem-area` (já com a propriedade); `fazendo` + A fazer → transição para "Em andamento" (pelo destino; era o id 21 do fluxo antigo); `planejado`/`avaliacao` com a história em andamento **não rebaixa** (só
  aviso); `avaliacao` ↔ rótulo `em-avaliacao` **só em História que ainda não começou** (nunca em andamento nem Feita);
  **SAÍDAS EXPLÍCITAS:** só vira `entregue` (em andamento → concluído direto; se a transição não gravar resolução, tenta "Done"/"Itens concluídos") ou
  `cancelar` (A fazer → status **Cancelado** com o "Motivo do cancelamento", sem rótulo; num fluxo sem Cancelado: concluído + resolução "Won't Do"/"Não será
  feito" + rótulo `cancelado` DEPOIS da transição; comentário) o item que está em
  `saidas:[R###]` no corpo — a CI calcula a lista pelo diff do ROADMAP entre SHA^ e o SHA (`scripts/roadmap-jira-payload.mjs --antes REF`). História
  aberta que NÃO está no array e NÃO está em `saidas` (ex.: R214–R217, que nunca estiveram no array, ou uma entrega com a História "A fazer"
  esquecida) fica **intocada** e só gera `avisos.foraDoArray` (com os ids); **Feito nunca é tocado**, exceto a cancelada (status Cancelado ou rótulo `cancelado`) que **voltou
  ao array** → `reabrir` (transição para "A fazer" — ou para "Em andamento", quando o fluxo não tem essa volta — **e PUT `resolution:null`**, o Jira não limpa sozinho — recusa vira `avisos.semLimparResolucao` —, tira o
  rótulo, comentário). **Resumo e descrição por PROPRIEDADE:** a propriedade da issue `dexhub.roadmap` = `{h, r}` guarda o hash (só letras e
  dígitos) do último texto que o app mandou; só se reescreve quando o hash do app **muda** em relação à propriedade — nunca se compara com o texto
  do Jira. **Sem a propriedade = ADOTA** (grava o hash atual, ação `adotar`, sempre por ÚLTIMO na lista, e NÃO reescreve; se mais de 50% das Histórias vierem sem ela, a lib lê `GET /issue/{key}/properties/dexhub.roadmap` de uma — se houver valor lá, erro "a busca do Jira não devolve properties"; só 404 é ausência — timeout/403/5xx abortam a rodada): é o estado das 207 Stories da carga inicial (a carga
  usou a descrição do Notion e pôs "Origem: JI-xxx" acima do `---` em 12). A descrição só é reescrita **acima da 1ª `---`**; sem a linha `---` na
  História é só aviso (`semRegua`), nunca reescrita. Nunca apaga nada nem mexe em épico, responsável, subtarefas ou worklogs. (2) **Rota** `POST
  /api/teams?tipo=roadmap-jira[&dry=1][&confirmar=1][&forcar=1]` com `{itens:[{id,s,t,d}], saidas:['R###']}` (até 400; id `^R\d{3,4}$`, s ∈
  fazendo|planejado|avaliacao, t ≤ 300, d ≤ 4000; **`d` vazio em mais de 10% dos itens = 400**, corpo truncado): **exige `CRON_SECRET`** (503 sem a
  env; comparação do Bearer em tempo constante, `crypto.timingSafeEqual`), só POST, sem `dry` exige `confirmar=1`, **não entra no `?cron=1`**;
  resposta `{ok, dry, contagens:{criar,transicao,rotulo,resumo,desc,adotar,entregue,cancelar,reabrir,erros}, ids, avisos}` — nunca título nem
  descrição; 502 com mensagem FIXA (o detalhe só no `console.error`). **Dois freios (409 sem `forcar=1`, e a resposta traz os ids):** saídas
  (entregue+cancelar) acima de 15 **ou** de 20% das histórias; edições (desc+resumo) acima de 25. **`?tipo=` desconhecido em qualquer rota do
  `api/teams.js` = 400** (nunca cai no ranking/cron; conhecidos: aviso, semanal, rentab, kpis, disciplina, bloqueios, ajuda, custos-odoo, roadmap-jira,
  agenda-alerta, prioridades, resumo — rota nova = incluir em `TIPOS_CONHECIDOS`). Sem função serverless nova (12). (3) **CI:** job `jira` do
  `.github/workflows/roadmap-notion.yml`, independente do Notion. **Gatilho:** `deployment_status` (state `success`, ambiente `Production`; `concurrency` fica DENTRO de cada job, e o job só segue se o SHA do deploy for a ponta de `origin/main`) — só
  depois do deploy do SHA no ar, porque a rota é a do site (chamar no `push` rodaria a rota ANTIGA); mais `schedule` diário (rede de segurança, sem
  `saidas`) e `workflow_dispatch` (`dry=1` por padrão; input `antes` = commit de referência das saídas). **Escrita só com a variável do repositório
  `ROADMAP_JIRA_ESCREVER=1`** (Settings › Variables, `vars.*`); sem ela a CI chama com `dry=1` e imprime contagens + os R### de desc/resumo/cancelar/
  entregue. A CI **falha** se a resposta não tiver `contagens` (deploy antigo) e repete a chamada enquanto `avisos.adiadas` > 0 (máx. 3). `BASE` sai
  do secret `TEAMS_CRON_URL` ou `https://jirainsight.vercel.app`; sem `CRON_SECRET` só avisa; o log mostra só contagens e ids. (4) **Teste** (ficava fora do
  repo, scratchpad `roadmap-jira/teste/roadmap-jira-test.mjs`, `node --test`, 51 casos — **perdido com o scratchpad; desde 2026-12-25 os testes moram em
  `tests/roadmap-jira.test.mjs`, `npm test`, dentro do `npm run check`**): `rjPlano`, saídas explícitas (R214–R217 intocadas), freios,
  adoção por propriedade, resolução (reabrir limpa, entregue grava), tempo limite e orçamento, 502 fixo, Bearer, tipo desconhecido, o script do
  payload num repo git temporário e o workflow, além do handler REAL do `api/teams.js` contra um Jira falso por HTTP. **[Manual step]:** criar o
  secret `CRON_SECRET` e a variável `ROADMAP_JIRA_ESCREVER=1` no repositório do GitHub (secret = o da Vercel) e o status **Cancelado** no fluxo do JI.
  **Não verificado contra o Jira real:** o parâmetro `properties` do `search/jql`, o nome do ambiente do deploy da Vercel ("Production") e as
  transições globais 11/21/41 (**deixaram de existir em 2026-12-22**, quando o fluxo do JI mudou — bullet de 2026-12-25 no topo); rode antes um disparo manual com `dry=1`. Desdobramentos no roadmap: R240 (status Cancelado), R241 (chave JI no card do 🗺️), R242 (área
  automática), R243 (aviso no Teams do que o sync fechou — entregue, ver o bullet acima), R244 (esforço estimado × horas por História).
- **🤝 Parceiros → contrato → projeto → timesheet (previsto × realizado por profissional e dia) (2026-11-29, a pedido do usuário,
  que já tinha pedido "algumas vezes": cadastro de contrato com parceiro — parceiro (seleção ou cadastro), vigência início/fim, apuração
  mensal, prazo de pagamento, conta bancária —; contrato ↔ 1..N projetos com profissionais alocados DENTRO do projeto; grade diária por
  projeto como timesheet + planejamento (realizado e previsto por dia); editar a MINHA alocação por dia e em lote por período; "não gere
  telas estáticas: a lógica conecta Parceiro → Contrato → Projeto → Apontamentos diários e a edição atualiza os totais"):** diagnóstico
  (plano em `parceiros-plano/plano-fable.md` no scratchpad): o módulo tinha sido construído **a partir da nota** (contrato → período →
  Odoo → caixa) e o pedido é **a partir do dia** — parceiro e conta eram texto livre, não existia realizado diário (o importador lia dia e
  pessoa e DESCARTAVA), a grade `pcDiarioHTML` era dia × projeto sem profissional, a alocação morava numa gaveta por pessoa e não havia
  "minha alocação" nem lote por intervalo. Decisões do usuário (todas as recomendadas): **D1** realizado = o que a pessoa DIGITA (o Jira
  é dica + "⇩ Trazer do Jira"; a planilha do parceiro também preenche os dias) · **D2** realizado só vira nota pelo botão **✔ Apurar pelo
  timesheet** · **D3** cada pessoa edita as PRÓPRIAS horas (previsto e realizado), gestor/negócio/admin editam todas · **D4** conta
  bancária = **contas DA DEXTERITY** escolhidas no contrato. **(1) Modelo:** `cfg.parceiros[] {id:'pa_<fnv8>', cod:'PA-00n', nome, doc,
  contato, email, obs}` e `cfg.contasBanco[] {id:'cb_<fnv8>', apelido, banco, ag, cc, pix, titular, uso}`; o contrato ganhou
  `parceiroId`, `contaId`, `semFim` e **`c.consultoria`/`c.conta` continuam gravados como ESPELHO** (16c, 16f, 17b e
  `api/_lib/rentab.js` não mudaram); `pcMigraEntidades()` (16b) é determinística (mesmo nome normalizado = mesmo id; roda no render para
  quem pode editar, UMA `salvaCfg()`). Projetos = `c.frentes` (`f.proj` escolhido do Jira); alocação = `c.equipe[].regras[]` com `fr`
  (`pcAlocaNoProjeto`). **Previsto por pessoa e dia** = exceção ao trecho em **`rec.dias[fid][dia]`** (na cfg: nota/Odoo/caixa leem de
  forma síncrona); `pcFrPrevisto` soma **`pcAlocDeltaExc`** (exceção − automático) — **sem exceção o resultado é bit a bit o de antes**
  (teste de invariância contra o 16b anterior); `pcAlocDiaSet` com o valor automático APAGA a exceção. **Realizado** = linhas
  **`pcr_<contrato>_<AAAA-MM>`** em `jirainsight_config` (nunca na cfg), `cel["fid|pid|dia"] = {h,o,por,em,obs?}`, `pid` = accountId ou
  `rc:<rec.id>`, `o` ∈ man · lote · prev · jira · plan. **(2) Servidor** (`api/_lib/parcerias.js`, formato v1 no cabeçalho; ramo
  `parcRota` do `api/config.js`, sem função nova): `GET ?parc=real&contrato=&de=&ate=` (≤ 124 dias) e `POST ?parc=1
  {acao:'lancar', contrato, cels}` (≤ 400; grava as válidas e devolve `recusadas` com `codigo`; 403 quando TUDO foi negado por permissão;
  INSERT/PATCH condicional ao `updated_at`, 3 tentativas) e `{acao:'meus', de, ate}`; identidade por `identidade()` SEM `exigeToken`;
  regras: vigência, frente existe, alocação (fora do trecho = aviso), 0–24 em passos de 0,25, Σ do dia > 24 recusa / > 12 avisa, futuro
  recusado, **célula de outra pessoa ou `rc:*` só gestor/admin/negócio**, ciclo com apuração FECHADA só gestor/admin; nenhum R$ sai da
  rota; `'parc'` em `DADOS_PARAM_PROIBIDO` do `sw.js`. O **previsto e os cadastros seguem sem conferência no servidor** (moram na cfg —
  R045 reescrito). **(3) Motor** `public/js/16h-parcerias-modelo.js` (puro): **`pcGradeCalc(c, {de, ate, frentes, pids, hoje}, real,
  jira)` é a fonte ÚNICA dos totais** (linhas por projeto × profissional com P/R/dica, `porDia`, `porFrente`, `porPessoa`, `ciclos` com
  `vaiNota`, `semLanc`, `tot`; saldo só até hoje; o `c.diario` antigo vira `ajuste` "sem profissional"; invariante Σ linhas.p + Σ ajuste
  == `pcFrPrevisto` por ciclo), `pcGradeValida` (mesmas regras/mensagens do servidor, para avisar antes de enviar), `pcGradePodeEditar`,
  `pcGradeParceiro`. **(4) Tela 🗓 Alocação e timesheet** (`public/js/16i-parcerias-grade.js`, prefixo `ptg`, vista **`parctime`**, 3ª
  aba do grupo `admin` 📑 Contratos; menu Negócio › CONTRATOS e 👤 Meu trabalho › "🗓 Lançar minhas horas em projeto de parceiro"
  `data-acao="parcminhas"`; URL `ptc/ptf/ptd/pte`; card "🗓 Horas de parceiro sem lançar" na 🏠 Início via `pcard`, peso `parc-lancar`):
  parceiro ▾ · contrato ▾ · ciclo ◀ ▶ · projeto(s) · P+R/só P/só R; células `[data-ptg-c="P|R|J"]`, totais `[data-ptg-t]` trocados no
  lugar por `ptgAtualiza()` (nunca `render()` com célula em edição; leitura que chega não apaga célula suja); edição pontual (Enter/Tab/
  Esc/setas/Delete, `parseTempo`), lote por arrasto `#ptg-lote` (Aplicar · Zerar · ↺ automático · Copiar P→R · ⇩ Trazer do Jira, com
  confirmação sobre digitado) e "Aplicar por datas" `#ptg-lf-*`; previsto → `pcAlocDiaSet/pcAlocLote` + `salvaCfg()` com debounce de
  600 ms; realizado → POST otimista em fila; **✔ Apurar pelo timesheet** `[data-ptg-apurar]` (`pcApurSet(c, ym, fid, {h: Σ realizado,
  fonte:'timesheet'})`, ciclo em andamento = `parcial`, reapurar só gestor, confirmação com de → para, aviso Σ realizado ≠ apurado);
  "🙋 Minha alocação" (`pte=1`); celular = lista de dias por pessoa; iPad com colunas `sticky`. **(5) Tela 🤝 Parceiros reorganizada
  (16b):** contratos primeiro, agrupados por parceiro (`.pc-lista`, `[data-pc-grade]` → grade); formulário em 3 passos (① parceiro
  `#pc-f-parceiro` + "＋ Novo parceiro…" que só nasce no salvar, início/fim ou ☐ prazo indeterminado · ② fechamento/nota/prazo/conta
  `#pc-f-conta-id` + "＋ Nova conta…" · ③ projetos e equipe no cartão), obrigatórios conferidos campo a campo (`#pc-f-fb` + foco),
  contrato antigo incompleto abre com "⚠ complete: …"; cada projeto com "👥 Profissionais alocados" e "＋ Alocar profissional"
  (`[data-pc-al-novo]`); a grade antiga `pcDiarioHTML` saiu (o `c.diario` continua somando). **(6) Importador (16e):** além da ✔ apuração
  (IGUAL à de antes), grava cada dia de cada profissional ALOCADO como realizado `o:'plan'` (lotes de 400); recurso sem par / sem
  alocação ficam fora e são contados no resultado; **dia já DIGITADO na grade com outro valor → pergunta antes de trocar**
  (`pcImpFiltraDigitadas`; Cancelar mantém o digitado); falha ao ler/gravar as células nunca impede a apuração. Testes (scratchpad
  `parceiros-plano/`, `roda.sh <porta> <teste>`, fixture `servidor-parceiros.mjs` com `parcValidaCels`/`parcAplica` reais e controle
  `POST /api/_parc {limpar|cfg|cel|wl|falha|lento}`): `parc-servidor-test` (`node --test`, 45), `parc-modelo-test` (node + vm, 148,
  invariância por JSON contra o 16b anterior), `parc-grade-test` (Playwright, 170), `parc-cadastro-test` (Playwright, 116),
  `parc-fontes-test` (Playwright, 75), `parc-digitado-test` (Playwright, 10 — 3 falham sem a pergunta) e `parc-e2e-test` (os 13 passos
  do aceite, duas pessoas); regressão `ipad-negocio` 379, `contratos-manut` 122, `menus` 186, `check-rentab-paridade` e
  `check-kpi-paridade` verdes. Documento: `docs/parceiros-timesheet-2026-11-29.md`. **[Manual step]:** depois do merge, abrir cada
  contrato de parceria real e conferir que a 🧾 previsão por ciclo e o ↻ Sincronizar (comparar) do Odoo não mudaram, e completar parceiro/
  conta/fim que o "⚠ complete" apontar. Roadmap: R299–R305 novos; R039, R045, R057, R107, R108 e R110 reescritos.
- **🔗 Vincular a tickets com todos os chamados (2026-11-29, a pedido do usuário: "amplia essa opção para não somente os projetos do
  projeto tarefas avulsas, mas para todos os chamados"):** a aba 🗂 Reuniões › 🔗 Vincular a tickets (vista `reuvinc`, 24) listava só as
  REUNIÕES de UM projeto (`?projeto=`, padrão RDF — que segue servindo o 🔀 Reclassificar). Decisões: **qualquer chamado, todos os
  projetos** e **abre em "só os meus"**. Servidor: **`GET /api/reunioes?vinc=1&escopo=meus|todos[&accountId=][&proj=]`**
  (`vincAbertos`, conta de serviço; meus = `assignee OR reporter` = o accountId, que vem do navegador como nas outras leituras — R291;
  `processo-administrativo` continua fora; teto 500 ordenado por `updated DESC` com `truncado`; cache de 3 min por escopo+pessoa+projeto
  conferindo a marca de `listas`; cada linha traz `proj/projNome/tipo/reu/resp`). Tela: `estado.reuvinc={escopo,proj,tipo,busca,dados,
  chave,seq}` — 🙋 Meus × 👥 Todos (`[data-rv-esc]`; sem identidade cai em Todos com aviso), projeto (`#rv-projf`, vai ao servidor),
  tipo (`#rv-tipof`: todos · `__reu` · `__outros` · nome exato) e busca na memória; resposta de leitura anterior é descartada (`seq`);
  **reunião → `[data-rv-vinc]` (assistente de sempre); outro tipo → `[data-rv-tft]` → `abreTransferir`** (o assistente de reunião só
  levaria as horas de quem vincula). `tkCampoDaLista` filtra `?vinc=` pela lápide, `tkPoda` poda `estado.reuvinc.dados` e o 23b
  redesenha a aba depois de transferir. Testes (scratchpad `vinc-plano/`): `vinc-servidor-test` (`node --test`, 11; 10 falham no código
  anterior) e `vinc-tela-test` (Playwright, 33, via `login-perf-plano/roda.sh <porta> ../vinc-plano/vinc-tela-test.mjs` — a lista é
  interceptada pelo teste; 11 falham na `main`). Roadmap: R298.
- **🔑 Entrar com a Microsoft + ⚡ gravar mais rápido (2026-11-29, a pedido do usuário: "permita o login com o Microsoft Entra e com
  API do Jira; trabalhe na performance, o app está ficando lento; planeje com o Fable, execute com outro modelo mais barato"):**
  decisões — **D1** a Microsoft IDENTIFICA a pessoa e o **token de API do Jira é pedido 1 vez por aparelho**, só quando ela for gravar
  no Jira, e fica só naquele navegador · **D2** login **opcional** nesta entrega (o que abria sem login continua abrindo; obrigatório =
  R291) · **D3** a lentidão que mais incomoda é **gravar** (apontar, mudar status). Plano e diagnóstico medido no scratchpad
  (`login-perf-plano/plano-fable.md`, `perf-plano/diagnostico.md`), execução em 5 tarefas (T1 servidor·login, T2 servidor·desempenho,
  T3 tela·gravar, T4 tela·login, T5 estáticos com versão). **(1) Login — servidor:** `api/_lib/entra.js` (cliente confidencial, o app
  do Graph: authorize com PKCE S256 + `response_mode=fragment`, troca do `code` no servidor, id_token conferido por inteiro — RS256 pelo
  JWKS, `iss`/`aud`/`tid`/`exp`/`nonce`; as chaves da Microsoft são comuns a todos os diretórios, é o par iss+tid que prova o NOSSO;
  tenant como domínio → emissor pelo documento de descoberta; kid desconhecido relê o JWKS no máximo 1×/min; envs `ENTRA_*` com padrão nas
  `MS_*`, `ENTRA_REDIRECTS`; **só liga com `ENTRA_LOGIN=1`** — as `MS_*` já existem na Vercel e, se bastassem, o botão apareceria para
  o time antes de a URI de redirecionamento estar registrada no Entra) e **`api/_lib/sessao.js` = a porta ÚNICA `identidade(req, corpo, opc)`**: token do
  Jira (corpo ou `x-jira-*`, `/myself` em cache de 10 min pelo digest do par) **ou** a sessão do Hub (`Authorization: Bearer`, HMAC com
  segredo próprio `sha256('hub-sessao|'+(HUB_SEGREDO||ENTRA_CLIENT_SECRET||MS_CLIENT_SECRET))`, `t:'hub'`, 14 dias, **`exp` em ms**; vale
  enquanto a pessoa for usuário ATIVO do Jira; nunca cookie; o token do portal do cliente não vale aqui nem o contrário). `opc.exigeToken`
  = rota que grava no Jira com o token da pessoa → sessão sem token responde **401 `{precisaToken:true}`**; `opc.semConferir` = a própria
  escrita prova a credencial (**nenhuma rota de escrita ganha uma ida ao Jira**: o apontamento simples custa 1 chamada). Jira que recusa o
  token numa escrita (401) → **401 `{precisaToken, tokenInvalido}`** (`respostaTokenInvalido`; 403 = sem permissão, como sempre). Sub-rota
  `?auth` do `api/config.js` (sem função nova): `GET ?auth=cfg`, `POST ?auth=1 {acao:'entra'|'eu'}`, sempre `no-store`, 404 no host do
  portal, 10 tentativas/min por IP. A conta Microsoft casa com o usuário ATIVO do Jira pelo e-mail (`semJira` quando não casa — R292).
  **Rota nova que precise saber quem é = `identidade`; nunca ler `x-jira-*`/`b.token` à mão.** **(2) Login — tela:** a identidade segue no
  `localStorage dexterity_apontar_id_v1` = `{email, nome, accountId, token?, sessao?, sessaoExp?, via}`; `idApontar()` devolve quem tem
  e-mail E (token OU sessão viva) — **`id.token` pode ser `undefined`**: `idTemToken()`, `idSessaoValida()`, `idVia()`, `idBruto()`;
  `idMudou` só conta outra pessoa, token trocado/retirado ou sair. **O embrulho do fetch (01) é o ÚNICO ponto**: injeta o Bearer em todo
  `/api/*` same-origin, tira `x-jira-token` vazio/`undefined`, e num 401 `precisaToken` chama **`idPedeToken()`** (13c, sobreposição
  própria `.lg-bg`, uma por vez, Esc antes do Esc global) e **REPETE o pedido uma vez** com e-mail/token no corpo JSON e nos headers —
  as telas não tratam nada. `public/js/13c-login.js` (prefixo `lg`): `lgEntrar` (state/nonce/verifier só no `sessionStorage` da aba),
  `lgVolta` (o `<script>` do `<head>` tira o `#code=…&state=…` da URL antes de qualquer script; o **state é conferido no cliente**),
  `lgSair` (= esquecer credenciais), e o token digitado sob uma sessão é validado por `?auth=1 {eu}` e **tem de ser da MESMA conta**.
  `abreIdentidade` ganhou o `#id-entra` (consulta `?auth=cfg` ao abrir, nunca no boot). **Cuidado:** chamada em SEGUNDO PLANO a rota que
  exige token abre a sobreposição sem a pessoa pedir — automações e pré-buscas (`agAutoCria`, `agAutoHoras`, `apTrPreBusca`) só rodam
  com `idTemToken()`. `sw.js`: `'auth'` proibido no cache; chave da cópia offline de quem só tem sessão = `sha16(email|'s:'+sub)`.
  **(3) Desempenho — marcas entre instâncias (`api/_lib/marcas.js`):** toda escrita toca `marcas_horas`/`marcas_listas` (duas linhas em
  `jirainsight_config`, em PARALELO com a escrita no Jira — `comMarca`, teto 1,5 s, nunca lança) e `/api/tempo`, `/api/vencimentos` (todos
  os modos) e `/api/atividade` só servem o cache criado depois de `marca + folga` (90 s horas · 15 s listas; dentro da folga, o cache criado
  depois da marca vale 20 s / 5 s — a marca é do TIME inteiro, sem isso ninguém teria cache enquanto alguém aponta). Resposta com
  **`X-JI-Marcas: 1`** → `window.__jiMarcas` → `tkNocache()`/`tkNocacheHoras()` devolvem `false` (acabou o `nocache` de 21 min / 6 min;
  sem o cabeçalho, o comportamento antigo). **Rota nova que escreve = `comMarca([...], fetch(...))`** (worklog → horas+listas; ticket →
  listas). `Server-Timing` (`medeResposta`) nas rotas de horas, tickets, atividade, apontar e transição. Transição com
  **`destino:{nome,categoria}`** (do `listar` daquele ticket) não relê o status (`presumido:true`). Convites: pessoas em paralelo (4) e o
  aviso do Teams junto com o insert. **(4) Desempenho — tela:** `fazApontamento` **não lê nada antes do POST** (total do dia = janela em
  memória + otimista; dia fora da janela = "conferindo…" e a mensagem ganha o total depois; leitura que chega com POST no ar é descartada
  — `ap.gravando`, `apTotalDepois`), `recarregaHoras()` (só `/api/tempo`, sem esqueleto) no `vaiPara`, `planGatePreCarrega()`, status ▾
  com cache de 2 min + pré-busca quando o ponteiro PARA no botão (120 ms) ou no foco, linha concluída em 400 ms, convites 3 por vez, o 📝
  da reunião fecha sem esperar o `agConcluiReuniao`. **(5) Estáticos com versão:** `npm run versiona` (`scripts/versiona-estaticos.mjs`)
  põe `?v=<sha256[:10]>` em cada `/js/` e `/css/` dos `.html`; o gate `check-versoes.mjs` reprova versão ausente/errada — **mexeu em JS ou
  CSS = rodar `npm run versiona` antes do commit**; `vercel.json` dá `immutable` a quem vem com `?v=` e o `sw.js` serve do cache primeiro.
  Testes (scratchpad `login-perf-plano/`, `roda.sh <porta> <teste>`, fixture `convite-plano/servidor-convite.mjs`):
  `login-servidor-test` (`node --test`, 83), `perf-servidor-test` (`node --test`, 87), `gravar-test` (Playwright, 62),
  `t4/login-tela-test` (Playwright, 117), `t4/sw-sessao-test` (9) e os do `t5/`. **[Manual step]:** registrar a URI de redirecionamento
  `https://jirainsight.vercel.app/` (plataforma Web) no app do Entra e SÓ ENTÃO criar `ENTRA_LOGIN=1` na Vercel (+ redeploy) — até lá o
  botão não aparece e nada muda para o time.
  Roadmap: R291–R297; R137, R139, R285 e R287 reescritos. **Revisão do PR #250 (2 achados, corrigidos):** (a) **`precisaToken` = "o
  painel pode REPETIR o pedido inteiro"** — então a rota só responde assim enquanto NADA foi gravado naquele pedido: no lote de
  criação (fatias de 50), token recusado depois da 1ª fatia devolve a resposta de sempre (200 com `criados` + `erros`), senão a
  repetição duplicaria os tickets; a regra está escrita junto do `respostaTokenInvalido`; (b) ação com VÁRIAS chamadas (criar →
  apontar → mudar status) captura a identidade uma vez, antes de a pessoa informar o token — as chamadas seguintes saíam sem ele e
  o painel perguntava de novo: agora, se o token GUARDADO é outro que não o que o pedido levou (`jiTokenDoPedido`), o embrulho
  repete com o guardado sem perguntar; guardado == enviado é o recusado e aí sim pergunta; a resposta do pedido repetido é sempre a
  final (sem laço). `perf-servidor-test` 87, `login-tela-test` 117 (bloco N).
- **⏱ Apontamento do time = as mesmas horas de "Suas horas de hoje" (2026-11-26, a pedido do usuário, com print: o card dizia
  "Diego 40m hoje · 31h45 na semana" e os tiles "1h50" e "37h"):** conferido na produção (`/api/tempo` sem cache da semana) — os
  tiles estavam certos; o card `axCarregaSemana` (08) era lido UMA vez por sessão, do cache de 20 min do servidor, e nada o relia
  (nem o ↻ do topo, nem a virada do dia: a aba estava aberta desde a véspera — colegas com horas hoje apareciam "sem apontar").
  **Regras:** (1) **`axSemEnvelheceu(ax, hoje)`** decide a releitura em segundo plano, SEM apagar a tela: `semSujo` (↻ do topo =
  `carrega(…, forca)` marca; 🔄 do card), virada do dia (`semDia≠hoje` — aí o `ax.sem` sai da tela, "hoje" de ontem não serve),
  `horasDepoisDe(semEm)` (lançamento depois da leitura) e `AX_SEM_TTL_MS`=5 min; releitura que falha com dado na tela guarda
  `semFalhouEm` (1 min sem insistir) e `semErroBg` ("⚠ não consegui atualizar"). (2) `nocache=1` só no ↻/🔄, depois de um
  lançamento e nos 21 min do `tkNocacheHoras()` — TTL, volta à aba e tique respeitam o cache do servidor (é a semana do time
  inteiro no Clockwork). (3) **A MINHA linha usa `minhasHorasPorDia()`** (a janela própria do 13 + o otimista) nos dias que ela
  cobre — o card, "Suas horas de hoje" e "Sua semana" mostram o mesmo número; o `registraExtraDia` continua empurrando no
  `ax.sem` para os dias fora da janela, sem dobrar. (4) `#apr-lido` "lido às HH:MM" = `meta.geradoEm` do servidor (a idade real
  do dado), senão a hora do pedido. (5) Gatilhos: render da Início, `visibilitychange` (> 1 min) e **`axSemTique()`** a cada
  `AX_SEM_TIQUE_MS`=1 min (só Início visível, seção 👥 aberta, sem modal e sem foco em campo da Início). Teste (scratchpad
  `convite-plano/`, `roda.sh 8787 time-test.mjs`, fixture `servidor-convite.mjs`): `time-test.mjs` (Playwright, 21 — 10 falham
  no código antigo: a minha linha × tiles, virada do dia, 5 min, ↻/🔄 sem cache, depois de lançar, falha sem laço, tique).
  R287 reescrito (faltam o 📊 Timesheet e o 🏆 Ranking com a tela aberta). **Revisão do PR #248 (bloco H, 2 achados,
  corrigidos):** (a) a releitura do card trazia as MINHAS horas lançadas noutro aparelho, mas a minha linha seguia presa à janela
  antiga — agora, quando a janela é mais velha que a leitura do time, `estado.apontar.meusLogsVelho` (13) faz o
  `apGaranteMeusLogs` reler (respeitando o cache do servidor; `sujo`/`escreveu` continuam sendo os que pedem `nocache`);
  (b) o `axGaranteMeusLogs` só redesenhava quando as horas de HOJE mudavam — mudança num dia anterior com a janela chegando
  depois do card (🔄) deixava a semana velha; a "foto" agora inclui `apMeusLogs().em`. `time-test` 25 (H1–H2 falham sem a
  correção; a fixture ganhou `opc.lentoDesde/lentoMs`, que atrasa só a leitura com aquele `desde`).
- **🔁⏱ A automação das reuniões recorrentes também lança as horas (2026-11-25, a pedido do usuário: "a automação da criação
  automática dos tickets também aponte as horas para as pessoas que estão convidadas — o CS-892 foi criado sem horas"):** o
  `agAutoCria` (03) só criava o ticket das reuniões de HOJE com regra 🔁 (`cfg.agendaAuto`) ao carregar a agenda — antes de a reunião
  acontecer — e parava. **`agAutoHoras()`** (03) é o segundo tempo: quando a reunião TERMINA (`agTerminou`; hora é fato, não previsão —
  o 📝 também recusa reunião futura) faz o que o 📝 faria com tudo marcado: as MINHAS horas (`agDuracaoSeg`) + o convite para quem do
  time estava nela (`agPessoasConvite`, inclusive quem organizou) num único `POST /api/apontar {convidar}` + `agConcluiReuniao`. **Quem
  é alvo (`agAutoHorasAlvos`):** regra 🔁 ligada, ticket registrado POR MIM na trava (`tv.por.acc`), dia ≥ `AG_AUTO_HORAS_DESDE`
  (2026-11-25: tickets antigos já foram apontados à mão), nunca particular nem de dia inteiro, trava do servidor ligada
  (`semTrava===false`) e até 3 tentativas por sessão. **Uma vez por reunião, em qualquer aparelho:** a marca **`horas:{acc,nome,em}`**
  na linha da trava (`api/_lib/agenda.js › travaHoras`, sub-rota `POST /api/reunioes {agtrava:'horas', uid, k[, soltar]}`, PATCH
  condicional pelo `updated_at` — só UM pedido marca, os outros recebem `feito`; `pub()` a devolve na leitura das travas; religar a
  reunião a outro ticket recomeça do zero porque o `meta` não a leva) vem ANTES do envio; o 📝/👥 manual (`agConfirma`) também a põe,
  então a automação não repete o que foi feito à mão. **Regras:** as minhas horas só entram com `apMeuNoTicket(key, dia)===0` sabido
  (`>0` = só os convites; `null` = fica para a próxima rodada, sem marcar); a 🚧 trava do planejamento vale SEM tela
  (`agAutoPlanoOk`: `planGateCarrega` + `planGateDia`, dia reprovado = nada sai, nada é marcado, um aviso por sessão); falha CERTA do
  envio (`ok:false`) solta a marca (`soltar`) e a rodada seguinte tenta; sem resposta a marca fica e o aviso pede para conferir; o
  meu worklog recusado pelo Jira = convites saem, aviso, sem repetir; UMA `salvaCfg()` no fim. **Gatilhos:** chegada das travas
  (`agCarregaTravas` — carregar a agenda e voltar à aba), 2,5 s depois do `agAutoCria` e um `setInterval` de 4 min (só olha a memória).
  **Defeito achado no caminho:** o `agAutoCria` rodava antes de os projetos chegarem e TODA reunião falhava com "projeto sem tipo de
  reunião" sem nova tentativa no dia — agora aguarda `garanteProjetos()`. Sem função serverless nova. Testes (scratchpad
  `convite-plano/`, fixture `servidor-convite.mjs` com a trava COM ESTADO — `opc.trava`, `opc.agendada`, `opc.convidarErro`,
  controle `{cfg, travas}` e saídas `travas/hcalls/apcalls/chamadas` — e as reuniões recorrentes `ev-R1` (terminada) e `ev-R2`):
  `auto-test.mjs` (Playwright, 46 — 16 falham no código antigo: do zero, sem dobro ao rodar de novo/recarregar/outro aparelho,
  `feito`, já tenho horas, ticket de colega, falha certa, meu worklog recusado, alvos, 👥 manual marca, trava do planejamento) e
  `auto-servidor-test.mjs` (`node --test`, 10, `travaHoras` real com Supabase falso e corrida). **Revisão do PR #247 (bloco H,
  3 achados, todos corrigidos):** (a) **só `ok:true` é envio feito** — um 500 com `{erro}` (sem `ok`) passava por sucesso; falha
  CERTA = `ok:false` ou HTTP 4xx (solta a marca), 5xx/corpo ilegível/rede = incerto (marca fica, aviso, sem nova tentativa); o
  `agConfirma` manual usa o mesmo critério; (b) **as minhas horas são relidas SEM cache antes de decidir** — a janela guarda
  `em` (hora do pedido) e `nc` (foi sem cache) e a automação exige `nc && em >= início da rodada`, senão a rodada não lança nada
  (quem lançou direto no Jira depois da última leitura ganharia um segundo worklog); toda saída sem marcar conta tentativa (3 por
  sessão); (c) **só quem REGISTROU o ticket marca** (`travaHoras` devolve `naoDono`; o `agConfirma` só pede a marca com
  `tv.por.acc === eu`) — o convidado que aponta só as próprias horas pelo 📝 travava a automação de quem criou; e o `updated_at`
  novo da marca é sempre maior que o lido (dois pedidos no mesmo milissegundo passavam pelo mesmo filtro). Regressão `convite-test` 77,
  `ipad-hub` 400, `ipad-apontar` 637, `offline` 36, `bloq-tela` 201, `inicio-tela` 206 (+5 falhas pré-existentes dependentes da
  hora: B34, B35, B37, B40 e F1 — iguais na `main`). **2ª rodada da revisão (bloco I, 1 achado, corrigido):** o envio manual do
  DONO (`agConfirma`) pedia a marca só DEPOIS do POST — a automação (desta aba ou de outro aparelho) que rodasse com o envio
  no ar lançava as mesmas horas e convites. Agora **a marca vem ANTES do envio também no manual** (`via:'manual'`; a automação
  manda `via:'auto'` e a marca guarda `horas.via`): `marcado` → envia e, na falha CERTA, solta; `feito` da automação com menos de
  `AG_AUTO_HORAS_FOLGA_MS` (2 min) → ela está enviando AGORA, o manual para com a explicação; `feito` mais antigo ou manual →
  segue (👥 para mais alguém é escolha da pessoa); na mesma aba, `estado.agenda.manualEmVoo[uid]` tira a reunião dos alvos da
  automação enquanto o 📝/👥 envia. `auto-test` 56 (9 dos novos falham no código anterior), `auto-servidor-test` 11.
  Roadmap: R289 (lançar pelo servidor, sem o painel aberto) e R290 (regra com escolhas: duração real, quem convidar, só criar).
- **🙋 As minhas horas nos convites + ⏱ horas que aparecem depois de lançar (2026-11-24, a pedido do usuário: "os convites que estou
  mandando não estão entrando nas minhas horas apontadas… criei os tickets, coloquei as horas neles e eles não aparecem aqui"):**
  conferido nos dados reais do dia 23/11 (Jira, Outlook e `/api/tempo` de produção) — três causas. **(A) 📝 ticket da reunião (03):** a
  linha "você" nascia DESMARCADA quando a pessoa não estava entre os 20 primeiros `attendees` — e o Graph **não lista o organizador
  entre os attendees** (quem organizava ficava sem as próprias horas: RDF-6020), além de convite encaminhado/outro endereço e reunião
  com dezenas de convidados (PCHM-130: ticket criado, ninguém apontado). **(B) 📨 Convidar para apontar (21):** a caixa "incluir meu
  apontamento" nascia desmarcada e a mensagem de sucesso não olhava o `proprio` do servidor. **(C) telas do período:** `estado.tempo`
  não era relido depois de um lançamento e o `/api/tempo` fica 20 min no cache da função — nem o ↻ do topo o furava. **Regras:**
  (1) **`apMeuNoTicket(k, dia)`** (13) = quanto EU já apontei naquele ticket naquele dia (janela/período + otimista; `null` = não sei) —
  é a régua ÚNICA do padrão da caixa "as minhas horas": **nasce MARCADA**, a não ser que eu já tenha horas ali (dica diz quanto) ou o
  dia seja futuro; vale no 📝 (`euPadrao`/`euDica`, uma regra só para "na lista" e "fora da lista"; no 👥 de ticket meu, marcada só com
  `=== 0` sabido), no 📨 (`cvEuPadrao`/`cvEuAtualiza`/`cvEuGarante`, `#cv-eu` + `#cv-eu-dica`) e no 👥 grupo (o meu accountId entra
  sempre em `marcar`). Quem mexe na caixa mantém a escolha nos redesenhos (`_agM.euTocado`, `_cv.euTocado` — listeners de `change` no
  fim do 03 e do 21). (2) **O resultado diz o que o SERVIDOR respondeu**: `[data-cv-meu="ok|falhou|nao"]` no 📨 (com `registraExtraDia`
  só no ok), aviso "As SUAS horas NÃO foram lançadas" no 📝 quando saí desmarcado e não tenho horas no ticket, e no 👥 o modal só fecha
  sozinho com `proprio.ok`. (3) **`agendaPessoas(e, email)`** (`api/reunioes.js`, exportada): organizador primeiro, depois os convidados
  do MESMO domínio da caixa (o time, até 40), depois os demais até completar 20; sem duplicata, sem `resource`, sem e-mail vazio — a
  organizadora colega também passa a receber o convite. (4) **Horas lançadas** (bloco "⏱ HORAS QUE ACABARAM DE SER LANÇADAS" do 01):
  `tkEscreveuHoras()` (campo `h` do mesmo `localStorage jirainsight_tk_saiu_v1`; chamado pelo embrulho do fetch em todo `POST
  /api/apontar` que não é `validar`, pelo `registraExtraDia` e pelo `apExtrasRemoveTicket`) → por **21 min** `tkNocacheHoras()` põe
  `nocache=1` no `buscaDados` e no `apGaranteMeusLogs` (vale depois do F5 e entre abas); `estado.tempoLidoEm` (hora em que a leitura do
  período foi PEDIDA; vai junto no `estado.cache[periodo].lidoEm` e o prefetch do boot guarda `em`) e **`tempoPrecisaReler()`** = houve
  lançamento depois da leitura, ou ela foi feita menos de 90 s depois dele → o **`vaiPara(v)`** (26) relê (`recarrega(true)`) ao ENTRAR
  numa vista com `VCHROME[v].per`; as demais só redesenham. O **↻ do topo** virou `recarrega(true)` (sempre sem o cache do servidor).
  Tela nova que grave worklog por OUTRA rota = chamar `registraExtraDia` (ou `tkEscreveuHoras()`). (5) **`sw.js`:** o `nocache` saiu
  da chave da cópia offline (`dadosChave`) — é recado ao cache do servidor, não identidade do dado; com ele na chave, quem tinha
  acabado de lançar horas abria o app sem rede sem as horas (a cópia estava sob a outra URL — o `offline-test` pegou).
  **Ficou de fora (roadmap):** R286
  (o worklog da reunião na hora real, não às 09:00), R287 (Timesheet/Ranking se atualizarem com a tela já aberta) e R288 (conferir as
  minhas horas nas reuniões da semana). Testes (scratchpad `convite-plano/`, `roda.sh <porta> <teste>`, fixture `servidor-convite.mjs`
  — eventos no formato do Graph passados pela `agendaPessoas` REAL, `/api/apontar` com estado, `/api/tempo` com o cache de 20 min
  simulado e controle `POST /api/_convite {limpar|opc|wl|expira}`): `convite-test.mjs` (Playwright, 77 — 32 falham no código antigo,
  blocos A 📝 · B 📨 · C 👥 · D Timesheet/↻/F5/21 min · E celular; D10–D11 são da revisão do PR #245: `tempoPrecisaReler()` NÃO tem
  prazo — o que decide é a hora da leitura, o prazo de 21 min é só do `nocache` —, e **`horasDepoisDe(em)`** invalida as cópias de
  horas em memória lidas antes de um lançamento: outro período em `estado.cache` (`lidoEm`) e as faixas semana/mês/ano do 🏆 Ranking
  (`rk.tempoPer[fx]._em`, relidas com `nocache=1` enquanto o lançamento é recente); cópia nova de horas em memória = guardar a hora
  do pedido e conferir com `horasDepoisDe`) e `convite-servidor-test.mjs` (`node --test`, 7); regressão
  `ipad-apontar` 637, `ipad-hub` 400, `ipad-base` 110, `offline` 36, `sw-test` 68, `push-tela` 93, `fechar-test` 39,
  `status-report-acoes` 179, `-at` 47, `status-report` 28, `-horas` 106, `menus` 185, `boot` 6, `inicio-tela` 211, `marca` 29,
  `bloq-tela` 201.
- **🪦 Ticket concluído que voltava para a lista (2026-11-23, a pedido do usuário: "eu fecho um ticket e ele continua aberto na
  ferramenta", em `?v=apontar&fil=vencidos`):** causa — a lista de abertos (`/api/vencimentos`) fica 5 min no cache da função, e esse
  cache NÃO é limpo pelo `/api/transicao` (cada função da Vercel tem a sua memória); o `executaTransicao` só tirava o ticket da lista
  da data aberta, e qualquer releitura (🏠 Início → card → `hxAbreApontar` zera `porData`; trocar a data; F5) o trazia de volta; na 🛠
  Gestão ▤ Lista o concluído nem saía (ficava com o status "Concluído"); e a lista do Apontar vivia a sessão inteira (concluído direto
  no Jira só sumia no ↻). **Regra, num lugar só (`01-nucleo.js`, bloco 🪦):** `tkSaiu(k)` = o ticket foi concluído/excluído → `tkPoda`
  tira de TODAS as cópias em memória (Apontar de qualquer data, Início, Gestão, Alertas, Analytics, Pendências, Status report,
  Prioridades, Métricas, busca 🎫) e grava a **lápide de 10 min** (`localStorage jirainsight_tk_saiu_v1`, vale entre abas e depois do
  F5; maior que o cache do servidor + o atraso do índice de busca do Jira); `tkVoltou(k)` desfaz (reabriu). **Quem alimenta:** o
  embrulho do fetch lê a resposta de TODO `POST /api/transicao` (`tkDepoisDaTransicao`, antes de a tela continuar) — o servidor agora
  devolve **`status:{nome,categoria}`** (o status RESULTANTE, lido depois da transição; falha da leitura = resposta sem `status`) e
  `excluido`; tela nova que conclua ticket por essa rota não precisa lembrar de nada. Ticket que deixa de existir por OUTRA rota
  (transferir, reclassificar, vincular) passa por `apExtrasRemoveTicket`, que chama `tkSaiu`. **Quem filtra:** o mesmo embrulho, nas
  leituras de lista de ABERTOS (`tkCampoDaLista`: lista principal `tickets`, `analytics` → `abertos`, `statusrep` → `itens`,
  `/api/reunioes?abertos=` → `tickets`; fichas, `semHoras`, `mencoes`, `reuniao`, `chaves` e `bloqueios` ficam como vieram) — a resposta
  só é refeita quando um ticket com lápide está nela. **Sem cache depois de escrever:** `invalidaCacheDados()` → `tkEscreveu()` e, por
  6 min, `tkNocache()` põe `nocache=1` em `carregaVenc` (13), `axCarregaVenc` (08), `carregaGestao` (20) e `gpCarrega` (20b) — o status
  novo (não só o "concluído") também não volta ao antigo. **Mudança feita FORA (direto no Jira):** `apRevalida(minMs)` (13) relê a lista
  por trás, sem cache, ao voltar à aba (`visibilitychange`, lista com mais de 1 min) e ao desenhar a tela com a lista de mais de 5 min
  — uma leitura em voo, nunca por baixo de quem digita, de uma linha com qualquer campo fora do valor desenhado (horas, comentário
  ou o DIA — revisão do PR #243: só o dia trocado voltava para hoje) ou com painel/modal aberto (`apEditando`), e só redesenha se a lista mudou
  (`apAssinatura`); a 🏠 Início relê a base ao voltar à aba. **Cuidado para quem escreve depois de uma transição:** o concluído já
  NÃO está nas listas quando o `await` do `/api/transicao` volta — o que depende dele na lista é lido ANTES do pedido (`srProximo` nos
  dois fluxos do 20c; o `de` do histórico no status em lote do 20); no 📝 Atualizar do status report o item concluído agora também
  sai da lista na hora (antes ficava com "Concluído" até a releitura). Lista nova de abertos em memória = uma linha no `tkPoda`; rota nova de
  lista de abertos = um ramo no `tkCampoDaLista`. Testes (scratchpad `fechar-plano/`, `roda.sh` na 8789, fixture `servidor-fechar.mjs`
  com tickets com estado, cache de 5 min por chave e atraso do índice): `fechar-test.mjs` (Playwright, 39 — 22 falham no código
  antigo; F2b é da revisão do PR #243) e `fechar-servidor-test.mjs` (`node --test`, 5, handler real do `/api/transicao`); o `servidor-sr.mjs` passou a devolver `status`
  na transição, como a produção; regressão `status-report-acoes` 179, `-at` 47 (16b atualizado), `status-report` 28, `-ok` 23, `-tipos` 37,
  `-cab` 34, `sr-achar` 28, `boot` 6, `menus` 185, `bloq-tela` 201, `inicio-tela` 211, `offline` 36, `ipad-apontar` 637, `ipad-base`
  110, `sw-test` 68. Roadmap: R284 (webhook do Jira) e R285 (cache único entre as funções).
- **❓ Central de Ajuda com a documentação do Notion (2026-11-23, a pedido do usuário: "deixe mais fácil o acesso da ajuda, que hoje
  está no Notion — um menu de ajuda onde essa alimentação de Notion fica facilmente visível; facilitar o entendimento da ferramenta"):**
  decisões — **D1** o texto aparece DENTRO do app, com "abrir no Notion ↗" ao lado · **D2** botão **❓ Ajuda fixo no topo**
  (`#btn-ajuda-topo`, tecla **F1**) · **D3** **só para quem está identificado** (o repositório é público e o painel abre sem login): nada
  do Notion vai para o GitHub nem para `public/` (o gate reprova `public/ajuda/`). (1) **`api/_lib/ajuda.js` = fonte ÚNICA** (formato
  v1 no cabeçalho): `AJUDA_FONTES` (TI-14-002…030 = 29 páginas; TI-14-001 só link — **processo novo = linha aqui**), leitura pela API
  oficial por blocos (`Notion-Version 2022-06-28`, deps trocáveis em `AJUDA_DEPS`, `NOTION_API_URL` só para teste), `ajudaConverte`
  (subconjunto seguro: títulos, parágrafos, listas, tabela, toggle, callout, código/mermaid, divisória; imagem = `omit` sem URL; link
  externo só https; link para outro processo = `p`), **`ajudaMascara`** (tokens, JWT, webhooks, connection strings, chaves privadas
  viram `•••` e são contados no diagnóstico), `ajudaSincroniza` **retomável** (fila no índice, orçamento de tempo, devolve só contagens
  e `pendentes`), leitores e `ajudaRecorteIndice` (o `diag` só para gestor/admin). Linhas `ajuda_indice` e `ajuda_p_<arq>` em
  `jirainsight_config` (nunca na `cfg`; teto 300 KB; grava só quando o hash muda). (2) **Cron:** fase `ajuda` do `api/teams.js` — no
  tique noturno logo depois da 🧭 Disciplina (retorno `{disciplina, ajuda}`), no diurno antes do teste de dia útil se ainda não rodou
  hoje; cursor `teams_estado.ultimaSincAjuda` só com a rodada completa; sem `NOTION_TOKEN` = "sem chave", nada gravado; manual
  `?tipo=ajuda[&dry=1][&confirmar=1][&forcar=1][&so=]` com `CRON_SECRET`. (3) **Rotas** (sem função nova): `GET /api/config?ajuda=
  indice|proc&p=|busca` (401 sem identidade, 502 sem banco, `no-store` sempre) e `POST ?ajuda=1 {acao:'sincronizar', forcar?}` (gestor/
  admin, 1 a cada 30 s; a tela repete enquanto houver `pendentes`); `'ajuda'` em `DADOS_PARAM_PROIBIDO` do `sw.js` — **sem cópia
  offline de propósito** (R282). (4) **Painel** `public/js/25c-ajuda-painel.js` (prefixo `ajd`): `<aside id="ajd">` lateral não modal
  (tela cheia ≤ 760 px, `ajdMobile()`), abas Esta tela · Manual · Novidades, busca (títulos, depois texto), 🧭 guia/tours, 💬 dúvidas,
  🐞 Reportar, rodapé "Sincronizada com o Notion em…" e, para gestor/admin, ↻ Atualizar a documentação agora + Diagnóstico; estados
  sem-id (nenhuma chamada) · carregando · ok · vazio · sem-chave · erro · offline; cache só em memória por identidade (`ajdZeraCache`
  no `idTrocou` do 13); URL `ajp`/`ajs` (só no boot); NAVCAT `acao:ajuda`/`acao:manual`. **Regras:** conteúdo de fora só por
  `createElement`/`textContent` (o `innerHTML` só nas linhas `// ajd:casca` e no `ajdMermaidPinta`, que limpa o SVG num `<template>`
  inerte antes de inserir); mermaid sob demanda com versão exata + SRI e `securityLevel:'strict'` (no celular só por "▶ Ver diagrama");
  **tela nova = entrada em `AJUDA_MAPA`** (`[processo, palavra-chave do título da seção]`, sem acento; sem casar = Resumo do processo
  — 34 das 54 conferidas contra o Notion, 20 no Resumo até a 1ª sincronização real, R283). **Gate `scripts/check-ajuda.mjs`** no
  `npm run check` (vista sem mapa, fonte inválida, mermaid sem versão exata/SRI, `sw.js` sem `'ajuda'`, `public/ajuda/`, `innerHTML`
  fora do lugar; `--titulos <json>` confere as palavras-chave). O ⋯ Mais ficou só com a linha `#btn-ajuda` "❓ Ajuda" (guias e tour
  citam esse id); `#btn-guia-tela` e `#btn-mais-reportar` saíram (o 🧭 e o 🐞 moram no painel; a tecla `?` e o `#btn-guia` ficam). CSS:
  `.ajd-*` no `app.css`, bloco `📱 grupo: ajuda` no `mobile.css` (tela cheia, alvos ≥ 44, busca 16 px, rodapé ≤ 30dvh) e `🍎 grupo: ajuda`
  no `ipad.css` (à direita sobre o conteúdo, sem cobrir a lateral). **Primeiro conteúdo:** só depois dos [Manual step]s (NOTION_TOKEN na
  Vercel + acesso da integração às páginas do TI-14 + 1ª sincronização) — o código foi testado contra um Notion falso (o proxy daqui
  bloqueia `api.notion.com`). Testes (scratchpad `ajuda-plano/`, `roda.sh` na porta 8799, fixture `servidor-ajuda.mjs` com o conversor
  real): `ajuda-conv-test.mjs` (`node --test`, 44), `ajuda-servidor-test.mjs` (`node --test`, 63, handlers reais com Notion/Supabase/Jira
  falsos), `ajuda-tela-test.mjs` (Playwright, 243) e `ajuda-mobile-test.mjs` (Playwright, 69: 360/390, tablet 820 e 1180 lateral, desktop
  1440 idêntico); regressão `disc-servidor-test` 49 (retorno do tique noturno), `bloq-servidor` 73, `kpi-servidor` 75, `sr-servidor` 47,
  `push-servidor` 14, `custos-servidor` 25, `sw-test` 68, `menus-test` 185 (contagem do ⋯ Mais), `marca-test` 29, `ipad-base` 110,
  `offline` 36, `push-tela` 93, `inicio-tela` 206 (+5 falhas pré-existentes dependentes da hora). Documento: `docs/ajuda-notion-2026-11-23.md`.
  Planejado por um modelo e executado por outro mais barato (T1–T5), plano em `ajuda-plano/plano-fable.md`. Roadmap: R276–R283.
- **🧭 Plano do acompanhamento do gerente de projeto (2026-11-22, a pedido do usuário: "pesquisa de mercado para ver como meu
  gerente pode acompanhar os projetos de forma mais eficiente — como o pessoal usa o tempo no projeto, se faz update dos tickets;
  crie itens no roadmap do Notion, depois eu escolho"):** só planejamento, nada no app mudou. Pesquisa de mercado (web, ~40 buscas,
  com URLs) + inventário do que o gerente já tem (conferido no código) + plano do Fable → **`docs/acompanhamento-gerente-2026-11-22.md`**.
  Entraram no `ROADMAP` (e na base do Notion) **R262–R275**: cockpit "Meus projetos", horas no término, tempo por épico, apontamento em
  dia, envelhecimento em dias úteis, status incoerente, ritmo semanal do status report, check-in do consultor, modo reunião, semáforo
  com fatores, registro de riscos, escopo, previsão em faixa e financeiro do projeto. Foram reescritos R182, R257, R165 (absorve o aviso
  do R041), R041, R255, R090, R174, R181, R176, R175, R251, R115 e R130. Princípios que valem para a execução: lembrete à pessoa antes
  do gerente; sem vigilância (só ticket e apontamento, a pessoa vê o mesmo número, sem ranking novo); risco sempre explicado; resumo
  semanal com o crítico fora dele; dado faltando ≠ zero; dias úteis; reusar `srhCalc`/`mpSitDe`/`srSaudeAuto`/`rpVendEntre`/`crLinhas`.
  Ordem sugerida (o dono escolhe): pacote 1 = R262 + R267 + R266; pacote 2 = R269 + R268 + R271 (+ R090, R181); pacote 3 = R263 + R264 +
  R165, depois R274, R273, R272, R275.
- **🌸 Iconografia dos apps no Hub (2026-11-22, a pedido do usuário: "atualize com a nova iconografia que criamos para o app"):**
  a fonte é o projeto do Claude Design **"Ícones Dexterity com pétalas coloridas"** (artifact `Hq8iYCRBovq5AwSoU18wzh`): quatro
  apps, quatro pétalas — People sup.esq roxo, **Hub sup.dir cerceta `#009994`**, Assessment inf.esq musgo, Controlling inf.dir
  cromo; geometria oficial sem alteração. Os SVGs do Hub e o `dexterity-app-icons.css` de referência foram copiados como estão
  para **`public/icons/marca/`** (não editar à mão: trocar = copiar de novo do projeto). **Ícones do app:** `icon-180/192/512`
  e `icon-maskable-512` agora saem do `dexterity-hub-dark.svg` (fundo `#1B1B1B`, marca a 59% — cabe na zona segura do
  maskable) pelo **`scripts/gera-splash.mjs`** (que também faz as 34 telas de abertura com a `mark-light`/`mark-dark`; as
  claras não mudaram um byte; o badge do push segue do `logo.svg`). **Favicon** = `dexterity-hub-favicon.svg` no `index.html`
  e no `voz.html`; o 🌐 portal e o cabeçalho do PDF seguem com o `public/logo.svg` neutro (R261). **Cabeçalho `#dx-logo`**
  (app.css, bloco "Marca do Dexterity Hub"): `--mk`=`--grafite`, `--acc`=`--marca` (o tema decide), abertura `dx-entra`
  (dx-abre, ordem tl→bl→br→tr, a do Hub por último), laço `carregando` (só depois da abertura: `:not(.dx-entra)`, para na
  pétala do Hub), onda no `.brand:hover/:focus-visible` (o ímã de ponteiro saiu) e **`dx-inativo`** (tonal) posto pelo
  `offlinePinta` (01) enquanto `estado.offline`; tudo parado em prefers-reduced-motion. **Regra:** nada de `fill` fixo
  em `.dxp` por tema (a regra antiga do tema Dexterity foi removida — vencia o tonal). `sw.js` **v4** (`ji-pwa-v4`: o
  cache-first de `/icons/` precisa de cache novo para os PNG trocarem; o favicon entrou nos `ESTATICOS`). Teste:
  `marca-test.mjs` (scratchpad `inicio-plano/`, Playwright, 29: arquivos, abertura e ordem, laço e onde para, cores no
  claro e no Dexterity, onda, tonal nos dois temas, pixel do ícone, menos movimento); `sw-test` atualizado para v4 (68),
  `ipad-base-test` 110, `offline-test` 36, `push-tela-test` 93. Roadmap: R261.
- **🏠 Início por urgência + 📈 tendência das horas (2026-11-21, a pedido do usuário: "vamos fazer o 254, quero que você melhore também a página inicial, ela não está tão intuitiva como deve"; planejado por um modelo e executado por outro mais barato em 6 tarefas, plano em `inicio-plano/plano-fable.md` no scratchpad):** decisões do usuário (todas as recomendadas) — **D1** a seção "👥 Meu time hoje" existe para todos e nasce FECHADA para consultor (aberta para gestor/admin) · **D2** saem da Início a 🌳 árvore "Onde crio" embutida e o bloco 🚀 Ir para; ✨ Novidades encolhem para 3 itens só com novidade não vista (senão uma linha) · **D3** tendência com 8 semanas por padrão e chips 4·8·12 · **D4** grade pessoa × semana + gráfico da pessoa ao clicar. **(1) Início (`08-inicio.js`, `24b-hoje.js` só uma linha):** a página é *Agora* (3 tiles de estado `.ax-estado`: 📆 dia, ⏱ horas, 📋 semana — fusão de "Seu planejamento" e "Projetos da semana"; fila `#ax-fila` "▶ Precisa de você"; chips `#ax-emdia`) → *Meu dia* (`.hxd-grid`, a chave do ticket abre a ficha 🔍 e o `↗` o Jira) → seções `<details data-ax-sec="time|fech|criar|explorar">` → novidades. **`axFilaOrdena` + tabela `AX_PRIO` são a fonte ÚNICA de urgência** (peso = base do item + `crit` 1000/`aten` 500 + ajuste de contexto: horas só entram a partir das 12h e viram críticas depois das 16h; fora da fila em dia de folga; 5 linhas + "mais N"); **o `pcard(...)` virou COLETOR de itens** (todas as chamadas ficaram como estavam; o renderizador antigo é `tileHTML`) e o contrato `bqCardInicioHTML(pcard)` do 20d está intacto — card novo da Início = chamar `pcard`, nunca montar linha à mão; `ok` vai para os chips, `load` vira 3 esqueletos; itens novos só para gestor/admin `time-sem-apontar` (a partir das 15h) e para gerente `bloqueios-vencidos` (`typeof bqVencidosGerente`); "📥 Convites e aprovações" deixou de contar as menções (já estão em 💬 — o único número que mudou de definição). **Seções:** fechada = SEM corpo (nada é montado nem lido; `axSec(id,titulo,resumo,corpo,aberto)`), estado em `localStorage jirainsight_inicio_secs_v1` (`axSecAberta/axSecPadrao`), **guarda obrigatória no `toggle` (`atual===d.open`)** — o `replaceChildren` recria o `<details open>` e dispara `toggle` de novo (a mesma lição do `#sr-horas`); `axFocoGuarda/axFocoRestaura` devolvem foco e cursor depois do redesenho. **`axAtividade()`** reusa `estado.atividade` quando o período é 7d (a atividade não é mais lida 2×); `/api/tempo` do Radar e do time só com a seção aberta; fixture rica: 19→17 requisições com identidade e 10→8 sem; altura a 1440 4 906→3 705 px e a 390 8 538→6 220 px. **Dois defeitos corrigidos:** o tile de horas dizia "faltam 8h" em fim de semana/feriado/ausência (`axFolga`) e `cfg.ocultos` é lista de objetos `{a,nome}` — `new Set(cfg.ocultos)` nunca casava (ranking da Início, `srhCalc` e Dia do time do 24b), agora `.map(o=>(o&&o.a)||o).filter(Boolean)`. Saíram `cardArv`/`atalhosHtml` (o `arvHTML` do 14 continua; `#arv-home` e `.hx-atalhos` não existem mais — `GUIAS.acoes` reescrito). **(2) R254 (`20e-status-horas.js` + `20c-status-report.js` + `29-url-topo.js`):** a seção ⏱ do 📋 Status report ganhou `📅 Semana | 📈 Tendência` (`.sr-h-modos`, `[data-sr-h-modo]`; o corpo antigo é `srhSemanaCorpoHTML`); **leitura em BLOCOS DE 4 SEMANAS** alinhados à semana padrão (`srhTendSemanas/srhTendBlocos/srhTendCarrega`: por bloco um `relatorio` + um `/api/tempo` de 28 dias; 8 semanas = 4 requisições, 12 = 6; ≤ 2 em voo; cache por bloco com identidade e TTL 5/30 min; bloco com falha = semanas "?" e "Tentar de novo" só dele, plano que falha = parcial só com o apontado); **`srhTendCalc` (pura) chama o `srhCalc` por semana e a régua é a mesma `mpSitDe`** (nada de conta nova); nada é lido com a seção fechada ou em 📅; gráficos montados com `tsChart` direto (o `dshSmallMultiples` não repassa `metaY`), grade `.sr-t-tab` com células `.sr-t-c ok|medio|ruim|nd`, coluna `[data-sr-t-w]` abre 📅 naquela semana, linha `[data-sr-t-p]` (clique/Enter/Espaço) abre o modal da pessoa; URL `srhm=t` e `srhn` (só ≠ 8); 📋 Copiar leva o bloco 📈; no celular (≤ 560 px) com 12 semanas só a grade corta nas últimas 8. Testes (scratchpad `inicio-plano/` e `status-plano/`): `inicio-tela-test.mjs` (Playwright, 211 asserções, blocos A–K; achou e corrigiu 7 defeitos — item "sem apontar" que nunca aparecia, chave duplicada dos bloqueios vencidos, falha do Jira escondida do consultor, atalho de teclado `.ax-pula`, "Tentar de novo" da tendência relendo só os blocos que falharam, alvos e fontes no iPad e no celular) e `status-report-tend-test.mjs` (Playwright, 124 — E9–E11 da revisão do PR #239: o "corrente" do bloco é o MAIS NOVO, não "contém a semana de hoje", senão na segunda o ↻ não relia nada; quem termina uma leitura continua pela fila do horizonte pedido por último, `h.tend.alvo`); depois da verificação, o tile "Sua semana" diz quando a leitura do plano falhou (antes ficava em "Carregando…"); regressão `status-report-horas-test` 106, `bloq-tela-test` 201 (G17–G19 passaram a olhar `#ax-fila [data-ax-item="bloqueios"]`), `ipad-hub-test`, `menus-test` 185, `disc-tela-test` 117, `dash-tela-test` 293. **Aviso:** os testes `inicio-horas-test`, `plan-gate-test`, `hoje-test`, `guias-walk-test` e a fixture `servidor-mini.mjs`, citados em parágrafos mais abaixo, **se perderam em reinícios do ambiente** (não existem mais no scratchpad); o que valia deles agora é coberto pelo `inicio-test` (horas de hoje, folga, fila) e pelas regressões acima. Documento: `docs/inicio-2026-11-21.md` (+ seção "📈 Tendência" em `docs/status-horas-2026-11-20.md`). **Fica de fora (roadmap):** R256 personalizar (reordenar/esconder e escolher a fila), R257 fila do gestor com lote, R258 ações na própria linha, R259 tendência além de 12 semanas e entre projetos (fotos por projeto × pessoa no servidor), R260 tendência na 🧭 Pendências e na sexta; R199, R253 e R255 reescritos; unificar as leituras de `/api/tempo` da abertura (parte do R199).
- **🚧 Pendências e bloqueios (2026-11-19, issue #230 / JI-301, a pedido do usuário via 🐞 Reportar no ⏱ Apontar: bloqueios ficavam em
  comentários soltos, sem resposta e sem dizer o que é crítico e o que é só ciência; o responsável pelo entregável precisa de
  rastreabilidade total e de gerir o bloqueio):** decisões — **D1** o bloqueio mora **no ticket do Jira**: comentário com marcador na 1ª
  linha + o flag de impedimento + a label `bloqueio-aberto`; o Hub lê do Jira, **nada na `cfg`** · **D2** três níveis 🔴 Crítico · 🟡 Importante
  · 🔵 Ciência · **D3** todo bloqueio diz **quem destrava** (pessoas do time ou cliente) e o **prazo**; aviso por 📥 Inbox + Teams DM + Web Push;
  prazo vencido escala ao gerente · **D4** o responsável gere (registrar, atualizar, resolver, reabrir). (1) **Lib `api/_lib/bloqueios.js`** = fonte
  ÚNICA (formato v1 no cabeçalho): o **servidor monta e interpreta** o comentário (`bqMarcador`, `bqMontaADF`, `bqParseComentario` tolerante — tipo
  pela palavra, não pelo emoji; o marcador do status report NÃO é evento —, `bqEstado` com id por bloqueio e idempotência), `bqValida`,
  `bqDestinatarios` (o "outro lado", menos o ator; 🔴 avisa o gerente), `bqEscalaCalcula`/`bqEscalaRoda`, `bqCampoFlag` (`JIRA_CF_FLAGGED` ou
  catálogo, cache 6 h), `bqLista`, `bqEscreve`; deps trocáveis em `BQ_DEPS`; a lib não importa `transicao.js` (a decisão de nota interna AMS entra
  por parâmetro; `ehNotaInterna` foi extraída em `api/transicao.js`). (2) **Rotas** (sem função nova — 12): `POST /api/transicao {bloqueio:{acao,…}}`
  (token da pessoa; comentário → label → flag → avisos; `abrir` repetido = `ja:true`, `atualizar`/`resolver` em resolvido = `conflito`), `GET
  /api/vencimentos?bloqueios=1[&resolvidos=1]` (cache 3 min, 502 sem cache), ficha `?detalhe=` com `bloqueios`; linhas `bloq_idx` (tickets em que a
  label não pôde ser gravada) e `bloq_estado` (dedupe do escalonamento) em `jirainsight_config`, nunca na `cfg`. **Leitura = label OU flag**, 🔵
  Ciência não liga o flag, ticket concluído sai da lista (R245). (3) **Cron:** fase `bloqueios` do `api/teams.js` a partir das 09:00 (cursor
  `ultimaEscalaBloq`, só com sucesso): lembrete 1× por `id+prazo`, escala de 🔴/🟡 vencidos ao gerente (`cfg.projGerentes`, senão `cfg.gestores`) a cada
  3 dias, até 3 vezes; resposta SÓ com contagens; manual `?tipo=bloqueios[&dry=1][&confirmar=1]` exige `CRON_SECRET`; `PUSH_TIPOS` e `PREFS_PADRAO`
  ganharam `bloqueios` (o push leva só chave, nível, prazo e nome de quem registrou). (4) **Tela** `public/js/20d-bloqueios.js` (prefixo `bq`, vista
  `bloqueios`, aba do grupo 📥 Inbox, escopo 🙋 Meus × 👥 Time, URL `bqe/bqp/bqn/bqv/bqk`): contrato público `bqGarante`, `bqDe`, `bqSeloHTML`,
  `bqBotaoHTML`, `[data-bq-abre]`, `[data-bq-ver]`, `bqParaMim`, `bqCardInicioHTML`, `bqInboxHTML`, `bqFichaHTML`, `abreBloqueio`; modal único `bqAbre`
  (`abrir|atualizar|nota|resolver|reabrir`, id gerado ao abrir e reusado após erro de rede); pontos de entrada só com guarda `typeof`: ⏱ Apontar, 🛠 Gestão,
  ficha 🔍, 📋 Status report, 🧭 Pendências, 🏠 Início, 📥 Inbox, menus e Ctrl+K (`acao:bloqueio`). **Regras:** depois de escrever, `sujo` só faz a próxima
  leitura ir com `nocache=1` (o índice de busca do Jira atrasa alguns segundos e sobrescreveria a atualização otimista); a vista redesenha sempre quando a
  leitura chega, as demais só se os dados mudaram; azul da Ciência = `--bq-azul` (não havia azul nos tokens); tela nova que mostre bloqueio = chamar
  `bqSeloHTML`, nunca montar o selo. Testes (scratchpad `bloq-plano/`, porta 8797, runner `roda.sh`): `bloq-servidor-test.mjs` (`node --test`, 73 casos — os 5 últimos são da revisão do PR #236 (avisos conferidos por destinatário, uma chamada por pessoa; a chave só fica marcada quando todos receberam): aviso que não chegou a ninguém não fica marcado e o cursor não avança; comentário ilegível não poda o dedupe; ficha com `comment` paginado lê o histórico inteiro; histórico truncado nunca tira label nem impedimento),
  `bloq-smoke-test.mjs` (Playwright, 29 asserções) e `bloq-tela-test.mjs` (Playwright, 201 asserções, blocos A–K); auditorias mobile (393/360 px) e iPad (6 tamanhos) da vista com 0 ofensores; regressão `sr-servidor-test` 47, `push-servidor-test` 14,
  `disc-servidor-test` 49, `status-report-acoes-test` 179, `menus-test` 185, `push-tela-test` 93. Documento: `docs/bloqueios-2026-11-19.md`. **[Manual step]:** conferir Labels e Flagged na tela dos projetos (e `JIRA_CF_FLAGGED`
  se o campo tiver outro nome), rodar `?tipo=bloqueios&dry=1` com o segredo depois do merge e testar um 🔴 real. Desdobramentos no roadmap: R245 (limpar ao
  concluir o ticket), R246 (📆 Hoje, 🚨 Alertas, 📅 Cronograma), R247 (indicadores no Dashboard e na sexta), R248 (portal do cliente), R249 (lote e unificação
  com o "⛔ Bloqueado" do status report), R250 (prazos e escalonamento configuráveis); R204 reescrito (o push do Inbox já avisa bloqueios).
- **🕑 Continuar de onde parei + chips "até a meta" / "desde" no ⏱ Apontar (2026-11-18, R003, JI-312; pedido do roadmap de 2026-10-20: "o
  caso mais comum — o mesmo ticket de ontem ou da manhã — exige rolar até o fim da tela; e fechar o dia certinho exige conta de
  cabeça"):** módulo **`public/js/13d-apontar-continuar.js`** (prefixo `apc`, depois do 13b; era `13c-` no PR #232 — renomeado para 13d na integração de 2026-12-07 porque o `13c-login.js` já existia), sem endpoint novo — o `/api/apontar` já
  aceitava `hora`. (1) **Faixa `#apc-faixa`** no topo (dentro de `#apc-bloco`, entre `.ap-id` e o banner de convites): `apcRecentes(3)` =
  os tickets mais recentes da janela `meusLogs` + `extraLogs` (chave `d|0|dt` worklog, `d|1|índice` extra, `d|2|` marca da sessão);
  chips `[data-apc-ir]` abrem a linha de apontamento COMPLETA (`linhaTicket`) em `#apc-linha`, mesmo para ticket fora da lista
  (`garanteDet` = a busca `?detalhe=` extraída do `recRow`, uma por chave); `estado.apontar.apcAberto={k,tempo,foco,a}` (leva o
  accountId; ignorado para outra identidade), `apcDepoisRender` preenche o tempo e leva o foco uma vez (no toque, ao botão
  Apontar). (2) **Chips dinâmicos** `[data-apc="meta"|"desde"]` (classe `apc-chip`, mesmo `data-ap-chip` dos fixos) dentro do `.ap-chips`
  de cada linha: **meta** = meta do dia (`apcMetaDia`: dia útil, sem feriado/ausência/fora de vigência; `metaSegDe||8h`) menos
  `minhasHorasPorDia()[d]`, só com base do dia (`apMeusLogsCobre||apTempoCobre`, a régua da Início) e falta ≥ 1 min; **desde** = só hoje,
  do fim do último lançamento (`apcUltimoFim`) até agora (`apAgoraMinSP`), entre 5 min e 10 h. **Regras:** 09:00 é a hora padrão de quem
  aponta sem hora, logo **hora DESCONHECIDA** (não é âncora); a âncora é o **maior** entre o fim real do último worklog com hora e a
  marca **`jirainsight_ap_ultfim_v1`** `{d,a,min,k}` (gravada por `apcMarcaFim` no `registraExtraDia`, só hoje e só da mesma pessoa);
  o chip **só preenche** o tempo (nada grava até Apontar) e é **recalculado no clique** (aba aberta há horas; `null` vira toast
  "Esse atalho não vale mais"); a **`hora` só vai no POST com o chip intacto** (`dataset.apcHora`/`apcVal` iguais ao texto do campo) e o
  dia de hoje — digitar por cima ou escolher outro chip apaga. `fazApontamento` só **reobtém a linha se ela saiu do DOM** e dentro da
  mesma zona (`naFaixa`: faixa do topo × lista), porque agora o mesmo ticket pode ter duas linhas com o mesmo `data-k`. Ganchos no 13:
  `registraExtraDia`→`apcMarcaFim`, `atualizaPainelHoras`→`apcAtualizaTudo` (só DOM, sem leitura, memo por dia), `renderApontar`→
  `apcChipsHTML` (uma vez por render) / `apcFaixaHTML` / `apcDepoisRender`. Mudou a data da linha → `apcAtualizaLinha` e, se o dia
  não está coberto, `apGaranteMeusLogs(dia)` e atualiza de novo. `visibilitychange` recalcula. Nada local chamado `esc`/`el`/`toast`
  (TDZ). **CSS por camada:** `app.css` (`.apc-*`, `#apc-slot:empty{display:none}`), `mobile.css` bloco apontar (os dois chips dinâmicos
  ACIMA dos fixos, com `order:-1`; faixa compacta, resumo escondido; alvos 36 px no toque) e `ipad.css` nas duas cópias do bloco apontar
  (44 px). **Teste** (scratchpad `r003-plano/`, porta 8798, `roda.sh`): `servidor-r003.mjs` (fixture com cenários `manha`, `sohora9`,
  `vazio`, `metabatida`, `falhaTempo`, `atrasoTempoMs`, `atrasoDetalheMs`) e `r003-test.mjs` (Playwright, 55 asserções, relógio fixo em
  18/11/2026 15:40). Plano em `r003-plano/plano-fable.md`. Desdobramentos no roadmap: R230 (faixa na Início/📆 Hoje/Ctrl+K), R231
  ("desde" descontando Agenda e almoço), R232 (fim do último lançamento no servidor); R031 reescrito (falta o campo de hora na
  linha) e R006 passou a citar `hora`/`apcMarcaFim`.
- **🧭 Disciplina do time (2026-11-16, a pedido do usuário: "indicadores enviados juntos com o aviso diário do Teams — ticket que
  fica vencido de um dia para o outro, se a pessoa usou o menu meu dia para planejar —; uma foto à meia-noite; mostrar a evolução
  com o passar do tempo"):** decisões do usuário — **D1** vai no cartão geral do ranking diário, totais + nomes, nada de R$ · **D2**
  três indicadores: vencidos que viram o dia · planejou o dia no 📆 Hoje · fechou o dia (🌙) · **D3** nova aba **🧭 Disciplina do
  time** no 📈 Dashboard de KPIs (dia a dia e semana a semana, por pessoa) e ▲▼ no cartão contra o dia anterior e a média de 7 dias
  úteis · **D4** foto à meia-noite de SP, só dia útil, do dia útil que acabou. (1) **Lib `api/_lib/disciplina.js`** = fonte ÚNICA (funções
  puras + as com rede, deps trocáveis em `DISC_DEPS`; formato v1 no cabeçalho): `discPublico` (a MESMA regra do `montaRanking`, que passou
  a chamá-la: ativos − ocultos − ausentes em D − meta 0), `discModo`, `discPlanoPessoa`, `discVencidos`, `calculaDisc`, `discAgrega`,
  `discRecs`, `discCompara`, `recorteDisc`, `fotoDisc` (não lança). **Vencidos** = a régua do card "⚠ Meus tickets vencidos" da Início
  (todos os tipos, sem filtro ARQ; JQL `duedate <= D AND (statusCategory != Done OR resolved >= D+1)` para tolerar o atraso do cron);
  responsável fora do público vai em `fora`, nunca no total. **Planejou** = carimbo do servidor **`plan1`** (antes dele, `planejadoEm`
  do cliente) em dia `<= D` **e** ≥ 1 item sem `movido`; `cedo` = véspera ou até `DISC_PLAN_ATE` (12:00); **fechou** = **`fech1`**
  (ou `fechadoEm`) em dia `<= D` — fechar e reabrir continua contando. `plan1`/`fech1` nascem na 1ª gravação em `planejamentoDia`
  (`salvar`, `api/config.js`) e o cliente nunca os manda. (2) **Foto `disc_<AAAA-MM-DD>`** em `jirainsight_config` (nunca na `cfg`):
  só contagens por pessoa, sem e-mail, sem chave/título de ticket; 400 linhas; upsert que **nunca rebaixa** o modo — `noite`
  (tique em D+1 entre 00:00 e 05:59) > `recuperada` (até o fim do próximo dia útil, guarda a hora real) > `retro` (vencidos `null`:
  `duedate` e responsável mudam e o passado não se reconstrói; público = ativos de HOJE, aproximação dita na tela). (3) **Agendamento:**
  segundo cron no `apontamento-teams.yml` (`5,35 3-8 * * 2-6`, que é 00:05–05:35 SP de ter–sáb) chama `?cron=1&so=disciplina`; a fase
  `faseDisciplina` do `api/teams.js` roda ANTES do ranking e antes da checagem de dia não útil (sábado/feriado fotografa o dia que
  terminou), não depende do webhook do Teams, só avança o cursor `teams_estado.ultimaFotoDisc` com sucesso, e no tique diurno
  recupera até `DISC_RETRO_TIQUE`=5 dias por vez (cursor `discRetro`, nada antes de `DISC_HOJE_DESDE`=2026-10-21); a resposta do cron
  traz SÓ contagens; manual `?tipo=disciplina[&dia=][&dry=1][&confirmar=1][&forcar=1]` exige `CRON_SECRET`. (4) **Cartão:**
  `blocosDisciplina` lê a foto do mesmo dia do ranking e as até 7 anteriores (média só com ≥ 3; até 12 nomes por lista; sem foto =
  uma linha de aviso; falha de leitura nunca derruba o ranking; sem R$ nem `@`). (5) **Tela** `public/js/18d-disciplina.js` (prefixo
  `dsc`, vista `dashdisc`, 6ª aba do grupo `dash`): reusa as primitivas do 18c (`DSH_IND` ganhou o grupo `disc`: `dvenc`, `dnovos`,
  `dsaiu`, `dcomvenc`, `dplan`, `dcedo`, `dfech`, `dusou`, `dfeito`; `dshGranJ` leva `dia` aos rótulos), tabela por pessoa, grade dos
  últimos dias, drill para `hojetime`/`gestao`; leitura `GET /api/config?disc=1&gran=dia|sem&n=&ate=` (`discRota`: 401 sem
  identidade, 502 com a cfg ilegível, `no-store`, **recorte por papel no servidor** — quem não é gestor/negócio/diretoria/admin recebe
  os totais e só a própria linha); URL `kdg`/`kdp`; `'disc'` em `DADOS_PARAM_PROIBIDO` do `sw.js`. Sem função serverless nova (12).
  Testes (scratchpad `disc-plano/`, porta 8795, runner `roda.sh`): `disc-servidor-test.mjs` (`node --test`, 48 casos: lib, cron,
  rota manual, `?disc=1`, `plan1`/`fech1`, cartão), `servidor-disc.mjs` (fixture com 70 dias úteis, 1 sem foto, 1 `recuperada`, 3
  `retro`) e `disc-tela-test.mjs` (Playwright, 117); regressão: `dash-tela-test` (293) e `c1-graficos-test` (24) seguem verdes (só as
  asserções de contagem de abas foram atualizadas para 6). Documento: `docs/disciplina-2026-11-16.md`. **[Manual step]:** depois do
  merge, conferir na aba Actions que o cron noturno aparece e rodar `?tipo=disciplina&dry=1` com o segredo (a fase exige
  `CRON_SECRET` na Vercel). Desdobramentos no roadmap: R209 (mês a mês e prévia do dia), R210 (lembrete individual), R211 (metas e
  alerta), R212 (chaves dos vencidos), R213 (relatório de sexta); R196 e R198 ganharam a ligação.
- **Navegação por perfil (2026-09-13, a pedido do usuário):** o **Dexterity Hub** é o conteúdo
  genérico (para todos: Início, 📆 Hoje, ⏱ Apontar, 📥 Inbox, 🎯 Prioridades, 👤 Meu trabalho, ➕ Criar ticket);
  as áreas **Dexterity Entrega** (gestores de entrega/PMs), **Dexterity Negócio** (comercial,
  financeiro, controladoria) e **Dexterity Insights** (diretoria e governança) são grupos
  `data-area` no `index.html` que aparecem pela **lente do perfil** (`cfg.papeis`, `AREAS`,
  `papeisDe`/`areaVisivel`/`homePadrao` em `01-nucleo.js`, `aplicaLente` em `26-navegacao.js`).
  **Lente, nunca permissão.** Tela nova = linha no `NAVCAT` (com a área) + botão no grupo certo;
  tela aposentada = entrada em `VISTA_ALIAS` (29-url-topo.js) para o link antigo não quebrar.
  `npm run check` confere NAVCAT × VISTAS × index.html.
- **Grupos de abas (fases 2–3, 2026-09-14):** telas irmãs são **abas de um grupo** (`ABAS` em
  `26-navegacao.js`): `estado.vista` continua sendo a tela da aba (links `?v=`, listeners e
  VCHROME intactos); o grupo é só apresentação — uma entrada no menu (a tela principal) e a
  barra `#abas`. A fase 3 fundiu Negócio/Insights (📑 Contratos, 🛡 Apuração de contratos,
  📊 Visão Geral, 📚 Central de Relatórios) e a ficha do 📁 projeto ganhou a **🦴 espinha do
  projeto** (`projEspinha`/`projEspinhaVai` em `02-projetos.js`: chips que abrem Contrato,
  Plano, Execução, Apuração e Resultado já no projeto). `npm run check` confere ABAS × VISTAS × menu.
- **Fase 4 (2026-09-14):** a espinha ficou de **ida e volta** — 7 chips (+ 🤝 Parceria e 📅
  Cronograma) e o botão/chip `[data-proj-ficha="KEY"]` em qualquer tela volta à ficha
  (`projAbreFicha`, handler global em `02-projetos.js`; `projChipsFicha` nas listas de projetos).
  As abas ganharam **memória** (`abaLembra`/`abaUltima`, só no navegador: a entrada do menu abre
  a última aba do grupo; links, favoritos e Ctrl+K abrem a aba pedida) e **contadores** (`ABAS_N`,
  só com dado já carregado). A 🏦 Controladoria ganhou o **📁 Resultado do projeto**
  (`estado.ctrl.destaque` → `ctResultadoHTML`) e o bloco 🧭 Todas as categorias. A 📚 Central
  liga cada relatório às visões do Analytics (`anl`) e aos blocos das Métricas (`rm`) — chips na
  Central, selo "R08" do outro lado (`relCodigosDe`). Tela nova que entrega um relatório oficial
  = acrescentar o id em `anl`/`rm` do item de `REL_CAT`.

- **👤 Meu trabalho por intenção + ➕ Criar ticket (2026-10-27, a pedido do usuário: "organize melhor o menu Meu
  trabalho, mais explícito — transferir ticket, convidar para apontar, meus tickets em tal projeto"):** o menu do
  `index.html` tem **4 seções** `.navg-sec` (MEUS TICKETS · CRIAR TICKETS · MINHAS HORAS E REUNIÕES · MINHA SEMANA)
  e **uma regra de leitura só** (está no tour e na ❓ Ajuda): cada linha é **verbo + objeto**; **"…" no fim = o app
  pergunta o ticket/projeto antes**; **linha recuada (`.nav-sub`) = aba da tela de cima**. Desenho escolhido por um
  painel de 3 propostas × 3 juízes (`docs/menu-meu-trabalho-2026-10-27.md`). Mecânica: item de **ação** =
  `[data-acao="x"]` → **`navAcao(x)`** (26-navegacao.js), a porta única das ações sem tela própria (também os slugs
  `acao:x` do NAVCAT/Ctrl+K, sem ⭐); `meusproj` abre o seletor de projetos `abreMeusTicketsProjeto` (conta os meus
  abertos pela base do card da Início: `carregaVenc(MTP_ATE(), velho)` — assinatura `carregaVenc(ate, forca)` — com
  `estado.apontar.semVenc` ligado SÓ durante a chamada e devolvido ao que era, porque a chave do cache e a URL levam o
  semVenc e Esc no modal não pode deixar o Apontar com "Incluir sem vencimento" marcado; cache de outro dia ou > 5 min
  é relido; exige `id.accountId`, senão revalida) e cai no ⏱ Apontar por `hxAbreApontar(fil, {proj})` — projeto sem
  chamado na lista ganha `<option>` própria no select, para o filtro não ficar invisível; `transferir`/`convidar`
  passam pelo seletor 🎫 em modo escolher **com o título da ação** (`abreBuscaTickets(proj, aoEscolher, titulo)`; no
  modo escolher a linha não tem ⏱ e o rodapé diz "Enter escolhe") e, sem identidade, `abreIdentidade(motivo, {leitura,
  depois})` diz para quê e **continua a ação** depois da validação (`_idDepois`). Todo item
  de tela do 👤 leva **`data-exata`** (o rótulo diz a tela → o 29 não aplica a memória de abas `abaUltima`; ⭐,
  links e Ctrl+K não mudam) e o 📈 leva `data-aud="minha"`; `marcaVista` acende TODAS as entradas da vista e, entre
  entradas com audiência, só a da audiência atual. O **➕ Novo ▾ virou o botão direto `#navg-novo-b` "➕ Criar
  ticket"** (`data-v="planejar" data-exata`; estilo por id para vencer o realce genérico — pressionado/hover é `color:var(--cartao)`
  sobre `--grafite`, que inverte com o tema; no Dexterity canto 2px) — 6 dos 7 itens dele moram no 👤 e o ⏱ Apontar
  segue fixo na barra; **regra: o ➕ nunca é a única porta de nada**. 🔀 Transformar só no Ctrl+K; a 🎫 busca já tem a
  linha fixa da paleta (não entra no NAVCAT). `marcaVista` acende também a tela principal do grupo quando ela é botão
  fixo da barra (⏱ Apontar na aba ➗ Rateio) — nunca o ➕. A entrada de Entrega do 📊 planrel (sem `data-aud`) volta a
  audiência de `minha` para `gestor` (o 29) — a "minha" do 👤 não vaza para o time. Títulos das abas (`ABAS.rot`)
  **não** foram renomeados de propósito (R155). CSS: `.navg-menu` rola por dentro no desktop (teto medido ao abrir por
  `navMenuAltura`, limpo em `fechaMenusNav`; `max-width:calc(100vw - 32px)`; o cabeçalho do 👤 quebra linha), na gaveta
  do celular o `.nav-sub` recua 56px e os ícones de linha saem. Item novo no
  menu = linha no `index.html` (com `data-exata` ou `data-acao`) + `title` + caso em `navAcao` se for ação + NAVCAT.
  Teste: `menu-test.mjs` (Playwright: ações, seletor, Ctrl+K, sem identidade, estrutura, realce, celular 360px; perdido num
  reinício do ambiente — o `menus-test.mjs` de 2026-11-05 cobre os menus das áreas).
- **📱 Dexterity Hub de classe iPad (2026-11-09, a pedido do usuário: "deixe o aplicativo nativo para iPad, planeje com Fable,
  execute em um modelo mais barato"):** decisões do usuário — **PWA de classe iPad** (sem App Store), **todas as telas**, offline =
  **abrir e ler o que já carregou** (nada é gravado sem rede) e **Web Push nesta entrega**. (1) **`public/css/ipad.css`** (carrega
  depois do `mobile.css`; o computador com mouse não muda um pixel — `desk-shots` a 1440 com mouse: `ipad.css` vazio × atual = 0 px nas 52 telas; `main` × atual = 0 px em 49 telas — Início, Config e Roadmap diferem só pelo conteúdo novo (card ✨ Novidades, cartão 🔔, itens do roadmap)): só `@media`
  permitidas pelo gate de `check-entrega.mjs` ("🍎 ipad.css: …") — tablet `(hover:none) and (pointer:coarse) and (min-width:761px)`,
  paisagem `…(min-width:1024px)`, em pé `…(max-width:1023px)`, `(display-mode: standalone)` e `(pointer:coarse) and (min-width:601px)` — o `(pointer:coarse)` SOLTO só existe como contêiner do espelho
  aninhado `@media (min-width:601px) and (max-width:760px)` do Split View 2/3: **o gate reprova regra direta nele** (alcançaria o iPhone),
  `@media` aninhado fora desse padrão e texto terminado em `;` fora de bloco (`@import`/`@charset`)). Seções base + um bloco por grupo
  (`/* ---- 🍎 grupo: X ---- */`, ordem do mobile.css, montados pela T5 a partir dos blocos dos 5 grupos de telas); tokens
  `--ipad-lateral:272px/--ipad-alvo:44px/--ipad-gap:14px`; **nunca `*/` dentro de comentário CSS**. (2) **`navModo()`** (26) =
  `gaveta|lateral|barra` (lateral = toque ≥ 1024; mouse a 800 px segue `barra`); `navModoAplica` põe `body.nav-lateral`/
  `body.nav-recolhida`; ☰ recolhe a lateral (`navLateralToggle`, `localStorage jirainsight_nav_lateral_v1`, '0' = recolhida);
  `#conteudo` é contêiner `conteudo` só na lateral (blocos usam `@container conteudo`). Pilha `estado.nav={pilha,pos,indo}` (máx. 50,
  `navEntra` no `render()`, `navVolta/navAvanca/navVai`, botões `#nav-voltar`/`#nav-avancar` em `#nav-hist`, só com `body.pwa`;
  hook de teste `localStorage.jirainsight_pwa_sim='1'`), ⌘/Ctrl+[ ], ⌘1–5 (Início/Hoje/Apontar/Inbox/Prioridades), `tipToque`
  (balão por toque longo de 450 ms), `focusin` do modal rola o campo ao centro. (3) **Manifesto/abertura:** `id:"/"`,
  `display_override`, 4 shortcuts, 34 `apple-touch-startup-image` (`scripts/gera-splash.mjs`, 1,35 MB), `badge-96.png`.
  (4) **Web Push:** `api/_lib/webpush.js` (cifra RFC 8291 + VAPID ES256, sem dependência), `push.js`, `notifica.js`
  (`notificaPessoas(pendentes, mensagemDe, {tipo, push, teams})` — Teams **e** push), linha **`push_<accountId>`** em
  `jirainsight_config` (nunca na `cfg`, não desce pelo GET normal), `GET/POST /api/config?push=1` (`inscrever|cancelar|prefs|testar`,
  teto de 8 inscrições, `testar` com limite de 1/min em memória), tipos `convites|reunioes|sexta|plano` com URL relativa; **nada de R$,
  e-mail ou link no texto**. Cliente `public/js/31b-push.js` (prefixo `psh`, `pshEstado()` ∈ instalar|nao-suportado|negado|sem-id|
  carregando|erro|sem-chave|pedir|ativo; `pshAtivar` só com `ev.isTrusted`; cartão `#psh-card` na ⚙️ Central, ⋯ Mais `#btn-mais-notif`,
  aviso `.psh-aviso` no 📥 Inbox, selo do ícone). Envs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
  (`scripts/gera-vapid.mjs`); **`pushSubValida` só aceita hosts de push reais** (`web.push.apple.com`/`*.push.apple.com`, `fcm.googleapis.com`, `android.googleapis.com`, `updates.push.services.mozilla.com`, `*.notify.windows.com`; `PUSH_HOSTS_EXTRA` = hosts exatos extras) e recusa porta explícita e usuário/senha na URL (o servidor faz POST nesse endereço); o Teams do `avisaTeamsDM` tem teto de 4,5 s e o `?plan decidir` aguarda o `notificaPessoas` (teto 6 s) e devolve `aviso:{teams,push,tempoEsgotado}` na resposta (só contagens, sem nomes). (5) **Offline de leitura:** `sw.js` **v3** (desde 2026-11-22 **v4**, `ji-pwa-v4` — ícones novos) (`ji-pwa-v3` estáticos, **`ji-dados-v2`** dados por pessoa —
  chave `<origem>/__dados/<sha16(e-mail|token)|anon><path><query>` (o **par**: token errado/ausente não lê a cópia; o token nunca é guardado),
  2 MB/cópia, poda 150/7 dias (no activate e a cada 50 gravações); resposta com **`Cache-Control: no-store`/`private` NUNCA vira cópia**;
  lista fechada de rotas GET `/api/config`, `vencimentos`, `tempo`, `atividade`, `usuarios`, `projetos`, `reunioes`, `resumo`; parâmetros que
  bloqueiam o cache `uso pcli push custos portal ct ref dec kpis rentabhist semanal sr`; o `activate` apaga o `ji-dados-v1` (chave só por
  e-mail); **trocar/esquecer a identidade** (`salvaIdApontar`/`limpaIdApontar` → `idTrocou`, 13) apaga `ji-dados-v2`/`v1` e, se o **e-mail**
  mudou, solta o push da pessoa anterior (`pshSolta`, 31b: `cancelar` com a identidade ANTIGA + `unsubscribe`; só trocar o token não solta); resposta offline com **`X-JI-Offline`** e `no-store`; cache `ji-push` para push/`pushsubscriptionchange`);
  `fetchApp` (01, IIFE que embrulha `window.fetch`) recusa escrita sem rede com `OFFLINE_FRASE` e `estado.offline={em,desde}` liga a
  faixa `#offline-faixa`; gancho de teste `localStorage.jirainsight_sw_dev='1'` registra o SW em localhost
  (`swPermitido`, 30). (6) **Regras:** tela nova = regras no bloco do grupo do `ipad.css`, nunca fora de `@media`; teste de largura
  de conteúdo com a lateral usa `@container conteudo`; texto de push passa por `esc`/sem markdown; `pwaSimulado` só para teste e só em `127.0.0.1`/`localhost`.
  **Fora do escopo (medido):** o Split View 1/2 (**507–600 px**) fica com o `mobile.css` — `audit-final.json` a 507×1024: 0 ofensores, mas 975 alvos < 44 e 691 fontes < 12 nas 52 telas, sem meta nem bloco no `ipad.css` (o gate só aceita o espelho a partir de 601). **Ficou de fora de propósito:** o WebKit real (não há aqui — ver `[Manual step]`), `container-type` x `position:fixed` no Safari e
  o `dshMobile`/`usoDisp` com 760 px soltos. **Testes** (scratchpad `ipad-plano/`, `roda.sh <porta> <teste>`, fixture
  `servidor-ipad.mjs` com 4 personas): `ipad-base-test` (base, modos, pilha, atalhos, splash, manifest, gate), `push-servidor-test`
  (`node --test`), `push-tela-test`, `offline-test`, `sw-test` (node), `ipad-hub|apontar|entrega|negocio|insights-test` (auditoria
  `scripts/ipad-audit.mjs` lida como meta) — contagens e saídas na entrega abaixo. **[Manual step]:** criar as 3 variáveis VAPID na
  Vercel (+ redeploy) e testar no iPad de verdade. Desdobramentos no roadmap: R202 (fila de escrita offline), R203 (App Store/
  Capacitor), R204 (push de menções e do Inbox), R205 (Pencil/hover/atalhos ⌘ por tela), R206 (widgets e Atalhos da Apple); R051
  reescrito; R189, R026 e R123 saíram (superados). Documento: `docs/ipad-2026-11-09.md`.
- **🧭 Menus das áreas por seção (2026-11-05, a pedido do usuário: "organize mais explicitamente os menus, como o Meu
  trabalho — em Projetos um sub-menu para Portfólio e ficha, Marcos e Cronograma, Status report, e assim em diante; estou
  com dificuldade de achar as informações"):** Dexterity Entrega (PROJETOS · TICKETS E ALERTAS · HORAS E REUNIÕES DO TIME ·
  CLIENTE), Negócio (CONTRATOS · APURAÇÃO E FATURAMENTO · RESULTADO) e Insights (VISÃO EXECUTIVA · RELATÓRIOS · PLANEJAMENTO
  E USO) usam a MESMA mecânica do 👤 (`.navg-sec`, `.nav-sub`, `data-exata`, `data-aud`, `data-acao`), com a regra de
  leitura das áreas (na Ajuda e no tour, ao lado da do 👤): **a linha diz a tela e o que você acha nela; linha recuada =
  aba da tela de cima; "…" no fim = o app pergunta o projeto antes** (o 👤 é por intenção, "verbo + objeto"; as áreas são
  por informação). **Toda aba de grupo é uma linha recuada do menu da área** (tela/aba nova = linha no `index.html` com
  `data-exata` + `title` em TODA linha + NAVCAT; o `menus-test` reprova vista fora dos menus, exceto `config`/`roadmap` do
  ⋯ Mais e `meudia`). Rótulos reusam as palavras do `ABAS.rot` — os títulos das abas **não** foram renomeados (R155, agora
  reescrito para todos os grupos). Decisões: **🧭 Pendências do projeto (`gp`) mudou do grupo `gestao` para o `projetos`**
  em `ABAS` (4ª aba do 📁, ao lado do 📋 Status report; é a visão do gerente DO projeto) e **só UMA linha "…"**: **🔎 Abrir a
  ficha de um projeto…** (`data-acao="projficha"`, NAVCAT `acao:projficha`, → `abreEscolheProjeto({titulo,sub,aoEscolher})`,
  o seletor de projeto genérico do 26 — catálogo `tkbProjetos` + 🕘 recentes, Enter = 1º — → `projAbreFicha`); as demais telas
  por projeto já têm seletor próprio (R178). **👥 Dia do time** (`hojetime`) entrou em Entrega (`aplicaLente` não força o
  grupo por ela). **Contadores:** `navMenuContadores(g)` (26) pinta `abaN(v)` como `.nav-n` ao abrir o menu (chamado no 29 junto
  do `navMenuAltura`); linhas com `data-aud` ficam sem. **Borda direita:** `navMenuAltura` alinha à direita do botão o menu que
  não cabe à esquerda (Insights). CSS: `.nav-n` no `app.css`; `min-height:44px` nas linhas do menu na gaveta do celular
  (`mobile.css`). ⋯ Mais não mudou. Desenho em `docs/menus-areas-2026-11-05.md`. Teste: `menus-test.mjs` (Playwright, 171
  casos: estrutura, honestidade do recuo, cobertura das VISTAS, navegação e realce linha a linha, audiência, `data-exata`,
  seletor de projeto, lente, altura e borda no desktop, contadores, celular 360px com alvos ≥ 44px, teclado; fica no
  scratchpad `status-plano/`, ao lado do `roda.sh`). **Processo:** planejado por um modelo e executado por outro mais barato
  em 5 tarefas (T1 markup+CSS · T2 JS · T3 teste · T4 guias/tour/Ajuda/Novidades/Roadmap · T5 documentação); plano em
  `menus-plano/plano-fable.md` no scratchpad.
- **💰 Faturável pela categoria · 📊 Planejamento do time em Insights · 📑 Contratos com 📋 lista (2026-11-02, a pedido
  do usuário: "o número de horas faturáveis deve ser feito pela categoria do projeto JIRA"; "passe os relatórios de
  planejamento para o Insights"; "contratos cadastrados eu não consigo ver os dados deles, posso querer editar, deletar"):**
  (1) **`wFat(w, cat?)`** (01) é a leitura ÚNICA de "faturável" dos KPIs: `w.f` (o tipo, do servidor) **E** a categoria do
  projeto faturável — `CAT_FATURAVEL` = DEA/DEF/PEA/PEF/DAMS/PAMS sim · IMI/IPA/ITPR não · ARQ `na`; sem categoria no Jira, o
  prefixo "XXX |" do nome (o IMECI); desconhecido = `na`. O "tipo não faturável dentro de projeto faturável segue fora" foi a
  recomendação (o usuário não respondeu a pergunta). `fatProj(k)` tem memo por base de projetos; tela com base PRÓPRIA passa
  a categoria/sigla (`wFat(w,cat)` na 🏦 Controladoria e no ⏳ Meu tempo, `wFat(w,m.sigla)` nas 📈 Métricas) para não
  depender do catálogo carregado. Ficam **pelo tipo, de propósito**: a apuração do pacote AMS (16, `api/config`), o
  mínimo/teto do AMS na Início (08) e a 💹 Rentabilidade (17b — gate de paridade com `api/_lib/rentab.js`). Tabela editável e
  a regra no servidor = R160. (2) O 📊 planrel do time saiu do menu Entrega e mora só em **Dexterity Insights** (index,
  NAVCAT área `insights`, tour, Ajuda); a "minha" segue no 👤. (3) **📑 Contratos**: as duas abas abrem por
  `ctListaHTML` (16, prefixo `ct`) — uma linha por contrato, montada linha a linha em try/catch, com **👁 ver**
  (`ctVerDadosHTML`, modal com todos os campos + JSON; portalToken oculto), ✏️/⧉/🗑 que são os MESMOS `data-ad-*`/`data-pc-*`
  dos cartões (o 👁 fecha o modal e clica no botão da tabela — os handlers de sempre fazem o trabalho); cada cartão em
  try/catch vira `ctCardFalhaHTML` (cartão simples COM O MOTIVO) em vez de sumir; registro que não é objeto (null, texto) fica
  fora com aviso + 🧹 limpar (`ctItemValido`) — um `null` em `cfg.parcerias` derrubava a 🤝 inteira; os blocos 🧾 Próximas
  notas e 💰 caixa da 🤝 também em try/catch (`bloco`). Na 🏢 o formulário só abre por **＋ Novo contrato** (`#ad-novo`,
  `estado.admin.novo`), editar ou duplicar — ou sem contrato nenhum. **Não deu para reproduzir o "4 cadastrados, nenhum
  cartão" de produção**: o painel publicado e o Supabase dele não são acessíveis daqui; a tela agora mostra o motivo se
  acontecer de novo. (4) **🛟 `render()`** (26) = `try{ renderVista() }catch{ telaComErro(e) }` — tela que quebra mostra o
  cartão `.tela-erro` (↻ tentar de novo · 🏠 Início) e o erro é relançado com `setTimeout` para seguir no pageerror dos testes.
  Teste: `contratos-fat-test.mjs` (Playwright, 52 casos, 8790).
- **📇 Ficha do cliente (2026-11-18, R183 do roadmap, a pedido do usuário: "como está o cliente numa tela só"):** vista **`clficha`** (módulo `16l-cliente-ficha.js` — era `16h-cliente-ficha.js` no PR; renomeado ao integrar à main de 2026-12-07 porque a main já tem `16h-parcerias-modelo.js`, prefixo **`clf`**, exceção `clFicha`), 4ª aba do grupo `admin` (📑 Contratos, depois de 🏢 Clientes · 🤝 Parceiros · 🗓 Alocação e timesheet), linha recuada no menu Negócio, URL `?v=clficha&cli=<id>&clp=<ciclo|ciclo-1|mes|mes-1|livre>` (+ `clde`/`clate`); sem `cli` válido mostra o seletor (e o card "Sem cliente ligado"). Assunções **A1–A8** (o usuário não respondeu às perguntas abertas; seguem como assunção): **A1** forma/URL/chip "🏢 Cliente" na 🦴 espinha do 📁 Projetos e botão 📇 no cartão da 🏢 Clientes · **A2** só leitura, nenhum `salvaCfg()` · **A3** R$ só para `CT_PAPEIS_FIN` (`clfVeFin`; lente, não segurança) · **A4** período padrão = ciclo de faturamento do cliente (`pcPeriodo`), lido até hoje, livre até 62 dias · **A5** projetos = contratos e planos com `clienteId` + frentes de parceria **pelo nome** da consultoria (`CLF_PC_POR_NOME`) · **A6** receita pela regra da Controladoria (`clfFin` espelha `ctAgrega`: `wFat`, `ctCustoBase`, `ctContratoDe`); plano cujo `p.contrato` é a parceria não gera nota própria · **A7** leituras automáticas só até 62 dias (`CLF_AUTO_DIAS`); o resto (ciclo longo, "plano desde o início") atrás de botão "ler" · **A8** semáforo só o manual da linha `sr_<KEY>` (`GET /api/config?sr=KEY`, lote de 12, 3 em paralelo, TTL 10 min). **`clFicha(cli, per, o)` é pura** (sem rede, sem gravar); só **`clfGarante(F)`**, chamada por `clfRender`, dispara leituras (`/api/tempo?desde&ate` em `estado.clf.tempo`, chave `de|ate`, uma em voo por chave, falha não se repete sozinha). Fontes únicas reusadas e os ajustes em módulos existentes: `consumoContrato(c, wl0)` e `amsConsumoCiclo(c, cyc, wl0)` aceitam a lista de worklogs; o `volta` de `ctGaranteReal` e o `rpReRender` também redesenham a ficha. **Regras:** leitores não criam objetos na `cfg` (`clfSnap`/`clfRestaura` desfazem o que os leitores de outros módulos criam); usar `clfCenario(p)` e nunca `pcLista()`/`rpPlanos()`/`rpCenario()` no render; `ctConsumoHoras`/`rpGaranteReal` só com guarda; `esc()` em texto e `escA()` em atributo para tudo da `cfg`/`sr_`; callbacks assíncronos conferem `estado.vista==='clficha'`; cada bloco é montado à parte (um que lança vira aviso só no bloco). **Revisão independente (2026-11-18):** (a) plano de horas sem `p.contrato` cujo `p.projeto` é `f.proj` de parceria ligada não gera nota própria (`donoPar` em `clfNotas`) e a linha da parceria diz "(inclui o plano …)"; (b) **`estado.clf.forca`**: o ↻ Atualizar liga; as leituras seguintes vão com `nocache=1`, `clfTempoAcha`/AMS ignoram `estado.ctrl.tempo`/`estado.ams.dados`, `ctGaranteReal(c, forca)` relê as horas abertas e a flag desliga sozinha quando não há leitura em voo; (c) `clfDataValida` (AAAA-MM-DD possível, ano ≥ 2000) vale em `clfPeriodo`, `leURL` e `clfTempoPede` (nunca pede `desde>ate`); campo de data ignora ano < 2000 e espera 400 ms; período > `CLF_AUTO_DIAS` sem leitura mostra `[data-clf-ler-per]`; (d) AMS futuro/encerrado = consumo `fora` ("fora da vigência"), sem `lerChave`; `[data-clf-apur]` só no AMS; (e) `clfDtBR` escapa; `clfSnap` também desfaz `equipe[].regras`. Testes agora: calc 42, tela 130 (26 casos). **Fora:** evolução de 12 meses, cliente explícito na parceria, PDF/resumo, saldo desde o início da vigência, R$ recortado no servidor — desdobrados em **R218–R222**. **Testes** (fora do repo, em `clientes-plano/`, porta **8796**): `ficha-calc-test.mjs` (36, `node --test`) e `ficha-tela-test.mjs` (Playwright, 100 asserções, 19 casos, via `roda.sh 8796 ficha-tela-test.mjs`) sobre `servidor-ficha.mjs`. Plano em `clientes-plano/plano-fable.md`; desenho em `docs/ficha-cliente-2026-11-18.md`.
- **📑 Contratos de clientes: manutenção (AMS · horas abertas · horas fechadas) + JI-299 (2026-11-18, a pedido do usuário: "verificar as funções
  de editar e fazer manutenção dos contratos de AMS e de horas abertas e fechadas, resolva também esse issue JI-299"):** o JI-299 (🐞 Reportar:
  "não consigo mudar o campo do ciclo de faturamento — não aparecem opções … no cadastramento de novo contrato") tinha duas causas: o `<select>` só
  listava `cfg.clientes` (sem cliente cadastrado só existia "— nenhum —") e `clPodeEditar()` era `souAprovador()` — quem não é gestor cadastrava
  contrato mas nunca criava o ciclo. **D1** `CL_SO_GESTORES=false` (16g): `clPodeEditar()` = qualquer pessoa identificada, como o contrato e como
  `PC_SO_GESTORES` das parcerias; o servidor nunca protegeu `clientes`/`contratos`, então a trava era só aparência (R045 reescrito: religar na
  tela **e** em `CHAVES_PAPEL`). **O campo do ciclo** (`#ad-ciclo`, `ctCicloCampoHTML`, estado em `estado.admin.form.ciclo`): `<select
  id="ad-cliente-id">` com "mês civil", um ciclo por cliente e **`__novo` "＋ Novo ciclo para este cliente"** (`#ad-cl-fecha`, `#ad-cl-fatdia`,
  `#ad-cl-inicio`, prévia `#ad-ciclo-previa` sem gravar nada, dica `#ad-ciclo-dica`); **o cliente só nasce no salvar do contrato**, depois de todas
  as validações e confirmações, com o nome digitado em Cliente (`clPorNome(nome) || clCria(...)` — mesmo nome reusa), na MESMA `salvaCfg()` do
  contrato; digitar um nome que casa sugere o ciclo (só com `tocado===false` e sem vínculo de origem); `clRender()` chama `ctCicloAtualiza()` (o
  select do formulário aberto acompanha o bloco 🗓); o cartão ganha a linha `[data-ad-ciclo-l]` com 📅 `[data-ad-ciclo-ver]` ou "definir"
  `[data-ad-ciclo-def]`. A dica separa "Ciclo de apuração" (pacote do AMS) do ciclo de faturamento do cliente (usado também pela 💹 Rentabilidade,
  `17b` lê `c.clienteId`). **Formulário à prova de redesenho:** todos os campos moram em `estado.admin.form.campos` (mapa `CT_FORM_IDS` — **campo
  novo no formulário = entrada no mapa**), `renderAdmin` desenha a partir dele e devolve foco e cursor (`ctFocoGuarda`/`ctFocoRestaura`); antes
  qualquer redesenho (consumo das horas abertas chegando, mescla de conflito da config) apagava o digitado. **Regras do salvar** (`salvaContrato`):
  trocar o tipo limpa o que era só do tipo anterior (AMS: `apuracao`, `horasCiclo`, `minMes`, `tetoMes`, `bancoHoras`; alocação) e os consumidores só
  olham AMS (`08-inicio.js` mínimo/teto; `portalHorasContrato` em `api/config.js`, que usa `horasCiclo` só em AMS); `fim` existe em **todos os
  tipos** (`fim < início` recusado) mas **não muda conta nenhuma** (R215); teto < mínimo recusado; AMS sem horas/sem início só avisa
  (`.ad-avisos`); mudar a apuração ou o início de um AMS que tem ciclo já faturado pede confirmação com a contagem (`ctFaturadosOrfaos`, as marcas
  ficam guardadas); contrato removido por outra sessão durante a edição → mensagem e "Salvar como novo contrato" com os dados mantidos; editar
  confirma com o que mudou (`ctDifTxt`); remover lista o que está ligado (`ctRemoveTxt`: link e contas do cliente, ciclos faturados, projetos —
  a limpeza no servidor é o R217); a lista de projetos etiqueta "já em CT-00x" (`.ad-proj-outro`); "Editar no Admin" rola até o formulário
  (`ctVaiProForm`). **Histórico:** `contrato-criar`, `contrato-editar`, `contrato-remover`, `ciclo-cliente-criar` (`logAcao(…, false)` + uma
  `salvaCfg()`; sem R$ no texto); o faturamento de ciclo grava `c.cliente` (era `c.nome`, que não existe). Mobile: cinco regras no bloco
  `📱 grupo: config` do `mobile.css`. **Ficou de fora (de propósito):** consumo de bolsa/projeto desde o início (R214), contrato encerrado fora das
  contas (R215), AMS com aditivo por vigência (R216), revogar portal ao remover (R217); R040 e R184 reescritos. Testes (scratchpad
  `contratos-plano/`, porta 8796, runner `roda.sh`): `contratos-manut-test.mjs` (Playwright, 122 asserções: A–K — ciclo, redesenho, campo não mexido segue a versão do colega na mescla, trocas de tipo,
  AMS faturado, conflito, remover, duplicar, celular 360 px) contra `servidor-contratos.mjs`, e `contratos-servidor-test.mjs` (`node --test`, 8
  casos do `portalHorasContrato`). Documento: `docs/contratos-manutencao-2026-11-18.md`.
- **💹 Rentabilidade: terceirizado interno · ciclo por cliente · faturamento pelo vendido · ⚖️ vendido × gasto · 📖
  indicadores explicados · 📸 fotos diárias/semanais (2026-11-02, a pedido do usuário; planejado por um modelo e
  executado por outro mais barato em 5 tarefas, plano em `rentab-plano/plano-fable.md` no scratchpad):** decisões do
  usuário — todos os planos de horas passam a faturar pelo **vendido**; **nosso ciclo = mês civil**; terceirizado com
  **valor-hora de repasse**. (1) Papel `terc` (`RP_PAPEIS`), `al.rep` R$/h (`rpRepH`: vazio = custo/h → números IGUAIS
  aos da execução); `rpEsf` é a soma ÚNICA do esforço (exec+gestao+terc); `rpCalc` dá a visão do PROJETO (custo com
  repasse) e a CONSOLIDADA (`custoCons`, `margemCons`, `resultadoCedente` = repasse − custo real); `rpCustoRealH` custeia
  o realizado do terceirizado pelo repasse. (2) **`cfg.clientes`** (módulo `16g-clientes-ciclo.js`, prefixo `cl`, bloco em
  📑 Contratos › 🏢 Clientes) com o MESMO modelo de ciclo do contrato de parceria (`fatFecha`, `fatDia`, `ajustes[ym]`,
  `inicio`) — reusa `pcPeriodo/pcPeriodos/pcCiclosLista/pcCicloAjusta`; leitores `clLista`/`clDe` não criam a lista.
  Precedência dos ciclos no plano (`rpCiclosDe`): **cliente (`p.clienteId`) › 🤝 contrato › mês civil**; o `pcPeriodos`
  dos contratos NÃO mudou (as chaves dos itens do Odoo dependem dele). (3) `rpFatBase(p)` = `'apontado'` só quando
  gravado, senão `'vendido'`: cada ciclo fatura as horas vendidas rateadas nele × vh (fechado cheio, corrente pro rata
  por dias úteis, depois do fim do contrato 0), salvo `p.fatMan[ym]` digitado (setter cria, leitor não) — `rpPeriodosFat`
  (pura, alimenta o Odoo) dá `horasAuto/man/horas/valor/encerrado`; `rpFatCalc`/`rpFatAte`/`rpFracaoCiclo`; `rpReal.porDia`.
  (4) Bloco **⚖️ Vendido × gasto** (`rpVgCalc`, `rpSemanas` com `rpVendEntre` portado ao painel): período, ciclo, semana,
  por pessoa, em h e R$ (verde = ganho). (5) **`RP_EXPLICA` é a fonte ÚNICA das explicações** — alimenta o `data-tip`/
  `data-tip2` de cada indicador e o `<details class="rp-glossario">` "📖 Como ler estes indicadores"; indicador novo =
  entrada nova ali (o teste reprova KPI na tela sem `data-rp-ind`). (6) **Fotos** em `jirainsight_config` (nunca na cfg):
  `rpdia_<AAAA-MM-DD>` e `rpsem_<segunda>` (`api/_lib/rentabFoto.js`, formato v1 no cabeçalho), fase do cron do
  `api/teams.js` no 1º tique ≥ 06:00 de dia útil (até 10 dias por tique, recupera fim de semana/feriado/cron parado,
  cursor `teams_estado.ultimaFotoRentab` só com sucesso; manual `?tipo=rentab` com CRON_SECRET), leitura
  `GET /api/config?rentabhist=1&plano&gran` (identidade; só a fatia do plano) e a seção 📈 Histórico do plano
  (`rpGaranteHist`, estado só na sessão, uma leitura em voo). **Gate de paridade** (`check-rentab-paridade.mjs`) agora
  carrega 16b e 16g no vm e compara custo/papel, ciclos, faturamento pelo vendido e o realizado até um dia (`rpRealAte`)
  — a foto do servidor tem os mesmos números da tela. O rodapé do app mostra só a versão (PR + descrição). Testes:
  `rentab-terc-test` (59), `clientes-ciclo-test` (113), `rentab-fat-test` (123, relógio fixo em 10/09/2026),
  `rentab-hist-test` (102), `agsem/rentab-foto-test` (79).
- **📋 Status report do projeto (2026-11-05, a pedido do usuário: "uma ferramenta para atualizar o status report de projeto:
  pegar os itens abertos que vencem na próxima semana ou do tipo bug; templates para atualizar o comentário no ticket com a
  própria ação; tudo intuitivo, fácil de ler as pendências e de atualizar; todo mundo com a mesma visão das próximas atividades
  e da situação do projeto"):** decisões do usuário — **D1** horizonte = até o **domingo da próxima semana** (`meta.ate`, constante
  no servidor); **D2** **qualquer pessoa identificada** edita a situação (`SR_SO_GESTORES=false` nos DOIS lados — 20c e
  `api/config.js` — religa a restrição a gestores/gerentes); **D3** o 📝 Atualizar também muda **nova data e status**, opcionais;
  **D4** em projeto **AMS** o comentário sai como **nota interna** por padrão (caixa 🔒 marcada). Tela `public/js/20c-status-report.js`
  (prefixo `sr`, vista `statusrep`, aba do grupo 📁 Projetos, `?v=statusrep&srproj=KEY` — `srproj` tem nome próprio para não
  disputar o `?proj=`; chip 📋 na 🦴 espinha e botão `[data-gp-statusrep]` na 🧭 Pendências; é o **R01** da 📚 Central). **Dados:** os
  itens vêm de `GET /api/vencimentos?statusrep=KEY` (conta de serviço: abertos vencidos/da semana/da próxima + bugs abertos, com
  o último comentário `ult` e o último COM marcador `sr`); a **situação do projeto** (semáforo, resumo, ≤ 10 próximos passos,
  riscos, 12 versões de `hist`) mora na linha **`sr_<KEY>`** de `jirainsight_config`, lida por `GET /api/config?sr=KEY` e gravada
  por `POST ?sr=1 {acao:'salvar', proj, base, dados}` (identidade conferida no Jira, trava otimista por `rev`, `por`/`atualizadoEm`
  sempre do servidor) — **nunca na `cfg`**; os **modelos** de comentário ficam em **`cfg.srTemplates`** (8 padrões em
  `SR_TPLS_PADRAO`; ⚙️ Modelos só para gestor/admin, `srPodeEditarTpl`); o comentário leva o marcador
  **"📋 Status report · <ic> <rot>"** na 1ª linha (`srMarcador`) — é por ele que a tela acha o último status report e o tipo
  (`srTipoDe`, pelo emoji; modelo renomeado continua reconhecido). **Regras:** `srTemplates()` é LEITOR e não cria
  `cfg.srTemplates` (criar `[]` no render marcaria a chave como mexida por esta sessão e ela venceria o remoto na mescla);
  **uma `salvaCfg()` por ação** (o `logAcao(…, false)` por ação — status-report, reprogramar, status — e uma gravação só);
  ordem **comentário → data → status** (o comentário falhou, para; data/status que falham são ditos sem desfazer o comentário
  publicado); **atualização otimista** (`srAplicaLocal`, linha e grupo já refletem) e a leitura seguinte vai com `nocache=1`
  (`estado.sr.sujo` — cada função da Vercel tem o seu cache); "↺ voltar aos padrões" e "voltar às versões" pedem confirmação;
  ✏️ Editar aparece para todos e pede a identidade; no conflito (`rev` velha) a versão do colega aparece acima do formulário
  aberto e o texto digitado é mantido; o campo de nova data do modal é `#sr-novadata`; o ⏭ (`srProximo`) pula o que já foi
  atualizado hoje. Semáforo sugerido = `srSaudeAuto` (regra dita no `data-tip`), o manual vale mais. Testes (scratchpad
  `status-plano/`, contra o `servidor-sr.mjs`): `sr-servidor-test` (39, handlers reais com Jira/Supabase falsos),
  `status-report-test` (28), `status-report-at-test` (47), `status-report-cab-test` (34), `boot-test` (6) e `erro-troca-test` (1).
  **Processo:** planejado por um modelo e executado por outro mais barato em 5 tarefas (T1 servidor · T2 tela · T3 📝 Atualizar ·
  T4 situação editável + ⚙️ Modelos · T5 entrega); plano em `status-plano/plano-fable.md` no scratchpad. Desdobramentos no
  roadmap: R172–R176.
  **🧩 Tipos fora do relatório (2026-11-05, a pedido do usuário: "excluir alguns tipos de itens que não precisam aparecer no
  report, por exemplo épicos, histórias, reuniões"):** decisões do usuário — lista **padrão** para todos + lista **própria por
  projeto**; **qualquer identificado** muda (`SR_EXCL_SO_GESTORES=false` religa a restrição); o excluído **some sem rastro**
  (blocos, KPIs, semáforo sugerido, "fora do relatório", 📋 texto, contador da aba); o padrão nasce com **Épico, História e
  Reunião** (`SR_EXCL_PADRAO`; sinônimos em `SR_TIPO_GRUPOS`: Epic, Story/User story, Meeting). Mora em **`cfg.srTiposExcluir`**
  = `{ padrao:{tipos,por,em}, proj:{KEY:{proprio:true,tipos,por,em} | {proprio:false,por,em}} }` — **sempre objetos com
  por/em**, nunca lista vazia solta (na mescla de três vias "vazio não conta como mudança": um `[]` de "não excluir nada"
  sumiria num conflito); voltar ao padrão grava `proprio:false` em vez de apagar a chave. `srExcl(proj)` é LEITOR (fonte
  `proj`/`padrao`/`fixo`, não cria nada); `srTiposSalva` grava + `logAcao('sr-tipos',…,false)` + UMA `salvaCfg()` e só regrava
  o padrão se ele mudou (`srMesmaLista`). A leitura manda a lista **expandida e normalizada** (`srExclChave`, sem acento,
  minúsculo) em `&excl=`; o servidor (`srExclDe`/`srNormTipoS` em `api/vencimentos.js`) tira o tipo ANTES do teto de 200, não
  lê os comentários dele, não o conta em `meta.fora` e põe a lista na chave do cache; `meta.tipos` = abertos por tipo ANTES da
  exclusão (só para o modal 🧩 oferecer os tipos do projeto). A tela filtra de novo em `srCalc` (vale na hora, antes da
  releitura) e o cache da tela guarda a lista (`cache[proj].ek`; `s.carregando` = `proj|lista`). Modal 🧩 (`srAbreTipos`,
  estado `_srX`, zerado em `srAoFecharModal`): candidatos = `meta.tipos` + a lista + o padrão fixo, um por grupo de
  sinônimos (`srCanonTipo`); "＋ outro tipo" (Enter); "↺ Épico, História e Reunião". Testes: `sr-servidor-test` (+8 = 47) e
  `status-report-tipos-test.mjs` (Playwright, 37 casos: padrão e sinônimos na URL, sem rastro na tela e no texto, KPI e
  contador, modal, padrão × lista própria, outro projeto segue o padrão, Cancelar não grava, voltar ao padrão sem regravar,
  leitor não cria a chave, mescla de três vias, sem identidade, celular 360 px); fixture com ACME-110…113 (Épico, História,
  Reunião, Story) e o mesmo filtro no `servidor-sr.mjs`. Desdobramento: R190 (rótulo/status/épico e a mesma lista na 🧭).
  **✅ Concluir · 👤 Transferir · ⋯ no status report (2026-11-06, a pedido do usuário: "além do botão atualizar, outro botão
  para eu poder finalizar o ticket, transferir para outra pessoa, parecido com as opções que eu tenho no Apontar"):**
  decisões do usuário — **D1** a coluna de ação da linha fica `📝 Atualizar · ✅ Concluir · 👤 Transferir · ⋯`, e o menu ⋯
  (`.sr-mais`, `role="menu"`, um aberto por vez, Esc/clique fora/escolher fecham; `estado.sr.mais`, só na sessão) traz
  🔁 Mudar status · ⏱ Apontar horas (→ `abreModalApontarGx`, nada novo) · 💬 Comentar · 📅 Reagendar; **D2** o Concluir publica
  um comentário **pré-preenchido e editável** (modelo de tipo `concluido`, `{data}` de hoje e os outros `{campos}` tirados por
  `srSemCampos`; apagado = só a transição) e em projeto AMS sai como 🔒 nota interna (marcada); **D3** o Transferir escolhe a
  pessoa (`srPessoasDo`: do projeto primeiro; "para mim"; "sem responsável") e o comentário opcional já leva a @menção
  (`mnPickerHtml` com a pessoa marcada) — sem mensagem no Teams nesta entrega (R191); **D4** concluído **sai da lista na
  hora** (`srRemoveLocal`, com o `srProximo` calculado ANTES de remover), KPIs e semáforo recalculam e o ⏭ leva ao próximo.
  **Mecânica:** UM modal para as cinco ações — `srAcaoAbre(k, modo)` / `srAcaoExecuta()`, modo ∈ concluir · status ·
  transferir · comentar · reagendar, estado `_srA` zerado em `srAoFecharModal` (`srAbreAtualizar` zera `_srA` e `srAcaoAbre`
  zera `_sr`, para o ⏭ não abrir dois modais); sem identidade → `abreIdentidade(motivo, {depois})` e a ação continua. **Ordem
  por modo (a ação principal por último ou primeiro conforme o caso):** concluir e status = comentário → transição; transferir
  = **atribuir → comentário** (a troca é a ação principal; comentário que falha é dito e a troca fica); reagendar = comentário
  → data; comentar = só o comentário. Falha no **primeiro** passo para tudo, mostra o erro no próprio modal e não grava nada;
  falha no segundo vira aviso no modal de resultado sem desfazer o primeiro. Concluir escolhe a transição `done` que não casa
  `/cancel/i` (preferindo `/particip|realiz|feito|conclu|done/i`; sem nenhuma `done`, oferece todas com aviso). **Uma
  `salvaCfg()` por ação** (`logAcao(…, false)` por passo: `status-report` + `status` · `transferir-resp` · `reprogramar` ·
  `comentario` — o comentário avulso grava `comentario`, a Gestão grava `comentar`). **Otimista:** `srAplicaLocal` (status/
  statCat, resp/respId, venc, `ult` e `sr` quando o comentário tem marcador) e, depois, `estado.sr.sujo=true` +
  `estado.gp.cache={}` + `invalidaCacheDados()` + `renderSr()`; a leitura seguinte vai com `nocache=1`. Reagendar também tira
  o item da lista local quando fica sem data (e não é bug) ou depois do horizonte do relatório — o servidor o tiraria na
  próxima leitura. O chip "amanhã" é o dia seguinte do calendário (`srMaisDia`), não o próximo dia útil. Validações: transferir
  para quem já é o responsável, reagendar para a mesma data e tirar a data de ticket sem data são recusados; Concluir e Mudar
  status só habilitam depois de ler as transições. Rótulos dos botões em `<span class="sr-rot">` (somem até 1300 px — a 1280 com rótulo a
  tabela estourava —; `title` e `aria-label` ficam, sem `data-tip`, que dobrava o tooltip); no `mobile.css` o
  item vira cartão até **880 px** (no tablet em pé os 4 alvos de 44 px não cabiam na grade e o ⋯ ficava fora da tela). **Fixture:** `servidor-sr.mjs` aceita `POST /api/transicao {atribuir:true, accountId}` (vazio = sem
  responsável) com `FALHAS.atribuir`, antes do `transitionId`; `CHAMADAS` guarda a ordem das chamadas. Teste:
  `status-report-acoes-test.mjs` (Playwright, 179 casos: estrutura e ⋯ no teclado, ordem das chamadas por `CHAMADAS`,
  remoção otimista e contador da aba, AMS/🔒, falhas por passo — `FALHAS.comentar/transitionId/atribuir/listar` —,
  preferência da transição de conclusão e "nenhuma done" via `TRANS_OVERRIDE` da fixture, filtro 🙋, regra
  `manual`/`mencMan`, continuação `depois` após identificar, resposta com o modal já fechado, `sujo`→`nocache=1`,
  larguras 360/800/820/1150/1200/1280). **Revisão em 3 lentes** (regras, UX/celular, cobertura do teste) no mesmo dia:
  breakpoints 1100→1300 e 760→880, tooltip duplicado, setas do ⋯ presas com o foco fora, contador da aba velho,
  ⏱ do ⋯ sem motivo de identidade, `listar` falho sem saída, `para` do histórico com o rótulo da option — todos
  corrigidos. Desdobramentos: R191 (aviso no Teams ao transferir) e R192 (concluir com horas e em lote).
  **👍 No prazo num clique (2026-11-19, a pedido do usuário: "um botão no Status report para itens que estão todos ok e sem risco
  — só marcar que está planejado e sem risco"):** tipo novo `noprazo` em `SR_TIPOS` (🟢 "No prazo, sem risco", `cor:'good'`) e modelo
  padrão `t-noprazo` ("Planejado e sem risco: segue no prazo de {data}."); o botão `[data-sr-ok]` (primeiro da coluna de ação,
  `srAcoesLinhaHTML`) chama **`srOkRapido(k)`**: SEM modal, publica o comentário com o marcador (o modelo `noprazo` de
  `cfg.srTemplates` se houver, senão o padrão; `{data}` = vencimento; sem data some o "de {data}"), em projeto AMS como 🔒 nota
  interna, `logAcao('status-report',…,false)` + UMA `salvaCfg()`, `srAplicaLocal` + `sujo`; falha = toast e nada gravado.
  Item **vencido não tem o botão** (não está "no prazo") e o marcado hoje vira `.sr-ok-feito` "👍 Marcado". Teste:
  `status-report-ok-test.mjs` (Playwright, 23 casos, contra o `servidor-sr.mjs`). Desdobramento: R251 (em lote).
  **⏱ Horas da semana no status report (2026-11-20, a pedido do usuário: "uma visão de quantas horas o pessoal apontou nos dias
  anteriores vs o que está planejado no planejamento semanal; ver como o pessoal vem gastando seu tempo"):** decisões — **D1** aparece
  quem tem atividade NESTE projeto no 📋 plano da semana OU apontou nele na janela, com as horas do projeto e, ao lado, o total do dia
  da pessoa em todos os projetos · **D2** janela = semana corrente até ontem, dia a dia, com ‹ › (até 26 semanas) · **D3** por pessoa e
  dia planejado × apontado no projeto, colorido pelo desvio, e o detalhe "onde mais foi o tempo". **Sem servidor novo, nada na `cfg`,
  sem R$** — só leitura: `POST /api/config?plan=1 {acao:'relatorio'}` (aberto a todo identificado, como o 📊 planrel) + `GET
  /api/tempo?desde=<segunda>&ate=<domingo>` (MESMA URL de semana cheia do planrel, para dividir o cache do servidor). Módulo
  `public/js/20e-status-horas.js` (prefixo `srh`, sem DOM nem listeners): `srhJanela(hoje,w)` (semana padrão = a do último dia útil
  antes de hoje, então **na segunda — ou no 1º dia útil depois de feriado — mostra a semana passada inteira**; hoje nunca entra),
  `srhCarrega(w,forca)` (uma leitura por SEMANA, não por projeto: trocar de projeto só recalcula; TTL `SRH_CACHE_MIN`=5; `/api/tempo`
  que cai nos 7 dias em silêncio vira erro por `meta.janela!=='custom'`/`startDate`; plano que falha = estado parcial só com o
  apontado; falha não insiste sozinha; cache de outra identidade descartado), `srhCalc(proj,jan,dd)` (PURA, fonte ÚNICA da conta;
  "sem plano" ≠ 0h planejadas — a célula fica sem cor de desvio) e `srhResumo`. **`mpSitDe(pl,re)`** (04) é a régua extraída do
  `mpComparativo`: o mesmo desvio tem a mesma cor aqui, no Meu Planejamento e no planrel. Tela no `20c` (`srhSecaoHTML`/
  `srhCorpoHTML`/`srhPinta`/`srhAoChegar`/`srhAbrePessoa`): `<details id="sr-horas">` recolhido por padrão, **nada é lido enquanto
  fechado**; `srhPinta` troca só `#sr-horas-corpo` e `#sr-horas-res` (não chama `renderSr`: não fecha o ⋯ nem rouba foco). **Guarda
  obrigatória** no listener de `toggle`: `h.aberto===d.open` → sai, porque o `replaceChildren` do `renderSr` recria o `<details open>`
  e dispara `toggle` de novo (laço). Cor nunca é o único sinal (✓ ▲ ▼ ∅); no celular a tabela vira cartão por pessoa (`mobile.css`,
  `ipad.css`). URL `srh=1` e `srhw` (só quando ≠ semana padrão; futuro cai na padrão). O texto do 📋 Copiar leva o bloco ⏱ só com a
  seção aberta e carregada. Teste (scratchpad `status-plano/`, contra `servidor-sr.mjs`, porta 8791): `status-report-horas-test.mjs`
  (Playwright, 106 asserções, blocos A–L; achou e corrigiu Enter/Espaço na linha da pessoa e `srhw` no futuro; o E10 é da revisão do PR #238: o total da pessoa conta todos os dias da janela, inclusive sábado só em outro projeto, e o % do modal nunca passa de 100); regressão `status-report-test` 28, `-at` 47, `-cab` 34, `-acoes` 179, `-tipos` 37, `-ok` 23, `sr-achar` 28, `boot` 6 verdes. Documento: `docs/status-horas-2026-11-20.md`.
  Desdobramentos no roadmap: R252 (recorte por papel e "só planos enviados"), R253 (na 🧭 Pendências e na sexta), R254 (tendência de
  várias semanas), R255 (hoje parcial e alerta de desvio).
- **🔗 Custo/h das pessoas vindo do Odoo (2026-11-06, a pedido do usuário: "onde está o custo dos funcionários usado no
  Jira Insight? É para vir do Odoo"):** o custo/h morava SÓ em `cfg.custosPessoa` (R$/h por accountId), digitado no ⚙️ da
  🏦 Controladoria — a rota `GET /api/usuarios?custos=1` lia o `hourly_cost` do `hr.employee`, mas o único botão que a
  chamava ficou na Alocação arquivada (R076). Decisões do usuário: **automático + botão** e **quem não tem par no Odoo mantém
  o manual e a tela avisa**. **`api/_lib/custosOdoo.js` é a fonte ÚNICA** (`odooEnv` · `lerFuncionariosOdoo` — só ativos,
  campo `ODOO_CAMPO_CUSTO`, padrão `hourly_cost` · `casaCustos` — e-mail de trabalho primeiro, depois nome sem acento ·
  `aplicaCustosOdoo` — pura · `sincronizaCustos` — lê o `default`, aplica e grava com **trava otimista pelo `updated_at`**, 3
  tentativas, nunca last-writer-wins). Chamada por DOIS lugares: a fase **`custos` do cron** do `api/teams.js` (1º tique ≥
  `CUSTOS_ODOO_HORA`=06:30 de dia útil, cursor `teams_estado.ultimaSincCustos` só com sucesso; a resposta do cron traz SÓ
  contagens; manual `?tipo=custos-odoo[&dry=1][&confirmar=1]` exige `CRON_SECRET`) e **`POST /api/config?custos=1`** (botão
  **↻ Importar do Odoo agora** na ⚙️ da Controladoria; `planAuth` + papel gestor/admin por `papeisDe`; devolve a config
  gravada + `rev` e a tela faz `cfgAdotaRemoto` + `logAcao('custos-odoo', false)` + UMA `salvaCfg()`). **Dados:**
  `cfg.custosPessoa` não mudou de contrato (`alocCustoH`/`rpCustoH` seguem a leitura única); **`cfg.custosOdoo`** =
  `{em, campo, n, pessoas:{a:{custo,nome,por}}, semPar:[{a,nome}], semCusto:[{a,nome}]}` é a foto, **escrita só pelo
  servidor** (a tela lê por `ctOdooFoto`/`ctOdooDe`/`ctOrigemDe`, que não criam nada); **`cfg.custosOrigem[a]='manual'`** é a
  **exceção**: TODO valor digitado pelo gestor (mesmo numa aba sem a foto ou para quem não tem par — revisão: a marca só
  nascia quando a aba conhecia o par, e uma aba com a config atrasada perdia o digitado na sincronização seguinte) — a
  sincronização não a sobrescreve (`aplicaCustosOdoo` só a lê para quem casou) e a tela mostra "exceção" + ↺
  (`[data-ct-odoo-voltar]`); digitar o mesmo valor do Odoo tira a marca; apagar o campo de quem tem par volta ao Odoo na hora.
  O servidor também decide a exceção sozinho (`aplicaCustosOdoo`): valor que difere do que a ÚLTIMA foto gravou e do Odoo
  novo foi digitado DEPOIS da sincronização → marca `manual` ali (cobre a aba com a config atrasada e clientes antigos);
  igual ao Odoo → tira a marca. Valor que existia ANTES da 1ª sincronização (sem foto anterior) é trocado pelo do Odoo
  (selo "≠ Odoo" até lá). Homônimos, e-mail repetido no Odoo ou duas contas do Jira no mesmo funcionário NÃO casam
  (`semPar` com `motivo` homonimo/email-repetido/duplicado — a tela diz); `cfg.ocultos` fica fora do casamento.
  Funcionário com custo 0 no Odoo não zera ninguém (`semCusto`). O selo fica FORA do `<label>` (`.ct-pessoa`: tocar nele
  não abre o teclado); `.ct-orig-volta` tem estilo próprio (não existe `.lnk` no CSS); o `<details>` do gestor é
  `#ct-cfg-gestor` (alvo do guia). **`GET /api/usuarios?custos=1` foi REMOVIDA (410)** — devolvia nome, e-mail e R$/h de
  todos os funcionários sem identidade nem segredo. Selos de origem (`ctOrigemHTML`): Odoo · ≠ Odoo (digitado antes da 1ª
  sincronização; a próxima troca) · exceção · sem par no Odoo · sem custo no Odoo · manual. Textos da ⚙️ Config (28) e guia da 🏦 atualizados. Testes
  (scratchpad `custos-plano/`): `custos-servidor-test.mjs` (25 casos: lib pura + `sincronizaCustos` com Odoo/Supabase falsos +
  handlers reais do config, do teams e do usuarios) e `custos-tela-test.mjs` (Playwright, 79 casos, contra `servidor-custos.mjs`,
  que importa `casaCustos`/`aplicaCustosOdoo` reais). **Revisão em 3 lentes** (9 agentes, 6 achados confirmados — todos
  corrigidos): exceção perdida em aba com a config atrasada, homônimos/duplicados, rota `?custos=1` sem identidade, ↺ sem
  estilo e pequeno no toque, selo dentro do label abrindo o teclado, passo do guia com o ⚙️ fechado. Desdobramentos:
  R193 (vínculo manual Jira↔Odoo), R194 (custo com vigência); R069 reescrito (nível/departamento na mesma passagem).
- **📊 Dashboard de KPIs em Insights + 🏦 Controladoria rápida por ano (2026-11-06, a pedido do usuário: "passe essa tela
  para os insights, crie diversas visões que possa comparar em uma linha de tempo os indicadores, gráficos e relatórios
  modernos interativos, kpis no formato de um dashboard"; "crie menus mais claros no guia Insights"; "leve em consideração
  desempenho: hoje está lento quando eu vejo por ano"):** decisões do usuário — a tela é a **🏦 Controladoria** (assunção
  explícita do plano, não contestada) e ela **muda de Negócio para Insights** (`?v=controladoria` segue abrindo; NAVCAT área
  `insights`); horizonte **12 meses, semana a semana E mês a mês**; indicadores **receita·custo·margem**, **horas realizadas ×
  vendidas × faturáveis**, **saúde da entrega** e **time e capacidade**. **Por que era lento:** a Controladoria lia
  `/api/tempo` (Clockwork paginado + enriquecimento de cada issue no Jira) a cada abertura, com cache de 20 min em UMA instância
  da Vercel — um ano = dezenas de segundos. **A saída é a das 📸 fotos da Rentabilidade e do 📊 semanal: o servidor fotografa
  os indicadores e a tela só lê a fatia.** (1) **Fotos** em `jirainsight_config` (nunca na `cfg`, nunca descem pelo GET
  normal): `kpis_<segunda>` e `kpim_<AAAA-MM>`, formato v1 no cabeçalho de `api/_lib/kpi.js` (fonte ÚNICA do cálculo, funções
  puras: `kpiFinanceiro`, `kpiFaturavel`, `calculaSaude`, `kpiTime`, `calculaKpiSemana`/`calculaKpiMes`) — `fin` e `horas` nas
  duas granularidades, `saude` e `time` SÓ na semanal (o mês agrega as semanas cuja segunda cai nele e a tela diz isso);
  horas em horas decimais, R$ com 2 casas, percentuais NÃO gravados (a tela calcula); retenção `KPIS_MAX=104` semanas e
  `KPIM_MAX=36` meses, poda na gravação, upsert idempotente. (2) **Quem fotografa:** fase **`kpis`** do cron do `api/teams.js`
  (1º tique ≥ `KPI_HORA`=07:00 de dia útil, **até `KPI_MAX_TIQUE`=3 fotos por tique**: semana e mês correntes — parciais, refeitos
  todo dia, uma leitura do Clockwork para os dois —, depois as semanas fechadas sem foto (até 52) e os meses fechados (até 12);
  cursor `teams_estado.ultimaFotoKpi` só quando a corrente gravou; a resposta do cron traz SÓ contagens — **nada de R$ por pessoa
  em log nem no Teams**); manual `?tipo=kpis[&dry=1][&confirmar=1][&max=N≤20][&chave=]` exige `CRON_SECRET`. (3) **Quem lê:**
  `GET /api/config?kpis=1&gran=sem|mes&n=&ate=` (identidade → 401; **recorte por papel no servidor**: gestor/negócio/diretoria/
  admin veem tudo; os demais NÃO recebem `fin` e só a própria linha em `porPessoa`; `no-store`; devolve `pendentes` = períodos
  sem foto) e `POST ?kpis=1 {acao:'atualizar'}` (gestor/admin refazem a semana e o mês correntes — o ↻). Sem função serverless
  nova (limite de 12). (4) **Tela** `public/js/18c-dashboard.js` (prefixo `dsh`): 5 vistas num grupo de abas `dash` (📈 Resumo
  dos KPIs · 💰 Financeiro · ⏱ Horas · 🩺 Saúde da entrega · 👥 Time e capacidade; o grupo/menu é "📈 Dashboard de KPIs" — o 📈
  distingue a linha do tempo das fotos da 📊 Visão Geral ao vivo; `renderDash()` lê `estado.vista`); **`DSH_IND` é a
  fonte ÚNICA dos indicadores** (`id, grupo, rot, un, bom, cor, tile, de, q, calc, ler`) e alimenta tiles, chips, tooltips, tabela,
  CSV e o glossário "📖 Como ler" — indicador novo = entrada nova ali (o teste reprova tile sem `data-dsh-ind`); filtros período
  3·6·12 meses, semana/mês, categoria, projeto, pessoa, ☐ comparar (série `ref` tracejada), ▦ tabela, 📋 copiar, 📥 CSV, ↻;
  **unidades diferentes nunca dividem o eixo** (small multiples), `n = W × (comparar ? 2 : 1)` limitado a 104/36; URL `kgran`
  (só `mes`), `kmeses` (só ≠ 12), `kcat`, `kproj` (nomes próprios para não disputar `cat`/`proj`); drill do ponto → 🏦
  Controladoria com de/até do período (fin/horas), 🧭 Pendências/📈 Analytics (saúde) ou 📊 Planejamento do time (time); sem
  identidade a tela explica e leva ao ⏱ Apontar; consultor vê horas/saúde/time sem R$ (a 💰 mostra aviso). (5) **Motor de
  gráficos** (`07-graficos-cards.js`, `tsChart` continua compatível): colunas/empilhadas, `s.ref`, `legendToggle`, `brush` (zoom
  arrastando, ↺), `annot`, `unidade`, `tabela` acessível, `drill`, toque move o crosshair; `dshTileHTML`; paleta categórica em
  ordem fixa `DSH_CORES` validada com o `validate_palette.js` do guia dataviz nos 3 temas, status (`--musgo`/`--amarelo`/`--err`)
  reservado e nunca série; CSS no `app.css` e, para o celular, no bloco do grupo analises do `mobile.css` (só dentro de `@media`).
  (6) **🏦 Controladoria rápida** (`18-controladoria-relatorios.js`): intervalo > `CT_RAPIDO_DIAS`=62 **e** identidade →
  `ct.modo='fotos'`: os meses fechados vêm das fotos mensais, **só o mês corrente é lido ao vivo** (`/api/tempo`, UMA chamada) e
  `ctDadosDeFotos(fotos, tempo)` monta o MESMO `d` do `ctDados` (mais `modo`, `projMes`, `fotoEm`, `nFotos`); até
  `CT_RAPIDO_AO_VIVO_MAX`=3 meses sem foto são lidos ao vivo, mais que isso a tela avisa; o que precisa de worklog (drill por
  ticket, 📁 Resultado por ticket) lê SÓ o mês/trecho clicado (`ctAbreTicketsRapido`, ≤ 31 dias); o detalhe por nível/pessoa de
  todo o intervalo fica atrás do `🐢 Ler tudo ao vivo` (`[data-ct-classico]`, ⚡ `[data-ct-rapido]` volta); sem identidade ou
  intervalo ≤ 62 dias o caminho antigo (`ctAgrega`) segue **intacto**. (7) **Regras de dado** — as MESMAS das telas de hoje:
  faturável = `w.f` E categoria do projeto (`CAT_FATURAVEL`, prefixo "XXX |" na falta de categoria; `kpiFaturavel` é o porte do
  `wFat`), receita = horas faturáveis × `valorHora` do contrato (`ctContratoDe`), custo = horas × custo/h (`custosPessoa`, depois
  `ctrl.custoPadrao`, senão `semCusto`), `vend` = `rpVendEntre` dos planos da Rentabilidade com projeto. **Gate de paridade
  `scripts/check-kpi-paridade.mjs`** (em `npm run check`, ao lado do `check-rentab-paridade`): carrega 01 e 18 no `vm` e compara
  `ctDados()` × `kpiFinanceiro()` em ≥ 8 fixtures, e `ctDadosDeFotos` ≡ `ctDados` nos totais — quem mudar a regra de um lado é
  reprovado. (8) **Menu de Insights** em 3 seções (INDICADORES · RELATÓRIOS · PLANEJAMENTO E USO): 📊 Dashboard de KPIs com as 4
  abas recuadas, 🏦 Controladoria, 📊 Visão Geral e 🧠 Resumo (recuado); a Controladoria saiu do menu de Negócio. Testes (scratchpad
  `dash-plano/`, runner `roda.sh`, porta 8793): `kpi-servidor-test.mjs` (75, handlers reais com Jira/Clockwork/Supabase falsos),
  `servidor-dash.mjs` (fixture: 52 semanas + 12 meses sintéticos, 2 semanas sem foto e 2 retroativas, recorte por identidade,
  `POST /api/_dash {limpar|opc:{horizonteMes,semMeses,truncMes,xss,retroTudo,volume}|falhaFaixa}`), `dash-tela-test.mjs`
  (Playwright, 293) e `c1-graficos-test.mjs` (24, contra `serve-demo.mjs` na 8794). **Processo:** planejado por um modelo e
  executado por outro mais barato em 5 tarefas (T1 servidor · T2 gráficos · T3 tela+menu+Controladoria rápida · T4 testes · T5
  documentação); plano em `dash-plano/plano-fable.md` no scratchpad. Desdobramentos no roadmap: R195 (fotos além de 24 meses e
  exportação da série), R196 (metas por indicador e alerta no Teams), R197 (PDF e cartão do Teams), R198 (dashboard por pessoa);
  R182 e R174 reescritos.
  **Revisão em 3 lentes (2026-11-07; 8 achados confirmados + importantes/menores, corrigidos em 4 frentes paralelas + testes +
  reverificação, `dash-plano/workflow-dash-fix.js`):** (a) **refoto de semana fechada** (`calculaKpiSemana`): `montaKpi` lê
  criados/concluídos SEMPRE (`precisaTickets`), a foto refeita **conserva os campos de momento** (vencidos, bugs, parados,
  semáforos, exec) da foto anterior e refaz criados/concluídos/saldo (`mesclaPorProj`); foto anterior com `saude.retro` NÃO vale
  como retrato (`retratoValido`) — vale também para `?tipo=kpis&chave=<semana fechada>`; (b) **horizonte**: `KPI_MESES_BACKFILL`=24
  (era 12 — "ano passado" nunca fechava), **1 mês fechado por tique** (`KPI_MESES_POR_TIQUE`), orçamento do tique pela duração da
  última foto (`KPI_FOTO_PRIMEIRA_MS`=15 s), e o GET/POST `?kpis=1` devolvem **`horizonteMes`/`horizonteSem`** — a tela NUNCA copia
  a constante; a 🏦 rápida separa `foraHorizonte` (faixas de até 3 meses vão ao vivo; mais que isso avisa "não são fotografados — use
  o 🐢", sem prometer que o servidor completa) de `aguardando` (dentro do horizonte, "o servidor completa nos próximos dias
  úteis"); (c) `kpisRota` responde **502** quando a `cfg` não lê (antes caía em perfil de consultor) e a trava do ↻ só arma no
  sucesso (best-effort por instância; a proteção real é o upsert idempotente — R201); (d) **perfil sem R$ na 🏦 rápida**: `papeis`
  sem gestor/negócio/diretoria/admin OU foto com `fin` sem `porCat` → caminho ao vivo com aviso, foto recortada NUNCA conta como
  mês coberto (`cobertos` exige `fin.porCat`); faixa ao vivo que falha mantém as fotos (`R.tempoErro[k]`, `[data-ct-faixa-retry]`
  relê só a faixa); foto com `truncado.worklogs` avisa (`d.truncados`); o 👥 da rápida linka `[data-goto="dashfin"]`; (e) **gate**
  `check-kpi-paridade` com 1573 comparações: caso misto (foto de set + `/api/tempo` de out ≡ `ctDados` set+out) e
  `ctDadosDeFotos([], tempo)` ≡ `ctAgrega` (prova `ctFotosDeTempo`); 4 mutações reprovadas de propósito; (f) **gráficos** (07):
  `.tsc-bar{min-width:3px}` com a folga `.tsc-sp` só em barra ≥ 5 px (52×2 barras a 360 px ficavam com 0 px), small multiples com
  2+ séries ganham legenda + `.dsh-sm-vs` por série (hero `.dsh-sm-v` = total no empilhado), readout `.flipL` nos primeiros pontos e
  some 1,5 s após o toque, `opts.fimParcial` (último ponto vazado `.tsc-pt-oco`, segmento `.tsc-parc`, barra `.tsc-bar-parc`),
  `vals[i].rot` no readout da série ref ("sem. 22/06–28/06"), anotação `.tsc-anot` + `.tsc-anot-tx` (escondido ≤ 560 px); (g)
  **tela**: cache das fotos por identidade (`cache[g].idk`, `dshZeraCache` ao trocar/perder identidade, leitura em voo de outra
  identidade descartada); 🩺 separada em **estoques** (vencidos, bugs, parados, semáforos — cores únicas 0–4) e **fluxo**
  (`grp:'fluxo'`: Criados × Concluídos em barras lado a lado no small multiple, saldo em linha); tiles dizem "não se aplica a este
  recorte" / "sem retrato (semana anterior ao início das fotos)" em vez de "sem foto"; quem não é gestor/negócio/diretoria/admin
  vê o 👥 fixado na própria pessoa (`dshEuForcado`, rodapé avisa; o ⏱ segue pelo recorte); ☐ comparar some da Visão geral e o
  rodapé diz "comparação indisponível" quando o período anterior não tem foto; quebra com texto por indicador ("no último
  período com foto" × "somando o período") e nota "= todas as categorias"; `−0 pp` arredondado antes do sinal; CSV/📋 da Visão
  geral exportam `dashhoras` para quem não vê R$; guias sem HTML cru (o `tour-pop` usa `esc(txt)`); celular ≤ 760 px: chips com
  `flex-wrap`, filtros num `<details class="dsh-filtros-det">` (`estado.dash.filtrosAbertos`), comparar com 44 px, barras só das
  últimas 26 semanas (`DSH_SEM_CEL`, com nota), rodapé um aviso por linha. **Ficou de fora (de propósito):** semanas retro
  misturadas com normais seguem como buraco no gráfico (só "sem retrato" quando TODA a janela é retro); `ctFotosDeTempo` continua
  uma 3ª cópia da regra (o gate a prende). O rodapé do Dashboard também lê o horizonte (`dshHorizonte(gran)`, do cache da
  resposta): período anterior a ele é dito como "não são fotografados pelo servidor", nunca como "o servidor completa" (N80–N83).
  Novos no roadmap: R199 (abrir sem as leituras do boot), R200 (semáforo sugerido na foto), R201 (trava do ↻ no Supabase).
- **🧩 Hierarquia no ⏱ Apontar (2026-10-27, a pedido do usuário: "melhore a visualização dos tickets que possuem pai,
  inclusive quando possui mais de um nível; facilite a atribuição de um ticket a um épico ou história"):** o
  `/api/vencimentos` (lista e `?detalhe=`) devolve **`pais`** = `{CHAVE:{r,t,ic,n,st,pai}}` com TODOS os ancestrais
  (`resolvePais`: o 1º nível sai do campo `parent`, os de cima de buscas `id in (…)` por nível, até 3 rodadas; `pai:null` =
  desconhecido; falha = cadeia mais curta, nunca derruba a lista) e `n` = `hierarchyLevel` por ticket (-1 sub-tarefa · 0
  tarefa/história · 1 épico · 2 iniciativa). Tela em **`public/js/13b-apontar-pai.js`** (prefixo `aph`): **`aphCadeia(t)` é a
  leitura ÚNICA da cadeia** (cartão, ▦ Tabela, agrupado, seletor); o cartão ganha `.aph-cadeia` acima do `.ap-l1` (uma linha
  por nível, recuo `--aph-i`, chave → ficha 🔍) — `linhaTicket(t, extras, pula)`, `pula` = níveis do topo que o agrupado não
  repete. **🧩 Agrupar por épico/pai** (`[data-aph-agrupa]`, só na ▤ Lista, lembrado em `localStorage`
  `jirainsight_ap_agrupa_pai_v1`): dentro do projeto, bloco por raiz (`aphGruposDe`; filhos logo depois do pai que está na
  lista, recuo `--aph-p`); soltos em "Sem épico/pai" com o lote. **Seletor** `[data-aph-pai]`: pede ao servidor SÓ o nível
  que o Jira aceita (`GET /api/projetos?pais=P&nivel=N` — 1 épicos, 0 histórias+tarefas para sub-tarefa, 2 iniciativas;
  cada candidato traz o pai DELE, para o caminho mudar sem reler), cache 2 min (`_aphCand`), filtro em memória sem acento,
  Enter escolhe o 1º, "outra chave" confere por `?chaves=`; grava por `POST /api/transicao {epico:true}` com o token da
  pessoa, que agora diz em português a recusa de hierarquia (`hierarquia:true`) e recusa pai = ele mesmo. Depois do vínculo,
  `aphDepoisDeVincular` atualiza TODAS as cópias (porData, 🕑 recentes, Gestão) e o mapa (`aphGuardaNodo`: vazio nunca apaga
  o que se sabia). O **lote** reusa o 🧩 Ajustar épicos da Gestão: `abreModalEpicos({lista, depois})` (20) — sem opções segue
  igual na Gestão; `gxSoltos` usa `t.n` quando existe. Ficou de fora (R156/R157): o mesmo na Gestão/📆 Hoje/ficha, tirar do
  épico e virar sub-tarefa. **Regras da revisão (mesmo dia, 12 achados corrigidos):** em `aphNodo` o TICKET (da lista ou
  ficha) manda no próprio `pai` e o mapa só completa — e o vínculo também reescreve `pais[k].pai` em todos os mapas (mover a
  história leva a sub-tarefa e o bloco junto); `aphGuardaNodo` parte do que já se sabe; depois de um vínculo o `_aphCand`
  some e a próxima leitura dos candidatos e da lista vai com `nocache=1` (`_aphForca`, `estado.apontar.paiSujo` lido pelo
  `carregaVenc`) — **cada função da Vercel tem o seu cache em memória: o `cacheClear` do /api/transicao não limpa o do
  /api/vencimentos**; Enter no filtro só escolhe quando sobra UM candidato; o servidor classifica a recusa pela MENSAGEM
  do Jira (toda recusa do PUT vem em `errors.parent`); no `resolvePais` o lote `id in (…)` que falha é partido ao meio até
  isolar o id ilegível (teto de 40 buscas); o "vários soltos" do seletor usa `estado.apontar.listaVisivel`; o status ▾ e o
  retorno do apontar ignoram o painel 🧩 (`.ap-trans:not(.aph-painel)`, `.ap-log .ap-fb`). Testes: `hierarquia-test.mjs`
  (Playwright, 91 casos; fixture `POST /api/_hier {ligar|falha|limpar}` no `servidor-mini.mjs`, desligada por padrão) e
  `agsem/hier-servidor-test.mjs` (handlers reais, Jira falso, 25 casos).
  **R156 (2026-11-18) — o mesmo caminho e o mesmo seletor na 🛠 Gestão (Lista, Tabela, Quadro), na ficha 🔍 e no 📆 Hoje:** o
  13b deixou de ler só o mapa do Apontar. `aphFontes(extra)` devolve as fontes de pais na ordem **extra → mapa da tela
  aberta (Gestão se a vista é `gestao`, senão `aphDados()`) → `aphDados()` → fichas de `recDet` → demais `porData` →
  `g.dados` → `acoes.venc` → a ficha aberta → `_aphFichas`**; `aphNodo/aphTicketDe/aphCadeia(t, extra)/aphCadeiaHTML/
  aphLinhaHTML` varrem essa lista, e `aphGuardaNodo` grava em todo `pais` que já existe (só cria o de `aphDados()`) —
  leitor nunca cria nada na `cfg`. O `extra` é a ficha aberta (`aphExtraDe(elm)` dentro de `#modal-body`; `gxFichaAtual()`).
  **Vínculo:** `aphDepoisDeVincular` atualiza `t.pai`/`paiResumo` e `pais[k].pai` em todas as fontes e acende três
  `paiSujo` (`estado.apontar`, `estado.gestao`, `estado.acoes`; o `carregaGestao` e o `axCarregaVenc` leem e apagam) e o
  `aphFichaSuja()` (4 min): a próxima leitura da lista, dos candidatos e da ficha (`?detalhe=`) vai com `nocache=1`. Uma
  gravação da config por ação, `logAcao` antes. **Painel único** (`.aph-painel`, delegado no `document`, só age dentro de
  `#conteudo`/`#modal-body`): o hospedeiro é `[data-aph-host]` (ou `.ap-row`), o ponto de ancoragem `[data-aph-ancora]` (ou
  `.ap-l2`), `data-aph-sem-lote` tira o "vários soltos" (a ficha não o tem). `[data-aph-pai-ficha=K]` (Tabela, ⋯ do Hoje,
  "trocar" da linha) abre a ficha com o seletor (`abreModalTicket(k,null,{seletor:true})`); sem identidade, a ficha pede
  a identidade e reabre sozinha. **Ficha:** `#gx-det-hier` (`gxFichaHierHTML`, repintado por `gxFichaHierPinta` depois do
  vínculo, sem fechar o `<details>`); subir de pai em pai empilha (`_gxDet.pilha`, `gxFichaVai`) e "↩ Voltar a KEY"
  (`gxFichaVolta`) desempilha; épico e iniciativa não têm botão (o Jira não os reparenta por aqui). **Hoje:** o item do dia
  NÃO guarda o pai (o contrato `?dia=1` não muda); o pai vem das fontes em memória e, para o que não está nelas,
  `aphGaranteFichas(ks)` lê `?detalhe=` (até 24 por voo, 4 em paralelo, uma vez por chave — `_aphFichas`, erro
  também fica marcado) com a guarda `h._hierP`; nunca grava o dia. Ficou de fora (R157, R235–R238): tirar do épico e
  virar sub-tarefa, Dia do time/Pendências/Inbox/Analytics, leitura de pais em lote, agrupar a Gestão por épico raiz, o
  seletor direto na linha do Hoje. CSS: `.aph-linha`/`.aph-troca` no `app.css`; o toque (44 px) no `mobile.css`/`ipad.css`
  dentro dos @media do grupo. **Teste:** fora do repositório (`r156-plano/`: `servidor-r156.mjs` + `hierarquia-test.mjs`,
  blocos A Apontar, G Gestão, F ficha, H Hoje, M celular 360×740 — 65 casos; `bash roda.sh 8797 hierarquia-test.mjs` sobe e
  derruba a fixture no mesmo comando). Processo em 4 tarefas, um commit cada (T1 13b por fontes, T2 telas e CSS, T3 teste,
  T4 guias/Novidades/Roadmap/este parágrafo).
- **🤝 Contratos de parceria (2026-09-15, a pedido do usuário):** além do cadastro, cada contrato guarda a
  **📂 pasta do SharePoint** e os **📄 documentos** (`c.pasta`, `c.docs[]`) — só **links** validados por `pcUrl`
  (http/https), abertos em nova aba com a conta de quem clica: **o painel nunca guarda o arquivo nem
  credencial**, e todo mundo vê/abre (só gestores cadastram). E a **👥 equipe e alocação** (`c.equipe[]`): cada
  recurso (pessoa do time ou nome livre) tem uma **lista de trechos** `{de, ate, modo, v}` — é a lista que
  permite "2h/dia de 15/05 a 25/05 e 4h/dia depois" e vários consultores. `pcHorasRegra`/`pcPlanejamento`
  (em `16b-parcerias.js`) somam pelos **dias úteis** (feriados descontados) e entregam horas e valor por
  **período de faturamento**. Modo novo = entrada em `PC_MODOS` + `PC_MODO_IDS` + um ramo em `pcHorasRegra`.
  **✎ Ajuste manual da previsão (2026-09-18, a pedido do usuário):** nem todo mês fecha pela conta, então cada
  período do quadro 🧾 aceita um número **digitado** — `c.prev[ym] = {h, v}` (irmão do `c.ajustes[ym]`, que ajusta
  as datas). `pcPlanejamento` devolve o **calculado** (`horasAuto`/`valorAuto`) **e** o **efetivo** (`horas`/`valor`,
  com `manH`/`manV`): horas digitadas mandam nas calculadas e o valor as acompanha, a menos que também tenha sido
  digitado. Campo vazio = volta ao automático; o `↺` limpa o período; o calculado **nunca** é apagado — fica ao lado,
  e o total mostra os dois. As colunas por pessoa continuam sendo o que os trechos dizem (podem não somar o total
  ajustado — isso está dito na tela). Tudo vai para o `pcLog`. **Acesso (2026-09-30, a pedido do usuário: "dê acesso para todo mundo; depois bloqueamos no futuro"):** a gestão dos contratos de parceria (16b) e do 🧾 Odoo do contrato (16c) é de **todo mundo identificado** no painel — `pcPodeEditar()` em `16b-parcerias.js`; `PC_SO_GESTORES=true` religa a restrição a `cfg.gestores`. Sem identidade a tela explica e leva ao ⏱ Apontar (o servidor exige a identidade para gravar a config).
- **🧾 Contrato ↔ Odoo Vendas (2026-09-20, a pedido do usuário):** `public/js/16c-parcerias-odoo.js` + ações
  `odoo-catalogo` / `odoo-contrato` / `odoo-contrato-cancela` no `api/resumo.js`. **O contrato é o dono da ordem de
  venda** (`c.odoo = {id, name, url, parceiroId, produtoId, produtoExtraId, itens:[{chave,id}], sync}`): um item por
  período (`p:AAAA-MM`, produto de horas de consultoria) + um por hora extra (`x:<id>`, produto de horas extras), cada
  item com o rateio por **objeto de resultado** (contas analíticas → `analytic_distribution`; `c.rateio` padrão,
  `c.rateios[ym]` por período, `x.ac` na extra). **↻ Sincronizar = ler (`odoo-venda-status`) + comparar (`dry:1`)**; a
  escrita só acontece depois do "Aplicar", e as regras moram no servidor: item faturado nunca muda, quantidade nunca
  cai abaixo do faturado, o que saiu da previsão é apagado (cotação) ou zerado (ordem confirmada), item feito à mão fica.
  Remover o contrato cancela a ordem (`action_cancel` com `disable_cancel_warning`; se o Odoo recusar, a pessoa decide).
  `pcNotasPendentes` alimenta a faixa 🧾 Próximas notas e o 📆 Fechamento do mês. Produtos padrão em `cfg.odooVendas`
  (env opcional `ODOO_PRODUTO_SERVICO` / `ODOO_PRODUTO_EXTRA`). O plano da 💹 Rentabilidade sem ordem própria mostra
  a do contrato. **Regra de UI aprendida aqui:** no Chrome o `change` dispara com o foco já fora do campo — por isso o
  redesenho das tabelas editáveis (extras, rateio) é adiado (`pcAdiaRender`) até o foco sair da tabela, e o
  formulário do contrato renasce de `st.rasc` e reaproveita o nó aberto (era isso que fazia o contrato "não editar").
  Falha de gravação da config compartilhada agora avisa na tela (`avisaCfgRecusada`).
- **🔀 Mescla de três vias da config compartilhada (2026-10-03, a pedido do usuário: "não consigo editar nem
  excluir os contratos"):** a causa era a mescla de conflito do `cfgAdotaRemoto` (01-nucleo.js): a CHAVE inteira que
  a sessão tinha mexido vencia o remoto, e só desenhar a 🤝 Parceiros já "mexia" em `cfg.parcerias` (`pcDocs`,
  `pcEquipe`, `pcPrev`, `pcRateio`, `pcRateios`, `pcExtras` criam `[]`/`{}` no contrato). Resultado: uma aba antiga, o
  celular ou um colega com a tela aberta salvava qualquer coisa → conflito → devolvia a lista INTEIRA de contratos
  velha → o contrato excluído voltava e a edição sumia. Agora `cfgMescla3(base, local, remoto)` (bloco
  `// <cfg-mescla>`): **vazio não conta como mudança** (`cfgIgual` ignora `[]`/`{}`/ausente), objetos se mesclam
  **campo a campo** e listas de itens com `id` **item a item** (excluído aqui sai; excluído lá só volta se esta sessão
  o editou de verdade; criado dos dois lados fica; mesmo campo nos dois lados → vale o desta sessão). Lista sem `id`
  mexida nos dois lados → vale a desta sessão (como antes). Lista nova na config = dar `id` aos itens para ganhar a
  mescla item a item. Aba aberta antes da publicação roda a mescla antiga até recarregar (no roadmap: o servidor
  recusar cliente desatualizado). Testes: `cfg-mescla-test` (unidade, 12 casos) e `parcerias-duas-sessoes` (Playwright,
  duas sessões contra um servidor que persiste e devolve conflito por rev, com a config real de produção).
- **✎ Horas vendidas digitadas por mês (2026-09-21, a pedido do usuário):** a linha **Horas vendidas** do 🗓 planner
  (`17b-rentabilidade.js`) aceita um número por mês — `p.vendMan['AAAA-MM']`, irmão do `c.prev[ym]` do contrato. O
  ajuste entra em **`rpVendPorMes`**, a **fonte única** das horas vendidas, e por isso vale de uma vez para receita
  do mês e do plano, eficiência, saldo, `rpPeriodosFat` (itens da ordem no Odoo), `rpVendAte` (realizado × previsto)
  e os gráficos — nada de recalcular em cada consumidor. `rpCalc` devolve o **calculado** (`vendAuto`,
  `vendAutoPorMes`) ao lado do **efetivo** (`vend`, `vendPorMes`, com `vendMan`/`nVendMan`). Campo vazio volta ao
  automático, o `↺` limpa o plano, meses fora do prazo ficam guardados e avisados (`rpVendManOrfaos`). Os leitores de
  `p.vendMan` **não criam o objeto** (só `rpVendMan`/`rpVendManSet`): criar `{}` durante o render marcaria
  `cfg.rentab` como alterada por esta sessão e ela venceria o remoto no merge de conflito da config.
- **🔐 Área do cliente com e-mail e senha (2026-09-26, a pedido do usuário):** o `/portal.html` já existia
  como **link secreto por contrato** (`?c=<portalToken>`); o pedido foi uma **área para anexar no site**, com
  usuário e senha. O link continua valendo, e ao lado dele nasceu a conta: `?pcli=<ação>` no `api/config.js`
  (**sem função serverless nova** — o limite de 12) + tabela **`jirainsight_portal_contas`** no Supabase.
  **Ninguém se cadastra sozinho** — foi decisão explícita do usuário contra o auto-cadastro: a conta nasce de
  um **convite do gestor**, já amarrada a UM contrato, e é **esse contrato que define o escopo dos dados**; o
  pedido do cliente nunca escolhe de quem são os chamados. Senha só em **hash scrypt** (salt por conta,
  `timingSafeEqual`); **sessão sem estado** assinada com HMAC (`PORTAL_SEGREDO`, ou derivada da chave do
  Supabase) no cabeçalho **`Authorization` — nunca cookie**, que é o que faz a área funcionar **dentro de um
  iframe** de outro domínio; a conta é **revalidada a cada pedido**, então revogar corta a sessão aberta.
  O login responde **igual** para senha errada e e-mail inexistente (não conta quem existe na base) e trava
  após 5 erros. As contas **não** vão para a config compartilhada: ela inteira desce para o navegador de todo
  o time. Não há serviço de e-mail no projeto, então o convite volta como **link** (7 dias, uso único, guardado
  só como hash) para o gestor mandar — a gestão fica em 📑 Contratos › ⚙️ Admin › **👤 Acessos do cliente**
  (`pcliBlocoHTML` em `16-contratos-ams-receita.js`). `portalDados(req,res,c)` foi extraída de `portal()` para
  os dois caminhos (link e conta) compartilharem o mesmo código, e a lista de chamados usa a **categoria** do
  status (`statusCategory.key`), não o nome — fluxo novo no Jira não quebra a cor. **Bloqueio de ambiente:** a
  Vercel está com **SSO Protection** em `all_except_custom_domains` e só há domínios `.vercel.app`, então o
  cliente externo não chega ao portal sem um **domínio customizado** — é DNS, não código (está no roadmap).
  Testes: `portal-conta-test` chama o **handler real** com stub de Supabase/Jira (escopo, token forjado,
  sessão vencida, revogação, bloqueio) e `portal-tela-test` roda a página real contra essa API, inclusive
  **dentro de um iframe**.
- **🎫 Controle de tickets da Agenda por responsabilidade (2026-09-26, a pedido do usuário):** o painel do
  `03-agenda-reunioes.js` era UMA lista com tudo (passado, futuro, resolvido, pendente). Agora a classificação é
  **única** — `agClasse(ev)` devolve `ok` / `minha` / `colega` / `ign` — e é ela que decide o bloco na tela E o que
  `agPendentes()` (card do Início, 📆 Fechamento) e `agAguardando()` enxergam: nada de recontar em cada consumidor.
  Blocos: **⚠ dependem de você** (com as **🕗 já passadas** num `<details>` recolhido + "🚫 ignorar as N passadas"),
  **⏳ aguardando quem organizou** (colega da Dexterity que convidou e não criou o ticket — horas suas travadas,
  há quantos dias, **📨 cobrar** um a um ou **todos de uma vez**, e **📝 criar assim mesmo** para se desbloquear) e,
  recolhidos, **✓ com ticket** e **🚫 ignoradas**. **🚫 Ignorar** grava em `cfg.agendaIgnorar` pela chave
  `s:<serie>` (recorrente → a série inteira, com confirmação) ou `e:<evId>` (avulsa); `agIgnorado` é **leitor e não
  cria o objeto** (criar `{}` no render marcaria a chave como alterada por esta sessão e ela venceria o remoto no
  merge da config). `agIgnora`/`agDesignora`/`agGravaAviso` **não gravam** — quem chama faz `salvaCfg()`, e é isso
  que deixa o lote (ignorar passadas, cobrar todos) sair numa gravação só. O estado aberto/fechado dos blocos vive
  em `estado.agenda.secoes` (só a sessão): o `<details>` se abre sozinho e o listener só anota, para o redesenho
  que toda ação provoca não fechar tudo de novo. Cabeçalho e linhas compartilham **um grid** (`.ag-ct-tab` com
  `display:contents` nos filhos) — cada linha resolvendo as colunas sozinha desalinhava o cabeçalho.
  **📝 Ticket da reunião (2026-10-01, a pedido do usuário):** o modal confere no Jira (`POST /api/reunioes
  {conferir:1, itens:[{titulo,dia}]}`) se já existe um ticket com o **mesmo título no mesmo dia** (vencimento ou
  criação em SP; prefixo "Reunião:" ignorado) e devolve **quem criou** — só então abre em **🔗 Vincular** com a
  chave preenchida ("já existe… criado por X"); a escolha da pessoa (`modoManual`/`chaveManual`) vence a sugestão.
  A conferência geral da tela usa a mesma chave `dia|titulo` (`agAchKey`), o que parou de casar a ocorrência de
  hoje de uma recorrente com o ticket da semana passada. As **horas do convite** têm três fontes — 📅 estimada
  (agenda) · ⏱ real (relatório de presença do Teams, consultado ao escolher) · ✎ manual (digitada, `parseTempo`) —
  resolvidas por `agSegConvite(ev,m)`; o valor é validado **antes** de criar/vincular, para não deixar ticket sem
  convite. Legado `titulos:[…]` continua aceito na API.
  **Data exata, ✂ desvincular e aba 🎫 (2026-10-02, a pedido do usuário: "a data precisa ser exatamente a
  mesma; opção de desvincular; o controle poluía a tela"):** `conferirTickets` casa **só `duedate = dia`** da
  reunião (ticket sem vencimento ou criado no dia para outro dia **não** casa). **✂ desvincular**
  (`agDesmarcaTicket`) desfaz só o vínculo do painel — o ticket fica no Jira — e grava a recusa em
  **`cfg.agendaNao[evId]={k}`**: `agAchadoDe(evId)` (o ÚNICO leitor dos achados, na linha e no modal) esconde o
  ticket recusado; vincular de novo apaga a recusa. O **🎫 Controle de tickets virou a vista `agcontrole`**
  (aba do grupo `agenda` em `ABAS`, contador `ABAS_N.agcontrole` = `agPendentes().length`): `renderAgenda()`
  serve as duas abas (`ctrl=estado.vista==='agcontrole'`), a conferência geral no Jira só roda na aba 🎫, e a
  tela dos eventos ganhou a faixa-resumo `.ag-ct-faixa` (`[data-ag-goto-ctrl]`). Quem redesenha testa
  `agVistaAberta()`, nunca `estado.vista==='agenda'`. O card "Reuniões sem ticket" da Início e o aviso do Inbox
  levam a `agcontrole`.
  **➕ Convidar quem não está no convite (2026-10-08, a pedido do usuário: "convidar uma pessoa da Dexterity para
  fazer o apontamento mesmo que ela não esteja convidada na reunião"):** a lista do modal 📝 vem de
  `agPessoasConvite(ev)` (convidados do Outlook × usuários ativos do Jira por e-mail; devolve `internos`, `externos`
  e o conjunto `accs` já coberto) e, abaixo dela, o bloco `.agm-extra` com a busca `#agm-extra-busca`:
  `agExtraCandidatos(m, ev, q)` → `{itens, total}` procura entre `estado.agenda.usuarios` (≥ 2 letras, nome sem
  acento ou e-mail; a lista já vem só com pessoas ativas do `/api/usuarios`, o `RE_EXCLUIR` é só garantia) fora de
  você, dos convidados casados e dos extras já adicionados; até `AG_EXTRA_MAX`=8 chips + "… e mais N"; o 1º chip
  (`.agm-extra-1`, ↵) é o que o Enter adiciona; e-mail de outro domínio aparece no chip. Chips e Enter chamam
  `agExtraAdiciona` (mantém a busca enquanto houver resultados, rola a linha nova à vista, toast), o ✕
  `[data-agm-extra-rm]` chama `agExtraRemove` (sem levar o foco à busca — no celular abriria o teclado). Esc com
  texto na busca só limpa (o listener do 03 roda antes do Esc global do 30 e faz `stopImmediatePropagation`).
  Os extras vivem só em `_agM.extras` (nada na config) e viram linhas `[data-agm-p][data-agm-extra]` marcadas —
  `agConfirma` lê `[data-agm-p]:checked` como antes, **sem e-mail no payload** (o servidor resolve o do aviso no
  Teams pelo accountId), então servidor, Inbox e Teams não mudaram. Digitar na busca redesenha SÓ
  `#agm-extra-lista` (`aria-live`); no redesenho do modal inteiro, quem já estava na tela mantém a marcação
  (`noDom`/`marcados`), quem acabou de entrar nasce marcado e o campo com foco recupera foco e cursor.
  **Regras da revisão (mesmo dia):** todo redesenho do 📝 passa por `agAgModalAberto()` — o placeholder nasce com
  `.ag-modal`, e com o modal fechado `_agM` vira null (antes a conferência no Jira/⏱ real que chegava depois do Esc
  trocava o conteúdo de QUALQUER modal aberto pelo 📝 com o botão Confirmar); falha do `/api/usuarios` não vira
  `{}` (`ag.usuErro` + `[data-agm-usu-retry]`), senão todo convidado contava como externo e a busca mentia.
  `logAcao('agenda-convidar-extra')` grava no formato que o 🗒 Histórico mostra: `t`=ticket, `para`=quem entrou
  fora do convite, `motivo`=a reunião. Teste: `agenda-extra-test.mjs` (Playwright, 44 casos, inclusive um por achado da revisão, celular e tablet; fixture
  `AGENDA_EVENTOS` + `/api/_convites` no `servidor-mini.mjs`).
  **🙋 Você aponta ao enviar o convite + ✅ ticket para Feito (2026-10-23, JI-153, a pedido do usuário: "na hora que
  eu mando o invite deve ser apontado as minhas horas; para esses tickets você precisa passar do status reunião
  agendada para concluído"):** a linha "você" (antes um checkbox desabilitado sem `data-agm-p` — o achado de 2026-10-08)
  virou caixa real `[data-agm-p=<accountId>][data-agm-eu]`, marcada; você entra em `pessoas` e o `criarConvites` já
  apontava quem tem o accountId do token (`proprio`). Regras: reunião futura → desabilitada (worklog no futuro não);
  `m.fixo` (👥 de reunião que já tem ticket) → nasce desmarcada (segundo worklog seu no mesmo ticket); `planGate(dia)`
  ANTES de criar o ticket quando você está marcado (nada criado se a trava fechar; o `#agm-fb` explica como seguir);
  `proprio.ok` → `registraExtraDia` + `logAcao('apontar',…,false)`; falha do próprio → toast de aviso, convites seguem.
  **`agConcluiReuniao(key, id)`** (03) é a porta única da conclusão: `listar` (que no `api/transicao.js` passou a devolver
  `status:{nome,categoria}` do ticket) → só mexe se o status atual casa `AG_RE_AGENDADA` (`/agendad|marcad/i`) → escolhe a
  transição de categoria `done` cujo nome NÃO é cancelar (o COP tem "Participar da Reunião" → Feito e "Cancelar Reunião"
  → Cancelado, as duas done) → executa → `logAcao('status',…,false)`; devolve `{feito, motivo}` e quem chama grava a
  config UMA vez e decide o aviso. Chamado pelo 📝 (reunião não futura), pelo `respondeConvite` (13, silencioso) e pelo
  `chmConfirma` (14c). Teste: `agenda-eu-test.mjs` (Playwright, 29 casos: próprio worklog, transição 3 e nunca a 2, 👥
  desmarcado, futura, 🔗 em agendada × em andamento, falha do próprio, trava antes de criar, convidado confirmando,
  celular; fixture `STATUS_FIX`/`CONV_PEND` + `POST /api/_convites {limpar|pendente|status}` no `servidor-mini.mjs`).
  **📅 Semana passada na agenda (2026-10-26, a pedido do usuário: "não está aparecendo eventos que ocorreram na semana
  passada"):** o `calendarView` do `api/reunioes.js` vai desde a **segunda da semana passada** (dia de SP; era `agendaDiaSP(-1)`)
  até +14. Na 📅 Agenda os dias **antes de ontem** ficam no `<details class="ag-passados">` (`data-ag-sec="diasPassados"`,
  recolhido; ontem/hoje/próximos à vista — os testes antigos clicam no evento de ontem); o 🎫 Controle os mostra em 🕗 Já
  aconteceram. A conferência geral no Jira vai em **lotes de 8** (o servidor corta em 8 por pedido), das mais recentes,
  até `AG_CONF_MAX`=48 — antes só as 8 primeiras eram conferidas. `agAutoCria` continua só para HOJE. Testes:
  `agsem/janela-test.mjs` (handler real com fetch simulado e relógio fixo) e `agenda-semana-test.mjs` (Playwright, 15).
  **🔒 Trava do ticket de reunião + ⏰ alerta de fim do dia (2026-10-27, a pedido do usuário: "o organizador demora para
  criar, todo mundo fica sem apontar, e se outra pessoa cria não existe trava; os eventos que envolvem pessoas da Dexterity
  podem ser criados por qualquer pessoa, mas se uma cria, outra não pode criar o mesmo; um alerta no fim do dia, só para o
  organizador, se ninguém criou"):** o vínculo antigo (`cfg.agendaTickets[evId]`) era pela chave `id` do Outlook, que é
  DIFERENTE em cada agenda — quem não criou não via o ticket. A chave comum é o **`uid` = `iCalUId`** (o `agenda()` do
  `api/reunioes.js` agora o devolve). A **trava mora no servidor** — `api/_lib/agenda.js` (graphToken mudou-se para cá;
  `reunioes.js` o reexporta para o 🌐 portal): UMA linha por reunião em `jirainsight_config` (`agtk_<sha256(uid)>`, nunca na
  `default`); **o INSERT é a trava** (409 = alguém chegou antes). Estados `criando` (vale 3 min, `TRAVA_TTL_MS`) / `ok` (com
  o ticket) / `nao` (lápide do ✂ desvincular: livre, mas o vínculo antigo da config não ressuscita). Sub-rota `POST
  /api/reunioes {agtrava:'ler'|'reservar'|'confirmar'|'liberar'}` (identidade pelo `/myself` — o nome de quem reservou vem
  do Jira, nunca do navegador). **Regras da revisão (mesmo dia, 22 achados):** a reserva devolve uma **ficha (`tok`)** e
  confirmar/soltar sem a ficha não mexe numa reserva viva — nem a da mesma pessoa noutra aba (`criando.minha`); confirmar é
  condicional (INSERT quando não há linha, PATCH filtrado pelo `updated_at` lido) e devolve `ja`/`criando`; `migracao`
  (vínculo antigo → trava) só com a reunião SEM linha; tomar uma reserva vencida confere antes a **label
  `agenda-uid-<hash>`** que todo ticket da Agenda leva e, se a busca no Jira FALHA, recusa (não assume); o cliente só segue
  com `reservado`/`semTrava` explícitos (`agReservaOk` — erro do servidor não conta como reservado), solta a reserva só em
  falha CERTA (o Jira respondeu "não criei"; sem resposta a reserva fica e a label decide em 3 min), e a confirmação que
  volta `ja`/`criando` vira "o seu ticket ficou solto — aponte no da reunião" sem convites; `agMarcaTicket` só deixa de
  gravar na config com a trava SABIDAMENTE ligada (`semTrava===false`) e, se a confirmação falha, grava a config como
  reserva (`agMarcaFallback`); o ✂ sempre chega ao servidor; a reserva "criando" também vence na tela (`agCriandoOutro`
  confere o `em`) e a lista é relida 65 s depois quando há reserva viva; o dono do ticket (👥 convidar × ⏱ apontar) é quem
  CRIOU (`agSouDonoTicket`), não quem organizou. **Tela (03):** `agClasse` = ok · minha (QUALQUER participante cria — o
  bloco "aguardando quem organizou" e o "cobrar todos" saíram; o 📨 avisar ficou como secundário) · criando · ign;
  `agCarregaTravas` lê junto com a agenda (lotes de 150) e migra vínculos antigos; `agConfereTravaModal` relê ao abrir o 📝;
  `agJaCriado` vira o 📝 em "Fulano já criou — aponte aqui" (só você marcado). As **📞 Ligações** reservam antes de criar
  (14c). **⏰ Alerta:** `alertaFimDoDia` (fase do tique de 30 min do `api/teams.js`, a partir de `AGENDA_ALERTA_HORA`,
  padrão 18:00; `?tipo=agenda-alerta` manual só com CRON_SECRET) lê pela `$batch` do Graph a agenda de cada pessoa ativa
  do Jira, fica com as reuniões que ELA organizou (`isOrganizer`), com mais alguém da Dexterity, que **terminaram** na
  janela `(desde, ate]` (em andamento fica para a próxima), sem trava `ok`, sem vínculo antigo, não ignoradas e sem ticket
  achado pela label ou título+dia (a lápide pula as duas conferências) — e grava o aviso em `agal_<sha256(email)>` (`vistos`:
  o dispensado não volta) + DM do Teams só para quem ganhou alerta novo (`AGENDA_ALERTA_TEAMS=0` desliga). Leitura do Graph
  que falha de passagem (429/5xx) → `erroLeitura` e o dia NÃO é carimbado; a janela tem teto de 5 dias (emenda de feriado).
  O 📥 Inbox lê os alertas por `POST /api/reunioes {agalertas:'ler'|'dispensar'}` (o servidor tira os que ganharam ticket,
  foram ignorados ou vinculados) — `inboxAlertasAgenda()`, card "⏰ Reuniões suas sem ticket" com 📝 Criar agora
  (`agAbrePorUid`). Testes: `agenda-trava-test.mjs` (Playwright, 70 casos, duas pessoas com ids diferentes; fixture
  `POST /api/_trava {limpar|travas|alertas|semTrava|falha|confirmaJa}` no `servidor-mini.mjs`) e `agsem/agtrava-test.mjs`
  (handlers reais com Supabase/Jira/Graph falsos, 48 casos).
- **📞 Ligações — Call tracking (2026-10-09, a pedido do usuário: "qualquer ligação no meu computador — WhatsApp,
  Teams, Google Meet —, assim que acabar, um pop-up para criar um ticket daquela reunião ou apontar minhas horas num
  ticket já criado; igual ao Call Timing do Timing, integrado ao Jira Insights"):** o usuário usa **Mac** (o Timing é
  só macOS; o `meudia-activitywatch.mjs` e o `.shortcut` já eram de Mac). Duas peças: (1) **detector**
  `public/call-tracking/CallTracking.swift` — app de barra de menus que sabe pelo **Core Audio quem capta o
  microfone** (macOS 14.2+: `kAudioHardwarePropertyProcessObjectList` + `kAudioProcessPropertyIsRunningInput` +
  bundle id; antes: dispositivo em uso + "app provável"), lê as abas do navegador por AppleScript (Automação) para
  reconhecer Meet/Teams web/WhatsApp Web, e no fim da ligação mostra o **pop-up** (NSPanel) que abre
  `/?v=chamadas#ct=<base64url(JSON)>&m=criar|apontar|lista`. Máquina de estados `Rastreador` (folga 20 s, mínimo
  2 min, sono fecha no último tique) coberta pelo `--selftest`. **Não dá para compilar Swift neste ambiente (Linux):
  a verificação é a CI** `.github/workflows/call-tracking-mac.yml` (repo público → macOS grátis; roda em `claude/**`
  também), que compila arm64/x86_64 com alvo macOS 12, roda `--selftest`/`--probe`, o instalador em modo CI e o
  `--demo` — o pop-up sai como **PNG em base64 no log** (`CT_DEMO_PNG`), porque o proxy daqui bloqueia o download de
  artefatos; leia o log com `mcp__github__get_job_logs` e decodifique entre `PNG-INICIO`/`PNG-FIM`. Instalação:
  `instalar.sh` compila **no Mac do usuário** (Ferramentas de Linha de Comando do Xcode), assina localmente e cria o
  LaunchAgent `br.com.dexterityit.calltracking` (o painel de produção responde a `curl` sem login — conferido pela
  CI). (2) **aba 📅 Agenda › 📞 Ligações** (`public/js/14c-chamadas.js`, vista `chamadas`, prefixo `chm`): um
  `<script>` inline no `<head>` do index tira o fragmento da URL ANTES de qualquer script (Analytics da Vercel) e o
  guarda em `sessionStorage` (`jirainsight_ct_frag`) — a ligação **nunca vai ao servidor** e fica só no navegador
  (`localStorage` `jirainsight_chamadas_v1`, por id; `chmValida` filtra o payload, que é dado de fora). O modal
  (`chmAbre` → `chmDesenhaModal`; dado assíncrono atualiza só pedaços em `chmAtualizaModal`, sem tirar o foco)
  casa a ligação com o evento da Agenda pela maior sobreposição (`chmEventoDe`), sugere o ticket da reunião / os
  recentes (`apCarregaRecentes`, extraído do 13) / os abertos parecidos (`mtPontua`, cache `_tkbCache` do 12b),
  cria (`/api/criar`, tipo `agTipoReuniao`, `respId` = quem cria, labels `call-tracking`) e aponta com o **início
  real**: o `/api/apontar` ganhou `hora` (`HH:MM`, opcional, validada; sem ela segue 09:00) — só vai quando o dia não
  foi trocado. Criou e o apontamento falhou → `parcial.key` na ligação e confirmar de novo só aponta. Fila "▶
  registrar uma a uma" em `estado.chamadas.fila`. **UMA gravação da config por confirmação** (o `agMarcaTicket` já
  grava; o `logAcao` vai com `false` antes dele). **Bug do núcleo achado aqui (01-nucleo.js):** duas gravações da
  config no mesmo clique (ex.: `agMarcaTicket` + `logAcao` da Agenda) saíam com a mesma rev, a 2ª dava conflito
  contra a 1ª e a mescla descartava a mudança dela (era o "S.aud undefined" intermitente do `agenda-extra-test`).
  Regras agora: **`salvaCfgRemota` manda UMA gravação por vez** (`_cfgEmVoo`/`_cfgDeNovo`: a que chega com outra no ar
  sai depois, com o cfg atual e a rev nova); a base da mescla (`_cfgBase`) é sempre o que o servidor TEM — a cópia do
  que foi enviado no sucesso e o remoto puro no `cfgAdotaRemoto` (nunca o resultado mesclado). Não compare revs por
  string: o sucesso devolve `…Z` e o conflito `…+00:00` (Postgres). **Revisão adversarial (mesmo dia, 16 achados
  corrigidos):** Mac — as entregues ficam 14 dias para "Reenviar ao painel" (outro perfil do Chrome); antes do 14.2 o
  palpite do app fica fixo enquanto o microfone segue em uso, só o microfone PADRÃO conta, sem app de chamada não é
  chamada e fone com microfone exige o app na frente; seletores pelo código de 4 letras (o SDK do macOS 12/13 não
  tinha os nomes — a CI reprova o símbolo fora do `#if compiler(>=5.10)` do autoteste e compila com o Xcode mais
  antigo); aba ativa primeiro e Teams/WhatsApp web só na aba ativa; "nunca perguntar" no meio da ligação vale;
  "Abrir 📞" no mesmo navegador das entregas. Painel — o `<select>` placeholder não apaga o projeto lembrado; a chave
  exata digitada vem antes de ACME-120…; sucesso depois de await só segue a fila se o modal ainda é o dela (e
  Depois/Ignorar travam durante a gravação); ignorar não apaga o `parcial`; o 📅 "ligar à reunião" é um contêiner
  (`#chm-vinc-l`) atualizado sem redesenhar (o foco fica); Enter só confirma de campo de texto/data; ligação com data
  no futuro ou de mais de 30 dias é recusada e o que chega nunca despeja pendente guardada. Testes: `chamadas-test.mjs`
  (Playwright, 85 casos: criar/apontar/fila/ignorar/busca/falha parcial/sem identidade/payload hostil/link forjado/
  hashchange/duas gravações seguidas/conflito real/celular/tablet; relógio do navegador fixo às 20:00 SP com
  `ctx.clock.setFixedTime`) com `ABERTOS`, `APONTADOS` (worklog com as validações da produção) e
  `?abertos=`/`?detalhe=` no `servidor-mini.mjs`.
  **👥 Convidar para apontar pela ligação (2026-11-03, a pedido do usuário: "na tela de registro de ligações, após uma
  ligação, seja possível também convidar alguém para apontar no ticket"):** o modal ganhou o bloco `#chm-conv` (estado só
  em `_chm.conv={pessoas,busca}`, nada na config): sugestões "estavam na reunião" (`agPessoasConvite` do 03 — você e
  externos fora, **ninguém nasce marcado**, porque o ticket da reunião pode já ter os convites de quem o criou), ➕ todos e
  a busca entre os usuários ativos do Jira (`chmConvCandidatos`, ≥ 2 letras; Enter adiciona o destacado ↵; Esc com texto
  só limpa — listener no document antes do Esc global do 30); os usuários vêm de `usuariosP()` para
  `estado.agenda.usuarios` (`chmGaranteUsuarios`). Redesenho só dos pedaços (`chmConvPinta`), nunca do campo de busca; o
  botão diz "+ 👥 N convites" (`chmBtnTxt`). **Regras:** os convites (`chmEnviaConvites` → `/api/apontar {convidar}`, sem
  e-mail no payload, com o tempo/dia/comentário da ligação) saem só DEPOIS do seu apontamento — o seu falhou, nada sai; os
  convites falharam, a ligação fica `feito` mesmo assim com `res.convPend`/`convErro` (`convIncerto` quando não houve
  resposta) e "Já tratadas" troca o 📨 Convidar por **📨 Reenviar** (só quem ficou); o `logAcao('chamada-convidar')` vai
  na MESMA gravação da config da confirmação. **📨 Convidar depois** (linha de "Já tratadas") abre o `abreConvidarApontar`
  (21), que ganhou o 3º parâmetro `pre={seg,dia,coment}`. O servidor não deduplica convites (R171). Teste:
  `chamadas-conv-test.mjs` (Playwright, 48 casos; fixture `POST /api/_convites {falhaConvite:N}` no `servidor-mini.mjs`).
- **⏱ Total do dia num dia que já passou (2026-10-20, a pedido do usuário: "quando aponto num dia que já passou, é
  informado que é o primeiro lançamento do dia, e já existiam lançamentos"):** `minhasHorasPorDia()` somava
  `estado.tempo.worklogs` — o PERÍODO do topo (padrão `7d`), que o ⏱ Apontar nem mostra (`VCHROME.apontar={}`) —, então
  um dia fora dele entrava na conta só com o lançamento recém-feito ("Total do dia: 30m"). Agora o Apontar tem a
  **janela própria** `estado.apontar.meusLogs={de, ate, logs:[{d,s,k,p,dt,resumo}]}`: SÓ os meus worklogs de
  `/api/tempo?desde&ate`, hoje-13 → hoje, alargada para trás por `apGaranteMeusLogs(dia)` (uma leitura em voo; só
  alarga; falha não insiste por 30 s). **Regras:** (1) `fazApontamento` **aguarda a janela ANTES do POST** — a leitura
  anterior ao worklog não pode contá-lo duas vezes — e a mensagem diz o dia ("Total do dia 14/10: 2h"); sem base
  (`apMeusLogsCobre`/`apTempoCobre` falsos) diz que não conferiu; (2) a janela manda nos dias que cobre, o período do
  topo serve fora dela, e `extraPorDia`/`extraLogs` somam por cima; na releitura, o extra que já voltou (mesmo dia +
  ticket + segundos) sai do acumulador — o que o Clockwork ainda não devolveu fica; (3) `carrega()` zera janela, extras e
  recentes juntos; o ↻ "Atualizar lista" e o 24 marcam `meusLogsSujo`; (4) os 🕑 recentes são DERIVADOS da janela +
  extraLogs (`apRecentesDe`), sem leitura própria — por isso o modal de apontar da 🛠 Gestão passou a chamar
  `registraExtraDia`; (5) `mtsLogsSemana` lê a janela e a navegação ‹ › alarga e redesenha ("Carregando…" enquanto
  lê); (6) o passo 3 do 🧾 Preciso criar meus tickets lê a janela do dia escolhido. Escolher a data na linha já lê o dia
  (o Apontar não espera). **Regras da revisão (mesmo dia, 10 achados corrigidos):** o pedido é limitado a 400 dias
  (`voltaDias(hoje,399)`) e a janela guarda o intervalo que o servidor DEVOLVEU (`j.meta.startDate/endDate`; resposta
  que não é `custom` é erro) — o `/api/tempo` cai em silêncio nos "7 dias" quando o pedido passa de 400 dias, e a janela
  ficaria "cobrindo" anos sem dados; a janela leva `a` = accountId e `apMeusLogs()` devolve null para outra identidade
  (trocar usuário / esquecer credenciais zeram janela, recentes e otimista); a releitura vai com `nocache=1` quando
  `meusLogsSujo` ou `meusLogsEscreveu` (o `registraExtraDia` marca), senão o cache de 20 min do servidor devolvia a
  janela anterior ao apontamento; a reconciliação só consome worklog NOVO em relação à base anterior (contagem por
  `d|k|s`) — 1h + 1h no mesmo ticket não engole o lançamento de agora; `carrega()` só zera o otimista dos dias FORA da
  janela (dentro, a releitura reconcilia); `fazApontamento` reobtém a linha depois do await (a janela chegando redesenha
  a lista); `apExtrasRemoveTicket(k)` no reclassificar (13) e no vincular (24); o passo 3 do 🧾 só redesenha quando a
  janela passou a cobrir o dia (antes, sem identidade, virava laço infinito de microtarefas); a semana que não conseguiu
  ler diz isso em vez de "sem apontamentos"; o realizado por projeto da "sua semana" (08) lê `minhasLogsEntre`. Teste:
  `apontar-dia-test.mjs` (Playwright, 32 casos, um por achado; fixture `MEUS_WL` relativo a hoje + `/api/vencimentos` no
  `servidor-mini.mjs` — o `/api/tempo` com `desde&ate` devolve também o que a rodada apontou e imita a queda nos "7 dias"
  acima de 400 dias). Fica no roadmap: a hora do apontamento na própria linha.
  **🏠 Início lê a mesma janela (2026-10-24, a pedido do usuário: "0m de 8h" na Início com 2h35 no Timesheet):** o card
  ⏱ Suas horas de hoje somava `minhasHorasPorDia()[hoje]` com `estado.tempo` como única exigência — o PERÍODO do topo
  (escondido na Início, `VCHROME.acoes={}`), que pode não incluir hoje e cujo `estado.cache[periodo]` vive a sessão inteira
  (a aba do celular fica aberta o dia todo). Agora: `cobreHoje = apMeusLogsCobre(hoje) || apTempoCobre(hoje)` decide se há
  número; `axGaranteMeusLogs(hoje)` (08) chama `apGaranteMeusLogs` quando a janela não cobre hoje ou está suja/escreveu,
  UMA leitura em voo e redesenho só se a "foto" (cobertura | horas | erro) mudou — sem laço; `carrega()` marca
  `meusLogsSujo`, então o ↻ relê a janela com `nocache=1` (horas lançadas direto no Jira/Clockwork aparecem no ↻); falha
  da leitura → card "não consegui ler… use o ↻" (`meusLogsErro`), nunca "Carregando…" para sempre. Teste:
  `inicio-horas-test.mjs` (Playwright, 13 casos: período sem hoje, ↻ sem cache, período "ontem", sem laço, falha, celular).
  Cuidado: a Início faz OUTRAS leituras `/api/tempo?desde&ate` (fechamento do mês, radar) — a janela é a que começa em hoje−13.
- **🚧 Trava do planejamento ao apontar + indicadores do planejamento na Início (2026-10-20, a pedido do usuário:
  "bloquear lançamento em dia que não foi planejado no planejamento semanal, ou deixar só como aviso, bem explícito;
  e o painel de entrada com projetos da semana pelo planejamento, tickets sem data, ticket aguardando minha
  resposta"):** `cfg.planGate={modo:'off'|'aviso'|'bloqueio', rascunho}` (⚙️ Configurações › 📋 Meu Planejamento, só
  gestor/admin; **`planGate` entrou em `CHAVES_PAPEL` do `api/config.js`** — o servidor recusa a mudança de quem não é).
  **A porta é UMA: `planGate(dias)` em `04-meu-planejamento.js`**, chamada ANTES do POST em todo lugar que grava worklog
  próprio (13 `fazApontamento`/`respondeConvite`/`enviaReuniaoGrupo`, 20 `gxApontaConfirma`, 14b `mtExecuta`, 14c
  `chmConfirma`, 22 `rtExecuta`, 23 `trfExecuta`, 09 `mdAponta`, 21 `cvEnviar`/`qkConfirma`, 24 `rvExecuta`) — lugar novo
  que grava horas = `if(!(await planGate(dia))) return;`. `planGateDia(dia)` é a régua (sem identidade, antes de
  `mpInicioVig` e `mpCapDia===0` dispensam; plano ausente / em elaboração / devolvido sem `rascunho` / sem atividade
  no dia reprovam); `planGateCarrega(w)` é a leitura AGUARDÁVEL do plano (o `mpGaranteMeu` é dispara-e-segue) com o
  mesmo cache `estado.minhasemana.meu[w]`; falha ao ler → toast e segue (nunca bloqueia por erro). O aviso/bloqueio é
  uma **sobreposição própria `.pg-bg`** (não o `#modal` — Gestão, 📞 e convite já estão num modal), Esc capturado
  antes do Esc global; "Apontar mesmo assim" (só no aviso) grava `logAcao('apontar-sem-plano')`; "Ir para o Meu
  Planejamento" abre a semana reprovada. Leitores `planGateCfg`/`planGateAtivo` não criam o objeto. É regra de tela —
  o servidor não impõe (roadmap). **Início (08):** `cAloc` virou **🗂 Projetos da semana** (do MEU plano, planejado ×
  feito via `minhasLogsEntre` + `extraLogs`; a alocação macro `cfg.alocacoes` ficou órfã da tela aposentada), **💬
  Aguardando sua resposta** (`mencoesPend` + último evento `comentario` de outra pessoa nos meus tickets em
  `ax.radAtv` + plano devolvido → `ax.respKeys`, rota `aguardando-resposta` → Gestão `soKeys`) e **⏳ Com o cliente**
  (`ax.cliKeys`, rota `gestao-cliente`); o 🗓 Tickets sem data já existia. `carregaInbox` redesenha a Início ao chegar
  (19). **Cuidado aprendido:** um handler local chamado `esc` dentro de uma função que usa o `esc()` global de HTML
  antes dele = TDZ ("Cannot access 'esc' before initialization") e a faixa nunca nascia — o teste pegou; handlers
  locais nunca com nome de helper global. Teste: `plan-gate-test.mjs` (Playwright, 69 casos: régua do dia, aviso/
  bloqueio/Esc/ir ao plano, falha de leitura, 📞 por cima do modal, config por gestor × recusa de não-gestor na tela e
  no servidor, cards da Início com plano enviado/em elaboração/sem plano, celular; fixture `PLANOS`/`MENCOES`/
  `ATIVIDADE` + recusa de chave de papel no `servidor-mini.mjs`). Com `ctx.clock.setFixedTime` a Início entra em laço
  (relê o status da ordem do Odoo e regrava a config): artefato do relógio parado — os blocos da Início rodam sem ele.
- **📅 Marcos e Cronograma totalmente editável (2026-10-21, a pedido do usuário: "transforme essa tela em algo totalmente
  editável"):** a tela (`02b-cronograma.js`) grava no Jira **com o token da pessoa** — arrastar barra/bordas/◆ (grade de 1
  dia, `pointer:fine`), duplo clique renomeia, ✎ formulário (nome, início `customfield_10015`, marco `duedate`,
  responsável, transições lazy, dependências *Blocks* entre épicos, 📐 alinhar filhos ao marco), + Nova fase (tipo de
  hierarquia 1). **Otimista**: `crPatchLocal` → `crReRender` → `crGrava` (`POST /api/criar {editar:1, itens, links}`);
  falha reverte + toast; sucesso = `↩ Desfazer` 10 s + `crReleFicha` (nocache, debounce). `crLinhas` NÃO muda (gate de
  paridade). Servidor: `editaLote` aceita `resumo`, `inicio`, `links:[{acao:'add',de,para}|{acao:'rm',id}]`; a ficha traz
  o `id` dos links. Regra aprendida: clique simples no nome espera 300 ms pelo duplo (abrir o épico no 1º clique engolia
  o 2º no modal). Teste: `cronograma-test.mjs` (41 casos; fixture `FICHA_ACME`/`/api/_edicoes` no `servidor-mini.mjs`).
  **Revisão do 📆 Hoje (mesmo dia):** fila de gravação POR DIA (`h.sv[d]`), destino gravado antes de marcar `movido`
  (`hjLevaPara`), `hjEstClamp`/`HJ_MAX_ITENS` no cliente, reuniões fora do Planejado, ↻ + `visibilitychange`, cronômetro
  com `a`=accountId, foco devolvido pelo seletor (`hjFocoSel`), `:has(:focus-visible)` para ↑↓ (o `:focus-within` deslocava
  a linha no mousedown e o clique real caía fora do alvo — um teste Playwright "real" pega isso, `el.click()` não).
- **📆 Hoje — o planejamento do dia como ponto central (2026-10-21, a pedido do usuário: "ajudar meu time a organizar seu
  trabalho, usar o Jira Insight como ponto central de planejamento do dia, incluindo controle da agenda e priorização de
  tarefas; veja o que o mercado tem para inspiração"):** tela nova `📆 Hoje` (`public/js/24b-hoje.js`, prefixo `hj`; vistas
  `hoje` + `hojetime` num grupo de abas; botão fixo depois da 🏠 Início) com a ✅ lista do dia (ticket, atividade do 📋 plano
  da semana, reunião da Agenda ou tarefa livre; ordem manual, 🎯 foco nos 3 primeiros, estimativa × capacidade = `mpCapDia`
  − reuniões), ⚡ ordenar por urgência (`hjUrgencia`, regra dita na tela), 💡 sugestões por fonte (`hjSugestoes`), a 🕘 linha
  do tempo (Outlook + blocos `ini` + worklogs com hora + "agora" + lacunas clicáveis; arrastar = bloco; 🗓 deep link de
  compose do Outlook — **a Agenda segue só leitura**), os rituais 🌅 Planejar (ficou de antes → sugestões → estimativas ×
  capacidade com "amanhã") e 🌙 Fechar (não feitos → amanhã/deixar/descartar; feitos sem apontamento → lote de worklogs;
  nota), o ⏱ cronômetro (pílula em todas as telas, `localStorage`, ■ → worklog com `hora` real; ▶ também na ficha 🔍) e,
  para gestores, 👥 Dia do time. **Dados por pessoa e dia** em `POST /api/config?dia=1` (`planejamentoDia`: `ler`/`salvar`/
  `time`; linha `dia_<accountId>_<AAAA-MM-DD>` em `jirainsight_config`, trava otimista pelo `updated_at`) — **nunca em
  `cfg`**. Regras: `hjGravaWorklog` é a porta única de worklog da tela (planGate antes, registraExtraDia + logAcao depois;
  o lote do 🌙 grava a config UMA vez); `hjGarante` não atropela dia em memória (só ↻/conflito trocam); dia no futuro não
  pede worklogs; nada move sozinho (o que ficou de antes é sugestão; "amanhã" é item a item e marca `movido` na origem).
  **Cuidado aprendido:** `.then(render)` numa promessa já resolvida (a janela do Apontar cobrindo o dia) virou laço de
  microtarefas que travou a página — toda leitura disparada no render precisa de guarda (`_logsP`) e só redesenha quando
  o dado MUDOU. A busca 🎫 ganhou o modo escolher (`abreBuscaTickets(proj, aoEscolher)`). A 🏠 Início tem o card 📆 Seu
  dia (`hjCardInicio`, ✓ nos 3 do foco). Pesquisa de mercado e decisões: `docs/hoje-planejamento-do-dia-2026-10-21.md`.
  **📝 Criar tickets a partir do dia (2026-10-22, a pedido do usuário: "criar tickets em massa ou individualmente, não
  apenas criar uma tarefa e ligar a um ticket"):** `hjCriarModal` → modal com UMA LINHA POR TICKET (projeto e tipo por
  linha — `hjTiposDe`/`hjTipoPadrao` sobre `estado.planejar.projetos`, carregados por `hjProjetosCriacao` do mesmo
  `/api/projetos`), vencimento e responsável para todos, 📋 colar várias (`título ; descrição`), ↵ próxima linha, Ctrl+↵
  cria. Entradas: 📝 Criar ticket na linha de adicionar, ⋯ › 📝 Criar o ticket deste item (tarefa livre) e "Criar tickets dos
  N itens livres". **Sem endpoint novo**: o lote vai ao `POST /api/criar {itens}` do 📝 Criar ticket; o criado entra no dia com
  `orig:'criado'` ou vira a chave do item livre (mesmo item, nada duplica); dia gravado UMA vez; `logAcao('hoje-criar')` por
  ticket + `salvaCfg()` uma vez; ↻ reenvia SÓ as linhas sem `key`; o teto de 60 itens é conferido ANTES de criar (ticket
  criado sem lugar no dia seria pior); modal fechado com a criação em voo → o que o Jira criou entra no dia mesmo assim.
  Teste: `hoje-test.mjs` (Playwright, 129 casos; fixture `?dia=1` + `/api/_dias` no `servidor-mini.mjs`; o `/api/criar` da
  fixture repete a `validaItem` da produção e simula falha por item com `[falha]` no resumo). Fixture: o
  "hoje−20" das fixtures relativas desvia das datas FIXAS do AMS (`DIA20()`), senão o `apontar-dia-test` quebra num dia
  do calendário.
- **📈 Análise do app × mercado e plano de melhorias (2026-10-20, a pedido do usuário: "verifique meu aplicativo
  como um todo, analise outras ferramentas de mercado semelhantes, sugira como melhorar — funcionalidades,
  usabilidade e facilidade para a pessoa organizar seu trabalho — e crie itens no roadmap"):** o documento mora em
  **`docs/analise-mercado-e-melhorias-2026-10-20.md`** (método, inventário, achados com evidência arquivo:linha,
  mercado com fontes, oportunidades em três ondas, o que ficou de fora de propósito) e a tela do 🗺️ Roadmap linka
  para ele (`[data-rm-analise]`, com passo no guia). Os **27 itens novos** entraram no topo do `ROADMAP` numa leva
  comentada (`// ---- 📈 Análise do app × mercado`), cada descrição começando por "Análise de 2026-10-20:" com a
  evidência e as ferramentas que fazem igual; 4 itens foram **reescritos** (📋 Carga das próximas semanas, 📣 Cobrar o
  apontamento, 📊 Uso do painel, ⚡ Carregar sob demanda → "Abertura mais leve", que subiu para planejado). O estágio é
  sugestão da análise; o usuário decide. Números que a análise fixou e que valem como régua para as próximas
  entregas: 2,5 MB de JS em 45 módulos; 13 leituras da API na abertura da Início (18 requisições com identidade;
  atividade 2×, tempo 4×); 12 pontos gravam worklog (os 12 do planGate; 4 sem `registraExtraDia`); mobile-audit com
  transbordo 0 nas 15 telas medidas e alvos de toque < 44 px em 111/114 no Apontar. Dado de uso real não entrou (o
  Supabase do painel não estava acessível daqui). Lições de método: a auditoria do código, a pesquisa de mercado e a
  medição mobile rodaram em paralelo (dois agentes + script) e o documento consolidou os três; o agente de mercado não
  sabia que "Copiar semana anterior" e "Criar rotina" já existiam — conferir no código antes de propor; e a
  **verificação adversarial** (8 agentes, 230 afirmações, 39 corrigidas — 4 erradas, 35 imprecisas) pegou contagens
  feitas de cabeça ("só 3 chamam registraExtraDia" eram 8; "95 abreModal" eram 94; "📞 tem sobreposição própria" não
  tem) — número ou "não existe X" só entra no texto depois do grep.
- **🏅 Scoreboard — nome de quem saiu do time (2026-10-24, a pedido do usuário: "isso aqui está errado", com
  duas linhas "712020:…" no placar):** eram pessoas **inativas no Jira**; o placar guarda 120 dias por accountId e
  `pessoasUnidas()` só conhece o elenco atual. Regras: `/api/usuarios` devolve também `inativos` (`jiraUsuariosTodos`
  no util — `jiraUsuariosAtivos` virou atalho dela, contrato intacto; cache `usuarios:v2`); o cliente guarda
  `estado.usuariosInativos` (também no `estado.cache[periodo]`) **só para dar nome**, nunca entra no elenco;
  `rkScoreCongela` grava o nome junto com a foto em **`cfg.scoreNomes`** (higienizado com as fotos: nome sem foto sai);
  **`nomePessoaDe(a)`** (01) é a régua: elenco → inativos → `scoreNomes` → id; `pessoaForaDoTime(a)` = fora do elenco →
  no placar vai para o **fim**, com o selo "saiu do time" (`tr.sc-fora`) e sem medalha (as medalhas são de quem está
  jogando). Tela nova que mostre accountId guardado = usar `nomePessoaDe`, nunca `pessoasUnidas()[a].nome||a`. Teste:
  `scoreboard-nomes-test.mjs` (Playwright, 12 casos; fixture `/api/usuarios` com `inativos` no `servidor-mini.mjs`).
- **🌳 Onde crio o ticket? reformulada pelos projetos de hoje (2026-10-26, a pedido do usuário: "veja os projetos que
  temos hoje e reformule as perguntas que levarão a cada projeto"):** a 1ª pergunta é **para quem é** (cliente ×
  Dexterity × ausência × não sei); no cliente, o **tipo de contrato = categoria do Jira** (DAMS direto sem o DCP /
  DCP por parceira / **PEA** cards / **PEF·DEF** com as perguntas de entregável que eram do "Projeto SAP" / **PV**
  pré-venda / **ADM** pedido de projeto novo com o tipo do pedido pela resposta — o ADM é a fila "Novo Projeto" com os
  tipos Projeto AMS · Projeto Dexterity · Projeto Terceirizado · Proj. Terc. Hora Aberta); no interno, rotina → **IFCEC**
  (finanças/contábil/controladoria) ou **RDF** (decisão do usuário: era TAD, mas o time já abria as rotinas lá), IMI/IPA
  em cards, estudo → DU/TAD, pedido pontual → TAD + departamento. Folha nova = `filtro:'cat'`+`catRe` (acha pela
  categoria; projeto SEM categoria entra pelo prefixo do nome — o IMECI está sem categoria no Jira) ou `soProjeto`
  (string ou função do form, resolvida por `arvChaveFixa`); `excl`, `tipoPorFreq`, `tipoPorNovo`. Decisões do usuário:
  DMCDCS ("ARQ | Melhoria Centro de Custo", categoria DEF) está **encerrado**; o ADM está em uso. Exemplos do
  `caminhoArvore` da IA do 🕑 Meu dia (`api/resumo.js`) seguem os rótulos novos. Teste: `arvore-test.mjs` (40 casos).
- **🔗 Transferir ticket com o histórico inteiro (2026-10-26, a pedido do usuário: "todo o histórico de um ticket é enviado
  para outro ticket e o ticket original é deletado; entre projetos ou dentro do mesmo projeto"):** tela `23b-transferir.js`
  (prefixo `tft`, entrada `[data-tft-abre="KEY"]` em qualquer lugar — Gestão, ⏱ Apontar, ficha 🔍, "Transferir →" da 🗂
  Reuniões) + motor `api/_lib/transferir.js` (sub-rota `POST /api/reunioes {transf:'ler'|'conferir'|'destino'|'comentarios'|
  'anexos'|'vinculos'|'filhos'|'historico'|'horas'|'excluir'}`, **tudo com o token da pessoa**). Substituiu o 🔗 transferir
  antigo (modo `generico` do assistente de reuniões, que só levava um texto e as horas totais em nome de quem transferia —
  removido do 24; a rota `vincular {transferir:1}` segue aceita para abas antigas). Decisões do usuário: horas dos COLEGAS
  = **convite** (`/api/apontar {convidar}` por pessoa e dia; a API do Jira só cria worklog no nome do dono do token) — as da
  pessoa vão direto com o `started` e a duração originais; levar comentários, anexos, vínculos + filhos e o resumo do
  histórico; o botão em mais telas. Regras: a tela guarda o progresso por item (`_tft.prog`) e **só chama `excluir` com
  tudo feito**; ↻ refaz só o que falhou (o destino criado não é recriado); `tftChecagem()` é a régua única dos bloqueios
  (filho que não cabe: nível do destino = nível do filho + 1 e subtarefa no mesmo projeto; destino = origem ou filho dela;
  anexo > 25 MB; > 300 comentários / 1000 worklogs) e dos avisos de perda (caixa desmarcada); o servidor relê a origem em
  cada etapa (vínculos, filhos, worklog é meu?) e o `excluir` recusa com filho pendente ou destino que não responde;
  comentários com "autor em data" no cabeçalho e `visibility` mantida; mídia ADF da origem vira texto (`adfSemMidia`).
  **Sem planGate de propósito** — a transferência MOVE horas que já existem.
  **Regras da revisão (mesmo dia, 13 achados — os de risco corrigidos):** (1) toda função da execução recebe o estado `t`
  dela (`tftChama(t,…)`, `tftLotes(t,…)`, `tftContas(t)`) — nunca lê o `_tft` global; `abreTransferir` no meio de uma
  execução (ou de uma que parou) volta ao progresso dela; Esc/×/clique fora não fecham durante a execução (captura no
  document); a conclusão é medida POR ID (`tftItens`), não por contagem; resposta sem `ok:true` (400, 504 em HTML) = lote
  falhou. (2) **Idempotência no servidor**: tudo o que vai ao destino leva marcador com o id da origem ("comentário copiado
  de K #id", "⏩ Transferido de K #id", "🕓 Histórico de K", "📦 Transferido de K", anexo de mesmo nome+tamanho, remote link
  de mesma URL, propriedade `tft.origem` no ticket criado — o `destino` criar procura por ela antes) e cada etapa lê o
  destino antes de escrever — repetir (timeout, aba recarregada) não duplica; item apagado da origem depois do inventário
  conta como feito. (3) O `excluir` recebe os `vistos` (todos os ids do inventário) e recusa se a origem ganhou comentário,
  apontamento, anexo ou vínculo novo; com a conta de serviço, recusa se existe comentário/apontamento restrito que a pessoa
  não enxerga; filhos pela JQL E pelo `fields.subtasks`. (4) Convite por pessoa e dia em pedaços de até 24h, com os
  comentários originais; colega inativo = aviso (as horas dele não terão quem confirme). (5) Links externos (remote
  links) e a prioridade vão junto; componentes, versões e campos personalizados são LISTADOS como "não vão" (`naoVai`).
  Ficou de fora (R154): conferir a permissão de apontar do colega no destino. Testes: `agsem/transferir-servidor-test.mjs`
  (32 casos, Jira falso em memória com conta de serviço) e `transferir-test.mjs` (Playwright, 48 casos).
- **⚠ Meus tickets vencidos × ⏱ Apontar (2026-10-01, a pedido do usuário: "quando eu clico, a informação está
  errada"):** o card da 🏠 Início lê `estado.acoes.venc` (`/api/vencimentos?ate=+30d&incluirSemVenc=1`) e o
  ⏱ Apontar lê `estado.apontar.porData[ate|sv]` — DUAS cópias da mesma base, as duas guardadas pela sessão
  inteira. Regras agora: (1) `invalidaCacheDados()` marca a base da Início como **suja** (`vencSujo`) e
  `renderAcoes` relê em segundo plano quando suja, com mais de 5 min (`AX_VENC_TTL_MS`) ou de outro dia
  (`vencDia`) — **sem apagar** os números da tela; (2) a lista do Apontar carrega `lidoEm` (dia SP da leitura)
  e é descartada na virada do dia; (3) os cards "meus" da Início abrem o Apontar por `hxAbreApontar(fil, o)`:
  só os meus, projeto/categoria/busca zerados, `ate` = hoje (um `ate` antigo da URL escondia vencidos),
  `semVenc` conforme o card e `porData={}` (relê); (4) os **KPIs do Apontar seguem o "Só os meus"** (`base`
  em `renderApontar`), com rótulo "(meus)". Contador novo na Início = contar sobre `tks` e abrir pelo helper.
- **🧾 Preciso criar meus tickets (2026-10-03, a pedido do usuário: "parecida com a criação de ticket: a pessoa
  lista o que fez por projeto, você acha o ticket ou oferece criar, pergunta quanto tempo gastou em cada um,
  mostra o status e pergunta se quer atualizar"):** vista `meustickets` (`public/js/14b-meus-tickets.js`, aba
  do grupo 📝 Criar ticket, também no ➕ Novo e nos 🚀 atalhos da Início), estado em `estado.meus`. **Cinco
  passos, nada escrito antes do último:** (1) texto livre + dia (rascunho em `localStorage`
  `jirainsight_meus_rasc_v1`); (2) `POST /api/criar {meus:1, texto, dia}` — sub-rota de `api/criar.js`, sem
  função nova — devolve os itens: projeto casado com o catálogo (`magicoProjetos`), atividade, título
  sugerido, horas/"terminou" lidos do texto, tipo padrão (`magicoTipoTarefa`) e os **candidatos entre os
  abertos do projeto** (`meusAbertos`, mesma consulta e MESMO cache `reuvinc:abertos:P` do `?abertos=`),
  pontuados por palavras (`meusPontua`: fração das palavras da atividade achadas no resumo, raiz de 5–6 letras;
  ≥0,6 pré-seleciona "é este", ≥0,34 aparece). A IA (`chamaClaude`, schema de lista) separa os itens quando há
  `ANTHROPIC_API_KEY`; sem chave ou com erro, `meusParseSimples` (linha = projeto, `;`/`|` = itens) assume e a
  resposta avisa (`ia:false`). O front repete a pontuação (`mtPontua`) só para **rebuscar ao trocar o projeto**
  (`?abertos=`) e aceita **qualquer chave** pela ficha (`?detalhe=`). (3) horas por item (`parseTempo`, chips,
  dia e comentário próprios; total × meta). (4) status: existentes = `{listar:true}` por ticket, lazy;
  "terminou" pré-seleciona a transição `done`; novos = categoria desejada, resolvida depois da criação.
  (5) `mtExecuta`: item a item — criar (lote de 1, `venc`=dia), apontar (`/api/apontar` com `inicio`=dia do
  item), mover status — com o resultado por passo em `it.exec`; **"↻ Tentar de novo" só refaz o que falhou**
  (o criado não é recriado: `ex.key` fica). Depois: `logAcao(…, false)` por ação + `salvaCfg()` uma vez,
  `invalidaCacheDados()`, `estado.apontar.porData={}`/`recentes=null`. Listeners `data-mt-*`/`#mt-*` no fim do
  14b; o tema não redesenha a tela (lista do 30-eventos-boot). Guia `GUIAS.meustickets` e passo no tour.
  **Regras da revisão (mesmo dia):** todo redesenho DEPOIS de um await passa por `mtRender()` (só desenha se a
  vista ainda é `meustickets` — a pessoa pode ter navegado); trocar o ticket de um item passa por
  `mtTrocaTicket` (a transição escolhida era do ticket anterior); a validade das horas é UMA função
  (`mtTempoRuim`/`mtTemposInvalidos`, usada no render, no digitar, nos chips e no avançar); chave citada no
  relato que não está entre os abertos é conferida pela ficha antes de oferecer "criar"; o ticket novo nasce
  **atribuído a quem cria** (`respId`, sem responsável só se o projeto recusar); o rascunho sai quando a
  execução começa; depois de uma execução com falha dá para voltar só às Horas e aos Status (3 e 4) e
  confirmar de novo; "Concluído" num fluxo que exige "Em andamento" passa por ele (um salto). No servidor a
  sub-rota **confere a identidade no Jira** (`/myself`, hash do par por 10 min) antes da IA e da leitura dos
  abertos — o catálogo vem de um cache comum e não prova nada; horário ("às 14h", "14:30") não vira horas
  e "das 9h às 11h" vira 2h (`meusFaixaSeg`).
- **📑 ID e ⧉ duplicar contratos · 🏠 vencidos → Lista · 🐞 Reportar (2026-10-03, a pedido do usuário: "permita
  duplicar os contratos, coloque um id para cada contrato; nos vencidos por projeto quero apontar/atualizar o status
  individualmente; um workflow fácil para bugs e melhorias que vira GitHub e Jira"):** (1) cada contrato tem um **ID
  visível** — `c.cod` = `CT-001` (🏢 Clientes, contador `cfg.ctSeq`) / `PC-001` (🤝 Parceiros, `cfg.pcSeq`) — que nasce
  no cadastro e **nunca muda**; o contador só sobe. Antigos ganham o ID por **migração determinística** no render
  (`ctCodigosPlano`: data de criação → ordem da lista; código repetido fica com o primeiro da lista) — duas sessões
  chegam aos mesmos IDs, então a mescla não briga. Leitor = `ctCod`/`ctCodCli`/`pcCod` (não grava); quem grava é
  `ctGaranteCodigos`/`ctProxCod` + `salvaCfg()`. **⧉ duplicar** (`ctCopia`/`pcCopia`) abre o formulário NOVO
  preenchido e só grava no "Adicionar/Cadastrar" — sem `portalToken`, e na parceria sem `odoo`, extras, `prev`,
  `ajustes`, `rateios`, histórico; ids novos para docs/equipe/trechos; `copiaDe` guarda a origem. (2) O
  ⏰ vencidos por projeto da Início abre a 🛠 Gestão na **▤ Lista sem nada marcado** (`g.visSo`/`g.visSoDe`: vale só
  para aquele recorte; clicar noutra visualização ou "✕ ver todos" volta a `g.vis`) — cada ticket com ⏱ apontar,
  status ▾, 👤 responsável ▾, 💬, reprogramar, 🔍. (3) **🐞 Reportar** = `public/js/25b-reportar.js` + sub-rota
  `b.reportar` do `api/criar.js` (depois da identidade; `meusConfereIdentidade`): Jira (`JIRA_FEEDBACK_PROJECT`, padrão
  JI; Bug → "Bug"; Melhoria → "Melhoria"/"Improvement" se existir, senão **História + label `melhoria`** — o JI não
  tem o tipo Melhoria) **→** GitHub (`ghCriaIssue`, com o link do ticket) **→** remotelink do issue no ticket. Token
  da pessoa primeiro; 401/403 → conta de serviço (aviso + nome na descrição); erro de dado não insiste. Falha de um
  lado não derruba o outro. Contexto técnico só com a caixa marcada, montado por UMA função (`repContexto`) para a
  prévia e o envio; o servidor corta parâmetro com cara de segredo na URL e limita os erros a 8. Prefixo `rep` no
  front (o `rp` é da Rentabilidade). O formulário antigo da Ajuda saiu; `{feedback:true}` segue aceito para abas
  antigas. Testes: `meus-tmp/reportar-test.mjs` (unidade, 25 casos) e `entrega-1003-test.mjs` (Playwright, 45 casos).
- **⏱ Contrato de cliente "Horas abertas" (2026-10-04, a pedido do usuário: "um tipo horas abertas; informar o
  número de horas contratado e depois alocar essas horas para projetos do Jira; hoje nem consigo selecionar esses
  projetos"):** a causa do "não consigo selecionar" era o seletor do 🏢 Clientes filtrar SEMPRE pela categoria AMS.
  Agora a lista segue o tipo (`CT_CATS`: AMS → DAMS/PAMS, horas → DEA/PEA, projeto → DEF/PEF, bolsa → todas de
  cliente; sigla por `relSiglaDe`), com 🔎 busca e "mostrar todos" (ARQ só se já marcado). O formulário guarda
  tipo/marcados/horas em **`estado.admin.form`** (`ctFormEstado`, chave = edição/cópia/novo) — o salvar lê daí, não
  do DOM, então o que a busca esconde não se perde, e trocar o tipo redesenha só a lista (`ctProjAtualiza`). Tipo
  `horas`: `horasContratadas` obrigatório, `c.alocacao={CHAVE:h}` (só >0) com soma ≤ contratado, `c.fim` opcional;
  mudar de tipo apaga `alocacao`/`fim`. Leitores `ctAlocDe`/`ctAlocTotal` não criam objeto. Consumo desde o início
  (`ctConsumoHoras`/`ctGaranteReal`, cache `estado.ctReal` por intervalo, teto 12 meses; sem início cai para o
  período do topo e a tela diz). **`ctHorasDoProjeto(c,k)` é a régua única** das horas vendidas de um projeto
  (Controladoria `ctResultado`, Métricas vendidas/valor vendido, 💹 Rentabilidade e a ficha do projeto ao criar o
  plano). Aba 💰 ganhou a seção ⏱ Horas abertas (`[data-ct-horas]`) e a lista genérica deixou de incluir `horas`.
  Teste: `horas-abertas-test.mjs` (Playwright, 30 casos).
- **🗂 Parcerias por projeto · 📥 apuração pela planilha · 💰 fluxo de caixa (2026-10-05, a pedido do usuário: "tenho
  um contrato e eles me alocam em um projeto; faturo por hora independente se gastei horas lá ou não — posso repassar
  tarefas ou usar um acelerador; quero projetar as alocações por projeto e ter previsibilidade do caixa; integrar com o
  Odoo para o fechamento e a nota serem consistentes; Axia é AMS"):** o diagnóstico na produção foi que os 3 contratos
  de parceria não tinham equipe/alocação nem vínculo com projeto, e a alocação vivia espalhada (contrato × planos da
  💹 Rentabilidade, com o Hi-Mix a 8h/dia desde janeiro quando a planilha dizia ~4h/dia desde junho). Agora o contrato
  tem **frentes** (`c.frentes`, 16b): ⏱ `aloc` (paga as horas ALOCADAS — trechos com `regra.fr`) ou 🛠️ `ams` (paga as
  atendidas — `estMes`, janela `pcFrJanelaAms`). A **apuração** `c.apur[ym][fid]={h,fonte,parcial,ate}` manda no
  período; **`pcFrPeriodo` é a regra única** (apurado > parcial + previsto do resto > previsto) e `pcPlanejamento`
  despacha para `pcPlanejamentoFrentes` quando há frentes — contrato sem frentes segue **idêntico** (`pcPlanejamentoSimples`,
  `c.prev`). O **📥 importador** (16e) lê o `.xlsx` sem dependência (zip à mão + `DecompressionStream`), CSV e o colado do
  Excel; agrupa por projeto do parceiro (PTC), soma por **período de faturamento** do contrato (`pcYmDaData`), período
  não coberto até o fim = **parcial**, período fechado sem linha = 0h; nada grava antes do "Aplicar". O modal ✔ apurar
  **só grava o campo que a pessoa mexeu** (`data-ini`) — o parcial da planilha não pode virar fechado ao salvar sem
  mexer (bug achado no teste). **Odoo (16c):** item por projeto e período (`p:AAAA-MM:frente`), MAS período que a ordem
  já tem no formato antigo (`p:AAAA-MM`) continua item único (`pcOdooLegado`) — trocar o formato apagaria/zeraria o
  antigo e refaturaria o já faturado. **`c.odooDesde`**: vazio + sem ordem = período atual (o que veio antes saiu à mão;
  é gravado ao criar a ordem); vazio + com ordem = todos (como antes); `'todos'` explícito; itens de antes do corte não
  vão em `itens` (o servidor os trata como feitos à mão e não mexe). Próximas notas só respeitam o corte **escolhido**.
  **💰 Fluxo de caixa** (16f, só leitura): vencimento da fatura no Odoo ou nota + `pcPrazo(c)` (padrão 30), retenção
  `c.retPct`. **💹 Rentabilidade:** plano cujo projeto é `f.proj` de uma frente avisa a divergência e ↻ traz as horas
  (`pcFrHorasPorMes` → `p.vendMan`, `p.vendFonte`) — de propósito sem mudar `rpVendPorMes` (o servidor tem gate de
  paridade). Servidor: só `ODOO_MAX_LINHAS=300` (era 80 — com frentes estoura e o corte silencioso apagaria itens).
  **Regras da revisão de código (mesmo dia, 12 achados corrigidos):** hora extra (`x:`) vai SEMPRE em `itens`, mesmo
  antes do corte (`pcNoOdooChave`) — apagada, a sincronização precisa vê-la para tirar da ordem; período com item já
  faturado **nunca ganha item novo** (`pcOdooFatYms` + `pcOdooChavesExistentes`: trocar/tirar projeto mudaria a chave e a
  nota sairia de novo); o item antigo `p:AAAA-MM` respeita o `c.prev` de quando foi criado; AMS grava `f.de` ao nascer,
  ao virar AMS e ao ganhar estimativa (`pcInicioPeriodoAtual`) — sem isso a janela andava com o calendário e cada mês
  fechado sumia; a apuração parcial tem **`desde` e `ate`** (`pcImpCobre`: só conta como parcial se fica DIA ÚTIL de
  fora; recortado pela validade) e `pcFrPeriodo` soma o previsto das duas pontas (`resto`), que é o que acende o ⚠;
  importações seguidas **somam** (`pcImpMescla`: parcial da planilha + arquivo sem sobreposição = soma; completa +
  arquivo parcial = mantém); o ritmo sugerido é h ÷ dias úteis do trecho (±12% para juntar meses), buraco não é
  preenchido e só é projetado quem chega ao último mês do arquivo; trechos SEM projeto da pessoa no intervalo derivado
  são recortados; "Não aprovado"/"Reprovado" ficam de fora (`pcImpAprovado`); CSV em windows-1252 (`pcImpDecodifica`);
  zerar AMS ausente só vem marcado sem horas já apuradas; o modal não reabre depois de fechado (`pcImpModalAberto`);
  ✔ apurar tem "↺ previsão"; "Trazer" só grava os meses que o contrato cobre. **Cuidado aprendido (de novo):** comentário
  `//` acrescentado no MEIO de uma linha com mais código engole o resto — duas vezes nesta entrega.
  Testes: `parcerias-frentes-test.mjs` (Playwright, 32 casos) e `revisao-fix-test.mjs` (15 casos, um por achado),
  contra `servidor-mini.mjs` (fixtures enxutas — o `servidor-fix.mjs` antigo se perdeu num reinício do ambiente) com a
  planilha **sintética** no formato da Cast (`gera-book.py` → `book13.xlsx` + `book13-esperado.json`); a planilha real
  do usuário fica só no scratchpad, nunca no repositório.
- **📅 Ciclos com início/fim próprios · 📆 previsão diária por projeto e ciclo (2026-10-05, 2ª leva, a pedido do
  usuário: "informar manualmente início e fim de cada ciclo, sem limitar ao mês-calendário; para cada projeto, em cada
  ciclo, as horas previstas de cada dia, distintas do apontamento; vincular a alocação à consultoria; faturamento por
  consultoria, objeto de custo por projeto"):** o modelo do ciclo NÃO mudou — `AAAA-MM` definido pelo fim
  (`c.ajustes[ym].fecha`), início = fim do anterior + 1 —; o 📅 só ganhou a coluna Início: editar o início grava o fim do
  ciclo ANTERIOR (`pcCicloAjusta`, que recusa datas que se cruzam; os ciclos são contíguos) e a lista vai do 1º ciclo do
  contrato a 12 meses à frente (`pcCiclosLista`). A previsão diária mora em **`c.diario[frente][AAAA-MM-DD] = h`** (0 vale;
  leitores `pcDiario`/`pcDiaMan` não criam; `pcDiaSet`/`pcDiaPreenche`/`pcDiaLimpa` gravam + `salvaCfg()` no handler).
  **`pcFrPrevisto` = `pcFrPrevistoAuto` + Σ(digitado − automático do dia)** — continua a única porta da previsão, então
  grade por ciclo, modal ✔ apurar, Odoo, notas, caixa e Rentabilidade seguem sem mudar; `pcPlanejamentoFrentes` amplia o
  intervalo com os dias digitados. A grade `pcDiarioHTML` (dia × projeto, um ciclo por vez, `estado.parcerias.diaYm`)
  atualiza os totais no DOM (`pcDiaAtualiza`) e adia o redesenho (`PC_TAB_EDIT` ganhou `.pc-dia-tab`) — o Tab de um dia
  ao outro não perde nada. A apuração NÃO é tocada pela grade (linha "✔ Apurado" só mostra). `pcCopia` não leva `diario`.
  `projEspinhaDados` acha a consultoria pelo 🗂 projeto (`pcFrenteDoProjeto`) antes do plano e abre a gaveta 🗂;
  `pcSemObjeto` (16c) avisa projeto que iria ao Odoo sem 🎯 objeto próprio. Teste: `ciclos-diario-test.mjs` (31 casos).
- **🧩 AMS por ciclo: apuração por TICKET PRINCIPAL e PDF sem tipos não faturáveis (2026-10-06, a pedido do usuário:
  "consolidar os apontamentos por ticket pai e não abrir por qualquer tipo de task e sub-task; o PDF agrupado por ticket
  pai; excluir do relatório de faturamento os tipos não faturáveis"):** o servidor (`jiraResolveIssues`/`worklogsEnriquecidos`
  em `api/_lib/util.js`) marca a sub-tarefa (`issuetype.subtask` ou `hierarchyLevel −1`) com **`w.pk`** = chave do pai e
  resolve o pai no 2º nível (resumo, tipo + descrição, campos AMS) — o pai entra em `resumos`/`infos` e no mapa novo
  **`chamados = {chave: {t, f, pk}}`** mesmo sem apontamento próprio. **Regra do faturável:** `f = próprio tipo && tipo do
  pai` — sub-tarefa de ticket não faturável é não faturável (senão o tipo não faturável viraria faturável por baixo).
  No front (`16-contratos-ams-receita.js`) **`amsIndice(c, cyc, ym?)` é o ÚNICO agrupador**: grupo = ticket principal
  (`amsPrincipal(w)`), tipo/faturável = do pai (`amsChamadoInfo`), `subs`/`nSub`/`ent[{…, k, sub}]`; `amsPorTipo`,
  `amsChamadosCiclo`, `amsDrillMes`, relatórios e o `pdfApuracaoAMS` (27) leem dele — nada de reagrupar por consumidor.
  O PDF exclui os tipos não faturáveis da tabela e da memória (só o rodapé diz as horas deixadas de fora); a tela mantém
  o indicador faturável × não faturável, MAS os **📊 Relatórios do ciclo** (Causa raiz · Produto · Processo) e o drill
  deles leem `amsChamadosFat` (só grupos faturáveis, `seg` = horas faturáveis — pedido do mesmo dia: "nesses
  indicadores apenas os tickets faturáveis"). Testes: `tempo-pai-test.mjs` (servidor, fetch stubado, 6 casos) e
  `ams-pai-test.mjs` (Playwright, 15 casos; fixture `AMS_WL` no `servidor-mini.mjs`).
- **🎫 Busca de tickets (2026-09-15, a pedido do usuário):** `public/js/12b-busca-tickets.js` — sobreposição
  **projeto → ticket** aberta pela tecla **`/`**, por **Ctrl+J**, pelo botão 🎫 da barra, por **⋯ Mais › 🎫 Buscar
  ticket** (o caminho do celular, onde a barra vira gaveta) e pelas linhas 🎫 da paleta Ctrl+K. O desempenho é o
  desenho: o **projeto** sai da memória (`projNomes`/`projetosUnidos`, recentes no `localStorage`), os tickets são
  **só os ABERTOS de um projeto** (`GET /api/reunioes?abertos=PROJ` — nenhum endpoint novo, a Vercel está no limite
  de 12), digitar **filtra em memória** (`tkbFiltra`/`tkbOrdena`, teto `TKB_MAX`) e a lista fica **3 min** em
  `_tkbCache` (o `↻` relê com `nocache=1`). Fora dos abertos: a **chave** (`RDF-123`) abre qualquer ticket pela
  ficha, o que o período já carregou aparece numa seção à parte e o `🌐 Todos os projetos` só existe quando
  `estado.analytics.dados` já está em memória — **a busca nunca dispara carga pesada por conta própria**. A ficha é
  a de `20-gestao.js` (`abreModalTicket(k, volta)`, com `↩ Voltar à busca`). Atalho novo = conferir antes a lista de
  teclas já usadas (Ctrl+K, `?`, Esc, Ctrl+C em campo de data).
- **📊 Uso do painel (2026-09-20, a pedido do usuário):** `public/js/31-uso.js` + sub-rota `?uso=1` do
  `api/config.js` + tabela `jirainsight_uso` no Supabase. Responde "quem abre qual tela, quantas vezes e por
  quanto tempo" — o que o Vercel Web Analytics (anônimo, e num app de uma página só registra "abriram o app")
  e o 🗒 Histórico de ações (só o que escreve) não respondiam. **Coleta:** `usoTela(v)` (gancho de uma linha no
  `render()`) conta a abertura; `usoPulso()` conta 15s de cada vez **só com a aba visível e com interação nos
  últimos 5 min** — é isso que separa tempo de uso de aba esquecida aberta. O acumulado fica no `localStorage`
  por `dia|tela` e sobe em LOTES (`sendBeacon` quando a aba some); falha de envio devolve o acumulado.
  **Só id de tela e duração viajam** — nunca conteúdo — e sem identidade nada sobe. **Quem vê:** gestor,
  negócio, diretoria e admin veem o time; os demais veem só o próprio uso (`usoPodeTudo()`). Retenção de 180
  dias, podada na primeira gravação após cada partida a frio da função. Métrica nova = somar em `usoCalc()`;
  nada de gravar evento a evento nem conteúdo.
- **📊 Relatório semanal de sexta + 🧭 Pendências do projeto (2026-09-28, a pedido do usuário):** decisões
  do usuário: orçado = **horas vendidas da Rentabilidade (por projeto, pro rata dos dias úteis) + capacidade
  por pessoa**; destino = **canal de gestores + mensagem direta a cada gerente + tela no app por papel**;
  gerente = **campo no app** (`cfg.projGerentes`, líder do Jira como sugestão); reuniões **pelo Jira** (nada
  de ler agenda). `api/_lib/semanal.js` é a **fonte única** dos indicadores (funções puras; formato v1 da foto
  no topo); `api/_lib/rentab.js` é porte fiel do 17b com **gate de paridade** no `npm run check` (quem mudar a
  regra de um lado é reprovado). A foto vive em `jirainsight_config` id `semanal_<segunda>` (não desce para o
  navegador: o GET só devolve `default`), 104 semanas, seg→dom, `realFechado` anotado na semana seguinte; foto
  no **último dia útil** da semana (sexta feriado → quinta). `?tipo=semanal` **exige `CRON_SECRET`** (503 sem
  ela, mesmo em dry); duas fases no cron de 30 min; estado do Teams ilegível = tique pulado; manual sem dry
  pede `confirmar=1`; DM reenviada só para quem falhou. `?semanal=1` decide o papel **no servidor** e apaga
  `ia` para quem não vê tudo; o POST da config recusa mudança de `papeis`/`gestores`/`projGerentes` por
  não-gestor. Telas `18b` (R28) e `20b` (R29; parâmetro `gproj`, com `proj` aceito por compatibilidade nos
  links do servidor). Sem R$/custo em nada que vai ao Teams.
- **📱 Camada mobile (2026-09-28, a pedido do usuário: "faça todo o aplicativo mais mobile friendly"):**
  `public/css/mobile.css` carrega DEPOIS do `app.css` e só tem regras dentro de `@media (max-width:…)` /
  `(pointer:coarse)` — **o computador não muda um pixel** (prova: `desk-shots` + `png-diff` das 38 telas contra
  a `main`, no MESMO dia, porque a data muda o timesheet). Seções 1–3 = base (guarda `.wrap{overflow-x:clip}`,
  cabeçalho em 2 linhas, campos 16px no toque, flutuantes redondos, tablet 761–880px); depois **um bloco por
  grupo de telas** (`/* ---- 📱 grupo: X ---- */ … /* ---- fim: X ---- */`). Tela nova = regras no bloco do
  grupo, nunca no `app.css`, nunca fora de `@media`. A causa do "app encolhido" no iPhone é UM elemento mais
  largo que a tela (o Safari dá zoom-out em tudo): linha que não cabe quebra, tabela larga rola dentro do
  contêiner (`.scroll-x`), largura fixa vira `max-width:100%`. `scripts/mobile-audit.mjs` (iPhone emulado)
  mede `ofens` (cortado na borda — a guarda não conta; meta 0), toque < 44/32, fonte < 12 e campos < 16;
  `npm run check` reprova regra fora de `@media` de celular e a ordem errada dos `<link>`. Cuidado aprendido:
  comentário CSS com `*/` dentro (ex.: `.mp-*/`) fecha cedo e engole o bloco seguinte em silêncio.
- **🌐 Portal do projeto (2026-09-28, a pedido do usuário):** a área do cliente ganhou o **modo projeto**
  (mesmo `/portal.html`, mesma conta por convite amarrada ao **contrato** — decisão do usuário; várias
  pessoas = várias contas) e o Hub o módulo **🌐 Portal do cliente** (`16d-portal-cliente.js`, `?v=portal`,
  `pproj`/`psec` na URL para não disputar com o filtro global `proj`). **Um único ponto de saída** para o
  cliente: `portalProjetoPayload` em `api/_lib/portal.js` monta por **allowlist** (`ESQUEMA`;
  `assertAllowlist` nos testes) — nada de responsável, horas por pessoa, custo, comentário, e-mail, outro
  cliente; bloco desligado é **zerado no servidor**, não só escondido. Progresso = `api/_lib/cronograma.js`
  (porte de `crLinhas`/`projMarcos`, gate de paridade no `npm run check`; a ficha do projeto e o catálogo —
  agora com `lead` — moram em `api/_lib/projetos.js`, e `api/projetos.js` só importa). Reuniões = **calendário
  do projeto no M365** (`calendarioDoProjeto`: só a caixa/grupo que o gestor configurou e confirmou pela
  prévia; e-mail de pessoa do time é recusado; só campos públicos; a rota da Agenda continua "só a própria
  agenda"). Conteúdo curado em **tabelas próprias** (`jirainsight_portal_projetos`, `_portal_itens`,
  `decisoes.visivel_cliente` — migração em `supabase/migrations/`), nunca em `cfg`. Cache `portal_<KEY>` em
  `jirainsight_config` com `em` conferido a cada pedido (o ↻ vale entre instâncias); falha do banco/Jira →
  502 e nada em cache. Regra "aguardando cliente" do portal é ESTRITA (cita cliente/customer), separada do
  preset da Gestão. Trocar o contrato de um projeto publicado exige confirmação (409). Pré-requisito:
  domínio `portal.dexterityit.com.br` (cerca do host no `vercel.json` + `/api/config`).
- Front-end estático em `public/` (HTML/JS puro, **sem build**). Desde **2026-09-06** o
  `index.html` é só o HTML: o CSS está em `public/css/app.css` e o JS em **36 módulos
  `public/js/NN-nome.js`** carregados em ordem por `<script defer>` (scripts clássicos,
  escopo global compartilhado — o mapa está no README, seção "Os módulos do painel").
  Regra de ouro: código que EXECUTA no carregamento só usa o que já foi declarado em
  arquivos anteriores; `npm run check` confere isso com parser (acorn) e reprova o PR.
  Novo módulo = arquivo + tag no `index.html` na posição certa. Listeners delegados de
  uma tela ficam **no arquivo da tela** (fim do arquivo), não no `30-eventos-boot.js`.
  Código de tela desligada vai para `public/js/_arquivado-*.js` (sem tag; o gate ignora
  o prefixo `_`) — nunca fica carregando à toa.
- Funções serverless em `api/*.js` (Vercel, Node ≥ 18, **limite de 12 arquivos** — sem
  endpoint novo). Leituras usam a conta de serviço (`JIRA_*`, `CLOCKWORK_API_TOKEN`);
  apontamentos/transições/criação usam o token de API da própria pessoa (enviado por
  requisição, nunca persistido).
- Deploy: a branch **`main`** publica na Vercel.

## 🧠 Planejar no Fable, executar em modelo mais barato — SEMPRE (acordo de 2026-12-03, a pedido do usuário)

> Pedido: *"planeje no Fable, execute em outro modelo mais barato; de agora em diante sempre faça assim"* (vinha sendo pedido
> entrega a entrega desde 2026-11-05). Vale para **toda entrega de código a pedido do usuário**, mesmo quando ele não repetir.

1. **Plano pelo Fable** (subagente com o modelo Fable): lê o código e escreve o plano no scratchpad (`<tema>-plano/plano-fable.md`)
   com diagnóstico (arquivo:linha), **as decisões do usuário** (no máximo 4, uma recomendada em cada), o desenho, as tarefas T1..Tn
   autossuficientes (arquivos, contratos, o que não tocar, os testes de cada uma — alguns têm de FALHAR no código antigo), a
   regressão e o checklist de entrega. Antes, quem orquestra confere os fatos que o plano precisa (dados reais do Jira etc.).
2. **Decisões ao usuário** pelo diálogo de múltipla escolha, com a recomendada primeiro; nada é construído antes da resposta.
3. **Execução por um modelo mais barato** (Sonnet), uma tarefa por vez numa worktree no scratchpad (em paralelo só quando as
   tarefas não dependem uma da outra nem dividem a fixture), cada uma com commit próprio e relatório com números.
4. **Quem orquestra confere** os números (roda os testes de novo), olha as screenshots, corrige o que for pequeno, pede uma
   **revisão independente** do diff antes do PR e faz a rotina de entrega (PR, Jira, Notion, Novidades, Roadmap, Guias).
   Correção de uma linha ou ajuste de texto não precisa do ciclo inteiro — o acordo é para entregas.

## 📘 Documentação no Notion — MANTER ATUALIZADA

> **Mudança de 2026-09-01 (a pedido do usuário):** a documentação deixou de ser uma
> página única. Agora cada funcionalidade tem o **seu próprio processo** na database
> **🎯 Processos Dexterity**, todos ligados ao sub-processo **TI-14 - Jira Insights**.
> A página TI-14-001 continua existindo como **índice + changelog**.

**Onde as coisas ficam:**

- **Sub-processo (o "guarda-chuva"):** *TI-14 - Jira Insights* — page id
  `388c6937-1e17-8013-820b-eec985c5e773`. Todo processo novo do Jira Insights precisa
  apontar para ele na relação **`Área - Sub-processo`** — é isso que mantém as
  automações e as visões do Notion funcionando.
- **Database dos processos:** 🎯 Processos Dexterity — data source
  `collection://276c6937-1e17-8040-9aae-000b9167b98f`.
- **Índice + changelog:** *TI-14-001 - Overview Jira Insights* — page id
  `388c6937-1e17-8034-b6df-d5ca9efad81c` (seção 0 = mapa dos processos; seção 13 =
  "Log de funcionalidades (changelog)").
- **Processos por funcionalidade** (criados em 2026-09-01):

  | Código | Processo | Page id |
  | --- | --- | --- |
  | TI-14-007 | Apontamento de horas no dia a dia | `3cec6937-1e17-812a-9b5d-caaef598991f` |
  | TI-14-008 | Criação de tickets (lote, linguagem natural e voz) | `3cec6937-1e17-811f-9dd9-e30a4e934aa1` |
  | TI-14-009 | Gestão de tickets e alertas | `3cec6937-1e17-8186-8349-cfad2187057b` |
  | TI-14-010 | Reuniões: agenda, ticket e reclassificação | `3cec6937-1e17-817a-88bb-fad806d18f5b` |
  | TI-14-011 | Planejamento semanal e aprovação | `3cec6937-1e17-816d-80e2-f2235d8f9adf` |
  | TI-14-012 | Análises, ranking e relatórios | `3cec6937-1e17-81a5-9d80-de7a2753cb58` |
  | TI-14-013 | Controladoria, receita e contratos AMS | `3cec6937-1e17-8134-b5b7-daf251c76f2b` |
  | TI-14-014 | Prioridades do time e reunião semanal | `3cec6937-1e17-8177-91e9-e4b15f3ff382` |
  | TI-14-015 | Configuração, metas e acesso ao painel | `3cec6937-1e17-81db-be23-c17954ca61f0` |
  | TI-14-016 | Integrações e plataforma | `3cec6937-1e17-81b6-a91a-eec25805e2e4` |
  | TI-14-017 | Ajuda, guias interativos e adoção | `3cec6937-1e17-8156-a485-ddba12cb794e` |
  | TI-14-018 | Bot do Teams para criar tickets com IA | `3cec6937-1e17-8166-afe4-f469355e2076` |
  | TI-14-019 | Navegação por perfil e mapa do app (Dexterity Hub) | `3dbc6937-1e17-81eb-ad03-d854f090cdab` |
  | TI-14-020 | Uso do Dexterity Hub no celular e tablet (camada mobile) | `3e9c6937-1e17-816e-9261-cc3b14966ecd` |
  | TI-14-021 | Relatório semanal de sexta e pendências do projeto (gerente) | `3e9c6937-1e17-817a-a612-f3ecaae95503` |
  | TI-14-022 | Portal do projeto para o cliente (modo projeto + módulo 🌐 Portal do cliente) | `3e9c6937-1e17-81f2-b00e-d788e99c5d33` |
  | TI-14-023 | Ligações (Call tracking): detector do Mac e apontamento das chamadas | `3f4c6937-1e17-81f5-8bb7-c31280615ed8` |
  | TI-14-024 | Roadmap da solução: base no Notion sincronizada com o app (base `🗂 Roadmap da solução`, data source `bf1de04e-1690-4571-a225-c8bb79e0da03`, URL `https://app.notion.com/p/f6bcbeaa327c4fcc91b4852769cd257b`) | `400c6937-1e17-8140-9d5e-c68fa5bbd9f1` |
  | TI-14-025 | Planejamento do dia (📆 Hoje): lista do dia, linha do tempo, rituais e cronômetro | `400c6937-1e17-8173-880b-f0a83cc4bae5` |
  | TI-14-026 | Status report do projeto: situação, itens da semana e bugs, atualização por modelo de comentário | `40fc6937-1e17-81b6-8a6e-f578ee7e8190` |
  | TI-14-027 | Dashboard de KPIs em Insights: fotos semanais/mensais dos indicadores, linha do tempo e 🏦 Controladoria rápida por ano | `411c6937-1e17-8196-9b04-c38185acfaae` |
  | TI-14-028 | Dexterity Hub de classe iPad: camada iPad, barra lateral, Web Push e offline de leitura | `413c6937-1e17-815a-88f7-fb381e20dfe8` |
| TI-14-029 | Pendências e bloqueios: nível, quem destrava e prazo no ticket do Jira, avisos e escalonamento | `41ec6937-1e17-81d9-9a45-ccdb2eb602bf` |
| TI-14-030 | Parceiros: contrato, projetos, alocação e timesheet (previsto × realizado por profissional e dia) | `428c6937-1e17-81f4-8c36-f68a0d75a5d9` |
| TI-14-031 | AMS: contratos, ciclo e apuração (🛡 Painel do AMS, AMS de clientes e de parceiros, ＋ Incluir projeto) | `430c6937-1e17-8121-983b-f82a5add8ff0` |

  (O 📅 Marcos e Cronograma — inclusive a edição na própria tela, 2026-10-21 — mora na seção 6 do TI-14-012.)

  (001–006 já existiam: Overview, Criar ticket onde é necessário, Extensão, integrações
  com SharePoint, Odoo e Finder.)

**Acordo de trabalho — a cada entrega feita a pedido do usuário:**

1. Atualizar o **processo correspondente** (a descrição detalhada mora nele). Se a
   entrega criar uma funcionalidade que não cabe em nenhum, **criar um processo novo**
   na database, com `Área - Sub-processo` = TI-14, `Ferramenta` =
   `https://app.notion.com/357c69371e1780e8bfddeb7dcec31946`, `Código do Processo` =
   o próximo número livre, `Document Type` = Procedimento, `Dono` = Diego
   (`user://4d23e88e-07dd-490a-8bae-272c45603d42`) — e acrescentá-lo ao mapa da
   seção 0 do TI-14-001 **e** a esta tabela.
2. Acrescentar a linha no **changelog** (seção 13 do TI-14-001) com a **data
   (AAAA-MM-DD)** e um resumo curto.
3. **Usar imagens sempre que possível** (pedido do usuário): os processos usam
   **diagramas Mermaid** (bloco ```` ```mermaid ````, que o Notion renderiza nativo).
   Screenshots do app: gerar com Playwright e anexar via
   `mcp__Notion__notion-create-attachment`; imagens locais grandes **não** passam por
   este ambiente (o proxy bloqueia `api.notion.com` e a saída do shell trunca base64),
   então o caminho prático é o usuário arrastar o PNG na página ou o app ganhar uma URL
   pública que o Notion consiga baixar.

**Desde 2026-11-23 o texto desses processos aparece DENTRO do app** (painel ❓ Ajuda, só para quem está identificado), copiado
uma vez por dia pela fase `ajuda` do cron — então manter os processos em dia é também manter a ajuda do app em dia; processo novo
precisa de uma linha em `AJUDA_FONTES` (`api/_lib/ajuda.js`) e de entradas no `AJUDA_MAPA` (`public/js/25c-ajuda-painel.js`).

Ferramentas MCP: `mcp__Notion__notion-fetch` para ler, `mcp__Notion__notion-update-page`
para editar, `mcp__Notion__notion-create-pages` para criar processos. Carregar os
schemas via `ToolSearch` quando necessário.

## ⏱ Apontamento no Jira — projeto JI (atualizado em 2026-08-11)

> **Mudança de 2026-08-11 (a pedido do usuário):** as entregas da ferramenta passaram
> do TAD-829 para o projeto **`JI` (IMI | Jira Insights)**, organizado por ÉPICOS:
> JI-7 🎯 Prioridades do time · JI-8 📋 Meu Planejamento · JI-9 ⏱ Apontar & Timesheet ·
> JI-10 🏆 Ranking & Metas · JI-11 🎨 Identidade visual & Experiência ·
> JI-12 📊 Análises & Relatórios · JI-13 🔌 Integrações & Plataforma.
> O histórico anterior segue no TAD-829 apenas como arquivo: os tickets foram
> espelhados no JI com link "relates to" e, em **2026-08-11 (a pedido do usuário)**,
> os **29 worklogs (32,02h) foram COPIADOS para os espelhos JI** (JI-14..JI-46) com a
> data original e o autor original citado no comentário ("Transferido do TAD-xxx…").
> **NÃO recopiar essas horas** — a transferência está completa; as horas do TAD-829
> são duplicatas históricas (a API não move nem apaga worklogs; limpeza só pela UI).

> **Mudança de 2026-11-18 (a pedido do usuário):** a entrega de **item do roadmap** NÃO cria mais Tarefa solta sob JI-7..JI-13: usa a **História
> `R###`** do item (`labels = roadmap-R###`) — as **SUBTAREFAS** da construção e o **worklog** vão nela — e, ao entregar, marca a História como Concluído (desde 2026-12-22 são dois passos: `11` Iniciar, depois `51` Concluir sem validação).
> Entrega **fora do roadmap** (correção, ajuste pedido na hora) → **Tarefa sob o épico da área** (JI-303 Hub · JI-304 Entrega · JI-305 Negócio ·
> JI-306 Insights · JI-307 Plataforma · JI-308 Teams e bot · JI-309 Mac e detector · JI-310 Portal do cliente). O **[Manual step]** segue igual, no
> mesmo épico.

A cada **entrega/commit** desta ferramenta:

1. **Criar uma TAREFA no projeto `JI`** (tipo "Tarefa" — id `11112`; em 2026-08-28 o
   conector passou a aceitar **só o nome `Tarefa`** em `issueTypeName` e a rejeitar o
   id, então tente o nome primeiro e caia para o id se falhar) **sob o épico
   correspondente** (campo
   `parent: {key: 'JI-x'}`), detalhando o que foi feito, atribuída ao usuário (Diego,
   accountId `712020:3a98a142-a5ce-443c-b3f2-32cd080d2583`). Transições do fluxo JI
   (**mudou em 2026-12-22; conferir sempre com `getTransitionsForJiraIssue`, os ids valem só a partir do status atual**): de
   "A fazer", `11` "Iniciar" → Em andamento; de "Em andamento", `51` "Concluir sem validação" → Concluído (ou `21` "Enviar para
   validação" → Em Validação, e dali `31` "Aprovar"). De "A fazer" **não há** transição direta para Concluído: são dois passos
   (11, depois 51). Os ids antigos 21 "Fazendo" e 41 "Feito" não existem mais.
2. **SEMPRE perguntar ao usuário quantas horas apontar** (nunca presumir) e registrar
   o worklog nessa tarefa via MCP do Atlassian (`addWorklogToJiraIssue`) ou, se o
   conector pedir aprovação indisponível, via Zapier
   (`jira_software_cloud_add_work_log_to_issue`).
3. **🖐 Passo manual = ticket `[Manual step]`** (acordo de 2026-10-04, a pedido do usuário — vale para
   **qualquer projeto/repositório**, não só este): *"toda a tarefa que eu preciso fazer algo manualmente,
   crie um ticket no mesmo projeto em que você criou o ticket do trabalho, começando com [Manual step]"*.
   Sempre que uma entrega deixar algo que **só o usuário pode fazer** (configurar algo no Jira/Vercel/
   Supabase/Odoo/M365/DNS, aprovar no conector, cadastrar dados reais no app, testar com credencial dele…):
   - **um ticket por passo**, no **mesmo projeto Jira e sob o mesmo épico** do ticket do trabalho (aqui: `JI`);
   - resumo começando **exatamente** com `[Manual step] ` + o que fazer (ex.: `[Manual step] Criar o tipo
     "Melhoria" no projeto JI`); tipo "Tarefa", atribuído ao usuário, **sem transição** (fica aberto até ele
     concluir — nunca "Feito");
   - descrição: por que é necessário, o **passo a passo** (onde clicar), como saber que deu certo e o que o app
     faz enquanto o passo não é feito; link **"relates to"** com o ticket do trabalho;
   - citar as chaves dos tickets `[Manual step]` na mensagem final ao usuário e no corpo do PR;
   - antes de criar, **conferir se o passo ainda está pendente** (ex.: a variável já existe na Vercel? o tipo já
     existe no Jira?) — passo que já está feito não vira ticket.

> As escritas no Jira podem exigir aprovação do conector no claude.ai; se falhar com
> "requires approval", avisar o usuário para aprovar e repetir — não pular a etapa.

## 📣 Aviso no Teams — canal "Avisos Gerais" (acordo de 2026-07-28)

> **AUTOMÁTICO desde 2026-09-27 (a pedido do usuário):** não é mais preciso montar o
> `curl` à mão. `.github/workflows/novidades-teams.yml` dispara a cada push na `main` que
> mexa em `public/js/05-novidades-roadmap.js`, e `scripts/aviso-novidades.mjs` compara as
> NOVIDADES com as do **commit anterior** (`git show HEAD~1:…`) e publica **só o que
> entrou** — sem estado externo. `NOV_VER` igual = sai em silêncio. Então **o aviso é
> consequência de atualizar as Novidades**: manter o array em dia (acordo abaixo) já
> cumpre este acordo. Disparo manual na aba Actions (padrão `dry=1`; o campo `base` aceita
> um commit para reenviar uma leva antiga). O script trata `{enviado:false}` como ERRO,
> para um webhook desconfigurado deixar o workflow vermelho em vez de sumir calado.

A cada **melhoria publicada** (merge na main), **publicar um aviso no canal do Teams
"Avisos Gerais"** marcando todos:

- Canal: `Avisos Gerais` — channelId `19:a5797f7659e142e5b348c5e2755f272e@thread.tacv2`,
  groupId `16c14e6a-955a-49df-a36e-7b35a0e29098` (tenant `0ef8b5b1-703e-4c1e-aa6e-90f31baa9eca`).
- Mecanismo: `POST https://jirainsight.vercel.app/api/teams` com corpo
  `{"aviso":{"titulo":"…","linhas":["melhoria 1","melhoria 2"],"link":"https://jirainsight.vercel.app"}}`
  (se `CRON_SECRET` estiver definida na Vercel, enviar `Authorization: Bearer <segredo>`).
  O endpoint monta um Adaptive Card e **menciona todos os usuários ativos do Jira**
  (webhook não expõe membros do canal; a equipe ativa do Jira é o mesmo público).
- Requisito de configuração (uma vez): criar um **fluxo/webhook de entrada** no canal
  Avisos Gerais (⋯ do canal → Fluxos de trabalho → "Publicar em um canal quando uma
  solicitação de webhook for recebida") e definir `TEAMS_AVISOS_WEBHOOK_URL` na Vercel.
- `?dry=1` visualiza o cartão sem enviar.

> **REGRA nova (acordo de 2026-12-12, a pedido do usuário: *"grave que sempre resolvendo issues você precisa localizar na dexterity [quem] abriu o ticket e agradecer ele no post do teams"*):** toda correção de issue do GitHub (ou do 🐞 Reportar) localiza no corpo do issue quem da Dexterity o abriu (linha "Relatado por"/"Reportado por" — só o **nome**, nunca o e-mail: o repositório é público) e **agradece pelo nome na NOVIDADE da entrega** ("Obrigado, <b>Nome</b>, por reportar!"), que é o que o workflow `novidades-teams.yml` publica no canal. O PR leva `Fixes #n`; o ticket Jira do Reportar (citado no issue) é o que recebe as horas e vai para Feito.

## 🧭 Guias interativos e tour — MANTER ATUALIZADOS (acordo de 2026-10-02, a pedido do usuário)

> Pedido literal: *"toda modificação que você faça, seja atualizado as etapas; garanta que todas as
> telas atuais tenham o guia pronto"*. Os guias moram em `public/js/25-ajuda-guias.js`: **`GUIAS`**
> (🧭 guia por tela, passos `{s|c,ti,tx,quando}`), **`TOUR_TELAS`** (🗺 tour completo, um passo `vai`
> por tela) e **`TOUR`** (▶ tour rápido da barra), mais a lista "TODAS as telas" da ❓ Ajuda em
> `abreAjuda`. **`GUIAS_REV`** é a data da última revisão.

A cada **entrega** (mesmo correção pequena):

1. **Reler o 🧭 guia (`GUIAS`) de cada tela que a entrega mexeu**: passo novo para o que entrou
   (seletor `s` real do app ou `c` = título do cartão; sem alvo na tela agora → `quando`), texto novo
   para o que mudou, passo fora para o que saiu. Tela nova = entrada em `GUIAS` (≥ 3 passos) **+**
   passo em `TOUR_TELAS` (na ordem do menu) **+** linha na lista da ❓ Ajuda (`data-aj-goto`/`data-aj-guia`).
2. **Reler o passo da tela em `TOUR_TELAS`** e, se a barra/áreas/abas mudaram, o `TOUR`.
3. **Carimbar `const GUIAS_REV='AAAA-MM-DD'`** com a data da novidade — mesmo que nada mude, a data
   confirma que foi relido.

**Verificado por máquina (`scripts/check-guias.mjs`, em `npm run check` e na CI):** reprova tela sem
guia, sem passo no tour completo ou sem linha na Ajuda; guia de tela que não existe mais; passo com
seletor (`#id`, `.classe`, `[data-x]`) que não existe no HTML/JS; e `GUIAS_REV` atrás da última
`NOVIDADES`. Para ver os guias rodando de verdade (passos ancorados × "livres", erros de JS), o
Playwright `guias-walk-test.mjs` (scratchpad, contra `servidor-fix.mjs`) percorre todos os guias, o
tour completo e o tour rápido — rodar antes de entregar mudança de tela.

## ✨ Novidades do app — MANTER ATUALIZADO (acordo de 2026-07-19)

A cada **entrega**, além do Notion, atualizar as **Novidades dentro do app**
(`public/js/05-novidades-roadmap.js` — desde 2026-09-06 as Novidades e o Roadmap moram
nesse arquivo pequeno, não mais no `index.html`):

1. Acrescentar a(s) entrada(s) no topo do array `const NOVIDADES` (formato
   `['AAAA-MM-DD','texto com <b>destaques</b>']`, tom voltado ao usuário).
2. Subir a `const NOV_VER` (ex.: `'2026-07-19.1'`) — é o que reacende o pontinho
   vermelho em "⋯ Mais → ✨ Novidades" e o destaque do card da tela inicial.

O card **✨ Novidades** na tela inicial (⚡ Ações de hoje) mostra as 6 mais recentes
automaticamente a partir do array.

## 🗺️ Roadmap — REVISAR EM TODO COMMIT (acordo de 2026-08-31; desde 2026-10-03 a cada commit, a pedido do usuário)

> Pedido literal de 2026-10-03: *"de agora em diante sempre atualize o roadmap quando for fazer um
> commit"* — veio junto com a revisão completa da lista (que estava desatualizada: itens entregues
> continuavam lá). Não é "por entrega" nem "quando lembrar": **todo commit que mexe no app revisa o
> roadmap**, inclusive o commit de correção e o de revisão de código.

O **🗺️ Roadmap** (`const ROADMAP`, vista `roadmap`) mora em `public/js/05-novidades-roadmap.js`.
A cada commit:

1. **Tirar** o que o commit concluiu (a entrega passa a aparecer sozinha em
   "✅ Entregas recentes", que lê o array `NOVIDADES`) — e conferir se algum item já
   estava entregue e ficou para trás.
2. **Mover** o que mudou de estágio entre `fazendo` / `planejado` / `avaliacao`, e
   **reescrever** a descrição do que foi entregue em parte (dizer o que já existe e o que falta).
3. **Acrescentar** os pedidos novos do usuário e os desdobramentos naturais do que
   acabou de ser feito (o que ficou de fora do escopo, a evolução óbvia).
   **Sugestão que veio de um issue do GitHub** (o 🐞 Reportar abre issue pela conta `dfg-dexterity`; o nome de quem
   sugeriu está no corpo, em "Reportado/Relatado por") **começa a descrição com quem sugeriu**:
   `Sugestão de <Nome> (GitHub #<n>, DD/MM/AAAA): …` (vários: `Sugestões de A (GitHub #1, #2, data) e B (GitHub #3, data)`;
   sem nome no issue: `Sugestão registrada no GitHub sem nome do autor (GitHub #<n>, data)`) — só o nome, nunca o e-mail
   (o repositório é público). Issue já entregue não entra no roadmap: vira candidato a fechar no GitHub. Acordo de
   2026-12-04, a pedido do usuário: *"pegue todos os issues que estão no GitHub e coloque no roadmap; deixe explícito de
   quem foi a sugestão"* — a 1ª leva entrou como R314–R326 e reescreveu R004, R031, R038, R097, R264 e R267; a base do
   Notion tem o campo **Sugerido por**.
4. **Carimbar** `const ROADMAP_REV='AAAA-MM-DD'` com a data do dia — e, se já foi
   carimbado hoje, com o sufixo da revisão do dia (`'AAAA-MM-DD.2'`, `.3`…). Mesmo que
   nada mais mude, o carimbo é a confirmação de que a lista foi relida.

**Isso é verificado por máquina, não por memória** — `npm run check` (e a CI em todo PR e
push na main, `.github/workflows/check.yml`, com `fetch-depth: 0`):

- **`scripts/check-roadmap-commits.mjs`** confere **commit a commit** do intervalo (o PR na
  CI; a branch × `origin/main` na máquina): commit que mexe em qualquer arquivo que não seja
  Markdown e **não muda o array `ROADMAP` nem o `ROADMAP_REV`** é reprovado, com o hash e a
  mensagem do commit. Na máquina, também **avisa antes do commit** quando há mudança no app
  sem revisão do roadmap. Mexer só nas `NOVIDADES` não conta. Para consertar uma branch
  reprovada: `git commit --amend`/rebase (um commit novo não conserta os anteriores).
- **`scripts/check-entrega.mjs`** reprova quando `ROADMAP_REV` ficou **para trás** da última
  entrada de `NOVIDADES` (pode passar dela — revisão sem entrega nova — mas não ficar atrás
  nem ir para o futuro), quando `NOV_VER` não acompanha a última novidade, quando `NOVIDADES`
  está fora de ordem ou malformada, e quando algum item do roadmap tem estágio inválido,
  título/descrição vazios ou está repetido.

Na tela, o card do Roadmap mostra **"🔄 Lista revisada em DD/MM/AAAA"** com a contagem
de itens — quem lê sabe se está olhando algo atual.

## 🗂 Roadmap no Notion e no Jira — MANTER SINCRONIZADO (acordo de 2026-10-21 no Notion; 2026-11-18 no Jira, a pedido do usuário)

> Pedido literal: *"crie uma página vinculada a essa igual às demais do Notion; nessa página crie uma base
> de dados do Notion com o Roadmap, com mais campos — categoria da melhoria, esforço em tokens estimado,
> tamanho, vínculo em pré-requisitos e outras dimensões úteis para roadmap de solução — e, além de manter o
> roadmap da solução atualizado, sempre atualize essa nova base do Notion."*

- **Onde:** processo **TI-14-024** (`400c6937-1e17-8140-9d5e-c68fa5bbd9f1`) → base **🗂 Roadmap da solução**
  (data source `bf1de04e-1690-4571-a225-c8bb79e0da03`). Campos: Nome · ID no app · Estágio · Onda · Categoria ·
  Área · Telas · Tamanho · Esforço (M tokens) · Horas estimadas · Impacto · Prioridade (fórmula Impacto × Tamanho)
  · Valor para · Origem · Referência de mercado · Dependência externa · Decisão pendente · Pré-requisitos /
  Desbloqueia (relação consigo mesma) · Entrou em · Entregue em · Saiu do app em · Última sincronização · Ordem no
  app · Ticket Jira · PR · Descrição.
- **Chave:** `id:'R###'` em cada item do `ROADMAP` (05). Item novo = **próximo número livre**; o id **nunca muda nem
  é reaproveitado**, mesmo que o título seja reescrito. `scripts/check-entrega.mjs` reprova id ausente ou repetido.
- **Quem manda em quê:** o **app** é a fonte de Nome, Estágio, Descrição e Ordem no app; o **Notion** é a fonte de
  todas as dimensões de planejamento — `scripts/roadmap-notion.mjs` grava só os campos do app (+ Última
  sincronização / Saiu do app em) e nunca toca nas outras. Régua de tamanho: P ≈ 1 dia (1,5 M tokens · 2 h) · M ≈
  2–4 dias (4 M · 4 h) · G ≈ 1–2 semanas (8 M · 8 h) · GG ≈ mais de 2 semanas ou peça fora do painel (15 M · 12 h).
- **A cada commit que mexe no `ROADMAP`** (junto com a revisão do roadmap acima), refletir na base pelo MCP do
  Notion (`mcp__Notion__notion-create-pages` com `data_source_id` / `notion-update-page` com `update_properties`):
  item novo → linha nova **já classificada** (categoria, área, telas, tamanho, esforço, horas, impacto, valor para,
  origem, Entrou em, pré-requisitos, decisão/dependência); item reescrito → Nome/Descrição/Estágio (e Tamanho/Impacto
  se mudaram); item **entregue** (saiu do array) → `Estágio = Entregue`, `Entregue em`, `Ticket Jira`, `PR` — nunca
  apagar a linha. Conferir com `notion-query-data-sources` (SQL: contagem e ids repetidos) quando mexer em vários.
- **Rede de segurança:** `.github/workflows/roadmap-notion.yml` roda o script a cada push na main que mexa no 05
  (upsert por id; o que saiu do array e não está "Entregue" vira "Fora do roadmap"). Precisa dos secrets
  `NOTION_TOKEN` (integração interna do Notion com acesso à base — ticket [Manual step]) e `NOTION_ROADMAP_DB`
  (`f6bcbeaa327c4fcc91b4852769cd257b`); sem eles o job só avisa. O `api.notion.com` é bloqueado pelo proxy deste
  ambiente: o script é testado contra um Notion falso (`roadmap-notion-test.mjs` no scratchpad; o servidor falso vive
  no mesmo processo, por isso o script roda com `execFile` assíncrono — `execFileSync` bloqueia o laço e o filho
  nunca recebe resposta).
- **No Jira (desde 2026-11-18):** cada item do roadmap tem uma **História** no projeto `JI` (tipo "História", id 11113), com os rótulos
  `dexterity-hub`, `roadmap` e **`roadmap-R###`** (a chave que liga o item à História), sob o **épico da sua área**: Hub (pessoa) JI-303 ·
  Entrega (gestão) JI-304 · Negócio JI-305 · Insights JI-306 · Plataforma JI-307 · Teams e bot JI-308 · Mac e detector JI-309 · Portal do cliente
  JI-310. **Fluxo do JI desde 2026-12-22** (lido em 2026-12-25; a sincronização escolhe a transição pelo DESTINO, sem id fixo): A fazer → `11`
  Iniciar (Em andamento) · `101` Cancelar (Cancelado, tela com "Motivo do cancelamento" `customfield_11694`) · `61` Aguardar retorno; Em andamento → `21` Enviar
  para validação (Em Validação) · `51` Concluir sem validação (Concluído) · `101` · `61`; Em Validação → `31` Aprovar (Concluído) · `41` Devolver para ajustes
  (Em andamento) · `101` · `61`; Aguardando retorno → `71` Retomar (Em andamento) · `101`; Concluído → `81` Reabrir (**Em andamento** — não há volta para A fazer);
  Cancelado → `91` Reativar (A fazer). As globais antigas (11 A fazer · 21 Fazendo · 31 Em análise · 41 Feito) não existem mais.
- **Quem manda em quê (as três pontas):** o **app** manda em título (resumo `R### <título>`), descrição **acima da linha `---`** e estágio; o
  **Notion** manda nas dimensões de planejamento; o **Jira** manda no épico certo, nas subtarefas, nas horas e no status Concluído da entrega. Tudo da
  linha `---` para baixo na descrição da História é do Notion/da entrega e a sincronização nunca toca.
- **Regra de cancelamento:** se não vamos criar a funcionalidade, ela **sai do array `ROADMAP`** (a CI manda o id em `saidas`) e o Jira acompanha: História A fazer → **cancelada**
  (status **Cancelado** com o "Motivo do cancelamento" + comentário; o fluxo grava a resolução "Won't Do"; **sem** rótulo desde 2026-12-25 — as duas de antes,
  JI-350 e JI-334, seguem Concluído + rótulo `cancelado` e continuam reconhecidas); em andamento → tratada como **entregue** (Concluído direto + comentário
  "confira a entrega"); Concluído/Cancelado nunca muda. Se o item **voltar** ao array, a História cancelada é **reaberta**. No Notion a linha vira "Fora do roadmap" como antes.
- **Rota** `POST /api/teams?tipo=roadmap-jira[&dry=1][&confirmar=1]` (`CRON_SECRET`), chamada pelo job `jira` da CI **depois do deploy** (gatilho
  `deployment_status`; escrita só com a variável `ROADMAP_JIRA_ESCREVER=1`) — detalhes e regras do plano em `api/_lib/roadmapJira.js` e nos bullets "🎫 Roadmap → Jira: transição escolhida pelo DESTINO" (2026-12-25) e "🎫 Roadmap do app → Jira" (2026-12-02) deste arquivo.
- **O que a entrega faz pelo MCP** (a CI só mantém título/descrição/estágio): (a) **classifica** a História nova (rótulo `sem-area`, no JI-307) no
  **épico da área** e preenche a **parte de baixo da descrição** (a linha `---` com categoria, onda, tamanho, impacto, áreas, telas, Notion);
  (b) cria as **SUBTAREFAS da construção** (tipo "Subtarefa", id 10010) sob a História do item e aponta as horas nelas/na História; (c) marca a
  História como **Concluído** (`11` Iniciar, depois `51` Concluir sem validação) e grava `Ticket Jira` + `Entregue em` no Notion.
- **Para o time:** a tela 🗺️ Roadmap do app mostra o id de cada item e linka a base (`[data-rm-notion]`); mudar o
  estágio de um item é mudança no app (pedir na entrega ou pelo 🐞 Reportar), não no Notion.
