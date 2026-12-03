# 🛠️ AMS do parceiro — pré-apuração pelos chamados do Jira (2026-12-03, R108)

## O pedido

> Os chamados de AMS das consultorias (ex.: "Cast > Axia | INC…" no projeto DCP) já têm as horas apontadas no Jira antes de a planilha do
> parceiro chegar. Avaliar uma **pré-apuração do AMS pelos worklogs desses tickets**, substituída pela **apuração oficial** quando a planilha
> for importada.

O item estava no roadmap como R108 e foi planejado em quatro decisões, todas na opção recomendada (D1a, D2a, D3a, D4a — abaixo).

## O que existia e o que faltava

| Fato | Onde |
| --- | --- |
| A frente 🛠️ AMS (`tipo:'ams'`) prevê pela **estimativa mensal** `f.estMes`, rateada por dia útil | `pcFrJanelaAms`, `pcFrPrevistoAuto` (16b) |
| O que vai para a nota de cada ciclo × frente sai de UMA função: apuração fechada > parcial + previsto do resto > previsto | `pcFrPeriodo` (16b) |
| A apuração só nascia de três lugares: modal ✔ apurar, 📥 planilha do parceiro e ✔ Apurar pelo timesheet | 16b, 16e, 16i |
| O realizado da grade exige pessoa **alocada** na frente; a frente AMS não tem ninguém alocado | 16h, `api/_lib/parcerias.js` |
| O Jira era só dica ▫ na grade, casada pelo **projeto inteiro** | `ptgCarregaJira` (16i) |
| Ciclo fechado sem apuração = ⚠ e a nota sairia pela estimativa | `pcPlanejamentoFrentes` |

Antes da planilha, as horas já apontadas nos chamados do DCP não apareciam em lugar nenhum da 🤝.

### A realidade do Jira (projeto DCP "DAMS | Consultorias Parceiras", 16 chamados)

Só **5 de 16** seguem "Cast > Axia | INC0…". Há RITM sem prefixo (DCP-14, 14h30), números de 6 dígitos de outro sistema (DCP-3/4/16), uma
reunião (DCP-1), um cancelado e um bloco não faturável (DCP-9 "Gestão" + subtarefas). Nenhum chamado usa etiqueta, componente ou Organização.
**Um filtro só por prefixo perderia horas reais** — o desenho precisa de regra + revisão ticket a ticket, com a decisão lembrada, e mostrar o
que "não casou com nenhuma frente".

## Decisões do usuário

| | Pergunta | Escolha |
| --- | --- | --- |
| **D1** | Como o app sabe quais chamados são de cada frente AMS? | **(a) regra por texto no título + revisão ticket a ticket**, lembrada. O que casa entra sozinho; o resto do projeto do Jira vai para "❓ sem regra" para **incluir** ou **ignorar**. |
| **D2** | O que a pré-apuração faz com o número? | **(a) botão "Gravar como pré-apuração"**: o número substitui a estimativa na previsão do ciclo, nas 🧾 próximas notas, no 💰 caixa e na comparação do Odoo, sempre marcado **◇ pré** (nunca "apurado"). |
| **D3** | Quais horas contam? | **(a) as faturáveis dos chamados da frente, de quem apontou**, por pessoa e por chamado; tipo não faturável (e subtarefa de ticket não faturável) fica fora e o total deixado de fora é dito; subtarefa soma no chamado principal. |
| **D4** | Quando a apuração oficial chega? | **(a) a oficial substitui sempre a pré** e a tela mostra a diferença Jira × oficial; a pré nunca sobrescreve uma oficial; ciclo em andamento = pré **parcial** até hoje + estimativa do resto. |

## Como usar

1. 🤝 Parceiros → abra o contrato → 🗂 Projetos. Na frente **🛠️ AMS sob demanda**, em ⚙️ Dados do projeto, confirme o projeto do Jira (ex.: `DCP`) e
   preencha **Reconhecer no Jira** com trechos do título separados por `;` (ex.: `Cast > Axia; INC0`). Texto sem acento e sem diferença de caixa.
2. Toque em **🛠️ Pré-apurar pelo Jira** (no cartão da frente, na linha do ciclo da tabela "🧾 Previsão e apuração por ciclo" ou, na 🗓 grade, na faixa
   do ciclo). O modal lê o Jira **só ao abrir** (`/api/tempo` do ciclo) e mostra: ✅ o que entra (chamado, pessoas, horas, "por termo" ou
   "incluído à mão"), ❓ o que ficou sem regra, ⚠ conflitos (casou em duas frentes), 🚫 ignorados e o que é não faturável.
