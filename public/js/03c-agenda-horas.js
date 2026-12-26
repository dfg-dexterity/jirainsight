// Jira Insights · 03c · ⏱ AGENDA: horas já lançadas numa reunião que não aconteceu — ver por pessoa, estornar as próprias, relançar (R363).
// ===========================================================================
// O 🚫 (03b) só registra; este módulo é o único lugar da tela que pede para APAGAR apontamento (POST /api/apontar {estornar}). Regras:
//   (1) a lista vem do Jira na hora (POST /api/reunioes {agtrava:'lancadas'}); leitura que falhou é dita como falha, nunca "ninguém lançou";
//   (2) cada pessoa só estorna o que é dela, escolhido na lista e confirmado DENTRO do modal (nunca window.confirm); os da reunião vêm
//       marcados, os outros lançamentos do dia vêm desmarcados;
//   (3) o que saiu e ficou sem resposta é INCERTO: só se confere (relendo o Jira), nunca se repete sozinho;
//   (4) o servidor guarda a cópia por 30 dias: `aghRelanca` (aqui e no 📥 Inbox) devolve o apontamento uma vez;
//   (5) uma `salvaCfg()` por ação; texto de fora por esc/escA; todo redesenho depois de um await confere que o modal ainda é o mesmo.
// ===========================================================================
let _agh=null;          // o modal #agh: { uid, acc, dados, cab:{titulo,dia,k,cancelada}, lendo, erro, semJira, fb, marc:{id:bool}, passo:'lista'|'confirma'|'incerto'|'res', confEm, emVoo, avisando, aviso, res, rl:{id:{st,txt}} }
const _aghVoo={};       // uid → true com o estorno no ar (o modal pode ter sido fechado e reaberto)
const _aghRlVoo={};     // id do apontamento → true com o relançamento no ar
const AGH_TOQUE_MS=400; // por este tempo a confirmação ignora cliques (o 2º de um duplo clique no botão anterior)
const AGH_CERT={ certo:['da reunião','Lançado pelo convite desta reunião'], provavel:['provável','O comentário é o desta reunião'], candidato:['outro lançamento','Pode ser de outra atividade neste ticket — marque só se foi por causa desta reunião'] };

