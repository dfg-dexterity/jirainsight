// Jira Insights · 16k · 🧹 HORAS ÓRFÃS DA 🗓 GRADE DO PARCEIRO (R299, 2026-12-06). Prefixo `pto`.
// "Órfã" = hora lançada no realizado que a grade já não enxerga: o PROJETO saiu do contrato, o PROFISSIONAL saiu da equipe ou ele
// não tem mais trecho naquele projeto. O servidor só aceita lançar em projeto que existe e pessoa alocada, então não havia como limpar.
// Aqui o gestor/admin/negócio vê as órfãs do contrato, MOVE para outro projeto/pessoa alocados ou APAGA — tudo conferido no servidor
// (api/_lib/parcerias.js › parcOrfas / parcOrfasPlano / parcOrfasExecuta; rota POST /api/config?parc=1 {acao:'orfas'|'orfas-mover'|'orfas-apagar'}).
//
// REGRAS QUE NÃO MUDAM
//   • Mover NUNCA soma sobre um dia em que o destino já tem horas: esse dia fica órfão e a prévia diz. A prévia ("N vão · M ficam") vem do
//     SERVIDOR (dry:true) — a tela não refaz a conta. Apagar guarda uma cópia na lixeira do servidor antes (sem tela de restaurar: R300).
//   • A apuração do ciclo (`c.apur`, na cfg) NÃO muda quando as horas mudam: ciclo já apurado mostra o aviso e a pessoa reapura na grade.
//   • Nada é gravado antes do botão de confirmar; apagar exige marcar a caixa "entendi". Gestor/admin mexem em ciclo apurado; negócio, não.
//   • Resposta que chega com o modal fechado (ou de outra abertura) não redesenha nada (ptoAberto + seq). Nome de projeto/pessoa: SEMPRE por esc().
//   • Esta tela NÃO toca o motor da grade (pcGradeCalc), o 16b, o importador 16e nem a apuração.
let _pto=null;     // estado do modal aberto: { cid, seq, carregando, erro, orfas, total, mov:{f,p,df,dp,previa}|null, apg:{f,p,ciente}|null, ocupado, resultado, foco }
let _ptoSeq=0;
const PTO_MOTIVO={ frente:'Projeto removido do contrato', pessoa:'Profissional removido da equipe', aloc:'Profissional sem alocação neste projeto' };
const PTO_COD_MOTIVO={ ocupado:'o destino já tinha horas no dia', vigencia:'fora da vigência do contrato', soma:'a soma do dia passaria de 24 h', apurado:'ciclo já apurado (só gestor/admin)' };
const ptoH=(h)=>{ const m=Math.round((Number(h)||0)*100)/100; return m.toLocaleString('pt-BR',{maximumFractionDigits:2}); };
const ptoDia=(d)=>{ const s=String(d||''); return /^\d{4}-\d{2}-\d{2}$/.test(s)?s.slice(8,10)+'/'+s.slice(5,7):s; };
const ptoPodeApurar=()=>{ try{ return papeisDe().some(p=>p==='gestor'||p==='admin'); }catch(e){ return false; } };
const ptoPodeVer=()=>{ try{ return !!idApontar()&&papeisDe().some(p=>p==='gestor'||p==='admin'||p==='negocio'); }catch(e){ return false; } };
function ptoAberto(){ const m=document.getElementById('modal'); return !!(_pto&&m&&!m.hidden&&document.getElementById('pto')); }
// ---------- nomes ----------
function ptoNomeProj(c, f){ const x=pcFrente(c,f); return x?esc(pcFrNome(x)):`<i>projeto removido</i> <span class="muted small">(${esc(f)})</span>`; }
function ptoNomeProjTxt(c, f){ const x=pcFrente(c,f); return x?pcFrNome(x):'projeto removido ('+f+')'; }
function ptoRecDe(c, p){ return pcEquipeR(c).find(r=>pcPid(r)===p)||null; }
function ptoNomePessoaTxt(c, p){ const r=ptoRecDe(c,p); if(r) return pcNomeRec(r); if(String(p).startsWith('rc:')) return 'recurso removido ('+p.slice(3)+')'; const n=(typeof nomePessoaDe==='function')?nomePessoaDe(p):p; return n&&n!==p?n:'recurso removido ('+p+')'; }
function ptoNomePessoa(c, p){ const r=ptoRecDe(c,p); if(r) return esc(pcNomeRec(r)); const n=(!String(p).startsWith('rc:')&&typeof nomePessoaDe==='function')?nomePessoaDe(p):p; return (n&&n!==p)?esc(n):`<i>recurso removido</i> <span class="muted small">(${esc(String(p).replace(/^rc:/,''))})</span>`; }
// ---------- o que a MEMÓRIA já sabe (sem ler nada): células do realizado desenhado cujo projeto/pessoa/trecho não bate ----------
function ptoContaMemoria(c, real){ if(!c||!real||typeof real!=='object') return 0; const fs=new Set(pcFrentes(c).map(f=>f.id)); let n=0;
  Object.keys(real).forEach(k=>{ const [f,p,d]=String(k).split('|'); if(!f||!p||!/^\d{4}-\d{2}-\d{2}$/.test(d||'')) return;
    if(!fs.has(f)){ n++; return; } const r=ptoRecDe(c,p); if(!r){ n++; return; }
    if(!(Array.isArray(r.regras)?r.regras:[]).some(x=>x&&x.fr===f)) n++; });
  return n; }
