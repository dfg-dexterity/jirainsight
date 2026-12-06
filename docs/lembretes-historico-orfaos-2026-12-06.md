# Histórico de ações leve · lembretes por pessoa · resumo semanal do ⏳ · órfãos da grade de parceiros (2026-12-06)

Entrega de quatro itens do roadmap, a pedido do usuário ("planeje no Fable e execute em um modelo mais barato"): **R296** (histórico de ações sem
regravar a configuração), **R210** (lembrete individual de planejar o dia), **R103** (resumo semanal do ⏳ Meu tempo no Teams) e **R299**
(lançamentos órfãos da grade de parceiros). O R210 e o R103 dividem a mesma peça (`api/_lib/lembretes.js`). Plano: `r296-r210-r103/plano-fable.md`
no scratchpad.

## 1. Diagnóstico

- **R296.** Toda ação do painel (apontar, mudar status, comentar…) entrava em `cfg.auditoria` (as 300 últimas do time) e regravava a **configuração
  compartilhada inteira** — centenas de KB a cada clique, disputando a mesma trava de quem edita contratos e metas. Pior: as entradas não tinham
  `id`, então a mescla de três vias da config perdia as ações de quem gravou primeiro quando duas pessoas registravam ao mesmo tempo.
- **R210.** O cartão diário do Teams lista quem não planejou no dia anterior, mas ninguém avisava a PESSOA no próprio dia.
- **R103.** O ⏳ Meu tempo calcula uma nota de qualidade dos registros que só aparecia para quem abria a tela. Além disso, a parte "épico" da nota
  estava quebrada: em `public/js/09b-meu-tempo.js` um comentário `//` no meio da linha engolia `if(!w.e) segSemEpico+=s;`, então essa parte valia
  sempre 15 e o aviso/dica do épico nunca aparecia.
- **R299.** O servidor só aceita lançar em projeto que existe e pessoa alocada. Quando um projeto ou profissional saía do contrato, as horas
  ficavam guardadas, mas nenhuma tela as mostrava nem a rota deixava apagá-las.

## 2. Decisões do usuário (todas as recomendadas)

| | Decisão |
|---|---|
| D1a | Histórico em **linhas próprias** na tabela que já existe (`jirainsight_config`), uma por pessoa e dia, 180 dias; as 300 antigas de `cfg.auditoria` continuam visíveis como "Anteriores". Sem migração de banco. |
| D2a | Lembrete de planejar o dia com **padrão do time 09:30**; cada pessoa muda a própria hora (07:00–12:00, de 30 em 30 min) ou desliga. |
| D3a | O gestor vê **só a contagem** no cartão diário do Teams do dia seguinte ("🔔 Lembrete de planejar: enviado a N pessoa(s); M planejaram depois."), nunca nomes. |
| D4a | Resumo semanal do ⏳ no **último dia útil da semana, a partir das 16:30**, por mensagem direta e push, **sem IA**; cada pessoa pode desligar. |

Premissas avisadas ao usuário: os lembretes nascem **desligados** para o time; ler o histórico passa a **exigir identidade**; no R299, mover **nunca soma**
sobre um dia em que o destino já tem horas e apagar guarda cópia numa lixeira no servidor (sem tela de restaurar).

## 3. Formatos (v1)

Todas as linhas moram em `jirainsight_config` — **nunca na `cfg`**, que desce inteira para o navegador de todo o time.

- **`acoes_<AAAA-MM-DD>_<accountId>`** = `{ v:1, dia, a, nome, n, corte?, ev:[ { i, q, acao, t?, de?, para?, motivo?, ok } ] }`
  - `i` = id do evento gerado no navegador (8–16 de `[A-Za-z0-9]`): reenviar o mesmo evento não duplica.
  - `q` = ISO do evento; aceito de agora − 7 dias a agora + 5 min (fora disso vale `agora`). `acao` ≤ 40, `t` ≤ 30, `de`/`para` ≤ 120, `motivo` ≤ 200.
  - `n` = total de eventos do dia (continua contando depois do teto); `ev` guarda no máximo **400** (os mais novos, `corte:true`).
  - `a` e `nome` vêm da **identidade conferida no servidor**, nunca do corpo do pedido.
  - Retenção **180 dias** (poda uma vez por instância quente, sem segurar a resposta).
