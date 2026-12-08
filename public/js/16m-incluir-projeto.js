// ===========================================================================
// 16m — ＋ Incluir projeto em um contrato (prefixo ipj) — 2026-12-08, a pedido do usuário: "fui tentar atribuir um novo projeto a um
// contrato ativo que eu tenho, eu não consegui fazer isso … traga uma solução definitiva".
// UM fluxo para os dois tipos de contrato (🏢 cfg.contratos e 🤝 cfg.parcerias): modal com três passos NA MESMA TELA
// (① contrato → ② projeto → ③ o que este contrato precisa) e o botão Incluir. Nada é gravado antes do botão.
//   • A categoria do Jira só ORDENA a lista de projetos, nunca esconde (a busca atravessa tudo).
//   • O catálogo pode ser relido (↻ garanteProjetos(true)): projeto criado no Jira agora aparece sem F5.
//   • Duplicata dentro do MESMO contrato é erro; projeto que já está em OUTRO contrato é só aviso.
//   • Uma gravação (salvaCfg) por ação; logAcao(…, false) antes; leitores nunca criam objeto na cfg.
// Contrato público: ipjAbre(o) · [data-ipj-abre] (+ data-ipj-ct|pc|proj|so|tipo|fid) · navAcao('incluirproj').
//   o = { ct?:id, pc?:id, fid?:id, proj?:KEY, so?:'ams', tipo?:'ams'|'aloc', origem?:string, depois?:fn }
// Puras (testáveis): ipjContratos(so) · ipjOndeEsta(key) · ipjProjetos(q, alvo) · ipjSugTipoFrente(sig) · ipjValida(st) · ipjAplica(st).
// ===========================================================================
const IPJ_TIPOS_ROT={ ams:'AMS', horas:'Horas abertas', projeto:'Projeto', bolsa:'Bolsa de horas', parceria:'Parceria' };
const IPJ_SUG_PC=['PAMS','PEA','PEF'];      // categorias sugeridas para um contrato de parceria
const IPJ_MAX_LISTA=60;                      // linhas desenhadas por lista (o resto fica atrás da busca)
let _ipj=null;                               // estado do modal aberto (zerado ao fechar): { alvo, proj, fid, so, o, q, cq, mais, campos, tocado, ... }

function ipjAberto(){ const m=document.getElementById('modal'); return !!(_ipj&&m&&!m.hidden&&document.getElementById('ipj')); }
function ipjAoFecharModal(){ _ipj=null; }
const ipjHoje=()=>hojeSP();
const ipjH=(n)=>{ const v=Math.round((Number(n)||0)*100)/100; return String(v).replace('.',',')+' h'; };
function ipjDataBR(iso){ const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||'')); return m?`${m[3]}/${m[2]}/${m[1]}`:String(iso||''); }
// Número digitado: '' = vazio · vírgula vale · lixo = ruim.
function ipjNum(s){ const t=String(s==null?'':s).trim().replace(',','.'); if(t==='') return { vazio:true, v:null, ruim:false }; const n=Number(t); return isFinite(n)?{ vazio:false, v:n, ruim:false }:{ vazio:false, v:null, ruim:true }; }
function ipjCodPc(c){ return ctCod(Array.isArray(cfg.parcerias)?cfg.parcerias:[], c, 'PC', 'pcSeq'); }
function ipjCodDe(kind, c){ return kind==='pc'?ipjCodPc(c):ctCodCli(c); }
// O contrato VIVO (objeto da cfg) de um alvo {kind,id} — leitor, não cria nada.
function ipjAlvoDe(al){ if(!al||!al.id) return null;
  if(al.kind==='pc'){ const c=pcListaR().find(x=>x.id===al.id); return c?{ kind:'pc', c }:null; }
  const c=(Array.isArray(cfg.contratos)?cfg.contratos:[]).find(x=>ctItemValido(x)&&x.id===al.id); return c?{ kind:'ct', c }:null; }

// ---------- puras ----------
// Quem pode editar cada tipo (hoje abertos a todo identificado; ligam sozinhos se PC_SO_GESTORES/CL_SO_GESTORES forem religados).
function ipjPodeKind(kind){ try{ return kind==='pc'?(typeof pcPodeEditar!=='function'||!!pcPodeEditar()):(typeof clPodeEditar!=='function'||!!clPodeEditar()); }catch(e){ return true; } }
function ipjContratos(so){ const hoje=ipjHoje(); const out=[]; const podeCt=ipjPodeKind('ct'), podePc=ipjPodeKind('pc');
  // so: 'ams' = só AMS de cliente (+ parcerias) · 'ct' = só contratos de cliente · 'pc' = só contratos de parceria · '' = todos
  (Array.isArray(cfg.contratos)?cfg.contratos:[]).forEach(c=>{ if(so==='pc'||!podeCt||!ctItemValido(c)||!c.id) return; const tipo=c.tipo||'ams'; if(so==='ams'&&tipo!=='ams') return;
    out.push({ kind:'ct', id:c.id, cod:ctCodCli(c), nome:String(c.cliente||'(sem cliente)'), tipo, tipoRot:IPJ_TIPOS_ROT[tipo]||tipo, vigente:!c.fim||c.fim>=hoje,
      projetos:(Array.isArray(c.projetos)?c.projetos:[]).slice() }); });
  if(so!=='ct'&&podePc) pcListaR().forEach(c=>{ out.push({ kind:'pc', id:c.id, cod:ipjCodPc(c), nome:String(c.consultoria||'(sem consultoria)'), tipo:'parceria', tipoRot:IPJ_TIPOS_ROT.parceria,
    vigente:!!c.semFim||!c.fim||c.fim>=hoje, projetos:pcFrentes(c).map(f=>f.proj).filter(Boolean) }); });
  return out; }
