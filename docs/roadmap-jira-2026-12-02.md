# 🎫 Roadmap no Jira e o aviso no Teams (2026-12-02)

> **Atualizado em 2026-12-25 (R240):** o fluxo do projeto JI mudou em 2026-12-22 e a sincronização passou a escolher a transição pelo
> **status de destino**, não mais por id fixo. O item que não vamos fazer vai para o status **Cancelado**. Veja "Transições por destino".

## O que a sincronização faz

Cada item do 🗺️ Roadmap do app (`const ROADMAP`, `public/js/05-novidades-roadmap.js`) tem **uma História no projeto JI**, dentro do épico da área
(JI-303..JI-310), com o resumo `R### <título>` e os rótulos `dexterity-hub`, `roadmap` e `roadmap-R###`. A rota
`POST /api/teams?tipo=roadmap-jira` (exige `CRON_SECRET`) mantém as Histórias em dia, e quem a chama é o job `jira` do workflow
`.github/workflows/roadmap-notion.yml`: depois de cada deploy na `main` e uma vez por dia.

| O que muda no app | O que a sincronização faz no Jira |
| --- | --- |
| Item novo no array | cria a História no épico Plataforma (JI-307) com o rótulo `sem-area` |
| Título ou descrição reescritos | reescreve o resumo e a descrição (só acima da primeira `---`) |
| Estágio `fazendo` | move a História de "A fazer" para "Em andamento" (nunca rebaixa uma que já está andando) |
| Estágio `avaliacao` | liga o rótulo `em-avaliacao` (só em História que ainda não começou) |
| Item entregue (saiu do array e está em `saidas`, História em andamento) | fecha direto como **Concluído** ("Concluir sem validação"; o fluxo grava a resolução) |
| Item removido sem ser feito (em `saidas`, História "A fazer") | status **Cancelado**, com o "Motivo do cancelamento" preenchido (o fluxo grava a resolução "Won't Do"); sem rótulo |
| Item cancelado que voltou ao array | reabre a História ("Reativar" → "A fazer"), limpa a resolução e tira o rótulo `cancelado`, se houver |

A lista de `saidas` vem do diff do `ROADMAP` entre o commit anterior e o atual (`scripts/roadmap-jira-payload.mjs --antes REF`).
História aberta que não está no array e não está em `saidas` fica intocada (só gera aviso `foraDoArray`).

## Transições por destino (2026-12-25)

A sincronização não guarda mais nenhum id de transição. Antes de mudar o status de uma História ela lê as transições **daquela História**
(`GET /rest/api/3/issue/{chave}/transitions`) e escolhe pelo status de destino:

| O que a sincronização quer | Transição escolhida | No fluxo de hoje do JI |
| --- | --- | --- |
| pôr em andamento | destino de categoria "em andamento" chamado "Em andamento" (ou "Fazendo"/"In progress"). Só pelo nome: "Aguardando retorno" e "Em Validação" são da mesma categoria e nunca são escolhidos | 11 "Iniciar" |
| concluir (`entregue`) | destino de categoria "concluído" cujo nome não é de cancelamento | 51 "Concluir sem validação"; de "Em Validação", 31 "Aprovar" |
| cancelar | destino de categoria "concluído" cujo nome contém "cancel" | 101 "Cancelar" |
| reabrir | destino de categoria "a fazer"; se não houver, o de "em andamento" | de Cancelado, 91 "Reativar"; de Concluído, 81 "Reabrir" (volta para "Em andamento") |

Fluxo do JI lido em 2026-12-25 (o mesmo dos projetos DD e COP):

| De | Transições disponíveis |
| --- | --- |
| A fazer | 11 Iniciar → Em andamento · 101 Cancelar → Cancelado · 61 Aguardar retorno → Aguardando retorno |
| Em andamento | 21 Enviar para validação → Em Validação · 51 Concluir sem validação → Concluído · 101 Cancelar · 61 Aguardar retorno |
| Em Validação | 31 Aprovar → Concluído · 41 Devolver para ajustes → Em andamento · 101 Cancelar · 61 Aguardar retorno |
| Aguardando retorno | 71 Retomar → Em andamento · 101 Cancelar |
| Concluído | 81 Reabrir → Em andamento |
| Cancelado | 91 Reativar → A fazer |

Regras que ficam:

