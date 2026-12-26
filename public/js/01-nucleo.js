// ============================================================================
// Jira Insights · 01 · NÚCLEO — estado global, paleta, config compartilhada,
// helpers (esc, fmtH, toast, tooltip), datas/feriados, carrega(), filtros, agrega().
// Os arquivos public/js/*.js são scripts clássicos carregados EM ORDEM pelo
// index.html (<script defer>): const/let/function de nível superior são globais
// compartilhados; código que EXECUTA no carregamento só pode usar o que já foi
// declarado em arquivos anteriores (scripts/check-syntax.mjs confere isso).
// ============================================================================
// As CHAVES seguem o tema antigo (para não tocar nos usos); os valores são o tema novo:
// cerceta = índigo (primária) · roxo = violeta · amarelo = âmbar · musgo = esmeralda.
const cores = { cerceta:'#009994', roxo:'#4a3aa7', amarelo:'#eb6834', musgo:'#008300', grafite:'#4D4D4D' };
// Paleta (cores qualitativas do Fiori) para diferenciar projetos nas barras empilhadas.
const PALETA = ['#009994','#eb6834','#4a3aa7','#2a78d6','#e34948','#eda100','#008300','#e87ba4'];
const COR_OUTROS = 'var(--linha2)';
const RE_ROTINA = /rotina|reuni/i;
// Usuários técnicos / apps do Jira a esconder (não são pessoas). Para esconder
// outros, acrescente o nome aqui separado por | (ex.: |meu bot).
const RE_EXCLUIR = /automation for jira|biggantt|gantt chart for jira|microsoft 365 for jira/i;
// Base do Jira para montar os links dos tickets (/browse/CHAVE). Se a instância
// mudar, troque aqui. (Usa o que vier do servidor em meta.jiraBase, se existir.)
const JIRA_BASE_PADRAO = 'https://dexterityit.atlassian.net';
const jiraBase = () => ((estado.atividade&&estado.atividade.meta&&estado.atividade.meta.jiraBase) || JIRA_BASE_PADRAO).replace(/\/+$/,'');
const estado = { periodo:'7d', vista:'acoes', tempo:null, atividade:null, usuarios:{}, usuariosInativos:{}, avisoAtiv:'', tkGroup:'', cache:{},
  // 🎯 Prioridades do time: base da reunião (?reuniao=1), vencidos até hoje,
  // log de decisões, diff de atividade e o estado do Modo reunião.
  prioridades:{ dados:null, carregando:false, erro:'', venc:null, vencB:false, decs:null, decsB:false,
    ativ:null, ativB:false, aba:'visao', passo:0, novas:[], t0:0, ataUrl:'', proj:'' },
  // Tela "Apontar": data-limite de vencimento, filtros, busca e cache por data.
  // convites = apontamentos de reunião aguardando a confirmação desta pessoa.
  apontar:{ ate:'', fil:'todos', soMeus:true, semVenc:false, busca:'', cat:'', proj:'', vis:'lista', porData:{}, carregando:false, recolhidos:{}, extraPorDia:{},
    convites:null, convitesBusca:false, recentes:null, recCarr:false, recFechado:true, recDet:{}, recDetB:{}, apcAberto:null,
    meusLogs:null, meusLogsP:null, meusLogsSujo:false, meusLogsErro:0 },   // ⏱ janela própria das MINHAS horas por dia (13)
  // 🏦 Controladoria de Projetos: período próprio, categoria ativa e caches
  // (worklogs do período + consolidado do Jira p/ execução do esforço).
  ctrl:{ de:'', ate:'', cat:'', tempo:null, tempoB:false, tempoErro:'', chaveT:'',
    proj:null, projB:false },
  // 📚 Central de Relatórios — catálogo × tipo de projeto (sigla da categoria)
  relcat:{ sigla:'', dim:'', busca:'' },
  // 📚 Relatório aberto pela Central ("Abrir no app"): {id, nome, vista, O, R, siglas}. Enquanto
  // ativo, as telas-alvo só oferecem projetos dos tipos onde o relatório é O ou R (ver 18).
  relCtx:null,
  // 📈 Métricas por tipo de projeto: período próprio, sigla/projeto ativos e caches
  // (worklogs do período, consolidado, fichas por projeto, planejamentos do time).
  metricas:{ sigla:'', proj:'', de:'', ate:'', tempo:null, tempoB:false, tempoErro:'', chaveT:'',
    cons:null, consB:false, fichas:{}, fichasB:{}, fichasErr:{}, plan:null, planB:false, planChave:'', planErro:'',
    abertos:null, abertosB:false, abertosErro:'' },   // tickets abertos (só para os ARQUIVADOS, que o consolidado esconde)
  // 💹 Rentabilidade de projetos: plano selecionado, edição/novo, rascunho do formulário,
  // célula a refocar após redesenhar e o realizado (worklogs) por chave projeto|de|até.
  rentab:{ sel:'', edit:false, novo:false, rasc:null, focoCel:'', tempo:{}, tempoB:{}, tempoErro:{}, syncB:{}, syncErro:{} },
  parcerias:{ editId:null, novo:false, rasc:null, cal:'' },   // 🤝 Contratos de parceria
  // 🌐 Portal do cliente (16d): seção aberta, projeto/contrato em foco, o que veio do servidor (lista por
  // contrato; itens, decisões, sugestões e teste do calendário por projeto), o rascunho da configuração
  // (rasc/rascKey) e o item novo em edição. Nada disso vai para a config compartilhada.
  portal:{ sec:'projetos', proj:'', ct:'', lista:{}, itens:{}, decs:{}, sug:{}, cal:{}, calConf:{}, fichaB:{}, rasc:null, rascKey:'', novo:null, fTipo:'', fSt:'', salvando:false },
  // 📊 Uso do painel: período em dias, o lido do servidor e a pessoa aberta no detalhe.
  uso:{ dias:30, dados:null, carregando:false, erro:'', pessoa:'' },
  // 🎫 Criação rápida por linguagem natural (home) — texto sobrevive aos re-renders
  qk:{ texto:'', criando:false },
  // 🧾 Preciso criar meus tickets (14b): relato em texto livre → itens (achar/criar) → horas → status → execução.
  // passo 1..5; texto/dia sobrevivem aos re-renders (e ao reload, pelo rascunho no localStorage).
  meus:{ passo:1, texto:'', dia:'', itens:[], projetos:[], interpretando:false, erro:'', avisos:[], ia:false, executando:false, feito:false },
  // ➗ Rateio — apontamento em massa: vários tickets, horas TOTAIS divididas por
  // igual / percentual / fatias (pesos) / manual; status trocado em conjunto.
  rateio:{ texto:'', tickets:[], info:{}, naoEnc:[], conferindo:false, confErro:'',
    total:'', data:'', coment:'', modo:'igual', pesos:{}, pcts:{}, mans:{},
    executando:false, resultados:null },
  // Tela "Planejar": criação de tickets em lote (form -> revisão -> resultado).
  // Modo épico: escolhe-se o épico e, opcionalmente, uma história dentro dele
  // (histórias vão direto no épico; sub-tarefas vão dentro da história escolhida).
  planejar:{ modo:'lote', projeto:'', tipoId:'', respId:'', epicoKey:'', historiaKey:'', texto:'',
    est:'', labels:'', venc:'', tpl:'',
    itens:null, resultados:null, criando:false, projetos:null, projetosErro:'',
    carregandoProjetos:false, epicosPorProj:{}, carregandoEpicos:false,
    // Modo 🌳 estrutura: colagem hierárquica (Épico → História → Task) + grade
    // pós-criação (edição em massa de responsável/data limite, estilo planilha).
    textoEstr:'', estru:null, tiposSlot:{}, grade:null, gSalvando:false },
  // Tela "Reclassificar": mover tickets de reunião do RDF para outro projeto.
  // 🔗 Vincular a tickets (2026-11-29): chamados ABERTOS de todos os projetos e tipos — escopo 'meus'|'todos', projeto (vai ao servidor), tipo e busca (na memória).
  reuvinc:{ escopo:'meus', proj:'', tipo:'', dados:null, chave:'', carregando:false, erro:'', busca:'', seq:0 },
  // 🧭 Meus projetos (R262, 20f): o cockpit do gerente — escopo, filtros, ordem e as leituras (a tela normaliza o estado em ckpEstado).
  cockpit:{},
  // 📁 Visão por Projetos: consolidado (todos) + ficha por projeto (direto do Jira).
  projetos:{ sel:'', aba:'geral', consolidado:null, fichas:{}, carregando:false, erro:'', ord:'total', dir:-1, incAberta:{} },
  // 📁 Projeto em foco (02c): UM projeto compartilhado pelas quatro telas "de um projeto" (ficha, cronograma, status report, pendências).
  // `vis[v]` = o que o pfSet gravou no campo de cada tela (a rede de segurança pfSincroniza compara com isto para achar quem escreveu direto).
  pfoco:{ proj:'', vis:{} },
  // 📅 Marcos e Cronograma (R04): projeto, filtro/ordem/escala do Gantt, épico aberto no
  // modal e o cache das horas (12 meses) para a evolução por épico.
  cronograma:{ proj:'', fil:'todos', ord:'auto', escala:'auto', sel:'', fichaB:{}, fichaErr:{}, tempo:{}, tempoB:{}, tempoErro:{}, tempoChave:'' },
  // 📅 Agenda (Outlook → ticket de reunião): eventos da pessoa via Microsoft Graph.
  // secoes = blocos recolhíveis do 🎫 Controle de tickets (só apresentação, vive na sessão).
  agenda:{ dados:null, carregando:false, erro:'', rdfTipo:null, usuarios:null, usuCarr:false, secoes:{} },
  // 📋 Meu Planejamento: plano semanal por atividade (data + projeto + horas), sem tickets.
  // 📋 Meu Planejamento: plano semanal por atividade (Supabase) + comparativo,
  // aprovações e relatórios do gestor. rasc = itens em edição (autosave).
  planrel:{ aud:'gestor' },   // 📊 Relatórios do planejamento — visão por audiência (menu Planejamento)
  minhasemana:{ w:'', aba:'plano', meu:{}, meuB:{}, gestor:false, erro:'',
    rasc:null, rascW:'', sujo:false, salvando:false, form:null,
    real:{}, realB:{}, pend:null, pendB:0, rel:null, relB:0,
    relF:{de:'',ate:'',usuario:'',projeto:'',status:''} },
  acoes:{ venc:null, carregando:false, erro:'', mes:null, mesCarr:false, mesErro:'',
    // ⏱ Apontamento do time (card principal da Início): worklogs de segunda até
    // hoje, buscados à parte para não depender do período escolhido no topo.
    sem:null, semCarr:false, semErro:'', semTodos:false,
    // 🧭 Radar do dia: preferências (escopo × eventos × período) + caches próprios
    // (atividade janela 7d e worklogs 7d — independentes do período global).
    rad:null, radAtv:null, radAtvB:false, radAtvErro:'', radT:null, radTB:false },
  gestao:{ ate:'', dados:null, carregando:false, erro:'', sel:{}, busca:'', fProj:'', fResp:'', fStatus:'', vis:'tabela', preset:'', ord:'risco', semTrat:false,
    soKeys:null, origem:'',     // filtro por chaves vindo do 📈 Analytics (soKeys=[...], origem=nome da visão)
    agrupar:'' },               // '', resp, proj, tipo, status, prio, epico, venc, risco
  // Qualidade dos tickets (IA × boas práticas TI-04-006 do Notion)
  qualidade:{ dias:14, projeto:'', dados:null, carregando:false, erro:'' },
  reclass:{ origem:'RDF', dados:null, carregando:false, erro:'', sel:{}, alvo:'', busca:'',
    movendo:false, resultado:null, taskId:'' },
  // Ajuda & feedback (projetos para o destino dos tickets de dúvida/sugestão/bug).
  ajuda:{ projetos:null },
  // Central de Alertas (motor de alertas acionáveis + central de ação dos atrasados).
  alertas:{ dados:null, carregando:false, erro:'', sev:'',
    fResp:'', fProj:'', fPrio:'', fStatus:'', fTipo:'', fMinDias:0, soMeus:false, ord:'crit',
    sel:{},        // {chave:true} tickets marcados para ação em lote
    reprog:{},     // {chave:{de,para,motivo,por,quando}} reprogramações feitas nesta sessão
    semHoras:null, shCarregando:false },  // concluídos SEM horas apontadas (30d)
  // Administração (cadastro de contratos/clientes/valor-hora).
  // acessos = 🔐 contas do portal do cliente, carregadas sob demanda por contrato
  admin:{ editId:null, acessos:{}, acessosAbertos:{}, ftipo:'todos', tipoIni:'', ciclosAbertos:false },
  // Ranking: aba ativa (apontamento clássico | engajamento & uso do Jira).
  ranking:{ aba:'apontamento', faixa:'semana', tempoPer:{}, carregandoPer:'' },
  // 🕵️ Auditoria de Tickets (apontamentos × validações TI-04-014, por pessoa).
  audit:{ accountId:'', dias:7, dados:null, carregando:false, erro:'' },
  // 📈 Analytics de governança (26 visões sobre abertos/concluídos/reabertos)
  analytics:{ dados:null, carregando:false, erro:'', fProj:'', fResp:'', x:5, dias:30, sel:'', busca:'' },
  // 💬 Menções: chamados em que EU fui marcado em comentários (responder dali mesmo)
  mencoes:{ dados:null, carregando:false, erro:'', dias:14, soPend:true, busca:'', verIgn:false },
  inbox:{ mencoes:null, carregando:false, carregou:false, erro:'' },
  // 📍 Meu dia (timetracking assistido: blocos do Mac + sugestões da IA).
  meudia:{ dados:null, carregando:false, erro:'' },
  // 📆 Hoje (24b): o planejamento do DIA — dias lidos do servidor por data (dias[d] = {…} | null = sem plano),
  // leituras em voo (diasB), o dia aberto (d), o rascunho em edição (rasc/rascD), estado dos rituais e o 👥 time.
  hoje:{ d:'', dias:{}, diasB:{}, erro:'', rasc:null, rascD:'', sujo:false, salvando:false, ritual:null, sug:{}, lt:true, time:{}, timeB:{}, timeErro:'' },
  // ⏳ Como estou gastando meu tempo?: pessoa, período próprio e caches (worklogs com
  // comentários por período; análise por IA por pessoa|período).
  meutempo:{ a:'', de:'', ate:'', chave:'', tempo:{}, tempoB:{}, tempoErro:{}, ia:{}, iaB:{}, iaErro:{} },
  // AMS: worklogs do ciclo selecionado (apuração trimestral/mensal), buscados à parte do período da tela.
  // ref = data de referência do ciclo em exibição (vazio = ciclo vigente/hoje); guarda também
  // pessoas/projetos/resumos do intervalo para drill-down por tipo e memória de apontamentos.
  ams:{ dados:null, pessoas:{}, projetos:{}, resumos:{}, range:'', carregando:false, erro:'', ref:'', sel:'' },
  amp:{ tempo:null, lendo:false, erro:'' },   // 🛡 Painel do AMS (16n): a leitura de consumo sob demanda
  planejamento:{ draft:null, aba:'editor', carregandoEpicos:false, _carregandoProjs:false, real:{ range:'', wl:null, carregando:false, erro:'' } },
  alocacao:{ rows:null, _cp:false, pessNovas:[], gran:'semana', visao:'pessoa', fSkill:'', fProj:'', gz:22, sim:[], find:{ ini:'', fim:'', h:20, skill:'', rot:'Novo projeto' }, real:{ range:'', wl:null, carregando:false, erro:'' }, semAberta:{} },
  // Resumo de atividades por IA (aba Resumo). Cache por período+filtros (chave).
  analiseIA:{ carregando:false, erro:'', geral:'', pessoas:null, chave:'', configurado:true },
  fluxo:{ dados:null, carregando:false, erro:'' } };

