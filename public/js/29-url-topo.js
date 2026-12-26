// Jira Insights · 29 · 🔗 ESTADO NA URL (links compartilháveis), PERIODOS/VISTAS, recarrega(), gaveta e menus do topo.
// ---- Estado na URL (links compartilháveis) ----
const PERIODOS=['hoje','ontem','estaSemana','semanaPassada','7d','esteMes','mesPassado','30d','esteAno','anoPassado'];
const VISTAS=['visao','acoes','hoje','hojetime','inbox','projetos','portfolio','agenda','agcontrole','chamadas','minhasemana','planrel','prioridades','roadmap','resumo','timesheet','ranking','tickets','qualidade','audit','analytics','relatorios','metricas','rentab','meutempo','cronograma','apontar','rateio','meudia','mencoes','planejar','ondecrio','meustickets','reclassificar','reuvinc','gestao','alertas','triagem','ams','receita','amspainel','controladoria','admin','parcerias','clficha','parctime','config','uso','semanal','gp','statusrep','cockpit','bloqueios','portal','dash','dashfin','dashhoras','dashsaude','dashtime','dashdisc'];
// 🔗 Links antigos nunca quebram: slug aposentado → tela que o substitui (+ aviso na tela). Vale para ?v=,
// favoritos salvos e links do Teams/Notion. Cada fusão futura entra aqui ANTES de a tela antiga sumir.
const VISTA_ALIAS={
  alocacao:{ v:'minhasemana', aviso:'🧑‍💼 A Alocação (macro) foi aposentada — o planejamento vive no 📋 Meu Planejamento; a capacidade volta como aba (🗺️ Roadmap).' },
  planejamento:{ v:'minhasemana', aviso:'📅 O Planejamento macro foi aposentado — use o 📋 Meu Planejamento e os 📊 Relatórios do planejamento.' },
};
function vistaAlias(v){ const a=VISTA_ALIAS[v]; return a?a.v:v; }
const TKGROUPS=['projeto','tipo','categoria','pessoa'];
const APFILTROS=['todos','semhoras','vencidos','vencehoje','semvenc'];
let _pendentesURL=null;
let _gxfURL='';   // filtro da Gestão vindo por link compartilhado (?gxf=…), aplicado na 1ª renderização
// ---- Persistência dos filtros (localStorage): recarregar mantém a última visão ----
// Um link compartilhado (com parâmetros na URL) sempre vence; sem parâmetros,
// restauramos os últimos filtros salvos neste navegador.
const FILTROS_KEY='jirainsight_filtros_v1';
function salvaFiltrosLS(qs){ try{ if(qs) localStorage.setItem(FILTROS_KEY, qs); else localStorage.removeItem(FILTROS_KEY); }catch(e){} }
function leFiltrosLS(){ try{ return localStorage.getItem(FILTROS_KEY)||''; }catch(e){ return ''; } }
function leURL(){
  // Sem parâmetros na URL? Restaura os últimos filtros salvos neste navegador.
  let busca=location.search;
  if(!busca || busca==='?'){ const sav=leFiltrosLS(); if(sav) busca='?'+sav; }
  const p=new URLSearchParams(busca);
  estado.periodo = PERIODOS.includes(p.get('p')) ? p.get('p') : '7d';
  let vURL=p.get('v')||''; const alias=VISTA_ALIAS[vURL];
  if(alias){ vURL=alias.v; if(alias.aviso) setTimeout(()=>{ try{ toast(alias.aviso,'warn'); }catch(e){} },900); }
  estado.vistaExplicita = VISTAS.includes(vURL);   // veio de link/última visão salva? senão a home do perfil pode ser refeita quando a config chegar
  estado.vista   = VISTAS.includes(vURL) ? vURL : homePadrao();   // sem ?v= válido: a home do perfil (ou a escolhida em ⋯ Mais)
  estado.tkGroup = TKGROUPS.includes(p.get('g')) ? p.get('g') : '';
  const ap=estado.apontar;
  ap.ate = /^\d{4}-\d{2}-\d{2}$/.test(p.get('ate')||'') ? p.get('ate') : '';
  ap.fil = APFILTROS.includes(p.get('fil')) ? p.get('fil') : 'todos';
  ap.soMeus = p.get('meus')!=='0';
  if(/^[A-Za-z0-9-]{1,64}$/.test(p.get('cvc')||'')){   // 🤖 botão "✓ Confirmar agora" do bot do Teams: aponta para UM convite (13: cvLinkTenta); o parâmetro sai da URL para F5/voltar não repetirem
    ap.cvLink={ id:p.get('cvc'), em:Date.now(), feito:false }; estado.vista='inbox'; estado.vistaExplicita=true;   // o convite mora no 📥 Inbox, qualquer que seja o ?v=
    try{ const u=new URL(location.href); u.searchParams.delete('cvc'); history.replaceState(null,'',u.pathname+u.search+u.hash); }catch(e){} }
  if(p.get('mtbot')==='1'){   // 🤖 botão "Conferir e confirmar" do relato do bot do Teams: o 🧾 carrega a lista guardada (14b: mtCarregaDoBot); o parâmetro sai da URL
    estado.meus.bot=true;
    try{ const u=new URL(location.href); u.searchParams.delete('mtbot'); history.replaceState(null,'',u.pathname+u.search+u.hash); }catch(e){} }
  if(p.get('rdg')==='1'&&typeof rdgAbre==='function'){   // 📰 "Abrir no Hub" do resumo do dia (20h): abre o modal por cima da tela; os parâmetros saem da URL
    const pr={ projetos:p.has('rdgp')?(p.get('rdgp')||'?').split(','):[], dia:p.get('rdgd')==='ant'?'ant':'hoje' }; setTimeout(()=>rdgAbre(pr),0);
    try{ const u=new URL(location.href); ['rdg','rdgp','rdgd'].forEach(k=>u.searchParams.delete(k)); history.replaceState(null,'',u.pathname+u.search+u.hash); }catch(e){} }
  ap.semVenc = p.get('sv')==='1' || ap.fil==='semvenc';
  ap.vis = ['lista','tabela','quadro'].includes(p.get('av')) ? p.get('av') : 'lista';
  ap.cat = p.get('acat')||'';
  ap.proj = p.get('aproj')||'';
  const gx=estado.gestao;
  gx.busca=p.get('gq')||''; gx.fProj=p.get('gpj')||''; gx.fResp=p.get('grs')||''; gx.fStatus=p.get('gst')||'';
  gx.preset=p.get('gpr')||''; gx.semTrat=p.get('gtr')==='1';
  if(['resp','proj','tipo','status','prio','epico','venc','risco'].includes(p.get('gag'))) gx.agrupar=p.get('gag');
  if(['lista','tabela','quadro'].includes(p.get('gvi'))) gx.vis=p.get('gvi');
  _gxfURL=p.get('gxf')||'';
  if(p.get('rtk')) estado.rateio.texto=rtParse(p.get('rtk')).join('\n');   // ➗ Rateio pré-carregado por link
  if(REL_SIGLAS.includes(p.get('rsig')||'')){ estado.relcat.sigla=p.get('rsig'); estado.metricas.sigla=p.get('rsig'); }   // 📚 Central / 📈 Métricas por tipo
  if(/^[A-Z][A-Z0-9_]*$/.test(p.get('mproj')||'')) estado.metricas.proj=p.get('mproj');   // 📈 Métricas: projeto em foco
  if(/^rp[a-z0-9]+$/.test(p.get('rpid')||'')) estado.rentab.sel=p.get('rpid');   // 💹 Rentabilidade: plano aberto
  if(/^[A-Z][A-Z0-9_]*$/.test(p.get('cproj')||'')) estado.cronograma.proj=p.get('cproj');   // 📅 Cronograma: projeto
  if(vURL==='clficha'&&estado.clf){ const cf=estado.clf; const ci=p.get('cli')||'';   // 📇 Ficha do cliente: cli (id), clp (período) e, no livre, clde/clate
    cf.cli=(typeof CLF_RE_ID!=='undefined'&&CLF_RE_ID.test(ci))?ci:''; const cp=p.get('clp'); cf.per=(typeof CLF_PERS!=='undefined'&&CLF_PERS.some(x=>x[0]===cp))?cp:'ciclo';
    const okD=(x)=>(typeof clfDataValida==='function'?clfDataValida(x):/^\d{4}-\d{2}-\d{2}$/.test(x)); cf.de=okD(p.get('clde')||'')?p.get('clde'):''; cf.ate=okD(p.get('clate')||'')?p.get('clate'):''; }
  if(/^[A-Z][A-Z0-9_]*$/.test((p.get('srproj')||'').toUpperCase())&&estado.sr) estado.sr.proj=p.get('srproj').toUpperCase();   // 📋 Status report: projeto
  if(typeof ptgSt==='function'&&(vURL==='parctime'||p.get('pte')==='1')){ const pt=ptgSt();   // 🗓 grade do parceiro: ptc contrato · ptf projeto · ptd AAAA-MM · pte=1 minha alocação
    if(/^[A-Za-z0-9_-]{1,80}$/.test(p.get('ptc')||'')) pt.cid=p.get('ptc'); if(/^[A-Za-z0-9_-]{1,40}$/.test(p.get('ptf')||'')) pt.fid=p.get('ptf');
    if(/^\d{4}-\d{2}$/.test(p.get('ptd')||'')) pt.ym=p.get('ptd'); pt.eu=p.get('pte')==='1'; }
  if(vURL==='statusrep'&&estado.sr&&typeof srhEstado==='function'){ const h=srhEstado();   // ⏱ Horas da semana: srh=1 abre, srhw = a semana (segunda)
    if(p.get('srh')==='1') h.aberto=true;
    if(p.get('srhm')==='t') h.modo='tend';
    if(['4','8','12'].indexOf(p.get('srhn'))>=0) h.tn=+p.get('srhn');
    if(/^\d{4}-\d{2}-\d{2}$/.test(p.get('srhw')||'')) h.w=semChave(p.get('srhw'));
    if(h.w&&typeof srhJanela==='function'){ const j=srhJanela(hojeSP(),h.w); h.w=j.padrao?'':j.w; } }   // semana futura/antiga demais cai na padrão
  if(vURL==='statusrep'&&estado.srr&&/^\d{4}-\d{2}-\d{2}$/.test(p.get('srw')||'')) estado.srr.ver=p.get('srw');   // 📌 registro semanal aberto (a segunda da semana)
  if(['exec','gestor','minha','proj'].includes(p.get('paud'))) estado.planrel.aud=p.get('paud');
  if(vURL==='minhasemana'&&/^\d{4}-\d{2}-\d{2}$/.test(p.get('w')||'')&&estado.minhasemana){ const mp=estado.minhasemana; mp.w=semChave(p.get('w')); mp.aba='plano'; }   // 📋 Meu Planejamento: a semana do link (aviso de aprovação/devolução no Teams ou no push)
  if(vURL==='minhasemana'&&p.get('mpa')==='aprovacoes'&&estado.minhasemana) estado.minhasemana.aba='aprovacoes';   // 💬 aviso de resposta a uma decisão (Teams/push) → aba Aprovações
  if(vURL==='cockpit'&&estado.cockpit){ const ck=estado.cockpit;   // 🧭 Meus projetos: cke=t (👥 Todos) · ckc categoria · ckg gerente · cko ordem — nomes próprios, não disputam cat/proj
    if(p.get('cke')==='t') ck.escopo='todos';
    if(/^[A-Z]{2,5}$/.test(p.get('ckc')||'')) ck.cat=p.get('ckc');
    if(/^[A-Za-z0-9:_-]{1,80}$/.test(p.get('ckg')||'')) ck.ger=p.get('ckg');
    if(['sr','nome'].includes(p.get('cko'))) ck.ord=p.get('cko'); }
  if(vURL==='bloqueios'&&estado.bq){ const bq=estado.bq;   // 🚧 Bloqueios: bqe/bqp/bqn/bqv/bqk (nomes próprios, não disputam proj/cat)
    if(p.get('bqe')==='time') bq.escopo='time';
    if(/^[A-Za-z][A-Za-z0-9_]*$/.test(p.get('bqp')||'')) bq.fil.proj=p.get('bqp').toUpperCase();
    if(['crit','imp','cien'].includes(p.get('bqn'))) bq.fil.nivel=p.get('bqn');
    if(p.get('bqv')==='1') bq.fil.venc=true;
    if(/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(p.get('bqk')||'')) bq.foco=p.get('bqk').toUpperCase(); }
  if(vURL==='triagem'&&estado.triagem){ const tg=estado.triagem;   // 🧟 Fila de triagem: tga aba · tgp projeto · tgr responsável · tgs sinal · tgm motivo · tgd dias
    if(p.get('tga')==='class') tg.aba='class';
    if(/^[A-Z][A-Z0-9_]*$/.test((p.get('tgp')||'').toUpperCase())) tg.proj=p.get('tgp').toUpperCase();
    if(p.get('tgr')==='__none__'||/^[\w:-]{5,128}$/.test(p.get('tgr')||'')) tg.resp=p.get('tgr');
    if(TRG_SINAIS.includes(p.get('tgs'))) tg.sinal=p.get('tgs'); if(trgMotDe(p.get('tgm'))) tg.motivo=p.get('tgm');
    if(TRG_DIAS.includes(+p.get('tgd'))) tg.dias=+p.get('tgd'); }
  if(estado.dash){ const dh=estado.dash;   // 📊 Dashboard de KPIs: nomes próprios (kgran/kmeses/kcat/kproj) para não disputar o cat/proj globais
    if(['sem','mes'].includes(p.get('kgran'))) dh.gran=p.get('kgran');
    if([3,6,12].includes(+p.get('kmeses'))) dh.meses=+p.get('kmeses');
    if(p.get('kcat')) dh.cat=p.get('kcat'); if(p.get('kproj')) dh.proj=(p.get('kproj')||'').toUpperCase();
    if(dh.disc){ const dg=p.get('kdg')==='sem'?'sem':'dia'; const ops=dg==='sem'?[13,26,52]:[22,66,132];   // 🧭 Disciplina do time: kdg (só ≠ dia) e kdp (só ≠ padrão da granularidade)
      dh.disc.gran=dg; dh.disc.per=ops.includes(+p.get('kdp'))?+p.get('kdp'):(dg==='sem'?26:66); } }
  if(/^\d{4}-\d{2}-\d{2}$/.test(p.get('semana')||'')&&estado.semanal) estado.semanal.sel=p.get('semana');   // 📊 Relatório semanal: semana (segunda) aberta pelo link
  // 🧭 Pendências do projeto: o escopo da tela (uma chave ou várias, vindas do link/aviso) viaja em ?gproj= — nome
  // próprio para não disputar o ?proj= do filtro global (que continua descendo para _pendentesURL e sobrevive ao
  // reload). Compatibilidade: link antigo/externo `?v=gp&proj=KEY` SEM gproj (DMs do servidor, relatório semanal)
  // ainda abre o escopo — e só nesse caso o proj não vira filtro global.
  const ehGp=vURL==='gp'&&estado.gp; const gpCompat=ehGp&&!p.has('gproj');
  if(ehGp){ const gp=estado.gp; const pj=((gpCompat?p.get('proj'):p.get('gproj'))||'').toUpperCase();
    if(/^[A-Z][A-Z0-9_]*(,[A-Z][A-Z0-9_]*)*$/.test(pj)){ gp.proj=pj; gp.meus=false; }
    gp.varios=pj.indexOf(',')>=0||(!gpCompat&&p.has('gproj')&&!pj);   // 📁 várias chaves (ou gproj vazio = meus/todos) = a 🧭 mostra VÁRIOS projetos: o foco não manda nela (02c)
    const rs=p.get('resp')||''; if(/^[\w:-]{5,128}$/.test(rs)||rs==='__sem__') gp.resp=rs;
    const nd=Number(p.get('dias')); if(nd>=1&&nd<=60) gp.dias=nd; }
  // 🌐 Portal do cliente: projeto em foco e seção (pproj/psec — `proj` já é o filtro global de projeto)
  if(/^[A-Z][A-Z0-9_]*$/.test(p.get('pproj')||'')) estado.portal.proj=p.get('pproj');
  if(PT_SECS.includes(p.get('psec')||'')) estado.portal.sec=p.get('psec');
  if(/^ti-14-\d{3}$/.test(p.get('ajp')||'')&&typeof ajdDeURL==='function') ajdDeURL(p.get('ajp'), p.get('ajs')||'');   // ❓ ?ajp=<processo>&ajs=<seção>: abre o painel de ajuda (25c)
  // 📁 Projeto em foco (02c): `fp` (e `pfa` = aba da ficha) VENCE os parâmetros antigos (cproj/srproj/gproj, que continuam lidos acima — link antigo nunca quebra).
  // `?v=projetos` SEM fp é o link de antes da separação: abria o consolidado, que agora é a vista 🗂 `portfolio`.
  const fpk=(p.get('fp')||'').toUpperCase();
  if(typeof pfSet==='function'&&typeof pfOk==='function'&&pfOk(fpk)){ const fa=p.get('pfa')||'';
    pfSet(fpk,{ aba:PF_ABAS.includes(fa)?fa:'geral', semGp:!!(ehGp&&estado.gp.varios), mantemResp:true }); }
  if(vURL==='projetos'&&!pfOkSeguro(fpk)){ estado.vista='portfolio'; }
  _pendentesURL = { pessoa:p.get('u')||'', categoria:p.get('cat')||'', projeto:gpCompat?'':(p.get('proj')||''),
    tipo:p.get('tipo')||'' };
}
function pfOkSeguro(k){ return typeof pfOk==='function'&&pfOk(k); }
function sincronizaControlesURL(){
  const sel=document.getElementById('f-periodo');
  if([...sel.options].some(o=>o.value===estado.periodo)) sel.value=estado.periodo;
  marcaVista(estado.vista);
}
function aplicaPendentes(){
  if(!_pendentesURL) return;
  const set=(id,val)=>{ const s=document.getElementById(id); if(val && [...s.options].some(o=>o.value===val)) s.value=val; };
  set('f-pessoa',_pendentesURL.pessoa); set('f-categoria',_pendentesURL.categoria);
  set('f-projeto',_pendentesURL.projeto); set('f-tipo',_pendentesURL.tipo);
  _pendentesURL=null;
}
function estadoParaURL(){
  const f=filtros(); const p=new URLSearchParams();
  if(estado.periodo!=='7d') p.set('p',estado.periodo);
  if(estado.vista!=='acoes') p.set('v', estado.vista);
  if(estado.vista==='tickets' && estado.tkGroup) p.set('g',estado.tkGroup);
  if(estado.vista==='apontar'){ const ap=estado.apontar;
    if(ap.ate && ap.ate!==hojeSP()) p.set('ate',ap.ate);
    if(ap.fil!=='todos') p.set('fil',ap.fil);
    if(ap.semVenc && ap.fil!=='semvenc') p.set('sv','1');
    if(ap.vis!=='lista') p.set('av',ap.vis);
    if(!ap.soMeus) p.set('meus','0');
    if(ap.cat) p.set('acat',ap.cat);
    if(ap.proj) p.set('aproj',ap.proj); }
  if(estado.vista==='planrel' && estado.planrel.aud!=='gestor') p.set('paud',estado.planrel.aud);
  if(estado.vista==='relatorios' && estado.relcat.sigla) p.set('rsig',estado.relcat.sigla);
  if(estado.vista==='metricas'){ const mt=estado.metricas; if(mt.sigla) p.set('rsig',mt.sigla); if(mt.proj) p.set('mproj',mt.proj); }
  if(estado.vista==='rentab' && estado.rentab.sel) p.set('rpid',estado.rentab.sel);
  if(estado.vista==='parctime'&&typeof ptgSt==='function'){ const pt=ptgSt();   // 🗓 grade do parceiro
    if(pt.eu) p.set('pte','1'); else if(pt.cid) p.set('ptc',pt.cid); if(!pt.eu&&pt.fid&&pt.fid!=='todos') p.set('ptf',pt.fid); if(pt.ym&&/^\d{4}-\d{2}$/.test(pt.ym)&&!pt.ymAuto) p.set('ptd',pt.ym); }
  if(estado.vista==='statusrep' && estado.sr && estado.sr.horas && estado.sr.horas.aberto){ p.set('srh','1');   // ⏱ Horas da semana (srhw só quando ≠ semana padrão)
    if(estado.sr.horas.w&&typeof srhJanela==='function'&&estado.sr.horas.w!==srhJanela(hojeSP(),'').w) p.set('srhw',estado.sr.horas.w);
    if(estado.sr.horas.modo==='tend'){ p.set('srhm','t'); if(estado.sr.horas.tn&&estado.sr.horas.tn!==8) p.set('srhn',String(estado.sr.horas.tn)); } }
  if(estado.vista==='statusrep' && estado.srr && estado.srr.ver) p.set('srw',estado.srr.ver);   // 📌 registro aberto
  if(estado.vista==='semanal' && estado.semanal && estado.semanal.sel) p.set('semana',estado.semanal.sel);
  if(estado.vista==='clficha' && estado.clf){ const cf=estado.clf;   // 📇 Ficha do cliente: só o que foge do padrão
    if(cf.cli){ p.set('cli',cf.cli); if(cf.per!=='ciclo') p.set('clp',cf.per); if(cf.per==='livre'){ if(cf.de) p.set('clde',cf.de); if(cf.ate) p.set('clate',cf.ate); } } }
  if(estado.vista==='cockpit' && estado.cockpit){ const ck=estado.cockpit;   // 🧭 Meus projetos: só o que foge do padrão
    if(ck.escopo==='todos') p.set('cke','t'); if(ck.cat) p.set('ckc',ck.cat); if(ck.ger&&ck.escopo==='todos') p.set('ckg',ck.ger); if(ck.ord&&ck.ord!=='urg') p.set('cko',ck.ord); }
  if(estado.vista==='bloqueios' && estado.bq){ const bq=estado.bq;   // 🚧 Bloqueios: só o que foge do padrão (bqk é lido e consumido, não regravado)
    if(bq.escopo==='time') p.set('bqe','time'); if(bq.fil.proj) p.set('bqp',bq.fil.proj); if(bq.fil.nivel) p.set('bqn',bq.fil.nivel); if(bq.fil.venc) p.set('bqv','1'); }
  if(estado.vista==='triagem' && estado.triagem){ const tg=estado.triagem;   // 🧟 só o que foge do padrão
    if(tg.aba==='class') p.set('tga','class'); if(tg.proj) p.set('tgp',tg.proj); if(tg.resp) p.set('tgr',tg.resp);
    if(tg.aba!=='class'&&tg.sinal) p.set('tgs',tg.sinal); if(tg.aba==='class'&&tg.motivo) p.set('tgm',tg.motivo); if(tg.dias!==30) p.set('tgd',String(tg.dias)); }
  if(/^dash/.test(estado.vista) && estado.dash){ const dh=estado.dash;   // 📊 Dashboard de KPIs: só o que foge do padrão vai para o link
    if(dh.gran!=='sem') p.set('kgran',dh.gran); if(dh.meses!==12) p.set('kmeses',String(dh.meses));
    if(dh.cat) p.set('kcat',dh.cat); if(dh.proj) p.set('kproj',dh.proj);
    if(estado.vista==='dashdisc'&&dh.disc){ if(dh.disc.gran!=='dia') p.set('kdg',dh.disc.gran); if(dh.disc.per!==(dh.disc.gran==='sem'?26:66)) p.set('kdp',String(dh.disc.per)); } }
  if(typeof PF_VISTAS!=='undefined'&&PF_VISTAS.includes(estado.vista)&&typeof pfProj==='function'){   // 📁 Projeto em foco (02c): fp em todas as abas do grupo 📁 Projeto; pfa = aba da ficha (só ≠ geral)
    const fk=pfProj(); if(fk) p.set('fp',fk);
    if(estado.vista==='projetos'&&estado.projetos.aba&&estado.projetos.aba!=='geral'&&PF_ABAS.includes(estado.projetos.aba)) p.set('pfa',estado.projetos.aba); }
  if(estado.vista==='portal'){ const pt=estado.portal; if(pt.proj) p.set('pproj',pt.proj); if(pt.proj&&pt.sec&&pt.sec!=='projetos') p.set('psec',pt.sec); }   // 🌐 Portal do cliente
  if(estado.vista==='rateio'){ const ks=rtParse(estado.rateio.texto);
    if(ks.length&&ks.length<=30) p.set('rtk',ks.join(','));   // link compartilhável (listas curtas)
  }
  if(estado.vista==='gestao'){ const gx=estado.gestao;
    if(gx.busca) p.set('gq',gx.busca);
    if(gx.fProj) p.set('gpj',gx.fProj);
    if(gx.fResp) p.set('grs',gx.fResp);
    if(gx.fStatus) p.set('gst',gx.fStatus);
    if(gx.preset) p.set('gpr',gx.preset);
    if(gx.semTrat) p.set('gtr','1');
    if(gx.agrupar) p.set('gag',gx.agrupar);
    if(gx.vis!=='tabela') p.set('gvi',gx.vis); }
  if(f.pessoa) p.set('u',f.pessoa);
  if(f.categoria) p.set('cat',f.categoria);
  if(f.projeto) p.set('proj',f.projeto);
  if(f.tipo) p.set('tipo',f.tipo);
  if(estado.vista==='gp'&&estado.gp){ const gp=estado.gp;   // 🧭 escopo da tela em ?gproj= (o ?proj= global fica como está)
    // gproj só no modo VÁRIOS (vazio = meus/todos) ou quando há ?proj= global (sem ele, o reload leria o proj global como escopo — compatibilidade);
    // com UM projeto o escopo viaja em `fp` (o projeto em foco, 02c).
    const vario=!!gp.varios||String(gp.proj||'').indexOf(',')>=0;
    if(vario||p.has('proj')) p.set('gproj',gp.proj||'');
    if(gp.resp) p.set('resp',gp.resp); if(gp.dias) p.set('dias',String(gp.dias)); }
  const qs=p.toString();
  history.replaceState(null,'', qs ? ('?'+qs) : location.pathname);
  salvaFiltrosLS(qs);   // persiste a visão atual p/ sobreviver a um reload
}