function aghDia(d){ return `${String(d||'').slice(8,10)}/${String(d||'').slice(5,7)}`; }
function aghLinkK(k){ return `<a href="${jiraBase()}/browse/${encodeURIComponent(k)}" target="_blank" rel="noopener">${esc(k)} ↗</a>`; }
function aghEventoDe(uid){ return (((estado.agenda||{}).dados||{}).eventos||[]).find(x=>x.uid===uid)||null; }
function aghEu(d){ return ((d&&d.pessoas)||[]).find(p=>p.eu)||null; }
function aghMarcado(m, w){ return Object.prototype.hasOwnProperty.call(m.marc, w.id)?!!m.marc[w.id]:w.cert!=='candidato'; }
function aghMarcados(m){ const eu=aghEu(m.dados); return ((eu&&eu.itens)||[]).filter(w=>aghMarcado(m,w)); }
const aghSoma=(l)=>l.reduce((t,w)=>t+(Number(w.seg)||0),0);
// Botão da ocorrência cancelada COM ticket (📅 Agenda, 🎫 Controle e o modal 🚫). O dia que ainda não chegou não tem horas.
function aghBotaoHTML(ev){
  const tv=agTravaDe(ev); if(!(ev&&ev.uid&&tv&&tv.canc&&tv.estado==='ok'&&tv.k)||(ev.inicio||'').slice(0,10)>hojeSP()) return '';
  return `<button class="btn agc-btn" data-agh-abre="${escA(ev.uid)}" data-tip="Quem já tinha apontado neste ticket neste dia — você pode estornar as suas horas">⏱ horas lançadas</button>`;
}
function aghAberto(){
  const md=document.getElementById('modal');
  if(md&&!md.hidden&&document.querySelector('#modal-body > .agh-modal')) return true;
  _agh=null; return false;
}
function aghEste(m){ return _agh===m&&aghAberto(); }
function aghDeOutro(m){ const id=idApontar(); return !(id&&id.accountId===m.acc); }
// Chamada pelo idTrocou (13): a lista era da pessoa anterior. Só trocar o token (a mesma pessoa) não fecha nada.
function aghZera(){ if(_agh&&aghDeOutro(_agh)&&aghAberto()) fechaModal(); }
function aghAbre(uid){
  if(!uid) return;
  const id=idApontar();
  if(!(id&&id.accountId)){ abreIdentidade('ver as horas lançadas nesta reunião',{ leitura:true, depois:()=>aghAbre(uid) }); return; }
  abreModal('<div class="agh-modal" id="agh"></div>');
  _agh={ uid, acc:id.accountId, dados:null, cab:null, lendo:false, erro:'', semJira:false, fb:'', marc:{}, passo:'lista', confEm:0, emVoo:false, avisando:false, aviso:'', res:null, rl:{} };
  aghLe();
}
function aghPost(uid, extra){
  const ev=aghEventoDe(uid); const hora=ev&&!ev.diaTodo?String(ev.inicio||'').slice(11,16):'';   // a hora separa duas ocorrências iguais no mesmo ticket e dia
  return agTravaPost(Object.assign({ agtrava:'lancadas', uid }, hora?{ hora }:{}, extra||{}))
    .then(j=>(j&&j.ok===true&&Array.isArray(j.pessoas))?j:{ ok:false, codigo:(j&&j.codigo)||'', erro:(j&&j.erro)||'resposta ilegível' }, e=>({ ok:false, codigo:'', erro:humanizaErro(e) }));
}
async function aghLe(){
  const m=_agh; if(!m||m.lendo||m.emVoo) return;
  m.lendo=true; m.erro=''; m.fb=''; m.passo='lista'; aghDesenha();
  const j=await aghPost(m.uid);
  m.lendo=false;
  if(!aghEste(m)) return;
  if(aghDeOutro(m)){ fechaModal(); return; }
  m.dados=j.ok?j:null; if(j.ok) m.cab={ titulo:j.titulo, dia:j.dia, k:j.k, cancelada:j.cancelada }; m.erro=j.ok?'':j.erro; m.semJira=!j.ok&&/^(sem-|nao-)/.test(j.codigo);
  aghDesenha();
  // nada meu no ticket (leitura completa): o aviso do 📥 Inbox não pede mais nada
  if(j.ok&&j.cancelada&&!j.truncado&&!aghEu(j)&&typeof inboxAghSemHoras==='function') inboxAghSemHoras(m.uid);
}
async function aghAvisa(){
  const m=_agh; if(!m||m.avisando||m.lendo||!m.dados) return;
  m.avisando=true; m.aviso=''; aghDesenha();
  const j=await aghPost(m.uid,{ avisar:1 });
  m.avisando=false;
  if(!aghEste(m)) return;
  if(j.ok){ m.dados=j; const a=j.aviso||{}; m.aviso=aghAvisoTxt(a)||'Quem tem horas já tinha sido avisado.'; }
  else m.aviso=`⚠ Não consegui avisar (${j.erro}).`;
  aghDesenha();
}
function aghAvisoTxt(a){ if(!a) return '';
  return [a.novos>0?`✓ ${a.novos} pessoa(s) avisada(s).`:'', a.falhas>0?`⚠ Não consegui avisar ${a.falhas} pessoa(s) — fale direto com elas.`:''].filter(Boolean).join(' '); }

