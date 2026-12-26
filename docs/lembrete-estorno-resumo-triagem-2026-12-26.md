# Lembrete das horas do dia e agendador, estorno de reunião, resumo do dia e fila de triagem (2026-12-26)

Quatro sugestões de Jéssica Cavalheiro: R004 (GitHub #92), R363 (GitHub #266), R317 (GitHub #94) e R319 (GitHub #98, #99 e #104).

## Decisões do usuário

| Tema | Decisão |
|---|---|
| Triagem — onde mora o motivo | no ticket do Jira: rótulo com a data da revisão e, quando há explicação, um comentário |
| Triagem — posto de lado conta como parado? | não: sai da conta e da cobrança, numa linha à parte, e volta sozinho na data |
| Resumo do dia — nomes de quem não apontou | no texto copiado, na mensagem direta e no canal dos gestores; no canal do time, só a contagem |
| Estorno — o que a pessoa pode apagar | os da reunião já vêm marcados; os outros dela naquele ticket e dia aparecem desmarcados |

O resto seguiu a recomendação do plano, avisado ao usuário: lembrete nasce desligado, 17:30 e abaixo de 6h, cada um muda o seu; convite
pendente não conta como hora, mas aparece na mensagem; o disparo do GitHub fica de reserva por uma semana; só quem tem horas é avisado da
reunião que não aconteceu, uma vez, e as reuniões antigas não disparam nada sozinhas; o resumo começa em "Só para mim" e não tem versão
automática; na triagem qualquer pessoa classifica, e encerrar em lote é de gestor, admin ou gerente do projeto.

## 1. Agendador (R004)

**O que estava errado.** O GitHub disparava o agendamento de 1 a 4 vezes por dia (deviam ser cerca de 28) e metade das execuções morria nos
60 segundos da função. Ranking, lembretes, relatório de sexta e fotos dependiam disso.

**Como ficou.** `crons` no `vercel.json` (os mesmos horários do workflow, em UTC), `maxDuration` de 300 s em `api/teams.js` e:

- **Trava** (`api/_lib/tique.js`, linha `cron_tique`): só uma rodada por vez. Vence sozinha em 330 s, é solta em toda saída e guarda as últimas 60
  rodadas com o tempo de cada fase; a que morreu no meio aparece com `morto:true`.
- **Reconhecimento pelo cabeçalho** (`x-vercel-cron-schedule` ou `user-agent: vercel-cron`): um GET do agendador nunca vira o envio manual do ranking,
  mesmo que a Vercel não repasse a query.
- **Nenhuma mensagem se repete** (`api/_lib/envio.js`): a marca é gravada antes do envio. Só se tenta de novo o que com certeza não chegou; sem
  resposta conta como enviado.

| Envio | Proteção |
|---|---|
| Cartões do canal (ranking, resumo IA, prioridades, sexta) | carimbo antes; até 3 tentativas por dia, só quando o Teams responde com erro (`teams_estado.cartoes`) |
| Mensagem de sexta ao gerente | reenvio só a quem não recebeu, até 2 vezes |
| Bloqueios | a chave guarda em `falta` quem não recebeu; só essa pessoa é tentada de novo, até 2 tentativas por dia no total (`tent`) |
| Lembretes e resumo pessoal | marca por pessoa e dia (`lbdia_`), até 2 tentativas, nunca depois de "sem resposta" |

**Como ler o que aconteceu.** Nos registros da Vercel de `/api/teams`: `[cron] <fase> começou aos N ms` e `[cron] <fase> levou N ms`. Fase com "começou" e
sem "levou" é a que estourou. A resposta traz `ms.fases` e só contagens: antes, o relatório de sexta e o alerta da agenda devolviam nomes, e
essa resposta vai para o registro público do GitHub. As 70 execuções conferidas (26/10 a 26/12) não tinham e-mail nem identificador de conta.

## 2. 🌙 Lembrete das horas do dia (R004)

`LEMB_TIPOS.fim` em `api/_lib/lembretes.js`. Público, janela de 150 minutos e marca iguais aos do lembrete de planejar.

- **Limite:** o da pessoa, senão o do time, senão 6h; nunca acima da meta do dia. Tolerância de 5 minutos.
- **Horas:** direto do Clockwork na hora do envio. Se alguém apontou pelo app há menos de 90 s, espera. Falha, lista cortada ou sete dias sem nenhum
  apontamento do time = leitura ruim, e ninguém é avisado.
- **Gestor:** só a contagem no cartão do dia seguinte.

Manual: `GET /api/teams?tipo=lembretes&qual=fim&dry=1` com o segredo.

## 3. ⏱ Horas de reunião que não aconteceu (R363)

É o **único** caminho do Hub que apaga apontamento: `POST /api/apontar {estornar}`, com o token da própria pessoa. Antes de cada um, o servidor confere
que a reunião segue registrada como não realizada, que o apontamento é da pessoa, daquele ticket e daquele dia (São Paulo) e que os minutos e a hora
são os que ela viu; grava a cópia; e só então apaga.

| Classe | Quando | Nasce |
|---|---|---|
| certo | é o apontamento de um convite desta reunião | marcado |
| provável | o comentário é "Reunião: título" | marcado |
| dúvida | igual, mas há reuniões iguais em outra hora ou dia | desmarcado |
| candidato | outro lançamento da pessoa no ticket e dia | desmarcado |

A cópia fica 30 dias na linha `aghr_<conta>` (só a própria pessoa lê) e **↩ Relançar** recria no ticket e no dia de onde saiu. Aviso: quem tem horas recebe uma vez
no Teams e no 📥 Inbox, que oferece "Ver e estornar" ou "Manter as horas".

## 4. 📰 Resumo do dia (R317)

`api/_lib/resumoDia.js` calcula, escreve, assina e publica; a rota é `POST /api/config?resumodia=1`.

- **Sem gestão** = ticket que recebeu horas no dia e está "A fazer", sem responsável, vencido ou já concluído antes do dia.
- **Publicar não tem volta**, então: prévia assinada por 20 minutos (o servidor só publica o que ele montou e a pessoa viu), confirmação dentro do modal, marca
  `rdg_<dia>` antes do envio e o mesmo pedido nunca sai duas vezes. O mesmo resumo no mesmo canal pergunta antes de repetir.
- **Canal do time:** sem nomes e sem títulos de ticket. Nunca R$, e-mail ou marcação.
- **Quem publica em canal:** gestor, admin ou o gerente de todos os projetos do recorte, conferido no servidor. "Só para mim" é de qualquer pessoa.
- **Canal dos gestores:** aparece desabilitado enquanto `TEAMS_GESTORES_WEBHOOK_URL` não existir na Vercel.

## 5. 🧟 Fila de triagem (R319)

Entram os tickets abertos **com horas** e pelo menos um sinal: sem responsável, sem descrição, status sem mudar há 30, 90 ou 180 dias, ou revisão vencida.
Administrativos ficam de fora, com a contagem e uma caixa para incluir.

- **No Jira:** `triagem-fantasma`, `triagem-esquecido`, `triagem-despriorizado` ou `triagem-backlog`, mais `triagem-revisar-AAAA-MM-DD`. O comentário começa por
  "🧟 Triagem · …" e só existe quando acrescenta algo; em projeto AMS sai como nota interna e, sem conseguir ler a categoria do projeto, não sai.
- **"Sem mudar de status há N dias"** é uma consulta em lote. A mudança de fluxo de **21/12/2026** alterou o status de cerca de 1.500 tickets de uma vez e é
  ignorada. Outra migração assim: pôr o dia em `TRIAGEM_IGNORA_DIAS`, que soma ao de 21/12.
- **Encerrar:** Concluído ou Cancelado. O destino só é escolhido sozinho quando o nome do status é claramente de conclusão; em projetos com outros nomes (Ganha e
  Perdida no PV, No ar no MKT) a pessoa escolhe.
- **Postos de lado** (⏸ e 📦 com revisão no futuro) saem dos parados na 🧭 Pendências, na 🧭 Meus projetos e nas fotos novas.

## O que não foi verificado

- O cron da Vercel nunca rodou neste projeto: o primeiro deploy é o teste.
- Apagar apontamento em ticket Cancelado e a permissão "Excluir os próprios registros de trabalho" em cada projeto.
- Mensagens e cartões no Teams real, atraso do Clockwork, Safari e iPad reais.
- A demora real da fila de triagem com os cerca de 500 tickets e o fuso da conta de serviço na consulta.
- Notificação do aparelho: não sai enquanto as chaves `VAPID_*` não existirem na Vercel.
