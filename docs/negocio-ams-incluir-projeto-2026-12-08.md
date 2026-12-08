# 🛡 AMS como área do Dexterity Negócio + ＋ Incluir projeto em contrato (2026-12-08)

## Pedido
"Deixe primeiro explícito a área de AMS do Dexterity Negócio, isso aqui deve ser outro processo e hoje está tudo junto bagunçado.
Cadastro de novos projetos em parceiro atual. Hoje (…) fui tentar atribuir um novo projeto a um contrato ativo que eu tenho, eu não
consegui fazer isso. Além disso a tela e o processo é confuso (…) traga uma solução definitiva."

## Diagnóstico — "não consegui atribuir um projeto novo a um contrato ativo"
O pedido não dizia se era contrato de cliente (🏢, `cfg.contratos`) ou de parceria (🤝, `cfg.parcerias`); os dois foram reproduzidos
no navegador contra uma fixture. **C** = confirmado na reprodução · **S** = suspeito (lido no código, não reproduzível aqui). As
linhas são da `main` de antes da entrega (`7806276`).

**Vale para os dois tipos**

| # | | Bloqueio | Onde |
| --- | --- | --- | --- |
| B1 | C | Projeto criado no Jira há pouco não existe para o app: o catálogo fica 30 min no cache da função (`api/_lib/projetos.js:16-17,52`; `api/projetos.js:256-270` só aceitava `nocache` em `epicos`, `pais` e `visao`) e a sessão inteira no navegador (`public/js/13-apontar.js:1302-1312`, `_projetosPromise` nunca refeita). Sem botão de reler; o ↻ do topo não refaz `/api/projetos`. | servidor + 13 |
| B2 | S | Projeto que a conta de serviço não enxerga nunca entra no catálogo (`project/search`, `api/_lib/projetos.js:24-27`) e o catálogo corta em 500 projetos (10 páginas × 50, `:23`) sem avisar. | servidor |
| B3 | S | Sem identidade válida a tela deixa editar e o servidor recusa a gravação (`avisaCfgRecusada`); a mudança some na releitura. | 16, 01 |

**Contrato de cliente (🏢)**

| # | | Bloqueio | Onde |
| --- | --- | --- | --- |
| C1 | C | A categoria era um muro, e a busca não o atravessava: `ctProjListaHTML` descartava o projeto fora de `CT_CATS[tipo]` antes de olhar a busca (16:426-436; `CT_CATS` em `:19`). Buscar a chave exata de um projeto PEA num AMS dava "Nenhum projeto"; projeto sem categoria nunca aparecia. | 16 |
| C2 | C | O formulário abria 1 100 px abaixo do botão (cabeçalho → tabela → ciclos por cliente → cartões → formulário; lista de projetos a ~1 670 px) e havia dois "editar" por contrato. | `renderAdmin` 16:664-830 |
| C3 | C | Não existia ação "incluir projeto": só editar o contrato inteiro; no cartão o projeto era um chip `📁 KEY`. | 16:730-830 |
| C4 | C | Horas abertas com o total já alocado: marcar o projeto e dar horas a ele era recusado no fim ("A alocação passa das horas contratadas", 16:910-912) sem a saída no mesmo lugar. | 16:906-914 |
| C5 | C | AMS sem projeto sumia da 🛡 Apuração (`amsList` exigia `(c.projetos||[]).length`, 16:981). | 16:981 |
| C6 | C | Na 📁 ficha do projeto os chips 📑 Contrato e 🤝 Parceria de um projeto sem contrato só trocavam de tela (`projEspinhaVai`, 02:414-430), sem o projeto pré-marcado. | 02 |

**Contrato de parceria (🤝)**

