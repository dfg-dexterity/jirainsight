// Jira Insights · 03c · ⏱ AGENDA: horas já lançadas numa reunião que não aconteceu — ver por pessoa, estornar as próprias, relançar (R363).
// ===========================================================================
// O 🚫 (03b) só registra; este módulo é o único lugar da tela que pede para APAGAR apontamento (POST /api/apontar {estornar}). Regras:
//   (1) a lista vem do Jira na hora (POST /api/reunioes {agtrava:'lancadas'}); leitura que falhou é dita como falha, nunca "ninguém lançou";
//   (2) cada pessoa só estorna o que é dela, escolhido na lista e confirmado DENTRO do modal (nunca window.confirm); os da reunião vêm
//       marcados, os outros lançamentos do dia e os que podem ser de OUTRA reunião igual vêm desmarcados; o pedido leva o tempo e a hora que
//       a pessoa viu, e a lista da confirmação não muda por baixo dela;
//   (3) o que saiu e ficou sem resposta é INCERTO: só se confere (relendo o Jira), nunca se repete sozinho; o que a conferência mostrar que
//       saiu vale como estorno (total do dia, ↩ Relançar), mesmo com o modal reaberto depois;
//   (4) o servidor guarda a cópia por 30 dias: `aghRelanca` (aqui e no 📥 Inbox) devolve o apontamento uma vez;
//   (5) uma `salvaCfg()` por ação; texto de fora por esc/escA; todo redesenho depois de um await confere que o modal ainda é o mesmo.
// ===========================================================================
// o modal #agh: { uid, acc, dados, novo, cab:{titulo,dia,k,cancelada}, lendo, erro, semJira, fb, marc:{id:bool}, sel, conferido, tranca, emVoo, avisando,
//   aviso, res, rep, foco, rl:{id:{st,txt,pede,opc}}, passo:'lista'|'confirma'|'incerto'|'res'|'repete' }
//   sel = os lançamentos da confirmação (congelados) · novo = lista que chegou durante ela · conferido = estorno sem resposta que o Jira confirmou
let _agh=null;
const _aghPend={};      // uid → { acc, k, em, l:[lançamentos] } de estorno sem resposta, até uma leitura do Jira dizer o que houve
const AGH_PEND_MS=2*60*1000;   // o que ainda aparece pode estar sendo apagado agora: continua sendo conferido por este tempo
const _aghVoo={};       // uid → true com o estorno no ar (o modal pode ter sido fechado e reaberto)
const _aghRlVoo={};     // id do apontamento → true com o relançamento no ar
const AGH_TOQUE_MS=400; // por este tempo uma pergunta recém-aberta ignora cliques (o 2º de um duplo clique no botão anterior)
const AGH_CERT={ certo:['da reunião','Lançado pelo convite desta reunião'], provavel:['provável','O comentário é o desta reunião'], candidato:['outro lançamento','Pode ser de outra atividade neste ticket — marque só se foi por causa desta reunião'],
  duvida:['desta ou de outra?','Pode ser de outra reunião igual — marque só se for desta'] };

