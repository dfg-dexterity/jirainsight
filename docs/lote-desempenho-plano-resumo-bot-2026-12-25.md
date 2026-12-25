# Leituras mais rápidas, bot no chat, histórico do plano e resumo de sexta (2026-12-25)

Cinco itens do roadmap entregues juntos:

| Item | O que é | O que muda para o time |
|---|---|---|
| R295 | Leituras do servidor em paralelo, com prazo e no recorte certo | Telas de horas, atividade, Analytics e Portal do cliente abrem mais rápido e dizem o que falhou |
| R350 | Menos trabalho no aparelho (busca 🎫, dica, cópia offline) | Nada visível; o painel fica mais leve |
| R334 | Botões do bot do Teams que respondem no próprio chat | **Nada ainda: entra desligado** até o fluxo do Teams ser ajustado |
| R307 | Histórico das decisões do plano e resposta ao gestor | 💬 Responder e 🕓 Histórico no Inbox, no Meu Planejamento e nas Aprovações |
| R329 | Resumo de sexta com tendência e parágrafo opcional de IA | Só para quem já recebe o resumo; o parágrafo nasce desligado |

Um modelo planejou e outro executou. Cada tema teve revisão independente, e os achados foram corrigidos.
As contagens "antes" dos testes são do mesmo teste rodado no código anterior.

---

## 1. R295 — leituras do servidor

### O que mudou para quem usa

- As horas do período, a atividade do Jira, o Analytics, o Portal do cliente e a Rentabilidade fazem vários pedidos ao mesmo tempo.
- Quando o Jira ou o Clockwork pede para esperar, o servidor espera e tenta de novo sozinho. Se não der, a mensagem diz qual dos dois falhou.
- O Portal do cliente mostra um aviso e "—" quando não consegue ler as horas ou os chamados. Antes mostrava "0%" e o pacote de horas inteiro como disponível.

### Como funciona

- **`api/_lib/rede.js`** é a peça comum: `pedeJson` (prazo por pedido; 429, e 503 com `Retry-After`, refeitos até 2 vezes), `emParalelo`
  (limite de pedidos simultâneos, ordem mantida), `emVoo`, `orcamento` e `erroHttp`.
- **Erros das rotas:** `{erro, codigo}` com HTTP 504 (`prazo`), 503 (`limite`) ou 502 (`rede`). O JSON de sucesso não mudou.
- **Clockwork:** até 3 páginas por vez, na mesma ordem. O Jira começa a ser consultado enquanto as páginas chegam.
- **Leitura dividida:** dois pedidos iguais ao mesmo tempo, na mesma instância, fazem uma leitura só (`cacheOuCalcula`, em `api/_lib/marcas.js`).
  Um pedido sem cache (↻) nunca pega carona.
- **Atividade:** compactada página a página e lida em fatias de dias (até 31). A fatia mais recente é lida por último, para um
  ticket atualizado durante a leitura não sumir.
- **Recorte por projeto:** `GET /api/tempo?...&proj=A,B` (400 se inválido) consulta no Jira só os tickets dos projetos pedidos. Uma segunda
  busca, pela data do apontamento, acha ticket que mudou de projeto; se ela falhar, a leitura é a completa. Usado no Portal e na Rentabilidade.

### Variáveis de ambiente (todas opcionais)

| Variável | Padrão | Para que serve |
|---|---|---|
| `CLOCKWORK_PARALELO` | 3 | páginas por vez; `1` = uma de cada vez, como antes |
| `CLOCKWORK_PAGINA` | 10000 | tamanho esperado da página (decide quando pedir a seguinte adiantado) |
| `CLOCKWORK_PRAZO_MS` | 60000 | prazo por pedido ao Clockwork |
| `JIRA_PARALELO` | 6 | lotes por leitura; `4` = como antes |
| `JIRA_PARALELO_TOTAL` | vazio (sem teto) | teto de lotes por instância |
| `JIRA_PRAZO_MS` | 25000 | prazo por pedido ao Jira |
| `ATIVIDADE_FATIA_DIAS` | 1 | dias por fatia; `0` = os pedidos de antes |
| `ATIVIDADE_PARALELO` | 4 | fatias por vez |
| `TEMPO_ORCAMENTO_MS` | 270000 | tempo total de `/api/tempo` |
| `ROTA_ORCAMENTO_MS` | 50000 | tempo total da atividade, dos tickets e do Portal |
| `HORAS_RECORTE` | 1 | `0` desliga o recorte por projeto |

