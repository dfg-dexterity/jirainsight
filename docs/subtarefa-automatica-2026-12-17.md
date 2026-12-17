# 🧩 Tarefa vira sub-tarefa de outra tarefa num gesto só + ✕ tirar do épico (2026-12-17)

## Pedido

Issue **#276** do GitHub (aberto pelo 🐞 Reportar na tela 📥 Inbox › 🚧 Pendências e bloqueios; ticket Jira **JI-972**), reportado por
**Diego Gozer**:

> "No Jira padrão eu não consigo atribuir uma tarefa a outra tarefa, é necessário que ela seja modificada para sub-tarefa e assim
> vinculada, preciso que esse processo seja feito de forma automática quando eu desejo fazer isso."

É o item **R157** do roadmap ("🧩 Hierarquia — tirar do épico e transformar tarefa em sub-tarefa"), que sai do array nesta entrega.

Até aqui o seletor 🧩 (painel único `aph-painel` do `public/js/13b-apontar-pai.js`, que vale no ⏱ Apontar, na 🛠 Gestão, na ficha 🔍
e no 📆 Hoje) só oferecia o nível que o Jira aceita por **edição**: tarefa/história → épico; sub-tarefa → tarefa/história. Pôr uma
tarefa debaixo de outra caía na recusa de hierarquia do `PUT /issue {fields:{parent}}` — o servidor só explicava. E não existia
"ficar sem pai".

Planejado por um modelo e executado por outro (Opus) em 3 tarefas — T1 servidor, T2 tela, T3 entrega textual. Plano no scratchpad
(`subtarefa-plano/plano-fable.md`).

## Decisões do usuário (todas as recomendadas)

- **D1a** — transformar em sub-tarefa **e** "✕ tirar do épico" (fecha o R157 inteiro). O caminho de volta (promover sub-tarefa a
  tarefa) ficou para o **R369**.
- **D2a** — projeto com mais de um tipo de sub-tarefa (ex.: COP tem "Subtarefa" 10010 e "Bug - Sub Tarefa" 11214): o app escolhe
  sozinho (Bug/defeito → o tipo de sub-tarefa com "bug"/"defeito" no nome, se existir; os demais → "Subtarefa"/"Sub-task"; senão o
  1º) e mostra a escolha na confirmação, com um seletor para trocar.
- **D3a** — a tarefa que vai virar sub-tarefa já tem sub-tarefas (o Jira proíbe sub-tarefa de sub-tarefa): bloquear e explicar,
  listando as chaves. Levar as sub-tarefas junto ficou para o **R370**.
- **D4a** — o Jira recusa o "Mover" (permissão, fluxo, campo obrigatório): mensagem em português com o texto do Jira e "↗ Abrir no
  Jira"; nada muda. O plano B pelo 🔗 Transferir (a chave muda) ficou para o **R371**.

## Fatos conferidos no Jira real (com JI-973 e JI-974, em 2026-12-17)

Teste feito por quem orquestrou a entrega, pelo conector do Atlassian, como o Diego — JI-973 (o pai) e JI-974 (o filho, no épico
JI-307):

1. `PUT /rest/api/3/issue/{k} {fields:{parent:null}}` **tira do épico** (o pai some e o "Link Epic", `customfield_10014`, fica nulo).
   A segunda forma (`{update:{parent:[{set:{none:true}}]}}`) ficou só como reserva.
2. Tarefa → sub-tarefa num projeto *company-managed* (JI): a **edição direta do tipo é recusada** e o caminho é o **Mover** (o conector
   respondeu `execution.method:"bulk-move"`, `destProjectChanged:false`). Depois do Mover: tipo "Subtarefa" (10010), `parent` =
   JI-973, **mesma chave e mesmo id**, comentário mantido, responsável mantido, **status mantido** ("A fazer" 11400 existe no fluxo da
   sub-tarefa) e o ticket saiu do épico.
