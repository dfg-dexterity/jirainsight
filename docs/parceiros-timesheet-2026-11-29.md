# 🤝 Parceiros → contrato → projeto → timesheet (2026-11-29)

## O pedido

> Implementar um módulo de gestão de contratos de parceiros, alocação de projetos e timesheet (realizado e previsto):
> 1. cadastro de contratos vinculados a um **parceiro** (seleção ou cadastro), com **vigência** (início e fim), **apuração mensal**,
>    **prazo de pagamento** e **conta bancária vinculada**;
> 2. contrato vinculado a **um ou mais projetos**, e dentro do projeto alocar **profissionais**;
> 3. **grade diária por projeto** como timesheet + planejamento: por dia, **horas realizadas** e **horas previstas**;
> 4. editar a **minha alocação** com facilidade, **num dia** ou **em lote** para um período.
>
> Critério de aceite: não gerar telas estáticas — a lógica conecta Parceiro → Contrato → Projeto → Apontamentos diários
> (realizado/previsto) e a edição por dia ou período atualiza os totais automaticamente.

## Por que as entregas anteriores não atendiam

O módulo tinha sido construído **a partir da nota fiscal** (contrato → período de faturamento → horas do período → Odoo → caixa).
O pedido é **a partir do dia de trabalho** (projeto → profissional → dia → previsto/realizado).

| Pedido | Como estava | Como ficou |
| --- | --- | --- |
| Parceiro (seleção ou cadastro) | texto livre no contrato | cadastro próprio `PA-001…`, escolhido ou criado no formulário |
| Conta bancária | texto livre | cadastro das contas da Dexterity, escolhida no contrato |
| Vigência, apuração, pagamento | campos soltos, fim opcional | passo ② do formulário, obrigatórios conferidos campo a campo |
| Contrato ↔ projetos | chave do Jira digitada no fim de uma gaveta | seletor do projeto do Jira no passo ③ |
| Profissionais no projeto | gaveta separada, por pessoa | "👥 Profissionais alocados" dentro de cada projeto |
| Grade diária | dia × projeto, um número só (previsto do projeto) | 🗓 projeto × profissional × dia, previsto **e** realizado |
| Realizado do dia | não existia (o importador descartava dia e pessoa) | digitado na grade, trazido do Jira ou da planilha do parceiro |
| Minha alocação / lote | não existia | 🙋 Minha alocação, seleção arrastando e "Aplicar por datas" |

## Como funciona

```mermaid
flowchart LR
  P["🏢 Parceiro (PA-001)"] --> C["📄 Contrato (PC-001)<br/>vigência · fechamento · prazo · conta"]
  K["🏦 Conta da Dexterity"] --> C
  C --> F1["🗂 Projeto ACME"]
  C --> F2["🗂 Projeto AMSX"]
  F1 --> A1["👥 Ana 4h/dia"]
  F1 --> A2["👥 Bia 8h/dia"]
  F2 --> A3["👥 Bia 2h/dia"]
  A1 --> G["🗓 Grade: P (previsto) · R (realizado) por dia"]
  A2 --> G
  A3 --> G
  G --> T["Totais da linha, do dia, do projeto e do ciclo"]
  T --> N["✔ Apurar pelo timesheet → vai para a nota / Odoo / caixa"]
```

- **Previsto** = o automático do trecho de alocação (h/dia útil), com exceções por dia (`rec.dias`). Mexer num dia muda o total do
  projeto no ciclo e o que "vai para a nota" — pela mesma conta (`pcFrPrevisto`) que alimenta a ordem do Odoo, as notas e o caixa.
- **Realizado** = o que cada pessoa lança (linhas `pcr_<contrato>_<mês>` no servidor, uma célula por projeto × pessoa × dia). As horas
  do Jira aparecem como dica (▫) e podem ser trazidas; a planilha aprovada do parceiro também preenche os dias (e pergunta antes de
  trocar um dia digitado com outro valor).
- **Nota**: o realizado só vira apuração quando alguém clica **✔ Apurar pelo timesheet** no ciclo.
- **Quem edita**: cada pessoa, as próprias horas; gestor, negócio e admin, as de todos (conferido no servidor para o realizado).

## Onde está

- **Negócio › 📑 Contratos › 🤝 Parceiros** — contratos agrupados por parceiro, ＋ Novo contrato em 3 passos, projetos e equipe.
- **Negócio › 📑 Contratos › 🗓 Alocação e timesheet** — a grade.
- **👤 Meu trabalho › 🗓 Lançar minhas horas em projeto de parceiro** — a grade só com as suas linhas, em todos os contratos.
- **🏠 Início** — "🗓 Horas de parceiro sem lançar" quando há dia útil passado do ciclo sem realizado.

## Testes

| Teste | O que cobre | Resultado |
| --- | --- | --- |
| `parc-servidor-test` (node, handler real) | rota `?parc`, permissões, regras, concorrência | 45 |
| `parc-modelo-test` (node + vm) | invariância dos números contra a versão anterior, previsto por pessoa, grade | 148 |
| `parc-grade-test` (Playwright) | grade, edição pontual e em lote, totais, minha alocação, celular e iPad | 170 |
| `parc-cadastro-test` (Playwright) | parceiro, contrato em 3 passos, conta, projetos, alocação, migração | 116 |
| `parc-fontes-test` (Playwright) | planilha → realizado por dia, apuração igual, ✔ Apurar pelo timesheet | 75 |
| `parc-digitado-test` (Playwright) | a planilha não troca em silêncio o dia digitado | 10 |
| `parc-e2e-test` (Playwright, duas pessoas) | os 13 passos do critério de aceite | ver a entrega |

## Ficou de fora (roadmap)

R039 (copiar o ciclo anterior e transformar exceções em trecho), R045 (conferir o previsto e os cadastros no servidor), R299
(lançamentos órfãos), R300 (tabela própria com histórico), R301 (lembrete do ciclo), R302 (realizado → apontamento no Jira), R303
(capacidade), R304 (subcontratação, conta "pagar"), R305 (visão do parceiro inteiro).