- **`cfg.lembretes`** = `{ plano:{ativo,hora}, resumo:{ativo,hora}, por, em }` — chave de **papel** (`CHAVES_PAPEL` do `api/config.js`: só gestor/admin
  mudam). Ausente = tudo desligado. O leitor `lembCfg` nunca cria a chave.
- **`lemb_<accountId>`** = `{ v:1, plano:{ on, hora }, resumo:{ on }, em }` — preferências da pessoa; só ela grava (rota `?lemb=1`). Ausente = ligado e
  na hora do time.
- **`lbdia_<AAAA-MM-DD>`** = `{ v:1, dia, plano:{ [accountId]:{ em, n, ok } }, resumo?:{ sem, p:{ [accountId]:{ em, n, ok, h?, nota? } } } }` — só o
  servidor grava; 60 linhas, poda das mais antigas. `n` = quantas vezes aquele pedido reivindicou o envio; `ok:null` = reivindicado e sem resultado;
  `ok:false` = falhou (tenta de novo enquanto `n < 2`).
- **`pcrx_<contrato>`** = `{ v:1, ops:[ { em, por, f, p, cel:{ "<f>|<p>|<dia>": célula } } ] }` — a lixeira dos órfãos apagados (até 30 operações por
  contrato; sem tela de restaurar).

### Regra de ouro dos lembretes

**A marca vem ANTES do envio** (como a trava das reuniões). Dois tiques ao mesmo tempo (cron + disparo manual) disputam a mesma linha por escrita
condicional ao `updated_at`; quem perde sai com a lista vazia. O pior caso é um lembrete **perdido** (a função morreu entre marcar e enviar), nunca um
lembrete em dobro. Lembrete novo = **uma linha em `LEMB_TIPOS` + uma fase no cron**.

## 4. Rotas e cron

Sem função serverless nova (o limite é 12).

| Rota | Quem | O que faz |
|---|---|---|
| `POST /api/config?acoes=1 {evs:[≤ 50]}` | qualquer identificado | grava os eventos do dia (INSERT ou PATCH condicional, 3 tentativas); `{ok, gravadas, dias}` |
| `GET /api/config?acoes=1&de=&ate=[&a=]` | qualquer identificado | eventos do período (padrão 7 dias, máx. 92; teto de 2000 eventos, `truncado`) |
| `GET /api/config?acoes=1&conta=1&de=&ate=` | qualquer identificado | contagem por pessoa (máx. 180 dias) — o 🏆 Ranking usa |
| `GET /api/config?lemb=1` | qualquer identificado | `{prefs, time, tipos, canais}` |
| `POST /api/config?lemb=1 {acao:'prefs', prefs}` | a própria pessoa | grava só a PRÓPRIA linha; hora fora da lista = 400 |
| `POST /api/config?lemb=1 {acao:'testar', qual}` | a própria pessoa | manda o exemplo só a quem pede; 1 por minuto |
| `POST /api/config?parc=1 {acao:'orfas', contrato}` | gestor, admin, negócio | lista as horas órfãs do contrato |
| `POST ?parc=1 {acao:'orfas-mover'\|'orfas-apagar', contrato, de, para?, n, dry?}` | idem | `dry:true` = prévia ("N vão · M ficam"); `n` = quantas células a pessoa viu (mudou = 409); ciclo apurado só gestor/admin |
| `POST /api/teams?tipo=lembretes&qual=plano\|resumo[&dry=1][&confirmar=1][&agora=HH:MM]` | `CRON_SECRET` | a mesma rodada do cron, na hora; sem `dry` marca e envia |

Identidade de `?acoes` e `?lemb` é a porta `identidade(req, corpo)` **sem `exigeToken`**: o envio do histórico roda em segundo plano e não pode abrir o
pedido de token do Jira. `Cache-Control: no-store` sempre; banco fora = 502.

