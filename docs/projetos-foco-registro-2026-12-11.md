# 📁 Projeto em foco × 🗂 Carteira e 📌 registro semanal do status report (2026-12-11)

Pedido do usuário (2026-12-11): *"separe melhor na visão da entrega a visão de um projeto: a ficha, o portfólio e a Ficha sempre focados em um projeto; o Meus projetos é uma visão de vários projetos, a mesma coisa que o Marcos e Cronograma; no status report registrar um resumo como principais riscos e atividades para a próxima semana, tudo gravado para consultas posteriores"*.

Planejado por um modelo e executado por outro mais barato em 5 tarefas (T1 servidor do registro, T2 projeto em foco, T3 registrar e consultar, T4 🧭 Meus projetos e auditorias, T5 entrega textual).

## 1. Diagnóstico

- O grupo de abas `projetos` misturava telas de UM projeto (ficha, cronograma, status report, pendências) e de VÁRIOS (🧭 Meus projetos, o consolidado), e cada aba guardava o SEU projeto em campo, URL e memória diferentes: trocar de aba podia trocar de projeto sem a pessoa pedir.
- A vista `projetos` era o consolidado OU a ficha; a ficha só desenhava depois de o consolidado de todos os projetos chegar e **nunca ia para a URL** (o F5 voltava ao consolidado). Defeito corrigido no caminho.
- O status report guardava só a situação (`sr_<KEY>`): uma linha que cada "Salvar" sobrescreve, com as 12 últimas versões do texto. Não havia o registro de uma semana (riscos e atividades da próxima semana) para consultar depois.

## 2. Decisões do usuário (todas as recomendadas)

- **D1** dois grupos de abas e duas seções no menu — 🗂 **Carteira** (🧭 Meus projetos · 🗂 Portfólio) e 📁 **Projeto** (📁 Ficha · 📅 Marcos e Cronograma · 📋 Status report · 🧭 Pendências) — com UMA barra "📁 Projeto em foco" comum às quatro abas do projeto.
- **D2** Marcos e Cronograma só do projeto em foco (os marcos da carteira ficam para o R354).
- **D3** um registro por projeto e por semana (segunda a domingo), refazível na semana corrente e na anterior; registrar também atualiza a situação do projeto (caixa desmarcável).
- **D4** bloco 📚 Registros no 📋 Status report (linha do tempo, abrir, comparar com o anterior, copiar, imprimir) e último registro na 🧭 Meus projetos; **sem poda**.

Premissas avisadas: ler registros **exige identidade**; os números do registro são os que a tela tinha na hora (o servidor confere o formato, não recalcula) e o registro da semana anterior é marcado `retro`; `CKP_PESOS` e `ckpUrgencia` **não mudaram**; `?v=projetos` sem `fp` abre o 🗂 Portfólio (era o que ele abria sempre).

## 3. Desenho

### Vistas e menu
`projetos` = só a ficha do projeto em foco (sem foco: estado vazio com escolha); `portfolio` (nova) = o consolidado, sem mudar número; `cockpit` é a tela principal do grupo Carteira. `ABAS` ganhou os grupos `cockpit` (Meus projetos · Portfólio) e `projetos` (Ficha · Cronograma · Status report · Pendências); o menu Entrega tem as seções "Carteira · vários projetos" e "Projeto · um por vez (o projeto em foco)"; NAVCAT ganhou `portfolio`. Links antigos (`?v=projetos` sem `fp`, `cproj`, `srproj`, `gproj`/`proj`) continuam lidos.

### Projeto em foco — `public/js/02c-projeto-foco.js` (prefixo `pf`)
- `pfProj()` leitor (foco da sessão › memória `jirainsight_proj_foco_v1` › 1º projeto que a pessoa gerencia); **`pfSet(k, o)`** único escritor (propaga ao campo de cada tela); `pfSincroniza(v)` no `render()` como rede de segurança de quem ainda escreve direto no campo; `PF_VISTAS=['projetos','cronograma','statusrep','gp']`; `estado.gp.varios` (modo vários da 🧭 Pendências); barra `#pf-barra` (`#pf-proj`, `[data-pf-trocar]`, `[data-pf-carteira]`); estado vazio `[data-pf-vazio]`, `[data-pf-escolhe]`.
- URL: `fp=KEY` (+ `pfa=<aba>` na ficha) nas quatro vistas; `cproj`/`srproj` deixam de ser gravados (continuam lidos); `gproj` só no modo vários.

### 📌 Registro semanal — servidor
Lib `api/_lib/statusRegistro.js` (formato v1 no cabeçalho), sub-rota `?srreg` do `api/config.js` (sem função nova, `'srreg'` em `DADOS_PARAM_PROIBIDO` do `sw.js`). Linhas em `jirainsight_config` (nunca na `cfg`; prefixo `strep`, que **não casa** com o `id=like.sr_*` da leitura em lote das situações):

