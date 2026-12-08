// ===========================================================================
// 16n — 🛡 Painel do AMS (prefixo amp) — 2026-12-08, a pedido do usuário: "deixe primeiro explícito a área de AMS do Dexterity Negócio,
// isso aqui deve ser outro processo e hoje está tudo junto bagunçado".
// UMA tela que responde "quais são os meus AMS, de clientes e de parceiros, e como está o ciclo de cada um":
//   • 🏢 AMS de clientes (cfg.contratos com tipo 'ams', inclusive o que ainda não tem projeto): cliente, projetos, apuração, ciclo
//     vigente, pacote (horas/ciclo, mínimo, teto), consumo do ciclo (lido SÓ sob demanda, 1 leitura de /api/tempo) e o ciclo anterior.
//   • 🤝 AMS de parceiros (frentes 🛠️ dos contratos de parceria): estimativa, ciclo corrente e o estado dele — previsto · ◇ pré · ✔ apurado.
// Só leitura + atalhos: NENHUM salvaCfg aqui, e os leitores não criam objeto na cfg. Quem grava é o 🏢/🤝/＋ Incluir projeto.
// A tela de hoje (🧮 Apuração por ciclo = renderAMS, 16) continua sendo o lugar de apurar; o cadastro segue em 🏢 Clientes e 🤝 Parceiros.
// Contrato público: renderAmsPainel() · amp* internos · estado.amp = { tempo, lendo, erro }.
// ===========================================================================
const AMP_MAX_DIAS=124;            // janela máxima da leitura de consumo (ciclo maior que isso: "abra a apuração")
const AMP_TTL_MS=5*60*1000;        // a leitura vale 5 min no painel

const ampVeFin=()=>{ try{ return typeof clfVeFin==='function'?clfVeFin():false; }catch(e){ return false; } };
const ampDt=(d)=>/^\d{4}-\d{2}-\d{2}/.test(String(d||''))?dataBR(String(d).slice(0,10)):'';
const ampH=(n)=>{ const v=Math.round((Number(n)||0)*10)/10; return v.toLocaleString('pt-BR')+'h'; };
const ampR=(v)=>(typeof fmtBRL==='function')?fmtBRL(v):'R$ '+(Number(v)||0).toFixed(2);
function ampDias(a,b){ const p=(s)=>Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10)); return Math.round((p(b)-p(a))/86400000); }
function ampIdAtual(){ try{ const i=(typeof idApontar==='function')?idApontar():null; return (i&&i.accountId)||''; }catch(e){ return ''; } }
function ampEstado(){ if(!estado.amp||typeof estado.amp!=='object') estado.amp={ tempo:null, lendo:false, erro:'' }; return estado.amp; }
function ampAberto(){ return estado.vista==='amspainel'&&!!document.getElementById('amp'); }

// ---- dados (leitores: não criam nada na cfg) ----
function ampClientes(){ const L=Array.isArray(cfg.contratos)?cfg.contratos:[]; return L.filter(c=>ctItemValido(c)&&c.tipo==='ams'); }
function ampEncerrado(c,hoje){ return !!(c&&c.fim&&/^\d{4}-\d{2}-\d{2}/.test(c.fim)&&c.fim.slice(0,10)<hoje); }
function ampTemProj(c){ return Array.isArray(c&&c.projetos)&&c.projetos.length>0; }
// A janela da leitura de consumo: do começo do ciclo vigente mais antigo (entre os de ciclo curto) até hoje.
function ampJanela(){ const hoje=hojeSP(); let de='';
  ampClientes().forEach(c=>{ if(!ampTemProj(c)) return; let cyc; try{ cyc=amsCicloVigente(c,hoje); }catch(e){ return; }
    if(ampDias(cyc.start,hoje)>AMP_MAX_DIAS) return; if(!de||cyc.start<de) de=cyc.start; });
  return de?{ de, ate:hoje }:null; }
function ampTempoValido(){ const A=ampEstado(); const T=A.tempo; if(!T) return null; if(T.a!==ampIdAtual()) return null; return T; }
function ampCobre(T,cyc,hoje){ return !!(T&&T.de<=cyc.start&&T.ate>=(cyc.end<hoje?cyc.end:hoje)); }