function aghDia(d){ return `${String(d||'').slice(8,10)}/${String(d||'').slice(5,7)}`; }
function aghLinkK(k){ return `<a href="${jiraBase()}/browse/${encodeURIComponent(k)}" target="_blank" rel="noopener">${esc(k)} ↗</a>`; }
function aghEventoDe(uid){ return (((estado.agenda||{}).dados||{}).eventos||[]).find(x=>x.uid===uid)||null; }
// A ocorrência como esta tela a conhece: a hora separa duas reuniões iguais no mesmo dia, o dia mostra se ela foi remarcada.
function aghOcorrencia(uid){
  const ev=aghEventoDe(uid); if(ev) return { dia:String(ev.inicio||'').slice(0,10), hora:ev.diaTodo?'':String(ev.inicio||'').slice(11,16) };
  const i=typeof inboxAgh==='function'?inboxAgh().find(x=>x.uid===uid):null; return { hora:(i&&i.hora)||'' };
}
function aghQuando(d, w){ return `${d&&d.dias&&d.dias.length>1?`${aghDia(w.dia)} `:''}${w.hora||'—'}`; }
function aghEu(d){ return ((d&&d.pessoas)||[]).find(p=>p.eu)||null; }
function aghMarcado(m, w){ return Object.prototype.hasOwnProperty.call(m.marc, w.id)?!!m.marc[w.id]:(w.cert==='certo'||w.cert==='provavel'); }   // na dúvida, desmarcado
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
  _agh=aghNovo(uid, id);
  aghLe();
}
function aghNovo(uid, id){ return { uid, acc:id.accountId, dados:null, novo:null, cab:null, lendo:false, erro:'', semJira:false, fb:'', marc:{}, passo:'lista', sel:[], conferido:[], tranca:0, emVoo:false, avisando:false, aviso:'', res:null, rep:null, rl:{}, foco:'', abrindo:true }; }
function aghPost(uid, extra){
  return agTravaPost(Object.assign({ agtrava:'lancadas', uid }, aghOcorrencia(uid), extra||{}))
    .then(j=>(j&&j.ok===true&&Array.isArray(j.pessoas))?j:{ ok:false, codigo:(j&&j.codigo)||'', erro:(j&&j.erro)||'resposta ilegível' }, e=>({ ok:false, codigo:'', erro:humanizaErro(e) }));
}
async function aghLe(){
  const m=_agh; if(!m||m.lendo||m.emVoo) return;
  m.lendo=true; m.erro=''; m.fb=''; m.passo='lista'; m.novo=null; aghDesenha();
  const j=await aghPost(m.uid);
  m.lendo=false;
  if(!aghEste(m)) return;
  if(aghDeOutro(m)){ fechaModal(); return; }
  m.dados=j.ok?j:null; if(j.ok) m.cab={ titulo:j.titulo, dia:j.dia, k:j.k, cancelada:j.cancelada }; m.erro=j.ok?'':j.erro; m.semJira=!j.ok&&/^(sem-|nao-)/.test(j.codigo);
  if(j.ok) aghConfere(m, j);
  aghDesenha();
  // nada meu no ticket (leitura completa): o aviso do 📥 Inbox não pede mais nada
  if(j.ok&&j.cancelada&&!j.truncado&&!aghEu(j)&&typeof inboxAghSemHoras==='function') inboxAghSemHoras(m.uid);
}
// Um estorno ficou sem resposta: o que já não está na lista (completa, do mesmo ticket e dia) foi apagado — vale como estornado, uma vez.
function aghPendTira(uid, ids){ const p=_aghPend[uid]; if(!p) return; p.l=p.l.filter(w=>!ids.includes(w.id)); if(!p.l.length||Date.now()-p.em>AGH_PEND_MS) delete _aghPend[uid]; }
function aghConfere(m, j){
  const p=_aghPend[m.uid]; if(!p||p.acc!==m.acc||j.truncado||j.k!==p.k) return;
  const vivos=new Set(((aghEu(j)||{}).itens||[]).map(w=>w.id)); const sairam=p.l.filter(w=>!vivos.has(w.id)&&(j.dias||[j.dia]).includes(w.dia||j.dia));
  aghPendTira(m.uid, sairam.map(w=>w.id)); if(!sairam.length) return;
  m.conferido=m.conferido.concat(sairam); aghAplica({ k:p.k, dia:j.dia, feitos:sairam, ja:[], pedidos:{} }, m.uid);
}
async function aghAvisa(){
  const m=_agh; if(!m||m.avisando||m.lendo||!m.dados) return;
  m.avisando=true; m.aviso=''; aghDesenha();
  const j=await aghPost(m.uid,{ avisar:1 });
  m.avisando=false;
  if(!aghEste(m)) return;
  if(j.ok){ if(m.passo==='lista') m.dados=j; else m.novo=j; const a=j.aviso||{};   // a confirmação na tela não muda por baixo da pessoa
     m.aviso=aghAvisoTxt(a)||'Quem tem horas já tinha sido avisado.'; }
  else m.aviso=`⚠ Não consegui avisar (${j.erro}).`;
  aghDesenha();
}
function aghAvisoTxt(a){ if(!a) return '';
  return [a.novos>0?`✓ ${a.novos} pessoa(s) avisada(s).`:'', a.falhas>0?`⚠ Não consegui avisar ${a.falhas} pessoa(s) — tente de novo em instantes ou fale com elas.`:''].filter(Boolean).join(' '); }