| # | | Bloqueio | Onde |
| --- | --- | --- | --- |
| P1 | C | O "✏️ editar" do contrato não tinha projetos: o passo ③ era só um texto apontando para o cartão. | 16b:628-676 |
| P2 | C | O `＋ Vincular projeto do Jira` só existia com a gaveta certa aberta (`st.aba.qual==='proj'`), a ~1 190 px, entre 7 botões da barra do cartão e 5 do bloco ③. | 16b:715-720, 846 |
| P3 | C | O seletor (`abreEscolheProjeto`, 26:512-538) não mostrava categoria nem em que contrato o projeto já estava, e vincular o mesmo projeto de novo criava duas frentes com o mesmo `f.proj` (16b:1079-1083) — daí `pcFrenteDoProjeto` devolve só a 1ª e a pré-apuração disputa o chamado. | 16b:1079-1087 |
| P4 | C | O vínculo nascia sempre `aloc`; projeto de AMS exigia trocar o tipo depois, e "＋ AMS sob demanda" criava a frente sem projeto do Jira. | 16b:1081, 1115 |
| P5 | S | Primeiro projeto de um contrato que faturava "como um bloco só": o planejamento troca de `pcPlanejamentoSimples` para `pcPlanejamentoFrentes` e a previsão muda, com aviso depois do fato. | 16b:842-852 |
| P6 | S | Projeto novo num ciclo que já tem item faturado no Odoo não ganha item naquele ciclo (`pcOdooFatYms`/`pcOdooChavesExistentes`) — regra certa, mas não dita na hora de incluir. | 16c |

**Por que "está tudo junto e bagunçado" (AMS):** o AMS aparecia em sete lugares sem ponto de entrada — o tipo e o `<fieldset id="ad-ams">`
dentro do formulário único da 🏢; a aba `ams` do grupo "🛡 Apuração de contratos" (que dividia com `receita`, outro processo); as frentes
🛠️ AMS dentro da gaveta ③ de cada contrato de parceria; a ◇ pré-apuração pelo Jira (3 botões); o mínimo/teto na 🏠 Início; a 📇 Ficha do
cliente; o 🌐 portal. O menu de Negócio dizia "Contratos · Apuração e faturamento · Resultado" e não havia tela que respondesse "quais são os
meus AMS e como está o ciclo de cada um".

A causa mais provável do relato é o B1 (projeto criado agora no Jira, que não aparecia nem na 🏢 nem na 🤝) somado a C1/P2 (a lista que
escondia por categoria e a gaveta que o botão exigia abrir). Não deu para reproduzir o painel de produção (nem o catálogo real).

## Decisões do usuário (todas as recomendadas)
- **D1 — onde fica a área de AMS?** Seção própria **🛡 AMS** no menu Negócio, com grupo de abas próprio: 🛡 Painel do AMS (novo) · 🧮 Apuração
  por ciclo (a tela de hoje). A 💰 Bolsa de horas & projetos sai do grupo e vira a seção "Horas e projetos".
- **D2 — os AMS de clientes saem da lista 🏢?** Não: um cadastro só, duas portas. Continuam em 📑 Contratos › 🏢 Clientes (agora com filtro
  por tipo) e o painel vira a "casa" deles (lista, ＋ Novo contrato AMS, ＋ Incluir projeto, 🧮 Apurar o ciclo). Nenhum dado migra.
- **D3 — e o AMS dos parceiros?** Aparece no painel, no bloco "🤝 AMS de parceiros" (estimativa, ◇ pré, ✔ apurado, botões de pré-apurar/abrir);
  o cadastro (contrato, valor-hora, equipe, Odoo) continua em 🤝 Parceiros.
- **D4 — onde aparece o ＋ Incluir projeto?** Em todo lugar onde a pessoa procuraria: linha e cartão de cada contrato (🏢 e 🤝), 🛡 Painel do
  AMS, 📁 ficha do projeto (chips 📑/🤝 sem contrato), 📇 Ficha do cliente e uma linha do menu Negócio (também no Ctrl+K).

## Desenho

### Menu do Negócio — antes × depois
```
ANTES                                                      DEPOIS
CONTRATOS                  📑 Contratos (4 abas)           CONTRATOS                  📑 Contratos (4 abas)
APURAÇÃO E FATURAMENTO     🛡 Apuração de contratos:                                  ＋ Incluir projeto em um contrato…
                             AMS (ams) · Bolsa (receita)  🛡 AMS                      🛡 AMS: painel dos contratos (amspainel)
RESULTADO                  💹 Rentabilidade                                             ↳ 🧮 Apuração por ciclo (ams)
                                                          HORAS E PROJETOS           💰 Bolsa de horas & projetos (receita, sem abas)
                                                          RESULTADO                  💹 Rentabilidade
```
Nenhuma vista some: `?v=ams`, `?v=receita`, `?v=admin`… abrem a mesma tela (por isso nenhuma entrada em `VISTA_ALIAS`). O grupo de abas
`amspainel` (26 `ABAS`) tem 🛡 Painel do AMS e 🧮 Apuração por ciclo; `receita` ficou sem grupo (a barra `#abas` some nela).