A espera máxima sem orçamento (5 s, `REDE_ESPERA_SEM_ORC_MS`) é uma constante do código, não uma variável de ambiente.

### Medido contra origens falsas

São números de simulação (Clockwork 120 ms, Jira 80 ms), não de produção.

| Leitura | Antes | Depois |
|---|---|---|
| Horas, 14 dias | 492 ms | 327 ms |
| Horas, um ano | 1533 ms | 592 ms |
| 20 pedidos iguais juntos | 40 pedidos ao Clockwork, 160 ao Jira | 2 e 8 |
| Atividade, 7 dias | 744 ms | 503 ms |
| Atividade, 30 dias | 1981 ms | 749 ms |
| Analytics | 821 ms | 496 ms |
| Portal do cliente | 908 ms, 13 buscas no Jira | 413 ms, 8 buscas |
| Rentabilidade, um projeto | 9 lotes, 366.720 caracteres | 3 lotes, 98.020 caracteres |

### Conferir o recorte com dados reais

No console do navegador, com o painel aberto, troque as datas e a chave. As duas somas têm de ser iguais:

```js
const u = '/api/tempo?desde=AAAA-MM-DD&ate=AAAA-MM-DD';
const [c, r] = await Promise.all([fetch(u).then((x) => x.json()), fetch(u + '&proj=CHAVE').then((x) => x.json())]);
const soma = (j) => j.worklogs.filter((w) => w.p === 'CHAVE').reduce((a, w) => a + w.s, 0);
console.log(soma(c), soma(r));
```

### Regras que ficam

1. Leitura nova do Jira ou do Clockwork no servidor passa por `pedeJson`, nunca por `fetch` solto.
2. Falha nunca vira "sem dados": página, lote ou fatia que falha rejeita a leitura inteira, e nada parcial entra no cache.
3. Rota de leitura pesada = `cacheOuCalcula` + `ctlDaRota` + `erroHttp`.
4. O JSON de sucesso não muda (há teste de paridade por rota).
5. Recorte por projeto só com a segunda busca de segurança.
6. Variável de ambiente é lida na hora da chamada.
7. Promessa disparada fora do `emParalelo` leva `.catch` na criação.

### Testes

| Arquivo | Testes | No código anterior |
|---|---|---|
| `rede-test` | 31 | 9 passam, 4 falham, 18 pulados |
| `horas-test` | 31 | 15 falham |
| `rotas-test` | 31 | 18 falham |
| `atividade-test` | 37 | 8 falham |
| `analytics-portal-test` | 43 | 9 falham |
| `apoio-test` | 6 + 1 pulado | — |
| `portal-aviso-tela-test` (navegador) | 33 | 20 falham |
| `rentab-proj-tela-test` (navegador) | 18 | 6 falham |
| `revisao/correcoes-test` | 31 | 22 falham antes da revisão |

Regressão: 19 arquivos, 483 testes, igual à `main`, com as 4 falhas que já existiam (`botrelato-test` 6, 7 e 8; `srs-servidor-test` 5).

### Não verificado e limites

- Não verificado: limite de requisições, demora e tamanho de página reais do Jira e do Clockwork; a busca por data do apontamento na
  instância real; se a Vercel junta os pedidos na mesma instância; a memória com 3 páginas grandes; a documentação do Clockwork.
- Um ticket recém-movido de projeto pode ficar fora do recorte até o índice do Jira atualizar. `HORAS_RECORTE=0` desliga o recorte.
- Planos da Rentabilidade de projetos diferentes, com as mesmas datas, não dividem mais o cache do servidor.
- Ticket repetido entre fatias mantém a primeira cópia. Numa janela já encerrada, um ticket atualizado durante a leitura ainda pode
  sair do intervalo, como antes.
