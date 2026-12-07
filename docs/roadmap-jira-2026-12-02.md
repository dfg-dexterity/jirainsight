# 🎫 Roadmap no Jira e o aviso no Teams (2026-12-02)

## O que a sincronização faz

Cada item do 🗺️ Roadmap do app (`const ROADMAP`, `public/js/05-novidades-roadmap.js`) tem **uma História no projeto JI**, dentro do épico da área
(JI-303..JI-310), com o resumo `R### <título>` e os rótulos `dexterity-hub`, `roadmap` e `roadmap-R###`. A rota
`POST /api/teams?tipo=roadmap-jira` (exige `CRON_SECRET`) mantém as Histórias em dia, e quem a chama é o job `jira` do workflow
`.github/workflows/roadmap-notion.yml`: depois de cada deploy na `main` e uma vez por dia.

| O que muda no app | O que a sincronização faz no Jira |
| --- | --- |
| Item novo no array | cria a História no épico Plataforma (JI-307) com o rótulo `sem-area` |
| Título ou descrição reescritos | reescreve o resumo e a descrição (só acima da primeira `---`) |
| Estágio `fazendo` | move a História para "Fazendo" (nunca rebaixa uma que já está andando) |
| Estágio `avaliacao` | liga o rótulo `em-avaliacao` (só em História que ainda não começou) |
| Item entregue (saiu do array e está em `saidas`) | fecha como Feito com resolução de Feito |
| Item removido sem ser feito (em `saidas`, História "A fazer") | rótulo `cancelado`, Feito com resolução "Won't Do" |
| Item cancelado que voltou ao array | reabre a História e limpa a resolução |

A lista de `saidas` vem do diff do `ROADMAP` entre o commit anterior e o atual (`scripts/roadmap-jira-payload.mjs --antes REF`).
História aberta que não está no array e não está em `saidas` fica intocada (só gera aviso `foraDoArray`).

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
4. **JI-528** — criar o status **Cancelado** no fluxo do JI (R240); enquanto não existe, o cancelado é Feito + "Won't Do" + rótulo `cancelado`.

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
- História em **Feito** nunca é mexida, exceto a com rótulo `cancelado` que voltou ao array (reabrir).
- História aberta fora do array e fora de `saidas` fica como está.
- Título e descrição do roadmap nunca vão em log, resposta da rota ou mensagem do Teams.