### 🛡 Painel do AMS (`public/js/16n-ams-painel.js`, vista `amspainel`, prefixo `amp`)
Só leitura e atalhos — **nenhum `salvaCfg()`**, nenhum dado novo na `cfg`; cada bloco em `try/catch`.
1. Cabeçalho `#amp .amp-cab` com `[data-amp-novo]` ＋ Novo contrato AMS (abre a 🏢 com o formulário novo já em AMS, via `estado.admin.tipoIni`)
   e `[data-ipj-abre][data-ipj-so="ams"]` ＋ Incluir projeto em um AMS.
2. `[data-amp-bloco="clientes"]` 🏢 AMS de clientes: uma linha por `cfg.contratos` tipo `ams`, **inclusive sem projeto** (aviso + ＋ projeto):
   ID, cliente, chips dos projetos, apuração, ciclo vigente (`amsCicloVigente`), horas por ciclo, mínimo, teto e banco de horas, consumo do ciclo,
   situação do ciclo anterior (`amsCicloFaturado`), `[data-amp-apurar]` 🧮 Apurar o ciclo (→ `estado.ams.sel`, `?v=ams`) e ✏️ editar.
   O consumo é lido **só sob demanda**: `[data-amp-ler]` faz UMA leitura `/api/tempo?desde&ate` (do começo do ciclo vigente mais antigo até
   hoje, teto `AMP_MAX_DIAS`=124), vale `AMP_TTL_MS`=5 min e fica em `estado.amp.tempo`; ciclo maior que a janela = "abra a apuração".
3. `[data-amp-bloco="parceiros"]` 🤝 AMS de parceiros: uma linha por frente 🛠️ AMS de `pcListaR()` — parceiro, PC-00x, frente, projeto (ou
   "sem projeto do Jira — 🔗 vincular"), estimativa por mês, ciclo corrente com o estado (**previsto · ◇ pré · ✔ apurado**), `[data-amp-pre]`
   ◇ Pré-apurar pelo Jira (`ppaAbre`), `[data-amp-pc]` 🤝 abrir o contrato e ＋ projeto AMS.
4. `<details class="amp-como">` 📖 Como o AMS funciona aqui (cliente direto × via parceiro, ciclos, mínimo e teto, links `[data-goto]`).

R$ só aparece para quem vê financeiro (`clfVeFin`); as horas aparecem sempre.

### ＋ Incluir projeto — fluxo único (`public/js/16m-incluir-projeto.js`, prefixo `ipj`, modal `#ipj`)
Três passos na mesma tela, sem "próximo": **① contrato → ② projeto → ③ o que este contrato precisa**, e o botão `#ipj-incluir`. Estado só em
`_ipj` (zerado em `ipjAoFecharModal`); digitar repinta só pedaços (`ipjPinta`), nunca o campo com foco; **nada é gravado antes do botão**.
- **Abre por** `ipjAbre({ct?, pc?, fid?, proj?, so?, tipo?, origem?, depois?})`, por `[data-ipj-abre]` (+ `data-ipj-ct|pc|proj|so|tipo|fid`,
  delegado no document) e por `navAcao('incluirproj')` (menu Negócio e Ctrl+K). Sem identidade, `abreIdentidade(motivo,{depois})` e continua.
- **`so`** filtra os contratos oferecidos: `'ams'` = AMS de cliente + parcerias; `'ct'` = só contratos de cliente; `'pc'` = só contratos de
  parceria. A 📁 ficha do projeto passa `'ct'` no chip 📑 e `'pc'` no 🤝 (correção do orquestrador: sem isso o chip 📑 oferecia os dois).