// ⚡ Releitura das HORAS depois de lançar (login-perf P2, 2026-11-28): entrar no 📊 Timesheet/🏆 Ranking logo depois de
// apontar refazia o `recarrega(true)` — esqueleto + /api/tempo + /api/atividade + /api/usuarios, tudo sem cache, de 3 a 4
// leituras pesadas por navegação. Só o TEMPO mudou com o lançamento: aqui se lê SÓ /api/tempo do período (a atividade e os
// usuários seguem os da tela), com o MESMO pós-processamento do `carrega` (bots, vigência, otimista, `estado.cache`,
// `tempoLidoEm` = hora do PEDIDO). Uma leitura em voo por vez. Quem chama (vaiPara) já desenhou a tela com o que existe e
// redesenha quando isto chega. Devolve true quando os dados novos entraram; falha = false (a hora da leitura não anda: a
// próxima entrada na tela tenta de novo — nunca em laço, ninguém redesenha por causa da falha).
let _rhP=null;
function recarregaHoras(){
  if(_rhP) return _rhP;
  const per=estado.periodo; const a=estado.atividade;
  if(!(estado.tempo&&a)) return Promise.resolve(false);
  const pedidoEm=Date.now(); const nc=tkNocacheHoras()?'&nocache=1':'';
  _rhP=fetch(`/api/tempo?janela=${per}${nc}`).then(jsonOuErro).then(t=>{
    if(!t||t.erro) throw new Error((t&&t.erro)||'tempo');
    if(estado.periodo!==per) return false;   // trocou o período no meio: esta leitura é de outro recorte
    removeUsuariosTecnicos(t, a); aplicaVigenciaUsuarios(estado.usuarios, t, a);
    estado.tempo=t; estado.tempoLidoEm=pedidoEm;
    aposLeituraDoPeriodo(t, false);
    estado.cache[per]={ tempo:t, atividade:a, usuarios:estado.usuarios, inativos:estado.usuariosInativos||{}, avisoAtiv:estado.avisoAtiv||'', lidoEm:pedidoEm };
    return true;
  }).catch(()=>{ try{ toast('Não consegui atualizar as horas agora — use o ↻ do topo para tentar de novo.','warn'); }catch(e){} return false; })
    .then(x=>{ _rhP=null; return x; });
  return _rhP;
}

