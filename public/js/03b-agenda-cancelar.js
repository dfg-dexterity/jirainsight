// Jira Insights · 03b · 🚫 AGENDA: registrar que ESTA ocorrência da reunião não aconteceu (GitHub #266, 2026-12-13).
// ===========================================================================
// Pedido (relatado por Jéssica Cavalheiro): "a reunião da Copel não aconteceu hoje — além de criar ou vincular o ticket, ter a opção
// de registrar o cancelamento da agenda". A marca vive SÓ na 🔒 trava do servidor (linha agtk_<iCalUId>, campo `canc`, formato v2 em
// api/_lib/agenda.js): o `iCalUId` é diferente em cada ocorrência de uma recorrente (por isso vale só para "esta") e é a única chave
// comum às agendas de todos. Nada na `cfg`. Regras:
//   (1) a marca é gravada no servidor PRIMEIRO (é ela que segura a 🔁 automação de qualquer aparelho); só depois, se a caixa estiver
//       marcada, o ticket da reunião vai para Cancelado no Jira (com o token da PESSOA, como agConcluiReuniao — com a transição de
//       categoria `done` que casa /cancel/, nunca a de "Participar"); Jira que falha NÃO desfaz a marca;
//   (2) a marca só aparece na tela com o `ok` do servidor (sem otimista);
//   (3) os convites de apontamento PENDENTES do ticket naquele dia são cancelados pelo servidor; horas já lançadas nunca são
//       apagadas — a tela só avisa; desfazer NÃO reabre o ticket;
//   (4) qualquer participante identificado registra e desfaz; uma `salvaCfg()` por ação; texto de fora sempre por esc/escA.
// Tela nova que mostre a marca chama `agcSeloHTML`, nunca monta o selo. Leitores (`agCancDe`/`agCancelada`) ficam no 03.
// ===========================================================================
let _agc=null;   // { evId, uid, gravando, res, motivo, jira } — o modal #agc; zerado quando ele fecha (agcAberto)
const _agcDesfazendo={};   // uid → true enquanto o POST de desfazer está no ar (duplo clique)

function agcPode(ev){ return !!(ev&&ev.uid&&!ev.privado&&estado.agenda.semTrava!==true); }
function agcQuandoTxt(c){ const t=Date.parse((c&&c.em)||''); if(!isFinite(t)) return '';
  try{ return new Intl.DateTimeFormat('pt-BR',{ timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }).format(new Date(t)).replace(',',''); }catch(e){ return ''; } }