// Todos os contratos (🏢 e 🤝) que já têm o projeto.
function ipjOndeEsta(key){ const k=String(key||'').trim(); const out=[]; if(!k) return out;
  (Array.isArray(cfg.contratos)?cfg.contratos:[]).forEach(c=>{ if(ctItemValido(c)&&c.id&&Array.isArray(c.projetos)&&c.projetos.includes(k)) out.push({ kind:'ct', id:c.id, cod:ctCodCli(c), nome:String(c.cliente||'') }); });
  pcListaR().forEach(c=>{ pcFrentes(c).forEach(f=>{ if(f.proj===k) out.push({ kind:'pc', id:c.id, cod:ipjCodPc(c), nome:String(c.consultoria||''), fid:f.id }); }); });
  return out; }
function ipjSugTipoFrente(sig){ return (sig==='PAMS'||sig==='DAMS')?'ams':'aloc'; }
function ipjSugCats(alvo){ if(!alvo) return []; if(alvo.kind==='pc') return IPJ_SUG_PC.slice(); const R=ipjAlvoDe(alvo); return R?(CT_CATS[R.c.tipo||'ams']||[]).slice():[]; }
// O catálogo inteiro, sem arquivados (ARQ só com busca): `sug` = categorias sugeridas para o alvo, `outros` = o resto. A categoria só ORDENA.
function ipjProjetos(q, alvo){ const busca=ctNorm(q).trim(); const cats=ipjSugCats(alvo); const sug=[], outros=[];
  (Array.isArray(_projetosCache)?_projetosCache:[]).forEach(p=>{ if(!p||!p.key) return; const sig=ctSiglaProj(p);
    if(!busca&&sig==='ARQ') return;
    if(busca&&!ctNorm(`${p.key} ${p.nome||''} ${p.categoria||''}`).includes(busca)) return;
    const em=ipjOndeEsta(p.key); const it={ k:p.key, nome:p.nome||p.key, sig, cat:p.categoria||'', em, noAlvo:!!(alvo&&em.some(x=>x.kind===alvo.kind&&x.id===alvo.id)) };
    (cats.includes(sig)?sug:outros).push(it); });
  const ord=(a,b)=>a.k.localeCompare(b.k); sug.sort(ord); outros.sort(ord);
  return { sug, outros, total:sug.length+outros.length }; }
// Tipo efetivo da frente nova: o escolhido; senão o pedido por quem abriu (o.tipo/so); senão o sugerido pela categoria do projeto.
function ipjFrTipo(st, key){ const C=(st&&st.campos)||{}; if(PC_FR_TIPOS[C.frTipo]) return C.frTipo; if(PC_FR_TIPOS[st&&st.tipoPadrao]) return st.tipoPadrao; return ipjSugTipoFrente(ipjSigDe(key)); }
function ipjNomePadrao(key){ const p=(Array.isArray(_projetosCache)?_projetosCache:[]).find(x=>x&&x.key===key); return String((p&&p.nome)||key||'').slice(0,90); }
// Total alocado do contrato COM este projeto: soma só os OUTROS projetos + as horas deste (a mesma conta na validação, na aplicação e no resumo do modal).
function ipjTotalCom(c,key,h){ return ((c&&c.projetos)||[]).reduce((s,k)=>k===key?s:s+ctAlocDe(c,k),0)+(Number(h)||0); }
function ipjSigDe(key){ const p=(Array.isArray(_projetosCache)?_projetosCache:[]).find(x=>x&&x.key===key); return p?ctSiglaProj(p):''; }

// st = { alvo:{kind,id}, proj, fid?, campos:{aloc,aumenta,frTipo,frNome,frVh,frEst,frTermos,alA,alDe,alAte,alH} }
function ipjValida(st){ const erros=[], avisos=[]; const E=(campo,msg,extra)=>erros.push(Object.assign({ campo, msg }, extra||{}));
  const al=st&&st.alvo; const R=al?ipjAlvoDe(al):null; const key=String((st&&st.proj)||'').trim(); const C=(st&&st.campos)||{}; const fid=(st&&st.fid)||'';
  if(!R) E('ct', al?'Esse contrato não existe mais — escolha outro.':'Escolha o contrato.');
  if(!key) E('proj','Escolha o projeto do Jira.');
  if(!R||!key) return { ok:false, erros, avisos };
  if(!ipjPodeKind(R.kind)) E('ct',R.kind==='pc'?'Você não tem permissão para editar contratos de parceria.':'Você não tem permissão para editar contratos de clientes.');
  const c=R.c, hoje=ipjHoje(); const cod=ipjCodDe(R.kind,c);
  const onde=ipjOndeEsta(key);
  const aqui=onde.filter(x=>x.kind===R.kind&&x.id===c.id);
  const outros=onde.filter(x=>!(x.kind===R.kind&&x.id===c.id));
  if(R.kind==='pc'&&fid){
    const fr=pcFrente(c,fid); if(!fr) E('ct','Essa frente não existe mais neste contrato.');
    else if(fr.proj===key) E('proj',`${key} já é o projeto da frente “${pcFrNome(fr)}”.`);
    else if(aqui.some(x=>x.fid!==fid)) E('proj',`${key} já é projeto de outra frente de ${cod} — escolha outro projeto.`,{ abre:{ kind:'pc', id:c.id } });
  } else if(aqui.length) E('proj',`${key} já está em ${cod}.`,{ abre:{ kind:R.kind, id:c.id } });
  if(R.kind==='ct'){
    const tipo=c.tipo||'ams';
    if(tipo==='horas'){ const a=ipjNum(C.aloc);
      if(a.ruim||(a.v!=null&&a.v<0)) E('aloc','Horas a alocar: um número maior ou igual a 0.');
      else { const h=a.v||0; const tot=ipjTotalCom(c,key,h); const cap=Number(c.horasContratadas)||0;
        if(h>0&&tot>cap+0.001&&!C.aumenta) E('aloc',`A alocação (${ipjH(tot)}) passa das horas contratadas (${ipjH(cap)}) — tire horas de outro projeto ou marque “aumentar o total do contrato”.`); } }
    else if((tipo==='projeto'||tipo==='bolsa')&&Array.isArray(c.projetos)&&c.projetos.length) avisos.push(`O total de ${ipjH(c.horasContratadas)} do contrato vale para os projetos juntos (já tem ${c.projetos.join(', ')}).`);
  } else if(!fid){
    const vh=ipjNum(C.frVh); if(vh.ruim||(vh.v!=null&&vh.v<0)) E('frVh','Valor-hora: um número maior ou igual a 0 (vazio = o do contrato).');
    const tipoFr=ipjFrTipo(st,key);
    if(tipoFr==='ams'){ const e=ipjNum(C.frEst); if(e.ruim||(e.v!=null&&e.v<0)) E('frEst','Horas por mês: um número maior ou igual a 0.'); }
    else if(C.alA||String(C.alNome||'').trim()){
      if(!pcData(C.alDe)) E('alDe','Informe o início da alocação do profissional.');
      else if(!pcData(C.alAte)||C.alAte<C.alDe) E('alAte','O fim da alocação precisa ser depois do início.');
      const h=ipjNum(C.alH); if(h.ruim||(h.v!=null&&(h.v<0||h.v>24))) E('alH','Horas por dia: um número de 0 a 24.'); }
  }
  if(outros.length) avisos.push(`${key} já está em ${outros.map(x=>x.cod).join(', ')} — a receita do projeto usa só um dos contratos.`);
  const fim=c.fim; if(fim&&fim<hoje&&!(R.kind==='pc'&&c.semFim)) avisos.push(`${cod} terminou em ${ipjDataBR(fim)} (contrato encerrado).`);
  if(R.kind==='pc'){
    if(!pcFrentes(c).length) avisos.push('É o 1º projeto deste contrato: a previsão passa a ser por projeto e os trechos da equipe sem projeto aparecem em “Sem projeto”.');
    try{ if(typeof pcOdooFatYms==='function'){ const ym=pcYmDaData(c,hoje); if(pcOdooFatYms(c).has(ym)) avisos.push(`O ciclo ${labelMesAbbr(ym)} já foi faturado no Odoo: o projeto entra na nota a partir do próximo ciclo.`); } }catch(e){}
  }
  return { ok:!erros.length, erros, avisos }; }