// ---------------------------------------------------------------- desenho
function aghDesenha(){
  const m=_agh; if(!m||!aghAberto()) return;
  const c=m.cab; const mb=document.getElementById('modal-body');
  const at=document.activeElement; const foco=(at&&mb&&mb.contains(at)&&at.getAttribute)?['data-agh-wl','data-agh-relancar'].map(a=>at.getAttribute(a)!=null?`[${a}="${CSS.escape(at.getAttribute(a))}"]`:'').find(Boolean):'';
  const cab=`<h2>⏱ Horas lançadas${c&&c.cancelada?' — reunião não realizada':''}</h2>${c?`<div class="muted small agh-sub">${esc(c.titulo||'(sem título)')} · ${esc(aghDia(c.dia))} · ticket ${aghLinkK(c.k)}</div>`:''}`;
  const corpo=m.passo==='confirma'?aghConfirmaHTML(m):m.passo==='res'?aghResHTML(m):m.passo==='incerto'?aghIncertoHTML(m):aghListaHTML(m);
  mb.replaceChildren(el(`<div class="agh-modal" id="agh">${cab}${corpo}</div>`));
  if(m.passo==='confirma'&&!m.emVoo){ const t=document.getElementById('agh-conf'); if(t) t.focus(); }   // o foco vai ao texto, não ao botão que apaga
  else if(foco){ const f=mb.querySelector(foco); if(f) f.focus(); }
}
function aghLinhaHTML(m, w, voo){
  const c=AGH_CERT[w.cert]||AGH_CERT.candidato;
  return `<label class="check agh-l"><input type="checkbox" data-agh-wl="${escA(w.id)}" ${aghMarcado(m,w)?'checked':''} ${voo?'disabled':''}>
    <span class="agh-h">${esc(w.hora||'—')}</span><b>${esc(fmtH(w.seg))}</b><span class="agh-com">${w.com?esc(w.com):'<i class="muted">sem comentário</i>'}</span>
    <span class="badge agh-cert ${escA(w.cert)}" data-tip="${escA(c[1])}">${esc(c[0])}</span></label>`;
}
function aghListaHTML(m){
  const fechar='<button class="btn" id="gx-fechar">Fechar</button>';
  if(m.lendo) return '<div class="estado" role="status">Lendo no Jira…</div>';
  if(m.erro) return `<div class="erro agh-erro" role="alert">${m.semJira?esc(m.erro):`Não consegui ler os apontamentos deste ticket no Jira (${esc(m.erro)}).`}</div>
    <div class="alx-modal-acoes"><button class="btn primario" data-agh-reler="1">↻ Tentar de novo</button>${fechar}</div>`;
  const d=m.dados; if(!d) return '';
  const eu=aghEu(d); const meus=(eu&&eu.itens)||[]; const outros=d.pessoas.filter(p=>!p.eu); const voo=!!_aghVoo[m.uid];
  const lido=(()=>{ try{ return new Intl.DateTimeFormat('pt-BR',{ timeZone:'America/Sao_Paulo', hour:'2-digit', minute:'2-digit' }).format(new Date(d.lidoEm)); }catch(e){ return ''; } })();
  const semAviso=d.cancelada&&outros.some(p=>!p.avisado); const ev=aghEventoDe(m.uid);
  const lista=`<div class="muted small agh-sub">lido do Jira${lido?` às ${esc(lido)}`:''} <button class="lnk-btn" data-agh-reler="1">↻ atualizar</button></div>
    ${d.truncado?'<div class="aviso agh-lin" data-agh-truncado>⚠ Este ticket tem apontamentos demais — a lista pode estar incompleta.</div>':''}
    ${m.fb?`<div class="ap-fb err" id="agh-fb" role="alert">${esc(m.fb)}</div>`:''}
    <section class="agh-bloco" data-agh-meus><h3>Você${eu?` · ${esc(fmtH(eu.seg))}`:''}</h3>
      ${meus.length?`${meus.map(w=>d.cancelada?aghLinhaHTML(m,w,voo):`<div class="agh-l"><span class="agh-h">${esc(w.hora||'—')}</span><b>${esc(fmtH(w.seg))}</b><span class="agh-com">${esc(w.com||'')}</span></div>`).join('')}
        ${d.cancelada?'<div class="muted small agh-lin">Marque só o que foi lançado por causa desta reunião. Outros lançamentos do dia neste ticket ficam como estão.</div>':'<div class="muted small agh-lin">Registre que a reunião não aconteceu para poder estornar.</div>'}`
      :`<div class="muted small">${d.truncado?'Não achei horas suas na parte da lista que consegui ler.':'Você não tem horas neste ticket neste dia.'}</div>`}</section>
    ${outros.length?`<section class="agh-bloco" data-agh-outros><h3>Colegas</h3>
      ${outros.map(p=>`<div class="agh-l"><b>${esc(p.nome||'(sem nome)')}</b> <span>${esc(fmtH(p.seg))} (${p.n} lançamento${p.n>1?'s':''})</span>${d.cancelada?`<span class="badge">${p.avisado?'avisado':'ainda não avisado'}</span>`:''}</div>`).join('')}
      <div class="muted small agh-lin">Cada pessoa estorna as próprias horas — o Jira só deixa apagar com o token do dono.</div>
      ${m.aviso?`<div class="agh-lin" data-agh-aviso role="status">${esc(m.aviso)}</div>`:''}
      ${semAviso?`<button class="btn agh-lin" data-agh-avisar="1" ${m.avisando?'disabled':''}>${m.avisando?'Avisando…':'📣 Avisar quem tem horas'}</button>`:''}</section>`:''}`;
  const n=aghMarcados(m);
  return `${lista}<div class="alx-modal-acoes">${meus.length&&d.cancelada?`<button class="btn primario" data-agh-estornar="1" ${n.length&&!voo?'':'disabled'}>${esc(aghBtnTxt(m))}</button>`:''}
    ${!d.cancelada&&ev&&typeof agcAbre==='function'?`<button class="btn primario" data-agc-abre="${escA(ev.id)}">🚫 Registrar que não aconteceu</button>`:''}${fechar}</div>`;
}
function aghBtnTxt(m){ if(_aghVoo[m.uid]) return 'Estornando…'; const l=aghMarcados(m); return l.length?`Estornar o marcado (${fmtH(aghSoma(l))})…`:'Estornar o marcado…'; }
function aghConfirmaHTML(m){
  const d=m.dados; const l=aghMarcados(m);
  return `<div class="agh-conf" id="agh-conf" tabindex="-1"><b>Você vai APAGAR do Jira:</b>
      <ul>${l.map(w=>`<li>${esc(aghDia(d.dia))} ${esc(w.hora||'')} · <b>${esc(fmtH(w.seg))}</b>${w.com?` · “${esc(w.com)}”`:''}</li>`).join('')}</ul>
      <div>Total: <b>${esc(fmtH(aghSoma(l)))}</b> no ticket <b>${esc(d.k)}</b>.</div>
      <div class="muted small agh-lin">Fica uma cópia por 30 dias para relançar, se for engano.</div></div>
    <div class="alx-modal-acoes"><button class="btn agh-apaga" data-agh-ok="1" ${m.emVoo?'disabled':''}>${m.emVoo?'Apagando…':'Apagar do Jira'}</button><button class="btn" data-agh-volta="1" ${m.emVoo?'disabled':''}>Voltar</button></div>`;
}
function aghIncertoHTML(){
  return `<div class="aviso agh-lin" role="alert" data-agh-incerto>⚠ Não sei se o Jira apagou — a resposta não chegou. Confira antes de qualquer coisa: a lista abaixo é lida de novo do Jira.</div>
    <div class="alx-modal-acoes"><button class="btn primario" data-agh-reler="1">↻ Conferir no Jira</button><button class="btn" id="gx-fechar">Fechar</button></div>`;
}
const AGH_ATUALIZE=['nao-e-seu','outro-dia','outro-ticket'];
function aghFalhaHTML(f, k){
  const proj=esc(String(k||'').split('-')[0]); const erro=f.erro?` <span class="muted small">(${esc(f.erro)})</span>`:'';
  if(f.codigo==='permissao') return `O Jira não deixou: falta a permissão "Excluir os próprios registros de trabalho" no projeto ${proj}. Peça a quem administra o Jira ou apague lá.${erro}`;
  if(f.codigo==='recusa') return `O Jira recusou: “${esc(f.erro)}”. Se o ticket está em um status fechado, o fluxo pode não permitir alterar apontamentos — reabra o ticket no Jira e tente de novo.`;
  if(f.codigo==='token') return 'O token deixou de valer no meio — atualize a lista e estorne o que faltou.';
  if(f.codigo==='incerto') return 'O Jira não respondeu — não sei se este foi apagado. Atualize a lista para conferir.';
  if(AGH_ATUALIZE.includes(f.codigo)) return `Este lançamento mudou no Jira — atualize a lista.${erro}`;
  return esc(f.erro||'Não foi apagado.');
}
function aghRlHTML(m, w){
  const r=m.rl[w.id]||{};
  if(r.st==='ok') return `<span class="agh-ok">${esc(r.txt)}</span>`;
  return `<button class="btn" data-agh-relancar="${escA(w.id)}" ${r.st==='voo'?'disabled':''}>${r.st==='voo'?'Relançando…':'↩ Relançar'}</button>${r.txt?`<span class="agh-rl-erro" role="alert">${esc(r.txt)}</span>`:''}`;
}
function aghResHTML(m){
  const r=m.res; const n=r.feitos.length; const jira=r.falhas.some(f=>f.codigo==='permissao'||f.codigo==='recusa');
  return `<div class="agh-res" role="status" data-agh-res>
      ${n?`<div class="agh-lin">✓ <b>Estornado: ${esc(fmtH(aghSoma(r.feitos)))}</b> (${n} lançamento${n>1?'s':''})</div>`:''}
      ${n&&!r.guardado?'<div class="aviso agh-lin" data-agh-nao-guardado>⚠ O servidor não confirmou a cópia para relançar — se foi engano, relance agora por aqui.</div>':''}
      ${r.feitos.map(w=>`<div class="agh-l"><span class="agh-h">${esc(w.hora||'')}</span><b>${esc(fmtH(w.seg))}</b><span class="agh-com">${esc(w.com||'')}</span>${aghRlHTML(m,w)}</div>`).join('')}
      ${r.ja.length?`<div class="agh-lin">ℹ ${r.ja.length} lançamento(s) já não estava(m) no Jira.</div>`:''}
      ${r.falhas.map(f=>{ const w=r.pedidos[f.id]||{}; return `<div class="aviso agh-lin" data-agh-falha="${escA(f.codigo)}">⚠ ${w.seg?`<b>${esc(w.hora||'')} · ${esc(fmtH(w.seg))}</b> — `:''}${aghFalhaHTML(f, r.k)}</div>`; }).join('')}
      ${n?'<div class="muted small agh-lin">A cópia fica por 30 dias em 📥 Inbox › 🚫 Horas de reunião não realizada.</div>':''}
    </div>
    <div class="alx-modal-acoes">${r.falhas.length?'<button class="btn" data-agh-reler="1">↻ Atualizar a lista</button>':''}${jira?`<a class="btn" href="${jiraBase()}/browse/${encodeURIComponent(r.k)}" target="_blank" rel="noopener">↗ Abrir no Jira</a>`:''}<button class="btn primario" id="gx-fechar">Fechar</button></div>`;
}