// ---------------------------------------------------------------- desenho
function aghDesenha(){
  const m=_agh; if(!m||!aghAberto()) return;
  const c=m.cab; const mb=document.getElementById('modal-body');
  // O foco nunca cai fora do modal quando o botão que o tinha sai da tela: volta ao mesmo controle ou ao próprio modal.
  const at=document.activeElement; const dentro=!!(at&&mb.contains(at)); const meu=m.abrindo||dentro||!at||at===document.body; m.abrindo=false;
  if(dentro){ const a=[...at.attributes].find(x=>x.name.startsWith('data-agh-')); if(a) m.foco=`[${a.name}="${CSS.escape(a.value)}"]`; }
  const cab=`<h2>⏱ Horas lançadas${c&&c.cancelada?' — reunião não realizada':''}</h2>${c?`<div class="muted small agh-sub">${esc(c.titulo||'(sem título)')} · ${esc(aghDia(c.dia))} · ticket ${aghLinkK(c.k)}</div>`:''}`;
  const corpo=m.passo==='confirma'?aghConfirmaHTML(m):m.passo==='res'?aghResHTML(m):m.passo==='incerto'?aghIncertoHTML(m):m.passo==='repete'?aghRepeteHTML(m):aghListaHTML(m);
  mb.replaceChildren(el(`<div class="agh-modal" id="agh" tabindex="-1">${cab}${corpo}</div>`));
  if(!meu) return;
  const f=m.passo==='confirma'?document.getElementById('agh-conf'):(m.foco&&mb.querySelector(m.foco));   // na confirmação o foco vai ao texto, não ao botão que apaga
  (f&&!f.disabled?f:document.getElementById('agh')).focus({ preventScroll:true });
}
function aghLinhaHTML(m, w, voo){
  const c=AGH_CERT[w.cert]||AGH_CERT.candidato;
  return `<label class="check agh-l"><input type="checkbox" data-agh-wl="${escA(w.id)}" ${aghMarcado(m,w)?'checked':''} ${voo?'disabled':''}>
    <span class="agh-h">${esc(aghQuando(m.dados,w))}</span><b>${esc(fmtH(w.seg))}</b><span class="agh-com">${w.com?esc(w.com):'<i class="muted">sem comentário</i>'}</span>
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
    ${d.dias&&d.dias.length>1?`<div class="aviso agh-lin" data-agh-dias>📆 Esta reunião mudou de dia depois de ter ticket: estas são as horas de ${esc(d.dias.map(aghDia).join(' e '))}.</div>`:''}
    ${m.fb?`<div class="ap-fb err" id="agh-fb" role="alert">${esc(m.fb)}</div>`:''}
    ${m.conferido.length?`<div class="agh-bloco" data-agh-conferido role="status">✓ Conferido no Jira — <b>estornado: ${esc(fmtH(aghSoma(m.conferido)))}</b>${m.conferido.map(w=>aghFeitoHTML(m,w)).join('')}</div>`:''}
    <section class="agh-bloco" data-agh-meus><h3>Você${eu?` · ${esc(fmtH(eu.seg))}`:''}</h3>
      ${meus.length?`${meus.map(w=>d.cancelada?aghLinhaHTML(m,w,voo):`<div class="agh-l"><span class="agh-h">${esc(aghQuando(d,w))}</span><b>${esc(fmtH(w.seg))}</b><span class="agh-com">${esc(w.com||'')}</span></div>`).join('')}
        ${d.cancelada?aghDuvidaHTML(d, meus.filter(w=>w.cert==='duvida')):''}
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
// Por que um lançamento com o nome desta reunião não vem marcado.
function aghDuvidaHTML(d, l){
  if(!l.length) return '';
  const pq=new Set(l.map(w=>w.dia)).size>1?'Há lançamentos iguais nos dois dias.':d.hora?`A hora não bate com a desta reunião (${esc(d.hora)}): pode ser de outra reunião igual.`:'Há mais de uma reunião igual neste dia e não sei a hora desta.';
  return `<div class="aviso agh-lin" data-agh-duvida>${pq} Confira e marque só o que for desta.</div>`;
}
function aghBtnTxt(m){ if(_aghVoo[m.uid]) return 'Estornando…'; const l=aghMarcados(m); return l.length?`Estornar o marcado (${fmtH(aghSoma(l))})…`:'Estornar o marcado…'; }
function aghConfirmaHTML(m){
  const l=m.sel; const k=m.cab.k;
  return `<div class="agh-conf" id="agh-conf" tabindex="-1"><b>Você vai APAGAR do Jira:</b>
      <ul>${l.map(w=>`<li>${esc(aghDia(w.dia))} ${esc(w.hora||'')} · <b>${esc(fmtH(w.seg))}</b>${w.com?` · “${esc(w.com)}”`:''}</li>`).join('')}</ul>
      <div>Total: <b>${esc(fmtH(aghSoma(l)))}</b> no ticket <b>${esc(k)}</b>.</div>
      <div class="muted small agh-lin">Fica uma cópia por 30 dias para relançar, se for engano.</div></div>
    <div class="alx-modal-acoes"><button class="btn agh-apaga" data-agh-ok="1" ${m.emVoo?'disabled':''}>${m.emVoo?'Apagando…':'Apagar do Jira'}</button><button class="btn" data-agh-volta="1" ${m.emVoo?'disabled':''}>Voltar</button></div>`;
}
function aghIncertoHTML(){
  return `<div class="aviso agh-lin" role="alert" data-agh-incerto>⚠ Não sei se o Jira apagou — a resposta não chegou. Confira antes de qualquer coisa: a lista abaixo é lida de novo do Jira.</div>
    <div class="alx-modal-acoes"><button class="btn primario" data-agh-reler="1">↻ Conferir no Jira</button><button class="btn" id="gx-fechar">Fechar</button></div>`;
}
const AGH_ATUALIZE=['nao-e-seu','outro-dia','outro-ticket','mudou'];
function aghFalhaHTML(f, k){
  const proj=esc(String(k||'').split('-')[0]); const erro=f.erro?` <span class="muted small">(${esc(f.erro)})</span>`:'';
  if(f.codigo==='permissao') return `O Jira não deixou: falta a permissão "Excluir os próprios registros de trabalho" no projeto ${proj}. Peça a quem administra o Jira ou apague lá.${erro}`;
  if(f.codigo==='recusa') return `O Jira recusou: “${esc(f.erro)}”. Se o ticket está em um status fechado, o fluxo pode não permitir alterar apontamentos — reabra o ticket no Jira e tente de novo.`;
  if(f.codigo==='token') return 'O token deixou de valer no meio — atualize a lista e estorne o que faltou.';
  if(f.codigo==='incerto') return 'O Jira não respondeu — não sei se este foi apagado. Atualize a lista para conferir.';
  if(AGH_ATUALIZE.includes(f.codigo)) return `Este lançamento mudou no Jira — atualize a lista.${erro}`;
  return esc(f.erro||'Não foi apagado.');
}
const AGH_PEDE={ mesmo:'Relançar mesmo assim', semVis:'Relançar sem a restrição' };
function aghFeitoHTML(m, w){ return `<div class="agh-l"><span class="agh-h">${esc(w.hora||'')}</span><b>${esc(fmtH(w.seg))}</b><span class="agh-com">${esc(w.com||'')}</span>${aghRlHTML(m,w)}</div>`; }
// Relançar pelo 📥 Inbox quando é preciso perguntar de novo: a mesma pergunta, no modal.
function aghRepeteHTML(m){
  const w=m.rep; const r=m.rl[w.id]||{};
  return `<div class="agh-lin">↩ Relançar <b>${esc(aghDia(w.dia))} ${esc(w.hora||'')} · ${esc(fmtH(w.seg))}</b> no ticket <b>${esc(w.k)}</b></div><div class="agh-l agh-rep">${aghRlHTML(m,w)}</div>
    <div class="alx-modal-acoes"><button class="btn primario" id="gx-fechar">${r.st==='ok'?'Fechar':'Não relançar'}</button></div>`;
}
function aghRepete(uid, w, r, opc){
  const id=idApontar(); if(!id) return;
  abreModal('<div class="agh-modal" id="agh"></div>');
  _agh=Object.assign(aghNovo(uid, id), { passo:'repete', rep:w, tranca:Date.now()+AGH_TOQUE_MS, cab:null }); _agh.rl[w.id]={ st:'', txt:r.txt, pede:r.pede, opc:opc||{} };
  aghDesenha();
}
function aghRlHTML(m, w){
  const r=m.rl[w.id]||{};
  if(r.st==='ok') return `<span class="agh-ok">${esc(r.txt)}</span>`;
  if(r.pede) return `<span class="agh-rl-erro" role="alert">${esc(r.txt)}</span><button class="btn" data-agh-rl-sim="${escA(w.id)}">${AGH_PEDE[r.pede]}</button>`;   // a 2ª pergunta: um igual no Jira, ou a restrição que não volta
  return `<button class="btn" data-agh-relancar="${escA(w.id)}" ${r.st==='voo'?'disabled':''}>${r.st==='voo'?'Relançando…':'↩ Relançar'}</button>${r.txt?`<span class="agh-rl-erro" role="alert">${esc(r.txt)}</span>`:''}`;
}
function aghResHTML(m){
  const r=m.res; const n=r.feitos.length; const jira=r.falhas.some(f=>f.codigo==='permissao'||f.codigo==='recusa');
  return `<div class="agh-res" role="status" data-agh-res>
      ${n?`<div class="agh-lin">✓ <b>Estornado: ${esc(fmtH(aghSoma(r.feitos)))}</b> (${n} lançamento${n>1?'s':''})</div>`:''}
      ${n&&!r.guardado?'<div class="aviso agh-lin" data-agh-nao-guardado>⚠ O servidor não confirmou a cópia para relançar — se foi engano, relance agora por aqui.</div>':''}
      ${r.desfeito?`<div class="aviso agh-lin" data-agh-desfeito>↩ O registro de "não aconteceu" foi desfeito enquanto você estornava: a reunião voltou a valer.${n?' Relance o que saiu, se o tempo foi gasto.':''}</div>`:''}
      ${r.feitos.map(w=>aghFeitoHTML(m,w)).join('')}
      ${r.ja.length?`<div class="agh-lin">ℹ ${r.ja.length} lançamento(s) já não estava(m) no Jira.</div>`:''}
      ${r.falhas.map(f=>{ const w=r.pedidos[f.id]||{}; return `<div class="aviso agh-lin" data-agh-falha="${escA(f.codigo)}">⚠ ${w.seg?`<b>${esc(w.hora||'')} · ${esc(fmtH(w.seg))}</b> — `:''}${aghFalhaHTML(f, r.k)}</div>`; }).join('')}
      ${n?'<div class="muted small agh-lin">A cópia fica por 30 dias em 📥 Inbox › 🚫 Horas de reunião não realizada.</div>':''}
    </div>
    <div class="alx-modal-acoes">${r.falhas.length?'<button class="btn" data-agh-reler="1">↻ Atualizar a lista</button>':''}${jira?`<a class="btn" href="${jiraBase()}/browse/${encodeURIComponent(r.k)}" target="_blank" rel="noopener">↗ Abrir no Jira</a>`:''}<button class="btn primario" id="gx-fechar">Fechar</button></div>`;
}

// ---------------------------------------------------------------- estornar
async function aghEstorna(){
  const m=_agh; if(!m||m.passo!=='confirma'||m.emVoo||_aghVoo[m.uid]) return;
  if(aghDeOutro(m)){ fechaModal(); return; }
  const id=idApontar(); const l=m.sel; if(!l.length) return;
  m.emVoo=true; _aghVoo[m.uid]=true; aghDesenha();   // ANTES de qualquer await: um pedido só
  let j=null, status=0;
  try{
    const r=await fetch('/api/apontar',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ estornar:{ uid:m.uid, itens:l.map(w=>({ id:w.id, seg:w.seg, hora:w.hora, dia:w.dia })) }, email:id.email, token:id.token }) });
    status=r.status; j=await r.json();
  }catch(e){ if(!status&&e&&e.message===OFFLINE_FRASE) j={ ok:false, erro:OFFLINE_FRASE }; }
  m.emVoo=false; delete _aghVoo[m.uid];
  const outro=aghDeOutro(m);
  if(j&&j.ok===true&&Array.isArray(j.feitos)){
    j.pedidos={}; l.forEach(w=>{ j.pedidos[w.id]=w; }); j.ja=j.ja||[]; j.falhas=j.falhas||[];
    if(!outro) aghAplica(j, m.uid);
    const duvida=l.filter(w=>j.falhas.some(f=>f.id===w.id&&f.codigo==='incerto')); if(duvida.length) aghGuardaPend(m, j.k, duvida, outro);
    m.res=j; m.passo='res'; m.dados=null; m.novo=null; m.marc={};
  } else if(j&&(j.ok===false||status>=400&&status<500)){ m.passo='lista'; m.fb=j.erro||'Não consegui estornar — nada foi apagado.'; }   // o servidor diz que nada saiu
  else { aghGuardaPend(m, m.cab.k, l, outro); m.passo='incerto'; m.dados=null; m.novo=null; }
  if(outro){   // saiu ou trocou de pessoa no meio: nada é registrado aqui, mas o que aconteceu no Jira é dito
    if(aghEste(m)) fechaModal();
    if(idApontar()) toast('O estorno pedido pela conta anterior terminou — entre com ela para ver o resultado.','warn'); else toast(...aghResumo(m));
    return;
  }
  if(aghEste(m)) aghDesenha();
  else {   // o modal foi fechado (ou reaberto) no meio: o resultado não some
    toast(...aghResumo(m));
    if(_agh&&_agh.uid===m.uid&&aghAberto()&&_agh.passo==='lista') aghLe();
  }
}
function aghGuardaPend(m, k, l, outro){ _aghPend[m.uid]={ acc:m.acc, k, em:Date.now(), l }; if(!outro){ estado.apontar.meusLogsEscreveu=true; try{ tkEscreveuHoras(); }catch(e){} } }   // e a próxima leitura das horas é nova
function aghResumo(m){   // [texto, tipo] para quando o modal não está mais na tela
  const r=m.res; if(m.passo==='incerto') return ['⚠ Não sei se o Jira apagou as horas — abra "⏱ horas lançadas" para conferir.','warn'];
  if(m.passo!=='res') return [`⚠ ${m.fb}`,'warn'];
  return [`${r.feitos.length?`✓ Estornado: ${fmtH(aghSoma(r.feitos))} em ${r.k}.`:''}${r.falhas.length?` ⚠ ${r.falhas.length} lançamento(s) não foram apagados — abra "⏱ horas lançadas" para ver.`:''}`.trim()||'Nada mudou.', r.falhas.length?'warn':'ok'];
}
// O que mudou na minha tela: total do dia, janela do ⏱ Apontar, histórico (uma gravação só), Inbox.
function aghAplica(j, uid){
  aghPendTira(uid, j.feitos.map(w=>w.id).concat(j.ja));
  j.feitos.forEach(w=>apEstornaLocal(w.dia||j.dia, w.seg, j.k, uid));
  j.ja.forEach(x=>{ const w=j.pedidos[x]; if(w) apEstornaLocal(w.dia||j.dia, w.seg, j.k, uid); });
  if(j.feitos.length){ logAcao({ acao:'agenda-horas-estorno', t:j.k, para:`−${fmtH(aghSoma(j.feitos))} em ${aghDia(j.dia)}`, motivo:'🚫 reunião não realizada', ok:true }, false); salvaCfg(); }
  try{ invalidaCacheDados(); }catch(e){}
  aghDepois(uid);
}
function aghDepois(uid){
  try{ if(typeof inboxAghRele==='function') inboxAghRele(uid); }catch(e){}
  try{ agRedesenhaTela(); }catch(e){}
}