- Se o perfil da conta de serviço no Jira estiver num fuso a oeste de São Paulo, um ticket atualizado durante a leitura, entre 0h e cerca de 5h,
  ainda pode sumir da atividade até a leitura seguinte. Com o perfil em São Paulo não acontece.

---

## 2. R350 — menos trabalho no aparelho

### O que mudou

| Ponto | Antes | Depois |
|---|---|---|
| 🎫 busca em 🌐 Todos os projetos (800 abertos, 6 teclas) | 14.406 normalizações de texto; a lista era refeita a cada tecla | 2.406; a lista só muda quando a base muda |
| Dica ao passar o mouse (20 movimentos no mesmo alvo) | 20 balões criados | 0 |
| Cópia offline de uma resposta de 5 MiB sem `Content-Length` | lia 5.242.880 bytes | lê 2.097.158 (com `Content-Length`: 0) |

A página continua recebendo a resposta inteira; só a cópia para.

### Regras que ficam

- No `sw.js`: nunca `await` no `cancel()` de um ramo clonado; o `clone()` é síncrono, antes de a página ler; só grava depois do fim do corpo.
- Na busca, lista ou índice guardado só vale enquanto a base é a mesma.
- As versões do cache (`ji-pwa-v5`, `ji-dados-v2`) não mudaram.

### Testes

`busca-test` 63 (7 falham antes) · `dica-test` 58 (5) · `sw-copia-test` 21 (4) · `sw-real-test`, com o service worker de verdade no
Chromium, 18 (2). Regressão: `plan80-tela` 26, `subtarefa-tela` 99 e `grupo-tempo-tela` 77 iguais; `enter-periodo` 14 de 16 (A8 e A9 falham
também na `main` em feriado). A revisão independente não achou defeito.

**Não verificado:** iPad e iPhone reais; tamanho e `Content-Length` das respostas de produção.

---

## 3. R334 — botões do bot que respondem no chat

### O que muda, quando for ligado

| Botão | Onde responde | Por quê |
|---|---|---|
| ✅ Criar · ✕ Cancelar (prévia de ticket) | no próprio chat | quem cria é o servidor |
| ✕ Desistir (pedido de horas) | no próprio chat | só recusa o pedido |
| ✓ Confirmar agora (horas) | continua abrindo o app | o apontamento sai no usuário da pessoa, com o token dela |
| Conferir e confirmar (relato) | continua abrindo o app | a confirmação é na tela 🧾 |

O bot segue sem gravar apontamento e sem guardar token.

### As duas chaves

Os botões só mudam com as duas: `TEAMS_BOT_SUBMIT=1` na Vercel **e** `"botoes":"chat"` no pedido do fluxo. Faltando uma, os
cartões saem iguais aos de antes (159 respostas comparadas).

### Roteiro do fluxo do Power Automate

> O roteiro não foi testado num Power Automate real. Os nomes das ações estão em inglês; em português, algo como "Postar cartão adaptável
> e aguardar uma resposta". Se a sua ação tiver outro nome, troque-o nas expressões (espaço vira `_`).

**Antes de começar**

1. Teste os botões de link de hoje (JI-870).
2. Na Vercel, crie `TEAMS_BOT_SUBMIT=1` (Production) e refaça o deploy. Sozinha, ela não muda nada.
3. Tenha à mão o valor do `TEAMS_BOT_SECRET`. **Nunca use o `CRON_SECRET` no fluxo**: ele abre as rotas dos agendadores.

**Passo 1 — o pedido que já existe.** Na ação **HTTP** que chama o Hub:

- Method `POST`, URI `https://jirainsight.vercel.app/api/teams`.
- Headers: `Content-Type: application/json` e `Authorization: Bearer <TEAMS_BOT_SECRET>`.
- Body: apague o JSON escrito à mão e cole, pela aba **Expression**, uma expressão só. Troque `TEXTO`, `NOME`, `EMAIL` e `CONVERSA` pelos campos
  que o fluxo já usa hoje:

```text
setProperty(json('{}'), 'bot',
  setProperty(setProperty(setProperty(setProperty(json('{}'),
    'texto', coalesce(TEXTO, '')),
    'usuario', setProperty(setProperty(json('{}'), 'nome', coalesce(NOME, '')), 'email', coalesce(EMAIL, ''))),
    'conversa', coalesce(CONVERSA, '')),
    'botoes', 'chat'))
```

O corpo é montado por função, e não por texto, porque uma aspa ou quebra de linha na mensagem quebraria o JSON. O Hub agora recusa JSON
quebrado com 400.

**Passo 2 — há botão para esperar?** **Condition**: `body('HTTP')?['aguarda']` é igual a `true`.

- **Não:** a ação de publicar de hoje, sem mudança.
- **Sim:** os passos 3 a 6.

**Passo 3 — publicar e esperar.** **Post adaptive card and wait for a response**:

- Post as: *Flow bot*. Post in: o mesmo lugar de hoje.
- Message: `body('HTTP')?['attachments'][0]['content']`.
- Update message: vazio. Should update card: *No* (quem troca o cartão é o passo 5).
- Settings › Timeout: `PT35M`.

**Passo 4 — devolver o clique ao Hub.** Outra ação **HTTP** (aqui, `HTTP_2`), com o mesmo método, endereço e headers do passo 1. Body, pela aba **Expression**:

```text
setProperty(json('{}'), 'botclique',
  setProperty(setProperty(json('{}'),
    'usuario', setProperty(setProperty(setProperty(json('{}'),
      'email',  coalesce(body('Post_adaptive_card_and_wait_for_a_response')?['responder']?['userPrincipalName'], '')),
      'email2', coalesce(body('Post_adaptive_card_and_wait_for_a_response')?['responder']?['email'], '')),
      'nome',   coalesce(body('Post_adaptive_card_and_wait_for_a_response')?['responder']?['displayName'], ''))),
    'dados', coalesce(body('Post_adaptive_card_and_wait_for_a_response')?['data'], json('{}'))))
```

`usuario` tem de vir do `responder` da ação, nunca de dentro do cartão: é por ele que o Hub sabe quem clicou.

**Passo 5 — mostrar a resposta.** **Condition**: `body('HTTP_2')?['substitui']` é igual a `true`.

- **Sim:** **Update an adaptive card in a chat or channel**, com o Message ID do passo 3 e o cartão `body('HTTP_2')?['attachments'][0]['content']`.
  Se essa ação falhar no seu Teams, use **Post card in a chat or channel** com o mesmo cartão.
- **Não:** **Post message in a chat or channel** com `body('HTTP_2')?['texto']`.

**Passo 6 — quando o Hub recusa o pedido.** Nesses casos a resposta só tem `{erro}`, sem cartão, e a ação HTTP aparece como falha. Ao lado do
passo 5, crie um **Switch** em `outputs('HTTP_2')?['statusCode']`, com *Configure run after* marcado só em **has failed**:

| Código | O que quer dizer | O que fazer no fluxo |
|---|---|---|
| 400 | o corpo não chegou como objeto JSON | publicar "Não consegui ler o clique. Responda *sim* ou *não* por mensagem." e rever o Body do passo 4 |
| 401 | segredo errado ou ausente | publicar "O bot está sem autorização. Avise quem cuida do fluxo." e rever o header `Authorization` |
| 405 | o método não é POST | mesma mensagem do 401; corrigir o Method |
| outro | Hub fora do ar | publicar "Não consegui falar com o Hub. Responda *sim* ou *não* por mensagem." |

Faça o mesmo ao lado do passo 2 para o primeiro HTTP. "Sim" e "não" valem para a prévia de ticket; o pedido de horas se resolve no 📥 Inbox.