- **② Projeto:** todo o catálogo (arquivados `ARQ` só com busca); a categoria **só ordena** (sugeridos primeiro, `CT_CATS` na 🏢 e
  `PAMS/PEA/PEF` na 🤝). Cada linha diz a categoria e "já está em CT/PC-00x". `[data-ipj-reler]` "Não achou? ↻ reler os projetos do Jira"
  chama `garanteProjetos(true)`; o rodapé mostra a hora da leitura e o total, e avisa quando o Jira devolveu mais do que o painel lê.
- **③ Passo por tipo de contrato:**

| Alvo | Pergunta | Grava (`ipjAplica`) | Valida (`ipjValida`) |
| --- | --- | --- | --- |
| 🏢 AMS | nada (mostra o ciclo de apuração vigente; o pacote é do contrato, não por projeto) | `c.projetos.push(key)`; `atualizadoEm/Por` | já no contrato = erro "já está em CT-00x" com "abrir o contrato" |
| 🏢 Horas abertas | `#ipj-aloc` horas a alocar (pode 0) e a linha "a alocar X de Y"; se passa do total, `#ipj-aumenta` "aumentar o total do contrato" | `c.projetos.push`; `c.alocacao[key]=h` (só > 0; `c.alocacao` nasce só aqui); com a caixa, `c.horasContratadas=N` | soma > total sem a caixa = erro no campo |
| 🏢 Projeto / Bolsa | nada (avisa que o total vale para os projetos juntos) | `c.projetos.push` | — |
| 🤝 Parceria | `#ipj-fr-tipo` ⏱ Alocação / 🛠️ AMS (pré-escolhido por `ipjSugTipoFrente`: PAMS/DAMS → AMS), `#ipj-fr-nome`, `#ipj-fr-vh`; AMS: `#ipj-fr-est` e `#ipj-fr-termos` ("Reconhecer no Jira"); alocação: `<details>` "já alocar um profissional" | `pcNovaFrente` + `f.proj`, `f.vh`; AMS: `f.estMes`, `f.de=pcInicioPeriodoAtual(c)`, `pcPreTermosSet`; `pcFrentesW(c).push(f)`; profissional por `pcAlocaNoProjeto` | mesmo projeto já no contrato = erro (corrige P3); `fid` informado (frente sem projeto) só vincula `f.proj` |

- **Avisos (não bloqueiam):** projeto já em OUTRO contrato ("a receita do projeto usa só um dos contratos"); contrato encerrado; parceria sem
  frentes (o 1º projeto muda a previsão — P5); ciclo corrente já faturado no Odoo (o projeto entra na nota a partir do próximo — P6).
- **`ipjConfirma`:** `ipjValida` → `ipjAplica` → `logAcao({acao:'contrato-incluir-projeto'|'parc-incluir-projeto',…}, false)` → (parceria)
  `pcLog` → **UMA `salvaCfg()`** → fecha → toast → `depois(res)` → redesenha a vista aberta.

### 🏢 Clientes e 🤝 Parceiros mais simples
- **🏢:** o formulário abre logo abaixo do cabeçalho (antes da tabela); chips `[data-ad-ftipo]` Todos · AMS · Horas abertas · Projeto · Bolsa
  (`estado.admin.ftipo`, só sessão) filtram a tabela; `[data-ipj-abre][data-ipj-ct]` ＋ projeto na linha e no cartão; o bloco 🗓 Ciclos de
  faturamento por cliente fica em `<details id="ad-ciclos-det">` (aberto sem cliente, com formulário de ciclo aberto ou depois de escolher
  um ciclo; o `toggle` só anota — guarda `!!ciclosAbertos===d.open`); a lista de projetos do formulário deixa a busca atravessar todas as
  categorias, ganha `[data-ad-proj-mais]` "＋ N projeto(s) de outras categorias" e `[data-ad-proj-reler]`; o cartão de AMS tem o link
  `[data-goto="amspainel"]`; a 🧮 Apuração mostra o AMS sem projeto (`[data-ams-sem-proj]`) com o ＋ Incluir projeto e o botão "‹ Painel do AMS".