// ---------------------------------------------------------------- estornar
async function aghEstorna(){
  const m=_agh; if(!m||m.passo!=='confirma'||m.emVoo||_aghVoo[m.uid]||Date.now()-m.confEm<AGH_TOQUE_MS) return;
  if(aghDeOutro(m)){ fechaModal(); return; }
  const id=idApontar(); const l=aghMarcados(m); if(!l.length) return;
  m.emVoo=true; _aghVoo[m.uid]=true; aghDesenha();   // ANTES de qualquer await: um pedido só
  let j=null, status=0;
  try{
    const r=await fetch('/api/apontar',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ estornar:{ uid:m.uid, ids:l.map(w=>w.id) }, email:id.email, token:id.token }) });
    status=r.status; j=await r.json();
  }catch(e){ if(!status&&e&&e.message===OFFLINE_FRASE) j={ ok:false, erro:OFFLINE_FRASE }; }
  m.emVoo=false; delete _aghVoo[m.uid];
  const outro=aghDeOutro(m);
  if(j&&j.ok===true&&Array.isArray(j.feitos)){
    j.pedidos={}; l.forEach(w=>{ j.pedidos[w.id]=w; }); j.ja=j.ja||[]; j.falhas=j.falhas||[];
    if(!outro) aghAplica(j, m.uid);
    m.res=j; m.passo='res'; m.dados=null; m.marc={};
  } else if(j&&(j.ok===false||status>=400&&status<500)){ m.passo='lista'; m.fb=j.erro||'Não consegui estornar — nada foi apagado.'; }   // o servidor diz que nada saiu
  else { m.passo='incerto'; m.dados=null; }
  if(outro){ if(aghEste(m)) fechaModal(); return; }
  if(aghEste(m)) aghDesenha();
  else {   // o modal foi fechado (ou reaberto) no meio: o resultado não some
    toast(m.passo==='res'?`${m.res.feitos.length?`✓ Estornado: ${fmtH(aghSoma(m.res.feitos))} em ${m.res.k}.`:''}${m.res.falhas.length?` ⚠ ${m.res.falhas.length} lançamento(s) não foram apagados — abra "⏱ horas lançadas" para ver.`:''}`.trim()||'Nada mudou.'
      :m.passo==='incerto'?'⚠ Não sei se o Jira apagou as horas — abra "⏱ horas lançadas" para conferir.':`⚠ ${m.fb}`, m.passo==='res'&&!m.res.falhas.length?'ok':'warn');
    if(_agh&&_agh.uid===m.uid&&aghAberto()&&_agh.passo==='lista') aghLe();
  }
}
// O que mudou na minha tela: total do dia, janela do ⏱ Apontar, histórico (uma gravação só), Inbox.
function aghAplica(j, uid){
  j.feitos.forEach(w=>apEstornaLocal(j.dia, w.seg, j.k));
  j.ja.forEach(x=>{ const w=j.pedidos[x]; if(w) apEstornaLocal(j.dia, w.seg, j.k); });
  if(j.feitos.length){ logAcao({ acao:'agenda-horas-estorno', t:j.k, para:`−${fmtH(aghSoma(j.feitos))} em ${aghDia(j.dia)}`, motivo:'🚫 reunião não realizada', ok:true }, false); salvaCfg(); }
  try{ invalidaCacheDados(); }catch(e){}
  aghDepois(uid);
}
function aghDepois(uid){
  try{ if(typeof inboxAghRele==='function') inboxAghRele(uid); }catch(e){}
  try{ agRedesenhaTela(); }catch(e){}
}