// ---- leitura sob demanda ----
function ampLer(){ const A=ampEstado(); if(A.lendo) return; const J=ampJanela();
  if(!J){ try{ toast('Nenhum AMS com projeto e ciclo curto para ler.','warn'); }catch(e){} return; }
  const T=ampTempoValido();
  if(T&&T.de<=J.de&&T.ate>=J.ate&&(Date.now()-T.t)<AMP_TTL_MS){ try{ toast(`O consumo foi lido às ${new Date(T.t).toTimeString().slice(0,5)} — espere 5 min para ler de novo.`); }catch(e){} return; }
  A.lendo=true; A.erro=''; const a0=ampIdAtual(); ampRender();
  const nc=(typeof tkNocacheHoras==='function'&&tkNocacheHoras())?'&nocache=1':'';
  fetch(`/api/tempo?desde=${encodeURIComponent(J.de)}&ate=${encodeURIComponent(J.ate)}${nc}`).then(r=>r.json()).then(j=>{
    if(j&&j.erro) throw new Error(String(j.erro));
    const m=(j&&j.meta)||{}; if(m.janela&&m.janela!=='custom') throw new Error('o servidor devolveu outra janela de datas — tente de novo');
    if(a0!==ampIdAtual()) return;   // trocou de identidade durante a leitura
    A.tempo={ de:J.de, ate:J.ate, wl:Array.isArray(j.worklogs)?j.worklogs:[], t:Date.now(), a:a0 };
  }).catch(e=>{ A.erro=String((e&&e.message)||e||'falha na leitura'); }).finally(()=>{ A.lendo=false; if(ampAberto()) ampRender(); });
}

// ---- 🏢 AMS de clientes ----
function ampConsumoHTML(c,cyc,hoje){ const A=ampEstado();
  if(!ampTemProj(c)) return '<span class="muted">—</span>';
  if(ampDias(cyc.start,hoje)>AMP_MAX_DIAS) return `<span class="muted">ciclo longo (${ampDias(cyc.start,hoje)} dias) — veja na <button type="button" class="lnk" data-amp-apurar="${escA(c.id)}">🧮 Apuração</button></span>`;
  if(A.lendo) return '<span class="muted">lendo as horas do ciclo…</span>';
  const T=ampTempoValido();
  if(!T||!ampCobre(T,cyc,hoje)){
    return `${A.erro?`<span class="amp-erro">⚠ não consegui ler: ${esc(A.erro)}</span> `:''}<button type="button" class="btn" data-amp-ler>↻ ler o consumo</button>`; }
  const cons=amsConsumoCiclo(c,cyc,T.wl); const pool=amsHorasCiclo(c); const h=cons.segFat/3600; const pctv=pool?Math.round(h/pool*100):0;
  const risco=pool?(h>=pool?'est':(pctv>=85?'ris':'ok')):'ok'; const w=pool?Math.min(100,h/pool*100):0;
  const tag=risco==='est'?'<span class="rc2-tag est">esgotado</span>':(risco==='ris'?'<span class="rc2-tag ris">em risco</span>':'');
  const naoFat=Math.max(0,(cons.seg-cons.segFat)/3600);
  return `<div class="amp-cons"><div class="amp-bar" role="img" aria-label="${escA(pctv+'% do pacote')}"><i class="amp-bar-${risco}" style="width:${w.toFixed(1)}%"></i></div>
    <div><b>${esc(ampH(h))}</b> faturáveis${pool?` de <b>${esc(ampH(pool))}</b> (${pctv}%)`:''} ${tag}${naoFat>0.05?` <span class="muted small">· +${esc(ampH(naoFat))} não faturáveis</span>`:''}</div></div>`; }
function ampAnteriorHTML(c,cyc){ if(!cyc||cyc.n<=1) return '<span class="muted">primeiro ciclo do contrato</span>';
  let ant; try{ ant=amsCicloVigente(c,diaAntes(cyc.start)); }catch(e){ return '<span class="muted">—</span>'; }
  const fat=amsCicloFaturado(c,ant); const rot=esc(amsLabelCiclo(ant));
  return fat?`<span class="amp-ok">✔ ${rot} faturado</span>`:`<span class="amp-av">⚠ ${rot} ainda não faturado</span> <button type="button" class="btn" data-amp-apurar="${escA(c.id)}" data-amp-ref="${escA(ant.start)}">apurar</button>`; }