**Fases do `?cron=1` (`api/teams.js`):**
- `lembretes` — depois do teste de dia útil e **antes** do ranking; só entre **06:30 e 14:30**, só se o time ligou, pula com o tique já gasto.
- `resumoPessoal` — depois do relatório de sexta; pula com `pesado`. Cursor `teams_estado.ultimoResumoPessoal` = a segunda da semana; só avança quando
  restam 0 e não houve falha; na segunda de manhã (antes das 12:00) recupera a semana anterior que não fechou.
- O cartão diário do ranking (`blocosDisciplina`) ganhou a linha da contagem do lembrete.

## 5. Quem recebe

**Lembrete de planejar (`lembPlanoAlvos`)** — tudo exigido: dia útil; o time ligou; a pessoa está no público do dia (ativa, sem ocultar, sem ausência,
meta > 0) e dentro da vigência; ela não desligou; `hora própria (ou a do time) ≤ agora < hora + 150 min`; ainda não concluiu o 🌅 Planejar o dia no 📆
Hoje; sem marca do dia (ou marca que falhou com `n < 2`).

**Resumo semanal (`lembResumoJanela`)** — último dia útil da semana (quinta se a sexta for feriado) a partir da hora do time; a pessoa não desligou e
tem meta na semana (`metaSeg > 0`); a semana igual ao cursor nunca volta. Grupos de 5 pessoas (marca → envio → confirma), orçamento de 45 s por tique:
quem não foi marcado fica para o tique seguinte.

## 6. Textos das mensagens

**Lembrete de planejar** (`lembPlanoMsg`) — título `🌅 Planeje o seu dia`; texto no Teams:

> Bom dia, {Nome}! Você ainda não planejou o dia de hoje no 📆 Hoje. Leva 2 minutos: escolha o que vai fazer e o foco do dia.
>
> [Planejar agora]({painel}/?v=hoje)
>
> _Para mudar o horário ou desligar: ⚙️ Central de configurações › ⏰ Meus lembretes._

Quando a pessoa já começou a lista: "Você começou a lista de hoje, mas ainda não concluiu o 🌅 Planejar o dia. Leva 2 minutos: escolha o que vai fazer
e o foco do dia." Push: título `🌅 Planeje o seu dia`, corpo "Você ainda não planejou o dia de hoje." (ou "Você ainda não concluiu o planejamento de
hoje."), `url:'/?v=hoje'`, sem link, e-mail nem R$.

**Resumo semanal** (`mtpResumoMsg`) — título `⏳ Sua semana — DD/MM a DD/MM`; texto no Teams:

> {Nome}, a sua semana:
>
> **Horas:** {Xh} de {Meta} ({pct}%) · {dias com apontamento} de {dias úteis} dias com apontamento
>
> **Onde foi o tempo:** {PROJ} {Xh} ({pct}%) · … *(até 3 projetos)*
>
> **Qualidade dos registros:** {nota}/100 (semana passada: {nota anterior})
>
> **Para melhorar:** {até 2 dicas}
>
> [Ver o ⏳ Meu tempo]({painel}/?v=meutempo)
>
> _Para desligar este resumo: ⚙️ Central de configurações › ⏰ Meus lembretes._

Semana sem apontamento: "{Nome}, nenhum apontamento nesta semana (meta: {Meta})." Push: título `⏳ Sua semana`, corpo "{Xh} de {Meta} · qualidade dos
registros {nota}/100" (ou "Nenhum apontamento nesta semana (meta: {Meta})."), `url:'/?v=meutempo'`.

**Cartão diário do Teams (dia seguinte)** — acrescenta à linha dos indicadores de planejamento:
`🔔 Lembrete de planejar: enviado a N pessoa(s); M planejaram depois.` (só a contagem, nunca nomes).

## 7. Telas

- **🗒 Histórico de ações** (⚙️ Central › `#cf-abrir-log`, `public/js/15-alertas.js`): modal com 7/30/90 dias (`[data-la-per]`), filtros por pessoa
  (`#la-pessoa`), ação (`#la-acao`) e ticket (`#la-busca`); mostra "enviando…" para o que ainda está na fila local; as 300 do formato antigo em
  **Anteriores** (`#la-legado`). Sem identidade, a tela pede para se identificar. `logAcao` põe o evento numa fila (memória + `localStorage`) e sobe em
  lotes de 50 (debounce 1,5 s; nova tentativa em 60 s; `keepalive` ao esconder a aba).