// ---- Configuração (meta de horas e ausências) — persistida no navegador ----
const CFG_KEY = 'dexterity_insights_cfg_v1';
function cfgDefaults(){ return { metaGlobalH:8, metasPessoa:{}, ausencias:[], feriadosExtra:{}, feriadosRemovidos:[], ocultos:[], contratos:[], parcerias:[], papeis:{}, planos:[], alocacoes:[], skills:{}, tratados:{}, auditoria:[], planTemplates:[], projTipos:{}, pessoasPlanejadas:[], custosPessoa:{}, alocTravas:{}, alocSemTravas:{}, planosSemana:{}, agendaTickets:{}, inboxAvisos:{}, qualidadeHist:[], teamsHora:'08:00', mencoesIgnoradas:{}, gestores:[],
  ctrl:{ custoPadrao:0, cats:{} },   // 🏦 Controladoria: custo/h padrão + blocos ativos por categoria
  relcat:{ m:{} },                    // 📚 Central de Relatórios: overrides da matriz O/R/– por relatório×sigla
  perfis:{},                          // 🎓 {accountId:{nivel:'junior'|'pleno'|'senior', depto}} — 📈 Métricas por tipo
  rentab:{ planos:[] },               // 💹 Rentabilidade: planos {duração, carga vendida, valor-hora, cenários pessoa × mês}
  vigencias:{},                       // 🪪 {accountId:{ini,fim}} — admissão/desligamento (relatórios respeitam)
  agendaAuto:{},                      // 🔁 {serie:{projeto,titulo,por,quando}} — reunião recorrente vira ticket sozinha
  agendaIgnorar:{},                   // 🚫 {'s:serie'|'e:evento':{titulo,serie,por,quando}} — reunião que NÃO precisa de ticket
  scoreHist:{}, scoreInicio:'', scoreNomes:{},   // 🏅 Scoreboard: fotos diárias + data em que o placar começa a valer + nome de quem foi fotografado (quem sai do Jira continua com nome)
  teamsResumo:{ ativo:false, freq:'semanal', dia:5, hora:'17:00' },
  relSemanal:{ ativo:false, dia:5, hora:'16:00', parado:5 },   // 📊 Relatório semanal de sexta: dia/hora da foto + "parado" = N dias sem atualização
  // 🎯 Prioridades do time — configuração do painel/reunião semanal.
  reuniao:{ facilitador:'Jéssica Cavalheiro', ultimaReuniao:'', ataUltimaUrl:'', prioridades:{},
    statusDecisao:['Proposta de Solução','Aguardando Aprovação do Cliente','Aguardando Validação','Em Validação','📆 Reunião Agendada'],
    mapaNatureza:{ DAMS:'operacao', DEF:'entrega', PEA:'entrega', PEF:'entrega', IPA:'produtos', IMI:'produtos', ITPR:'rotinas', ARQ:'outros' },
    notionPorProjeto:{}, envioTeams:{ ativo:false, dias:[1], hora:'09:00' } },
  projGerentes:{},                    // 🧭 {KEY:[accountId,…]} — gerente(s) do projeto (ficha do 📁 projeto; 🧭 Pendências e relatório semanal)
  }; }
function carregaCfg(){
  try{ const c=JSON.parse(localStorage.getItem(CFG_KEY)); if(c&&typeof c==='object')
    return Object.assign(cfgDefaults(), c); }catch(e){}
  return cfgDefaults();
}
// Carimbo da config: sobe a cada salvamento/adoção remota. Quem memoriza cálculos que
// dependem de metas/ausências/ocultos (ex.: calcTimesheet) usa isto como chave.
let _cfgStamp=0;
function salvaCfg(){ _cfgStamp++; try{ localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); }catch(e){} salvaCfgRemota(); }
let cfg = carregaCfg();
let cfgShared = false;   // true quando a config vem/vai para o servidor (time)
// ---- Proteção contra perda de dados na config compartilhada ----
// O servidor versiona a config (rev). Toda gravação envia a rev de base; se outra
// pessoa/aba gravou depois, o servidor recusa e devolve o remoto — o cliente então
// ADOTA o remoto e re-aplica só as chaves que ESTA sessão alterou (merge), regravando.
// Sem conexão (ex.: janela de deploy), as mudanças ficam locais e sincronizam depois.
let _cfgRev=null;                                  // rev da última config remota adotada
let _cfgBase=JSON.parse(JSON.stringify(cfg));      // base p/ diff (o que esta sessão mudou)
let _cfgConectada=false, _cfgSujo=false, _cfgRetryT=null, _cfgAvisou=false;
// <cfg-mescla> ---- Mescla de TRÊS VIAS da config compartilhada (2026-10-03) ----
// Antes, a chave inteira que esta sessão tinha mexido vencia o remoto: uma aba antiga (ou o celular, ou um colega)
// com a 🤝 lista de contratos aberta devolvia a cópia velha da lista INTEIRA por cima — o contrato excluído voltava e
// a edição de outra pessoa sumia ("não consigo editar nem excluir os contratos"). Agora a mescla é campo a campo e,
// nas listas de itens com id (contratos, planos…), item a item: só o que ESTA sessão mudou de verdade vence. E vazio
// criado só para desenhar a tela ([] ou {} — pcDocs/pcEquipe/pcRateio…) não conta como mudança.
function cfgVazio(v){ return v==null||(Array.isArray(v)&&!v.length)||(typeof v==='object'&&!Array.isArray(v)&&!Object.keys(v).length); }
function cfgNorm(v){
  if(Array.isArray(v)) return v.map(cfgNorm);
  if(v&&typeof v==='object'){ const o={}; Object.keys(v).sort().forEach(k=>{ const x=cfgNorm(v[k]); if(!cfgVazio(x)) o[k]=x; }); return o; }
  return v;
}
function cfgIgual(a,b){ try{ const na=cfgNorm(a), nb=cfgNorm(b); return JSON.stringify(cfgVazio(na)?null:na)===JSON.stringify(cfgVazio(nb)?null:nb); }catch(e){ return false; } }
const cfgEhObj=(v)=>!!v&&typeof v==='object'&&!Array.isArray(v);
const cfgListaId=(v)=>v==null||(Array.isArray(v)&&v.every(x=>cfgEhObj(x)&&x.id!=null&&String(x.id)!==''));
function cfgMescla3(base, local, remoto){
  if(cfgIgual(local, base)) return remoto;                              // esta sessão não mexeu (ou só criou vazios)
  if(cfgIgual(remoto, base)||cfgIgual(remoto, local)) return local;     // só esta sessão mexeu
  if(cfgEhObj(local)&&cfgEhObj(remoto)){                                // as duas mexeram: campo a campo
    const b=cfgEhObj(base)?base:{}; const out={};
    new Set([...Object.keys(remoto), ...Object.keys(local)]).forEach(k=>{ const v=cfgMescla3(b[k], local[k], remoto[k]); if(v!==undefined) out[k]=v; });
    return out;
  }
  if(Array.isArray(local)&&Array.isArray(remoto)&&cfgListaId(base)&&cfgListaId(local)&&cfgListaId(remoto)){   // item a item, pelo id
    const mapa=(a)=>{ const m=new Map(); (a||[]).forEach(x=>m.set(String(x.id),x)); return m; };
    const B=mapa(base), L=mapa(local), R=mapa(remoto); const out=[]; const visto=new Set();
    const decide=(id)=>{ const b=B.get(id), l=L.get(id), r=R.get(id);
      if(b!==undefined&&l===undefined) return undefined;                // excluído AQUI: sai
      if(r===undefined){ if(b===undefined) return l;                     // criado aqui
        return cfgIgual(l,b)?undefined:l; }                               // excluído LÁ: só fica se esta sessão o editou de verdade
      if(l===undefined) return r;                                         // criado lá
      return cfgMescla3(b,l,r); };
    (remoto||[]).forEach(x=>{ const id=String(x.id); visto.add(id); const v=decide(id); if(v!==undefined) out.push(v); });
    (local||[]).forEach(x=>{ const id=String(x.id); if(visto.has(id)) return; visto.add(id); const v=decide(id); if(v!==undefined) out.push(v); });
    return out;
  }
  return local;                                                          // conflito de verdade num valor: vale o que esta pessoa acabou de fazer
}
// </cfg-mescla>
function cfgAdotaRemoto(j){
  _cfgStamp++;
  const remoto=Object.assign(cfgDefaults(), (j&&j.data)||{});
  // A base da próxima mescla é o que o servidor TEM (o remoto puro), não o resultado mesclado: o que esta sessão
  // re-aplicou ainda não está lá — se a regravação falhar, continua contando como mudança desta sessão.
  const srv=JSON.parse(JSON.stringify(remoto));
  if(_cfgBase){ new Set([...Object.keys(cfg), ...Object.keys(remoto)]).forEach(k=>{   // preserva só o que esta sessão alterou
    try{ const v=cfgMescla3(_cfgBase[k], cfg[k], remoto[k]); if(v===undefined) delete remoto[k]; else remoto[k]=v; }catch(e){} }); }
  try{ if(_cfgBase&&typeof pcApurMesclaGuarda==='function') pcApurMesclaGuarda(cfg, srv, remoto, _cfgBase); }catch(e){}   // R108: a pré-apuração (Jira) nunca se mistura com uma apuração oficial na mescla
  cfg=remoto; _cfgRev=(j&&j.rev)||null; _cfgBase=srv; _cfgConectada=true;
}
function avisaCfgOffline(){ if(_cfgAvisou) return; _cfgAvisou=true;
  try{ toast('⚠ Sem conexão com a config compartilhada — suas mudanças estão salvas neste navegador e serão sincronizadas ao reconectar.','warn'); }catch(e){} }
function agendaCfgRetry(){ if(_cfgRetryT) return;
  _cfgRetryT=setTimeout(async ()=>{ _cfgRetryT=null;
    try{ const j=await fetch('/api/config').then(r=>r.json());
      if(j && j.configurado){ cfgShared=true; cfgAdotaRemoto(j);
        if(_cfgSujo) salvaCfgRemota();
        try{ render(); }catch(e){}
        return; }
    }catch(e){}
    agendaCfgRetry();
  }, 25000); }