- **🤝:** `[data-ipj-abre][data-ipj-pc]` ＋ Incluir projeto como primeiro botão da linha da lista, na linha "🗂 Projetos" do cartão e no bloco
  ③ (substitui `＋ Vincular projeto do Jira` e `＋ AMS sob demanda`; `＋ Projeto sem vínculo` fica); o ✏️ editar mostra os projetos do
  contrato (`[data-pc-f-projs]`) e o botão; os handlers antigos `data-pc-fr-vinc` e `data-pc-fr-jira` **ficam** e ganham a guarda de
  duplicata (toast "KEY já é o projeto “…” deste contrato"); a frente 🛠️ AMS tem o link para o painel.
- **📁 ficha do projeto** (`projEspinhaVai`), **📇 Ficha do cliente** (`[data-ipj-abre][data-ipj-ct]` por contrato, a ficha continua sem gravar).

### Catálogo de projetos que pode ser relido
`carregaCatalogoProjetos(nocache=false)` (o retorno continua sendo o array) guarda `em` e `truncado` no cache; `catalogoMeta()` os devolve;
`GET /api/projetos?nocache=1` refaz o catálogo (no máximo 1 vez a cada 20 s por instância) e a resposta ganhou `geradoEm`, `total` e `truncado`
(`projetos` igual). No navegador, `garanteProjetos(true)` troca `_projetosCache` e `estado.planejar.projetos` e guarda `window._projetosMeta`;
falha mantém o catálogo anterior. Sem `forca` o comportamento é idêntico ao de antes.

## Regras que ficam
- O 🛡 Painel do AMS **só lê**: o cadastro é da 🏢/🤝 e a escrita é do ＋ Incluir projeto; o painel não faz `salvaCfg()`.
- **Uma `salvaCfg()` por ação**, `logAcao(…, false)` antes; `ipjAplica` e `ipjValida` não gravam sozinhos nem criam objeto: `c.alocacao`/frentes só
  nascem na hora de incluir; abrir e fechar o modal não muda `JSON.stringify(cfg)`.
- **Leitores não criam objetos na `cfg`** (`pcListaR`, `pcFrentes`, nunca `pcLista()`/`pcFrentesW` para ler).
- **Duplicata:** o mesmo projeto não entra duas vezes no mesmo contrato (erro); em outro contrato é só aviso.
- **O filtro `so`** (`ams` · `ct` · `pc`) é de quem abre o fluxo; a categoria do Jira só ordena, nunca esconde.
- Todo redesenho depois de `await` confere que o modal/vista ainda é o dele (`ipjAberto()`, `ampAberto()`).
- Não mudaram a conta: `consumoContrato`, `amsConsumoCiclo`, `ctHorasDoProjeto`, `ctContratoDe`, `pcFrPeriodo`, `pcPlanejamento*`, `pcPeriodos`,
  16c, 16e, 16f, 16h, 16i, 16j, 16k e os gates de paridade.
- Aba aberta com o JS anterior não conhece o `amspainel` nem o `[data-ipj-abre]` até recarregar.

## Testes (fora do repo, scratchpad `negocio-ams-plano/`; contagens reais)
| Teste | Casos | Antes (na `main`) |
| --- | --- | --- |
| `t1-servidor-test` (`node --test`, handler real de `api/projetos.js`) | 6 | `nocache`, `geradoEm/total/truncado` e a página 11 falham |
| `t1-tela-test` (Playwright, `garanteProjetos(true)`) | 9 | — |
| `ipj-tela-test` (Playwright, o fluxo ＋ Incluir projeto) | 59 | aborta: `ipjAbre` não existe |
| `contratos-tela-test` (Playwright, 🏢 · 🤝 · 📁 · 📇 · 360 px) | 76 | 32 falham |
| `so-test` (`so:'ct'|'pc'` da ficha do projeto) | 3 | — |
| `ams-area-test` (Playwright, menu, abas, painel, guia) | 86 | 26 falham |
Auditoria `mobile-audit` e `ipad-audit` nas vistas `admin`, `parcerias`, `amspainel`, `ams`, `receita` e com `#ipj` aberto: `ofens` 0 (T5 ajustou
alvos de dedo e fonte no Split View 2/3 e no iPad mini em pé). Pixel do computador (1440, mouse): diferença 0 px em `rentab`, `parctime` e
`controladoria`. `npm run check` verde (inclui as paridades de Rentabilidade, KPIs, Meu tempo e Cronograma).