3. Campos descartados pelo Mover: os contadores (anexos, comentários, vínculos, sub-tarefas, filhos, "Updated by users count"), a
   "Categoria do status", a **"Classificação"** (`customfield_10019`, a posição no backlog) e o **"Link Epic"**. Por isso a
   confirmação avisa: "a posição no backlog e o vínculo direto com o épico não são mantidos (passa a seguir o épico do pai)".
4. Ticket **com sub-tarefas** é recusado pelo Jira (`SOURCE_HAS_SUBTASKS`: "has child sub-tasks, so it cannot become a sub-task") —
   o mesmo que o bloqueio `tem-filhos` do app.
5. O tipo de destino vai pelo **id** (no JI não existe o nome "Sub-task"; o nome local é "Subtarefa").

Ainda **não verificado**: o corpo exato do `POST /rest/api/3/bulk/issues/move` (o conector abstrai a chamada; a documentação oficial
estava fora da rede desta sessão) e se uma pessoa **sem** a permissão global "Fazer alterações em massa" consegue mover (o Diego
conseguiu).

## Contrato do servidor (sub-rota do `POST /api/transicao`, sem função serverless nova — 12)

Fonte ÚNICA: **`api/_lib/subtarefa.js`** (formato v1 no cabeçalho; deps trocáveis `ST_DEPS = { fetch, espera(ms), agora() }`). Tudo com
o **token da pessoa** — só quem pode mover no projeto converte.

```
POST /api/transicao { subtarefa:{acao:'conferir', pai[, tipoId]}, issue }
  → 200 { ok:true, acao:'conferir', pode, bloqueios:[{codigo,msg[,chaves]}], avisos:[{codigo,msg}],
          tipos:[{id,nome,ic,sugerido}], tipo:{id,nome,ic}|null, status:{de:{id,nome}, para:{id,nome}|null, muda},
          de:{k,r,t,ic,st,pai:{k,r}|null}, para:{k,r,t,ic,st,n,pai:{k,r,t,ic,n}|null} }
  | 200 { ok:false, codigo, erro }                      (leitura que falhou — nunca "pode")

POST /api/transicao { subtarefa:{acao:'converter', pai[, tipoId]}, issue }
  → 200 { ok:true, feito:true[, ja:true], issue, pai, tipo:{id,nome,ic}, status:{nome,categoria} }
  | 200 { ok:true, pendente:true, taskId }               (o Jira ainda está movendo: a tela consulta `andamento`)
  | 200 { ok:false, codigo, erro[, bloqueios] }          (nada mudou — ou o Jira recusou)

POST /api/transicao { subtarefa:{acao:'andamento', pai, taskId}, issue }
  → as mesmas três formas (uma consulta à fila + releitura quando terminou)

POST /api/transicao { epico:true, semPai:true, issues:[…] }      ← "tirar do épico"
  → 200 { ok, ajustados, oks, total, paiKey:'', semPai:true[, falhas] }
```