**Passo 7 (opcional) — ninguém tocou.** Ao lado do passo 4, uma ação **Terminate** com status *Succeeded*, rodando só quando o passo 3 **has timed
out**. Sem ela, cada cartão que ninguém tocou em 35 minutos aparece como execução com falha.

**Passo 8 — testar**

1. Peça um ticket e toque em ✅ Criar: o cartão vira "🎫 Criado …".
2. Peça outro e toque em ✕ Cancelar.
3. Peça "aponte 15m no *ticket de teste*" e toque em ✕ Desistir.
4. Peça a um colega para tocar num botão seu: ele recebe "Só quem pediu pode usar estes botões."

Para diagnosticar, acrescente `diag` ao objeto `botclique` do passo 4 (`setProperty(…, 'diag', 1)`). A resposta traz só nomes de campos, e nada muda.

### O que a rota do clique responde

`POST /api/teams` com `{botclique:{usuario:{email, email2?, nome?}, dados}}`. HTTP 200 com
`{ok, estado, tipo?, substitui, texto, key?, url?, type, attachments}`. `substitui: true` = trocar o cartão.

| Estado | `ok` | `substitui` | Título do cartão | Quando |
|---|---|---|---|---|
| `feito` | true | true | 🎫 Criado KEY | ticket criado agora ou antes |
| `feito` | true | true | ⏱ Já foi lançado | pedido de horas já confirmado no app |
| `feito` | true | false | ⏳ Já está sendo criado | outro clique ou "sim" está criando agora |
| `cancelado` | true | true | 🤖 Cancelado | prévia de ticket cancelada |
| `cancelado` | true | true | 🤖 Pedido cancelado | pedido de horas recusado |
| `erro` | false | true | 🤖 Não consegui criar | o Jira recusou |
| `erro` | false | true | 🤖 Não consegui confirmar a criação | passou de 90 s sem ticket: conferir no Jira antes de pedir de novo |
| `expirado` | true | true | ⌛ Prévia expirada | a prévia não existe mais |
| `expirado` | true | true | ⌛ Pedido não encontrado | o pedido de horas não existe mais |
| `vencido` | true | true | ⌛ Botão vencido | prévia: mais de 30 min e nenhum ticket criado |
| `vencido` | true | false | ⌛ Botão vencido | horas: mais de 30 min; o pedido continua no 📥 Inbox |
| `outro` | false | false | 🤖 Só quem pediu pode usar estes botões | clique de outra pessoa |
| `sem-identidade` | false | false | 🤖 Não sei quem tocou no botão | o fluxo não mandou o e-mail |
| `invalido` | false | false | 🤖 Botão inválido | token ausente, adulterado ou de link |
| `indisponivel` | false | false | 🤖 Não consegui agora | banco, Jira ou credenciais do bot fora |
| `desligado` | false | false | 🤖 Botões desligados | sem `TEAMS_BOT_SUBMIT=1` |
| `diag` | true | false | 🤖 Diagnóstico | `diag: 1` |

Botão vencido cujo pedido já se resolveu mostra o que aconteceu (`feito`, `cancelado`, `erro` ou `expirado`) e não muda nada.
Fora do 200, só `{erro}`: 400 (corpo ilegível), 401 (segredo), 405 (fora de POST).

### Como desligar

- Tire `'botoes', 'chat'` do passo 1: os cartões novos voltam aos links. Os botões já publicados valem até 30 minutos.
- Ou remova `TEAMS_BOT_SUBMIT` na Vercel e refaça o deploy: os cliques passam a responder "Botões desligados".

### O que já mudou, mesmo desligado

- POST com corpo que não é objeto JSON em `/api/teams` responde 400 antes de qualquer rota. Antes, um JSON quebrado podia cair no envio do ranking.
- `botlink` e `botclique` fora de POST respondem 405.
- Criação cuja resposta se perdeu vira, depois de 90 s, "confira no Jira antes de pedir de novo", também no `/bot.html`.

### Regras que ficam