3. Decida: **incluir** (o RITM sem prefixo) ou **ignorar** (a reunião). Mexer nos termos reaplica a regra na hora. Nada grava até aqui.
4. **✔ Gravar como pré-apuração (Xh)** grava a pré e as escolhas numa só gravação da config. Ou **Salvar só as escolhas** (regra e exceções, sem horas).
5. A previsão do ciclo, as notas, o caixa e o Odoo passam a usar o número, marcado **◇ pré**; a tabela por ciclo avisa "N ciclo(s) fechado(s) só com
   pré-apuração — falta a planilha oficial".
6. Quando a planilha oficial chega (📥 importar, ✔ apurar digitando ou ✔ Apurar pelo timesheet), ela **substitui a pré**. O modal mostra a diferença
   Jira × oficial e deixa de oferecer o gravar. Para voltar atrás, ✔ apurar com o campo vazio apaga a oficial e a pré pode ser regravada.
7. **Ciclo em andamento**: a pré grava `parcial` até hoje; a célula do ciclo é a pré + a estimativa do resto.

## Modelo de dados (dentro do contrato na `cfg`; nenhum worklog na cfg)

- **Regra da frente** (só `tipo:'ams'`): `f.jira = { termos:'Cast > Axia; INC0', tk:{ 'DCP-14':1, 'DCP-1':0 } }`. `tk` guarda **só as exceções decididas à mão**
  (`1` = entra nesta frente, `0` = ignorado nesta frente), como mapa — a mescla de três vias da config trabalha campo a campo. Teto `PC_PRE_TK_MAX=300`
  chaves por frente. Os leitores não criam `f.jira`; só os setters (`pcPreTermosSet`, `pcPreTkSet`) criam e quem chama faz `salvaCfg()`. `pcCopia` leva os
  termos e **não** leva as exceções.
- **A pré gravada** é a mesma estrutura das apurações: `c.apur[ym][fid] = { h, fonte:'jira', pre:true, n, em, por, ks[, parcial:true, ate] }` (`ks` = os chamados principais usados, ordenados, teto 300 — é o que deixa avisar quando um chamado muda de frente; pré antiga sem `ks` nunca avisa). Por isso
  a nota, o Odoo e o caixa (que leem a cfg de forma síncrona) não mudam de conta.
- **Leitura**: só em memória (`estado.parcerias.pre`, TTL de 5 min por ciclo); nada de worklog vai para a cfg.

## Funções

- **`16h-parcerias-modelo.js` (puro, sem DOM nem rede):** `pcPreNorm`, `pcPreRegra`/`pcPreRegraCom`, `pcPreCasa`, `pcPreFrentesDoProjeto`, `pcPreDonoDe`/`pcPreDonoLista`
  (quem é o dono de cada chamado — a mesma classificação da dica ▫ da grade), **`pcPreCalc(c, f, per, tempo, o)` (fonte ÚNICA do cálculo)**, `pcPreGrava`
  (não chama `salvaCfg`), `pcApurOficial`, `pcPreTermosSet`, `pcPreTkSet`, `pcPreLimpaJira`.
- **`16j-parcerias-pre.js` (tela, prefixo `ppa`):** `ppaAbre(cid, fid, ym)`, `ppaCarrega`, `ppaCalc`, `ppaPinta`, `ppaGravar`, `ppaSalvaEscolhas`, `ppaLimpa`; estado `_ppa`
  zerado ao fechar; todo redesenho depois de `await` confere `ppaAberto()`.
- **Ganchos:** `pcFrPeriodo` devolve `pre`; `pcPlanejamentoFrentes` devolve `nPre`/`soPre`; `pcGradeCalc` leva `pre` em `ciclos[].porFrente`; `pcGradeValida` e
  `parcApurFechada` (servidor) ignoram a pré; `pcImpMescla` troca a pré (`acao:'troca-pre'`); o modal ✔ apurar mostra a pré como placeholder e digitar o mesmo número
  grava a oficial; `ptgApurar` troca a pré sem travar; 16c marca o item `◇ pré` e muda a descrição ("pré-apuradas pelo Jira"); 16f marca a linha do caixa.
- **Servidor:** `api/tempo.js` passou a devolver `meta.truncado` (uma linha); nada mais mudou e não há função serverless nova.

## Invariantes (testados)