// Carrega a config compartilhada do servidor (se configurado); senão, mantém a local.
async function carregaCfgRemota(){
  try{
    const j = await fetch('/api/config').then(r=>r.json());
    if(j && j.configurado){
      cfgShared = true;
      if(j.data && typeof j.data==='object' && Object.keys(j.data).length){
        // Adota o remoto; edições feitas antes da resposta chegar são re-aplicadas pelo diff.
        cfgAdotaRemoto(j);
      } else { _cfgConectada=true; _cfgRev=(j&&j.rev)||null; _cfgBase=JSON.parse(JSON.stringify(cfg)); }
    }
  }catch(e){ _cfgConectada=false; avisaCfgOffline(); agendaCfgRetry(); }
}
// O servidor RECUSOU a gravação (token do Jira inválido, config grande demais…): a pessoa precisa saber na
// hora — antes ficava só no console e a tela dizia "salvo", mas ao recarregar a mudança sumia.
function avisaCfgRecusada(erro){ _cfgSujo=true; console.warn('Config não salva no servidor:', erro||'');
  // ⏰ R210: o servidor recusou uma CHAVE DE PAPEL (`lembretes`) — a tela não pode ficar mostrando o que o servidor não aceitou, nem arrastar a recusa nas gravações seguintes.
  if(/^Só gestores ou admin do painel alteram\b/.test(String(erro||'')) && /\blembretes\b/.test(String(erro||'')) && _cfgBase){
    try{
      if(_cfgBase.lembretes===undefined) delete cfg.lembretes; else cfg.lembretes=JSON.parse(JSON.stringify(_cfgBase.lembretes));
      _cfgSujo=!cfgIgual(cfg,_cfgBase);
      try{ if(typeof lmbRepinta==='function') lmbRepinta(); }catch(e){}
      toast('O servidor recusou: só gestor/admin muda os lembretes do time. Voltei ao que estava.','err'); return;
    }catch(e){}
  }
  try{ toast('⚠ Não foi possível gravar no servidor: '+humanizaErro(erro||'')+' A mudança ficou só neste navegador — corrija e salve de novo.','err'); }catch(e){} }
// Salva no servidor (quando compartilhado). Dispara junto com o salvar local.
// Exige credenciais do Jira (a gravação não é anônima); envia-as por cabeçalho.
// UMA gravação por vez (2026-10-09): duas no mesmo clique (ex.: agMarcaTicket + logAcao da Agenda) saíam com a
// mesma rev, a 2ª dava conflito contra a 1ª e a mescla descartava a mudança dela. Agora o pedido que chega com uma
// gravação no ar só marca "de novo" e, quando ela termina, sai a próxima com o cfg ATUAL e a rev nova. A base da
// mescla é a cópia do que foi ENVIADO (não o cfg de quando a resposta chega).
let _cfgEmVoo=false, _cfgDeNovo=false;
function salvaCfgRemota(){
  if(!_cfgConectada){                     // sem conexão (boot falhou ou caiu depois)
    if(cfgShared || _cfgRetryT){ _cfgSujo=true; avisaCfgOffline(); agendaCfgRetry(); }
    return;
  }
  if(!cfgShared) return;
  if(!_cfgEmVoo && !_cfgSujo && _cfgBase && cfgIgual(cfg, _cfgBase)) return;   // R296: nada mudou em relação ao que o servidor tem (o histórico de ações não mora mais aqui) — não sobe a config inteira
  if(_cfgEmVoo){ _cfgDeNovo=true; return; }
  _cfgEmVoo=true;
  const fim=()=>{ _cfgEmVoo=false; if(_cfgDeNovo){ _cfgDeNovo=false; salvaCfgRemota(); } };
  const id=idApontar();
  const h={'Content-Type':'application/json'};
  if(id){ h['X-Jira-Email']=id.email; if(id.token) h['X-Jira-Token']=id.token; }   // quem entrou pela Microsoft e ainda não deu o token: só a sessão (o embrulho do fetch acrescenta o Bearer)
  const enviado=JSON.parse(JSON.stringify(cfg));
  const corpo=Object.assign({ __rev:_cfgRev||'' }, enviado);
  try{ fetch('/api/config', { method:'POST', headers:h, body:JSON.stringify(corpo) })
    .then(r=>r.json()).then(j=>{
      if(j && j.ok){ _cfgRev=j.rev||_cfgRev; _cfgBase=enviado; _cfgSujo=false; return fim(); }
      if(j && j.conflito){
        // Outra pessoa/aba gravou depois de nós: adota o remoto, re-aplica o que
        // ESTA sessão mudou e tenta de novo com a rev nova (uma vez).
        cfgAdotaRemoto(j);
        const enviado2=JSON.parse(JSON.stringify(cfg));
        const corpo2=Object.assign({ __rev:_cfgRev||'' }, enviado2);
        fetch('/api/config', { method:'POST', headers:h, body:JSON.stringify(corpo2) })
          .then(r=>r.json()).then(j2=>{ if(j2 && j2.ok){ _cfgRev=j2.rev||_cfgRev; _cfgBase=enviado2; _cfgSujo=false; } else avisaCfgRecusada(j2&&j2.erro); })
          .catch(()=>{ _cfgSujo=true; }).then(fim);
        try{ toast('↻ Config atualizada por outra pessoa — suas mudanças foram mescladas por cima.','warn'); }catch(e){}
        try{ render(); }catch(e){}
        return;
      }
      if(j && j.ok===false) avisaCfgRecusada(j.erro);
      fim();
    })
    .catch(()=>{ _cfgEmVoo=false; _cfgDeNovo=false; _cfgSujo=true; _cfgConectada=false; avisaCfgOffline(); agendaCfgRetry(); }); }catch(e){ _cfgEmVoo=false; }
}
// Meta diária (em segundos) de uma pessoa: override individual ou meta global.
function metaSegDe(a){
  const h = (a && cfg.metasPessoa[a]!=null) ? cfg.metasPessoa[a] : cfg.metaGlobalH;
  return Math.max(0, Number(h)||0) * 3600;
}
// A pessoa está de ausência (férias etc.) nesse dia?
// 🪪 Vigência na empresa: {ini,fim} por pessoa (ambos opcionais). Fora da
// vigência a pessoa não é COBRADA (conta como ausência → meta/lacunas/score
// zerados) e some das visões de períodos em que não tem horas — o histórico
// (worklogs antigos) permanece intacto nos períodos em que estava ativa.
function vigenciaDe(a){ return (cfg.vigencias||{})[a]||null; }
function foraVigencia(a, dia){ const v=vigenciaDe(a); if(!v||!dia) return false;
  return !!((v.ini&&dia<v.ini)||(v.fim&&dia>v.fim)); }
function ehAusencia(a, dia){
  if(foraVigencia(a, dia)) return true;
  return (cfg.ausencias||[]).some(x => x.a===a && dia>=x.de && dia<=x.ate);
}
const dec = (seg) => (seg/3600).toFixed(2).replace('.',',');   // horas decimais p/ CSV (pt-BR)