- **`strep_<KEY>_<AAAA-MM-DD>`** (a segunda) = `{v:1, proj, sem, de, ate, em, por:{accountId,nome}, n, idem, retro?, regs:[{em,por,saude}] (≤ 20), saude, saudeOrigem:'manual'|'auto', saudeAuto:{saude,motivo}, resumo ≤ 1500, feito ≤ 1500, riscos:[{t,nivel:'alto'|'medio'|'baixo',acao,quem}] (≤ 12), atividades:[{t,quando,quem,k?}] (≤ 20), numeros:{vencidos,semana,proxima,bugs,mudos,total,horas:{plan,real}|null}}` — inteiros ≥ 0 ou `null` (null = não informado, nunca 0); teto 24 KB (413).
- **`strepx_<KEY>`** (índice) = `{v:1, proj, ult:{sem,em,por,saude}, itens:[{sem,em,por,saude,nR,nA,n}]}` (desc por `sem`, teto 1040; só o índice é cortado).

Rotas (todas `no-store`, 401 sem identidade, 502 com o banco fora, nenhuma resposta traz accountId, e-mail ou R$):
- `GET ?srreg=KEY` → `{ok, proj, abertas:[corrente, anterior], itens}`.
- `GET ?srreg=KEY&sem=AAAA-MM-DD` → `{ok, proj, sem, rev, dados}` (`dados:null` se não existe).
- `POST ?srreg=1 {acao:'registrar', proj, sem, idem, baseReg, baseSit, atualizarSituacao, dados}` → valida (segunda, semana aberta, `srrLimpa`) → `idem` igual = `{ok, ja:true}` → `baseReg` velho = `{conflito:true, onde:'registro'}` (200, nada gravado) → registro → índice → situação por `srGravaSituacao` (extraída do `acao:'salvar'`, formato igual). Sem transação no PostgREST: o pior caso é registro salvo com a situação antiga na tela (`situacao.conflito`) ou `indice:false` (a próxima gravação conserta).
- `GET ?srs=1` ganhou `reg:{sem,em}|null` por projeto e `regOk:true|false` na raiz (2ª consulta `id=like.strepx_*`; falhar não derruba a rota).

### 📌 Registro — tela `public/js/20g-status-registro.js` (prefixo `srr`)
Card `#srr` entre a situação e os KPIs; `[data-srr-registrar]`, formulário `#srr-form` (riscos `[data-srr-risco-*]`, atividades `[data-srr-ativ-*]`, `#srr-atualiza-sit`, `#srr-salvar`; nunca redesenhado enquanto a pessoa digita), faixa `[data-srr-sem]` (12 semanas + `[data-srr-todas]`), ver `#srr-ver` com `[data-srr-comparar|copiar|imprimir|refazer|fechar]`, URL `srw`. Puras: `srrRascunhoDe`, `srrSugereAtividades`, `srrNumeros`, `srrDif`, `srrTexto`. Salvar: botão desligado antes de qualquer `await`, `idem` reusado após erro de rede, `logAcao('status-registro')`. 🧭 Meus projetos (20f): `.ckp-reg` mostra "📌 sem. dd/mm" / "📌 sem registro" / nada quando `regOk===false`.

## 4. Testes (contagens reais; ficam fora do repositório, na pasta do plano)

`srreg-servidor-test` 49 (43 falham na `main`) · `srs-servidor-test` (T1) 15 · `foco-tela-test` 118 (63 falham na `main`) · `menus-entrega-test` 50 (19 falham na `main`) · `srr-puro-test` 70 · `srr-tela-test` 181 (41 falham antes da T3) · `ckp-reg-test` 34 · `ckp-puro-test` 148 · `ckp-tela-test` 116. Auditorias mobile e iPad com `ofens` 0 em `projetos`, `portfolio`, `cronograma`, `statusrep` (também com o formulário 📌 aberto), `gp` e `cockpit`; pixel-diff a 1440 igual a zero em `apontar` e `gestao`, `rentab` com 12 px de antialiasing intermitente (não é layout). Defeito pré-existente corrigido na T4: o botão numérico do cockpit no cartão do celular tinha 15×44 px.

## 5. Regras que ficam

Tela nova de UM projeto = entrar em `PF_VISTAS` e ler `pfProj()`; quem abre uma tela de projeto chama `pfSet`, nunca o campo da tela; linha nova em `jirainsight_config` nunca começa por `sr` (o `like.sr_*` casa `sr` + 1 caractere); o registro nunca transforma em 0 o que não foi informado; `ckpUrgencia`/`CKP_PESOS` não mudaram; nada de registro na `cfg`.

## 6. Não verificado

A projeção PostgREST `select=id,ult:data->ult` (há queda para `select=id,data`); `window.print` no Safari/iPad; o WebKit real; aba aberta com o JS anterior não conhece `portfolio`, `fp` nem `?srreg` até recarregar (link novo `?v=portfolio` cai na home nela).

## 7. Riscos

Dois mecanismos de foco (`pfSet` + `pfSincroniza`): o segundo existe só para link antigo e código não migrado — se um escritor direto ficar para trás, o sintoma é "a aba abriu no projeto anterior". A 🧭 Pendências em modo vários convive com o foco (ponto mais sutil). Os números do registro vêm da tela de quem registrou (o filtro 🧩 de tipos pode diferir de outra pessoa).

## 8. Ficou de fora (roadmap)

R354 marcos da carteira · R355 lembrete "sem registro" e registro automático de sexta · R356 corrigir semana fechada e restaurar versão · R357 registros da carteira, PDF com a marca e envio ao cliente · R358 "sem registro" como fator de urgência do cockpit · R359 projeto em foco nas demais telas por projeto. Reescritos: R155, R178, R268, R174, R175, R336, R182, R173, R272.