function ampLinhaClienteHTML(c,hoje,fin){
  const cod=esc(ctCodCli(c)); const enc=ampEncerrado(c,hoje);
  let cyc=null; try{ cyc=amsCicloVigente(c,hoje); }catch(e){ cyc=null; }
  const projs=ampTemProj(c)?projChipsFicha(c.projetos):'<span class="amp-av">sem projeto do Jira — o AMS não entra em nenhuma conta até incluir um</span>';
  const pool=amsHorasCiclo(c); const minM=Number(c.minMes)||0, tetoM=Number(c.tetoMes)||0;
  const pacote=[pool?`<b>${esc(ampH(pool))}</b>/ciclo`:'<span class="muted">sem horas por ciclo</span>', minM?`mín. ${esc(ampH(minM))}/mês`:'', tetoM?`teto ${esc(ampH(tetoM))}/mês`:'', c.bancoHoras!==false?'banco de horas':'sem banco de horas'].filter(Boolean).join(' · ');
  const fin1=fin&&Number(c.valorHora)?` · valor-hora ${esc(ampR(c.valorHora))}${pool?` · pacote ${esc(ampR(pool*Number(c.valorHora)))}/ciclo`:''}`:'';
  const cicloTxt=cyc?`<b>${esc(amsLabelCiclo(cyc))}</b> · ${esc(ampDt(cyc.start))} → ${esc(ampDt(cyc.end))} <span class="muted small">(ciclo ${cyc.n})</span>`:'<span class="muted">—</span>';
  return `<div class="amp-row${enc?' amp-enc':''}" data-amp-ct="${escA(c.id)}">
    <div class="amp-r-top"><span class="badge ct-cod">${cod}</span> <strong>${esc(c.cliente||'(sem nome)')}</strong> <span class="badge">${esc(amsLabelApur(c.apuracao||'trimestral'))}</span>${enc?' <span class="badge">encerrado</span>':''}</div>
    <div class="amp-r-proj">${projs} <button type="button" class="btn" data-ipj-abre data-ipj-ct="${escA(c.id)}">＋ projeto</button></div>
    <div class="amp-r-grid">
      <div><span class="amp-k">Ciclo vigente</span><div>${cicloTxt}</div></div>
      <div><span class="amp-k">Pacote</span><div>${pacote}${fin1}</div></div>
      <div><span class="amp-k">Consumo do ciclo</span><div>${ampConsumoHTML(c,cyc||{start:hoje,end:hoje,meses:[]},hoje)}</div></div>
      <div><span class="amp-k">Ciclo anterior</span><div>${ampAnteriorHTML(c,cyc)}</div></div>
    </div>
    <div class="amp-r-acoes"><button type="button" class="btn primario" data-amp-apurar="${escA(c.id)}">🧮 Apurar o ciclo</button> <button type="button" class="btn" data-amp-edit="${escA(c.id)}">✏️ editar o contrato</button></div>
  </div>`; }
function ampBlocoClientesHTML(hoje,fin){ const L=ampClientes(); const J=ampJanela(); const T=ampTempoValido();
  const ordem=L.slice().sort((a,b)=>(ampEncerrado(a,hoje)?1:0)-(ampEncerrado(b,hoje)?1:0)||String(ctCodCli(a)).localeCompare(String(ctCodCli(b))));
  const linhas=ordem.map(c=>{ try{ return ampLinhaClienteHTML(c,hoje,fin); }catch(e){ return `<div class="amp-row"><span class="amp-av">⚠ não consegui montar este contrato (${esc(String((e&&e.message)||e))}).</span> <button type="button" class="btn" data-amp-edit="${escA((c&&c.id)||'')}">✏️ editar</button></div>`; } }).join('');
  const lido=T?` <span class="muted small" data-amp-lido>lido às ${esc(new Date(T.t).toTimeString().slice(0,5))}</span>`:'';
  const ler=J?`<button type="button" class="btn" data-amp-ler>${T?'↻ atualizar o consumo':'↻ ler o consumo de todos'}</button>${lido}`:'';
  return `<div class="card full amp-bloco" data-amp-bloco="clientes"><div class="amp-b-cab"><h3>🏢 AMS de clientes <span class="badge">${L.length}</span></h3>${ler}</div>
    ${L.length?linhas:'<div class="empty">Nenhum contrato AMS de cliente ainda. <button type="button" class="btn primario" data-amp-novo>＋ Novo contrato AMS</button></div>'}</div>`; }