// ---------------------------------------------------------------- relançar (daqui e do 📥 Inbox)
// → {ok, txt[, pede]}: ok = o apontamento está no Jira (criado agora ou antes); txt = o que mostrar; pede = falta a pessoa confirmar:
//   'mesmo' (já existe um igual) ou 'semVis' (a restrição de quem vê não volta) → repetir com opc:{[pede]:1}
async function aghRelanca(uid, idWl, opc){
  const id=idApontar(); if(!id||_aghRlVoo[idWl]) return null;
  _aghRlVoo[idWl]=true; let j=null;
  try{ j=await fetch('/api/apontar',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ relancar:Object.assign({ uid, id:idWl }, opc||{}), email:id.email, token:id.token }) }).then(r=>r.json()); }
  catch(e){ j={ erro:(e&&e.message===OFFLINE_FRASE)?OFFLINE_FRASE:'A resposta não chegou — confira no ticket se o apontamento voltou antes de tentar de novo.' }; }
  delete _aghRlVoo[idWl];
  if(((idApontar()||{}).accountId)!==id.accountId) return null;   // trocou de pessoa no meio
  if(j&&j.ok===true){
    const h=/^(\d\d):(\d\d)$/.exec(j.hora||''); const min=h?Number(h[1])*60+Number(h[2]):540;   // 09:00 = sem hora conhecida
    registraExtraDia(j.dia, j.segundos, j.k, min===540?null:min); apEstornoRelancado(j.dia, j.segundos, j.k);
    logAcao({ acao:'agenda-horas-relanca', t:j.k, para:`+${fmtH(j.segundos)} em ${aghDia(j.dia)}`, motivo:'↩ estorno de reunião não realizada', ok:true }, false); salvaCfg();
    try{ invalidaCacheDados(); }catch(e){}
    aghDepois(uid);
    return { ok:true, txt:`✓ relançado (${fmtH(j.segundos)})` };
  }
  if(j&&(j.igual||j.codigo==='visibilidade')) return { ok:false, txt:j.erro, pede:j.igual?'mesmo':'semVis' };
  if(j&&(j.codigo==='ja'||j.codigo==='existe')){ if(j.k) apEstornoRelancado(j.dia, j.segundos, j.k); aghDepois(uid); return { ok:true, txt:j.erro }; }
  return { ok:false, txt:(j&&j.erro)||'Não consegui relançar — tente de novo.' };
}
async function aghRelancaModal(idWl, sim){
  const m=_agh; const a=m&&m.rl[idWl]||{}; if(!m||a.st) return;
  const opc=Object.assign({}, a.opc, sim&&a.pede?{ [a.pede]:1 }:{});
  m.rl[idWl]={ st:'voo', txt:'' }; aghDesenha();
  const r=await aghRelanca(m.uid, idWl, opc);
  m.rl[idWl]=r&&r.ok?{ st:'ok', txt:r.txt }:{ st:'', txt:r?r.txt:'', pede:(r&&r.pede)||'', opc };
  if(r&&r.pede) m.tranca=Date.now()+AGH_TOQUE_MS;
  if(aghEste(m)) aghDesenha(); else if(r) toast(r.ok?`↩ ${r.txt}`:`⚠ ${r.txt}`, r.ok?'ok':'warn');
}