const fmtH = (seg) => {
  const h = Math.floor(seg/3600), m = Math.round((seg%3600)/60);
  if (h && m) return `${h}h${String(m).padStart(2,'0')}`;
  if (h) return `${h}h`;
  return `${m}m`;
};
const pct = (n,d) => d ? Math.round(n/d*100) : 0;
const el = (h) => { const t=document.createElement('template'); t.innerHTML=h.trim(); return t.content.firstChild; };
// 🌐 Endereço público do portal do cliente: o cliente não passa pelo SSO da Vercel, então os
// links de convite/acesso apontam para o domínio customizado (cfg.portalUrl sobrepõe o padrão).
const PORTAL_URL_PADRAO='https://portal.dexterityit.com.br';
function portalBase(){ const u=(typeof cfg!=='undefined'&&cfg&&cfg.portalUrl)?String(cfg.portalUrl).trim():''; return (u||PORTAL_URL_PADRAO).replace(/\/+$/,''); }
const esc = (s) => String(s==null?'':s).replace(/[&<>]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
// Escape para VALOR de atributo (inclui aspas). O texto é lido de volta com getAttribute
// e renderizado via textContent, então não há injeção.
const escA = (s) => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
// ---- Feedback de ações de escrita: erros amigáveis, spinner em botão e toasts ----
// Traduz erros técnicos (rede, 401/403, 429, 5xx) em mensagens acionáveis para o time.
function humanizaErro(txt){
  const raw=String(txt==null?'':((txt&&txt.message)||txt));
  const s=raw.toLowerCase();
  if(/\b429\b|rate.?limit|too many|limite de (taxa|requisi)|muitas requisi/.test(s))
    return 'Muitas solicitações em pouco tempo. Aguarde alguns segundos e tente de novo.';
  // Antes da regra de credencial: "Unexpected token 'A', "An error o"… is not valid JSON" é o servidor que devolveu a página
  // de erro da Vercel (tempo esgotado, função que caiu) — não sessão vencida. O "token" solto casava aqui e mandava a pessoa
  // gerar um token novo à toa (2026-11-10).
  if(/tempo esgotado|function_invocation_timeout|\b504\b|gateway timeout|timed out|passou de \d+ ?s/.test(s))
    return 'O servidor demorou demais para responder (passou do limite de tempo). Tente de novo; se o período for longo, escolha um menor.';
  if(/unexpected token|is not valid json|resposta inv[áa]lida do servidor|an error occurred/.test(s))
    return 'O servidor respondeu com uma página de erro em vez dos dados. Tente de novo em instantes.';
  if(/\b401\b|\b403\b|unauthor|forbidden|token (de api )?(inv[áa]lid|expir|revog)|invalid token|credenc|permiss|expir|inv[áa]lid/.test(s))
    return 'Sua sessão do Jira pode ter expirado. Reabra “identifique-se” (aba Apontar) e gere um novo token de API.';
  if(/failed to fetch|networkerror|network error|load failed|offline|sem conex|timeout|timed out|aborted/.test(s))
    return 'Falha de conexão. Verifique sua internet e tente novamente.';
  if(/\b5\d\d\b|server error|internal|indispon|unavailable|bad gateway|gateway timeout/.test(s))
    return 'O serviço está instável no momento. Tente novamente em instantes.';
  return raw.trim() || 'Algo deu errado. Tente novamente.';
}
// Liga/desliga o estado "ocupado" (disabled + spinner) de um botão.
function ocupado(btn, on){ if(!btn) return; btn.disabled=!!on; btn.classList.toggle('is-busy', !!on); }
// Toast efêmero no canto inferior. tipo: 'ok' | 'err' | 'warn' | 'info'.
let _toastCont=null;
function toast(msg, tipo){
  if(!_toastCont){ _toastCont=document.createElement('div'); _toastCont.className='toasts'; document.body.appendChild(_toastCont); }
  const ic={ok:'✓',err:'⚠',warn:'⚠'}[tipo]||'ℹ';
  const t=document.createElement('div'); t.className='toast '+(tipo||'info');
  t.setAttribute('role','status'); t.setAttribute('aria-live','polite');
  t.innerHTML=`<span class="toast-ic">${ic}</span><span>${esc(msg)}</span>`;
  _toastCont.appendChild(t);
  requestAnimationFrame(()=>t.classList.add('show'));
  const dur=tipo==='err'?6500:(tipo==='warn'?5000:3500);
  setTimeout(()=>{ t.classList.remove('show'); setTimeout(()=>{ if(t.parentNode) t.remove(); },280); }, dur);
}
// 📡 OFFLINE DE LEITURA (2026-11-09, camada iPad): UM embrulho do window.fetch para /api/ da MESMA origem.
// O service worker (sw.js v3; v4 desde 2026-11-22) guarda a cópia dos GET da lista fechada e, sem rede, a devolve com o cabeçalho
// X-JI-Offline (ISO de quando foi guardada). Aqui: GET que volta com o cabeçalho (ou navigator.onLine falso) liga
// estado.offline={em,desde} e a faixa #offline-faixa; escrita (POST/PUT/PATCH/DELETE) sem rede é recusada ANTES da
// rede com uma frase clara (os try/catch das telas já mostram o erro) — nada é gravado nem enfileirado.
const OFFLINE_FRASE='📡 Sem conexão — nada foi gravado. Tente quando a internet voltar.';
function offlinePinta(){
  // a marca do cabeçalho fica na versão tonal (sem cor) enquanto não há rede — o "app inativo" da iconografia
  const lg=document.getElementById('dx-logo'); if(lg) lg.classList.toggle('dx-inativo', !!estado.offline);
  const f=document.getElementById('offline-faixa'); if(!f) return;
  const o=estado.offline;
  if(!o){ f.hidden=true; f.textContent=''; return; }
  let hh=''; if(o.em){ const d=new Date(o.em); if(!isNaN(d)) hh=d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}); }
  f.textContent=hh?`📡 Sem conexão — mostrando dados de ${hh} · gravações ficam para quando a rede voltar`
                  :'📡 Sem conexão — gravações ficam para quando a rede voltar';
  f.hidden=false;
}
// em = a cópia MAIS ANTIGA vista (a mais honesta quando a tela mistura leituras); sem ISO só marca o "desde".
function offlineMarca(emISO){
  const o=estado.offline||(estado.offline={ em:'', desde:new Date().toISOString() });
  if(emISO && (!o.em || emISO<o.em)) o.em=emISO;
  offlinePinta();
}
function offlineLimpa(){ if(estado.offline){ estado.offline=null; offlinePinta(); } }
// ---- 🪦 TICKET QUE SAIU DOS ABERTOS (2026-11-23, a pedido do usuário: "eu fecho um ticket e ele continua aberto
// na ferramenta") ----
// Por que voltava: a lista de abertos (/api/vencimentos) fica 5 min no cache da função do servidor, e esse cache NÃO é
// limpo pelo /api/transicao (cada função da Vercel tem a sua memória); o índice de busca do Jira ainda atrasa alguns
// segundos. Qualquer releitura depois de concluir (voltar da 🏠 Início, trocar a data, F5) trazia o ticket de volta.
// Regra, num lugar só:
//   • `tkSaiu(k)` — o ticket foi concluído ou excluído: sai JÁ das listas em memória (`tkPoda`) e ganha uma lápide de
//     10 min (> cache do servidor + atraso do índice); `tkVoltou(k)` desfaz (reabriu).
//   • TODA leitura de lista de ABERTOS (`tkCampoDaLista`: /api/vencimentos lista, analytics, status report e
//     /api/reunioes?abertos=) passa pelo embrulho do fetch, que tira da resposta o ticket com lápide
//     (`tkFiltraResposta`) — a resposta só é refeita quando um ticket com lápide está nela.
//   • depois de QUALQUER escrita (`invalidaCacheDados` → `tkEscreveu`) as leituras vão com `nocache=1` por 6 min
//     (`tkNocache()`), para status/data/responsável também não voltarem ao valor antigo.
//   • quem alimenta: o embrulho do fetch (logo abaixo) lê a resposta de TODO POST /api/transicao — `status.categoria`
//     (o status RESULTANTE, devolvido pelo servidor) ou `excluido` — então tela nova que conclua ticket por essa rota
//     não precisa lembrar de nada. Ticket que deixa de existir por OUTRA rota (transferir, reclassificar) chama `tkSaiu`.
// A lápide mora no localStorage (vale entre abas e depois do F5); sem localStorage, fica só na memória.
const TK_SAIU_TTL_MS=10*60*1000;
const TK_NOCACHE_MS=6*60*1000;
const TK_SAIU_LS='jirainsight_tk_saiu_v1';
const TK_RE_CHAVE=/^[A-Z][A-Z0-9_]*-\d+$/;
let _tkMem={ m:{}, e:0 }; let _tkLsOk=true;
function tkLe(){
  let o=_tkMem;
  if(_tkLsOk){ try{ o=JSON.parse(localStorage.getItem(TK_SAIU_LS)||'null'); }catch(e){ o=_tkMem; } }
  const agora=Date.now(); const m={}; const src=(o&&typeof o==='object'&&o.m&&typeof o.m==='object')?o.m:{};
  Object.keys(src).forEach(k=>{ const t=Number(src[k]); if(TK_RE_CHAVE.test(k)&&t>0&&t<=agora+60000&&agora-t<TK_SAIU_TTL_MS) m[k]=t; });
  const e=Number(o&&o.e)||0; const h=Number(o&&o.h)||0;
  return { m, e:(e>0&&e<=agora+60000)?e:0, h:(h>0&&h<=agora+60000)?h:0 };
}
function tkGrava(o){
  _tkMem=o;
  if(_tkLsOk){ try{ localStorage.setItem(TK_SAIU_LS, JSON.stringify(o)); }catch(e){ _tkLsOk=false; } }
}
function tkChave(k){ k=String(k||'').trim().toUpperCase(); return TK_RE_CHAVE.test(k)?k:''; }
// Tira o ticket das listas de ABERTOS que já estão em memória (todas as cópias: a tela não espera a releitura).
function tkPoda(k){
  const fora=(arr)=>arr.filter(x=>!(x&&x.k===k));
  const poda=(o,campo)=>{ if(o&&Array.isArray(o[campo])&&o[campo].some(x=>x&&x.k===k)) o[campo]=fora(o[campo]); };
  try{ const ap=estado.apontar; if(ap&&ap.porData) Object.keys(ap.porData).forEach(c=>poda(ap.porData[c],'tickets')); }catch(e){}
  try{ poda(estado.acoes&&estado.acoes.venc,'tickets'); }catch(e){}
  try{ const g=estado.gestao; if(g){ poda(g.dados,'tickets'); if(g.sel) delete g.sel[k]; } }catch(e){}
  try{ poda(estado.alertas&&estado.alertas.dados,'tickets'); }catch(e){}
  try{ const tr=estado.triagem; if(tr){ poda(tr.dados,'itens'); poda(tr.todos,'itens'); } }catch(e){}   // 🧟 Fila de triagem (20i)
  try{ poda(estado.analytics&&estado.analytics.dados,'abertos'); }catch(e){}
  try{ const gp=estado.gp; if(gp){ poda(gp.dados,'abertos'); Object.keys(gp.cache||{}).forEach(c=>poda(gp.cache[c]&&gp.cache[c].dados,'abertos')); } }catch(e){}
  try{ const sr=estado.sr; if(sr){ poda(sr.dados,'itens'); Object.keys(sr.cache||{}).forEach(c=>poda(sr.cache[c]&&sr.cache[c].dados,'itens')); } }catch(e){}
  try{ poda(estado.prioridades&&estado.prioridades.venc,'tickets'); }catch(e){}
  try{ poda(estado.metricas&&estado.metricas.abertos,'tickets'); }catch(e){}
  try{ if(typeof _tkbCache!=='undefined') Object.keys(_tkbCache).forEach(c=>poda(_tkbCache[c],'tickets')); }catch(e){}   // 🎫 busca (12b)
  try{ poda(estado.reuvinc&&estado.reuvinc.dados,'tickets'); }catch(e){}   // 🔗 Vincular a tickets (24)
  try{ const ck=estado.cockpit; if(ck&&ck.an&&ck.an.m) Object.keys(ck.an.m).forEach(c=>poda(ck.an.m[c]&&ck.an.m[c].dados,'abertos')); }catch(e){}   // 🧭 Meus projetos (20f)
}
function tkSaiu(k){
  k=tkChave(k); if(!k) return;
  const o=tkLe(); o.m[k]=Date.now(); o.e=Date.now(); tkGrava(o);
  tkPoda(k);
  if(estado.acoes) estado.acoes.vencSujo=true;
}
function tkVoltou(k){
  k=tkChave(k); if(!k) return;
  const o=tkLe(); delete o.m[k]; o.e=Date.now(); tkGrava(o);
}
// Qual campo da resposta é a lista de ABERTOS ('' = esta rota não é lista de abertos: fichas, concluídos sem horas,
// menções, base de reunião e bloqueios ficam como vieram).
function tkCampoDaLista(u){
  const q=u.searchParams;
  if(u.pathname==='/api/reunioes') return (q.has('abertos')||q.has('vinc'))?'tickets':'';
  if(u.pathname!=='/api/vencimentos') return '';
  if(q.has('detalhe')||q.has('chaves')||q.has('mencoes')||q.has('semHoras')||q.has('reuniao')||q.has('bloqueios')) return '';
  if(q.has('statusrep')) return 'itens';
  if(q.has('analytics')) return 'abertos';
  if(q.has('triagem')) return 'itens';
  return 'tickets';
}
// Tira da resposta o ticket com lápide. Sem lápide, sem lista ou sem ticket marcado nela → a MESMA resposta.
function tkFiltraResposta(u, r){
  let campo=''; try{ campo=tkCampoDaLista(u); }catch(e){}
  if(!campo||!r||!r.ok) return r;
  const m=tkLe().m; const tg=typeof trgMemPoe==='function'&&Object.keys(trgMemLe()).length>0;   // 🧟 a classificação que o servidor confirmou há pouco (20i)
  if(!tg&&!Object.keys(m).length) return r;
  return r.clone().json().then(j=>{
    if(!j||!Array.isArray(j[campo])) return r;
    const morto=j[campo].some(t=>t&&m[t.k]); if(morto) j[campo]=j[campo].filter(t=>!(t&&m[t.k]));
    if(!(tg&&trgMemPoe(u,j[campo]))&&!morto) return r;
    const h=new Headers(r.headers); h.delete('content-length'); h.delete('content-encoding');
    return new Response(JSON.stringify(j), { status:r.status, statusText:r.statusText, headers:h });
  }, ()=>r);
}
// categoria = statusCategory.key do status em que o ticket FICOU (new | indeterminate | done).
function tkStatusMudou(k, categoria){ if(categoria==='done') tkSaiu(k); else if(categoria) tkVoltou(k); }
function tkEscreveu(){ const o=tkLe(); o.e=Date.now(); tkGrava(o); }
// ⚡ X-JI-Marcas (login-perf, 2026-11-28): quando o SERVIDOR confere o próprio cache contra as marcas "horas"/"listas" gravadas
// no banco (cada escrita toca a marca; cache criado antes dela não vale), o navegador NÃO precisa mais furar o cache com
// `nocache=1` por 21/6 min depois de cada escrita — era isso que fazia quem aponta o dia inteiro viver sem cache (e lento).
// O sinal é o cabeçalho `X-JI-Marcas: 1` nas respostas de /api/tempo e /api/vencimentos (ligado/desligado pelo embrulho do
// fetch, abaixo): sem ele (servidor sem marcas, banco fora do ar) tudo segue como antes. O ↻/🔄 (`forca`) continuam sem cache:
// mudança feita direto no Jira não passa por marca nenhuma.
window.__jiMarcas=false;
function tkNocache(){ if(window.__jiMarcas) return false; const e=tkLe().e; return e>0&&(Date.now()-e)<TK_NOCACHE_MS; }
// ---- ⏱ HORAS QUE ACABARAM DE SER LANÇADAS (2026-11-24, a pedido do usuário: "criei os tickets, coloquei as horas
// neles e elas não aparecem aqui") ----
// As horas do período (📊 Timesheet, 🏆 Ranking, Resumo…) vêm de `estado.tempo`, lido de /api/tempo — que fica 20 min
// no cache da função do servidor (o cacheClear do /api/apontar não o alcança) e, na tela, não era relido depois de um
// lançamento: só o ⏱ Apontar tinha a própria janela. Quem lançava horas pela 📅 Agenda ou por um convite abria o
// Timesheet e não via o que acabara de lançar; nem o ↻ do topo furava o cache do servidor. Regra:
//   • todo POST /api/apontar que não é só validação (embrulho do fetch) e todo `registraExtraDia` marcam a hora da
//     escrita (`tkEscreveuHoras`, no mesmo localStorage da lápide — vale entre abas e depois do F5);
//   • por 21 min (> cache do servidor) as leituras do período vão com `nocache=1` (`tkNocacheHoras`, no `buscaDados`);
//   • ao ENTRAR numa tela que usa o período (`VCHROME[v].per`), se houve lançamento depois da última leitura — ou a
//     leitura foi feita menos de 90 s depois dele (o Clockwork pode ainda não ter devolvido) —, o período é relido
//     (`tempoPrecisaReler`, usado no `vaiPara`). O ↻ do topo passou a ler sempre sem o cache do servidor.
const TK_HORAS_NOCACHE_MS=21*60*1000;
const TK_HORAS_ASSENTA_MS=90*1000;
function tkEscreveuHoras(){ const o=tkLe(); o.h=Date.now(); o.e=o.h; tkGrava(o); }
function tkNocacheHoras(){ if(window.__jiMarcas) return false; const h=tkLe().h; return h>0&&(Date.now()-h)<TK_HORAS_NOCACHE_MS; }
// Sem prazo (revisão do PR #245): quem lança horas e só abre o Timesheet 25 min depois ainda está com os dados lidos
// ANTES do lançamento — o que decide é a hora da leitura, não há quanto tempo foi o lançamento. (O prazo de 21 min é
// só do `nocache`: depois dele a cópia do servidor anterior ao lançamento já venceu sozinha.)
function tempoPrecisaReler(){
  const h=tkLe().h; if(!h) return false;
  return (Number(estado.tempoLidoEm)||0) < h+TK_HORAS_ASSENTA_MS;
}
// Uma leitura de horas pedida em `em` é ANTERIOR ao último lançamento? (cópias em memória: outro período em
// `estado.cache`, faixas do 🏆 Ranking em `estado.ranking.tempoPer` — valem até haver lançamento depois delas)
function horasDepoisDe(em){ const h=tkLe().h; return !!h && (Number(em)||0) < h; }
// Resposta de um POST /api/transicao (chamado pelo embrulho do fetch, ANTES de a tela continuar).
function tkDepoisDaTransicao(j){
  try{ if(typeof trgMemDaResposta==='function') trgMemDaResposta(j); }catch(e){}   // 🧟 inclusive o 409 `mudou`, que traz o que o ticket tem agora
  if(!j||j.ok!==true||!j.issue) return;
  if(!j.transicoes){ try{ if(typeof apTrInvalida==='function') apTrInvalida(j.issue); }catch(e){} }   // ⚡ o status pode ter mudado: a lista de opções em cache (13) sai
  if(j.excluido) tkSaiu(j.issue);
  else if(j.status&&j.status.categoria) tkStatusMudou(j.issue, j.status.categoria);
}
// ---- 🔑 LOGIN (2026-11-29): a sessão da Microsoft e o token do Jira pedido sob demanda — o embrulho do fetch abaixo é o ÚNICO ponto ----
// A identidade (`dexterity_apontar_id_v1`) pode ter e-mail + token (como sempre) e/ou uma SESSÃO do Hub (`sessao`, `sessaoExp` em ms),
// emitida no login com a Microsoft. Para todo pedido same-origin /api/*: (1) lê a identidade direto do localStorage (o 13 carrega
// depois); (2) com sessão válida e sem `Authorization` no pedido, acrescenta `Authorization: Bearer <sessao>` e, se faltar,
// `x-jira-email` (o service worker usa na chave da cópia offline); (3) tira `x-jira-token` vazio/'undefined'/'null' (as telas
// montam o header com `id.token||''`); (4) se a resposta é 401 com `precisaToken:true` (o servidor identificou a sessão, mas
// gravar no Jira exige o token da pessoa — ou o Jira recusou o token guardado: `tokenInvalido:true`) e o pedido não é a própria
// validação nem uma chamada ?auth, pede o token (`idPedeToken`, 13c — UMA sobreposição por vez, pedidos simultâneos aguardam a mesma
// Promise) e REPETE o pedido uma única vez com email/token no corpo JSON (se o corpo é JSON-objeto) e nos headers x-jira-*.
// Cancelou → quem chamou recebe o 401 original (as telas já mostram o `erro`). Sessão vencida (`sessaoExp` ≤ agora) = sem sessão.
const ID_LS_CHAVE='dexterity_apontar_id_v1';
function jiIdLs(){ try{ const o=JSON.parse(localStorage.getItem(ID_LS_CHAVE)); return (o&&typeof o==='object')?o:null; }catch(e){ return null; } }
function jiSessaoViva(o){ return !!(o&&o.sessao&&o.email&&Number(o.sessaoExp)>Date.now()); }
function jiTokenVazio(t){ const s=String(t==null?'':t).trim(); return !s||s==='undefined'||s==='null'; }
function jiPreparaHeaders(input, init){
  const h=new Headers();
  try{ if(input&&typeof input==='object'&&input.headers) new Headers(input.headers).forEach((v,k)=>h.set(k,v)); }catch(e){}
  try{ if(init&&init.headers) new Headers(init.headers).forEach((v,k)=>h.set(k,v)); }catch(e){}
  if(h.has('x-jira-token')&&jiTokenVazio(h.get('x-jira-token'))) h.delete('x-jira-token');
  const id=jiIdLs();
  if(jiSessaoViva(id)&&!h.has('authorization')){
    h.set('Authorization','Bearer '+id.sessao);
    if(!String(h.get('x-jira-email')||'').trim()) h.set('x-jira-email', id.email);
  }
  return h;
}
function jiEhValidacao(init){ try{ return /"validar"\s*:\s*(true|1)/.test(String((init&&init.body)||'')); }catch(e){ return false; } }
// O pedido repetido: e-mail/token no corpo (JSON-objeto) e nos headers; FormData/corpo não-JSON: só headers.
function jiRepeteInit(init, nid){
  const h=new Headers(init.headers); h.set('x-jira-email', nid.email); h.set('x-jira-token', nid.token);
  const novo=Object.assign({}, init, { headers:h });
  if(typeof init.body==='string'){
    try{ const c=JSON.parse(init.body); if(c&&typeof c==='object'&&!Array.isArray(c)){ c.email=nid.email; c.token=nid.token; novo.body=JSON.stringify(c); } }catch(e){}
  }
  return novo;
}
// O token que ESTE pedido levou (header x-jira-token ou `token` do corpo JSON); '' = foi sem token.
function jiTokenDoPedido(init){
  try{ const h=new Headers(init&&init.headers); const t=h.get('x-jira-token'); if(!jiTokenVazio(t)) return String(t).trim(); }catch(e){}
  try{ if(init&&typeof init.body==='string'){ const c=JSON.parse(init.body); if(c&&typeof c==='object'&&!jiTokenVazio(c.token)) return String(c.token).trim(); } }catch(e){}
  return '';
}
function jiPrecisaToken(r, input, init, reenvia){
  if(!r||r.status!==401||typeof idPedeToken!=='function'||jiEhValidacao(init)) return r;
  return r.clone().json().then(j=>{
    if(!(j&&j.precisaToken===true)) return r;
    // Revisão do PR #250: uma ação com VÁRIAS chamadas (criar → apontar → mudar status) captura a identidade uma vez, antes de a
    // pessoa informar o token — as chamadas seguintes saem sem ele (ou com o velho) e voltam aqui. Se o token GUARDADO agora é
    // outro que não o que este pedido levou, a pessoa já respondeu: repete com o guardado, sem perguntar de novo. (Guardado ==
    // enviado → foi ELE o recusado: aí sim pergunta. A resposta do pedido repetido é sempre a final — nunca um laço.)
    const g=jiIdLs();
    if(g&&g.email&&!jiTokenVazio(g.token)&&String(g.token).trim()!==jiTokenDoPedido(init)) return reenvia(input, jiRepeteInit(init, { email:g.email, token:String(g.token).trim() }));
    return idPedeToken('', { invalido:j.tokenInvalido===true, erro:j.erro }).then(nid=>{
      if(!(nid&&nid.token&&nid.email)) return r;     // cancelou: a resposta original (401) segue para a tela
      return reenvia(input, jiRepeteInit(init, nid)); // repete UMA vez — a resposta dele é a final, sem novo pedido de token
    });
  }, ()=>r);
}
(function fetchApp(){
  if(window.__fetchApp||typeof window.fetch!=='function') return; window.__fetchApp=true;
  const orig=window.fetch.bind(window);
  const comOffline=function(input, init){
    let u=null, metodo='GET';
    try{
      const href=typeof input==='string'?input:(input&&input.url)||String(input);
      const x=new URL(href, location.href); if(x.origin===location.origin && x.pathname.startsWith('/api/')) u=x;
      metodo=String((init&&init.method)||(input&&typeof input==='object'&&input.method)||'GET').toUpperCase();
    }catch(e){}
    if(!u) return orig(input, init);
    if(metodo!=='GET'&&metodo!=='HEAD'){
      if(navigator.onLine===false){ offlineMarca(''); return Promise.reject(new Error(OFFLINE_FRASE)); }
      // 🪦 a resposta da transição diz em que status o ticket ficou: a lápide nasce AQUI, antes de a tela continuar
      // (lê uma cópia do corpo; a resposta que a tela recebe segue intacta; falha de leitura não muda nada).
      if(u.pathname==='/api/transicao'){
        return orig(input, init).then(r=>r.clone().json().then(j=>{ try{ tkDepoisDaTransicao(j); }catch(e){} return r; }, ()=>r));
      }
      // ⏱ lançamento de horas (apontar, convidar com o meu apontamento, confirmar convite): as leituras do período
      // passam a ir sem o cache do servidor. A validação da identidade usa a mesma rota e não conta.
      if(u.pathname==='/api/apontar'){
        let soValida=false; try{ soValida=/"validar"\s*:\s*(true|1)/.test(String((init&&init.body)||'')); }catch(e){}
        return orig(input, init).then(r=>{ if(!soValida&&r.ok){ try{ tkEscreveuHoras(); }catch(e){} } return r; });
      }
      return orig(input, init);
    }
    return orig(input, init).then(r=>{
      try{
        const off=r.headers.get('X-JI-Offline');
        if(off) offlineMarca(off);
        else if(r.ok && navigator.onLine!==false) offlineLimpa();
        // ⚡ as leituras de horas/listas dizem se o servidor as confere contra as marcas (ver tkNocache)
        if(r.ok&&(u.pathname==='/api/tempo'||u.pathname==='/api/vencimentos')) window.__jiMarcas=(r.headers.get('X-JI-Marcas')==='1'&&!off);
      }catch(e){}
      return tkFiltraResposta(u, r);   // 🪦 lista de abertos sem o ticket que acabou de ser concluído
    });
  };
  // o que as telas chamam: identidade (Bearer, headers limpos) por fora, offline/lápides/marcas por dentro, token sob demanda na volta
  window.fetch=function(input, init){
    let u=null;
    try{ const href=typeof input==='string'?input:(input&&input.url)||String(input);
      const x=new URL(href, location.href); if(x.origin===location.origin && x.pathname.startsWith('/api/')) u=x; }catch(e){}
    if(!u) return comOffline(input, init);
    const init1=Object.assign({}, init||{}, { headers:jiPreparaHeaders(input, init) });
    const p=comOffline(input, init1);
    if(u.searchParams.has('auth')) return p;   // a própria chamada de login/validação nunca abre a sobreposição
    return p.then(r=>jiPrecisaToken(r, input, init1, comOffline));
  };
  window.addEventListener('offline', ()=>{ offlineMarca(''); });
  window.addEventListener('online', ()=>{ offlineLimpa(); });
  if(navigator.onLine===false) setTimeout(()=>offlineMarca(''),0);
})();
// Skeleton de carregamento que imita o painel (KPIs + tabela) com shimmer.
function skeletonPainel(){
  const kpis=Array.from({length:4},()=>`<div class="skel-kpi"><div class="skel skel-l"></div><div class="skel skel-v"></div></div>`).join('');
  const linhas=Array.from({length:6},()=>`<div class="skel-row"><div class="skel" style="width:32%"></div><div class="skel" style="width:14%"></div><div class="skel" style="width:14%"></div><div class="skel" style="width:18%"></div><div class="skel" style="width:10%"></div></div>`).join('');
  return `<div class="skel-wrap" aria-busy="true" aria-label="Carregando…"><div class="skel-kpis">${kpis}</div><div class="skel-card"><div class="skel skel-h"></div>${linhas}</div></div>`;
}