// ---- 🤝 AMS de parceiros ----
function ampEstadoFrente(c,f){ let R=null, ym='', P=null;
  try{ ym=pcYmDaData(c,hojeSP()); P=pcPeriodo(c,ym); R=pcFrPeriodo(c,f,P); }catch(e){ R=null; }
  return { R, ym, P }; }
function ampRotFonte(R){ if(!R) return ['','sem leitura','nd']; if(R.pre) return ['◇','pré-apuração pelo Jira','pre']; if(R.fonte==='apur') return ['✔','apurado','apur']; if(R.fonte==='parcial') return ['◐','apurado em parte','parcial']; if(R.fonte==='timesheet') return ['🗓','apurado pelo timesheet','apur']; return ['','previsto','prev']; }
function ampLinhaParceiroHTML(c,f,hoje,fin){
  const cod=esc(typeof ipjCodPc==='function'?ipjCodPc(c):(c.cod||'')); const par=pcParceiroDe(c); const nomePar=(par&&par.nome)||c.consultoria||'';
  const E=ampEstadoFrente(c,f); const R=E.R; const rot=ampRotFonte(R); const proj=String(f.proj||'').trim();
  const enc=ampEncerrado(c,hoje); const est=Number(f.estMes)||0;
  const projTxt=proj?projChipsFicha([proj]):`<span class="amp-av">sem projeto do Jira</span> <button type="button" class="btn" data-ipj-abre data-ipj-pc="${escA(c.id)}" data-ipj-fid="${escA(f.id)}" data-ipj-tipo="ams">🔗 vincular</button>`;
  const ciclo=E.P?`<b>${esc(labelMesAbbr(E.ym))}</b> · ${esc(ampDt(E.P.ini))} → ${esc(ampDt(E.P.fim))}`:'<span class="muted">—</span>';
  const est1=R?`<span class="amp-fonte amp-f-${rot[2]}" data-amp-fonte="${escA(rot[2])}" data-tip="${escA(rot[1])}">${rot[0]?esc(rot[0])+' ':''}${esc(rot[2]==='prev'?'previsto':rot[1])}</span> <b>${esc(ampH(R.h))}</b>${fin&&R.v?` · ${esc(ampR(R.v))}`:''}`:'<span class="muted">não consegui calcular o ciclo</span>';
  const pre=(proj&&typeof ppaAbre==='function')?`<button type="button" class="btn" data-amp-pre="${escA(c.id+'|'+f.id+'|'+E.ym)}">◇ Pré-apurar pelo Jira</button> `:'';
  return `<div class="amp-row${enc?' amp-enc':''}" data-amp-fr="${escA(c.id+'|'+f.id)}">
    <div class="amp-r-top"><span class="badge ct-cod">${cod}</span> <strong>${esc(nomePar)}</strong> <span class="badge">🛠️ ${esc(pcFrNome(f))}</span>${enc?' <span class="badge">encerrado</span>':''}</div>
    <div class="amp-r-proj">${projTxt}</div>
    <div class="amp-r-grid">
      <div><span class="amp-k">Estimativa</span><div>${est?`<b>${esc(ampH(est))}</b>/mês`:'<span class="muted">sem estimativa mensal</span>'}</div></div>
      <div><span class="amp-k">Ciclo corrente</span><div>${ciclo}</div></div>
      <div><span class="amp-k">Vai para a nota</span><div>${est1}</div></div>
    </div>
    <div class="amp-r-acoes">${pre}<button type="button" class="btn" data-amp-pc="${escA(c.id)}">🤝 abrir o contrato</button> <button type="button" class="btn" data-ipj-abre data-ipj-pc="${escA(c.id)}" data-ipj-tipo="ams">＋ projeto AMS</button></div>
  </div>`; }