// ---------------------------------------------------------------- listeners delegados
document.addEventListener('click',(e)=>{
  const t=e.target; if(!t||!t.closest) return;
  const ab=t.closest('[data-agh-abre]'); if(ab){ aghAbre(ab.getAttribute('data-agh-abre')); return; }
  const m=_agh; if(!m||!t.closest('#agh')) return;
  if(t.closest('[data-agh-reler]')){ if(m.passo!=='lista'){ m.res=null; m.rl={}; m.conferido=[]; } aghLe(); return; }
  if(t.closest('[data-agh-avisar]')){ aghAvisa(); return; }
  if(t.closest('[data-agh-estornar]')){ if(!_aghVoo[m.uid]&&aghMarcados(m).length){ m.fb=''; m.sel=aghMarcados(m); m.passo='confirma'; m.tranca=Date.now()+AGH_TOQUE_MS; aghDesenha(); } return; }
  if(t.closest('[data-agh-volta]')){ if(!m.emVoo){ m.passo='lista'; if(m.novo){ m.dados=m.novo; m.novo=null; } m.foco='[data-agh-estornar="1"]'; document.getElementById('agh').focus({ preventScroll:true }); aghDesenha(); } return; }
  if(t.closest('[data-agh-ok]')){ if(!(e.detail>1)) aghEstorna(); return; }
  const sim=t.closest('[data-agh-rl-sim]'); if(sim){ if(!(e.detail>1)) aghRelancaModal(sim.getAttribute('data-agh-rl-sim'), true); return; }
  const rl=t.closest('[data-agh-relancar]'); if(rl) aghRelancaModal(rl.getAttribute('data-agh-relancar'));
});
document.addEventListener('change',(e)=>{
  const t=e.target; const m=_agh; if(!m||!t||!t.getAttribute||t.getAttribute('data-agh-wl')==null) return;
  m.marc[t.getAttribute('data-agh-wl')]=t.checked;
  const b=document.querySelector('[data-agh-estornar]'); if(b){ b.disabled=!aghMarcados(m).length||!!_aghVoo[m.uid]; b.textContent=aghBtnTxt(m); }
});
// O 2º clique de um duplo clique em "Estornar…" (ou ↩) chega quando a pergunta já está na tela: não responde nem fecha o modal (que encolheu).
document.addEventListener('click',(e)=>{ if(_agh&&!_agh.emVoo&&Date.now()<_agh.tranca&&aghAberto()){ e.preventDefault(); e.stopImmediatePropagation(); } }, true);
// Enter segurado não atravessa as telas do modal (escolher → apagar) nem relança em série
document.addEventListener('keydown',(e)=>{ if(e.key==='Enter'&&e.repeat&&e.target.closest&&e.target.closest('#agh button')) e.preventDefault(); }, true);