1. Quem clicou vem só do `usuario` que o fluxo monta, nunca do cartão.
2. Token do chat não vale no navegador, nem o contrário.
3. O dono é conferido antes de qualquer escrita ou troca de cartão.
4. Um pedido vira um ticket só, entre "sim", link e clique.
5. POST com corpo ilegível = 400. GET nunca muda nada.

### Testes

`t1-cartoes-test` 24 (14 falham antes) · `t2-clique-test` 35 (34) · `revisao/revisao-test` 23 (22; inclui 200 rodadas de cliques, "sim" e link
ao mesmo tempo, nunca dois tickets) · `paridade.mjs` 159 respostas idênticas. Regressão: `botlink-test` 30, `revisao-test` 12,
`r286-servidor-test` 19, `botlink-tela-test` 60, `revisao-tela-test` 9, `botrelato-tela-test` 31 e `grupo-servidor-test` 12 iguais;
`botrelato-test` 23 de 26 (as 3 falhas já existem na `main`).

**Não verificado:** Teams e Power Automate reais — a forma da saída da ação de espera, a troca do cartão, a demora, o celular e as
expressões deste roteiro.

### Texto da novidade, para publicar depois do teste

Não está no app. Quando os botões funcionarem no Teams, acrescente ao topo de `NOVIDADES`, com a data do dia, e suba o `NOV_VER`:

> 🤖 **Os botões do bot do Teams respondem no próprio chat**: ao pedir um ticket, toque em **✅ Criar** ou **✕ Cancelar** e a resposta aparece ali
> mesmo, sem abrir o navegador; no pedido de horas, o **✕ Desistir** também. Só quem pediu consegue usar os botões. O **✓ Confirmar agora** das horas
> continua abrindo o painel, porque o lançamento sai no seu usuário.

---

## 4. R307 — histórico do plano e resposta ao gestor

### Para quem tem o plano

- **💬 Responder** no 📥 Inbox, sem abrir o plano: até 800 caracteres e 5 respostas por decisão.
- **Enviar resposta** manda só o texto; o plano devolvido continua pendente.
- **Responder e reenviar o plano** (só no devolvido) faz as duas coisas, com um segundo clique para confirmar.
- **🕓 Histórico das decisões**, no Inbox e no 📋 Meu Planejamento: cada envio, retirada, reabertura, decisão e resposta. Mostra as 26 semanas mais
  recentes com plano, inclusive as de antes desta entrega, porque o registro já era gravado desde 2026-08-10.
- Num plano aprovado, responder conta como visto.

### Para quem aprova

- Quem decidiu recebe a resposta no Teams e uma notificação sem o texto.
- Na aba Aprovações, o cartão do plano mostra a última decisão e a resposta. **💬 Respostas recentes** lista as dos últimos 14 dias.
- Qualquer gestor lê o histórico e as respostas de qualquer pessoa.

### Como funciona

- Sem SQL novo. A tabela é `jirainsight_plan_hist`; a resposta é uma linha `acao:'resposta'`, que nunca altera o plano.
- `POST /api/config?plan=1 {acao:'historico', accountId?, semana?}`: a pessoa lê o próprio; o de outra, só gestor. Sem e-mail e sem a cópia das atividades.
- `POST /api/config?plan=1 {acao:'responder', chave, texto, rid}`: só o dono, só a decisão atual. `rid` é gerado no navegador; repetir o envio não duplica.
- `meu` ganhou `respostas` e `ultimaResposta` por decisão; `pendencias` ganhou `conversa` por plano e `respostas`.
- `enviar`, `retirar`, `reabrir` e `decidir` devolvem `hist:false` quando o registro falha, sem derrubar a ação.
- Tela em `public/js/04b-plano-historico.js`. O link do aviso é `?v=minhasemana&mpa=aprovacoes`.

### Regras que ficam

1. Dado de fora em **atributo** usa `escA`, nunca `esc` (o `esc` do projeto não escapa aspas).
2. Responder: só o dono, só a decisão atual, com o mesmo `rid` na nova tentativa.
3. O reenvio nunca passa por cima de uma decisão nova: ela encerra o formulário e mostra o motivo novo.
4. Leitura que falha = campo ausente, nunca 0.
5. Confirmação de ação sem volta, em tela nova, fica dentro do modal: o app roda como aba do Teams, onde `window.confirm` pode ser bloqueado.