// Muta a cfg (NÃO chama salvaCfg) e devolve { kind, id, cod, key, resumo }. Quem chama já validou.
function ipjAplica(st){ const R=ipjAlvoDe(st.alvo); const key=String(st.proj||'').trim(); const C=st.campos||{}; if(!R||!key) return null;
  const c=R.c; const eu=idApontar()||{}; const quem=eu.nome||eu.email||''; const cod=ipjCodDe(R.kind,c); let resumo='';
  if(R.kind==='ct'){
    if(!Array.isArray(c.projetos)) c.projetos=[]; c.projetos.push(key); resumo='projeto incluído';
    if((c.tipo||'ams')==='horas'){ const h=ipjNum(C.aloc).v||0;
      if(h>0){ const tot=ipjTotalCom(c,key,h); if(!c.alocacao||typeof c.alocacao!=='object') c.alocacao={};
        if(C.aumenta&&tot>(Number(c.horasContratadas)||0)+0.001) c.horasContratadas=Math.round(tot*100)/100;
        c.alocacao[key]=h; resumo=`${ipjH(h)} alocadas`; }
      else resumo='sem horas alocadas ainda'; }
    c.atualizadoEm=ipjHoje(); c.atualizadoPor=quem;
    return { kind:'ct', id:c.id, cod, key, resumo }; }
  // 🤝 parceria
  if(st.fid){ const f=pcFrente(c,st.fid); if(!f) return null; f.proj=key; if(!String(f.nome||'').trim()) f.nome=ipjNomePadrao(key);
    return { kind:'pc', id:c.id, cod, key, fid:f.id, resumo:`vinculado à frente ${pcFrNome(f)}` }; }
  const tipo=ipjFrTipo(st,key); const nome=String(C.frNome||'').trim()||ipjNomePadrao(key);
  const f=pcNovaFrente(nome,tipo); f.proj=key; const vh=ipjNum(C.frVh).v; if(vh>0) f.vh=vh;
  if(tipo==='ams'){ const est=ipjNum(C.frEst).v; if(est>0) f.estMes=est; f.de=pcInicioPeriodoAtual(c);
    const termos=String(C.frTermos||'').trim(); if(termos&&typeof pcPreTermosSet==='function') pcPreTermosSet(f,termos); }
  pcFrentesW(c).push(f);
  let pessoa='';
  if(tipo==='aloc'&&(C.alA||String(C.alNome||'').trim())){ const pessoas=(typeof pessoasUnidas==='function')?pessoasUnidas():{};
    const quemAl={ a:C.alA||'', nome:C.alA?(((pessoas[C.alA]||{}).nome)||C.alA):String(C.alNome||'').trim() };
    pcAlocaNoProjeto(c,quemAl,f.id,{ de:C.alDe, ate:C.alAte, h:ipjNum(C.alH).v||0 }); pessoa=quemAl.nome; }
  resumo=`${PC_FR_TIPOS[tipo][0]} ${PC_FR_TIPOS[tipo][1]}${pessoa?' · '+pessoa+' alocado(a)':''}`;
  return { kind:'pc', id:c.id, cod, key, fid:f.id, resumo }; }

// ---------- estado e abertura ----------
function ipjEstadoDe(){ const C=Object.assign({}, _ipj.campos); const R=_ipj.alvo?ipjAlvoDe(_ipj.alvo):null;
  if(R&&R.kind==='pc'&&(!C.alDe||!C.alAte)){ const al=pcNovaRegra(R.c); if(!C.alDe) C.alDe=al.de; if(!C.alAte) C.alAte=al.ate; }   // os mesmos padrões que o campo mostra
  return { alvo:_ipj.alvo, proj:_ipj.proj, fid:_ipj.fid, campos:C, tipoPadrao:_ipj.tipoIni }; }