- **I1** contrato sem nenhuma `pre` em `c.apur` e sem `f.jira`: `pcPlanejamento`, `pcGradeCalc`, itens do Odoo e caixa são **idênticos por JSON** aos da versão anterior
  (fora os campos aditivos `pre`/`nPre`/`soPre`). Prova visual: pixel-diff 0 da 🗓 grade e da 🤝 num contrato só com alocação.
- **I2** a pré nunca sobrescreve a oficial (`pcPreGrava` → `motivo:'oficial'`).
- **I3** a oficial sempre vence: planilha (parcial ou completa), ✔ apurar (mesmo digitando o MESMO número) e ✔ timesheet substituem a pré.
- **I4** pré completa **não** trava o realizado de quem não é gestor (tela e servidor); a oficial continua travando.
- **I5** ciclo em andamento grava `{parcial:true, ate:hoje}` e `pcFrPeriodo` soma a estimativa do resto.
- **I7** (revisão) só disputam o chamado as frentes **vigentes** no recorte do ciclo (`pcPreVigente`: contrato que já acabou, que só começa depois ou frente com `f.de` depois do recorte ficam de fora) — o contrato renovado (⧉) não entra em conflito com o antigo; a frente que a tela mostra sempre entra; em conflito entre contratos diferentes o nome leva o código do contrato (`PC-009 · AMS Axia`).
- **I8** (revisão) na mescla de três vias, pré × oficial nunca vira híbrido: `pcApurMesclaGuarda(local, remoto, mesclado, base)` (chamada em `cfgAdotaRemoto` com a base da mescla) devolve a entrada oficial inteira — a não ser que a oficial seja a da base sem mudança e o outro lado tenha gravado a pré (quem gravou tirou a oficial de propósito com ↺: vale a pré inteira); duas pré ou ausência seguem a mescla normal.
- **I6** `Σ chamados.h == h` e `Σ pessoas.h == h`; um chamado nunca conta em duas frentes (o conflito não soma em nenhuma até alguém decidir).

## Leitura e permissões

- `GET /api/tempo?desde=<ini>&ate=<fim>` — a MESMA URL que a 🗓 grade usa para aquele ciclo (divide o cache do servidor). `nocache=1` só no ↻ do modal e enquanto
  `tkNocacheHoras()` for verdadeiro. Resposta que não é `custom` (o servidor cai em silêncio nos 7 dias) vira "fora da leitura", nunca um número.
- **Nada é lido ao desenhar a 🤝** — só ao abrir o modal (a grade já lia). Falha de leitura mostra o erro com ↻ e nunca grava.
- Ver = todo mundo; gravar regra/pré = `pcPodeEditar()` (sem identidade, o modal explica e continua depois de identificar). Nenhum R$ aparece no modal.
- Sem vista nova: NAVCAT, ABAS, menus e `AJUDA_MAPA` não mudam; `GUIAS.parcerias` e `GUIAS.parctime` ganharam passo.

## Testes (scratchpad `r108-plano/`, fora do repositório)

| Arquivo | Tipo | Casos | Falham no código anterior |
| --- | --- | --- | --- |
| `r108-modelo-test.mjs` | node + vm | 129 | blocos A–D e F (as funções não existem; o bloco E, invariância por JSON em 6 contratos, passa nos dois) |
| `r108-servidor-test.mjs` | `node --test` | 8 | I4 e `meta.truncado` |
| `r108-tela-test.mjs` | Playwright (`servidor-r108.mjs` + `dcp-fixture.mjs`) | 97 | quase todos (não existe botão nem modal) |
| `r108-grade-test.mjs` | Playwright | 72 | botão da grade, dica ▫ filtrada, marcas do Odoo e do caixa, apuração por não gestor sobre a pré |
| `r108-e2e-test.mjs` | Playwright, 2 pessoas | 75 | o aceite inteiro — 10 passos |
| `r108-revisao-test.mjs` | Playwright | 36 | 24 (um grupo por achado da revisão de código: contrato renovado, notas, identidade, mescla, ↻, rascunho, ◇ × apurado, `ks`) |

O aceite (`r108-e2e-test`): 1 cadastrar termos → 2 pré-apurar o ciclo fechado (incluir o RITM, ignorar a reunião, gravar) → 3 🧾 por ciclo, próximas notas e 💰 caixa
(24,67 h × R$ 200 no lugar da estimativa) → 4 Odoo com a marca e o aviso → 5 reabrir no ciclo seguinte, por outra pessoa: o RITM entra sozinho e a reunião segue
ignorada → 6 📥 planilha oficial, parcial e depois completa → 7 gravar a pré de novo é recusado (tela, função e servidor) → 8 ↺ tirar a oficial no ✔ apurar e regravar a
pré → 9 duas sessões (mescla de três vias: a pré de uma e outro campo da outra sobrevivem) → 10 o fluxo do passo 2 por toque a 390 px.
Regressão: `parc-modelo` 148, `parc-servidor` 45, `parc-cadastro` 116, `parc-fontes` 75, `parc-digitado` 10, `ipad-negocio` 379, `contratos-manut` 122, `menus` 186.