### Testes

`r307-servidor-test` 57 (51 falham antes) · `r307-tela-test` 99 · `r307-gestor-tela-test` 26 · `r307-mobile-test` 30 (na `main` os blocos
abortam) · `revisao/cor-servidor` 15 (11 falham antes da revisão) · `revisao/cor-tela` 64 (42 falham e blocos abortam antes) ·
`r074-servidor-test` 28 e `r074-tela-test` 34 iguais na `main`. Regressão: `plan80-servidor` 13, `plan80-tela` 26, `botlink-tela` 60, `r286-tela` 38.
Auditorias de celular e iPad sem elemento cortado em `inbox` e `minhasemana`.

Os commits de correção tiveram uma revisão própria, que achou mais um defeito: segurar Enter confirmava o reenvio do plano sozinho. Agora só a
tecla apertada de novo, ou um segundo clique separado, confirma (`revisao-final/tela` 8 e `fix-tela` 8). Emoji composto (👨‍💻) fica inteiro no
texto gravado, e a conferência do parágrafo de IA aceita "Parabéns, você…" e os nomes Jira, Clockwork e Teams (`fix-puro` 4; 2 falham antes).

### Não verificado e limites

- Não verificado: Supabase, Teams e push reais; Safari; sessão da Microsoft sem token.
- Endereço solto (`http://…`) na resposta segue como texto; o Teams pode transformá-lo em link.
- `estado.inbox.planos` não é zerado na troca de identidade.

---

## 5. R329 — resumo de sexta

### O que muda para quem usa

- A mensagem de sexta ganha a linha **Tendência**, com até 4 semanas de horas, % da meta e nota. É cálculo, sem IA, e só aparece quando há ao menos
  uma semana anterior guardada.
- O ⏳ Meu tempo ganha o cartão **📨 O seu resumo de sexta**, só para a própria pessoa e só com o resumo ligado para o time.
- Opcional: um **parágrafo ✨ escrito por IA**, marcado como tal na mensagem.
- A notificação do aparelho não muda: nem tendência, nem parágrafo.

### Quem liga o quê

| O quê | Quem | Onde | Padrão |
|---|---|---|---|
| Resumo da semana | gestor ou admin | ⚙️ Central › ⏰ Lembretes do time | desligado |
| Parágrafo ✨ para o time | gestor ou admin | mesma tela, "✨ Incluir um parágrafo escrito por IA" | desligado |
| O meu resumo e o meu parágrafo | cada pessoa | ⚙️ Central › ⏰ Meus lembretes | ligados, se o time ligou |

Com a caixa da pessoa desmarcada, nada dela vai à IA.

### O que a IA recebe

**Recebe:** horas, meta, % da meta, dias com apontamento, nota, tendência, avisos e dicas calculados pelo painel, e as siglas dos até 3 projetos
com mais horas. **Nunca recebe:** nome, e-mail, conta, chave ou título de ticket, comentário, ou nome por extenso de projeto ou cliente.

### Como funciona

- `mtpIaFatos` monta o que vai à IA. `mtpIaValida` reprova texto com número fora desses fatos ou no papel errado, link, formatação, R$, data, nome
  próprio, sigla desconhecida ou outro idioma. Reprovado = resumo sem parágrafo.
- As chamadas rodam antes do envio e só usam o tempo que sobra depois de reservado o envio de todos: até 8 juntas, 8 s cada, 12 s no total.
- O parágrafo fica guardado em `lbdia_<dia>` com a impressão digital dos fatos (`iaf`), e um reenvio só o reusa se os fatos forem os mesmos.
- Rotas em `/api/config?lemb=1`: `{acao:'hist'}` (só o de quem pede) e `{acao:'testar', qual:'resumo', ia:true}`, que manda um parágrafo fixo de exemplo e nunca chama a IA.
- Preferências: `cfg.lembretes.resumo.ia` (só `true` liga) e `prefs.resumo.ia` (`false` desliga).
- Nenhuma variável nova: usa `ANTHROPIC_API_KEY` (sem ela não há parágrafo, e a ⚙️ avisa) e `ANTHROPIC_MODELO`, opcional.