function ipjCamposIni(){ return { aloc:'', aumenta:false, frTipo:'', frNome:'', frVh:'', frEst:'', frTermos:'', alA:'', alNome:'', alDe:'', alAte:'', alH:'4', alAberto:false }; }
function ipjAbre(o){ o=(o&&typeof o==='object')?o:{};
  if(!idApontar()){ abreIdentidade('incluir um projeto em um contrato', { depois:()=>ipjAbre(o) }); return; }
  let alvo=null; if(o.pc) alvo={ kind:'pc', id:String(o.pc) }; else if(o.ct) alvo={ kind:'ct', id:String(o.ct) };
  if(alvo&&!ipjAlvoDe(alvo)) alvo=null;
  _ipj={ alvo, ctFixo:!!(alvo&&o.fid), fid:alvo&&o.fid?String(o.fid):'', proj:String(o.proj||''), so:['ams','ct','pc'].includes(o.so)?o.so:'', o, tipoIni:(o.tipo==='ams'||o.tipo==='aloc')?o.tipo:(o.so==='ams'?'ams':''),
    q:'', cq:'', mais:false, trocaCt:false, trocaProj:false, campos:ipjCamposIni(), tocado:{ frTipo:false, frNome:false }, relendo:false, erroReler:'', gravando:false, depois:o.depois||null };
  abreModal(ipjHTML()); ipjFundo();
  if(!Array.isArray(_projetosCache)||!_projetosCache.length) garanteProjetos().then(()=>{ if(ipjAberto()){ ipjPinta('proj'); ipjPinta('p3'); } }).catch(()=>{ if(ipjAberto()){ _ipj.erroReler='Não consegui ler os projetos do Jira agora.'; ipjPinta('proj'); } });
  if(typeof pessoasUnidas==='function'&&!Object.keys(pessoasUnidas()).length&&typeof usuariosP==='function') usuariosP().then(j=>{ if(j&&j.pessoas) estado.usuarios=Object.assign({}, j.pessoas, estado.usuarios||{}); if(ipjAberto()&&!document.activeElement.closest('#ipj-passo3')) ipjPinta('p3'); }).catch(()=>{});
  setTimeout(()=>{ if(!ipjAberto()) return; const f=document.getElementById(_ipj.alvo?(_ipj.proj?'ipj-incluir':'ipj-q'):'ipj-ct-q'); if(f) try{ f.focus({ preventScroll:true }); }catch(e){} },30); }

// ---------- desenho ----------
function ipjHTML(){ return `<div class="ipj" id="ipj"><h2>＋ Incluir projeto em um contrato</h2>
  <div class="muted small">Escolha o contrato, o projeto do Jira e confirme — nada é gravado antes do botão <b>Incluir</b>.</div>
  <div class="ipj-sec" id="ipj-s1"></div><div class="ipj-sec" id="ipj-s2"></div><div class="ipj-sec" id="ipj-passo3"></div>
  <div id="ipj-avisos" class="ipj-avisos" aria-live="polite"></div>
  <div class="ap-fb err" id="ipj-fb" role="alert" hidden></div>
  <div class="ipj-acoes"><button type="button" class="btn primario" id="ipj-incluir">Incluir</button><button type="button" class="btn" id="ipj-cancelar">Cancelar</button></div></div>`; }
function ipjFundo(){ ['ct','proj','p3','avisos'].forEach(p=>ipjPinta(p)); }
function ipjChip(rot, corpo, trocaAttr){ return `<div class="ipj-chip"><span>${corpo}</span>${trocaAttr?`<button type="button" class="btn rt-step" ${trocaAttr}>trocar</button>`:''}</div>`; }
function ipjPinta(parte){ if(!ipjAberto()) return;
  try{
    if(parte==='ct'){ const el0=document.getElementById('ipj-s1'); if(el0) el0.innerHTML=ipjSecCtHTML(); }
    else if(parte==='proj'){ const el0=document.getElementById('ipj-s2'); if(el0) el0.innerHTML=ipjSecProjHTML(); }
    else if(parte==='p3'){ const el0=document.getElementById('ipj-passo3'); if(el0) el0.innerHTML=ipjPasso3HTML(); }
    else if(parte==='avisos') ipjPintaAvisos();
    else if(parte==='lista-ct'){ const el0=document.getElementById('ipj-ct-lista'); if(el0) el0.innerHTML=ipjListaCtHTML(); }
    else if(parte==='lista-proj'){ const el0=document.getElementById('ipj-lista'); if(el0) el0.innerHTML=ipjListaProjHTML(); }
  }catch(e){ try{ console.error('ipj', parte, e); }catch(x){} } }
function ipjPintaAvisos(){ const el0=document.getElementById('ipj-avisos'); if(!el0) return; const V=ipjValida(ipjEstadoDe()); const ls=V.avisos.map(a=>`<div class="aviso ipj-aviso">⚠ ${esc(a)}</div>`).join('');
  el0.innerHTML=ls; }
function ipjSecCtHTML(){ const al=_ipj.alvo; const R=al?ipjAlvoDe(al):null;
  if(R&&!_ipj.trocaCt){ const c=R.c; const cod=ipjCodDe(R.kind,c); const nome=R.kind==='pc'?(c.consultoria||''):(c.cliente||''); const rot=R.kind==='pc'?IPJ_TIPOS_ROT.parceria:(IPJ_TIPOS_ROT[c.tipo||'ams']||'');
    const fr=(_ipj.fid&&R.kind==='pc')?pcFrente(c,_ipj.fid):null;
    return `<div class="ipj-tit">① Contrato</div>${ipjChip('ct',`<b>${esc(cod)}</b> · ${esc(nome)} · ${esc(rot)}${fr?` · frente ${esc(pcFrNome(fr))} (sem projeto)`:''}`,_ipj.ctFixo?'':'data-ipj-troca="ct"')}`; }
  return `<div class="ipj-tit">① Contrato</div><input type="search" id="ipj-ct-q" class="ipj-q" placeholder="🔎 buscar contrato (código, cliente, consultoria)" value="${escA(_ipj.cq)}" autocomplete="off" aria-label="Buscar contrato">
    <div id="ipj-ct-lista" class="ipj-lista" role="listbox">${ipjListaCtHTML()}</div>`; }