function ampBlocoParceirosHTML(hoje,fin){ const linhas=[];
  pcListaR().forEach(c=>{ pcFrentes(c).forEach(f=>{ if(pcFrTipo(f)!=='ams') return; linhas.push({ c, f, enc:ampEncerrado(c,hoje) }); }); });
  linhas.sort((a,b)=>(a.enc?1:0)-(b.enc?1:0));
  const html=linhas.map(x=>{ try{ return ampLinhaParceiroHTML(x.c,x.f,hoje,fin); }catch(e){ return `<div class="amp-row"><span class="amp-av">⚠ não consegui montar esta frente (${esc(String((e&&e.message)||e))}).</span></div>`; } }).join('');
  return `<div class="card full amp-bloco" data-amp-bloco="parceiros"><div class="amp-b-cab"><h3>🤝 AMS de parceiros <span class="badge">${linhas.length}</span></h3>
    <span class="muted small">o cadastro (contrato, valor-hora, equipe, Odoo) continua em 🤝 Parceiros</span></div>
    ${linhas.length?html:'<div class="empty">Nenhuma frente 🛠️ AMS nos contratos de parceria. Em <button type="button" class="lnk" data-goto="parcerias">🤝 Parceiros</button>, o <b>＋ Incluir projeto</b> deixa escolher 🛠️ AMS.</div>'}</div>`; }

function ampComoHTML(){ return `<details class="amp-como" id="amp-como"><summary>📖 Como o AMS funciona aqui</summary><div class="amp-como-corpo">
    <p><b>Cliente direto × via parceiro.</b> O AMS de um <b>cliente</b> é um contrato de sustentação com um <b>pacote de horas por ciclo</b> (mensal, trimestral, semestral ou anual): só as horas <b>faturáveis</b> consomem o pacote e o que passa é excedente. O AMS de um <b>parceiro</b> é uma frente 🛠️ do contrato de parceria, paga pelas <b>horas atendidas no mês</b> — a estimativa mensal vale até a planilha oficial do parceiro chegar.</p>
    <p><b>Ciclo de apuração × ciclo de faturamento.</b> O ciclo de apuração é o do pacote do AMS (começa na vigência do contrato); o ciclo de faturamento é o da nota do cliente (🗓 em 📑 Contratos › 🏢 Clientes). Podem ser diferentes.</p>
    <p><b>Mínimo e teto mensais</b> avisam o mês abaixo do mínimo ou acima do teto dentro do ciclo. <b>Faturável</b> vem do tipo do chamado (o do ticket principal, com as sub-tarefas somadas).</p>
    <p><b>Onde está cada coisa:</b> o cadastro do AMS de cliente é em <button type="button" class="lnk" data-goto="admin">📑 Contratos › 🏢 Clientes</button>; o de parceiro, em <button type="button" class="lnk" data-goto="parcerias">🤝 Parceiros</button>; a apuração do ciclo (banco de horas, chamados, PDF) é a <button type="button" class="lnk" data-goto="ams">🧮 Apuração por ciclo</button>; a bolsa de horas e os projetos de escopo fechado, em <button type="button" class="lnk" data-goto="receita">💰 Bolsa de horas & projetos</button>.</p>
    <p class="muted small">Esta tela só lê: nada aqui grava a configuração. O ＋ Incluir projeto e o ✏️ abrem o fluxo de sempre, que pede o botão para gravar.</p></div></details>`; }