function agcQuem(c){ return String((c&&c.nome)||'').trim().split(/\s+/)[0]||'Alguém'; }
function agcBotaoHTML(ev){
  if(!agcPode(ev)) return '';
  if(agCancelada(ev)) return `<button class="btn agc-btn" data-agc-desfaz="${escA(ev.id)}" data-tip="Desfaz o registro: esta ocorrência volta às pendências (o ticket, se foi cancelado no Jira, continua Cancelado — reabra lá)">↩ desfazer</button>`;
  return `<button class="btn agc-btn" data-agc-abre="${escA(ev.id)}" data-tip="Registra para o time que ESTA ocorrência não aconteceu — as próximas da série continuam valendo; se já tem ticket, ele pode ir para Cancelado no Jira">🚫 não aconteceu</button>`;
}
// A ÚNICA fonte do selo "🚫 não aconteceu" (Agenda, Início, 📆 Hoje…): quem registrou, quando e o motivo vão no tooltip.
function agcSeloHTML(ev){
  const c=agCancDe(ev); if(!c) return '';
  const q=agcQuandoTxt(c);
  const tip=`${c.nome?`registrado por ${agcQuem(c)}`:'registrado'}${q?` em ${q}`:''}${c.motivo?` · ${c.motivo}`:''}`;
  return `<span class="badge agc-selo" data-agc-selo data-tip="${escA(tip)}">🚫 não aconteceu</span>`;
}
// O modal #agc ainda é o que está na tela? (mesmo padrão do agAgModalAberto: fechado → o estado sai)
function agcAberto(){
  const md=document.getElementById('modal');
  if(md&&!md.hidden&&document.querySelector('#modal-body > .agc-modal')) return true;
  _agc=null; return false;
}
function agcAbre(evId){
  const ev=agEvento(evId); if(!ev) return;
  if(!idApontar()){ abreIdentidade('registrar que a reunião não aconteceu',{ depois:()=>agcAbre(evId) }); return; }
  abreModal('<div class="agc-modal" id="agc"><h2>🚫 Esta reunião não aconteceu</h2><div class="estado">Carregando…</div></div>');
  const m=_agc={ evId, uid:ev.uid, gravando:false, res:null, motivo:'', jira:true };
  agcDesenha();
  // relê a trava desta reunião: alguém pode ter registrado/criado o ticket/lançado as horas depois de a Agenda abrir
  if(ev.uid) agTravaPost({ agtrava:'ler', uids:[ev.uid] }).then(j=>{
    if(!(j&&j.ok)||_agc!==m||!agcAberto()) return;
    agGuardaTrava(ev, (j.travas||{})[ev.uid]||null); agcDesenha();
  }).catch(()=>{});
}
function agcMsgJira(r, key){
  if(!r) return '';
  const k=esc(key||''); const proj=esc(String(key||'').split('-')[0]);
  if(r.feito) return `✓ Ticket <b>${k}</b> → <b>${esc(r.para||'Cancelado')}</b> no Jira${r.comentou===false?' <span class="muted small">(o comentário não saiu)</span>':''}.`;
  if(r.motivo==='ja-cancelado') return `ℹ O ticket <b>${k}</b> já estava Cancelado no Jira.`;
  if(r.motivo==='ja-concluido') return `⚠ O ticket <b>${k}</b> já está concluído e o fluxo de ${proj} não oferece "Cancelar" a partir daí — ele ficou como está; mude no Jira se precisar.`;
  if(r.motivo==='sem-transicao') return `⚠ O fluxo de <b>${proj}</b> não tem "Cancelar" para o ticket <b>${k}</b> — ele ficou como está; mude no Jira.`;
  return `⚠ Não consegui cancelar o ticket <b>${k}</b> no Jira${r.erro?` (${esc(r.erro)})`:''} — a marca da reunião está registrada.`;
}
function agcDesenha(){
  const m=_agc; if(!m||!agcAberto()) return;
  const ev=agEvento(m.evId); if(!ev) return;
  const dia=(ev.inicio||'').slice(0,10); const hora=ev.diaTodo?'dia todo':(ev.inicio||'').slice(11,16);
  const cab=`<h2>🚫 Esta reunião não aconteceu</h2><div class="muted small">${esc(ev.titulo)} · ${esc(alxDataBR(dia))} ${esc(hora)}</div>`;
  const tk=agTicketDe(ev.id); const key=(tk&&tk.t)||''; const tv=agTravaDe(ev)||{};
  const c=agCancDe(ev); let corpo='';
  if(m.res){   // resultado depois de registrar
    const r=m.res;
    corpo=`<div class="agc-res" data-agc-res>
        <div class="agc-lin">✓ <b>Registrado</b> — esta ocorrência não aconteceu${r.ja?` <span class="muted small">(${esc(agcQuem(c))} já tinha registrado)</span>`:''}. Saiu das pendências do time; a automação 🔁 não cria ticket nem lança horas dela.</div>
        ${r.jira?`<div class="agc-lin" data-agc-res-jira>${agcMsgJira(r.jira, r.key)}</div>`:(r.key?`<div class="agc-lin muted small">O ticket <b>${esc(r.key)}</b> não foi mexido no Jira (a caixa estava desmarcada).</div>`:'')}
        ${r.convites&&r.convites.cancelados>0?`<div class="agc-lin" data-agc-res-conv>✓ ${r.convites.cancelados} convite(s) de apontamento pendente(s) deste dia foram cancelados.</div>`:''}
        ${r.convites&&r.convites.erro?`<div class="agc-lin">⚠ Não consegui cancelar os convites de apontamento pendentes (${esc(r.convites.erro)}) — quem recebeu ainda os vê no Inbox.</div>`:''}
        ${r.horas?`<div class="aviso agc-lin" data-agc-horas>⏱ ${r.horas}</div>`:''}
      </div>
      <div class="alx-modal-acoes">${r.jira&&!r.jira.feito&&r.jira.motivo==='erro'?'<button class="btn" data-agc-jira-retry="1">↻ tentar cancelar o ticket de novo</button>':''}<button class="btn primario" id="gx-fechar">Fechar</button></div>`;
  } else if(c){   // já registrada (o 📝 de uma ocorrência cancelada abre aqui)
    corpo=`<div class="aviso agc-ja" data-agc-ja>🚫 <b>${esc(agcQuem(c))}</b> registrou${agcQuandoTxt(c)?` em ${esc(agcQuandoTxt(c))}`:''} que esta ocorrência não aconteceu${c.motivo?` — <i>${esc(c.motivo)}</i>`:''}. Ela não pede ticket nem horas.</div>
      ${key?`<div class="muted small" style="margin-top:8px">Ticket ligado: <a href="${jiraBase()}/browse/${encodeURIComponent(key)}" target="_blank" rel="noopener">${esc(key)} ↗</a> — desfazer não reabre o ticket no Jira.</div>`:''}
      <div class="alx-modal-acoes"><button class="btn" data-agc-desfaz="${escA(ev.id)}">↩ desfazer</button><button class="btn primario" id="gx-fechar">Fechar</button></div>`;
  } else {
    const futura=dia>hojeSP();
    const minhas=(key&&typeof apMeuNoTicket==='function')?apMeuNoTicket(key, dia):null;
    const horasLinha=(tv.horas&&tv.horas.acc)||minhas>0
      ?`<div class="aviso agc-lin" data-agc-horas>⏱ ${[(tv.horas&&tv.horas.acc)?`As horas e os convites desta reunião já foram enviados por <b>${esc(String(tv.horas.nome||'alguém').split(/\s+/)[0])}</b>${tv.horas.em?` em ${esc(agcQuandoTxt(tv.horas))}`:''}.`:'',minhas>0?`Você tem <b>${esc(fmtH(minhas))}</b> neste ticket neste dia.`:''].filter(Boolean).join(' ')} Nada é apagado — acerte no Jira se preciso.</div>`:'';
    corpo=`<div class="muted small agc-lin">Só <b>esta ocorrência</b> — a série e as próximas continuam valendo. Sai das pendências de todo o time e a automação 🔁 não cria ticket nem lança horas dela.</div>
      ${futura?'<div class="muted small agc-lin" data-agc-futura>📆 A reunião ainda vai acontecer: registrar agora evita o ticket automático e o alerta de fim do dia.</div>':''}
      ${key?`<label class="check agc-lin"><input type="checkbox" id="agc-jira" ${m.jira!==false?'checked':''}> Cancelar também o ticket <b>${esc(key)}</b> no Jira</label>
        <div class="muted small">Os convites de apontamento ainda pendentes deste ticket neste dia também são cancelados.</div>`:'<div class="muted small agc-lin">Esta reunião não tem ticket: nada é criado nem mexido no Jira.</div>'}
      ${horasLinha}
      <div class="alx-campo"><label for="agc-motivo">Motivo <span class="muted small">(opcional)</span></label>
        <input type="text" class="alx-motivo" id="agc-motivo" value="${escA(m.motivo||'')}" maxlength="200" placeholder="ex.: cliente desmarcou" autocomplete="off" enterkeyhint="done"></div>
      <div class="ap-fb" id="agc-fb" hidden></div>
      <div class="alx-modal-acoes"><button class="btn primario" data-agc-confirma="1">🚫 Registrar que não aconteceu</button><button class="btn" id="gx-fechar">Cancelar</button></div>`;
  }
  const mb=document.getElementById('modal-body');
  const at=document.activeElement; const foco=(at&&at.id==='agc-motivo'); let pos=null; if(foco){ try{ pos=at.selectionStart; }catch(e){} }
  if(mb) mb.replaceChildren(el(`<div class="agc-modal" id="agc">${cab}${corpo}</div>`));
  if(foco){ const i=document.getElementById('agc-motivo'); if(i){ try{ i.focus(); if(pos!=null) i.setSelectionRange(pos,pos); }catch(e){} } }
}
function agcFb(txt, erro){ const fb=document.getElementById('agc-fb'); if(!fb) return; fb.hidden=false; fb.className=erro?'ap-fb err':'ap-fb'; fb.textContent=txt; }
// Cancela o ticket da reunião no Jira com o token da pessoa (espelho de agConcluiReuniao com o filtro INVERTIDO: a transição de
// categoria `done` cujo nome casa /cancel/ — "Cancelar Reunião" no COP; nunca "Participar da Reunião"). Nunca lança.
// → {feito, motivo?, para?, de?, erro?, comentou?}   motivo ∈ erro · ja-cancelado · ja-concluido · sem-transicao
async function agcCancelaTicket(key, id, motivo, ev){
  id=id||idApontar(); if(!id||!key) return { feito:false, motivo:'erro', erro:'sem identidade' };
  const post=(corpo)=>fetch('/api/transicao',{ method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(Object.assign({ issue:key, email:id.email, token:id.token }, corpo)) }).then(r=>r.json());
  try{
    const j=await post({ listar:true });
    if(!j||!j.ok) return { feito:false, motivo:'erro', erro:(j&&j.erro)||'não consegui ler as transições do ticket' };
    const stN=String((j.status&&j.status.nome)||''); const stC=String((j.status&&j.status.categoria)||'');
    if(stC==='done'&&/cancel/i.test(stN)) return { feito:false, motivo:'ja-cancelado', de:stN };
    const cands=(j.transicoes||[]).filter(t=>t.categoria==='done'&&/cancel/i.test(`${t.nome} ${t.para}`));
    const tr=cands.find(t=>/reuni/i.test(`${t.nome} ${t.para}`))||cands[0];
    if(!tr) return { feito:false, motivo:stC==='done'?'ja-concluido':'sem-transicao', de:stN };
    const r=await post({ transitionId:tr.id, destino:{ nome:tr.para||tr.nome, categoria:'done' } });
    if(!r||!r.ok) return { feito:false, motivo:'erro', erro:(r&&r.erro)||'o Jira recusou a transição' };
    let comentou=true;
    try{   // melhor esforço: o comentário explica o cancelamento a quem abrir o ticket; falha vira só um aviso
      const dia=ev?(ev.inicio||'').slice(0,10):''; const dm=dia?dia.split('-').reverse().slice(0,2).join('/'):'';
      const quem=String(id.nome||id.email||'').trim();
      const cm=await post({ comentar:true, texto:`🚫 Reunião não realizada${dm?` em ${dm}`:''} — registrado${quem?` por ${quem}`:''} no Dexterity Hub.${motivo?`\nMotivo: ${motivo}`:''}` });
      comentou=!!(cm&&cm.ok);
    }catch(e){ comentou=false; }
    logAcao({ acao:'status', t:key, de:stN, para:tr.para||tr.nome, motivo:'🚫 reunião não realizada', ok:true }, false);   // quem chama grava a config UMA vez
    try{ invalidaCacheDados(); }catch(e){}
    return { feito:true, de:stN, para:tr.para||tr.nome, comentou };
  }catch(e){ return { feito:false, motivo:'erro', erro:humanizaErro(e) }; }
}
async function agcConfirma(){
  const m=_agc; if(!m||m.gravando) return;
  const ev=agEvento(m.evId); if(!ev) return;
  const id=idApontar(); if(!id){ abreIdentidade('registrar que a reunião não aconteceu',{ depois:()=>agcAbre(m.evId) }); return; }
  m.gravando=true;   // ANTES de qualquer await: duplo clique / Enter repetido = um pedido só
  const btn=document.querySelector('[data-agc-confirma]'); if(btn) btn.disabled=true;
  const motivo=String(((document.getElementById('agc-motivo')||{}).value)||m.motivo||'').trim().slice(0,200);
  const cj=document.getElementById('agc-jira'); const quer=cj?cj.checked:false;
  const tk0=agTicketDe(ev.id); const key=(tk0&&tk0.t)||'';
  const tvAntes=agTravaDe(ev)||{};
  agcFb('Registrando…', false);
  let j=null;
  try{ j=await agTravaPost(Object.assign({ agtrava:'cancelar', motivo }, agTravaMeta(ev))); }catch(e){ j={ ok:false, erro:humanizaErro(e) }; }
  if(!(j&&j.ok)){
    m.gravando=false;
    const msg=(j&&j.criando)?`${(j.criando.por&&j.criando.por.nome)||'Outra pessoa'} está criando o ticket desta reunião agora — tente de novo em instantes.`
      :(j&&j.erro)||'Não consegui registrar agora — tente de novo.';
    if(_agc===m&&agcAberto()){ const b2=document.querySelector('[data-agc-confirma]'); if(b2) b2.disabled=false; agcFb(msg, true); }
    return;
  }
  // a marca está no servidor: daqui para a frente nada a desfaz (Jira que falha só é dito)
  agGuardaTrava(ev, j.trava||Object.assign({}, tvAntes, { canc:{ acc:id.accountId||'', nome:id.nome||'', em:new Date().toISOString(), motivo } }));
  agTiraAlerta(ev.uid);
  const horas=(tvAntes.horas&&tvAntes.horas.acc)?`Já havia horas/convites enviados por <b>${esc(String(tvAntes.horas.nome||'alguém').split(/\s+/)[0])}</b> — nada foi apagado; acerte no Jira se preciso.`:'';
  const res={ ja:!!j.ja, key, convites:j.convites||null, jira:null, horas };
  if(quer&&key){ res.jira=await agcCancelaTicket(key, id, motivo, ev); }
  if(!j.ja) logAcao({ acao:'agenda-nao-aconteceu', t:key||String(ev.titulo||''), para:key?String(ev.titulo||'').slice(0,100):'', motivo:motivo||undefined, ok:true }, false);
  salvaCfg();   // UMA gravação por ação (só sobe se a config mudou)
  m.gravando=false; m.res=res;
  if(_agc===m&&agcAberto()) agcDesenha();
  try{ pintaBadgeInbox(); }catch(e){}
  try{ renderAbas(); }catch(e){}
  agRedesenhaTela();
}
async function agcTentaJira(){
  const m=_agc; if(!m||!m.res||m.gravando) return;
  const ev=agEvento(m.evId); const id=idApontar(); if(!ev||!id||!m.res.key) return;
  m.gravando=true; const b=document.querySelector('[data-agc-jira-retry]'); if(b) b.disabled=true;
  const r=await agcCancelaTicket(m.res.key, id, '', ev);
  m.gravando=false; m.res.jira=r; if(r.feito) salvaCfg();
  if(_agc===m&&agcAberto()) agcDesenha();
  agRedesenhaTela();
}
async function agcDesfaz(evId){
  const ev=agEvento(evId); if(!ev||!ev.uid||_agcDesfazendo[ev.uid]) return;
  if(!idApontar()){ abreIdentidade('desfazer o registro de reunião que não aconteceu',{ depois:()=>agcDesfaz(evId) }); return; }
  const key=((agTicketDe(ev.id)||{}).t)||'';
  if(!confirm(`Desfazer o registro de "${ev.titulo}"? A reunião volta às pendências.${key?` O ticket ${key}, se foi cancelado, continua Cancelado no Jira — reabra lá.`:''}`)) return;
  _agcDesfazendo[ev.uid]=true;
  let j=null;
  try{ j=await agTravaPost({ agtrava:'cancelar', uid:ev.uid, desfazer:1 }); }catch(e){ j={ ok:false, erro:humanizaErro(e) }; }
  delete _agcDesfazendo[ev.uid];
  if(!(j&&j.ok)){ toast(`⚠ Não consegui desfazer o registro${j&&j.erro?` (${j.erro})`:''} — tente de novo.`,'warn'); return; }
  agGuardaTrava(ev, j.trava||null);
  logAcao({ acao:'agenda-nao-aconteceu-desfeito', t:key||String(ev.titulo||''), para:key?String(ev.titulo||'').slice(0,100):'', ok:true }, false);
  salvaCfg();
  toast(`↩ "${String(ev.titulo||'').slice(0,40)}" voltou às pendências${key?` — o ticket ${key} segue como estava no Jira (reabra lá se foi cancelado)`:''}.`,'ok');
  if(agcAberto()) fechaModal();
  try{ pintaBadgeInbox(); }catch(e){}
  try{ renderAbas(); }catch(e){}
  agRedesenhaTela();
}
// Listeners delegados (a tela da Agenda e o modal #agc)
document.addEventListener('click',(e)=>{
  const t=e.target; if(!t||!t.closest) return;
  const ab=t.closest('[data-agc-abre]'); if(ab){ agcAbre(ab.getAttribute('data-agc-abre')); return; }
  const df=t.closest('[data-agc-desfaz]'); if(df){ agcDesfaz(df.getAttribute('data-agc-desfaz')); return; }
  if(t.closest('[data-agc-confirma]')){ agcConfirma(); return; }
  if(t.closest('[data-agc-jira-retry]')){ agcTentaJira(); return; }
});
document.addEventListener('input',(e)=>{ const t=e.target; if(_agc&&t&&t.id==='agc-motivo') _agc.motivo=t.value; });
document.addEventListener('change',(e)=>{ const t=e.target; if(_agc&&t&&t.id==='agc-jira') _agc.jira=t.checked; });
document.addEventListener('keydown',(e)=>{
  const t=e.target; if(!_agc||!t||t.id!=='agc-motivo'||e.key!=='Enter') return;
  e.preventDefault(); agcConfirma();
});
