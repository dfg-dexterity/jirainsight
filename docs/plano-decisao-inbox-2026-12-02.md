# 📋 Decisão do plano da semana no 📥 Inbox (R074) — 2026-12-02

Pedido do usuário: avisar a própria pessoa quando o gestor aprova ou devolve o planejamento semanal dela — no 📥 Inbox e no Teams, com o motivo.

## O que mudou para a pessoa

- Quando o gestor **devolve** o plano, o 📥 Inbox ganha (no topo) o cartão **📋 Seu planejamento — decisão do gestor** com o selo `↩ Devolvido`, a semana, **quem devolveu e quando**, a versão do plano e o **motivo** entre aspas. O botão **Corrigir e reenviar →** abre o plano daquela semana.
- Quando o gestor **aprova**, o cartão traz `✅ Aprovado` e os botões **Abrir o plano →** e **✓ Visto**.
- A decisão conta no **selo vermelho** do menu, no contador do Inbox e em um KPI próprio ("📋 Decisões do seu plano"). Vale também no celular e no iPad.
- Na 🏠 Início, o card "📥 Convites e aprovações" não conta de novo a devolução da semana atual, porque ela já aparece em 💬 Aguardando sua resposta e em 📋 Seu planejamento.

## O que mudou para o gestor

- Nada no fluxo de decidir. O aviso de sucesso agora diz que a pessoa vê a decisão no Inbox dela.
- O **comentário da devolução** passa a viajar na mensagem do Teams (veja abaixo).

## Como funciona o "visto"

- Fica **no servidor, por pessoa** (linha `planav_<accountId>` em `jirainsight_config`, nunca na config compartilhada). Marcar num aparelho vale em todos.
- A tela marca na hora (otimista); se o servidor não gravar, desfaz e avisa.
- Cada decisão tem uma chave `planoId|data da decisão`. Se o gestor decidir de novo (por exemplo, devolver outra vez depois de um reenvio), é uma decisão nova e volta a aparecer.
- A lista de vistos guarda no máximo 40 chaves e esquece as de mais de 60 dias.

## Regras

| Decisão | Fica no Inbox até... |
| --- | --- |
| Aprovado | **✓ Visto**, abrir o plano pelo botão, ou **7 dias** |
| Devolvido | você **reenviar** o plano, dispensar no **✕** ou **21 dias** |

- **✕ (devolvido)** só tira o aviso do seu Inbox: o plano continua devolvido até você reenviar.
- **Abrir um plano aprovado** pelo botão já marca como visto; abrir um devolvido **não** marca (ele é pendência).
- Enviar, retirar o envio ou reabrir o plano tira a decisão antiga da lista na hora.
- Se a leitura das decisões falhar, o plano continua abrindo normalmente; só o cartão do Inbox fica de fora até a próxima leitura.

## O que o Teams e o push dizem

Teams (mensagem direta), devolvido:

> ↩ **Plano da semana devolvido**
> Seu plano da semana 01/12 foi devolvido por **Ana Lima**.
> **Motivo:** "Faltou detalhar as horas de quinta e sexta…"
> [Abrir o plano](…)

Teams, aprovado:

> ✅ **Plano da semana aprovado**
> Seu plano da semana 01/12 foi aprovado por **Ana Lima**.
> **Comentário:** "…" (só se o gestor escreveu um)

- O comentário é cortado em **300 caracteres** com "…". O nome é só o nome (e-mail nunca vai).
- O **push** (iPad) continua **sem** o comentário, para não expor texto na tela bloqueada: "↩ Plano devolvido — Seu plano da semana 01/12 foi devolvido — veja o motivo".
- O Inbox não depende do Teams nem do push: mesmo sem webhook configurado, a pessoa vê a decisão ao abrir o painel.

## Servidor

- `api/_lib/planAviso.js`: funções puras (`planDecisoesDe`, `planVistosMescla`, `planTextoTeams`, `planNomeDe`, `PLAN_AVISO`).
- `api/config.js`: `acao:'meu'` devolve `decisoes` (`null` quando não conseguiu ler); `acao:'visto'` grava só a própria linha; `planAvisoMsgs` monta Teams (com comentário) e push (sem). Sem função serverless nova.

## O que ficou para depois (R307)

- Histórico de **todas** as decisões de cada versão do plano (hoje só a mais recente de cada plano vale e some depois de vista ou do prazo).
- Responder ao comentário do gestor direto do Inbox, sem abrir o plano.

## Testes

Scratchpad `plano-r074-r116/`: `r074-servidor-test.mjs` (`node --test`, 21 casos) e `r074-tela-test.mjs` (Playwright, 33 asserções, fixture `servidor-r074.mjs`, `roda.sh 8805`).