function ipjContratosFiltrados(){ const b=ctNorm(_ipj.cq).trim(); return ipjContratos(_ipj.so).filter(x=>!b||ctNorm(`${x.cod} ${x.nome} ${x.tipoRot}`).includes(b)); }
function ipjListaCtHTML(){ const ls=ipjContratosFiltrados(); if(!ls.length) return `<div class="muted small">Nenhum contrato${_ipj.cq?` com “${esc(_ipj.cq)}”`:''}${_ipj.so==='ams'?' AMS':_ipj.so==='ct'?' de cliente':_ipj.so==='pc'?' de parceria':''}.</div>`;
  return ls.map(x=>{ const tem=_ipj.proj&&x.projetos.includes(_ipj.proj);
    return `<button type="button" class="ipj-l" data-ipj-c="${escA(x.kind+':'+x.id)}" role="option"><b>${esc(x.cod)}</b> ${esc(x.nome)} <span class="muted small">· ${esc(x.tipoRot)}${x.vigente?'':' · encerrado'} · ${x.projetos.length} projeto(s)</span>${tem?` <span class="ad-proj-outro">já tem ${esc(_ipj.proj)}</span>`:''}</button>`; }).join(''); }
function ipjSecProjHTML(){ const key=_ipj.proj;
  if(key&&!_ipj.trocaProj){ const p=(Array.isArray(_projetosCache)?_projetosCache:[]).find(x=>x&&x.key===key);
    return `<div class="ipj-tit">② Projeto</div>${ipjChip('proj',`<b>${esc(key)}</b> ${esc((p&&p.nome)||'')}${p&&p.categoria?` <span class="muted small">· ${esc(p.categoria)}</span>`:''}`,'data-ipj-troca="proj"')}`; }
  return `<div class="ipj-tit">② Projeto</div><input type="search" id="ipj-q" class="ipj-q" placeholder="🔎 buscar projeto do Jira (chave, nome ou categoria)" value="${escA(_ipj.q)}" autocomplete="off" aria-label="Buscar projeto">
    <div id="ipj-lista" class="ipj-lista" role="listbox">${ipjListaProjHTML()}</div>`; }
// Dica do "não achei o projeto": leitura contida pelo limite de 20 s do servidor (limitado) ≠ conta de serviço sem acesso.
function ipjDicaAcesso(){ const m=window._projetosMeta; if(m&&m.limitado) return 'A lista acabou de ser relida (o servidor só consulta o Jira de novo a cada 20 s) — tente de novo em alguns segundos.';
  return 'Se o projeto existe e não aparece, a conta de serviço do painel não tem acesso a ele no Jira.'; }
function ipjHoraMeta(){ const m=window._projetosMeta; if(!m) return ''; let h=''; if(m.em){ const d=new Date(m.em); if(!isNaN(d)) h=' às '+d.toLocaleTimeString('pt-BR',{ hour:'2-digit', minute:'2-digit' }); }
  return `catálogo lido${h} · ${m.total} projeto(s)${m.truncado?' · ⚠ só os primeiros 500 — o resto não aparece':''}`; }
function ipjRelerBtn(){ return `<button type="button" class="btn rt-step" data-ipj-reler ${_ipj.relendo?'disabled':''}>${_ipj.relendo?'lendo…':'↻ reler os projetos do Jira'}</button>`; }
function ipjListaProjHTML(){
  if(!Array.isArray(_projetosCache)) return `<div class="muted small">${esc(_ipj.erroReler)||'Carregando projetos do Jira…'}</div>`;
  const alvo=_ipj.alvo; const L=ipjProjetos(_ipj.q,alvo); const b=_ipj.q.trim();
  const linha=(it)=>{ const outros=it.em.filter(x=>!(alvo&&x.kind===alvo.kind&&x.id===alvo.id));
    return `<button type="button" class="ipj-l${it.noAlvo?' ipj-ja':''}" data-ipj-p="${escA(it.k)}" role="option"><b>${esc(it.k)}</b> ${esc(it.nome)} <span class="muted small">${it.sig?'('+esc(it.sig)+')':'(sem categoria)'}</span>${it.noAlvo?' <span class="ad-proj-outro">já neste contrato</span>':''}${outros.length?` <span class="ad-proj-outro" data-tip="Já está em ${escA(outros.map(x=>x.cod).join(', '))} — a receita do projeto usa só um dos contratos">já em ${esc(outros.map(x=>x.cod).join(', '))}</span>`:''}</button>`; };
  let html='';
  if(!L.total){ html=`<div class="muted small" id="ipj-vazio">Nenhum projeto${b?` com “${esc(b)}”`:''} no catálogo. Criou agora no Jira? ${ipjRelerBtn()}<br>${esc(ipjDicaAcesso())}</div>`; }
  else {
    const mostraOutros=!!(b||_ipj.mais||!L.sug.length); const lista=L.sug.concat(mostraOutros?L.outros:[]);
    html=lista.slice(0,IPJ_MAX_LISTA).map(linha).join('');
    if(lista.length>IPJ_MAX_LISTA) html+=`<div class="muted small">… e mais ${lista.length-IPJ_MAX_LISTA} — refine a busca.</div>`;
    if(!mostraOutros&&L.outros.length) html+=`<button type="button" class="btn rt-step" data-ipj-mais>＋ ${L.outros.length} projeto(s) de outras categorias — mostrar</button>`;
    html+=`<div class="muted small ipj-rodape">Não achou? ${ipjRelerBtn()} ${esc(ipjHoraMeta())}${_ipj.erroReler?` <span class="neg">${esc(_ipj.erroReler)}</span>`:''}</div>`; }
  return html; }