- **🏆 Ranking** conta as ações do período pelo servidor (`rkAcoesGarante`, TTL 5 min), mais o legado e as pendentes da fila.
- **⏰ Meus lembretes** (`#lmb-card`, `public/js/31c-lembretes.js`) na ⚙️ Central: liga/desliga cada tipo, hora do lembrete de planejar, 🧪 exemplo.
  **⏰ Lembretes do time** (`#lmb-time`) para gestor/admin; os demais veem só leitura. Novo tipo de push `lembretes`.
- **🧹 Órfãos** (`[data-ptg-orfas]` e o selo "fora da equipe", `public/js/16k-parcerias-orfas.js`) na 🗓 Alocação e timesheet: modal `#pto` com ↪ Mover
  (projeto + pessoa alocados; prévia do servidor) e 🗑 Apagar (caixa "entendi"). A apuração do ciclo não muda sozinha: o modal avisa para reapurar.
- **⏳ Meu tempo**: a nota de qualidade passou a contar as horas sem épico (ex.: 78% das horas sem épico → de 100 vira 89).

## 8. Limites e constantes

`ACOES_MAX_DIA` 400 · `ACOES_DIAS` 180 · `ACOES_MAX_PEDIDO` 50 · `ACOES_LE_DIAS` 92 · `ACOES_LE_MAX` 2000 · fila local 200 · `LEMB_JANELA_MIN` 150 ·
`LEMB_TENTATIVAS` 2 · `LEMB_ORCAMENTO_MS` 20000 · `LEMB_DIAS_MAX` 60 · resumo: lote 5, orçamento 45 s · faixa do cron dos lembretes 06:30–14:30 ·
`PARC_ORFAS_OPS` 30 · `PARC_ORFAS_CELS` 2000 · `PARC_ORFAS_MAX_OP` 6000.

## 9. Regras que ficam

1. **`salvaCfg()` só sobe quando a cfg mudou** — guarda `cfgIgual(cfg,_cfgBase)` no `salvaCfgRemota` (`01-nucleo.js`).
2. **Histórico = `logAcao`, nunca `cfg.auditoria`** (o campo só existe como leitura do legado).
3. **Lembrete novo = linha em `LEMB_TIPOS` + fase; a marca vem antes do envio.**
4. **Nota do ⏳ = `mtpQualidade` nos dois lados** (`09b-meu-tempo.js` e `api/_lib/meuTempo.js`); o gate `scripts/check-meutempo-paridade.mjs`
   (em `npm run check`) prende os dois.

## 10. O que não foi verificado em produção

- A **projeção JSON do PostgREST** (`select=n:data->n`) usada para contar sem baixar os eventos; há queda para `select=data`.
- O **atraso do cron do GitHub**: por isso o lembrete tem janela de 150 minutos depois da hora da pessoa, e não um instante.
- O **webhook de DM do Teams** (`TEAMS_DM_WEBHOOK_URL`): o código foi testado contra um falso.

## 10b. Limites conhecidos

- **Resumo semanal em time muito grande:** a leitura das horas do time na semana (uma chamada ao Clockwork) pode passar de ~25 s; nesse caso NENHUM grupo é enviado
  naquele tique e a leitura se repete a cada tique até caber. Desdobramento: **R332** (ler por pessoa/em lotes ou guardar a leitura entre tiques).
- **Ausente no dia do envio:** quem está ausente no dia em que o resumo sai fica sem o resumo daquela semana — de propósito (a regra de dia útil/ausência vale para
  todos os lembretes), não é defeito.

## 10c. Revisão independente (mesmo dia, 9 achados corrigidos)