// ---------------------------------------------------------------- relançar (daqui e do 📥 Inbox)
// → {ok, txt}: ok = o apontamento está no Jira (criado agora ou antes); txt = o que mostrar.
async function aghRelanca(uid, idWl){
  const id=idApontar(); if(!id||_aghRlVoo[idWl]) return null;
  _aghRlVoo[idWl]=true; let j=null;
  try{ j=await fetch('/api/apontar',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ relancar:{ uid, id:idWl }, email:id.email, token:id.token }) }).then(r=>r.json()); }
  catch(e){ j={ erro:(e&&e.message===OFFLINE_FRASE)?OFFLINE_FRASE:'A resposta não chegou — confira no ticket se o apontamento voltou antes de tentar de novo.' }; }
  delete _aghRlVoo[idWl];
  if(((idApontar()||{}).accountId)!==id.accountId) return null;   // trocou de pessoa no meio
  if(j&&j.ok===true){
    registraExtraDia(j.dia, j.segundos, j.k);
    logAcao({ acao:'agenda-horas-relanca', t:j.k, para:`+${fmtH(j.segundos)} em ${aghDia(j.dia)}`, motivo:'↩ estorno de reunião não realizada', ok:true }, false); salvaCfg();
    try{ invalidaCacheDados(); }catch(e){}
    aghDepois(uid);
    return { ok:true, txt:`✓ relançado (${fmtH(j.segundos)})` };
  }
  if(j&&(j.codigo==='ja'||j.codigo==='existe')){ aghDepois(uid); return { ok:true, txt:j.erro }; }
  return { ok:false, txt:(j&&j.erro)||'Não consegui relançar — tente de novo.' };
}
async function aghRelancaModal(idWl){
  const m=_agh; if(!m||(m.rl[idWl]&&m.rl[idWl].st)) return;
  m.rl[idWl]={ st:'voo', txt:'' }; aghDesenha();
  const r=await aghRelanca(m.uid, idWl);
  m.rl[idWl]=r&&r.ok?{ st:'ok', txt:r.txt }:{ st:'', txt:r?r.txt:'' };
  if(aghEste(m)) aghDesenha(); else if(r) toast(r.ok?`↩ ${r.txt}`:`⚠ ${r.txt}`, r.ok?'ok':'warn');
}