// ---- Tooltip flutuante moderno (segue o cursor) ----
// Qualquer elemento com data-tip mostra o tooltip; data-tip2 é a 2ª linha; data-tipk a 3ª (dica).
// R350: o conteúdo do balão só muda por tipMonta() (ninguém escreve no .tip por fora) e só é refeito quando o texto muda. O elemento
// sob o ponteiro NUNCA é guardado: o texto é relido dele a cada movimento.
let _tipEl=null;
let _tipTxt=null, _tipVis=false, _tipX=0, _tipY=0, _tipRaf=0;   // texto montado · à vista? · ponto do último movimento · quadro já marcado
function _tip(){ if(!_tipEl){ _tipEl=document.createElement('div'); _tipEl.className='tip'; document.body.appendChild(_tipEl); } return _tipEl; }
function tipChave(t1,t2,t3){ return (t1==null?'':String(t1))+'\u0000'+(t2||'')+'\u0000'+(t3||''); }
function tipMonta(t1,t2,t3){
  const t=_tip(), ch=tipChave(t1,t2,t3); if(_tipTxt===ch) return;
  t.innerHTML='';
  const a=document.createElement('div'); a.className='tip-t'; a.textContent=t1; t.appendChild(a);
  if(t2){ const b=document.createElement('div'); b.className='tip-s'; b.textContent=t2; t.appendChild(b); }
  if(t3){ const c=document.createElement('div'); c.className='tip-k'; c.textContent=t3; t.appendChild(c); }
  _tipTxt=ch;
}
// Monta, mostra e posiciona NA HORA (toque curto, toque longo, primeira exibição e troca de texto).
function mostraTip(t1,t2,t3,x,y){
  tipMonta(t1,t2,t3); _tip().style.display='block'; _tipVis=true;
  if(_tipRaf){ cancelAnimationFrame(_tipRaf); _tipRaf=0; }   // o quadro pendente era do texto anterior: posicionar duas vezes mudaria a medida na borda
  posicionaTip(x,y);
}
// Movimento do mouse: mesmo texto e balão à vista → só anota o ponto e posiciona UMA vez no próximo quadro.
function tipSegue(t1,t2,t3,x,y){
  if(!_tipVis||_tipTxt!==tipChave(t1,t2,t3)){ mostraTip(t1,t2,t3,x,y); return; }
  _tipX=x; _tipY=y;
  if(!_tipRaf) _tipRaf=requestAnimationFrame(()=>{ _tipRaf=0; if(_tipVis) posicionaTip(_tipX,_tipY); });
}
function posicionaTip(x,y){ const t=_tip(); const w=t.offsetWidth, h=t.offsetHeight, m=14;
  let nx=x+m, ny=y+m;
  if(nx+w+8>window.innerWidth) nx=x-w-m; if(nx<6) nx=6;
  if(ny+h+8>window.innerHeight) ny=y-h-m; if(ny<6) ny=6;
  t.style.left=nx+'px'; t.style.top=ny+'px';
}
function escondeTip(){ if(_tipEl) _tipEl.style.display='none'; _tipVis=false; }
document.addEventListener('mousemove', (e)=>{
  const t=e.target.closest && e.target.closest('[data-tip]');
  if(t) tipSegue(t.getAttribute('data-tip'), t.getAttribute('data-tip2'), t.getAttribute('data-tipk'), e.clientX, e.clientY);
  else if(_tipVis) escondeTip();
}, {passive:true});
document.addEventListener('scroll', escondeTip, {passive:true, capture:true});
// No toque não existe mousemove: um toque em [data-tip] mostra a dica por 2,5 s (e some ao tocar fora).
let _tipTimer=0;
document.addEventListener('click', (e)=>{
  if(!(window.matchMedia&&matchMedia('(pointer:coarse)').matches)) return;
  const t=e.target.closest && e.target.closest('[data-tip]');
  clearTimeout(_tipTimer);
  if(!t){ escondeTip(); return; }
  mostraTip(t.getAttribute('data-tip'), t.getAttribute('data-tip2'), t.getAttribute('data-tipk'), e.clientX, e.clientY);
  _tipTimer=setTimeout(escondeTip, 2500);
}, {passive:true});