async function recarrega(forca){
  const cont=document.getElementById('conteudo');
  document.getElementById('erro-box').innerHTML='';
  cont.innerHTML=skeletonPainel();
  try{
    await carrega(estado.periodo, forca===true);
    // A data fica num <span> para o celular mostrar só a hora (o cabeçalho cabe numa linha).
    const quando=new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}); const qi=quando.indexOf(', ');
    document.getElementById('atualizado').innerHTML='<span class="atu-rot">Atualizado em </span>'+(qi>0
      ?`<span class="atu-dia">${esc(quando.slice(0,qi+2))}</span>${esc(quando.slice(qi+2))}`:esc(quando));
    preencheFiltros(); aplicaPendentes(); render(); estadoParaURL();
    if(estado.avisoAtiv){
      document.getElementById('erro-box').innerHTML =
        `<div class="aviso">${esc(estado.avisoAtiv)}</div>`;
    }
    return true;
  }catch(e){
    if(e&&e.obsoleta) return false;   // 🛡 outra leitura (outro período) tomou a vez: ela desenha a tela e os erros
    cont.innerHTML='';
    const msg=String(e.message||e);
    const fonte=/clockwork|tempo/i.test(msg)?'Clockwork (horas)':/jira|atividade/i.test(msg)?'Jira (movimentações)':'API do painel';
    // ⏱ Tempo esgotado: quase sempre o PERÍODO do topo (salvo de outra tela — telas como o 📋 Meu Planejamento nem
    // mostram o seletor) é longo demais para ler ao vivo. Diz qual é e oferece ler só os últimos 7 dias.
    const timeout=/tempo esgotado|timed out|\b504\b/i.test(msg);
    const naoJson=!timeout&&/resposta inválida do servidor|unexpected token|not valid json/i.test(msg);
    const selP=document.getElementById('f-periodo'); const optP=selP&&selP.querySelector(`option[value="${estado.periodo}"]`);
    const rotP=optP?optP.textContent:estado.periodo;
    const curto=['hoje','ontem','estaSemana','semanaPassada','7d'].includes(estado.periodo);
    const causa=timeout?`o período "${rotP}" demorou mais que o limite do servidor para ser lido ao vivo`+(curto?' (o Clockwork ou o Jira estão lentos agora)':'')
      :naoJson?'o servidor devolveu uma página de erro em vez dos dados (função que caiu ou deploy em andamento)'
      :/failed to fetch|network|rede/i.test(msg)?'sem conexão com o servidor (rede/VPN ou deploy em andamento)'
      :/\b(401|403)\b|credenc|unauthor|forbidden/i.test(msg)?'credenciais da conta de serviço inválidas ou expiradas'
      :/429/.test(msg)?'limite de requisições atingido — aguarde um instante':'instabilidade momentânea na fonte de dados';
    const acao=timeout&&!curto?'escolha um período menor (ou leia os últimos 7 dias abaixo) — para o ano inteiro, o 📈 Dashboard de KPIs e a 🏦 Controladoria leem as fotos prontas'
      :timeout||naoJson?'tente de novo em instantes':'tente de novo; se persistir, verifique as variáveis na Vercel ou fale com o administrador';
    document.getElementById('erro-box').innerHTML =
      `<div class="erro"><strong>Falha ao carregar — ${esc(fonte)}.</strong> ${esc(msg)}
        <div class="muted small" style="margin-top:6px">Possível causa: ${esc(causa)}. Ação recomendada: ${esc(acao)}.</div>
        <button class="btn" id="erro-retry" style="margin-top:8px">↻ Tentar de novo</button>${timeout&&!curto?' <button class="btn" id="erro-7d" style="margin-top:8px">📅 Ler só os últimos 7 dias</button>':''}</div>`;
    const rb=document.getElementById('erro-retry'); if(rb) rb.addEventListener('click', ()=>recarrega());
    const r7=document.getElementById('erro-7d'); if(r7) r7.addEventListener('click', ()=>{ estado.periodo='7d'; if(selP) selP.value='7d'; recarrega(); });
    return false;
  }
}