// ---------------------------------------------------------------- listeners delegados
document.addEventListener('click',(e)=>{
  const t=e.target; if(!t||!t.closest) return;
  const ab=t.closest('[data-agh-abre]'); if(ab){ aghAbre(ab.getAttribute('data-agh-abre')); return; }
  const m=_agh; if(!m||!t.closest('#agh')) return;
  if(t.closest('[data-agh-reler]')){ if(m.passo!=='lista'){ m.res=null; m.rl={}; } aghLe(); return; }
  if(t.closest('[data-agh-avisar]')){ aghAvisa(); return; }
  if(t.closest('[data-agh-estornar]')){ if(!_aghVoo[m.uid]&&aghMarcados(m).length){ m.fb=''; m.passo='confirma'; m.confEm=Date.now(); aghDesenha(); } return; }
  if(t.closest('[data-agh-volta]')){ if(!m.emVoo){ m.passo='lista'; aghDesenha(); } return; }
  if(t.closest('[data-agh-ok]')){ if(!(e.detail>1)) aghEstorna(); return; }
  const rl=t.closest('[data-agh-relancar]'); if(rl) aghRelancaModal(rl.getAttribute('data-agh-relancar'));
});
document.addEventListener('change',(e)=>{
  const t=e.target; const m=_agh; if(!m||!t||!t.getAttribute||t.getAttribute('data-agh-wl')==null) return;
  m.marc[t.getAttribute('data-agh-wl')]=t.checked;
  const b=document.querySelector('[data-agh-estornar]'); if(b){ b.disabled=!aghMarcados(m).length||!!_aghVoo[m.uid]; b.textContent=aghBtnTxt(m); }
});
// O 2º clique de um duplo clique em "Estornar…" chega quando a confirmação já está na tela: não apaga nem fecha o modal (que encolheu).
document.addEventListener('click',(e)=>{ if(_agh&&_agh.passo==='confirma'&&!_agh.emVoo&&Date.now()-_agh.confEm<AGH_TOQUE_MS){ e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// Enter segurado não atravessa as telas do modal (escolher → apagar) nem relança em série
document.addEventListener('keydown',(e)=>{ if(e.key==='Enter'&&e.repeat&&e.target.closest&&e.target.closest('#agh button')) e.preventDefault(); }, true);