function ampHTML(){ const hoje=hojeSP(); const fin=ampVeFin(); let cl='', pa='';
  try{ cl=ampBlocoClientesHTML(hoje,fin); }catch(e){ cl=`<div class="card full amp-bloco" data-amp-bloco="clientes"><h3>🏢 AMS de clientes</h3><div class="amp-av">⚠ Não consegui montar este bloco (${esc(String((e&&e.message)||e))}). Nada foi alterado.</div></div>`; }
  try{ pa=ampBlocoParceirosHTML(hoje,fin); }catch(e){ pa=`<div class="card full amp-bloco" data-amp-bloco="parceiros"><h3>🤝 AMS de parceiros</h3><div class="amp-av">⚠ Não consegui montar este bloco (${esc(String((e&&e.message)||e))}). Nada foi alterado.</div></div>`; }
  return `<div class="amp-tela vw-amspainel" id="amp">
    <div class="card full amp-cab"><h2>🛡 AMS · contratos de sustentação, ciclo e apuração</h2>
      <p class="muted small">AMS de cliente = pacote de horas por ciclo · AMS de parceiro = horas atendidas no mês. Aqui estão os dois, com o ciclo de cada um; o cadastro continua em 🏢 Clientes e 🤝 Parceiros.</p>
      <div class="amp-acoes"><button type="button" class="btn primario" data-amp-novo>＋ Novo contrato AMS</button> <button type="button" class="btn" data-ipj-abre data-ipj-so="ams">＋ Incluir projeto em um AMS</button>
        <button type="button" class="btn" data-amp-apurar="">🧮 Apuração por ciclo</button></div></div>
    ${cl}${pa}${ampComoHTML()}</div>`; }

function ampRender(){ const cont=document.getElementById('conteudo'); if(!cont||estado.vista!=='amspainel') return;
  const y=window.scrollY||0; const aberto=!!(document.getElementById('amp-como')||{}).open;
  const foco=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('[data-amp-ct],[data-amp-fr]'); const focoId=foco?(foco.getAttribute('data-amp-ct')||foco.getAttribute('data-amp-fr')):'';
  cont.replaceChildren(el(ampHTML()));
  const d=document.getElementById('amp-como'); if(d&&aberto) d.open=true;
  if(y) window.scrollTo(0,y);
  if(focoId){ const r=cont.querySelector(`[data-amp-ct="${focoId}"],[data-amp-fr="${focoId}"]`); const b=r&&r.querySelector('button'); if(b) try{ b.focus({preventScroll:true}); }catch(e){} } }
function renderAmsPainel(){ if(estado.vista!=='amspainel') return; ampEstado(); ampRender(); }

// ---- ações (só navegação: nada grava) ----
document.addEventListener('click',(e)=>{ const t=e.target.closest&&e.target.closest('#amp [data-amp-novo],#amp [data-amp-ler],#amp [data-amp-apurar],#amp [data-amp-edit],#amp [data-amp-pre],#amp [data-amp-pc]'); if(!t) return;
  if(estado.vista!=='amspainel') return;
  if(t.hasAttribute('data-amp-novo')){ const ad=estado.admin; ad.novo=true; ad.editId=null; ad.dup=null; ad.form=null; ad.tipoIni='ams'; vaiPara('admin'); setTimeout(()=>{ try{ if(typeof ctVaiProForm==='function') ctVaiProForm(); }catch(x){} },60); return; }
  if(t.hasAttribute('data-amp-ler')){ ampLer(); return; }
  if(t.hasAttribute('data-amp-apurar')){ const id=t.getAttribute('data-amp-apurar'); const am=estado.ams; if(id) am.sel=id; am.ref=t.getAttribute('data-amp-ref')?String(t.getAttribute('data-amp-ref')).slice(0,7)+'-15':''; vaiPara('ams'); return; }
  if(t.hasAttribute('data-amp-edit')){ const id=t.getAttribute('data-amp-edit'); if(!id) return; const ad=estado.admin; ad.editId=id; ad.dup=null; ad.novo=false; vaiPara('admin'); setTimeout(()=>{ try{ if(typeof ctVaiProForm==='function') ctVaiProForm(); }catch(x){} },60); return; }
  if(t.hasAttribute('data-amp-pre')){ const [cid,fid,ym]=String(t.getAttribute('data-amp-pre')).split('|'); if(typeof ppaAbre==='function') ppaAbre(cid,fid,ym); return; }
  if(t.hasAttribute('data-amp-pc')){ const id=t.getAttribute('data-amp-pc'); const st=estado.parcerias; st.aba={ id, qual:'proj' }; st.destaque=id; vaiPara('parcerias'); return; }
});
