// Jira Insights · 16i · 🗓 ALOCAÇÃO E TIMESHEET DO PARCEIRO (2026-11-29, a pedido do usuário): a grade Projeto × Profissional × Dia,
// previsto × realizado, por ciclo de faturamento — Parceiro → Contrato → Projeto → Profissional → Dia. Prefixo `ptg`.
//
// O QUE É DE QUEM (regras que não mudam):
//   • PREVISTO mora na cfg do contrato (c.equipe[].dias[projeto][dia] = exceção por pessoa; o automático vem dos trechos) e
//     é gravado por salvaCfg() com debounce de 600 ms — UMA gravação por rajada/lote (pcAlocDiaSet/pcAlocLote, 16b).
//   • REALIZADO mora no SERVIDOR (linhas pcr_<contrato>_<AAAA-MM>; GET/POST /api/config?parc=…) — lançamento otimista, a célula fica
//     ◌ até o servidor responder; a recusada volta ao valor anterior com o motivo no title. O Jira é só DICA (▫) e o ⇩ "trazer".
//   • TODA conta passa por pcGradeCalc (16h): a tela só troca o TEXTO das células/totais afetados (data-ptg-*) — nunca renderiza
//     por cima de uma célula em edição, e leitura que chega com edição/escrita em voo não apaga célula suja.
//   • Quem edita o quê (D3): cada pessoa as PRÓPRIAS linhas (previsto e realizado); gestor/negócio/admin todas; recurso de nome
//     livre (rc:*) só gestor — pcGradePodeEditar. Linha que não pode = leitura com 🔒. O servidor confere de novo (403).
//   • Realizado → nota: nada automático (D2). A faixa do ciclo DIZ o que vai para a nota (previsão × apurado) e só o botão
//     "✔ Apurar pelo timesheet" (ptgApurar) grava o realizado do ciclo em c.apur (fonte 'timesheet'), com confirmação.
// Listeners delegados no FIM do arquivo.
const PTG_DOW=['dom','seg','ter','qua','qui','sex','sáb'];
const PTG_ORIGEM={ man:'digitado', lote:'lançado em lote', prev:'copiado do previsto', jira:'trazido do Jira', plan:'da planilha do parceiro' };
const PTG_TTL_MS=45*1000;        // leitura do realizado mais nova que isto não é repetida (a menos que peçam)
const PTG_JIRA_TTL_MS=5*60*1000;
const PTG_PAPEL_R$=['gestor','negocio','diretoria','admin'];
const ptgN=(h)=>{ if(h==null||!isFinite(Number(h))) return ''; return (Math.round(Number(h)*100)/100).toLocaleString('pt-BR',{maximumFractionDigits:2}); };
const ptgSaldoTxt=(h)=>{ const r=Math.round((Number(h)||0)*100)/100; return r===0?'0':(r>0?'+':'−')+ptgN(Math.abs(r)); };
const ptgUtil=(d)=>ehUtil(d)&&!ehFeriado(d);
function ptgSt(){
  if(!estado.parctime) estado.parctime={ cid:'', fid:'todos', ym:'', ver:'pr', fds:false, eu:false, pessoa:'', real:{}, otim:{}, escritaEm:{}, motivo:{}, jira:{}, jiraEm:{}, lido:{}, erro:'',
    carregando:false, edit:null, sel:null, ancora:null, foco:null, drag:null, sup:false, seq:0, cadeia:Promise.resolve(), tSalva:null, prevN:{}, prevLote:null, inicio:null, gravando:0 };
  return estado.parctime; }
// ---------- contexto: parceiro → contrato → ciclo ----------
const ptgParcId=(c)=>{ const p=pcParceiroDe(c); return p?p.id:('n:'+pcNomeNorm(c.consultoria||'')); };
const ptgParcNome=(c)=>{ const p=pcParceiroDe(c); return (p&&p.nome)||c.consultoria||'(sem parceiro)'; };
function ptgContrato(){ const st=ptgSt(); const todos=pcListaR(); if(!todos.length) return null;
  let c=st.cid?todos.find(x=>x.id===st.cid):null;
  if(!c){ c=todos.find(x=>pcFrentes(x).length&&pcStatus(x).k!=='encerrado')||todos.find(x=>pcFrentes(x).length)||todos[0]; st.cid=c.id; st.ym=''; }
  return c; }
// A janela da grade: o CICLO de faturamento do contrato (início/fim próprios) ou, em "minha alocação", o mês civil.
function ptgJanela(){ const st=ptgSt(); const hoje=hojeSP();
  if(st.eu){ const ok=/^\d{4}-\d{2}$/.test(st.ym||''); const ym=ok?st.ym:hoje.slice(0,7); if(!ok) st.ymAuto=true; st.ym=ym; return { ym, ini:ym+'-01', fim:pcUltimoDia(ym), rot:`${labelMesAbbr(ym)} · mês`, eu:true }; }
  const c=ptgContrato(); if(!c) return null; let ym=st.ym;
  if(!/^\d{4}-\d{2}$/.test(ym||'')){ let ref=hoje; if(pcData(c.inicio)&&ref<c.inicio) ref=c.inicio; if(pcData(c.fim)&&!c.semFim&&ref>c.fim) ref=c.fim; ym=pcYmDaData(c,ref); st.ym=ym; st.ymAuto=true; }
  const P=pcPeriodo(c,ym); let fim=P.fim; if(pcDias(P.ini,fim)>123) fim=somaDias(P.ini,123);
  return { ym, ini:P.ini, fim, nota:P.nota, rot:`${labelMesAbbr(ym)} · ${dataBR(P.ini).slice(0,5)} → ${dataBR(fim).slice(0,5)}`, eu:false }; }
function ptgPapeis(){ try{ return papeisDe(); }catch(e){ return ['consultor']; } }
const ptgAcc=()=>String((idApontar()||{}).accountId||'');
function ptgPodeEd(pid){ if(!idApontar()) return false; return pcGradePodeEditar(String(pid),{ accountId:ptgAcc() },ptgPapeis()); }
const ptgVeR$=()=>ptgPapeis().some(p=>PTG_PAPEL_R$.includes(p));
const ptgGestor=()=>ptgPapeis().some(p=>p==='gestor'||p==='admin'||p==='negocio');
function ptgDentro(c,d){ return (!pcData(c.inicio)||d>=c.inicio)&&(!pcData(c.fim)||c.semFim||d<=c.fim); }
// ---------- dados: realizado (servidor) e dica do Jira ----------
function ptgRealBase(cid){ const st=ptgSt(); return st.real[cid]||(st.real[cid]={}); }
function ptgReal(cid){ const st=ptgSt(); const base=st.real[cid]||{}; const ot=st.otim[cid]; if(!ot||!Object.keys(ot).length) return base;
  const m=Object.assign({},base); Object.keys(ot).forEach(k=>{ const v=ot[k]; if(v.h==null) delete m[k]; else m[k]={ h:v.h, o:v.o||'man' }; }); return m; }
function ptgJira(cid){ const st=ptgSt(); return st.jira[cid]||{}; }
// Os blocos da tela: um contrato (com ou sem filtro de projeto) ou, em "minha alocação", um por contrato em que eu tenho projeto.
function ptgBlocos(){ const st=ptgSt(); const hoje=hojeSP(); const acc=ptgAcc(); const jan=ptgJanela(); if(!jan) return [];
  if(st.eu){ if(!acc) return []; const porC=new Map();
    pcMinhasAlocacoes(acc).forEach(x=>{ const e=porC.get(x.c.id)||{ c:x.c, fids:[] }; if(!e.fids.includes(x.f.id)) e.fids.push(x.f.id); porC.set(x.c.id,e); });
    return [...porC.values()].map(e=>({ c:e.c, eu:true, G:pcGradeCalc(e.c,{ de:jan.ini, ate:jan.fim, frentes:e.fids, pids:[acc], eu:acc, hoje },ptgReal(e.c.id),ptgJira(e.c.id)) })); }
  const c=ptgContrato(); if(!c) return []; const fr=(st.fid&&st.fid!=='todos'&&pcFrente(c,st.fid))?[st.fid]:undefined;
  return [{ c, eu:false, G:pcGradeCalc(c,{ de:jan.ini, ate:jan.fim, frentes:fr, eu:acc, hoje },ptgReal(c.id),ptgJira(c.id)) }]; }
function ptgLinhaDe(blocos,cid,fid,pid){ for(const b of blocos){ if(b.c.id!==cid) continue; const L=b.G.linhas.find(x=>x.fid===fid&&x.pid===pid); if(L) return L; } return null; }
// Mescla o que o servidor devolveu: célula escrita DEPOIS de a leitura começar (ou ainda otimista) nunca é sobrescrita por leitura velha.
function ptgMescla(cid, cel, t0, janela){ const st=ptgSt(); const base=ptgRealBase(cid); const ot=st.otim[cid]||{};
  if(janela){ Object.keys(base).forEach(k=>{ const d=k.split('|')[2]; if(d>=janela.ini&&d<=janela.fim&&!(k in cel)&&!(k in ot)&&!((st.escritaEm[cid+'|'+k]||0)>=t0)) delete base[k]; }); }
  Object.keys(cel||{}).forEach(k=>{ if(k in ot) return; if((st.escritaEm[cid+'|'+k]||0)>=t0) return; if(cel[k]==null) delete base[k]; else base[k]=cel[k]; }); }
