# Correções de 2026-12-12 — 📆 Hoje (#261) e 🚧 Bloqueios (#244)

Duas correções de issues do GitHub abertos pelo 🐞 Reportar. Plano em `issues-plano/plano-fable.md` (scratchpad); decisões D1–D4 do usuário, todas as recomendadas.

## 1. 📆 Hoje: o selo "🌅 planejado" / "🌙 fechado" às vezes sumia (GitHub #261, JI-911)

Reportado por **Julian Cidade**. Não foi reproduzido no Edge real; as quatro corridas abaixo são reais no código e foram reproduzidas na fixture.

**Causas (`public/js/24b-hoje.js`)**
- **C1** — uma leitura forçada (voltar à aba, ↻) que chegava depois da gravação trocava o dia já gravado pela cópia velha, e o selo sumia.
- **C2** — o ritual (🌅/🌙) gravava num objeto órfão depois de um `await` (o dia em memória tinha sido trocado no meio).
- **C3** — uma gravação enfileirada depois de um conflito devolvia sucesso falso ("Dia fechado" com o servidor ainda aberto).
- **C4** — identidade vazia por instantes (`localStorage` relido) zerava o dia em memória.

**Decisões:** D3 = o ritual reaplica a mudança sobre a versão mais nova do servidor (1 tentativa) e só avisa se não gravar; D4 = mexer num dia fechado reabre o dia, com aviso na hora.

**O que mudou**
- Geração por dia: `hjToca(d)` marca cada mexida; `hjPodeTrocar(x, g0, srv)` e `hjRevMaisVelha(srv, loc)` impedem que leitura mais velha ou de geração anterior troque o dia. Leitura forçada nunca troca dia mais novo.
- `hjSalvarCom(...)`: caminho único de gravação do ritual — relê, aplica a mudança, grava, confere; no conflito reaplica uma vez (D3).
- `hjZera()` só ao sair ou trocar de pessoa (gancho `idTrocou` em `13-apontar.js`); identidade vazia por instantes não zera. `hjRetoma()` retoma a edição pendente.
- `hjReabre(dia, d, semAviso)`: mexer em dia fechado reabre com toast (D4).
- Servidor **não mudou** (`planejamentoDia`, `plan1`/`fech1`, formato `dia_<acc>_<data>`).

**Testes** (scratchpad `issues-plano/`): `hoje-selo-test` 37 asserções (15 falham na `main`); `dia-servidor-test` 3 (`node --test`; passa igual na `main` e na branch — prova de que o servidor não mudou).

## 2. 🚧 Bloqueio registrado não aparecia na lista (GitHub #244, JI-660)

Reportado por **Jéssica Cavalheiro**. O bloqueio do CCDV-2 não aparecia na 🚧.

**Diagnóstico (histórico do Jira do CCDV-2):** 11/08 "Proposta de Solução → Feito"; 19/11 etiquetas `bloqueio`/`bloqueio-aberto` e Flagged → Impediment; 02/12 "Feito → Em atendimento"; 08/12 `bloqueio-aberto` sai e o flag é limpo. O ticket esteve em "Feito" (categoria Done) de 11/08 a 02/12 e a lista excluía tickets concluídos (`statusCategory != Done`). Também existia sumiço silencioso de ticket com a etiqueta cujo comentário o painel não lê (nota interna invisível à conta de serviço, comentário apagado, erro de leitura).

**Decisões:** D1 = ticket concluído com bloqueio aberto aparece, com selo, o lembrete/escalonamento valem e o registro avisa antes de gravar; D2 = nunca some — linha "🏷 bloqueio registrado que não consegui ler" + 🔄 Conferir com o meu acesso; sem espelho agora (R360).

**O que mudou** (`api/_lib/bloqueios.js`, `api/transicao.js`, `public/js/20d-bloqueios.js`, `app.css`)
- A etiqueta vale em qualquer status; só o flag SEM etiqueta segue restrito a ticket aberto.
- Contrato novo da lista (só acrescenta; `meta.v` segue 1): `meta.formato:2`, `meta.concluidos`, `meta.ilegiveis`; por item `concluido` (statusCategory done) e `ilegivel:'sem-evento'|'erro'`. Item ilegível vem com `bloqueios` vazio e nunca gera lembrete nem escalonamento. Toda escrita devolve `concluido`.
- Ação nova `conferir` (`POST /api/transicao {bloqueio:{acao:'conferir'}, issue}`, token da PESSOA): relê ticket e comentários com o acesso de quem clica e reconcilia etiqueta/flag; só tira etiqueta/flag quando leu ao menos um bloqueio e todos estão resolvidos; histórico truncado ou sem evento legível = não remove nada (`limpou:false`). Não comenta nem avisa; idempotente.
- Tela: selo `.bq-concl` "✔ ticket concluído" (vista, Inbox, ficha), aviso `#bq-aviso-concl` ao registrar em ticket concluído, linha `.bq-row-ileg` com `[data-bq-conferir]` (🔄), avisos do topo com as contagens. Guia da 🚧 ganhou dois passos.