- **Sem transição disponível = aviso, nunca erro.** A História fica como está, a resposta soma `avisos.semTransicao` e lista o id em
  `ids.semTransicao`; a ação não entra nas contagens nem no aviso do Teams, e os outros itens seguem. Exemplo: item que saiu do array com a
  História em "Aguardando retorno" (dali só se retoma ou se cancela). A História que saiu do array e ficou aberta reaparece nas rodadas
  seguintes como aviso `foraDoArray`, até alguém resolver à mão. Exceção: um item novo que já entra como "fazendo" tem a História criada (e
  contada); o aviso é só da ida para em andamento, que a próxima rodada refaz.
- **As saídas vão primeiro.** `entregue` e `cancelar` só existem na rodada do deploy, então abrem o plano; a que não couber no tempo da função é
  adiada sozinha (`avisos.adiadas`, a CI repete) e não segura as outras ações.
- **O app manda no estágio.** Quem cancela no Jira um item que continua no roadmap do app vê a História reabrir na rodada seguinte. Para cancelar,
  tire o item do roadmap do app.
- **Cancelamento:** no fluxo com o status Cancelado nenhum rótulo é posto. O texto vai no campo "Motivo do cancelamento" da tela da transição;
  se o Jira recusar o campo, a transição é repetida sem ele (`avisos.semMotivo`). Num fluxo sem Cancelado vale a regra antiga (concluído +
  resolução "Won't Do" + rótulo `cancelado`), com o rótulo posto **depois** de a transição dar certo.
- **Cancelada** é a História no status Cancelado **ou** a concluída com o rótulo `cancelado` (as duas de antes da mudança: JI-350 e JI-334).
- **Reabrir uma cancelada à moda antiga** (Concluído + rótulo) leva a História para "Em andamento", porque o fluxo não tem volta de Concluído
  para "A fazer" (`avisos.reabertaEmAndamento`); ela não ganha o rótulo `em-avaliacao`, que é só de quem ainda não começou.
- **Reabertura sem transição, ou que falha:** aviso `semTransicao` (ou erro) e o resto do plano daquela História (rótulo, resumo, descrição)
  espera a próxima rodada. História encerrada não é mexida.
- **Resolução ao reabrir:** a tela de edição do JI não tem o campo Resolução (lido em 2026-12-25), então o Jira deve recusar a limpeza feita pela
  sincronização (`avisos.semLimparResolucao`). Para a História reaberta não ficar "resolvida", as transições "Reativar" e "Reabrir" precisam
  limpar a resolução numa pós-função do fluxo. Tirar o rótulo antigo também é melhor esforço (`avisos.semTirarRotulo`).
- **Testes:** `tests/roadmap-jira.test.mjs` (`npm test`, dentro do `npm run check`) roda a lib contra um Jira falso por HTTP
  (`tests/jira-falso.mjs`) com o fluxo de hoje e com o antigo (transições globais 11/21/31/41, sem Cancelado): o código tem de funcionar nos dois.
- **Não conferido no Jira real:** nenhuma escrita foi feita pelo código novo antes do deploy. As transições foram **lidas** no Jira em
  2026-12-25; o envio do "Motivo do cancelamento" e a limpeza da resolução ao reativar só rodaram no Jira falso.
- Cada ação continua limitada a 6 chamadas ao Jira (6 × 8 s cabem nos 55 s da função).

## O aviso no Teams (R243)

O dono do roadmap (o responsável das Histórias, hoje o Diego) recebe **uma mensagem direta no Teams** quando uma chamada que **escreve**:

- cancela uma ou mais Histórias;
- reabre uma ou mais;
- fecha uma ou mais como entregues (saída por `saidas`);
- é **bloqueada pelo freio** (409: saídas acima de 15 ou 20% das Histórias, ou reescritas acima de 25);
- cria **10 ou mais** Histórias de uma vez.

A mensagem leva só ids `R###`, chaves `JI-n`, contagens e o link de uma busca no Jira. **Nunca** título, descrição ou segredo.

Exemplo de aviso normal:

> **🎫 Roadmap → Jira: 2 cancelada(s) · 1 reaberta(s) · 3 entregue(s)**
>
> **Canceladas (2):** R901 (JI-701), R902 (JI-702)
>
> **Reabertas (1):** R903 (JI-703)
>
> **Fechadas como entregues (3) — confira a entrega:** R904 (JI-704), R905 (JI-705), R906 (JI-706)
>
> [Abrir as Histórias do roadmap no Jira](https://dexterityit.atlassian.net/issues/?jql=...)

Exemplo de aviso do freio:

> **⛔ Roadmap → Jira: sincronização BLOQUEADA (18 saídas | 0 reescritas de uma vez)**
>
> **Nada foi gravado.** O corpo pedia 18 saídas em 210 Histórias — acima do limite. Ids: R901, R902, R903 … +15. Se foi de propósito, repita com forcar=1; senão confira o array ROADMAP (item removido sem querer? array truncado?).
>
> [Abrir as Histórias do roadmap no Jira](https://dexterityit.atlassian.net/issues/?jql=...)

Regras do aviso:

- **Só em chamada que escreve.** Com `dry=1` nada é enviado nem gravado; a resposta traz `aviso.previa` com o título e o texto que sairiam.
- **Sem repetição.** Cancelar, reabrir e entregar são únicos por natureza (a História só muda uma vez). O freio repete enquanto o corpo repetir, então o aviso sai uma vez por combinação de motivo + ids e por dia.
- **Sem perda.** Se o Teams estiver fora ou faltar tempo, os ids ficam em `teams_estado.roadmapJiraAviso.pend` e entram no aviso da próxima chamada que escrever.
- **Nunca derruba a sincronização.** A resposta ganha `aviso:{enviado, motivo, n}`. Motivos: vazio (enviado), `dry`, `nada`, `freio-ja-avisado`, `sem-tempo`, `tempo`, `sem-webhook`, `sem-email`, `falha`, `erro`. A CI imprime o resumo e, quando o aviso não saiu, uma linha `::warning::`.
- **Quem recebe.** `ROADMAP_JIRA_RESPONSAVEL` (accountId) e, opcional, `ROADMAP_AVISO_EMAIL` (dispensa a busca do e-mail no Jira). Usa o mesmo fluxo `TEAMS_DM_WEBHOOK_URL` dos convites.

## Como ligar (ordem)

1. **JI-525** — criar o secret `CRON_SECRET` no repositório do GitHub (o mesmo valor da Vercel, que já tem `CRON_SECRET` e `TEAMS_DM_WEBHOOK_URL`).
2. **JI-526** — depois do merge e do deploy, rodar o job `jira` à mão (Actions › workflow_dispatch, `dry=1`, que é o padrão). No log, conferir:
   - `contagens` (criar, adotar, desc, resumo, entregue, cancelar, reabrir, erros) e os ids de cada ação;
   - `avisos` (por exemplo `foraDoArray`, `semRegua`);
   - `aviso.previa`, que mostra o texto exato que o dono receberia, e `aviso.n`.
3. **JI-527** — criar a variável do repositório `ROADMAP_JIRA_ESCREVER=1` (Settings › Variables). Só então a CI passa a escrever.
4. **JI-528** — criar o status **Cancelado** no fluxo do JI (R240). **Feito em 2026-12-22**; desde 2026-12-25 a sincronização usa o status.

Sem a variável, a CI chama sempre com `dry=1` e só imprime contagens e ids.

## O que a primeira rodada real vai fazer

- **Cerca de 60 criações** no JI-307, com `sem-area`: itens do roadmap que ainda não tinham História. O aviso dirá "60 criada(s)" (acima do mínimo de 10). Não há teto de criação nesta primeira rodada; a classificação por área vem depois (R242). A criação é feita em várias chamadas, porque a função tem 60 s.
- **Cerca de 210 adoções**, em 2 ou 3 chamadas: as Histórias da carga de novembro não têm a propriedade `dexhub.roadmap`; a sincronização só grava o hash do texto de hoje, sem reescrever.
- **20 descrições e 7 títulos** que mudaram no app desde 2026-11-18 ficam com o texto de novembro no Jira até o item mudar de novo (**R306**: reescrita única das adotadas cujo texto difere).
- **JI-532** é fechada à mão na entrega.

## O que nunca acontece

- Nenhuma História, subtarefa ou comentário é apagado.
- Nenhum worklog é criado ou alterado.
- Épico e responsável não são tocados.
- História **concluída** (Concluído ou Cancelado) nunca é mexida, exceto a cancelada (status Cancelado ou rótulo `cancelado`) cujo item voltou ao array (reabrir).
- História aberta fora do array e fora de `saidas` fica como está.
- Título e descrição do roadmap nunca vão em log, resposta da rota ou mensagem do Teams.