function ipjPasso3HTML(){ const R=_ipj.alvo?ipjAlvoDe(_ipj.alvo):null; if(!R||!_ipj.proj) return `<div class="ipj-tit">③ O que este contrato precisa</div><div class="muted small">Escolha o contrato e o projeto para ver o que mais precisa ser informado.</div>`;
  const c=R.c; const C=_ipj.campos; const hoje=ipjHoje(); let corpo='';
  if(R.kind==='ct'){ const tipo=c.tipo||'ams';
    if(tipo==='ams'){ let ciclo=''; try{ const cy=amsCicloVigente(c,hoje); ciclo=` Entra na apuração do ciclo vigente ${ipjDataBR(cy.start)} → ${ipjDataBR(cy.end)}.`; }catch(e){}
      corpo=`<div class="small">Nada mais a informar.${esc(ciclo)} O pacote de ${esc(ipjH(amsHorasCiclo(c)))} por ciclo é do contrato, não por projeto.</div>`; }
    else if(tipo==='horas'){ corpo=`<div class="campo"><label for="ipj-aloc">Horas a alocar neste projeto <span class="muted small">(pode ser 0 e alocar depois)</span></label>
      <input type="text" inputmode="decimal" id="ipj-aloc" value="${escA(C.aloc)}" placeholder="0" style="max-width:140px"></div><div id="ipj-aloc-res" class="small">${ipjAlocResHTML(c)}</div>`; }
    else corpo=`<div class="small">Contrato de ${esc(IPJ_TIPOS_ROT[tipo]||tipo)}: ${esc(ipjH(c.horasContratadas))} no total, sem divisão por projeto.</div>`;
  } else if(_ipj.fid){ const fr=pcFrente(c,_ipj.fid); corpo=`<div class="small">Vincula o projeto à frente <b>${esc(fr?pcFrNome(fr):'')}</b> (${esc(fr?PC_FR_TIPOS[pcFrTipo(fr)][1]:'')}); nada mais a informar.</div>`; }
  else { const tipo=ipjFrTipo(ipjEstadoDe(),_ipj.proj);
    const nome=_ipj.tocado.frNome?C.frNome:(C.frNome||ipjNomePadrao(_ipj.proj));
    const pessoas=pcPessoasOpts(); const al=C.alDe?{ de:C.alDe, ate:C.alAte }:pcNovaRegra(c);
    corpo=`<div class="pc-f-grid ipj-grid">
      <div class="campo"><label for="ipj-fr-tipo">Tipo do projeto</label><select id="ipj-fr-tipo"><option value="aloc" ${tipo==='aloc'?'selected':''}>⏱ Alocação — paga as horas alocadas</option><option value="ams" ${tipo==='ams'?'selected':''}>🛠️ AMS sob demanda — paga as horas atendidas</option></select></div>
      <div class="campo"><label for="ipj-fr-nome">Nome do projeto no contrato</label><input type="text" id="ipj-fr-nome" value="${escA(nome)}" maxlength="90"></div>
      <div class="campo"><label for="ipj-fr-vh">Valor-hora <span class="muted small">(vazio = o do contrato)</span></label><input type="text" inputmode="decimal" id="ipj-fr-vh" value="${escA(C.frVh)}" placeholder="${escA(String(Number(c.valorHora)||''))}" style="max-width:140px"></div>
      ${tipo==='ams'?`<div class="campo"><label for="ipj-fr-est">Horas atendidas por mês (estimativa)</label><input type="text" inputmode="decimal" id="ipj-fr-est" value="${escA(C.frEst)}" placeholder="opcional" style="max-width:140px"></div>
      <div class="campo"><label for="ipj-fr-termos">Reconhecer no Jira <span class="muted small">(trechos do título, separados por “;” — opcional)</span></label><input type="text" id="ipj-fr-termos" value="${escA(C.frTermos)}" placeholder="ex.: Cast > Axia; INC0"></div>`:''}
    </div>
    ${tipo==='aloc'?`<details id="ipj-al" ${C.alAberto?'open':''}><summary>＋ já alocar um profissional <span class="muted small">(opcional)</span></summary><div class="pc-f-grid ipj-grid">
      <div class="campo"><label for="ipj-al-a">Pessoa do time</label><select id="ipj-al-a"><option value="">— nenhuma —</option>${pessoas.map(([a,p])=>`<option value="${escA(a)}" ${C.alA===a?'selected':''}>${esc((p&&p.nome)||a)}</option>`).join('')}</select></div>
      <div class="campo"><label for="ipj-al-de">De</label><input type="date" id="ipj-al-de" value="${escA(al.de)}"></div>
      <div class="campo"><label for="ipj-al-ate">Até</label><input type="date" id="ipj-al-ate" value="${escA(al.ate)}"></div>
      <div class="campo"><label for="ipj-al-h">Horas por dia útil</label><input type="text" inputmode="decimal" id="ipj-al-h" value="${escA(C.alH)}" style="max-width:100px"></div></div></details>`:''}`; }
  return `<div class="ipj-tit">③ O que este contrato precisa</div>${corpo}`; }
// Linha "a alocar: X h de Y" + a caixa de aumentar o total (só quando passa).
function ipjAlocResHTML(c){ const C=_ipj.campos; const a=ipjNum(C.aloc); const h=(a.ruim||a.v==null)?0:Math.max(0,a.v); const ja=ctAlocTotal(c); const cap=Number(c.horasContratadas)||0; const tot=ipjTotalCom(c,_ipj.proj,h);
  const sobra=cap-ja; let html=`Alocado hoje: <b>${esc(ipjH(ja))}</b> de ${esc(ipjH(cap))} (sobram ${esc(ipjH(Math.max(0,sobra)))}).`;
  if(h>0&&tot>cap+0.001) html+=` <span class="neg">Com este projeto: ${esc(ipjH(tot))} — passa ${esc(ipjH(tot-cap))}.</span>
    <label class="check"><input type="checkbox" id="ipj-aumenta" ${C.aumenta?'checked':''}> aumentar o total do contrato para ${esc(ipjH(tot))}</label>`;
  return html; }

// ---------- ações ----------
function ipjMostraFb(msg, campo){ const fb=document.getElementById('ipj-fb'); if(fb){ fb.hidden=!msg; fb.textContent=msg||''; }
  document.querySelectorAll('#ipj [aria-invalid]').forEach(x=>{ x.removeAttribute('aria-invalid'); x.classList.remove('err'); });
  const ids={ aloc:'ipj-aloc', frVh:'ipj-fr-vh', frEst:'ipj-fr-est', alDe:'ipj-al-de', alAte:'ipj-al-ate', alH:'ipj-al-h', proj:'ipj-q', ct:'ipj-ct-q' };
  const x=document.getElementById(ids[campo]||''); if(x){ x.setAttribute('aria-invalid','true'); x.classList.add('err'); try{ x.focus(); }catch(e){} } }