// ---- Datas (fuso America/Sao_Paulo no cliente, aritmética em UTC nas strings) ----
const hojeSP = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());
function proxDia(s){ const [y,m,d]=s.split('-').map(Number); return new Date(Date.UTC(y,m-1,d+1)).toISOString().slice(0,10); }
function listaDias(a,b){ if(!a||!b) return []; const out=[]; let d=a, g=0; while(d<=b && g++<400){ out.push(d); d=proxDia(d); } return out; }
function diaSemana(s){ const [y,m,d]=s.split('-').map(Number); return new Date(Date.UTC(y,m-1,d,12)).getUTCDay(); } // 0=dom … 6=sáb
const ehUtil = (s) => { const w=diaSemana(s); return w>=1 && w<=5; };
// Chave da semana (segunda-feira AAAA-MM-DD) de uma data — usada para normalizar
// "horas extras por semana" num período qualquer (mês, ano…).
function semChave(s){ const [y,m,d]=s.split('-').map(Number); const dt=new Date(Date.UTC(y,m-1,d,12));
  const wd=(dt.getUTCDay()+6)%7; dt.setUTCDate(dt.getUTCDate()-wd); return dt.toISOString().slice(0,10); }

// ---- Feriados nacionais brasileiros (calculados — sem depender de internet) ----
// Inclui os fixos + os móveis (Carnaval, Sexta-feira Santa, Corpus Christi) via Páscoa
// (algoritmo de Meeus/Butcher). Ajustável em Metas: dá p/ adicionar feriados
// municipais/estaduais (feriadosExtra) e remover os facultativos (feriadosRemovidos).
function _pascoa(ano){
  const a=ano%19, b=Math.floor(ano/100), c=ano%100, d=Math.floor(b/4), e=b%4,
    f=Math.floor((b+8)/25), g=Math.floor((b-f+1)/3), h=(19*a+b-d-g+15)%30,
    i=Math.floor(c/4), k=c%4, l=(32+2*e+2*i-h-k)%7, m=Math.floor((a+11*h+22*l)/451),
    mes=Math.floor((h+l-7*m+114)/31), dia=((h+l-7*m+114)%31)+1;
  return new Date(Date.UTC(ano, mes-1, dia));
}
function _isoUTC(d){ return d.toISOString().slice(0,10); }
function _addDataDias(d,n){ const x=new Date(d); x.setUTCDate(x.getUTCDate()+n); return x; }
function feriadosNacionais(ano){
  const p=_pascoa(ano); const f={};
  f[`${ano}-01-01`]='Confraternização Universal';
  f[_isoUTC(_addDataDias(p,-48))]='Carnaval';
  f[_isoUTC(_addDataDias(p,-47))]='Carnaval';
  f[_isoUTC(_addDataDias(p,-2))]='Sexta-feira Santa';
  f[`${ano}-04-21`]='Tiradentes';
  f[`${ano}-05-01`]='Dia do Trabalho';
  f[_isoUTC(_addDataDias(p,60))]='Corpus Christi';
  f[`${ano}-09-07`]='Independência';
  f[`${ano}-10-12`]='Nossa Senhora Aparecida';
  f[`${ano}-11-02`]='Finados';
  f[`${ano}-11-15`]='Proclamação da República';
  if(ano>=2024) f[`${ano}-11-20`]='Consciência Negra';
  f[`${ano}-12-25`]='Natal';
  return f;   // { 'YYYY-MM-DD': nome }
}
const _ferCache={};
function feriadosDoAno(ano){ return _ferCache[ano] || (_ferCache[ano]=feriadosNacionais(ano)); }
// Nome do feriado nesse dia (considerando extras/removidos da config); '' se não for.
function nomeFeriado(dia){
  if((cfg.feriadosRemovidos||[]).includes(dia)) return '';
  const ex=cfg.feriadosExtra||{}; if(ex[dia]) return ex[dia];
  return feriadosDoAno(+dia.slice(0,4))[dia] || '';
}
const ehFeriado = (dia) => !!nomeFeriado(dia);

// Pessoas ativas do Jira não dependem do período: UMA busca por sessão, compartilhada por
// todas as telas (Agenda, Apontar, filtros). `forca` rebusca; resposta ruim não fica guardada.
let _usuariosP=null;
function usuariosP(forca){
  if(forca||!_usuariosP){
    _usuariosP=fetch('/api/usuarios').then(r=>r.json()).then(j=>{ if(!j||!j.pessoas) _usuariosP=null; return j||{}; })
      .catch(()=>{ _usuariosP=null; return {}; });
  }
  return _usuariosP;
}
// As três leituras do período, em paralelo. Separado de carrega() para o boot poder
// dispará-las ANTES de a config compartilhada responder (ver 30-eventos-boot.js).
// Lê o corpo como JSON SEM quebrar quando a Vercel devolve a página de erro dela em texto ("An error occurred with your
// deployment… FUNCTION_INVOCATION_TIMEOUT") — a função passou do limite de tempo ou caiu. Devolve {erro} com o motivo em
// português; o "Unexpected token 'A'… is not valid JSON" cru virava "credenciais inválidas" na tela (2026-11-10).
async function jsonOuErro(r){
  const txt=await r.text();
  try{ return JSON.parse(txt); }
  catch(_){
    const timeout=r.status===504||/FUNCTION_INVOCATION_TIMEOUT|timed out|Task timed out/i.test(txt);
    return { erro: timeout ? `tempo esgotado — o servidor passou do limite lendo os dados (HTTP ${r.status})`
      : `resposta inválida do servidor (HTTP ${r.status})`, timeout };
  }
}
function buscaDados(periodo, forca){
  const q = (forca||tkNocacheHoras()) ? '&nocache=1' : '';   // ⏱ horas lançadas há pouco: sem o cache de 20 min do servidor
  return Promise.all([
    fetch(`/api/tempo?janela=${periodo}${q}`).then(jsonOuErro).catch(e=>({erro:String(e.message||e)})),
    fetch(`/api/atividade?janela=${periodo}${q}`).then(jsonOuErro).catch(e=>({erro:String(e.message||e)})),
    usuariosP(!!forca),
  ]);
}
let _prefetch=null;   // {periodo, p}: leitura já em voo, iniciada no boot
function prefetchDados(periodo){ _prefetch={ periodo, em:Date.now(), p: buscaDados(periodo, false) }; }
// `forca=true` ignora o cache do navegador E o do servidor (nocache=1): os dados
// voltam direto do Clockwork/Jira — é o "Forçar atualização" do Timesheet.
// 🛡 Período trocado no meio da leitura (2026-12-08, medido: "Este mês" e depois "7 dias" antes da resposta deixava os dados do mês
// rotulados "7 dias"). Cada chamada ganha um número; resposta ou erro de chamada VELHA é descartado (nada entra no estado, no cache
// nem na tela) e quem chamou recebe `obsoleta` — o `recarrega` da chamada nova é quem desenha. Mesma ideia do `recarregaHoras`.
let _carregaSeq=0;
function carregaObsoleta(){ const e=new Error('leitura obsoleta'); e.obsoleta=true; return e; }
async function carrega(periodo, forca){
  const meu=++_carregaSeq;
  if (!forca && estado.cache[periodo] && !horasDepoisDe(estado.cache[periodo].lidoEm)) { const c=estado.cache[periodo];   // cópia lida antes de um lançamento de horas não serve
    estado.tempo=c.tempo; estado.atividade=c.atividade; estado.usuarios=c.usuarios||{}; estado.usuariosInativos=c.inativos||{}; estado.avisoAtiv=c.avisoAtiv||''; estado.tempoLidoEm=c.lidoEm||0; return; }
  let pend=null;
  let pedidoEm=Date.now();   // ⏱ quando a leitura foi PEDIDA: lançamento posterior pede nova leitura (tempoPrecisaReler)
  if(!forca && _prefetch && _prefetch.periodo===periodo){ pend=_prefetch.p; pedidoEm=_prefetch.em||0; }   // aproveita o que o boot já pediu
  _prefetch=null;
  let t,a,u;
  try{ [t,a,u] = await (pend||buscaDados(periodo, forca)); }
  catch(e){ if(meu!==_carregaSeq) throw carregaObsoleta(); throw e; }
  if (meu!==_carregaSeq) throw carregaObsoleta();   // outra leitura (outro período) começou: esta resposta não vale
  if (t.erro) throw new Error('Tempo (Clockwork): '+t.erro);   // tempo é essencial
  estado.tempoLidoEm = pedidoEm;
  let aviso='';
  if (a.erro){                                                // atividade indisponível (ex.: janela muito grande): segue só com horas
    aviso = 'Atividade do Jira indisponível ('+a.erro+'). Mostrando apenas as horas (Clockwork).';
    a = { meta:{ ...(t.meta||{}), concluidasPorProjeto:{}, concluidasTotal:0 }, pessoas:{}, projetos:{}, resumos:{}, eventos:[] };
  }
  const usuarios = (u && u.pessoas && typeof u.pessoas==='object') ? u.pessoas : {};
  // quem saiu do Jira (2026-10-24): só para dar NOME ao que ficou guardado pelo accountId (🏅 Scoreboard) — nunca entra no elenco
  const inativos = (u && u.inativos && typeof u.inativos==='object') ? u.inativos : {};
  const ocultos=new Set((cfg.ocultos||[]).map(o=>o.a));
  Object.keys(usuarios).forEach(id=>{ if(RE_EXCLUIR.test((usuarios[id]&&usuarios[id].nome)||'') || ocultos.has(id)) delete usuarios[id]; });
  removeUsuariosTecnicos(t, a);
  aplicaVigenciaUsuarios(usuarios, t, a);
  estado.tempo=t; estado.atividade=a; estado.usuarios=usuarios; estado.usuariosInativos=inativos; estado.avisoAtiv=aviso;
  aposLeituraDoPeriodo(t, forca);
  estado.cache[periodo]={tempo:t,atividade:a,usuarios,inativos,avisoAtiv:aviso,lidoEm:pedidoEm};
}
// Dados frescos do Clockwork já incluem o que foi apontado nos dias que o período cobre: o acumulador otimista desses
// dias sai. Dentro da janela própria do ⏱ Apontar (meusLogs) ele FICA — a releitura dela (sem cache, marcada aqui)
// é quem reconcilia, senão um apontamento recém-feito sumiria até o Clockwork responder de novo.
// (Separado do carrega() em 2026-11-28: `recarregaHoras` — a releitura SÓ do tempo depois de lançar — faz o mesmo.)
function aposLeituraDoPeriodo(t, forca){
  const ap=estado.apontar; const m=ap.meusLogs; const mt=(t&&t.meta)||{};
  const cobre=(d)=>!!(m&&m.de&&d>=m.de&&d<=m.ate);
  const noPeriodo=(d)=>!!(mt.startDate&&mt.endDate&&d>=mt.startDate&&d<=mt.endDate);
  ap.extraLogs=(ap.extraLogs||[]).filter(x=>cobre(x.d)||!noPeriodo(x.d));
  const por={}; ap.extraLogs.forEach(x=>{ por[x.d]=(por[x.d]||0)+x.s; }); ap.extraPorDia=por;
  ap.meusLogsSujo=true; ap.recentes=null;
  if(forca&&estado.acoes) estado.acoes.semSujo=true;   // ⏱ Apontamento do time da Início: o ↻ do topo também o relê sem cache
}

// Remove apps/bots do Jira (Automation, BigGantt…) dos dados antes de usar,
// para que não apareçam em nenhuma visão nem no filtro de Pessoa.
// Invalida o que o navegador guardou das leituras (chamada depois de apontar, transicionar,
// criar…). Também zera as faixas do Ranking (semana/mês/ano), que antes ficavam congeladas
// pela sessão inteira mesmo depois de novos apontamentos.
function invalidaCacheDados(){ estado.cache={}; if(estado.ranking) estado.ranking.tempoPer={};
  // A base de vencimentos da 🏠 Início (⚠ Meus tickets vencidos, 🗓 sem data, ⏰ vencem hoje, ⏰ por projeto)
  // era lida UMA vez por sessão: depois de concluir/reagendar/apontar no ⏱ Apontar o card continuava com o
  // número antigo ("18 vencidos" com 7 na lista). Marca como suja — a Início mantém o que tem na tela e relê
  // em segundo plano no próximo render (2026-10-01, a pedido do usuário).
  if(estado.acoes) estado.acoes.vencSujo=true;
  tkEscreveu(); }   // 🪦 e as próximas leituras das listas vão sem o cache do servidor (tkNocache)
function removeUsuariosTecnicos(t, a){
  const raw = Object.assign({}, (a&&a.pessoas)||{}, (t&&t.pessoas)||{});
  const bots = new Set(Object.keys(raw).filter(id => RE_EXCLUIR.test((raw[id]&&raw[id].nome)||'')));
  (cfg.ocultos||[]).forEach(o=>bots.add(o.a));   // usuários externos marcados como "ocultar"
  if(bots.size){
    if(t){ if(t.worklogs) t.worklogs = t.worklogs.filter(w=>!bots.has(w.a)); if(t.pessoas) bots.forEach(id=>delete t.pessoas[id]); }
    if(a){ if(a.eventos)  a.eventos  = a.eventos.filter(e=>!bots.has(e.a));  if(a.pessoas) bots.forEach(id=>delete a.pessoas[id]); }
  }
  // 🪪 Vigência: quem está TOTALMENTE fora da vigência no período do payload e
  // não tem nenhuma hora/evento nele sai das listas de pessoas (worklogs ficam).
  const vigs=cfg.vigencias||{};
  const idsV=Object.keys(vigs);
  if(idsV.length){
    const de=(t&&t.meta&&t.meta.startDate)||(a&&a.meta&&a.meta.startDate)||'';
    const ate=(t&&t.meta&&t.meta.endDate)||(a&&a.meta&&a.meta.endDate)||'';
    const comDados=new Set();
    if(t&&t.worklogs) t.worklogs.forEach(w=>comDados.add(w.a));
    if(a&&a.eventos)  a.eventos.forEach(e2=>comDados.add(e2.a));
    idsV.forEach(id2=>{ const v=vigs[id2]; if(!v||comDados.has(id2)) return;
      const fora=(v.fim&&de&&de>v.fim)||(v.ini&&ate&&ate<v.ini);
      if(fora){ if(t&&t.pessoas) delete t.pessoas[id2]; if(a&&a.pessoas) delete a.pessoas[id2]; } });
  }
}
// Mesmo critério da vigência aplicado à lista de usuários do Jira (seletores,
// scoreboard, convites): fora do período do payload e sem horas → não aparece.
function aplicaVigenciaUsuarios(usuarios, t, a){
  const vigs=cfg.vigencias||{};
  const de=(t&&t.meta&&t.meta.startDate)||'';
  const ate=(t&&t.meta&&t.meta.endDate)||'';
  const comDados=new Set();
  if(t&&t.worklogs) t.worklogs.forEach(w=>comDados.add(w.a));
  if(a&&a.eventos)  a.eventos.forEach(e2=>comDados.add(e2.a));
  Object.keys(vigs).forEach(id2=>{ const v=vigs[id2]; if(!v||comDados.has(id2)) return;
    const fora=(v.fim&&de&&de>v.fim)||(v.ini&&ate&&ate<v.ini);
    if(fora) delete usuarios[id2]; });
}

