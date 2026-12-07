# Bot do Teams: apontar horas e consultar pelo chat (R116, 2026-12-02)

O bot do Teams criava tickets a partir de uma frase em português. Agora ele também **deixa o apontamento pronto** e **responde quanto você apontou**. Regra de ouro: **o bot nunca grava horas** e nunca guarda o token de ninguém.

## O que a pessoa pode escrever

Apontar (precisa do verbo no início, da **chave do ticket** e do tempo):

- `aponte 2h no COPEL-42`
- `aponte 1h30 no COPEL-42 ontem`
- `aponte 45m em COPEL-42 segunda`
- `lance 2h no COPEL-42 28/11: reunião de alinhamento` (o que vem depois dos dois-pontos é o comentário do worklog)
- tempos aceitos: `2h`, `1h30`, `45m`, `1:30`, `meia hora`; dia: `hoje` (padrão), `ontem`, `anteontem`, dia da semana, `dia 28`, `28/11`, `28/11/2026`.

Consultar (vale em qualquer conversa ou canal):

- `quanto eu apontei hoje?` · `ontem` · `na semana` · `semana passada` · `no dia 28/11`
- `minhas horas`, `meu dia`

Texto **sem a chave do ticket** continua indo para a criação de ticket, como antes.

## O que o bot responde

Pedido de apontamento válido:

```
⏱ Falta 1 clique — 2h em COPEL-42
**Ajuste do relatório de faturamento**
📅 Dia: **ontem (01/12)**
Deixei pronto no seu 📥 Inbox. Confirme lá e o worklog sai no **SEU** usuário (eu não guardo o seu token).
⏳ Total do dia com este lançamento: **5h** (apontado 3h).
[Confirmar no painel]
```

Na tela, o convite aparece no 📥 Inbox (e no ⏱ Apontar) com o selo **🤖 pedido seu no Teams**. Confirmar com 1 clique grava o worklog no usuário da pessoa, passando pela trava do planejamento; ✕ recusa.

Consulta:

```
📊 Suas horas — hoje (02/12)
**Total: 6h15 de 8h (meta do dia)**
• COPEL-42 — 4h · Ajuste do relatório
• COPEL-50 — 2h15 · ...
_O Clockwork pode levar alguns minutos para mostrar um lançamento novo._
```

Quando não dá: "🤖 Não apontei" com o motivo (ticket não encontrado, tempo fora de 1 min–24 h, dia futuro, mais de 30 dias atrás, dia passaria de 24 h). Pedido repetido em 10 minutos não duplica: o bot diz "Já está no seu Inbox".

## O que o fluxo do Power Automate envia

`POST /api/teams` (rota do bot) com `Authorization: Bearer <segredo do bot>` e o corpo:

```json
{
  "bot": {
    "texto": "aponte 2h no COPEL-42 ontem",
    "usuario": { "nome": "Fulana de Tal", "email": "fulana@exemplo.com.br" }
  }
}
```

A resposta é o cartão (`titulo`, `linhas`, `acoes`) que o fluxo publica no chat.

## Nota de confiança

O e-mail de quem pede vem do fluxo do Power Automate, autenticado pelo segredo do bot. Quem tiver o segredo poderia se passar por outra pessoa. Neste desenho o pior caso é **um convite pendente** no Inbox da vítima, que ela recusa com ✕; nenhuma hora é gravada sem o clique dela e a consulta só mostra horas que já aparecem no ranking.

## Fora desta entrega

- **R308** — lançar direto pelo Clockwork depois do "sim" no chat (zero cliques): exige `CLOCKWORK_ESCRITA=1` validado, pula a trava do planejamento e, com o segredo vazado, permitiria lançar horas como qualquer pessoa. Decisão pendente.
- **R309** — apontar sem a chave do ticket, várias linhas numa frase e "o de sempre".
- **R004 / R118** — a cobrança individual do apontamento (a responder no chat) fica nesses itens, que agora citam o bot.

## Arquivos

`api/_lib/botHoras.js` (intenção, validações, cartões), `api/apontar.js` (`conviteProprio`, `convitesPendentesDe`, `origem:'bot'`), `api/teams.js` (só a seção do bot), `public/js/19-mencoes-inbox-analytics.js` e `13-apontar.js` (selo), `public/css/app.css` (`.cv-bot`).