function ipjEscolheCt(val){ const [kind,id]=String(val).split(':'); if(!kind||!id) return; _ipj.alvo={ kind, id }; _ipj.trocaCt=false; _ipj.fid=''; _ipj.ctFixo=false;
  if(!_ipj.tocado.frTipo) _ipj.campos.frTipo=''; ipjPinta('ct'); ipjPinta('proj'); ipjPinta('p3'); ipjPinta('avisos'); ipjMostraFb('');
  setTimeout(()=>{ const f=document.getElementById(_ipj.proj?'ipj-incluir':'ipj-q'); if(f&&ipjAberto()) try{ f.focus({ preventScroll:true }); }catch(e){} },10); }
function ipjEscolheProj(key){ _ipj.proj=String(key); _ipj.trocaProj=false; if(!_ipj.tocado.frNome) _ipj.campos.frNome=''; if(!_ipj.tocado.frTipo) _ipj.campos.frTipo='';
  ipjPinta('proj'); ipjPinta('ct'); ipjPinta('p3'); ipjPinta('avisos'); ipjMostraFb('');
  setTimeout(()=>{ const f=document.getElementById(_ipj.alvo?'ipj-incluir':'ipj-ct-q'); if(f&&ipjAberto()) try{ f.focus({ preventScroll:true }); }catch(e){} },10); }
function ipjReler(){ if(!ipjAberto()||_ipj.relendo) return; _ipj.relendo=true; _ipj.erroReler=''; ipjPinta('lista-proj');
  garanteProjetos(true).then(()=>{ if(!ipjAberto()) return; _ipj.relendo=false; ipjPinta('proj'); ipjPinta('p3'); ipjPinta('avisos'); })
    .catch(()=>{ if(!ipjAberto()) return; _ipj.relendo=false; _ipj.erroReler='Não consegui reler os projetos do Jira agora — tente de novo.'; ipjPinta('proj'); }); }
function ipjAbreContrato(al){ if(!al) return; _ipj=null; fechaModal();
  if(al.kind==='pc'){ estado.parcerias.aba={ id:al.id, qual:'proj' }; estado.parcerias.destaque=al.id; vaiPara('parcerias'); }
  else { if(!estado.admin) estado.admin={}; estado.admin.editId=al.id; vaiPara('admin'); } }
function ipjErroConfirma(V){ const e=V.erros[0]; ipjMostraFb(e.msg,e.campo);
  if(e.abre){ const fb=document.getElementById('ipj-fb'); if(fb){ fb.innerHTML=`${esc(e.msg)} <button type="button" class="btn rt-step" data-ipj-abre-ct="${escA(e.abre.kind+':'+e.abre.id)}">abrir o contrato</button>`; } } }
// 🔀 O formulário de edição ABERTO do mesmo contrato de cliente (🏢 ✏️) precisa saber do projeto recém-incluído — senão o "Salvar alterações" o apaga.
function ipjSincronizaForm(res, c){ try{ const ad=estado.admin; const f=ad&&ad.form; if(!f||res.kind!=='ct'||f.chave!=='e:'+res.id) return;
  f.marc[res.key]=true; if(f.origMarc) f.origMarc[res.key]=true;
  const h=ctAlocDe(c,res.key); if(h>0){ f.aloc[res.key]=h; if(f.origAloc) f.origAloc[res.key]=h; }
  if(f.campos&&Number(c.horasContratadas)>0&&(c.tipo||'ams')==='horas'){ const t=String(c.horasContratadas); if(f.campos.horas!==t&&String(f.campos.horas)===String((f.orig||{}).horas)){ f.campos.horas=t; if(f.orig) f.orig.horas=t; } }
}catch(e){} }
async function ipjConfirma(){ if(!ipjAberto()||_ipj.gravando) return;
  let V=ipjValida(ipjEstadoDe());
  if(!V.ok){ ipjErroConfirma(V); return; }
  if(!idApontar()){ const o=Object.assign({}, _ipj.o||{}, { proj:_ipj.proj }); if(_ipj.alvo){ delete o.ct; delete o.pc; o[_ipj.alvo.kind]=_ipj.alvo.id; if(_ipj.fid) o.fid=_ipj.fid; }
    abreIdentidade('incluir um projeto em um contrato', { depois:()=>ipjAbre(o) }); return; }
  _ipj.gravando=true; const meu=_ipj;
  // 🔀 duas sessões incluindo projetos DIFERENTES no mesmo contrato: a lista de projetos é um valor só na mescla da config — relê a config do servidor
  // (carregaCfgRemota já mescla as edições locais pendentes) ANTES de aplicar, e confere tudo de novo no contrato vivo. Sem rede, segue como antes.
  try{ await carregaCfgRemota(); }catch(e){}
  if(_ipj!==meu||!ipjAberto()) return;
  const R0=ipjAlvoDe(_ipj.alvo);
  if(!R0){ _ipj.gravando=false; ipjMostraFb('Esse contrato não existe mais (foi removido noutra sessão) — nada foi salvo. Escolha outro contrato.','ct'); return; }
  const st=ipjEstadoDe(); V=ipjValida(st);
  if(!V.ok){ _ipj.gravando=false; ipjErroConfirma(V); return; }
  const res=ipjAplica(st); if(!res){ _ipj.gravando=false; ipjMostraFb('Não consegui incluir: o contrato mudou — feche e abra de novo.'); return; }
  const R=ipjAlvoDe(st.alvo);
  logAcao({ acao:res.kind==='pc'?'parc-incluir-projeto':'contrato-incluir-projeto', t:'', de:res.cod, para:`${res.key} · ${res.resumo}`, ok:true }, false);
  if(res.kind==='pc'&&R) pcLog(R.c,'projeto',`projeto do Jira incluído: ${res.key} · ${res.resumo}`);
  if(R) ipjSincronizaForm(res, R.c);
  salvaCfg();
  const depois=_ipj.depois; _ipj=null; fechaModal();
  if(res.kind==='pc'){ estado.parcerias.aba={ id:res.id, qual:'proj' }; estado.parcerias.destaque=res.id; }
  try{ toast(`${res.key} incluído em ${res.cod}.`,'ok'); }catch(e){}
  try{ if(typeof depois==='function') depois(res); }catch(e){}
  try{ render(); }catch(e){} }