function ptoBotaoHTML(c, real){ if(!c||!ptoPodeVer()) return ''; const n=ptoContaMemoria(c,real);
  return `<button type="button" class="btn pto-btn" data-ptg-orfas="1" data-tip="Horas lançadas em projeto removido, profissional removido ou sem alocação: mover ou apagar">🧹 Órfãos${n?` <span class="badge ms-b-atra" data-pto-n="1">${n}</span>`:''}</button>`; }
function ptoSeloHTML(cid, L){ const txt='fora da equipe'; const tip='Há horas lançadas, mas a pessoa não está alocada neste projeto';
  if(!ptoPodeVer()) return `<span class="badge ms-b-atra" title="${escA(tip)}">${txt}</span>`;
  return `<button type="button" class="badge ms-b-atra pto-selo" data-pto-abre="${escA(cid+'|'+L.fid+'|'+L.pid)}" title="${escA(tip+' — toque para mover ou apagar')}">${txt}</button>`; }
// ---------- abrir / ler ----------
function ptoAbre(cid, filtro){ const c=pcDe(cid); if(!c){ toast('Contrato não encontrado.','warn'); return; }
  if(!idApontar()){ abreIdentidade('ver e tratar as horas órfãs da grade',{ depois:()=>ptoAbre(cid,filtro) }); return; }
  if(!ptoPodeVer()){ toast('Só gestor, admin ou negócio tratam as horas órfãs.','warn'); return; }
  _pto={ cid, seq:++_ptoSeq, carregando:true, erro:'', orfas:null, total:null, mov:null, apg:null, ocupado:false, resultado:null, foco:String(filtro||'') };
  abreModal('<div class="pto" id="pto" data-pto-raiz="1"></div>'); ptoPinta(); ptoCarrega(); }