// Eventos de UI
document.getElementById('seg-vista').addEventListener('click', (ev)=>{
  const seg=ev.currentTarget;
  // Cabeçalho de grupo: abre/fecha o dropdown (não troca de aba).
  const hb=ev.target.closest('.navg-b');
  if(hb){ const g=hb.closest('.navg'); const abrir=!g.classList.contains('open');
    fechaMenusNav(); if(abrir){ g.classList.add('open'); hb.setAttribute('aria-expanded','true'); if(typeof navMenuAltura==='function') navMenuAltura(g); if(typeof navMenuContadores==='function') navMenuContadores(g); }
    ev.stopPropagation(); return; }
  // Item de ação (abre modal, não troca de aba) — a porta única é navAcao (26-navegacao.js).
  const ac=ev.target.closest('[data-acao]');
  if(ac){ if(navModo()!=='lateral') fechaMenusNav(); fechaDrawer(); navAcao(ac.getAttribute('data-acao'));
    ev.stopPropagation(); return; }
  // Item de aba (solo ou dentro do menu).
  const b=ev.target.closest('[data-v]'); if(!b) return;
  let v=b.dataset.v;
  if(b.dataset.bqEscopo&&estado.bq){ estado.bq.escopo=b.dataset.bqEscopo==='time'?'time':'meus'; estado.bq.foco=''; }   // 🚧 as duas entradas do menu (👤 meus · Entrega time)
  if(b.dataset.aud) estado.planrel.aud=b.dataset.aud;   // visões por audiência (menu Planejamento)
  else {
    // a entrada SEM audiência do 📊 planrel é a do time (Dexterity Insights desde 2026-11-02): a audiência "minha" que o 👤 › 📈 deixou
    // não pode vazar para ela (abriria a Minha visão com as abas do 📋 Meu Planejamento) — volta ao padrão do grupo.
    if(v==='planrel'&&estado.planrel&&estado.planrel.aud==='minha') estado.planrel.aud='gestor';
    // 🧠 a entrada do GRUPO volta à última aba usada; favoritos ⭐ e os itens explícitos do 👤 Meu trabalho
    // (data-exata — o rótulo diz a tela) abrem exatamente a aba pedida.
    if(!b.closest('#nav-favs')&&!b.hasAttribute('data-exata')&&typeof abaUltima==='function'){
      const m=abaUltima(v); if(m){ if(m.aud) estado.planrel.aud=m.aud; v=m.v; } } }
  estado.vista=v; marcaVista(estado.vista); if(navModo()!=='lateral') fechaMenusNav(); fechaDrawer(); render(); estadoParaURL();   // na barra lateral o grupo escolhido continua aberto (é acordeão, não pop-up)
  window.scrollTo({ top:0, behavior:'smooth' });
});
// Menu sanduíche (celular/tablet estreito): abre/fecha o painel de navegação.
function fechaDrawer(){ const s=document.getElementById('seg-vista'); if(s) s.classList.remove('nav-aberto');
  const t=document.getElementById('nav-toggle'); if(t) t.setAttribute('aria-expanded','false'); }