**Testes:** `bloq-servidor-test` 36 asserções (28 falham na `main`); `bloq-tela-test` 40 (10 falham na `main` e 4 blocos abortam).

## Revisão independente (mesmo dia, 8 achados corrigidos)
- **📆 Hoje — identidade:** `hjRitualAplica`, `hjSalvarCom` e `hjLevaPara` guardam a pessoa do início (`acc0`) e, depois de CADA `await`, conferem `hjIdMudou(acc0)` (lê `estado.hoje.a`, nunca `hjSt()`, que zeraria e adotaria a outra pessoa); mudou = para com "A identidade mudou — nada foi gravado no dia de outra pessoa." e nunca repete a gravação; o laço de apontamentos do 🌙 interrompe antes do próximo POST e `hjSalvar` recusa pedido de outra pessoa (`o.acc`).
- **📆 Hoje — falha de rede sem conflito:** escolhida a **restauração**. `hjSalvarCom` guarda uma cópia do dia antes da mutação e, se não gravou e ninguém trocou o objeto, volta a ela — o selo 🌅/🌙 e o "salvo" só existem se gravou, e a mensagem "confira e feche de novo" passa a ser verdadeira. Não se escolheu marcar `sujo` porque a memória diria "fechado" sobre algo não gravado. Para não duplicar o que já foi para amanhã, `hjLevaPara` ficou idempotente (item já no destino — mesma chave, ou sem chave mesmo texto e projeto vindo de "ontem" — não entra de novo).
- **📆 Hoje — levar para amanhã:** `hjLevaPara` grava o destino por `hjSalvarCom` (confere os itens pela cópia que o servidor devolveu, reaplica uma vez no conflito); só então a origem marca `movido`. `hjZera` cancela os timers de `_salvaT`.
- **🚧 conferir:** sem evento legível não mexe no `bloq_idx` (o ticket só do índice não some) e a resposta segue `ilegivel:'sem-evento'`; ticket só do índice (sem etiqueta) vem como ilegível também com o flag; a ficha 🔍 recebe `bloqFlag`/`bloqIdx` e oferece o 🔄 como faz para a etiqueta. A tela não remove o item quando o 🔄 não leu nada e não limpou, diz o que o Jira recusou (etiqueta/sinalizador, sem permissão) em vez de "não consegui ler", não promete "lista corrigida" para bloqueio em nota interna, e o aviso do topo conta **tickets** ("N ticket(s) concluído(s) com bloqueio aberto").
- **Testes:** `revisao-is-test` 21 asserções (16 falham no commit anterior) e `revisao-is-servidor-test` 3 (todos falham antes).
- **Limite conhecido (não corrigido):** o 🔄 que lê só um bloqueio antigo já resolvido e não enxerga um novo em nota interna ainda pode limpar a etiqueta/sinalizador.

## Não verificado
- O Edge real (o #261 só foi reproduzido na fixture) — pedir a Julian e Jéssica que confirmem nos issues depois do deploy.
- Se a conta de serviço do Jira lê nota interna do JSM (decide o R360).

## Riscos
- Tickets concluídos antigos que ficaram com a etiqueta `bloqueio-aberto` **reaparecem** na lista e escalam uma vez — rodar `POST /api/teams?tipo=bloqueios&dry=1` (com o `CRON_SECRET`) depois do merge e limpar com 🔄 Conferir o que for resto.
- Aba aberta com o JS anterior segue com as corridas do 📆 Hoje e sem o selo ✔ até recarregar.
- Sem o espelho (R360), bloqueio em nota interna que a conta de serviço não lê fica sem lembrete/escalonamento até alguém clicar 🔄.

## [Manual step]s previstos
1. Conferir se a conta de serviço lê nota interna no JSM (registrar um 🔵 Ciência num ticket de teste do CCDV e abrir 📥 Inbox › 🚧 › 👥 Time; se aparecer "não consegui ler", dar à conta de serviço o papel Service Desk Team no projeto) e anotar o resultado no R360.
2. Depois do merge, rodar `?tipo=bloqueios&dry=1` e conferir as contagens.
3. Pedir a Julian Cidade e a Jéssica Cavalheiro que confirmem nos issues #261 e #244.

## Roadmap
R245 reescrito; novos R360 (espelho do bloqueio em nota interna) e R361 (📆 Hoje: mescla item a item e histórico do dia); R246–R250 e R209–R213 relidos, sem mudança.