async function ptoPost(corpo){ const r=await fetch('/api/config?parc=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify(corpo) }); const j=await r.json().catch(()=>null); return { r, j }; }
async function ptoCarrega(){ const meu=_pto; if(!meu) return; meu.carregando=true; meu.erro=''; ptoPinta();
  try{ const { r, j }=await ptoPost({ acao:'orfas', contrato:meu.cid });
    if(_pto!==meu||!ptoAberto()) return;
    if(!r.ok||!j||!j.ok) throw new Error((j&&j.erro)||'Não consegui ler as horas órfãs.');
    meu.orfas=Array.isArray(j.orfas)?j.orfas:[]; meu.total=j.total||{ n:0, h:0 };
    if(meu.foco){ const q=meu.foco.split('|'); if(!meu.orfas.some(o=>o.f===q[0]&&o.p===q[1])) meu.foco=''; }
  }catch(e){ if(_pto!==meu||!ptoAberto()) return; meu.erro=String(e&&e.message||e).slice(0,200); }
  meu.carregando=false; ptoPinta(); }
// ---------- desenhar ----------
function ptoPeriodo(o){ return o.de===o.ate?ptoDia(o.de):`${ptoDia(o.de)}–${ptoDia(o.ate)}`; }
function ptoLinhaHTML(c, o){ const k=o.f+'|'+o.p; const foco=_pto.foco===k;
  return `<tr class="pto-l${foco?' pto-foco':''}" data-pto-l="${escA(k)}">
    <td data-l="Projeto">${ptoNomeProj(c,o.f)}</td><td data-l="Profissional">${ptoNomePessoa(c,o.p)}</td>
    <td data-l="Por quê">${esc(PTO_MOTIVO[o.motivo]||o.motivo)}</td><td class="num" data-l="Células">${o.n}</td><td class="num" data-l="Horas">${esc(ptoH(o.h))}</td>
    <td data-l="Período">${esc(ptoPeriodo(o))}${o.apurados>0?` <span class="badge ms-b-atra" title="Tem horas em ciclo já apurado">⚠ ${o.apurados} apurada${o.apurados>1?'s':''}</span>`:''}</td>
    <td class="pto-ac" data-l="Ação"><button type="button" class="btn" data-pto-mover="${escA(k)}" ${_pto.ocupado?'disabled':''}>↪ Mover</button> <button type="button" class="btn" data-pto-apagar="${escA(k)}" ${_pto.ocupado?'disabled':''}>🗑 Apagar</button></td></tr>`; }
function ptoMoverHTML(c, o){ const m=_pto.mov; const fs=pcFrentes(c);
  const pessoas=(m.df?pcEquipeR(c).filter(r=>(Array.isArray(r.regras)?r.regras:[]).some(x=>x&&x.fr===m.df)):[]);
  const pv=m.previa; let prev='';
  if(!m.df||!m.dp) prev='<span class="muted">Escolha o projeto e a pessoa de destino.</span>';
  else if(!pv||pv.carregando) prev='<span class="muted">Conferindo no servidor…</span>';
  else if(pv.erro) prev=`<span class="erro">${esc(pv.erro)}</span>`;
  else { const por={}; (pv.ficam||[]).forEach(x=>{ por[x.codigo]=(por[x.codigo]||0)+1; });
    const motivos=Object.keys(por).map(k2=>`${por[k2]} ${esc(PTO_COD_MOTIVO[k2]||k2)}`).join('; ');
    prev=`<b>${pv.vao} vão</b> (${esc(ptoH(pv.h))} h) · <b>${(pv.ficam||[]).length} ficam</b>${motivos?` (${motivos})`:''}${(pv.ficam||[]).length?`<div class="muted small">As que ficam continuam órfãs — o destino nunca recebe soma sobre um dia que já tem horas.</div>`:''}`; }
  const ok=!!(pv&&!pv.carregando&&!pv.erro&&pv.vao>0)&&!_pto.ocupado;
  return `<tr class="pto-form"><td colspan="7"><div class="pto-mov" data-pto-mov="1"><div class="pto-sel"><b>Mover para</b>
      <label>Projeto <select id="pto-f"><option value="">— escolha —</option>${fs.map(f=>`<option value="${escA(f.id)}" ${m.df===f.id?'selected':''}>${esc(pcFrNome(f))}</option>`).join('')}</select></label>
      <label>Profissional <select id="pto-p" ${m.df?'':'disabled'}><option value="">— escolha —</option>${pessoas.map(r=>`<option value="${escA(pcPid(r))}" ${m.dp===pcPid(r)?'selected':''}>${esc(pcNomeRec(r))}</option>`).join('')}</select></label></div>
      ${m.df&&!pessoas.length?'<div class="pto-apur">Ninguém está alocado nesse projeto — aloque o profissional em 🤝 Parceiros antes.</div>':''}
      <div class="pto-previa" data-pto-previa="1" role="status" aria-live="polite">${prev}</div>
      <div class="pto-acoes"><button type="button" class="btn primario" data-pto-confirma="1" ${ok?'':'disabled'}>✔ Mover</button> <button type="button" class="btn" data-pto-cancela="1">Cancelar</button></div></div></td></tr>`; }
function ptoApagarHTML(c, o){ const a=_pto.apg; const podeAp=ptoPodeApurar();
  const apur=o.apurados>0?`<div class="pto-apur">⚠ ${o.apurados} célula${o.apurados>1?'s estão':' está'} em ciclo já apurado: a apuração <b>não muda sozinha</b> — reapure o ciclo na 🗓 grade depois.${podeAp?'':' Sem ser gestor ou admin, essas ficam onde estão.'}</div>`:'';
  return `<tr class="pto-form"><td colspan="7"><div class="pto-apg" data-pto-apg="1"><b>Apagar ${o.n} célula${o.n>1?'s':''} (${esc(ptoH(o.h))} h)</b> de ${ptoNomeProj(c,o.f)} · ${ptoNomePessoa(c,o.p)} (${esc(ptoPeriodo(o))}).
      <div class="muted small">O servidor guarda uma cópia das horas apagadas antes de apagar.</div>${apur}
      <label class="check pto-ciente"><input type="checkbox" data-pto-ciente="1" ${a.ciente?'checked':''}> entendi que as horas saem da grade</label>
      <div class="pto-acoes"><button type="button" class="btn primario" data-pto-apagar-ok="1" ${a.ciente&&!_pto.ocupado?'':'disabled'}>🗑 Apagar</button> <button type="button" class="btn" data-pto-cancela="1">Cancelar</button></div></div></td></tr>`; }
function ptoPinta(){ const el=document.getElementById('pto'); if(!el||!_pto) return; const c=pcDe(_pto.cid);
  if(!c){ el.innerHTML='<div class="aviso">Este contrato não existe mais.</div>'; return; }
  let corpo='';
  if(_pto.carregando&&!_pto.orfas) corpo='<div class="muted" role="status">Lendo as horas lançadas…</div>';
  else if(_pto.erro) corpo=`<div class="erro" role="alert">⚠ ${esc(_pto.erro)} <button type="button" class="btn" data-pto-retry="1">Tentar de novo</button></div>`;
  else if(!_pto.orfas||!_pto.orfas.length) corpo='<div class="pto-vazio" role="status">✔ Nenhuma hora órfã neste contrato — todo lançamento está num projeto que existe, com profissional alocado.</div>';
  else { const linhas=_pto.orfas.map(o=>{ const k=o.f+'|'+o.p; let x=ptoLinhaHTML(c,o);
      if(_pto.mov&&_pto.mov.f===o.f&&_pto.mov.p===o.p) x+=ptoMoverHTML(c,o); else if(_pto.apg&&_pto.apg.f===o.f&&_pto.apg.p===o.p) x+=ptoApagarHTML(c,o); return x; }).join('');
    const apTot=_pto.orfas.reduce((s,o)=>s+(o.apurados||0),0);
    corpo=`<div class="muted small">${_pto.total?`${_pto.total.n} célula${_pto.total.n>1?'s':''} · ${esc(ptoH(_pto.total.h))} h em ${_pto.orfas.length} grupo${_pto.orfas.length>1?'s':''}.`:''} Mover não soma sobre um dia que o destino já tem; apagar guarda uma cópia no servidor.</div>
      ${apTot>0?`<div class="pto-apur">Há horas em ciclo já apurado: a apuração NÃO muda sozinha — reapure o ciclo na 🗓 grade depois de mover ou apagar.</div>`:''}
      <div class="scroll-x"><table class="pto-tab"><thead><tr><th>Projeto</th><th>Profissional</th><th>Por quê</th><th class="num">Células</th><th class="num">Horas</th><th>Período</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>`; }
  const res=_pto.resultado?`<div class="pto-res" role="status">${_pto.resultado}</div>`:'';
  el.innerHTML=`<h3>🧹 Horas órfãs — ${esc(c.consultoria||'')} <span class="muted small">${esc(pcCod(c)||'')}</span></h3>
    <div class="muted small">Horas lançadas na grade em projeto que saiu do contrato, profissional que saiu da equipe ou sem alocação no projeto.</div>
    ${res}${corpo}
    <div class="pto-acoes"><button type="button" class="btn rt-step" data-pto-reler="1" aria-label="Ler de novo">↻</button> <button type="button" class="btn" data-pto-fechar="1">Fechar</button></div>`; }
// ---------- mover ----------
let _ptoTim=null;
async function ptoPrevia(){ const meu=_pto; if(!meu||!meu.mov||!meu.mov.df||!meu.mov.dp) return; const m=meu.mov; const o=(meu.orfas||[]).find(x=>x.f===m.f&&x.p===m.p); if(!o) return;
  m.previa={ carregando:true }; const k=m.df+'|'+m.dp; ptoPintaMov();
  try{ const { r, j }=await ptoPost({ acao:'orfas-mover', contrato:meu.cid, de:{ f:m.f, p:m.p }, para:{ f:m.df, p:m.dp }, n:o.n, dry:true });
    if(_pto!==meu||!ptoAberto()||!meu.mov||meu.mov.df+'|'+meu.mov.dp!==k) return;
    if(!r.ok||!j||!j.ok) m.previa={ erro:(j&&j.erro)||'Não consegui conferir no servidor.' }; else m.previa={ vao:j.vao, h:j.h, ficam:j.ficam||[], apurados:j.apurados||0 };
  }catch(e){ if(_pto!==meu||!ptoAberto()||!meu.mov) return; m.previa={ erro:'Falha de rede ao conferir.' }; }
  ptoPintaMov(); }
// só a linha do formulário muda (a lista e a rolagem ficam)
function ptoPintaMov(){ if(!ptoAberto()) return; const f=document.querySelector('#pto .pto-form'); const c=pcDe(_pto.cid); const m=_pto.mov; if(!f||!c||!m){ ptoPinta(); return; }
  const o=(_pto.orfas||[]).find(x=>x.f===m.f&&x.p===m.p); if(!o){ ptoPinta(); return; }
  const tmp=document.createElement('tbody'); tmp.innerHTML=ptoMoverHTML(c,o); const novo=tmp.firstElementChild; if(!novo){ ptoPinta(); return; }
  const idFoco=document.activeElement&&document.activeElement.id; f.replaceWith(novo); if(idFoco){ const e2=document.getElementById(idFoco); if(e2) try{ e2.focus(); }catch(e){} } }
async function ptoExecuta(modo){ const meu=_pto; if(!meu||meu.ocupado) return; const c=pcDe(meu.cid); const x=modo==='mover'?meu.mov:meu.apg; if(!c||!x) return;
  const o=(meu.orfas||[]).find(g=>g.f===x.f&&g.p===x.p); if(!o) return;
  meu.ocupado=true; ptoPinta();
  const corpo=modo==='mover'?{ acao:'orfas-mover', contrato:meu.cid, de:{ f:x.f, p:x.p }, para:{ f:x.df, p:x.dp }, n:o.n }:{ acao:'orfas-apagar', contrato:meu.cid, de:{ f:x.f, p:x.p }, n:o.n };
  let r, j; try{ ({ r, j }=await ptoPost(corpo)); }catch(e){ r=null; j=null; }
  // O histórico é registrado ANTES de olhar se o modal ainda está aberto: a operação aconteceu no servidor mesmo que a pessoa tenha fechado o modal.
  const quem=`${ptoNomeProjTxt(c,o.f)} · ${ptoNomePessoaTxt(c,o.p)}`; const para=modo==='mover'?`${ptoNomeProjTxt(c,x.df)} · ${ptoNomePessoaTxt(c,x.dp)}`:'';
  const chave=modo==='mover'?'movidas':'apagadas';
  const reg=(n,h,sufixo)=>{ try{ logAcao({ acao:modo==='mover'?'parc-orfas-mover':'parc-orfas-apagar', t:pcCod(c)||'', de:quem.slice(0,120), ...(para?{ para:para.slice(0,120) }:{}), motivo:`${n} células · ${ptoH(h)} h · ${ptoPeriodo(o)}${sufixo||''}` }); }catch(e){} };
  const ok=!!(r&&j&&j.ok);
  const parc=(!ok&&j&&j.parcial&&Number(j.parcial[chave])>0)?j.parcial:null;   // conflito depois de alguns meses gravados: a parte feita também vai ao histórico
  if(ok) reg(j[chave], j.h); else if(parc) reg(parc[chave], parc.h, ' (parcial)');
  const aberto=_pto===meu&&ptoAberto();
  if(parc||ok){ try{ if(estado.vista==='parctime'&&typeof ptgPinta==='function'){ const st=ptgSt(); st.rolouHoje=false; ptgPinta(); if(typeof ptgCarrega==='function') ptgCarrega(true); } }catch(e){} }   // a grade aberta é relida mesmo com o modal fechado
  if(!aberto) return;
  meu.ocupado=false;
  if(!ok){ const nParc=parc?Number(parc[chave]):0;
    meu.resultado=`<div class="erro" role="alert">⚠ ${esc((j&&j.erro)||'Não consegui gravar — tente de novo.')}${nParc?` <b>Parte foi feita: ${nParc} célula${nParc===1?'':'s'}; tente de novo para o resto.</b>`:''}</div>`;
    if(r&&(r.status===409)){ meu.mov=null; meu.apg=null; await ptoCarrega(); return; } ptoPinta(); return; }
  const n=j[chave]; const ficam=j.ficam||[];
  const por={}; ficam.forEach(f=>{ por[f.codigo]=(por[f.codigo]||0)+1; });
  meu.resultado=`<div class="pto-ok">✔ ${n} célula${n===1?'':'s'} ${modo==='mover'?'movida':'apagada'}${n===1?'':'s'} (${esc(ptoH(j.h))} h).${ficam.length?` <b>${ficam.length} ficaram</b> (${Object.keys(por).map(k2=>`${por[k2]} ${esc(PTO_COD_MOTIVO[k2]||k2)}`).join('; ')}).`:''}${j.apurados>0?`<div class="pto-apur">Havia horas em ciclo já apurado: a apuração <b>não mudou</b> — reapure o ciclo na 🗓 grade.</div>`:''}</div>`;
  meu.mov=null; meu.apg=null;
  await ptoCarrega(); }
// ---------- listeners (delegados, no fim do arquivo) ----------
document.getElementById('modal-body').addEventListener('click',(e)=>{ if(!ptoAberto()) return; const t=e.target.closest&&e.target.closest('button'); if(!t||!document.getElementById('pto').contains(t)) return;
  if(t.hasAttribute('data-pto-fechar')){ _pto=null; fechaModal(); return; }
  if(t.hasAttribute('data-pto-reler')||t.hasAttribute('data-pto-retry')){ _pto.mov=null; _pto.apg=null; _pto.resultado=null; ptoCarrega(); return; }
  const mv=t.getAttribute('data-pto-mover'); if(mv!==null){ const [f,p]=mv.split('|'); _pto.apg=null; _pto.resultado=null; _pto.mov={ f, p, df:'', dp:'', previa:null }; ptoPinta(); return; }
  const ap=t.getAttribute('data-pto-apagar'); if(ap!==null){ const [f,p]=ap.split('|'); _pto.mov=null; _pto.resultado=null; _pto.apg={ f, p, ciente:false }; ptoPinta(); return; }
  if(t.hasAttribute('data-pto-cancela')){ _pto.mov=null; _pto.apg=null; ptoPinta(); return; }
  if(t.hasAttribute('data-pto-confirma')){ ptoExecuta('mover'); return; }
  if(t.hasAttribute('data-pto-apagar-ok')){ if(_pto.apg&&_pto.apg.ciente) ptoExecuta('apagar'); return; } });
document.getElementById('modal-body').addEventListener('change',(e)=>{ if(!ptoAberto()) return; const t=e.target; if(!t) return;
  if(t.hasAttribute&&t.hasAttribute('data-pto-ciente')){ if(_pto.apg){ _pto.apg.ciente=!!t.checked; const b=document.querySelector('#pto [data-pto-apagar-ok]'); if(b) b.disabled=!(t.checked&&!_pto.ocupado); } return; }
  if(!_pto.mov) return;
  if(t.id==='pto-f'){ _pto.mov.df=t.value; _pto.mov.dp=''; _pto.mov.previa=null; ptoPintaMov(); return; }
  if(t.id==='pto-p'){ _pto.mov.dp=t.value; _pto.mov.previa=null; if(_ptoTim) clearTimeout(_ptoTim); if(!t.value){ ptoPintaMov(); return; } _ptoTim=setTimeout(()=>{ _ptoTim=null; if(ptoAberto()) ptoPrevia(); },0); return; } });
// o selo "fora da equipe" e o botão 🧹 vivem no #conteudo (🗓 grade): o 16i delega para ptoAbre com guarda typeof