function projetosUnidos(){
  const m = {};
  Object.assign(m, (estado.atividade&&estado.atividade.projetos)||{}, (estado.tempo&&estado.tempo.projetos)||{});
  return m;
}
// 💰 Horas FATURÁVEIS pela CATEGORIA do projeto no Jira (2026-11-02, a pedido do usuário: "o número de horas
// faturáveis deve ser feito pela categoria do projeto JIRA", com a tabela abaixo). Antes era só o TIPO do ticket
// (w.f, do servidor: tipo/descrição sem "não faturável"), e as horas dos projetos internos (IMI/IPA/ITPR) contavam
// como faturáveis. Regra agora: a categoria decide o projeto e, DENTRO de um projeto faturável, o tipo "não
// faturável" (ex.: "Tarefas ADM - Não Faturavel") continua fora — é a mesma regra da apuração do AMS. ARQ e projeto
// sem categoria reconhecível = 'na' (não entram como faturáveis). Leitura ÚNICA para todo KPI de "% faturável":
// wFat(w). Ficam pelo tipo, de propósito: a apuração do pacote AMS (16/api/config) e a 💹 Rentabilidade (17b, com
// gate de paridade no servidor) — as duas só olham projetos de cliente, que são faturáveis pela categoria.
const CAT_FATURAVEL={ DEA:'sim', DEF:'sim', PEA:'sim', PEF:'sim', DAMS:'sim', PAMS:'sim', ARQ:'na', IMI:'nao', IPA:'nao', ITPR:'nao' };
let _fatMemo=null;
// Sigla da categoria (ou, sem categoria no Jira — ex.: o IMECI —, do prefixo "IMI | …" do nome). Aceita a própria sigla.
function fatSiglaDe(cat, nome){
  const c=String(cat||'').trim(); if(CAT_FATURAVEL[c]) return c;
  let s=(c&&c!=='Sem categoria'&&typeof relSiglaDe==='function')?relSiglaDe(c):'';
  if(!s){ const m=String(nome||'').match(/^\s*([A-Z]{2,5})\s*\|/); if(m&&CAT_FATURAVEL[m[1]]) s=m[1]; }
  return s;
}
function fatSiglaProj(k){
  const t=estado.tempo&&estado.tempo.projetos, a=estado.atividade&&estado.atividade.projetos;
  const cat=typeof _projetosCache!=='undefined'?_projetosCache:null;
  const ps=[t&&t[k], a&&a[k], (cat||[]).find(x=>x&&x.key===k)].filter(Boolean);
  for(const p of ps){ const s=fatSiglaDe(p.categoria, p.nome); if(s) return s; }
  return '';
}
// 'sim' | 'nao' | 'na' — memo por projeto, refeito quando as bases de projetos mudam.
function fatProj(k){
  const t=estado.tempo&&estado.tempo.projetos, a=estado.atividade&&estado.atividade.projetos;
  const c=typeof _projetosCache!=='undefined'?_projetosCache:null;
  if(!_fatMemo||_fatMemo.t!==t||_fatMemo.a!==a||_fatMemo.c!==c) _fatMemo={ t, a, c, m:{} };
  const m=_fatMemo.m; if(!(k in m)) m[k]=CAT_FATURAVEL[fatSiglaProj(k)]||'na';
  return m[k];
}
// O worklog conta como faturável? `cat` (opcional) = a categoria (ou a sigla) que a tela já conhece — telas com base
// própria (🏦 Controladoria, 📈 Métricas) passam a delas, para não depender do catálogo estar carregado.
function wFat(w, cat){
  if(!(w&&w.f)) return false;
  const s=cat!=null?fatSiglaDe(cat):'';
  return (s?(CAT_FATURAVEL[s]||'na'):fatProj(w.p))==='sim';
}
const FAT_REGRA_TXT='Faturável = projeto de categoria DEA, DEF, PEA, PEF, DAMS ou PAMS no Jira (IMI, IPA e ITPR não; ARQ não se aplica) — e, dentro dele, ticket que não seja de um tipo "não faturável".';
function pessoasUnidas(){
  return Object.assign({}, estado.usuarios||{}, (estado.atividade&&estado.atividade.pessoas)||{}, (estado.tempo&&estado.tempo.pessoas)||{});
}
// Nome de QUALQUER accountId guardado pelo painel (2026-10-24, a pedido do usuário: o 🏅 Scoreboard mostrava
// "712020:…" para quem saiu do time): elenco atual → inativos do Jira (/api/usuarios) → nomes que o painel
// guardou ao fotografar (cfg.scoreNomes) → o próprio id. `pessoaForaDoTime(a)` = não está no elenco atual.
function nomePessoaDe(a){
  const p=pessoasUnidas()[a]; if(p&&p.nome) return p.nome;
  const i=(estado.usuariosInativos||{})[a]; if(i&&i.nome) return i.nome;
  const g=(cfg.scoreNomes||{})[a]; if(g) return g;
  return a;
}
function pessoaForaDoTime(a){ return !pessoasUnidas()[a]; }
// Títulos (summary) das issues, vindos do Jira (atividade) e do Clockwork (tempo).
function resumosUnidos(){
  return Object.assign({}, (estado.atividade&&estado.atividade.resumos)||{}, (estado.tempo&&estado.tempo.resumos)||{});
}

function preencheFiltros(){
  const projs = projetosUnidos();
  const cats = new Set(), tipos = new Set();
  Object.values(projs).forEach(p=>cats.add(p.categoria||'Sem categoria'));
  (estado.atividade.eventos||[]).forEach(e=>tipos.add(e.t));
  (estado.tempo.worklogs||[]).forEach(w=>tipos.add(w.t));
  const opt = (arr, label) => `<option value="">${label}</option>` +
    [...arr].filter(Boolean).sort((x,y)=>x.localeCompare(y,'pt')).map(v=>`<option>${esc(v)}</option>`).join('');
  preserva('f-categoria', opt(cats,'Todas as categorias'));
  // 📚 Com um relatório da Central aberto, só os projetos dos tipos onde ele é O/R.
  const okRel=(k)=>!estado.relCtx||relProjOk(k,(projs[k]||{}).categoria);
  preserva('f-projeto', `<option value="">Todos os projetos</option>` +
    Object.keys(projs).filter(okRel).sort((a,b)=>projNome(a).localeCompare(projNome(b),'pt')).map(k=>`<option value="${esc(k)}">${esc(projNome(k))}${esc(projCod(k))}</option>`).join(''));
  preserva('f-tipo', opt(tipos,'Todos os tipos'));

  const pessoas = Object.entries(pessoasUnidas())
    .map(([a,o])=>[a,(o&&o.nome)||a])
    .sort((x,y)=>x[1].localeCompare(y[1],'pt'));
  preserva('f-pessoa', `<option value="">Todas as pessoas</option>` +
    pessoas.map(([a,n])=>`<option value="${esc(a)}">${esc(n)}</option>`).join(''));
}
function preserva(id, html){ const s=document.getElementById(id); const v=s.value; s.innerHTML=html; if([...s.options].some(o=>o.value===v)) s.value=v; }

function filtros(){
  const f={
    pessoa: document.getElementById('f-pessoa').value,
    categoria: document.getElementById('f-categoria').value,
    projeto: document.getElementById('f-projeto').value,
    tipo: document.getElementById('f-tipo').value,
  };
  // 📚 Relatório aberto pela Central: só projetos dos tipos onde ele é O/R (memo por projeto —
  // passa() roda por worklog/evento). Entra na chave dos caches que serializam filtros().
  const c=estado.relCtx;
  if(c){ const memo={}; f.rel=c.id; f.relOk=(p,projs)=>{ if(memo[p]==null) memo[p]=relProjOk(p,(projs[p]||{}).categoria); return memo[p]; }; }
  return f;
}
function passa(p, t, projs, f){
  if (f.tipo && t!==f.tipo) return false;
  if (f.projeto && p!==f.projeto) return false;
  if (f.categoria){ const c=(projs[p]&&projs[p].categoria)||'Sem categoria'; if(c!==f.categoria) return false; }
  if (f.relOk && !f.relOk(p,projs)) return false;
  return true;
}

function agrega(){
  const f = filtros();
  const projs = projetosUnidos();
  const pessoasNome = pessoasUnidas();

  // ---- Tempo (Clockwork) ----
  const seg = {};                 // accountId -> segundos
  const segFat = {};              // accountId -> segundos faturáveis
  let segTot=0, segFatTot=0;
  const porCategoria={}, porProjeto={}, porDia={};
  (estado.tempo.worklogs||[]).forEach(w=>{
    if(!passa(w.p,w.t,projs,f)) return;
    if(f.pessoa && w.a!==f.pessoa) return;
    seg[w.a]=(seg[w.a]||0)+w.s; segTot+=w.s;
    if(wFat(w)){ segFat[w.a]=(segFat[w.a]||0)+w.s; segFatTot+=w.s; }
    const cat=(projs[w.p]&&projs[w.p].categoria)||'Sem categoria';
    porCategoria[cat]=(porCategoria[cat]||0)+w.s;
    porProjeto[w.p]=(porProjeto[w.p]||0)+w.s;
    const dia=(w.d||'').slice(0,10); if(dia) porDia[dia]=(porDia[dia]||0)+w.s;
  });

  // ---- Atividade (Jira) ----
  const tickets={}, alter={}, trans={}, coment={}, criado={};
  const tocadasGlobais=new Set(); let transTot=0;
  const tipoIssues={}; // tipo -> set de issues
  (estado.atividade.eventos||[]).forEach(e=>{
    if(!passa(e.p,e.t,projs,f)) return;
    if(f.pessoa && e.a!==f.pessoa) return;
    if(e.e==='alteracao'){ alter[e.a]=(alter[e.a]||0)+1; (tickets[e.a]=tickets[e.a]||new Set()).add(e.k); tocadasGlobais.add(e.k); }
    if(e.e==='transicao'){ trans[e.a]=(trans[e.a]||0)+1; transTot++; (tickets[e.a]=tickets[e.a]||new Set()).add(e.k); tocadasGlobais.add(e.k); }
    if(e.e==='comentario'){ coment[e.a]=(coment[e.a]||0)+1; (tickets[e.a]=tickets[e.a]||new Set()).add(e.k); tocadasGlobais.add(e.k); }
    if(e.e==='criado'){ criado[e.a]=(criado[e.a]||0)+1; (tickets[e.a]=tickets[e.a]||new Set()).add(e.k); tocadasGlobais.add(e.k); }
    (tipoIssues[e.t]=tipoIssues[e.t]||new Set()).add(e.k);
  });

  // ---- Concluídas (agregado; sem atribuição por pessoa) ----
  const concPorProj = estado.atividade.meta.concluidasPorProjeto||{};
  let concl=0;
  Object.keys(concPorProj).forEach(k=>{
    if(f.projeto && k!==f.projeto) return;
    if(f.categoria){ const c=(projs[k]&&projs[k].categoria)||'Sem categoria'; if(c!==f.categoria) return; }
    if(f.relOk && !f.relOk(k,projs)) return;
    concl+=concPorProj[k];
  });
  if(f.pessoa) concl=null;   // não há atribuição individual de concluídas

  // ---- Tabela por pessoa ----
  const ids=new Set([...Object.keys(seg),...Object.keys(tickets)]);
  const pessoas=[...ids].map(a=>({
    a, nome:(pessoasNome[a]&&pessoasNome[a].nome)||a,
    seg:seg[a]||0, segFat:segFat[a]||0,
    tickets:(tickets[a]?tickets[a].size:0),
    alter:alter[a]||0, trans:trans[a]||0, coment:coment[a]||0, criado:criado[a]||0,
  })).sort((x,y)=> (y.seg-x.seg) || (y.tickets-x.tickets));

  return {
    f, projs, pessoas,
    kpi:{ segTot, fatPct:pct(segFatTot,segTot), tocadas:tocadasGlobais.size, transTot, concl },
    fat:{ fatura:segFatTot, nao:segTot-segFatTot },
    porCategoria, porProjeto, porDia,
    porTipo:Object.fromEntries(Object.entries(tipoIssues).map(([k,v])=>[k,v.size])),
  };
}