- `pai` inválido, `pai` = o próprio ticket, ação desconhecida, `tipoId` ou `taskId` fora do formato = **400** `{erro}`.
- **Bloqueios** (códigos fixos): `si-mesmo` · `ja-filho` (já é sub-tarefa deste pai → `converter` responde `feito+ja` sem escrever) ·
  `ja-sub` (já é sub-tarefa de outro: "use trocar o pai") · `nivel-alvo` (épico/iniciativa não vira sub-tarefa) · `tem-filhos` (com
  até 10 chaves) · `pai-sub` (o pai é sub-tarefa) · `pai-nivel` (o pai é épico: "use o vínculo de épico") · `outro-projeto` ("use o 🔗
  Transferir") · `sem-tipo` · `tipo-invalido`. Bloqueio no `converter` = `{ok:false, codigo:'bloqueado', erro, bloqueios}` **sem
  nenhuma escrita**.
- **Avisos** (só informam): `pai-concluido` · `sai-do-epico` ("deixa de estar ligado direto a E; passa a seguir o épico do pai") ·
  `status-muda` (de → para) · `campos` (backlog, vínculo direto com o épico e sprint).
- **Status**: se o status atual existe no fluxo do tipo de sub-tarefa, não muda; senão o 1º de **mesma categoria** (senão o 1º), e o
  mapeamento vai explícito no corpo do Mover (`targetStatus`).
- **O Mover**: `POST /rest/api/3/bulk/issues/move`, corpo montado SÓ por `stMontaPayload` — chave do mapeamento
  `"<PROJ>,<idTipoSubtarefa>,<CHAVE-DO-PAI>"`, um ticket por pedido, `sendBulkNotification:false`. Resposta 500 (ou 400 citando
  classificação) na 1ª tentativa → 2ª com `inferClassificationDefaults:false` (bug JRACLOUD-98210).
- **A fila**: `GET /rest/api/3/bulk/queue/{taskId}`, consultada dentro do pedido em 0,6 s · 1 s · 1,5 s · 2 s… até **20 s**
  (`ST_ORCAMENTO_MS`); passou disso = `pendente` com o `taskId`. Status desconhecido = ainda em andamento; `COMPLETE`, `FAILED`,
  `CANCELLED`, `DEAD` = fim.
- **O sucesso só existe pela RELEITURA do ticket** (é sub-tarefa **e** `parent.key === pai`), nunca pelo status da fila. Fila
  `COMPLETE` que a releitura não confirma = `nao-confirmado`; releitura que falha depois do fim = `pendente` (a tela consulta de novo).
- **Códigos de erro**: `permissao` (403 — cita "Mover itens" no projeto e a permissão global "Fazer alterações em massa"), `sem-api`
  (404 na rota do Mover), `recusa` (400, com o texto do Jira, ≤ 300), `jira-fora` (5xx), `rede`, `nao-confirmado`, `token`.
- **`precisaToken`** (regra do PR #250): 401 do Jira **antes** de o Mover ser aceito (leituras ou o próprio POST recusado) = 401
  `{precisaToken, tokenInvalido}` — nada foi gravado. **Depois** de aceito (consulta da fila, releitura) = `pendente`, **nunca**
  `precisaToken` (a repetição submeteria de novo). `andamento` não escreve: 401 nele = `precisaToken`. 5xx no 1º POST do Mover e
  recusa na 2ª tentativa (401 inclusive) = `nao-confirmado` (revisão: o 1º pode estar movendo).
- `converter` que submete roda dentro de `comMarca(L, …)`; no `feito` limpa `venc:`, `atividade:` e `epicos:`; o `andamento` que
  devolve `feito` toca a marca de listas de novo (`marcaToca`).
- **"Tirar do épico"** (`stSemPai`): `PUT {fields:{parent:null}}`; 400 → `PUT {update:{parent:[{set:{none:true}}]}}`; recusa que cita
  sub-tarefa = "sub-tarefa não fica sem pai" (`hierarquia:true`). Sem `semPai` o ramo `{epico:true}` continua **igual**.

## Tela (`public/js/13b-apontar-pai.js` — o painel único continua; nada de modal novo)

- **Duas abas** no painel de um ticket de nível 0 (tarefa/história): `[data-aph-modo="epico"]` **Épico** e `[data-aph-modo="sub"]`
  **↳ Sub-tarefa de…** (`aria-pressed`; `_aphModo[k]`, só memória). Sub-tarefa e épico não ganham as abas. No modo sub,
  `aphNivelLista(t, modo)` pede ao servidor de candidatos o nível 0 (tarefas e histórias do mesmo projeto), sem o botão de lote.
- **Escolher NÃO grava** (clique, Enter com um só candidato, "Usar →" ou a oferta da recusa): abre o cartão `.aph-conf` dentro do
  painel (`aphConvAbre` → `conferir`). "O que muda": tipo (com `<select data-aph-conv-tipo>` só quando há mais de um tipo, a
  sugerida marcada), pai/épico, status (só se muda), "✓ A chave, os comentários, anexos, vínculos e apontamentos continuam." e os
  avisos. Com bloqueio: os motivos em `.aph-conf-bloq` (as chaves de `tem-filhos` abrem a ficha 🔍 por `[data-aph-ver]`) e **sem** o
  botão de confirmar. Falha de leitura: mensagem + `[data-aph-conv-de-novo]`.
- **Confirmar** (`[data-aph-conv-ok]` → `aphConvExecuta`): trava **síncrona** por ticket (`_aphConv[k].emVoo`, antes de qualquer
  await) — duplo clique ou Enter duplo = um `converter`. `pendente` → `andamento` a cada 2 s até 90 s (`APH_CONV_POLL_MS`,
  `APH_CONV_MAX_MS`); passou disso: "O Jira ainda não terminou. Não repita: confira em instantes pelo ↻" + `[data-aph-conv-conferir]`.
- **Incerto**: resposta ilegível, 5xx ou rede **depois** de enviar = o confirmar não volta; só "↻ Conferir no Jira", que com o
  `taskId` consulta `andamento` e **sem** ele usa `conferir` — só leitura, nunca outro Mover (já é sub-tarefa do pai pedido = sucesso).
  Os códigos `rede`, `jira-fora` e `nao-confirmado` (o servidor não sabe se o Jira moveu) também são incerto (revisão): fechar/reabrir
  o painel e trocar de aba não o largam; o "Fechar" só aparece depois de um conferir que prova o estado final.
- O estado vive no módulo (`_aphConv`), não no DOM: painel fechado ou tela trocada no meio = a consulta continua e o resultado sai
  por toast + `aphRedesenha()`. Sucesso — em segundo plano ou com o cartão à vista — **não redesenha o ⏱ Apontar por baixo de quem
  está digitando noutra linha** (`apEditando`, medido sem o próprio painel, que sai) — a memória já tem o novo e o próximo desenho
  mostra; a ficha aberta repinta só o bloco 🧩. A conversão é de quem a pediu (`a` = accountId): identidade trocada para a consulta.
- **Sucesso**: `aphDepoisDeVincular([k], P, info, {conv:{n:-1, sub:true, t, ic, st}})` aplica tipo, nível, ícone e status em TODAS
  as fontes e nos nós `pais[k]`; o `_aphVinculos` guarda o `conv` e o `aphReaplica` o reaplica em lista velha que chegue em 4 min.
  Depois: `logAcao({acao:'subtarefa', t, de, para}, false)` + **uma** `salvaCfg()`, toast "K agora é sub-tarefa de P",
  `invalidaCacheDados()`. O botão do cartão passa a "🧩 trocar o pai ▾" sozinho.
- **Caminho natural**: na aba Épico, "outra chave" com uma tarefa → recusa `hierarquia` + `[data-aph-conv-oferta]` "↳ Transformar em
  sub-tarefa de P", que abre a mesma confirmação.
- **✕ tirar de E** (`[data-aph-tira]`, aba Épico, ticket de nível 0 com pai): o 1º clique arma "Confirmar: tirar de E?" (4 s), o 2º
  grava `{epico:true, semPai:true}` → `aphDepoisDeVincular([k], '', null)` (sem criar nó vazio) + `logAcao('epico-tirar', false)` +
  **uma** `salvaCfg()`. Falha = nada muda.
- Vale no ⏱ Apontar, na 🛠 Gestão, na ficha 🔍 (aberta de qualquer tela, inclusive pelo `🔍` da 🚧 Pendências — de onde o pedido
  veio) e no 📆 Hoje, porque é o mesmo painel.
- CSS: `.aph-modos`, `.aph-conf*`, `.aph-tira` no `app.css`; alvos de 44 px e select de 16 px no bloco do grupo apontar do
  `mobile.css` e nas cópias do `ipad.css`.

## Regras que ficam

1. A conversão é `stConverte` e o **sucesso só existe pela releitura** do ticket — nunca pelo status da fila.
2. `precisaToken` **nunca depois** de o Mover ser aceito — nem depois de um POST do Mover de resultado incerto (5xx na 1ª tentativa:
   a recusa da 2ª, 401 inclusive, vai como `nao-confirmado`).
3. O corpo do Mover sai **só** de `stMontaPayload` — se o Jira real pedir outro formato, muda ali.
4. Tela nova com 🧩 reusa o painel (`[data-aph-host]` / `[data-aph-pai]`), nunca chama a rota direto.
5. Mudança de tipo/nível nas cópias em memória **só** por `aphDepoisDeVincular(…, {conv})`.
6. Escolher nunca grava; o confirmar trava antes de qualquer await; o que já saiu só se confere, nunca se repete — e a dúvida dita pelo
   servidor (`rede`/`jira-fora`/`nao-confirmado`) é o mesmo incerto: fechar o painel ou trocar de aba não o largam.
7. A conversão é de quem a pediu (`_aphConv[k].a`): identidade trocada para a consulta e ignora resposta atrasada (`aphConvZera`).

## Testes (scratchpad `subtarefa-plano/`; contagens REAIS)

- `subtarefa-servidor-test.mjs` (`node --test`, handler REAL do `api/transicao.js` contra um Jira falso com estado, fila do Mover com
  roteiro e registro das chamadas): **27** casos — **26 falham na `main`** (o 27º é a guarda de que o ramo épico sem `semPai` não mudou).
- `subtarefa-tela-test.mjs` (Playwright, fixture `servidor-subtarefa.mjs`, blocos A–L: abas, escolher sem gravar, confirmar, bloqueio,
  dois tipos, andamento com o painel fechado, duplo envio/incerto/recusa, tirar do épico, oferta na recusa de hierarquia, ficha 🔍 pela
  Gestão e pela 🚧 Pendências, lista velha corrigida pelo `aphReaplica`, celular e iPad): **99** asserções — **na `main` aborta no
  bloco A** (`[data-aph-modo]` não existe).
- Regressões iguais à `main`: `plan80-tela` 26 · `grupo-tempo-tela` 77 · `bloq-tela` 40 · `enter-periodo` 16 · `bloq-servidor` 36 ·
  `agcancel-servidor` 19 + `revisao-agcancel` 11 · `plan80-servidor` 13.
- Auditorias do ⏱ Apontar: `mobile-audit` 393 e 360 px e `ipad-audit` (820×1180 e iPad Pro 11) com 0 ofensores.
- `npm run check` verde.

## Roadmap

- **Sai** o R157 (entregue).
- **Entram**: R369 (promover sub-tarefa a tarefa — o caminho de volta), R370 (levar as sub-tarefas junto e converter vários de uma
  vez), R371 (sub-tarefa de tarefa de outro projeto e plano B pelo 🔗 Transferir quando o Jira recusa o Mover).
- **Reescrito**: R323 (sugestão de Diego Gozer, GitHub #214 — criar sub-tarefa de um ticket que já existe) ganha a frase do
  desdobramento: o 🧩 de qualquer ticket já transforma uma tarefa existente em sub-tarefa; a entrada natural para CRIAR a sub-tarefa é
  um "＋ nova sub-tarefa" no mesmo painel. (A entrega tinha criado um R372 com isso — duplicava o R323 e saiu na revisão.)
- Relidos sem mudança: R235–R238 (hierarquia nas outras telas), R192 e R154.

## Revisão independente (mesmo dia, 1 defeito + 5 menores corrigidos)

1. **Defeito — a dúvida do servidor virava erro "certo".** `{ok:false, codigo:'rede'|'jira-fora'|'nao-confirmado'}` (HTTP 200) do
   `converter` e do `andamento` ia para a fase `erro`, que não está em `APH_CONV_VOO`: fechar e reabrir o painel ou trocar de aba
   largava o estado e o "↳ Transformar" voltava — um 2º Mover. Agora é **incerto**: só "↻ Conferir no Jira" (com `taskId` consulta o
   `andamento`; sem ele, o `conferir` só lê); o texto do servidor aparece no cartão; o "Fechar" só aparece depois de um conferir que
   prova o estado final (o `andamento` que acha o fim já prova); sucesso ⇒ o caminho de sempre.
2. **401 depois de um Mover incerto.** 5xx no 1º POST do Mover e 401 no 2º virava `precisaToken` — o painel repetiria o `converter`
   inteiro com o 1º talvez movendo. Agora qualquer recusa da 2ª tentativa depois de um 5xx é `nao-confirmado` (dúvida); só o 401 antes
   de QUALQUER POST do Mover pede o token.
3. **Motivo da falha do Mover.** `failedAccessibleIssues` do Jira é `{<id do ticket>: [motivos]}`; o `stLeProgresso` lia as chaves e o
   erro dizia o número do ticket. Agora lê os motivos (a fila falsa do teste passou ao formato real).
4. **Identidade trocada no meio.** O estado guarda `a` (accountId de quem pediu); identidade diferente (aqui ou noutra aba) para a
   consulta, ignora a resposta atrasada (nada de `logAcao`/`salvaCfg`/redesenho em nome de outra pessoa) e o `idTrocou` (13) chama
   `aphConvZera`.
5. **Marca de listas no fim do Mover.** O `andamento` que devolve `feito` toca a marca de listas (`marcaToca`, `api/_lib/marcas.js`):
   o `converter` já tocava no começo (e no fim, se passou de 10 s), mas o fim achado pelo `andamento` até 90 s depois deixava o cache
   de listas das outras instâncias mostrando a tarefa antiga.
6. **Sucesso com o cartão à vista.** O `aphConvSucesso` sempre redesenhava a lista quando o cartão estava à vista — e o `apEditando`
   é sempre verdadeiro com o painel aberto. Agora o painel da conversão sai primeiro e, se a pessoa está mexendo noutra linha, a lista
   não é redesenhada por baixo dela (a memória já tem o novo; o próximo desenho mostra).

Testes (contagens REAIS): `subtarefa-servidor-test` **33** (S28–S33 novos — 5xx+401, 5xx+400, a guarda do 401 no 1º POST,
`stLeProgresso` puro, a marca no `andamento` com um Supabase falso e a guarda de que conferir/bloqueio não tocam a marca; no commit
anterior falham 5: S17 — a fila falsa passou ao formato real —, S28, S29, S31 e S32) · `revisao-subtarefa-tela-test` **54**
(Playwright, mesma fixture com as opções novas `andErro`/`andAtrasoMs`; no commit anterior 26 asserções falham e 3 blocos abortam) ·
`subtarefa-tela-test` 99, `plan80-tela` 26 e `grupo-tempo-tela` 77 seguem verdes · `npm run check` verde.

## Não verificado

- O corpo exato do `POST /rest/api/3/bulk/issues/move` e o formato do `targetStatus` contra o Jira real (o teste real foi feito pelo
  conector, que abstrai a chamada); a API é tratada de forma defensiva: confere antes, recusa dita em português, sucesso só pela
  releitura.
- Uma pessoa **sem** a permissão global "Fazer alterações em massa" (o app explica e não converte, mas não foi visto no Jira real).
- Projetos *team-managed* (hoje só o ADM e arquivados).
- O WebKit real (Safari/iPad).

## Riscos

- Aba aberta com o JS anterior não tem as abas até recarregar — segue recebendo a recusa de hierarquia de sempre.
- A conversão pode passar dos 20 s do pedido: a tela acompanha por `andamento` (até 90 s) e depois pede para conferir; aba fechada no
  meio = o Jira termina sozinho e a lista mostra na próxima leitura.
- O índice de busca do Jira atrasa alguns segundos depois do Mover: `paiSujo`, `aphFichaSuja` e o `aphReaplica` com o `conv` (já
  existentes) cobrem a lista que chegar velha.