### Regras que ficam

1. A IA só redige: todo número vem do cálculo, e a validação reprova o que não bate.
2. A IA nunca atrasa além do teto, nunca impede e nunca duplica o envio.
3. O que vai à IA é montado só em `mtpIaFatos`; campo novo ali é decisão de privacidade.
4. Parágrafo guardado só vale com a mesma `iaf`.
5. Sem o time ligar, nenhuma chamada acontece e nenhuma tela muda.

### Testes

Nos testes a IA é sempre falsa. `r329-puro-test` 84 (79 falham antes) · `r329-servidor-test` 43 (39) · `r329-e2e-test` 12 (10) ·
`r329-lemb-tela-test` 48 (15 falham e blocos abortam) · `r329-meutempo-tela-test` 46 (12) · `revisao/rev-test` 28 (22 falham antes da revisão) ·
`revisao/valida-test` 70 (33): 33 de 36 parágrafos bons passam (os 3 recusados têm número por extenso) e 34 de 34 ruins reprovam. Regressão:
`resumo-servidor-test` 35, `lemb-servidor-test` 62, `meutempo-invar-test` 18, `lemb-tela-test` 106. Auditorias de celular e iPad sem elemento cortado
em `config` e `meutempo`.

### Não verificado e limites

- Não verificado: a IA real (demora, qualidade, quantos parágrafos a validação recusa); o cartão do Teams com ✨ e itálico; o Supabase real.
- `ANTHROPIC_API_KEY` existe na Vercel, em Production e Preview (conferido pelo nome em 25/12/2026; o valor não foi lido).
- Afirmação sem número que contradiga os fatos ("as horas vêm subindo") escapa da validação.
- Com mais de cerca de 30 pessoas, a IA pode não ser tentada; todos recebem o resumo sem parágrafo.
- Desligar e religar o resumo do time mantém a escolha anterior da caixa ✨.

---

## 6. Passos manuais

Um ticket `[Manual step]` por passo, no projeto JI.

| Ticket | Tema | Passo | Como saber que deu certo |
|---|---|---|---|
| JI-1018 | R295 | Olhar os registros da Vercel por 3 dias depois do deploy. Com respostas 503 `limite`, baixar `JIRA_PARALELO` para 4 e `CLOCKWORK_PARALELO` para 1 | nenhum 503 `limite` nem 504 `prazo` |
| JI-1019 | R295 | Conferir o recorte por projeto com dados reais (trecho da seção 1) | as duas somas são iguais |
| JI-1020 | R350 | No iPad ou iPhone com o app instalado, abrir o Timesheet do ano, a busca 🎫 em 🌐 e uma dica | a tela carrega inteira, a busca responde e o balão aparece |
| JI-1021 | R334 | Ajustar o fluxo pelo roteiro, criar `TEAMS_BOT_SUBMIT=1` e testar (antes, o JI-870, que já existe); depois do teste, pedir a publicação da novidade | o cartão vira "🎫 Criado …" sem abrir o navegador |
| JI-1022 | R307 | Devolver um plano de teste, responder pelo Inbox e conferir a mensagem do gestor e a aba Aprovações | a resposta aparece nos dois lugares |
| JI-1023 | R329 | Ligar o resumo do time (JI-860, que já existe) e, se quiser, a caixa ✨; usar 🧪 Enviar um exemplo e conferir a primeira sexta | a mensagem chega com a tendência e, se ligado, o parágrafo |

Conferido na Vercel em 25/12/2026, pelo nome das variáveis: `ANTHROPIC_API_KEY`, `TEAMS_BOT_SECRET` e `CRON_SECRET` já existem; `TEAMS_BOT_SUBMIT`
ainda não (é o passo do JI-1021).