(function(){ const t=document.getElementById('nav-toggle'); if(!t) return;
  t.addEventListener('click', (e)=>{ e.stopPropagation();
    if(navLateralToggle()) return;   // 🍎 iPad em paisagem: o ☰ recolhe/expande a barra lateral (modo 'lateral', 26) em vez de abrir a gaveta
    const s=document.getElementById('seg-vista'); if(!s) return;
    const abrir=!s.classList.contains('nav-aberto');
    s.classList.toggle('nav-aberto', abrir); t.setAttribute('aria-expanded', abrir?'true':'false');
    if(!abrir) fechaMenusNav(); }); })();
// Dropdowns da barra de ações (Exportar ▾ / ⋯ Mais) — mesmo padrão do menu.
function fechaMenusHdr(){ document.querySelectorAll('.hdrmenu.open').forEach(x=>{ x.classList.remove('open');
  const b=x.querySelector('.hdrmenu-b'); if(b) b.setAttribute('aria-expanded','false'); }); }
document.addEventListener('click', (e)=>{
  const hb=e.target.closest && e.target.closest('.hdrmenu-b');
  if(hb){ const g=hb.closest('.hdrmenu'); const abrir=!g.classList.contains('open');
    fechaMenusHdr(); if(abrir){ g.classList.add('open'); hb.setAttribute('aria-expanded','true'); } return; }
  if(e.target.closest && e.target.closest('.hdrmenu-m')){ fechaMenusHdr(); return; }
  if(!(e.target.closest && e.target.closest('.hdrmenu'))) fechaMenusHdr();
});
document.addEventListener('keydown', (e)=>{ if(e.key==='Escape') fechaMenusHdr(); });
// Clique fora fecha os menus de navegação abertos (e o drawer mobile).
document.addEventListener('click', (e)=>{
  const dentro=e.target.closest && (e.target.closest('#seg-vista')||e.target.closest('#nav-toggle'));
  if(!dentro){ if(navModo()!=='lateral') fechaMenusNav(); fechaDrawer(); } });   // barra lateral: acordeão fixo, clicar no conteúdo não o fecha