// ---------- listeners (delegados) ----------
document.addEventListener('click',(e)=>{ const t=e.target.closest&&e.target.closest('[data-ipj-abre]'); if(!t) return; e.preventDefault();
  const o={ origem:'botao' }; const g=(a)=>t.getAttribute(a);
  if(g('data-ipj-ct')) o.ct=g('data-ipj-ct'); if(g('data-ipj-pc')) o.pc=g('data-ipj-pc'); if(g('data-ipj-fid')) o.fid=g('data-ipj-fid'); if(g('data-ipj-proj')) o.proj=g('data-ipj-proj');
  if(g('data-ipj-so')) o.so=g('data-ipj-so'); if(g('data-ipj-tipo')) o.tipo=g('data-ipj-tipo'); ipjAbre(o); });
document.getElementById('modal-body').addEventListener('click',(e)=>{ if(!ipjAberto()) return; const raiz=document.getElementById('ipj'); const alvo=e.target.closest&&e.target.closest('button'); if(!alvo||!raiz.contains(alvo)) return;
  if(alvo.id==='ipj-cancelar'){ _ipj=null; fechaModal(); return; }
  if(alvo.id==='ipj-incluir'){ ipjConfirma(); return; }
  if(alvo.hasAttribute('data-ipj-troca')){ const w=alvo.getAttribute('data-ipj-troca'); if(w==='ct'){ _ipj.trocaCt=true; ipjPinta('ct'); setTimeout(()=>{ const f=document.getElementById('ipj-ct-q'); if(f) try{ f.focus(); }catch(x){} },10); }
    else { _ipj.trocaProj=true; ipjPinta('proj'); setTimeout(()=>{ const f=document.getElementById('ipj-q'); if(f) try{ f.focus(); }catch(x){} },10); } return; }
  if(alvo.hasAttribute('data-ipj-c')){ ipjEscolheCt(alvo.getAttribute('data-ipj-c')); return; }
  if(alvo.hasAttribute('data-ipj-p')){ ipjEscolheProj(alvo.getAttribute('data-ipj-p')); return; }
  if(alvo.hasAttribute('data-ipj-mais')){ _ipj.mais=true; ipjPinta('lista-proj'); return; }
  if(alvo.hasAttribute('data-ipj-reler')){ ipjReler(); return; }
  if(alvo.hasAttribute('data-ipj-abre-ct')){ const [kind,id]=String(alvo.getAttribute('data-ipj-abre-ct')).split(':'); ipjAbreContrato({ kind, id }); return; } });
const IPJ_CAMPOS={ 'ipj-aloc':'aloc', 'ipj-fr-nome':'frNome', 'ipj-fr-vh':'frVh', 'ipj-fr-est':'frEst', 'ipj-fr-termos':'frTermos', 'ipj-al-a':'alA', 'ipj-al-de':'alDe', 'ipj-al-ate':'alAte', 'ipj-al-h':'alH', 'ipj-fr-tipo':'frTipo' };
document.getElementById('modal-body').addEventListener('input',(e)=>{ if(!ipjAberto()) return; const t=e.target; if(!t||!t.id) return;
  if(t.id==='ipj-ct-q'){ _ipj.cq=t.value; ipjPinta('lista-ct'); return; }
  if(t.id==='ipj-q'){ _ipj.q=t.value; ipjPinta('lista-proj'); return; }
  if(t.id==='ipj-aumenta'){ _ipj.campos.aumenta=!!t.checked; ipjPintaAvisos(); return; }
  const k=IPJ_CAMPOS[t.id]; if(!k) return; _ipj.campos[k]=t.value; if(k==='frNome') _ipj.tocado.frNome=true;
  if(t.id==='ipj-aloc'){ const R=ipjAlvoDe(_ipj.alvo); const r=document.getElementById('ipj-aloc-res'); if(R&&r) r.innerHTML=ipjAlocResHTML(R.c); }
  ipjMostraFb(''); ipjPintaAvisos(); });
document.getElementById('modal-body').addEventListener('change',(e)=>{ if(!ipjAberto()) return; const t=e.target; if(!t||!t.id) return;
  if(t.id==='ipj-aumenta'){ _ipj.campos.aumenta=!!t.checked; ipjMostraFb(''); ipjPintaAvisos(); return; }
  if(t.id==='ipj-fr-tipo'){ _ipj.campos.frTipo=t.value; _ipj.tocado.frTipo=true; ipjPinta('p3'); ipjPintaAvisos(); const f=document.getElementById('ipj-fr-tipo'); if(f) try{ f.focus(); }catch(x){} return; }
  if(t.id==='ipj-al-a'){ _ipj.campos.alA=t.value; ipjPintaAvisos(); } });
document.getElementById('modal-body').addEventListener('keydown',(e)=>{ if(e.key!=='Enter'||!ipjAberto()) return; const t=e.target; if(!t||!t.id) return;
  if(t.id==='ipj-ct-q'){ e.preventDefault(); const ls=ipjContratosFiltrados(); if(ls.length===1) ipjEscolheCt(ls[0].kind+':'+ls[0].id); return; }
  if(t.id==='ipj-q'){ e.preventDefault(); const L=ipjProjetos(_ipj.q,_ipj.alvo); const todos=L.sug.concat(L.outros); if(todos.length===1) ipjEscolheProj(todos[0].k); return; }
  if(t.tagName==='INPUT'&&t.type!=='checkbox'&&_ipj.alvo&&_ipj.proj){ e.preventDefault(); ipjConfirma(); } });
document.getElementById('modal-body').addEventListener('toggle',(e)=>{ const d=e.target; if(!ipjAberto()||!d||d.id!=='ipj-al') return; if(_ipj.campos.alAberto!==d.open) _ipj.campos.alAberto=d.open; },true);   // guarda: o redesenho recria o <details> e dispara toggle de novo