## Revisão de código (2026-12-03, 8 achados)

1. contrato renovado (I7) · 2. pré nas 🧾 Próximas notas e no 🏠 Fechamento: `pcNotasPendentes` leva `nPre`/`soPre` e as duas listas mostram o chip `.pc-pre-marca` "◇ pré-apuração — falta a oficial" (sem pré, HTML idêntico) ·
3. o 🛠️ do cartão e da grade por ciclo abre o modal sem identidade (o `data-pc-pre` ficou antes do `if(!gestor) return`; o modal pede a identidade ao gravar) · 4. mescla (I8) ·
5. ↻ que falha com dados antigos na tela avisa ("os números são da leitura anterior") e desliga o gravar · 6. o texto digitado em "Reconhecer no Jira" é um rascunho (`_ppa.rasc`) que nenhum outro botão apaga; Gravar e Salvar só as escolhas com rascunho diferente do aplicado reaplicam, avisam e não gravam ·
7. a 🗓 grade (`ci.preH/nPre/nAp`) e o resumo do cartão (`T.pre/nPre`) separam "◇ pré" de "✔ apurado" ·
8. `ks` na pré; "Salvar só as escolhas" refaz a pré do ciclo aberto na MESMA gravação (sem chamado = apaga e diz); `pcPreSobrepoe` + `[data-ppa-sobrepoe]` avisam quando a pré de outra frente do projeto usa chamados que mudaram de frente (não bloqueia; depois de gravar com aviso o modal fica aberto).
Teste: `r108-revisao-test.mjs` (Playwright, 36 casos; 24 falham no código anterior, fd8d62f; R4e–R4f vieram da conferência do orquestrador: oficial da base sem mudança × pré gravada do outro lado = vale a pré). `r108-modelo-test` passou a esperar `ks` na pré gravada (129).

## Riscos conhecidos

- **Foto velha:** a pré é um retrato; worklog lançado depois não entra sozinho. O modal mostra "pré X · Jira agora Y" e regravar é um clique (automático = R311).
- **Aba antiga aberta** (JS anterior à entrega) não conhece `pre`: trataria a pré completa como apuração fechada (travaria o realizado de quem não é gestor) e o importador
  manteria a pré diante de um arquivo parcial. Some ao recarregar.
- **Pré na ordem do Odoo:** o número entra na comparação, mas nada é aplicado sem o "Aplicar", o item é marcado ◇ e a descrição não diz "apuradas"; item já faturado nunca muda
  (regra do servidor, intacta).
- **Fuso do dia do worklog:** usa `w.d.slice(0,10)`, como a grade; worklog perto da meia-noite na virada do ciclo pode cair no ciclo vizinho.
- **Corte do Clockwork** (`meta.truncado`): avisado no modal; um ciclo de ~1 mês dificilmente chega ao teto.
- **Botão do cartão** usa a pílula padrão do app (`rt-step`, 36 px no celular), como os vizinhos do cartão; o botão do modal e as ações (incluir, ignorar, gravar) têm ≥ 44 px.

## O que ficou de fora (de propósito)

- **R310** linhas por pessoa e dia do AMS na grade a partir do Jira (realizado sem alocação).
- **R311** pré-apuração automática no fechamento do ciclo e aviso "ciclo fechou sem planilha" (cron, sem painel aberto).
- **R312** identificar os chamados por campo do Jira (label, Organização, "Número do Chamado Cliente") e convenção de nomes do DCP; podar `f.jira.tk`.
- **R313** conferência chamado a chamado Jira × planilha do parceiro e pré-apuração de vários ciclos de uma vez.

## [Manual step]s

1. No contrato da Cast, vincular a frente AMS Axia ao projeto DCP e preencher "Reconhecer no Jira".
2. Decidir com o time a convenção de título dos chamados do DCP (parceiro > cliente | nº) — sem ela o "❓ sem regra" cresce.
3. Classificar DCP-14, DCP-16, DCP-3/4 e DCP-1 na primeira pré-apuração real.