## Premissas assumidas (sem perguntar ao usuário)
- **Horas abertas com o total esgotado:** o projeto entra com 0 h "a alocar" e o fluxo oferece "aumentar o total do contrato para N h".
- **Projeto que já está em outro contrato:** só aviso (como já era o `ad-proj-outro`); o **mesmo projeto duas vezes no mesmo contrato de
  parceria** é erro.
- **Qualquer pessoa identificada inclui projeto** (`clPodeEditar`/`pcPodeEditar`, "lente, não permissão"; o R045 segue no roadmap e agora inclui
  as ações `contrato-incluir-projeto` e `parc-incluir-projeto`).

## Não verificado
- O catálogo real com mais de 500 projetos (só a fixture, com o corte simulado nas 10 páginas).
- Se a **conta de serviço** do painel enxerga um projeto recém-criado no Jira (B2): se o projeto existe e não aparece depois do ↻, é acesso.
- O WebKit real (iPad/iPhone): só Chromium com emulação de toque.
- O painel de produção com os contratos reais (o relato do usuário não foi reproduzido com dados reais).

## Ficou de fora (roadmap)
**R339** consumo do painel sem clique (foto no servidor) e alerta de mínimo/teto · **R340** AMS de parceiro e de cliente na mesma apuração por
ciclo · **R341** mover/tirar projeto entre contratos com o histórico · **R342** projeto novo sem contrato (aviso) e catálogo acima de 500 ·
**R343** formulário da 🏢 por tipo, em passos. Reescritos: R184, R215, R216, R155, R178, R311, R312, R219 e R045; relidos sem mudança: R040, R214
e R217.

## Processos (Notion) e Jira
Processo novo **TI-14-031 — AMS: contratos, ciclo e apuração** (criado em 2026-12-08, page id `430c6937-1e17-8121-983b-f82a5add8ff0`, com a linha em `AJUDA_FONTES` e as entradas no
`AJUDA_MAPA` no mesmo commit); atualizados TI-14-013 (Controladoria, receita e contratos AMS) e TI-14-030 (Parceiros). Jira: Tarefa sob o
épico JI-305 (Negócio).

## Revisão independente (2026-12-08, 8 achados corrigidos)

Teste `revisao-ipj-test.mjs` (Playwright, 26 asserções — 22 falham no código anterior):

1. **Alto:** com o formulário do 🏢 aberto, "Salvar alterações" apagava o projeto recém-incluído pelo ＋ Incluir projeto (e a alocação de horas abertas). Agora `ipjSincronizaForm` marca o projeto no formulário do mesmo contrato e `ctFormEstado` ressincroniza o que a pessoa não mexeu.
2. **Médio:** duas sessões incluindo projetos diferentes no mesmo contrato de cliente perdiam uma inclusão (a lista de projetos é de textos e a mescla a trata como um valor só). Agora o ＋ Incluir projeto relê a config antes de aplicar.
3. **Médio:** a 🧮 Apuração passou a listar AMS sem projeto, mas ◀/▶ e "faturado" usavam a lista antiga. Agora uma lista só (`amsListaTela`), e a seleção padrão prefere um AMS com projeto.
4. **Baixo:** o 🛡 Painel do AMS criava `equipe`/`regras` vazios ao ler a previsão das frentes de parceiro — leitura só de leitura (`pcEquipeR`/`pcRegrasR`), paridades intactas.
5. **Baixo:** o limite de 20 s do `?nocache=1` só arma depois de uma leitura bem-sucedida e a resposta diz `limitado`.
6. **Baixo:** uma leitura do catálogo mais velha não sobrescreve a releitura forçada.
7. **Baixo:** o fluxo respeita as permissões de edição de cliente e parceria.
8. **Baixo:** a conta do "aumentar o total" é uma só (validação, aplicação e resumo).

Fica como limite conhecido: o mesmo projeto incluído ao mesmo tempo por duas sessões no mesmo contrato de parceria (a releitura só diminui a janela).

Jira: Tarefa **JI-914** (épico JI-305) · [Manual step] **JI-915** (conta de serviço enxerga o projeto novo) e **JI-916** (incluir o projeto real no contrato ativo).