(1) cada evento do histórico guarda `a` = accountId de quem fez; o envio só leva os da identidade atual (os de outra pessoa esperam na fila), ação sem identidade não entra,
a fila descarta eventos com mais de 7 dias e o ranking/modal só mostram os pendentes meus; o `a` nunca vai no corpo do POST · (2) o `localStorage` da fila é gravado
unindo por `i` com o que outra aba gravou (menos os confirmados por esta) · (3) o histórico do órfão é registrado ANTES de conferir se o modal ainda está aberto e,
num conflito 3× depois de meses já gravados, a rota devolve `parcial:{movidas|apagadas,h,meses}` e a tela diz "Parte foi feita: N células; tente de novo para o resto" ·
(4) `orfas-mover/apagar` sem `dry` exigem `n` inteiro ≥ 0 (antes `n:null` pulava a conferência) · (5) o lembrete conta como entregue se o Teams chegou OU o push chegou
a ao menos uma inscrição (`pushEnviaPara` ganhou `okIds`, só quando alguém recebeu) · (6) a recusa do servidor à chave `lembretes` desfaz `cfg.lembretes`, tira a
sujeira e avisa "O servidor recusou: só gestor/admin muda os lembretes do time" · (7) preferência que falha desfaz SÓ o campo dela · (8) `acoesConta` pagina
(`order=id` + `offset`, até 10 páginas por mês) e devolve `truncado:true` ao bater no teto — o ranking mostra "⚠ contagem parcial" · (9) a recuperação de segunda do resumo só
vale com resumo anterior (cursor não vazio) e o limite de 2 tentativas vale para a semana inteira (a marca da sexta continua a contagem).

## 11. [Manual step]s

1. Ligar os lembretes do time na ⚙️ Central (⏰ Lembretes do time) e escolher as horas — eles nascem desligados.
2. Depois do merge, rodar `/api/teams?tipo=lembretes&qual=plano&dry=1` e `&qual=resumo&dry=1` com o `CRON_SECRET` e conferir contagens e a prévia.
3. Conferir que `TEAMS_DM_WEBHOOK_URL` está na Vercel e usar o "🧪 Enviar um exemplo" do cartão ⏰ Meus lembretes.
4. Abrir o 🧹 Órfãos de cada contrato de parceria real e tratar o que aparecer.

## 12. Testes

Fora do repositório (scratchpad `r296-r210-r103/`; fixtures `fixture-base.mjs` + `roda.sh`, `servidor-acoes.mjs`, `servidor-lemb.mjs`,
`servidor-orfas.mjs` + `orfas-roda.sh`, `sb-falso.mjs`):

| Teste | Tipo | Casos | Falham no código anterior |
|---|---|---|---|
| `acoes-servidor-test` | `node --test` | 35 | 32 + 3 da revisão |
| `acoes-tela-test` | Playwright | 67 asserções | 51 + 10 da revisão |
| `lemb-servidor-test` | `node --test` | 62 | 57 + 5 da revisão |
| `lemb-tela-test` | Playwright | 106 (+7 da revisão falham antes) | o código anterior aborta no 1º elemento ausente |
| `resumo-servidor-test` | `node --test` | 35 | 32 + 3 da revisão |
| `meutempo-invar-test` | node | 18 | 12 |
| `orfas-servidor-test` | `node --test` | 57 | 49 + 3 da revisão |
| `orfas-tela-test` | Playwright | 64 | 17 falham + blocos abortados; +3 da revisão |
| `scripts/check-meutempo-paridade.mjs` | gate no `npm run check` | 13 conjuntos | 2 mutações reprovadas de propósito |

## 13. Fica de fora (roadmap)

R327 (tirar `cfg.auditoria` da config de vez e o servidor recusar cliente que ainda grava nela) · R328 (histórico: exportar, filtrar por projeto e contar
o ranking além de 180 dias) · R329 (resumo semanal com parágrafo de IA e tendência de 4 semanas) · R330 (o gestor ver os nomes dos lembrados na 🧭 — só se o
usuário quiser; ele escolheu só a contagem) · R331 (♻ restaurar da lixeira dos órfãos, liga ao R300). Reescritos: R004, R018, R021, R213, R209, R211,
R300 e R301.

**Risco:** uma aba aberta com o JS anterior ainda empilha em `cfg.auditoria` até recarregar (R327).

Jira: R296 = JI-801 · R210 = JI-491 · R103 = JI-368 · R299 = JI-788. Notion: TI-14-015, TI-14-016, TI-14-025, TI-14-012, TI-14-028 e TI-14-030.