// labelFn(k) define o texto VISÍVEL (default = a própria chave); titleFn(k) o tooltip.
// Mostrar o nome no próprio rótulo evita depender do "passar o mouse" (que não existe
// em telas de toque, como iPad/celular).
// opts (opcional): { tip2Fn(k,v), drill(k)->{type,key} }. Mostra tooltip flutuante e,
// quando há drill, deixa a linha clicável (cursor + realce) para abrir o detalhe.
function barlist(obj, fmt, cor, limite, titleFn, labelFn, opts){
  opts=opts||{};
  const ent=Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0,limite||8);
  const max=Math.max(1,...ent.map(e=>e[1]));
  if(!ent.length) return '<div class="estado">Sem dados para os filtros atuais.</div>';
  return `<div class="barlist anima">`+ent.map(([k,v])=>{
    const tit=titleFn?titleFn(k):k; const lbl=labelFn?labelFn(k):k;
    const t2=opts.tip2Fn?opts.tip2Fn(k,v):fmt(v);
    const dr=opts.drill?opts.drill(k):null;
    const da=dr?` data-drill="${escA(dr.type)}" data-key="${escA(dr.key)}" data-tipk="clique para detalhar"`:'';
    return `
    <div class="barrow"${da} data-tip="${escA(tit)}" data-tip2="${escA(t2)}">
      <div class="nome">${esc(lbl)}</div>
      <div class="track"><div class="fill" style="width:${Math.max(2,v/max*100)}%;background:${cor}"></div></div>
      <div class="val">${fmt(v)}</div></div>`; }).join('')+`</div>`;
}

// ---- Chrome por vista: o que cada tela mostra no topo (mecanismo central, declarativo) ----
// per = seletor de Período · fil = filtros pessoa/categoria/projeto/tipo · exp = Exportar CSV/PDF.
// Telas operacionais/formulário (apontar, planejar, gestão…) têm controles próprios: nada disso aparece.
const VCHROME={
  visao:{per:1,exp:1}, acoes:{}, resumo:{per:1,fil:1,exp:1}, timesheet:{per:1,fil:1,exp:1},
  ranking:{per:1,fil:1,exp:1}, tickets:{per:1,fil:1,exp:1}, qualidade:{}, receita:{per:1,exp:1}, controladoria:{},
  ams:{exp:1}, amspainel:{}, apontar:{}, rateio:{}, planejar:{}, ondecrio:{}, meustickets:{}, reclassificar:{},
  reuvinc:{}, gestao:{}, alertas:{}, triagem:{}, admin:{}, clficha:{}, parcerias:{}, parctime:{}, config:{}, audit:{}, meudia:{}, analytics:{}, relatorios:{}, metricas:{exp:1}, rentab:{}, meutempo:{}, cronograma:{exp:1}, mencoes:{}, inbox:{}, projetos:{}, portfolio:{}, agenda:{}, chamadas:{}, minhasemana:{}, prioridades:{}, roadmap:{}, planrel:{}, uso:{}, gp:{}, statusrep:{}, cockpit:{}, bloqueios:{}, portal:{}, hoje:{}, hojetime:{}, dash:{}, dashfin:{}, dashhoras:{}, dashsaude:{}, dashtime:{}, dashdisc:{} };
function aplicaChrome(){
  const c=VCHROME[estado.vista]||{per:1,fil:1,exp:1};
  const mostra=(sel,on)=>{ const e=document.querySelector(sel); if(e) e.style.display=on?'':'none'; };
  mostra('#hdr-periodo', !!c.per);
  mostra('.filtros', !!c.fil);
  mostra('#grp-exportar', !!c.exp);
  mostra('#btn-novidades', !!(c.per||c.exp));   // novidades só nas telas de análise
  try{ atualizaBotaoGuia(); }catch(e){}          // 🧭 guia da tela (botão flutuante)
  try{ if(typeof ajdAoTrocarTela==='function') ajdAoTrocarTela(); }catch(e){}   // ❓ painel de ajuda: acompanha a tela (25c)
}

// ---- Datas digitadas/coladas (dd/mm, dd/mm/aa, ISO, serial do Excel) — usadas pelos campos de data ----
// ---- Copiar/colar datas (estilo Monday/Asana) — vale em QUALQUER campo de data ----
// Ctrl/Cmd+C num campo de data copia a data; Ctrl/Cmd+V em outro cola e dispara o
// mesmo fluxo de um ajuste manual (salva na hora, ex.: board de alocação).
// Aceita 23/08/2026, 23/08/26, 23/08 (ano atual), 2026-08-23 e datas do Excel.
function dataDeTexto(txt){
  const s=String(txt||'').trim();
  let m=s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if(m) return validaIso(`${m[1]}-${m[2]}-${m[3]}`);
  m=s.match(/(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?/);
  if(!m) return '';
  let d=+m[1], mo=+m[2];
  if(mo>12 && d<=12){ const t=d; d=mo; mo=t; }        // veio como mm/dd (Excel en-US)
  let ano=m[3] ? (m[3].length===2 ? 2000+ +m[3] : +m[3]) : +hojeSP().slice(0,4);
  if(d<1||d>31||mo<1||mo>12||ano<1990||ano>2100) return '';
  return validaIso(`${ano}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
}
// Garante que a data existe de verdade (31/02 etc. viram '').
function validaIso(iso){
  try{ return new Date(iso+'T00:00:00Z').toISOString().slice(0,10)===iso ? iso : ''; }catch(e){ return ''; }
}
const dataBR=(iso)=> iso ? `${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}` : '';
// Todas as datas reconhecidas num texto (para colar um PERÍODO inteiro de uma vez).
function datasDeTexto(txt){
  const out=[]; const re=/\d{4}-\d{2}-\d{2}|\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?/g;
  const s=String(txt||''); let m;
  while((m=re.exec(s)) && out.length<4){ const iso=dataDeTexto(m[0]); if(iso) out.push(iso); }
  return out;
}

// ---- Helpers que nasceram na Alocação e são usados por várias telas (gestores, custo/h,
// semana ISO, formato de horas, preferências da Alocação) — a tela em si está arquivada. ----
// ---- Pessoas planejadas (ainda não contratadas): planeje a vaga antes de contratar ----
function ppLista(){ if(!Array.isArray(cfg.pessoasPlanejadas)) cfg.pessoasPlanejadas=[]; return cfg.pessoasPlanejadas; }
function ppDe(a){ return String(a||'').startsWith('plan_') ? ppLista().find(p=>p.id===a) : null; }
// Gestores/aprovadores por CONFIGURAÇÃO (cfg.gestores: accountIds ou e-mails,
// editável em ⚙️ Configurações). Sem lista configurada, cai no aprovador legado
// (nome/e-mail contendo "diego") para não travar a operação atual.
function souAprovador(){ const id=idApontar(); if(!id) return false;
  const gs=(cfg.gestores||[]).map(x=>String((x&&(x.a||x.email))||x||'').trim().toLowerCase()).filter(Boolean);
  if(gs.length) return gs.includes(String(id.accountId||'').toLowerCase())||gs.includes(String(id.email||'').toLowerCase());
  return /diego/i.test((id.nome||'')+' '+(id.email||'')); }
// ---- 🧭 PERFIS DE NAVEGAÇÃO (pedido de 2026-09-13): o app é o "Dexterity Hub" (conteúdo genérico, para
// todos) + áreas por perfil — Dexterity Entrega (gestores de entrega/PMs), Dexterity Negócio (comercial,
// financeiro, controladoria) e Dexterity Insights (diretoria e governança). O papel de cada pessoa fica em
// cfg.papeis (accountId ou e-mail → lista) e é LENTE, nunca permissão: só decide o que a barra MOSTRA e a
// home; toda tela continua abrindo por link e pelo Ctrl+K. Sem papel cadastrado: quem está em cfg.gestores
// (aprovadores) é gestor; o resto é consultor. ----
const PAPEIS=[['consultor','Consultor','o núcleo: apontar, planejar a semana, criar tickets'],['gestor','Gestor de entrega','vê Dexterity Entrega'],['negocio','Negócio','vê Dexterity Negócio (contratos, AMS, receita, rentabilidade)'],['diretoria','Diretoria','vê Dexterity Insights e abre na Visão Geral'],['admin','Admin do painel','vê todas as áreas e a Administração']];
const AREAS={ hub:{ rot:'Dexterity Hub', sub:'para todos' },
  entrega:{ rot:'Dexterity Entrega', sub:'gestores de entrega e PMs', papeis:['gestor','admin'] },
  negocio:{ rot:'Dexterity Negócio', sub:'comercial, financeiro e controladoria', papeis:['negocio','admin'] },
  insights:{ rot:'Dexterity Insights', sub:'diretoria e governança', papeis:['diretoria','admin'] },
  admin:{ rot:'Administração', sub:'configuração do painel' },
  mais:{ rot:'⋯ Mais', sub:'sobre o app' } };
function papeisDe(){ const id=idApontar(); if(!id) return ['consultor'];
  const m=(cfg.papeis&&typeof cfg.papeis==='object')?cfg.papeis:{}; const chaves=[String(id.accountId||''),String(id.email||'')].map(x=>x.trim().toLowerCase()).filter(Boolean);
  let ps=[]; Object.keys(m).forEach(k=>{ if(chaves.includes(String(k).trim().toLowerCase())) ps=ps.concat(Array.isArray(m[k])?m[k]:String(m[k]||'').split(',')); });
  ps=ps.map(x=>String(x||'').trim().toLowerCase()).filter(x=>PAPEIS.some(p=>p[0]===x));
  if(!ps.length) ps=[souAprovador()?'gestor':'consultor']; else if(souAprovador()&&!ps.includes('gestor')&&!ps.includes('admin')) ps.push('gestor');
  return [...new Set(ps)]; }
function temPapel(p){ return papeisDe().includes(p); }
// 🧭 Projetos em que a pessoa é gerente (cfg.projGerentes) — leitor: NÃO cria o objeto (criar {} no render
// marcaria a chave como alterada por esta sessão e ela venceria o remoto no merge da config).
function meusProjetos(accountId){ const m=cfg.projGerentes; const a=String(accountId||''); if(!a||!m||typeof m!=='object') return [];
  return Object.keys(m).filter(k=>Array.isArray(m[k])&&m[k].includes(a)).sort(); }
function lenteTodas(){ try{ return localStorage.getItem('jirainsight_todas_areas')==='1'; }catch(e){ return false; } }
// A área aparece na barra? Sem papéis exigidos = sempre; senão pelo papel, pelo "ver todas as áreas" (local)
// ou, para Insights, pelo "ligar Insights para mim" (local).
function areaVisivel(a){ const A=AREAS[a]; if(!A||!A.papeis) return true; if(lenteTodas()) return true; const ps=papeisDe(); if(A.papeis.some(p=>ps.includes(p))) return true;
  if(a==='insights'){ try{ if(localStorage.getItem('jirainsight_insights')==='1') return true; }catch(e){} } return false; }
// Home: a escolha da pessoa (⋯ Mais → "usar esta tela como inicial") vence; senão diretoria abre na Visão
// Geral e todo o resto em Ações de hoje.
function homePadrao(){ try{ const h=localStorage.getItem('jirainsight_home'); if(h&&typeof VISTAS!=='undefined'&&VISTAS.includes(h)) return h; }catch(e){}
  const ps=papeisDe(); if(ps.includes('diretoria')&&!ps.includes('gestor')&&!ps.includes('consultor')) return 'visao'; return 'acoes'; }
// Custo/hora da pessoa: vaga usa o custo previsto do cadastro; pessoa real usa
// cfg.custosPessoa (manual ou importado do Odoo). 0 = sem custo cadastrado.
function alocCustoH(a){ const pp=ppDe(a); if(pp) return Math.max(0,Number(pp.custoH)||0);
  return Math.max(0,Number((cfg.custosPessoa||{})[a])||0); }
function alocH(h){ return (Math.round((h||0)*10)/10).toLocaleString('pt-BR')+'h'; }
// ---- 📆 Semanas: planejado TRAVADO por semana × realizado (nº da semana do ano) ----
// Semana ISO 8601 (segunda a domingo; a quinta-feira define o ano) — ex.: S31/2026.
function isoSemana(w){
  const dt=new Date(w+'T12:00:00-03:00');
  const qui=new Date(dt); qui.setUTCDate(dt.getUTCDate()+3-((dt.getUTCDay()+6)%7));
  const ano=qui.getUTCFullYear();
  const jan4=new Date(Date.UTC(ano,0,4,12));
  const seg1=new Date(jan4); seg1.setUTCDate(jan4.getUTCDate()-((jan4.getUTCDay()+6)%7));
  return { ano, num: Math.floor((qui-seg1)/(7*86400000))+1 };
}
function semTravaKey(w){ const s=isoSemana(w); return `${s.ano}-W${String(s.num).padStart(2,'0')}`; }
// Lembra visão/granularidade/zoom da Alocação entre sessões (só no navegador, não é config compartilhada).
const ALOC_UI_KEY='dexterity_aloc_ui_v1';
function alocUISave(){ try{ localStorage.setItem(ALOC_UI_KEY, JSON.stringify({ visao:estado.alocacao.visao, gran:estado.alocacao.gran, gz:estado.alocacao.gz, ordB:estado.alocacao.ordB })); }catch(e){} }