async function ptgCarrega(forca){
  const st=ptgSt(); const id=idApontar(); const jan=ptgJanela(); if(!id||!jan){ st.carregando=false; ptgStatus(); return; }
  const blocosCids=st.eu?null:[(ptgContrato()||{}).id].filter(Boolean); const seq=++st.seq; const t0=Date.now();
  const chave=st.eu?`eu|${jan.ini}|${jan.fim}`:`${blocosCids[0]}|${jan.ini}|${jan.fim}`;
  const fresco=!forca&&st.lido[chave]&&(t0-st.lido[chave])<PTG_TTL_MS;
  if(!fresco){
    st.carregando=true; st.erro=''; ptgStatus();
    try{
      if(st.eu){
        const r=await fetch('/api/config?parc=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify({ acao:'meus', de:jan.ini, ate:jan.fim }) }); const j=await r.json().catch(()=>null);
        if(seq!==st.seq||estado.vista!=='parctime') return;
        if(!r.ok||!j||!j.ok) throw new Error((j&&j.erro)||'Não consegui ler as suas horas.');
        const porC={}; Object.keys(j.cel||{}).forEach(k=>{ const i=k.indexOf('|'); const cid=k.slice(0,i); (porC[cid]=porC[cid]||{})[k.slice(i+1)]=j.cel[k]; });
        const cids=new Set(Object.keys(porC)); pcMinhasAlocacoes(ptgAcc()).forEach(x=>cids.add(x.c.id));
        cids.forEach(cid=>ptgMescla(cid,porC[cid]||{},t0,jan)); st.lido[chave]=t0;
      }else{
        const cid=blocosCids[0]; const r=await fetch(`/api/config?parc=real&contrato=${encodeURIComponent(cid)}&de=${jan.ini}&ate=${jan.fim}`,{ headers:mpHeaders() }); const j=await r.json().catch(()=>null);
        if(seq!==st.seq||estado.vista!=='parctime') return;
        if(!r.ok||!j||!j.ok) throw new Error((j&&j.erro)||'Não consegui ler o realizado.');
        ptgMescla(cid,j.cel||{},t0,jan); st.lido[chave]=t0;
      }
    }catch(e){ if(seq===st.seq){ st.erro=String(e&&e.message||e).slice(0,160); } }
    if(seq!==st.seq||estado.vista!=='parctime') return;
    st.carregando=false; st.lidoEm=new Date(); ptgAtualiza(); ptgStatus();
  }
  ptgCarregaJira(jan);
}
// A dica ▫ (worklogs do projeto no Jira): uma leitura por janela, só para quem aparece na grade; falha é silenciosa.
async function ptgCarregaJira(jan){
  const st=ptgSt(); if(st.ver==='p') return; const chave=`${jan.ini}|${jan.fim}`; const agora=Date.now();
  if(st.jiraEm[chave]&&agora-st.jiraEm[chave]<PTG_JIRA_TTL_MS) return; if(st.jiraBusy===chave) return; st.jiraBusy=chave; const seq=st.seq;
  try{
    const r=await fetch(`/api/tempo?desde=${jan.ini}&ate=${jan.fim}`); const j=await r.json().catch(()=>null);
    if(!j||!Array.isArray(j.worklogs)) return;
    st.jiraEm[chave]=Date.now(); const acc=ptgAcc();
    // projeto do Jira (chave) → frentes do contrato
    const alvo=[]; (st.eu?[...new Set(pcMinhasAlocacoes(acc).map(x=>x.c))]:[ptgContrato()].filter(Boolean)).forEach(c=>pcFrentes(c).forEach(f=>{ if(f.proj) alvo.push({ cid:c.id, fid:f.id, proj:String(f.proj).toUpperCase(), regra:(typeof pcPreRegra==='function'&&typeof pcPreDonoDe==='function')?pcPreRegra(f).ativa:false }); }));
    const novo={}; alvo.forEach(x=>{ novo[x.cid]=novo[x.cid]||{}; });
    // Frente AMS com regra de reconhecimento ativa (R108): a dica ▫ só conta os chamados que a regra atribui a ela (pcPreDonoDe = a classificação ÚNICA);
    // frente sem regra segue o projeto inteiro, como sempre.
    const donos={}; const donoDe=(proj)=>donos[proj]||(donos[proj]=pcPreDonoDe(j,proj,{ ini:jan.ini, fim:jan.fim, sempre:new Set(alvo.map(x=>x.fid)) }));
    j.worklogs.forEach(w=>{ const d=String(w.d||'').slice(0,10); if(d<jan.ini||d>jan.fim) return; const pk=String(w.p||'').toUpperCase(); if(st.eu&&w.a!==acc) return;
      alvo.forEach(x=>{ if(x.proj!==pk) return; if(x.regra){ const dn=donoDe(pk)[w.pk||w.k]; if(!(dn&&dn.f&&dn.f.id===x.fid&&dn.c&&dn.c.id===x.cid)) return; }
        const k=`${x.fid}|${w.a}|${d}`; novo[x.cid][k]=(novo[x.cid][k]||0)+(Number(w.s)||0)/3600; }); });
    Object.keys(novo).forEach(cid=>{ const m=st.jira[cid]||(st.jira[cid]={}); Object.keys(m).forEach(k=>{ const d=k.split('|')[2]; if(d>=jan.ini&&d<=jan.fim) delete m[k]; }); Object.assign(m,novo[cid]); });
    if(estado.vista==='parctime') ptgAtualiza();
  }catch(e){} finally{ if(st.jiraBusy===chave) st.jiraBusy=''; void seq; } }
// ---------- desenho ----------
function renderParcTime(){
  const st=ptgSt(); const jaTela=!!document.getElementById('ptg');
  if(jaTela&&st.edit){ const i=document.querySelector('#ptg input[data-ptg-in]'); if(i&&document.activeElement===i){ ptgAtualiza(); return; } st.edit=null; }   // nunca redesenha com célula em edição (foco no editor)
  if(!jaTela){ st.edit=null; st.sel=null; st.drag=null; }
  ptgPinta(); ptgCarrega(false); }
function ptgPinta(){
  const cont=document.getElementById('conteudo'); const st=ptgSt(); let root=document.getElementById('ptg');
  const foco=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('[data-ptg-c]'); const focoK=foco?[foco.dataset.ptgC,foco.dataset.cid,foco.dataset.f,foco.dataset.p,foco.dataset.d]:null;
  const sc=root&&root.querySelector('.ptg-scroll'); const sl=sc?sc.scrollLeft:0, stp=sc?sc.scrollTop:0;
  const blocos=ptgBlocos(); const html=ptgHTML(blocos);
  if(!root){ cont.innerHTML='<div class="ptg-tela" id="ptg"></div>'; root=document.getElementById('ptg'); }
  root.innerHTML=html; root.dataset.sig=ptgAssinatura(blocos); st.sel=null; st.edit=null;
  const sc2=root.querySelector('.ptg-scroll'); if(sc2){ sc2.scrollLeft=sl; sc2.scrollTop=stp; }
  ptgAtualiza(true); ptgRoving(focoK);
  if(!st.rolouHoje){ st.rolouHoje=true; ptgRolaHoje(true); }
}
function ptgRolaHoje(suave){ const th=document.querySelector('#ptg .ptg-tab th.ptg-hoje'); const sc=document.querySelector('#ptg .ptg-scroll'); if(!th||!sc||th.offsetParent===null) return;
  const x=th.offsetLeft-Math.max(0,(sc.clientWidth-th.offsetWidth)/2); try{ sc.scrollTo({ left:Math.max(0,x), behavior:suave?'auto':'smooth' }); }catch(e){ sc.scrollLeft=Math.max(0,x); } }
function ptgAssinatura(blocos){ const st=ptgSt(); return [st.ver,st.fds?1:0,st.eu?1:0,st.fid,st.pessoa,ptgIdentKey(),blocos.map(b=>b.c.id+':'+b.G.dias.length+':'+b.G.dias[0]?.d+':'+b.G.frentes.map(f=>f.id+(Object.keys(b.G.ajuste[f.id]||{}).length?'+':'')).join(',')+':'+b.G.linhas.map(L=>L.fid+'|'+L.pid).join(',')).join(';')].join('#'); }
const ptgIdentKey=()=>ptgAcc()+'|'+ptgPapeis().join(',');
// cabeçalho + grade + faixa + lote
function ptgHTML(blocos){
  const st=ptgSt(); const todos=pcListaR(); const hoje=hojeSP(); const id=idApontar(); const jan=ptgJanela();
  if(!todos.length) return `<div class="card full ptg-cab"><h2>🗓 Alocação e timesheet <span>previsto × realizado por projeto, profissional e dia</span></h2><div class="muted">Ainda não há contratos de parceria. Cadastre o primeiro em <button class="btn" data-goto="parcerias">🤝 Parceiros</button> — depois volte aqui para alocar e lançar as horas dia a dia.</div></div>`;
  const c=st.eu?null:ptgContrato();
  // parceiro / contrato
  const parcs=new Map(); todos.forEach(x=>{ const k=ptgParcId(x); const e=parcs.get(k)||{ id:k, nome:ptgParcNome(x), n:0 }; e.n++; parcs.set(k,e); });
  const parcAtual=c?ptgParcId(c):''; const doParc=todos.filter(x=>ptgParcId(x)===parcAtual);
  const optParc=[...parcs.values()].map(p=>`<option value="${escA(p.id)}"${p.id===parcAtual?' selected':''}>${esc(p.nome)}${p.n>1?` (${p.n})`:''}</option>`).join('');
  const optCtr=doParc.map(x=>{ const s=pcStatus(x); return `<option value="${escA(x.id)}"${c&&x.id===c.id?' selected':''}>${esc(pcCod(x)||'')} ${esc(x.consultoria||'(sem nome)')} · ${esc(s.k==='vigente'?'vigente':s.rot)}${pcFrentes(x).length?'':' · sem projetos'}</option>`; }).join('');
  const chips=(!st.eu&&c)?[['todos','Todos os projetos']].concat(pcGradeFrentes(c).map(f=>[f.id,pcFrNome(f)])).map(([fid,nome])=>`<button type="button" class="chip" data-ptg-f="${escA(fid)}" aria-pressed="${(st.fid||'todos')===fid}">${esc(nome)}</button>`).join(''):'';
  const aviso=!id?`<div class="ptg-aviso" role="status">🔒 Para <b>lançar</b> horas, identifique-se (e-mail + token do Jira ou Microsoft). Sem isso você só vê o previsto. <button class="btn primario" data-ptg-id="1">Identificar-me</button> <button class="btn" data-goto="apontar">⏱ Apontar</button></div>`:'';
  const ciclo=jan?`<div class="ptg-ciclo"><button type="button" class="btn rt-step" data-ptg-ciclo="-1" aria-label="${st.eu?'mês anterior':'ciclo anterior'}">◀</button><span id="ptg-ciclo" class="ptg-ciclo-t" data-ym="${escA(jan.ym)}">${esc(jan.rot)}</span><button type="button" class="btn rt-step" data-ptg-ciclo="1" aria-label="${st.eu?'próximo mês':'próximo ciclo'}">▶</button><button type="button" class="btn" data-ptg-hoje="1">hoje</button></div>`:'';
  const cab=`<div class="card full ptg-cab"><h2>🗓 Alocação e timesheet <span>${st.eu?'as minhas horas em projetos de parceiro, dia a dia':'previsto × realizado por projeto, profissional e dia — a edição atualiza os totais na hora'}</span></h2>
    <div class="ptg-ctl">${st.eu?`<span class="badge ptg-eu-b">🙋 Minha alocação</span><button type="button" class="btn" data-ptg-eu="0">↩ Ver por contrato</button>`
      :`<label>Parceiro <select id="ptg-parc">${optParc}</select></label><label>Contrato <select id="ptg-ctr">${optCtr}</select></label><button type="button" class="btn" data-ptg-eu="1" title="Só as suas linhas, em todos os contratos">🙋 Minha alocação</button>`}
      ${ciclo}</div>
    ${chips?`<div class="ptg-chips" role="group" aria-label="Projeto">${chips}</div>`:''}
    <div class="ptg-ctl2"><span class="seg ptg-ver" role="group" aria-label="O que mostrar">${[['pr','Previsto + realizado'],['p','Só previsto'],['r','Só realizado']].map(([v,r])=>`<button type="button" data-ptg-ver="${v}" aria-pressed="${st.ver===v}">${r}</button>`).join('')}</span>
      <label class="check"><input type="checkbox" id="ptg-fds"${st.fds?' checked':''}> fins de semana e feriados</label><span class="spacer"></span><span id="ptg-status" class="muted small" aria-live="polite"></span>${(!st.eu&&c&&typeof ptoBotaoHTML==='function')?ptoBotaoHTML(c,ptgReal(c.id)):''}<button type="button" class="btn" data-ptg-recarrega="1" title="Ler de novo o realizado do servidor">↻</button></div>
    <div id="ptg-erro" class="erro" role="alert" hidden></div>${aviso}</div>`;
  if(!jan||(!st.eu&&c&&!pcFrentes(c).length)) return cab+`<div class="card full"><div class="muted">${st.eu?'Você ainda não está alocado em nenhum projeto de parceiro. Quem cadastra a alocação é o gestor, em <button class="btn" data-goto="parcerias">🤝 Parceiros</button> › projeto › ＋ Alocar profissional.':'Este contrato ainda não tem <b>projetos</b>. Cadastre-os (e aloque os profissionais) em <button class="btn" data-goto="parcerias">🤝 Parceiros</button> — a grade nasce sozinha.'}</div></div>`;
  if(st.eu&&!blocos.length) return cab+`<div class="card full"><div class="muted">${id?'Você ainda não está alocado em nenhum projeto de parceiro. Quem cadastra a alocação é o gestor, em <button class="btn" data-goto="parcerias">🤝 Parceiros</button> › projeto › ＋ Alocar profissional.':'Identifique-se para ver a sua alocação.'}</div></div>`;
  return cab+`<div class="card full ptg-grade-c"><div class="ptg-scroll" tabindex="-1">${ptgTabelaHTML(blocos,jan)}</div>${ptgListaHTML(blocos,jan)}
      <div id="ptg-faixa" class="ptg-faixa" role="status"></div>${ptgLoteHTML(blocos,jan)}</div>`; }
function ptgNomeLinhaHTML(b,L){ const pode=ptgPodeEd(L.pid); const tr=L.trechos.slice(0,2).map(t=>pcRegraRot(t)).join(' · ')+(L.trechos.length>2?` · +${L.trechos.length-2}`:'');
  return `<b>${esc(L.nome)}</b>${L.eu?' <span class="badge">você</span>':''}${pode?'':' <span class="ptg-cad" title="Só leitura: você edita as suas linhas; gestor edita todas">🔒</span>'}${L.orfa?' '+((typeof ptoSeloHTML==='function')?ptoSeloHTML(b.c.id,L):'<span class="badge ms-b-atra" title="Há horas lançadas, mas a pessoa não está alocada neste projeto">fora da equipe</span>'):''}<br><span class="muted small">${esc(tr||'sem trecho')}</span>`; }
function ptgTabelaHTML(blocos,jan){
  const st=ptgSt(); const hoje=hojeSP(); const dias=blocos.length?blocos[0].G.dias:[]; const ver=st.ver; const P=ver!=='r', R=ver!=='p', J=ver!=='p';
  const nu=new Set(); blocos.forEach(b=>b.G.linhas.forEach(L=>dias.forEach(x=>{ if(x.util) return; const q=L.cel[x.d]; if(q&&(q.r!=null||q.pMan!=null||q.p>0)) nu.add(x.d); })));
  const dcls=(x)=>`${x.util?'':' ptg-nu'}${nu.has(x.d)?' ptg-tem':''}${x.fora?' ptg-fora':''}${x.d===hoje?' ptg-hoje':''}`;
  const th=dias.map(x=>`<th class="ptg-dia${dcls(x)}" data-ptg-dh="${x.d}" scope="col"><span class="ptg-ds">${PTG_DOW[diaSemana(x.d)]}</span><span class="ptg-dn">${x.d.slice(8,10)}/${x.d.slice(5,7)}</span></th>`).join('');
  const vazios=(n)=>'<td class="ptg-tt"></td>'.repeat(n);
  let corpo='';
  const cel=(t,b,L,x)=>`<td class="ptg-c ptg-t${t}${dcls(x)}" data-ptg-c="${t}" data-cid="${escA(b.c.id)}" data-f="${escA(L.fid)}" data-p="${escA(L.pid)}" data-d="${x.d}" tabindex="-1" role="gridcell"></td>`;
  blocos.forEach(b=>{ const G=b.G;
    G.frentes.forEach(f=>{ const k=b.c.id+'|'+f.id; const linhas=G.linhas.filter(L=>L.fid===f.id); const aj=G.ajuste[f.id]||{}; const temAj=!b.eu&&Object.keys(aj).length>0;
      corpo+=`<tr class="ptg-prj"><th class="ptg-nome" colspan="2">${b.eu?`<span class="muted small">${esc(pcCod(b.c)||'')} ${esc(b.c.consultoria||'')}</span> · `:''}<b>${esc(pcFrNome(f))}</b> <span class="badge">${pcFrTipo(f)==='ams'?'AMS':'alocação'}</span></th><td colspan="${dias.length}" class="ptg-prj-fill"></td>
        <td class="ptg-tt ptg-tot" data-ptg-t="fp:${escA(k)}"></td><td class="ptg-tt ptg-tot" data-ptg-t="fr:${escA(k)}"></td><td class="ptg-tt ptg-tot" data-ptg-t="fs:${escA(k)}"></td></tr>`;
      linhas.forEach(L=>{ const lk=`${b.c.id}|${L.fid}|${L.pid}`; const span=(P?1:0)+(R?1:0)+(J?1:0);
        const nome=`<th class="ptg-nome" rowspan="${span}" scope="row">${ptgNomeLinhaHTML(b,L)}</th>`; let nomeFeito=false;
        const tipo=(rot)=>{ const h=nomeFeito?'':nome; nomeFeito=true; return `${h}<th class="ptg-tp" scope="row">${rot}</th>`; };
        if(P) corpo+=`<tr class="ptg-r ptg-rp" data-ptg-l="${escA(lk)}">${tipo('P')}${dias.map(x=>cel('P',b,L,x)).join('')}<td class="ptg-tt ptg-tot" data-ptg-t="lp:${escA(lk)}"></td>${vazios(2)}</tr>`;
        if(R) corpo+=`<tr class="ptg-r ptg-rr" data-ptg-l="${escA(lk)}">${tipo('R')}${dias.map(x=>cel('R',b,L,x)).join('')}${vazios(1)}<td class="ptg-tt ptg-tot" data-ptg-t="lr:${escA(lk)}"></td><td class="ptg-tt ptg-tot" data-ptg-t="ls:${escA(lk)}"></td></tr>`;
        if(J) corpo+=`<tr class="ptg-r ptg-rj" data-ptg-l="${escA(lk)}">${tipo('<span title="Horas dos worklogs do projeto no Jira — só uma dica, não soma">▫</span>')}${dias.map(x=>cel('J',b,L,x)).join('')}<td class="ptg-tt ptg-tot muted small" colspan="3" data-ptg-t="lj:${escA(lk)}"></td></tr>`; });
      if(temAj) corpo+=`<tr class="ptg-r ptg-raj"><th class="ptg-nome" scope="row"><b>✎ ajuste do projeto</b><br><span class="muted small">sem profissional (📆 previsão diária antiga / estimativa AMS)</span></th><th class="ptg-tp">P</th>${dias.map(x=>`<td class="ptg-c ptg-taj${dcls(x)}" data-ptg-t="aj:${escA(k)}|${x.d}"></td>`).join('')}<td class="ptg-tt ptg-tot" data-ptg-t="ajt:${escA(k)}"></td>${vazios(2)}</tr>`;
      if(!linhas.length&&!temAj) corpo+=`<tr class="ptg-r"><td class="ptg-vazio muted small" colspan="${dias.length+5}">Nenhum profissional alocado neste projeto${ptgGestor()&&!b.eu?' — use ＋ Alocar profissional abaixo':''}.</td></tr>`;
      if(ptgGestor()&&!b.eu) corpo+=`<tr class="ptg-r ptg-aloc"><td colspan="${dias.length+5}"><button type="button" class="btn" data-ptg-aloca="${escA(f.id)}">＋ Alocar profissional neste projeto</button></td></tr>`;
    }); });
  const tot=`<tr class="ptg-r ptg-total ptg-rp"><th class="ptg-nome" rowspan="${(P?1:0)+(R?1:0)}" scope="row"><b>Total do dia</b></th>${P?`<th class="ptg-tp">P</th>${dias.map(x=>`<td class="ptg-c ptg-ttd${dcls(x)}" data-ptg-t="dp:${x.d}"></td>`).join('')}<td class="ptg-tt ptg-tot" data-ptg-t="tp"></td>${vazios(2)}</tr>`:''}`
    +(R?`${P?'<tr class="ptg-r ptg-total ptg-rr">':''}${P?'':'<th class="ptg-tp">R</th>'}${P?'<th class="ptg-tp">R</th>':''}${dias.map(x=>`<td class="ptg-c ptg-ttd${dcls(x)}" data-ptg-t="dr:${x.d}"></td>`).join('')}${vazios(1)}<td class="ptg-tt ptg-tot" data-ptg-t="tr"></td><td class="ptg-tt ptg-tot" data-ptg-t="ts"></td></tr>`:'');
  return `<table class="ptg-tab${st.fds?'':' ptg-nofds'}" id="ptg-tab" role="grid" aria-label="Previsto e realizado por profissional e dia"><thead><tr><th class="ptg-nome ptg-h0" scope="col">Projeto / profissional</th><th class="ptg-tp ptg-h1" scope="col"></th>${th}<th class="ptg-tt" scope="col">PREV</th><th class="ptg-tt" scope="col">REAL</th><th class="ptg-tt" scope="col">SALDO</th></tr></thead><tbody>${corpo}${tot}</tbody></table>`; }
// Celular: visão por PESSOA em lista de dias (um cartão por dia) — a tabela fica escondida por CSS (≤ 760 px)
function ptgListaHTML(blocos,jan){
  const st=ptgSt(); const hoje=hojeSP(); const dias=blocos.length?blocos[0].G.dias:[]; const acc=ptgAcc();
  const pessoas=[]; blocos.forEach(b=>b.G.linhas.forEach(L=>{ if(!pessoas.some(p=>p.pid===L.pid)) pessoas.push({ pid:L.pid, nome:L.nome }); }));
  if(!pessoas.length) return '<div class="ptg-lista" id="ptg-lista"></div>';
  let sel=st.pessoa; if(!pessoas.some(p=>p.pid===sel)){ sel=(pessoas.find(p=>p.pid===acc)||pessoas[0]).pid; st.pessoa=sel; }
  const linhas=[]; blocos.forEach(b=>b.G.frentes.forEach(f=>{ const L=b.G.linhas.find(x=>x.fid===f.id&&x.pid===sel); if(L) linhas.push({ b, f, L }); }));
  const nu=(d)=>linhas.some(({L})=>{ const q=L.cel[d]; return q&&(q.r!=null||q.pMan!=null||q.p>0); });
  const cards=dias.map(x=>{ const util=x.util; const linhasDia=linhas.map(({b,f,L})=>`<div class="ptg-m-l"><span class="ptg-m-prj">${esc(pcFrCurto(f))}</span>
      <label>P <input type="text" inputmode="decimal" autocomplete="off" data-ptg-m="P" data-cid="${escA(b.c.id)}" data-f="${escA(L.fid)}" data-p="${escA(L.pid)}" data-d="${x.d}" aria-label="Previsto ${PTG_DOW[diaSemana(x.d)]} ${x.d.slice(8,10)}/${x.d.slice(5,7)} ${escA(pcFrCurto(f))}"></label>
      <label>R <input type="text" inputmode="decimal" autocomplete="off" data-ptg-m="R" data-cid="${escA(b.c.id)}" data-f="${escA(L.fid)}" data-p="${escA(L.pid)}" data-d="${x.d}" aria-label="Realizado ${PTG_DOW[diaSemana(x.d)]} ${x.d.slice(8,10)}/${x.d.slice(5,7)} ${escA(pcFrCurto(f))}"></label>
      <span class="ptg-m-j muted small" data-ptg-mj data-cid="${escA(b.c.id)}" data-f="${escA(L.fid)}" data-p="${escA(L.pid)}" data-d="${x.d}"></span></div>`).join('');
    return `<div class="ptg-m-dia${x.d===hoje?' ptg-hoje':''}${util?'':' ptg-nu'}${nu(x.d)?' ptg-tem':''}${x.fora?' ptg-fora':''}" data-ptg-md="${x.d}"><div class="ptg-m-h"><b>${PTG_DOW[diaSemana(x.d)]} ${x.d.slice(8,10)}/${x.d.slice(5,7)}</b>${x.d===hoje?' <span class="badge">hoje</span>':''}${x.fora?' <span class="muted small">fora da vigência</span>':''}</div>${linhasDia}</div>`; }).join('');
  return `<div class="ptg-lista${st.fds?'':' ptg-nofds'}" id="ptg-lista"><div class="ptg-m-pes"><label>Profissional <select id="ptg-pessoa">${pessoas.map(p=>`<option value="${escA(p.pid)}"${p.pid===sel?' selected':''}>${esc(p.nome)}</option>`).join('')}</select></label></div>${cards}
    <div class="ptg-m-tot" role="status">Previsto <b data-ptg-t="mp"></b>h · Realizado <b data-ptg-t="mr"></b>h · Saldo <b data-ptg-t="ms"></b>h</div></div>`; }
// barra do lote + formulário "por datas" (o caminho do teclado e do celular)
function ptgLoteHTML(blocos,jan){
  const st=ptgSt(); const hoje=hojeSP(); const opts=[]; blocos.forEach(b=>b.G.frentes.forEach(f=>b.G.linhas.filter(L=>L.fid===f.id).forEach(L=>{ if(ptgPodeEd(L.pid)) opts.push(`<option value="${escA(b.c.id+'|'+f.id+'|'+L.pid)}">${esc(L.nome)} · ${esc(pcFrCurto(f))}</option>`); })));
  const de=(hoje>=jan.ini&&hoje<=jan.fim)?hoje:jan.ini;
  return `<div id="ptg-lote" class="ptg-lote" hidden><span id="ptg-sel-res" class="ptg-sel-res"></span>
      <label>h/dia <input id="ptg-lt-h" type="text" inputmode="decimal" autocomplete="off" size="4" placeholder="8"></label>
      <label class="check"><input type="checkbox" id="ptg-lt-ut" checked> só dias úteis</label>
      <button type="button" class="btn primario" data-ptg-lt="aplicar">Aplicar</button><button type="button" class="btn" data-ptg-lt="zerar">Zerar</button>
      <button type="button" class="btn" data-ptg-lt="auto" id="ptg-lt-auto">↺ automático</button><button type="button" class="btn" data-ptg-lt="p2r" title="Copia o previsto para o realizado nos dias até hoje">Copiar P→R</button>
      <button type="button" class="btn" data-ptg-lt="jira" title="Traz as horas dos worklogs do projeto no Jira para o realizado">⇩ Trazer do Jira</button><button type="button" class="btn" data-ptg-lt="fim" aria-label="Limpar a seleção">✕</button></div>
    <details class="ptg-datas" open><summary>✎ Aplicar por datas <span class="muted small">(teclado e celular: sem arrastar)</span></summary>
      <div class="ptg-lf"><label>Profissional <select id="ptg-lf-p">${opts.join('')||'<option value="">— ninguém que você possa editar —</option>'}</select></label>
      <label>O quê <select id="ptg-lf-t"><option value="P">Previsto</option><option value="R">Realizado</option><option value="C">Copiar previsto → realizado</option><option value="J">Trazer do Jira → realizado</option></select></label>
      <label>de <input type="date" id="ptg-lf-de" value="${de}"></label><label>até <input type="date" id="ptg-lf-ate" value="${jan.fim}"></label>
      <label>h/dia <input type="text" id="ptg-lf-h" inputmode="decimal" autocomplete="off" size="4" placeholder="8"></label>
      <label class="check"><input type="checkbox" id="ptg-lf-ut" checked> só dias úteis</label><button type="button" class="btn primario" id="ptg-lf-ok">Aplicar ao período</button></div><div id="ptg-lf-fb" class="muted small" role="status"></div></details>`; }
// ---------- atualização por texto (nunca renderiza por cima de uma edição) ----------
function ptgCelRo(L,q,t){ if(t==='J') return true; if(!ptgPodeEd(L.pid)) return true; if(q.flags.includes('fora')) return true; if(t==='R'&&q.flags.includes('futuro')) return true; return false; }
function ptgPintaCel(el,L,q,t,cid){
  const st=ptgSt(); const k=ptgKeyCel(L.fid,L.pid,q?'':'' ,el.dataset.d); const chave=`${L.fid}|${L.pid}|${el.dataset.d}`; const ot=(st.otim[cid]||{})[chave]; const mot=st.motivo[cid+'|'+chave];
  const ro=ptgCelRo(L,q,t); void k;
  el.classList.toggle('ptg-ro',ro); if(t!=='J'){ el.setAttribute('aria-readonly',ro?'true':'false'); }
  el.classList.toggle('ptg-pend',!!ot); el.classList.toggle('ptg-err',!!mot);
  if(el.classList.contains('ptg-edita')) return;
  let txt='', tit='';
  if(t==='P'){ txt=(q.pMan!=null||q.p>0)?ptgN(q.p):'·'; el.classList.toggle('ptg-exc',q.pMan!=null); el.dataset.v=String(q.p);
    tit=q.pMan!=null?`Previsto digitado: ${ptgN(q.p)}h (automático do trecho: ${ptgN(q.pAuto)}h) — Delete volta ao automático`:(q.pAuto>0?'Previsto automático do trecho de alocação — digite para criar uma exceção neste dia':''); }
  else if(t==='R'){ txt=q.r!=null?ptgN(q.r):'·'; el.dataset.v=q.r!=null?String(q.r):''; el.classList.toggle('ptg-sem',q.flags.includes('semLanc')); el.classList.toggle('ptg-div',q.flags.includes('divergeJira')); el.classList.toggle('ptg-fut',q.flags.includes('futuro'));
    tit=q.r!=null?`Realizado ${ptgN(q.r)}h${q.o?' · '+(PTG_ORIGEM[q.o]||q.o):''}`:(q.flags.includes('semLanc')?'Dia útil sem lançamento (previsto '+ptgN(q.p)+'h)':''); }
  else { txt=(q.j!=null&&q.j>0)?ptgN(q.j):''; el.dataset.v=q.j!=null?String(q.j):''; tit=q.j!=null?`Jira: ${ptgN(q.j)}h neste projeto (dica — não soma)`:''; }
  if(ot&&ot.pend) tit='Gravando…'; if(mot) tit='Recusado: '+mot; if(ro&&!mot&&t!=='J'&&!ptgPodeEd(L.pid)) tit='🔒 Só leitura — você edita as suas linhas'; if(ro&&!mot&&q.flags.includes('fora')) tit='Fora da vigência do contrato';
  if(el.textContent!==txt) el.textContent=txt; if(el.title!==tit){ if(tit) el.title=tit; else el.removeAttribute('title'); } }
const ptgKeyCel=(f,p,x,d)=>`${f}|${p}|${d}`;
function ptgAtualiza(forcaSemSig){
  const root=document.getElementById('ptg'); if(!root) return; const st=ptgSt(); const blocos=ptgBlocos(); const hoje=hojeSP();
  const sig=ptgAssinatura(blocos);
  if(!forcaSemSig&&sig!==root.dataset.sig){ if(st.edit){ st.sigPend=true; } else { ptgPinta(); return; } }
  const idx=new Map(); blocos.forEach(b=>b.G.linhas.forEach(L=>idx.set(`${b.c.id}|${L.fid}|${L.pid}`,L)));
  root.querySelectorAll('[data-ptg-c]').forEach(el=>{ const L=idx.get(`${el.dataset.cid}|${el.dataset.f}|${el.dataset.p}`); if(!L) return; const q=L.cel[el.dataset.d]; if(!q) return; ptgPintaCel(el,L,q,el.dataset.ptgC,el.dataset.cid); });
  // fim de semana/feriado com horas fica à vista: o realizado chega do servidor DEPOIS do 1º desenho, e uma coluna escondida com horas
  // deixava o total da linha sem bater com os dias visíveis (ex.: 4,5h num sábado somadas em REAL, coluna do sábado oculta)
  { const tem=new Set(); blocos.forEach(b=>b.G.linhas.forEach(L=>Object.keys(L.cel).forEach(d=>{ const q=L.cel[d]; if(q&&q.flags&&q.flags.includes('naoUtil')&&(q.r!=null||q.pMan!=null||q.p>0)) tem.add(d); })));
    root.querySelectorAll('.ptg-nu').forEach(el=>{ const t=el.dataset.ptgT||''; const d=el.dataset.ptgDh||el.dataset.d||el.dataset.ptgMd||(t.match(/\d{4}-\d{2}-\d{2}$/)||[''])[0]; if(d) el.classList.toggle('ptg-tem',tem.has(d)); }); }
  // textos de totais
  const T=new Map();
  blocos.forEach(b=>{ const G=b.G; const cid=b.c.id;
    G.linhas.forEach(L=>{ const lk=`${cid}|${L.fid}|${L.pid}`; let j=0; Object.keys(L.cel).forEach(d=>{ const q=L.cel[d]; if(q.j!=null) j+=q.j; });
      T.set('lp:'+lk,ptgN(L.totP)); T.set('lr:'+lk,ptgN(L.totR)); T.set('ls:'+lk,ptgSaldoTxt(L.saldo)); T.set('lj:'+lk,j>0?`Jira: ${ptgN(j)}h`:''); });
    G.frentes.forEach(f=>{ const k=cid+'|'+f.id; let p=0,r=0,s=0; if(b.eu){ G.linhas.filter(L=>L.fid===f.id).forEach(L=>{ p+=L.totP; r+=L.totR; s+=L.saldo; }); } else { const x=G.porFrente[f.id]||{ p:0,r:0,saldo:0 }; p=x.p; r=x.r; s=x.saldo; }
      T.set('fp:'+k,ptgN(p)); T.set('fr:'+k,ptgN(r)); T.set('fs:'+k,ptgSaldoTxt(s));
      const aj=G.ajuste[f.id]||{}; let ajt=0; Object.keys(aj).forEach(d=>{ T.set(`aj:${k}|${d}`,ptgN(aj[d])); ajt+=aj[d]; }); T.set('ajt:'+k,ptgN(ajt)); }); });
  const dias=blocos.length?blocos[0].G.dias:[]; let tp=0,tr=0,ts=0;
  dias.forEach(x=>{ let p=0,r=0; blocos.forEach(b=>{ if(b.eu){ b.G.linhas.forEach(L=>{ const q=L.cel[x.d]; if(q){ p+=q.p; if(q.r!=null) r+=q.r; } }); } else { const v=b.G.porDia[x.d]; if(v){ p+=v.p; r+=v.r; } } }); T.set('dp:'+x.d,p?ptgN(p):'·'); T.set('dr:'+x.d,r?ptgN(r):'·'); tp+=p; tr+=r; });
  blocos.forEach(b=>{ ts+=b.eu?b.G.linhas.reduce((s,L)=>s+L.saldo,0):b.G.tot.saldo; });
  T.set('tp',ptgN(tp)); T.set('tr',ptgN(tr)); T.set('ts',ptgSaldoTxt(ts));
  // visão do celular: totais da pessoa escolhida
  const pes=st.pessoa; let mp=0,mr=0,ms=0; blocos.forEach(b=>b.G.linhas.forEach(L=>{ if(L.pid===pes){ mp+=L.totP; mr+=L.totR; ms+=L.saldo; } })); T.set('mp',ptgN(mp)); T.set('mr',ptgN(mr)); T.set('ms',ptgSaldoTxt(ms));
  root.querySelectorAll('[data-ptg-t]').forEach(el=>{ const k=el.dataset.ptgT; if(!T.has(k)) return; const v=T.get(k); if(el.textContent!==v) el.textContent=v;
    if(/^(ls:|fs:|ts$|ms$)/.test(k)){ el.classList.toggle('ptg-neg',v.startsWith('−')); el.classList.toggle('ptg-pos',v.startsWith('+')); } });
  root.querySelectorAll('tr.ptg-rj').forEach(tr=>{ const lk=tr.dataset.ptgL; const t=T.get('lj:'+lk); tr.classList.toggle('ptg-vazia',!t); });
  // entradas do celular
  root.querySelectorAll('[data-ptg-m]').forEach(inp=>{ const L=idx.get(`${inp.dataset.cid}|${inp.dataset.f}|${inp.dataset.p}`); if(!L) return; const q=L.cel[inp.dataset.d]; if(!q) return; const t=inp.dataset.ptgM;
    const ro=ptgCelRo(L,q,t); inp.readOnly=ro; inp.classList.toggle('ptg-ro',ro); const ch=`${L.fid}|${L.pid}|${inp.dataset.d}`; const ot=(st.otim[inp.dataset.cid]||{})[ch]; inp.classList.toggle('ptg-pend',!!ot&&t==='R'); inp.classList.toggle('ptg-err',!!st.motivo[inp.dataset.cid+'|'+ch]);
    if(document.activeElement!==inp){ const v=t==='P'?((q.pMan!=null||q.p>0)?ptgN(q.p):''):(q.r!=null?ptgN(q.r):''); if(inp.value!==v) inp.value=v; }
    inp.classList.toggle('ptg-sem',t==='R'&&q.flags.includes('semLanc')); inp.classList.toggle('ptg-exc',t==='P'&&q.pMan!=null); });
  root.querySelectorAll('[data-ptg-mj]').forEach(sp=>{ const L=idx.get(`${sp.dataset.cid}|${sp.dataset.f}|${sp.dataset.p}`); const q=L&&L.cel[sp.dataset.d]; const v=q&&q.j!=null&&q.j>0?`Jira ${ptgN(q.j)}h`:''; if(sp.textContent!==v) sp.textContent=v; });
  ptgFaixa(blocos); ptgSelPinta(); ptgStatus();
}
function ptgFaixa(blocos){ const el=document.getElementById('ptg-faixa'); if(!el) return; const st=ptgSt(); const jan=ptgJanela(); if(!jan||!blocos.length){ el.innerHTML=''; return; }
  let h='';
  if(st.eu){ let p=0,r=0,s=0,sem=0; blocos.forEach(b=>{ p+=b.G.tot.p; r+=b.G.tot.r; s+=b.G.linhas.reduce((x,L)=>x+L.saldo,0); sem+=b.G.semLanc; });
    h=`<b>${esc(jan.rot)}</b> · meu previsto <b>${ptgN(p)}h</b> · meu realizado <b>${ptgN(r)}h</b> · saldo <b class="${s<0?'ptg-neg':s>0?'ptg-pos':''}">${ptgSaldoTxt(s)}h</b>${sem?` · <span class="ptg-sem-t">⚠ ${sem} dia(s) útil(eis) sem lançamento</span>`:' · em dia ✅'}`; }
  else{ const b=blocos[0]; const G=b.G; const ci=G.ciclos.find(x=>x.ym===jan.ym)||G.ciclos[0]; let rotF={ prev:'previsão', apur:'apurado', parcial:'apurado em parte', misto:'misto' }[ci?ci.fonte:'']||'';
    if(ci&&ci.nPre){ rotF=(ci.fonte==='apur'&&ci.nPre===ci.nAp)?'pré-apurado pelo Jira':rotF+' · inclui pré do Jira'; }   // R108: a pré nunca se chama apurado
    const apTxt=ci?(ci.nPre?(()=>{ const of=Math.round((ci.apur-ci.preH)*100)/100; return (ci.nAp>ci.nPre?`✔ apurado <b>${ptgN(of)}h</b> · `:'')+`◇ pré <b>${ptgN(ci.preH)}h</b>`; })():`✔ apurado <b>${ci.apur!=null?ptgN(ci.apur)+'h':'—'}</b>`):'';
    let rs=''; if(ci&&ptgVeR$()){ let v=0; G.frentes.forEach(f=>{ const x=ci.porFrente[f.id]; if(x) v+=x.h*pcFrVh(b.c,f); }); rs=` · <span class="ptg-rs" title="valor-hora × horas que vão para a nota (só para gestor/negócio)">${esc(fmtBRL(v))}</span>`; }
    h=ci?`<b>Ciclo ${esc(jan.rot)}</b>${ci.nota?` · nota em ${dataBR(ci.nota).slice(0,5)}`:''}: previsto <b>${ptgN(ci.p)}h</b> · realizado <b>${ptgN(ci.r)}h</b> · ${apTxt} · <b>vai para a nota: ${ptgN(ci.vaiNota)}h</b> (${esc(rotF)})${rs}${G.semLanc?` · <span class="ptg-sem-t">⚠ ${G.semLanc} lançamento(s) de dia útil faltando</span>`:''}${ptgDifApurHTML(b,ci)}${ptgBotaoApurarHTML(b,ci)}${ptgBotaoPreHTML(b)}`
      :`Sem ciclo de faturamento nesta janela.`;
    if(st.fid&&st.fid!=='todos'){ const todos=pcGradeCalc(b.c,{ de:jan.ini, ate:jan.fim, hoje:hojeSP() },ptgReal(b.c.id),{}); h+=`<br><span class="muted small">Contrato (todos os projetos, neste ciclo): previsto ${ptgN(todos.tot.p)}h · realizado ${ptgN(todos.tot.r)}h</span>`; }
    const pn=ptgParcNome(b.c); const irmaos=pcListaR().filter(x=>ptgParcId(x)===ptgParcId(b.c)).length; if(irmaos>1) h+=`<br><span class="muted small">Parceiro ${esc(pn)}: ${irmaos} contratos — troque o contrato acima para ver os outros.</span>`; }
  el.innerHTML=h; }
// Σ realizado × apurado do ciclo (só dos projetos com apuração fechada): a diferença é dita, nunca corrigida sozinha.
function ptgDifApurHTML(b,ci){ if(!ci||ci.apur==null) return ''; let r=0,a=0; const fontes=new Set();
  b.G.frentes.forEach(f=>{ const x=ci.porFrente[f.id]; if(!x||x.apur==null) return; const ap=pcApurDe(b.c,ci.ym,f.id); if(!ap) return; if(ap.fonte) fontes.add(ap.fonte);
    const de=(ap.parcial&&pcData(ap.desde))?ap.desde:ci.ini, ate=(ap.parcial&&pcData(ap.ate))?ap.ate:ci.fim;   // só o que a apuração cobre
    b.G.linhas.forEach(L=>{ if(L.fid!==f.id) return; b.G.dias.forEach(dd=>{ if(dd.d<de||dd.d>ate) return; const q=L.cel[dd.d]; if(q&&q.r!=null) r+=q.r; }); });
    a+=x.apur; });
  r=Math.round(r*100)/100; a=Math.round(a*100)/100; const dif=Math.round((r-a)*100)/100; if(Math.abs(dif)<0.05) return '';
  const por=fontes.size===1?({ planilha:'pela planilha', timesheet:'pelo timesheet', manual:'digitado', jira:'pré-apurado pelo Jira' }[[...fontes][0]]||''):'';
  return ` · <span class="ptg-dif" title="O realizado lançado na grade difere da apuração gravada no ciclo. Nada muda sozinho: use ✔ Apurar pelo timesheet se o realizado for o certo.">⚠ realizado ${ptgN(r)}h · apurado ${ptgN(a)}h${por?' '+por:''} — diferença ${ptgSaldoTxt(dif)}h</span>`; }
function ptgBotaoApurarHTML(b,ci){ const st=ptgSt(); if(st.eu||!ci||!pcPodeEditar()) return ''; const um=st.fid&&st.fid!=='todos';
  return ` <button type="button" class="btn ptg-apurar" data-ptg-apurar="1" title="Grava o realizado lançado nesta grade como a apuração do ciclo (o que vai para a nota, o Odoo e o caixa). Pede confirmação.">✔ Apurar ${um?'este projeto':'o ciclo'} pelo timesheet</button>`; }
// 🛠️ Pré-apurar AMS pelo Jira (R108): só quando o contrato tem frente AMS ligada a um projeto do Jira; abre o modal do 16j já no ciclo da grade.
function ptgBotaoPreHTML(b){ const st=ptgSt(); if(st.eu||typeof ppaAbre!=='function') return ''; const tem=pcFrentes(b.c).some(f=>pcFrTipo(f)==='ams'&&String(f.proj||'').trim()); if(!tem) return '';
  return ` <button type="button" class="btn ptg-pre" data-ptg-pre="1" title="Soma as horas dos chamados do Jira que são desta frente AMS e grava como pré-apuração do ciclo (a apuração oficial, quando chegar, substitui).">🛠️ Pré-apurar AMS pelo Jira</button>`; }
// ✔ Apurar pelo timesheet (D2): realizado do ciclo → c.apur[ym][projeto] = {h, fonte:'timesheet'}. Ciclo que ainda não terminou entra
// como PARCIAL até hoje (o resto do ciclo continua previsto). Reapurar ciclo já apurado = só gestor/admin, com confirmação.
function ptgApurar(){ const st=ptgSt(); const blocos=ptgBlocos(); const b=blocos[0]; const jan=ptgJanela(); if(st.eu||!b||!jan) return; const c=b.c, G=b.G;
  if(!pcPodeEditar()){ toast('Identifique-se para apurar o ciclo.','warn'); abreIdentidade('apurar o ciclo pelo timesheet'); return; }
  if(st.carregando||st.gravando){ toast('Aguarde: o realizado ainda está sendo lido/gravado.','warn'); return; }
  if(st.erro){ toast('O realizado não foi lido — toque em ↻ antes de apurar.','warn'); return; }
  const ci=G.ciclos.find(x=>x.ym===jan.ym); if(!ci){ toast('Sem ciclo de faturamento nesta janela.','warn'); return; }
  if(ci.parcial){ toast('A grade não cobre o ciclo inteiro (janela longa): escolha o ciclo pelas setas e tente de novo.','warn'); return; }
  const hoje=hojeSP(); if(hoje<ci.ini){ toast('Este ciclo ainda não começou: não há realizado para apurar.','warn'); return; }
  const parcial=hoje<ci.fim; const reap=ptgPapeis().some(p=>p==='gestor'||p==='admin');
  const fr=G.frentes.filter(f=>f.id!==PC_SEM_FR); const itens=[], vazios=[], travados=[];
  fr.forEach(f=>{ const x=ci.porFrente[f.id]; if(!x) return; const ap=pcApurDe(c,ci.ym,f.id); const r=Math.round((Number(x.r)||0)*100)/100;
    if(!(r>0)){ vazios.push(pcFrNome(f)); return; }
    if(ap&&!ap.parcial&&!ap.pre&&!reap){ travados.push(pcFrNome(f)); return; }   // a pré-apuração do Jira não trava ninguém: o timesheet a troca
    itens.push({ f, r, de:x.h, fonteDe:x.fonte, ap, pre:!!x.pre }); });
  if(travados.length){ toast(`O ciclo já foi apurado (${travados.join(', ')}): só gestor ou admin reapura.`,'warn'); return; }
  if(!itens.length){ toast('Nenhum lançamento de realizado neste ciclo — nada a apurar.','warn'); return; }
  const rotF={ apur:'apurado', parcial:'apurado em parte', prev:'previsão' };
  const linhas=itens.map(x=>`• ${pcFrNome(x.f)}: ${ptgN(x.de)}h (${x.pre?'pré-apuração do Jira':(rotF[x.fonteDe]||x.fonteDe)}) → ${ptgN(x.r)}h (timesheet)${x.ap?(x.ap.parcial?' — troca a apuração parcial':x.ap.pre?' — troca a pré-apuração do Jira':' — REAPURA o ciclo'):''}`);
  const av=[]; if(G.semLanc) av.push(`${G.semLanc} dia(s) útil(eis) passado(s) sem lançamento.`); if(parcial) av.push(`O ciclo vai até ${dataBR(ci.fim)} e ainda não terminou: a apuração fica PARCIAL até hoje e o resto do ciclo continua previsto.`);
  if(vazios.length) av.push(`Sem realizado (ficam como estão): ${vazios.join(', ')}.`);
  if(!confirm(`Apurar o ciclo ${jan.rot} pelo timesheet?\n\nO que vai para a nota (de → para):\n${linhas.join('\n')}${av.length?'\n\n⚠ '+av.join('\n⚠ '):''}\n\nIsto muda a nota, a ordem do Odoo e o fluxo de caixa deste contrato.`)) return;
  const quem=pcQuem().nome;
  itens.forEach(x=>{ pcApurSet(c,ci.ym,x.f.id,{ h:x.r, fonte:'timesheet', em:hoje, por:quem, ...(parcial?{ parcial:true, ate:hoje }:{}) }); });
  pcLog(c,'apuração',`🗓 apurado pelo timesheet — ciclo ${jan.rot}: ${itens.map(x=>`${pcFrNome(x.f)} ${ptgN(x.r)}h`).join(' · ')}${parcial?' (parcial até hoje)':''}`);
  logAcao({ acao:'parc-apurar', t:'', para:c.consultoria||'', motivo:`ciclo ${ci.ym}: ${itens.length} projeto(s) pelo timesheet${parcial?' (parcial)':''}` },false);
  salvaCfg(); toast(`✔ Ciclo apurado pelo timesheet: ${itens.length} projeto(s)${parcial?' (parcial até hoje)':''}.`,'ok'); ptgAtualiza(); }
function ptgStatus(){ const st=ptgSt(); const el=document.getElementById('ptg-status'); const er=document.getElementById('ptg-erro'); if(er){ er.hidden=!st.erro; er.textContent=st.erro?'⚠ '+st.erro+' ':''; if(st.erro){ const b=document.createElement('button'); b.type='button'; b.className='btn'; b.setAttribute('data-ptg-recarrega','1'); b.textContent='Tentar de novo'; er.appendChild(b); } }
  if(!el) return; if(!idApontar()){ el.textContent=''; return; }
  if(st.gravando) el.textContent='◌ gravando…'; else if(st.carregando) el.textContent='lendo o realizado…'; else if(st.lidoEm) el.textContent='lido às '+st.lidoEm.toLocaleTimeString('pt-BR',{ hour:'2-digit', minute:'2-digit' }); else el.textContent=''; }
// ---------- edição pontual ----------
function ptgCelKey(el){ return { t:el.dataset.ptgC, cid:el.dataset.cid, f:el.dataset.f, p:el.dataset.p, d:el.dataset.d }; }
function ptgCelEl(x){ const root=document.getElementById('ptg'); if(!root) return null; return [...root.querySelectorAll(`[data-ptg-c="${x.t}"]`)].find(e=>e.dataset.cid===x.cid&&e.dataset.f===x.f&&e.dataset.p===x.p&&e.dataset.d===x.d)||null; }
function ptgValorAtual(el){ const v=el.dataset.v; if(v===''||v==null) return null; const n=Number(v); return isFinite(n)?n:null; }
function ptgAbreEdicao(el, inicial){
  const st=ptgSt(); if(!el||el.dataset.ptgC==='J') return false;
  if(el.classList.contains('ptg-ro')){ toast(el.title&&/Só leitura|Fora da vig|Gravando/.test(el.title)?el.title.replace(/^🔒 /,''):(el.dataset.ptgC==='R'&&el.classList.contains('ptg-fut')?'Realizado em dia futuro não pode ser lançado.':'Esta célula é só de leitura.'),'info'); return false; }
  if(st.edit&&!document.querySelector('#ptg input[data-ptg-in]')) st.edit=null;
  if(st.edit){ const e0=st.edit; const inp0=document.querySelector('#ptg input[data-ptg-in]'); if(inp0&&inp0.closest('[data-ptg-c]')===el) return true; if(inp0&&!ptgConfirma(inp0,'fica')) return false; if(e0&&st.edit) return false; }
  const v=ptgValorAtual(el); const inp=document.createElement('input'); inp.type='text'; inp.className='ptg-in'; inp.setAttribute('inputmode','decimal'); inp.autocomplete='off'; inp.setAttribute('data-ptg-in','1');
  inp.setAttribute('aria-label',(el.dataset.ptgC==='P'?'Previsto':'Realizado')+' em '+dataBR(el.dataset.d)); inp.value=inicial!=null?inicial:(v!=null?ptgN(v):''); inp.dataset.orig=el.textContent;
  el.classList.add('ptg-edita'); el.textContent=''; el.appendChild(inp); st.edit=ptgCelKey(el); st.foco=ptgCelKey(el); inp.focus(); if(inicial==null) inp.select(); else try{ inp.setSelectionRange(inp.value.length,inp.value.length); }catch(e){} return true; }
// Fecha o editor SEM gravar (Esc / clique fora vazio): o texto volta pelo ptgAtualiza.
function ptgFechaEdicao(){ const st=ptgSt(); const inp=document.querySelector('#ptg input[data-ptg-in]'); const el=inp?inp.closest('[data-ptg-c]'):null;
  st.edit=null; if(inp) inp.remove(); if(el){ el.classList.remove('ptg-edita'); el.textContent=''; } if(st.sigPend){ st.sigPend=false; } ptgAtualiza(); return el; }
const ptgTxtParaH=(txt)=>{ const t=String(txt==null?'':txt).trim(); if(!t) return { h:null }; const s=parseTempo(t); if(s==null||s<0||!isFinite(s)) return { erro:'Não entendi esse valor — use 8, 7,5, 7:30 ou 7h30.' }; return { h:Math.round(s/36)/100 }; };
// Confirma a edição: parse → grava → move. `mov` = 'baixo'|'cima'|'dir'|'esq'|'fica'. Devolve false quando o valor é inválido (o editor continua aberto).
function ptgConfirma(inp, mov){
  const st=ptgSt(); const el=inp.closest('[data-ptg-c]'); if(!el) return true; const x=ptgCelKey(el); const r=ptgTxtParaH(inp.value);
  if(r.erro){ inp.classList.add('ptg-bad'); inp.title=r.erro; toast(r.erro,'warn'); return false; }
  const antes=ptgValorAtual(el); const mudou=!((antes==null&&r.h==null)||(antes!=null&&r.h!=null&&Math.abs(antes-r.h)<0.005));
  ptgFechaEdicao();
  if(mudou||(x.t==='P'&&r.h==null&&el.classList.contains('ptg-exc'))) ptgGrava([{ cid:x.cid, f:x.f, p:x.p, d:x.d, h:r.h }],x.t,{ origem:'man' });
  ptgMove(x,mov); return true; }
function ptgCelsVisiveis(t){ const root=document.getElementById('ptg'); return root?[...root.querySelectorAll(`[data-ptg-c="${t}"]`)].filter(e=>e.offsetParent!==null):[]; }
function ptgVizinho(x,mov,mesmoTipo){ const root=document.getElementById('ptg'); const el=ptgCelEl(x); if(!root||!el) return null;
  const tr=el.closest('tr');
  if(mov==='dir'||mov==='esq'){ const cs=[...tr.querySelectorAll('[data-ptg-c]')].filter(e=>e.offsetParent!==null); let i=cs.indexOf(el); const passo=mov==='dir'?1:-1; for(i+=passo;i>=0&&i<cs.length;i+=passo){ if(cs[i].dataset.ptgC==='J') continue; return cs[i]; } return null; }
  const linhas=[...root.querySelectorAll('tr.ptg-r')].filter(r=>r.offsetParent!==null&&r.querySelector('[data-ptg-c]')); let i=linhas.indexOf(tr); const passo=mov==='baixo'?1:-1;
  for(i+=passo;i>=0&&i<linhas.length;i+=passo){ const c=[...linhas[i].querySelectorAll(`[data-ptg-c][data-d="${x.d}"]`)][0]; if(c&&c.dataset.ptgC!=='J'){ if(mesmoTipo&&c.dataset.ptgC!==x.t) continue; return c; } }
  return null; }
function ptgMove(x,mov){ if(!mov||mov==='fica') return; const alvo=ptgVizinho(x,mov,true); if(!alvo) return; ptgFoca(alvo); if(!alvo.classList.contains('ptg-ro')&&(mov==='baixo'||mov==='dir'||mov==='esq'||mov==='cima')&&ptgSt().abreAoMover!==false) ptgAbreEdicao(alvo); }
function ptgFoca(el){ if(!el) return; const st=ptgSt(); st.foco=ptgCelKey(el); try{ el.focus({ preventScroll:false }); }catch(e){ el.focus(); } }
function ptgRoving(focoK){ const root=document.getElementById('ptg'); if(!root) return; const cs=[...root.querySelectorAll('[data-ptg-c]:not([data-ptg-c="J"])')]; cs.forEach(e=>e.setAttribute('tabindex','-1'));
  let alvo=null; if(focoK) alvo=cs.find(e=>e.dataset.ptgC===focoK[0]&&e.dataset.cid===focoK[1]&&e.dataset.f===focoK[2]&&e.dataset.p===focoK[3]&&e.dataset.d===focoK[4]);
  const hoje=hojeSP(); if(!alvo) alvo=cs.find(e=>e.dataset.d===hoje&&e.dataset.ptgC==='R'&&!e.classList.contains('ptg-ro'))||cs.find(e=>!e.classList.contains('ptg-ro')&&e.offsetParent!==null)||cs[0]; if(alvo){ alvo.setAttribute('tabindex','0'); if(focoK&&document.activeElement===document.body) alvo.focus(); } }
// ---------- seleção retangular (arrastar / Shift+clique) ----------
function ptgSelRect(a,b){ const st=ptgSt(); const t=a.dataset.ptgC; if(b.dataset.ptgC!==t||t==='J') return; const root=document.getElementById('ptg'); if(!root) return;
  const linhas=[...root.querySelectorAll(`tr.ptg-r`)].filter(r=>r.querySelector(`[data-ptg-c="${t}"]`)); const ri=(el)=>linhas.indexOf(el.closest('tr'));
  const r1=Math.min(ri(a),ri(b)), r2=Math.max(ri(a),ri(b)); const d1=a.dataset.d<b.dataset.d?a.dataset.d:b.dataset.d, d2=a.dataset.d<b.dataset.d?b.dataset.d:a.dataset.d;
  const cells=[]; linhas.forEach((r,i)=>{ if(i<r1||i>r2) return; r.querySelectorAll(`[data-ptg-c="${t}"]`).forEach(e=>{ if(e.dataset.d>=d1&&e.dataset.d<=d2&&e.offsetParent!==null) cells.push(ptgCelKey(e)); }); });
  st.sel={ t, cells }; ptgSelPinta(); }
function ptgSelPinta(){ const st=ptgSt(); const root=document.getElementById('ptg'); if(!root) return; root.querySelectorAll('.ptg-sel').forEach(e=>e.classList.remove('ptg-sel'));
  const lote=document.getElementById('ptg-lote'); const sel=st.sel; if(!sel||sel.cells.length<2){ if(lote) lote.hidden=true; if(sel&&sel.cells.length<2) st.sel=null; return; }
  sel.cells.forEach(x=>{ const e=ptgCelEl(x); if(e) e.classList.add('ptg-sel'); }); if(!lote) return; lote.hidden=false;
  const nomes=new Set(); let d1='',d2=''; const blocos=ptgBlocos(); sel.cells.forEach(x=>{ const L=ptgLinhaDe(blocos,x.cid,x.f,x.p); if(L) nomes.add(L.nome.split(' ')[0]); if(!d1||x.d<d1) d1=x.d; if(!d2||x.d>d2) d2=x.d; });
  const res=document.getElementById('ptg-sel-res'); if(res) res.textContent=`Selecionadas ${sel.cells.length} células (${[...nomes].slice(0,3).join(', ')}${nomes.size>3?'…':''} · ${sel.t==='P'?'previsto':'realizado'} · ${dataBR(d1).slice(0,5)}→${dataBR(d2).slice(0,5)})`;
  const au=document.getElementById('ptg-lt-auto'); if(au) au.textContent=sel.t==='P'?'↺ automático':'↺ limpar (não lançado)'; }
function ptgLimpaSel(){ const st=ptgSt(); st.sel=null; ptgSelPinta(); }
// ---------- gravação ----------
// cels: [{cid,f,p,d,h|null}], t: 'P'|'R'; opc: {origem, lote, avisaOk}
function ptgGrava(cels,t,opc){ opc=opc||{}; if(!cels.length) return 0; if(t==='P') return ptgGravaP(cels,opc); return ptgGravaR(cels,opc); }
function ptgGravaP(cels,opc){
  const st=ptgSt(); let n=0; const sem=[]; const blocos=null; void blocos;
  cels.forEach(x=>{ const c=pcListaR().find(k=>k.id===x.cid); const rec=c&&pcEquipeR(c).find(r=>pcPid(r)===x.p); if(!rec){ sem.push(x); return; } if(!ptgPodeEd(x.p)||!ptgDentro(c,x.d)){ sem.push(x); return; }
    if(x.h!=null&&(x.h<0||x.h>24)){ sem.push(x); return; }
    pcAlocDiaSet(c,rec,x.f,x.d,x.h); n++; st.prevN[c.id]=(st.prevN[c.id]||0)+1; });
  if(opc.lote){ st.prevLote=st.prevLote||{ n:0, desc:'' }; st.prevLote.n+=n; if(opc.desc) st.prevLote.desc=opc.desc; }
  if(!n&&sem.length&&!opc.lote) toast('Esse dia não aceita previsto (fora da vigência, sem permissão ou acima de 24h).','warn');
  ptgAtualiza(); if(n) ptgAgendaSalva(); return n; }
function ptgAgendaSalva(){ const st=ptgSt(); clearTimeout(st.tSalva); st.tSalva=setTimeout(ptgSalvaPrev,600); }
function ptgSalvaPrev(){ const st=ptgSt(); clearTimeout(st.tSalva); st.tSalva=null; const ids=Object.keys(st.prevN); if(!ids.length) return;
  ids.forEach(id=>{ const c=pcListaR().find(k=>k.id===id); if(c) pcLog(c,'previsto',`grade: ${st.prevN[id]} dia(s) de previsto por profissional ${st.prevLote&&st.prevLote.desc?'('+st.prevLote.desc+')':'ajustado(s)'}`); });
  if(st.prevLote&&st.prevLote.n>1) logAcao({ acao:'parc-previsto', de:'', para:`${st.prevLote.n} dia(s)`, motivo:st.prevLote.desc||'lote na grade' },false);
  st.prevN={}; st.prevLote=null; salvaCfg(); }
function ptgNovoMotivoLimpa(cid,chave){ const st=ptgSt(); delete st.motivo[cid+'|'+chave]; }
function ptgGravaR(cels,opc){
  const st=ptgSt(); const hoje=hojeSP(); const acc=ptgAcc(); if(!idApontar()){ toast('Identifique-se para lançar horas.','warn'); abreIdentidade('lançar as suas horas de parceiro'); return 0; }
  const porC={}; cels.forEach(x=>{ (porC[x.cid]=porC[x.cid]||[]).push(x); }); let enviadas=0; const recusasLocais=[];
  Object.keys(porC).forEach(cid=>{ const c=pcListaR().find(k=>k.id===cid); if(!c) return;
    const v=pcGradeValida(c,porC[cid].map(x=>({ f:x.f, p:x.p, d:x.d, h:x.h })),{ accountId:acc },ptgPapeis(),hoje,ptgReal(cid));
    v.erros.forEach(e=>{ recusasLocais.push(e); st.motivo[cid+'|'+e.f+'|'+e.p+'|'+e.d]=e.motivo; });
    const confirmar=v.avisos.filter(a=>a.confirmar); if(confirmar.length&&v.cels.length&&!confirm(`${confirmar[0].motivo}. Lançar mesmo assim?`)){ v.cels.length=0; }
    if(!v.cels.length) return;
    const ot=st.otim[cid]||(st.otim[cid]={}); const agora=Date.now();
    v.cels.forEach(x=>{ const k=`${x.f}|${x.p}|${x.d}`; ot[k]={ h:x.h, o:opc.origem||'man', pend:true }; st.escritaEm[cid+'|'+k]=agora; delete st.motivo[cid+'|'+k]; enviadas++; });
    ptgPostLancar(cid,v.cels,opc.origem||'man',opc); });
  if(recusasLocais.length) toast(`${recusasLocais.length} célula(s) não ${recusasLocais.length>1?'foram aceitas':'foi aceita'}: ${recusasLocais[0].motivo}`,'warn');
  ptgAtualiza(); return enviadas; }
// Fila: os POSTs saem em ordem (um lançamento não ultrapassa o anterior); cada um responde à própria rajada.
function ptgPostLancar(cid,cels,origem,opc){
  const st=ptgSt(); st.gravando++; ptgStatus();
  st.cadeia=st.cadeia.then(async()=>{
    const recusadas=[]; let falha='';
    for(let i=0;i<cels.length;i+=400){ const parte=cels.slice(i,i+400);
      try{
        const r=await fetch('/api/config?parc=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify({ acao:'lancar', contrato:cid, cels:parte.map(x=>({ f:x.f, p:x.p, d:x.d, h:x.h, o:origem })) }) }); const j=await r.json().catch(()=>null);
        const ot=st.otim[cid]||{}; const base=ptgRealBase(cid);
        if(j&&(j.recusadas||[]).length){ j.recusadas.forEach(x=>{ recusadas.push(x); }); }
        if(j&&j.ok){ Object.keys(j.cel||{}).forEach(k=>{ if(j.cel[k]==null) delete base[k]; else base[k]=j.cel[k]; }); }
        else if(!(j&&j.recusadas&&j.recusadas.length)){ falha=(j&&j.erro)||(r.status===409?'Outra pessoa gravou ao mesmo tempo — tente de novo.':`O servidor respondeu ${r.status}.`); }
        parte.forEach(x=>{ delete ot[`${x.f}|${x.p}|${x.d}`]; }); }
      catch(e){ falha=OFFLINE_FRASE&&/Failed|network|fetch/i.test(String(e&&e.message))?'Sem conexão — nada foi gravado.':String(e&&e.message||e).slice(0,140); parte.forEach(x=>{ delete (st.otim[cid]||{})[`${x.f}|${x.p}|${x.d}`]; }); } }
    recusadas.forEach(x=>{ st.motivo[cid+'|'+x.f+'|'+x.p+'|'+x.d]=x.motivo||'recusado pelo servidor'; });
    st.gravando=Math.max(0,st.gravando-1); if(estado.vista==='parctime') ptgAtualiza();
    if(falha) toast(falha,'err'); else if(recusadas.length) toast(`${recusadas.length} célula(s) recusada(s) pelo servidor: ${recusadas[0].motivo}`,'warn');
    else if(cels.length>1&&opc&&opc.avisaOk!==false) toast(`✓ ${cels.length} lançamento(s) gravado(s).`,'ok'); });
  return st.cadeia; }
// ---------- lote ----------
function ptgGruposDeSel(){ const st=ptgSt(); const g=new Map(); (st.sel?st.sel.cells:[]).forEach(x=>{ const k=`${x.cid}|${x.f}|${x.p}`; const e=g.get(k)||{ cid:x.cid, f:x.f, p:x.p, dias:[] }; e.dias.push(x.d); g.set(k,e); }); return [...g.values()]; }
// op: set|zero|auto|p2r|jira ; T: 'P'|'R' (tipo selecionado — só para set/zero/auto)
function ptgOpera(op,T,grupos,o){
  o=o||{}; const st=ptgSt(); const hoje=hojeSP(); const blocos=ptgBlocos(); const soU=o.soUteis!==false; const pc=[], rc=[]; let permNeg=0, fora=0, fut=0;
  grupos.forEach(g=>{ const c=pcListaR().find(k=>k.id===g.cid); if(!c) return; if(!ptgPodeEd(g.p)){ permNeg+=g.dias.length; return; }
    const L=ptgLinhaDe(blocos,g.cid,g.f,g.p);
    g.dias.forEach(d=>{ if(soU&&!ptgUtil(d)) return; if(!ptgDentro(c,d)){ fora++; return; }
      if(op==='p2r'){ const q=L&&L.cel[d]; if(d>hoje){ fut++; return; } if(q&&q.p>0) rc.push({ cid:g.cid, f:g.f, p:g.p, d, h:Math.round(q.p*4)/4, antes:q.r }); }
      else if(op==='jira'){ const q=L&&L.cel[d]; if(d>hoje){ fut++; return; } if(q&&q.j!=null&&q.j>0) rc.push({ cid:g.cid, f:g.f, p:g.p, d, h:Math.round(q.j*4)/4, antes:q.r, o:q.o }); }
      else if(T==='P') pc.push({ cid:g.cid, f:g.f, p:g.p, d, h:op==='zero'?0:(op==='auto'?null:o.h) });
      else { if(d>hoje){ fut++; return; } rc.push({ cid:g.cid, f:g.f, p:g.p, d, h:op==='zero'?0:(op==='auto'?null:o.h) }); } }); });
  let n=0; let alvoR=rc;
  if(op==='p2r'||op==='jira'){   // por cima de valor digitado/da planilha: confirma
    const tem=rc.filter(x=>x.antes!=null&&Math.abs(x.antes-x.h)>0.005&&(op==='p2r'||x.o!=='jira'));
    if(tem.length){ const manter=!confirm(`${tem.length} célula(s) já têm valor digitado ou da planilha diferente.\n\nOK = substituir pelo ${op==='p2r'?'previsto':'valor do Jira'}\nCancelar = manter as digitadas e preencher só as vazias`); if(manter) alvoR=rc.filter(x=>x.antes==null); } }
  if(pc.length) n+=ptgGrava(pc,'P',{ lote:true, desc:o.desc||'' });
  if(alvoR.length) n+=ptgGrava(alvoR.map(x=>({ cid:x.cid, f:x.f, p:x.p, d:x.d, h:x.h })),'R',{ origem:op==='p2r'?'prev':op==='jira'?'jira':'lote' });
  const notas=[]; if(permNeg) notas.push(`${permNeg} sem permissão`); if(fora) notas.push(`${fora} fora da vigência`); if(fut) notas.push(`${fut} em dia futuro`);
  if(!n&&!pc.length&&!alvoR.length) toast(op==='jira'?'Não há horas do Jira nesses dias.':'Nada a aplicar nesses dias'+(notas.length?` (${notas.join(', ')})`:'.'),'info');
  else if(notas.length) toast(`Aplicado — ignorados: ${notas.join(', ')}.`,'info');
  return n; }
function ptgLoteBarra(op){ const st=ptgSt(); if(!st.sel) return; const T=st.sel.t; const hTxt=(document.getElementById('ptg-lt-h')||{}).value||''; const soU=!!(document.getElementById('ptg-lt-ut')||{}).checked;
  let h=null; if(op==='aplicar'){ const r=ptgTxtParaH(hTxt); if(r.erro||r.h==null){ toast('Informe as horas por dia (8, 7,5, 7:30…).','warn'); return; } h=r.h; if(h>24){ toast('Até 24h por dia.','warn'); return; } }
  const grupos=ptgGruposDeSel(); const op2=op==='aplicar'?'set':op==='zerar'?'zero':op; ptgOpera(op2,T,grupos,{ h, soUteis:soU, desc:`seleção ${T==='P'?'previsto':'realizado'}` }); if(op!=='fim') ptgLimpaSel(); else ptgLimpaSel(); }
function ptgLoteForm(){ const fb=document.getElementById('ptg-lf-fb'); const dizer=(m,ruim)=>{ if(fb){ fb.textContent=m; fb.classList.toggle('erro',!!ruim); } };
  const pv=(document.getElementById('ptg-lf-p')||{}).value||''; const t=(document.getElementById('ptg-lf-t')||{}).value||'P'; const de=(document.getElementById('ptg-lf-de')||{}).value||''; const ate=(document.getElementById('ptg-lf-ate')||{}).value||'';
  const hTxt=(document.getElementById('ptg-lf-h')||{}).value||''; const soU=!!(document.getElementById('ptg-lf-ut')||{}).checked;
  const [cid,f,p]=pv.split('|'); if(!cid||!f||!p){ dizer('Escolha o profissional.',true); return; } if(!pcData(de)||!pcData(ate)||ate<de){ dizer('Informe um período válido (de ≤ até).',true); return; } if(pcDias(de,ate)>400){ dizer('Período longo demais (até 400 dias).',true); return; }
  let h=null; if(t==='P'||t==='R'){ const r=ptgTxtParaH(hTxt); if(r.erro||r.h==null){ dizer('Informe as horas por dia (8, 7,5, 7:30…).',true); return; } h=r.h; if(h>24){ dizer('Até 24h por dia.',true); return; } }
  const dias=[]; let d=de, g=0; while(d<=ate&&g++<401){ dias.push(d); d=proxDia(d); }
  const op=t==='C'?'p2r':t==='J'?'jira':'set'; const n=ptgOpera(op,t==='R'?'R':'P',[{ cid, f, p, dias }],{ h, soUteis:soU, desc:`${dataBR(de).slice(0,5)}→${dataBR(ate).slice(0,5)}` });
  dizer(n?`Aplicado a ${n} dia(s).`:'Nenhum dia foi alterado.',!n); }
// ＋ Alocar profissional neste projeto (gestor): cria o trecho {fr, de, ate, modo:'dia', v}
function ptgAbreAloca(fid){ const c=ptgContrato(); if(!c||!ptgGestor()) return; const f=pcFrente(c,fid); if(!f) return;
  const P=pessoasUnidas(); const nomes=Object.keys(P).map(a=>({ a, nome:P[a].nome||a })).sort((x,y)=>x.nome.localeCompare(y.nome,'pt')); const jan=ptgJanela(); const de=pcData(c.inicio)&&c.inicio>hojeSP()?c.inicio:(jan?jan.ini:hojeSP());
  abreModal(`<h2>＋ Alocar profissional <span class="muted small">${esc(pcFrNome(f))} · ${esc(c.consultoria||'')}</span></h2>
    <div class="ptg-lf"><label>Pessoa do time <select id="ptg-al-p"><option value="">— nome livre —</option>${nomes.map(n=>`<option value="${escA(n.a)}">${esc(n.nome)}</option>`).join('')}</select></label>
    <label>Nome livre <input type="text" id="ptg-al-nome" maxlength="80" placeholder="só se não tem conta no Jira"></label>
    <label>de <input type="date" id="ptg-al-de" value="${de}"></label><label>até <input type="date" id="ptg-al-ate" value="${pcData(c.fim)?c.fim:pcUltimoDia(pcYmSoma(de.slice(0,7),2))}"></label>
    <label>h/dia <input type="text" id="ptg-al-h" inputmode="decimal" size="4" value="4"></label></div><div id="ptg-al-fb" class="erro" hidden></div>
    <div class="ptg-ctl2"><button type="button" class="btn primario" id="ptg-al-ok" data-fid="${escA(fid)}">Alocar</button><button type="button" class="btn" onclick="fechaModal()">Cancelar</button></div>`); }
function ptgAlocaOk(){ const c=ptgContrato(); const fb=document.getElementById('ptg-al-fb'); const erro=(m)=>{ fb.hidden=false; fb.textContent=m; };
  const fid=document.getElementById('ptg-al-ok').getAttribute('data-fid'); const a=document.getElementById('ptg-al-p').value; const nomeLivre=document.getElementById('ptg-al-nome').value.trim(); const P=pessoasUnidas(); const nome=a?((P[a]&&P[a].nome)||a):nomeLivre;
  const de=document.getElementById('ptg-al-de').value, ate=document.getElementById('ptg-al-ate').value; const r=ptgTxtParaH(document.getElementById('ptg-al-h').value);
  if(!c||!pcFrente(c,fid)) return; if(!nome){ erro('Escolha a pessoa ou digite o nome.'); return; } if(!pcData(de)||!pcData(ate)||ate<de){ erro('Informe um período válido.'); return; } if(r.erro||r.h==null||r.h>24){ erro('Informe as horas por dia (0 a 24).'); return; }
  const x=pcAlocaNoProjeto(c,{ a, nome },fid,{ de, ate, h:r.h }); pcLog(c,'equipe',`${nome} alocado(a) em ${pcFrNome(pcFrente(c,fid))}: ${r.h}h/dia, ${dataBR(de)} → ${dataBR(ate)} (grade)`); logAcao({ acao:'parc-aloca', t:'', para:nome, motivo:pcFrNome(pcFrente(c,fid)) },false); salvaCfg();
  fechaModal(); ptgPinta(); ptgCarrega(true); toast(`✓ ${nome} alocado(a).`,'ok'); void x; }
// ---------- 🏠 Início: horas de parceiro sem lançar ----------
const PTG_INI_TTL_MS=5*60*1000;
function ptgCardInicio(acc){
  if(typeof pcMinhasAlocacoes!=='function'||!acc) return null; const alocs=pcMinhasAlocacoes(acc); if(!alocs.length) return null;
  const st=ptgSt(); const hoje=hojeSP(); const I=st.inicio; const fresco=I&&I.acc===acc&&(Date.now()-I.em)<PTG_INI_TTL_MS;
  if(!fresco&&!(I&&I.busy)) ptgInicioCarrega(acc,alocs);
  if(!I||I.acc!==acc||!I.ok) return null; const n=I.n; if(!n) return null;
  return { cls:n>5?'crit':'aten', corpo:`<div class="ax-num">${n}</div><div class="ax-det">dia(s) útil(eis) com previsto e <b>sem horas lançadas</b> em ${I.projs} projeto(s) de parceiro</div>` }; }
async function ptgInicioCarrega(acc,alocs){
  const st=ptgSt(); const hoje=hojeSP(); const I=st.inicio&&st.inicio.acc===acc?st.inicio:(st.inicio={ acc, ok:false, n:0, projs:0, em:0 }); I.busy=true;
  try{
    const cics=[]; const cs=[...new Set(alocs.map(x=>x.c))]; cs.forEach(c=>{ const ref=(pcData(c.fim)&&!c.semFim&&hoje>c.fim)?c.fim:hoje; const P=pcPeriodo(c,pcYmDaData(c,ref)); cics.push({ c, ini:P.ini, fim:P.fim<hoje?P.fim:hoje }); });
    let de=cics.reduce((m,x)=>(!m||x.ini<m)?x.ini:m,''); if(!de) return; if(pcDias(de,hoje)>120) de=somaDias(hoje,-120);
    const r=await fetch('/api/config?parc=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify({ acao:'meus', de, ate:hoje }) }); const j=await r.json().catch(()=>null);
    if(!r.ok||!j||!j.ok){ I.ok=false; I.em=Date.now(); return; }
    const porC={}; Object.keys(j.cel||{}).forEach(k=>{ const i=k.indexOf('|'); (porC[k.slice(0,i)]=porC[k.slice(0,i)]||{})[k.slice(i+1)]=j.cel[k]; });
    let n=0; const projs=new Set();
    cics.forEach(x=>{ const fids=[...new Set(alocs.filter(a=>a.c.id===x.c.id).map(a=>a.f.id))]; const G=pcGradeCalc(x.c,{ de:x.ini, ate:x.fim, frentes:fids, pids:[acc], eu:acc, hoje },porC[x.c.id]||{},{});
      G.linhas.forEach(L=>{ if(L.semLanc>0){ n+=L.semLanc; projs.add(x.c.id+'|'+L.fid); } }); });
    const mudou=!(I.ok&&I.n===n&&I.projs===projs.size); I.ok=true; I.n=n; I.projs=projs.size; I.em=Date.now();
    if(mudou&&estado.vista==='acoes'&&typeof renderAcoes==='function') renderAcoes();
  }catch(e){ I.ok=false; I.em=Date.now(); } finally{ I.busy=false; } }
// ---------- listeners delegados ----------
(function(){
  const cont=document.getElementById('conteudo'); if(!cont) return;
  const ativo=()=>estado.vista==='parctime';
  const recarregaTudo=(forca)=>{ const st=ptgSt(); st.rolouHoje=false; ptgPinta(); ptgCarrega(forca); };
  cont.addEventListener('click',(e)=>{ if(!ativo()) return; const st=ptgSt(); const t=e.target; if(!t.closest) return;
    if(st.sup){ st.sup=false; return; }   // o clique que fecha um arrasto não limpa a seleção nem abre o editor
    const b=t.closest('[data-ptg-f]'); if(b){ st.fid=b.getAttribute('data-ptg-f'); ptgPinta(); ptgCarrega(false); estadoParaURL(); return; }
    const v=t.closest('[data-ptg-ver]'); if(v){ st.ver=v.getAttribute('data-ptg-ver'); ptgPinta(); ptgCarrega(false); return; }
    const ci=t.closest('[data-ptg-ciclo]'); if(ci){ const n=Number(ci.getAttribute('data-ptg-ciclo')); const jan=ptgJanela(); if(jan){ st.ym=pcYmSoma(jan.ym,n); st.ymAuto=false; st.rolouHoje=false; ptgPinta(); ptgCarrega(false); estadoParaURL(); } return; }
    if(t.closest('[data-ptg-hoje]')){ st.ym=''; st.rolouHoje=false; ptgPinta(); ptgCarrega(false); estadoParaURL(); setTimeout(()=>ptgRolaHoje(false),30); return; }
    const eu=t.closest('[data-ptg-eu]'); if(eu){ if(eu.getAttribute('data-ptg-eu')==='1'&&!idApontar()){ abreIdentidade('ver e lançar as suas horas em projeto de parceiro',{ depois:()=>{ st.eu=true; st.ym=''; vaiPara('parctime'); } }); return; } st.eu=eu.getAttribute('data-ptg-eu')==='1'; st.ym=''; st.rolouHoje=false; recarregaTudo(false); estadoParaURL(); return; }
    if(t.closest('[data-ptg-apurar]')){ ptgApurar(); return; }
    if(t.closest('[data-ptg-pre]')){ const jn=ptgJanela(); const cc=ptgContrato(); if(jn&&cc&&typeof ppaAbre==='function') ppaAbre(cc.id,'',jn.ym); return; }
    if(t.closest('[data-ptg-recarrega]')){ recarregaTudo(true); return; }
    if(t.closest('[data-ptg-orfas]')){ const oc=ptgContrato(); if(oc&&typeof ptoAbre==='function') ptoAbre(oc.id); return; }
    const po=t.closest('[data-pto-abre]'); if(po&&typeof ptoAbre==='function'){ const q=String(po.getAttribute('data-pto-abre')).split('|'); ptoAbre(q[0],q[1]+'|'+q[2]); return; }
    if(t.closest('[data-ptg-id]')){ abreIdentidade('lançar as suas horas em projeto de parceiro',{ depois:()=>{ recarregaTudo(true); } }); return; }
    const al=t.closest('[data-ptg-aloca]'); if(al){ ptgAbreAloca(al.getAttribute('data-ptg-aloca')); return; }
    const lt=t.closest('[data-ptg-lt]'); if(lt){ ptgLoteBarra(lt.getAttribute('data-ptg-lt')); return; }
    if(t.closest('#ptg-lf-ok')){ ptgLoteForm(); return; }
    const gt=t.closest('[data-goto]'); if(gt&&t.closest('#ptg')){ vaiPara(gt.getAttribute('data-goto')); return; }
    const el=t.closest('[data-ptg-c]'); if(el&&!t.closest('input')){
      if(e.shiftKey&&st.ancora&&st.ancora.dataset.ptgC===el.dataset.ptgC&&el.dataset.ptgC!=='J'){ if(st.edit) ptgFechaEdicao(); ptgSelRect(st.ancora,el); return; }
      if(el.dataset.ptgC==='J') return; ptgLimpaSel(); st.ancora=el; ptgFoca(el); ptgAbreEdicao(el); return; }
    if(!t.closest('#ptg-lote')&&st.sel&&!t.closest('.ptg-datas')) ptgLimpaSel(); });
  cont.addEventListener('mousedown',(e)=>{ if(!ativo()||e.button!==0) return; const st=ptgSt(); const el=e.target.closest&&e.target.closest('[data-ptg-c]'); if(!el||e.target.closest('input')||el.dataset.ptgC==='J'){ return; }
    st.drag={ el, t:el.dataset.ptgC, moved:false }; st.sup=false; if(!e.shiftKey) st.ancora=el; });
  cont.addEventListener('mouseover',(e)=>{ const st=ptgSt(); if(!ativo()||!st.drag) return; const el=e.target.closest&&e.target.closest('[data-ptg-c]'); if(!el||el===st.drag.el||el.dataset.ptgC!==st.drag.t) return;
    if(st.edit) ptgFechaEdicao(); st.drag.moved=true; ptgSelRect(st.drag.el,el); });
  document.addEventListener('mouseup',()=>{ const st=estado.parctime; if(!st||!st.drag) return; if(st.drag.moved){ st.sup=true; setTimeout(()=>{ if(estado.parctime) estado.parctime.sup=false; },50); } st.drag=null; });
  cont.addEventListener('change',(e)=>{ if(!ativo()) return; const st=ptgSt(); const t=e.target;
    if(t.id==='ptg-parc'){ const todos=pcListaR().filter(c=>ptgParcId(c)===t.value); const c=todos.find(x=>pcFrentes(x).length)||todos[0]; if(c){ st.cid=c.id; st.ym=''; st.fid='todos'; st.rolouHoje=false; ptgPinta(); ptgCarrega(false); estadoParaURL(); } return; }
    if(t.id==='ptg-ctr'){ st.cid=t.value; st.ym=''; st.fid='todos'; st.rolouHoje=false; ptgPinta(); ptgCarrega(false); estadoParaURL(); return; }
    if(t.id==='ptg-fds'){ st.fds=!!t.checked; ptgPinta(); return; }
    if(t.id==='ptg-pessoa'){ st.pessoa=t.value; ptgPinta(); return; }
    if(t.matches&&t.matches('[data-ptg-m]')){ const r=ptgTxtParaH(t.value); if(r.erro){ t.classList.add('ptg-bad'); toast(r.erro,'warn'); return; } t.classList.remove('ptg-bad');
      ptgGrava([{ cid:t.dataset.cid, f:t.dataset.f, p:t.dataset.p, d:t.dataset.d, h:r.h }],t.dataset.ptgM,{ origem:'man' }); } });
  cont.addEventListener('keydown',(e)=>{ if(!ativo()) return; const st=ptgSt(); const t=e.target; if(!t||!t.closest) return;
    if(t.matches&&t.matches('input[data-ptg-in]')){
      if(e.key==='Enter'){ e.preventDefault(); ptgConfirma(t,e.shiftKey?'cima':'baixo'); return; }
      if(e.key==='Tab'){ e.preventDefault(); ptgConfirma(t,e.shiftKey?'esq':'dir'); return; }
      if(e.key==='Escape'){ e.preventDefault(); e.stopImmediatePropagation(); const el=ptgFechaEdicao(); if(el) ptgFoca(el); return; }
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault(); ptgConfirma(t,e.key==='ArrowDown'?'baixo':'cima'); return; }
      return; }
    if(t.matches&&t.matches('[data-ptg-m]')&&e.key==='Enter'){ e.preventDefault(); t.blur(); return; }
    const el=t.closest('[data-ptg-c]'); if(!el||t.closest('input')) return; const x=ptgCelKey(el); if(x.t==='J') return;
    const nav={ ArrowDown:'baixo', ArrowUp:'cima', ArrowRight:'dir', ArrowLeft:'esq' }[e.key];
    if(nav){ e.preventDefault(); const alvo=ptgVizinho(x,nav); if(alvo){ if(e.shiftKey&&st.ancora){ ptgSelRect(st.ancora,alvo); } else { ptgLimpaSel(); st.ancora=alvo; } ptgFoca(alvo); } return; }
    if(e.key==='Enter'||e.key==='F2'){ e.preventDefault(); ptgAbreEdicao(el); return; }
    if(e.key==='Delete'||e.key==='Backspace'){ e.preventDefault(); if(st.sel&&st.sel.cells.length>1){ ptgLoteBarra('auto'); return; } if(!el.classList.contains('ptg-ro')){ const antes=ptgValorAtual(el); if(antes!=null||el.classList.contains('ptg-exc')) ptgGrava([{ cid:x.cid, f:x.f, p:x.p, d:x.d, h:null }],x.t,{ origem:'man' }); } return; }
    if(e.key==='Escape'&&st.sel){ ptgLimpaSel(); return; }
    if(/^[0-9,.:]$/.test(e.key)&&!e.ctrlKey&&!e.metaKey&&!e.altKey){ e.preventDefault(); ptgAbreEdicao(el,e.key); return; } });
  cont.addEventListener('focusin',(e)=>{ if(!ativo()) return; const el=e.target.closest&&e.target.closest('[data-ptg-c]'); if(!el||el.dataset.ptgC==='J') return; const root=document.getElementById('ptg'); if(!root) return;
    const velho=root.querySelector('[data-ptg-c][tabindex="0"]'); if(velho&&velho!==el) velho.setAttribute('tabindex','-1'); el.setAttribute('tabindex','0'); ptgSt().foco=ptgCelKey(el); });
  cont.addEventListener('focusout',(e)=>{ if(!ativo()) return; const t=e.target; if(!t.matches||!t.matches('input[data-ptg-in]')) return; const st=ptgSt(); if(!st.edit) return;
    // clique fora do editor: confirma o que foi digitado (como planilha); se o valor é inválido, descarta e avisa
    setTimeout(()=>{ const inp=document.querySelector('#ptg input[data-ptg-in]'); if(!inp||inp!==t||document.activeElement===inp) return; if(ptgSt().edit&&!ptgConfirma(inp,'fica')){ ptgFechaEdicao(); } },0); });
  document.getElementById('modal').addEventListener('click',(e)=>{ if(e.target.closest&&e.target.closest('#ptg-al-ok')) ptgAlocaOk(); });   // o ＋ Alocar vive no modal, fora do #conteudo
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden'){ if(estado.parctime&&estado.parctime.tSalva) ptgSalvaPrev(); return; }
    if(!ativo()) return; const st=ptgSt(); const jan=ptgJanela(); if(!jan) return; const ult=Math.max(0,...Object.values(st.lido||{}).map(Number)); if(Date.now()-ult>60*1000) ptgCarrega(true); });
  window.addEventListener('pagehide',()=>{ if(estado.parctime&&estado.parctime.tSalva) ptgSalvaPrev(); });
  window.addEventListener('beforeunload',()=>{ if(estado.parctime&&estado.parctime.tSalva) ptgSalvaPrev(); });
})();