document.addEventListener('keydown', (e)=>{ if(e.key==='Escape'){ fechaMenusNav(); fechaDrawer(); } });
document.getElementById('f-periodo').addEventListener('change', (ev)=>{ estado.periodo=ev.target.value; recarrega(); });
document.getElementById('btn-refresh').addEventListener('click', ()=>{ delete estado.cache[estado.periodo]; if(estado.ranking) estado.ranking.tempoPer={}; estado.alertas.dados=null; estado.alertas.semHoras=null; estado.ams.dados=null; estado.ams.range='';
  if(estado.planejar){ estado.planejar.epicosPorProj={}; estado.planejar.forcaEpicos=true; }   // 📝 Planejar: épicos/histórias voltam direto do Jira (nocache)
  if(estado.triagem) Object.assign(estado.triagem,{ lidoEm:0, sujo:true, erro:'' });   // 🧟 a fila de triagem relê, sem cache, no próximo desenho
  // ↻ = "leia de novo AGORA": vai sem o cache de 20 min do servidor (2026-11-24 — antes só o "⟳ Forçar atualização"
  // do Timesheet furava o cache, e horas lançadas direto no Jira/Clockwork não apareciam no ↻).
  recarrega(true); });
['f-pessoa','f-categoria','f-projeto','f-tipo'].forEach(id=>
  document.getElementById(id).addEventListener('change', ()=>{ render(); estadoParaURL(); }));

document.getElementById('btn-csv').addEventListener('click', exportaCSV);
