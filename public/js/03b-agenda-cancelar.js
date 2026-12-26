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
//   (3) os convites de apontamento PENDENTES do ticket naquele dia são cancelados pelo servidor; registrar e desfazer nunca apagam horas
//       já lançadas — depois de registrar, quem tem horas é avisado e cada pessoa pode estornar as PRÓPRIAS (03c-agenda-horas.js, o único
//       caminho que apaga); desfazer NÃO reabre o ticket nem relança o que foi estornado;
//   (4) qualquer participante identificado registra e desfaz; uma `salvaCfg()` por ação; texto de fora sempre por esc/escA.
// Tela nova que mostre a marca chama `agcSeloHTML`, nunca monta o selo. Leitores (`agCancDe`/`agCancelada`) ficam no 03.
// ===========================================================================
let _agc=null;   // { evId, uid, gravando, res, motivo, jira, jiraTocado, st, stKey, stErro } — o modal #agc; zerado quando ele fecha (agcAberto)
const _agcDesfazendo={};   // uid → true enquanto o POST de desfazer está no ar (duplo clique)

const AGC_INDO='Desfazendo…';
function agcPode(ev){ return !!(ev&&ev.uid&&!ev.privado&&estado.agenda.semTrava!==true); }
function agcQuandoTxt(c){ const t=Date.parse((c&&c.em)||''); if(!isFinite(t)) return '';
  try{ return new Intl.DateTimeFormat('pt-BR',{ timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }).format(new Date(t)).replace(',',''); }catch(e){ return ''; } }
function agcQuem(c){ return String((c&&c.nome)||'').trim().split(/\s+/)[0]||'Alguém'; }
function agcBotaoHTML(ev){
  if(!agcPode(ev)) return '';
  const indo=!!_agcDesfazendo[ev.uid];   // o ↩ está no ar: a linha pode ser redesenhada no meio
  if(agCancelada(ev)) return `${typeof aghBotaoHTML==='function'?aghBotaoHTML(ev):''}<button class="btn agc-btn" data-agc-desfaz="${escA(ev.id)}" ${indo?'disabled':''} data-tip="Desfaz o registro desta ocorrência (o ticket, se foi cancelado no Jira, continua Cancelado — reabra lá; convites já cancelados não voltam)">${indo?AGC_INDO:'↩ desfazer'}</button>`;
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
  const m=_agc={ evId, uid:ev.uid, gravando:false, res:null, motivo:'', jira:false, jiraTocado:false, st:null, stKey:'', stErro:'' };
  agcDesenha();
  // relê a trava desta reunião: alguém pode ter registrado/criado o ticket/lançado as horas depois de a Agenda abrir
  // (uma releitura que chega DEPOIS de a gravação começar não pode sobrescrever a trava nova)
  if(ev.uid) agTravaPost({ agtrava:'ler', uids:[ev.uid] }).then(j=>{
    if(!(j&&j.ok)||_agc!==m||!agcAberto()||m.gravando||m.res) return;
    agGuardaTrava(ev, (j.travas||{})[ev.uid]||null); agcDesenha();
  }).catch(()=>{});
}
function agcMsgJira(r, key){
  if(!r) return '';
  const k=esc(key||''); const proj=esc(String(key||'').split('-')[0]);
  if(r.feito) return `✓ Ticket <b>${k}</b> → <b>${esc(r.para||'Cancelado')}</b> no Jira${r.comentou===false?' <span class="muted small">(o comentário não saiu)</span>':''}.`;
  if(r.motivo==='ja-cancelado') return `ℹ O ticket <b>${k}</b> já estava Cancelado no Jira.`;
  if(r.motivo==='status') return `ℹ O ticket <b>${k}</b> está em «${esc(r.de||r.status||'')}», que não é de reunião agendada — ele ficou como está (a marca da reunião está registrada); mude no Jira se precisar.`;
  if(r.motivo==='sem-transicao') return `⚠ O fluxo de <b>${proj}</b> não tem "Cancelar" para o ticket <b>${k}</b> — ele ficou como está; mude no Jira.`;
  return `⚠ Não consegui cancelar o ticket <b>${k}</b> no Jira${r.erro?` (${esc(r.erro)})`:''} — a marca da reunião está registrada.`;
}
// Outra reunião (carregada na Agenda) ligada ao MESMO ticket? Cancelar o ticket mexeria nela também.
function agcOutraDoTicket(ev, key){
  const tr=estado.agenda.travas||{}; const evs=((estado.agenda.dados||{}).eventos||[]);
  for(const u of Object.keys(tr)){
    if(u===ev.uid) continue; const t=tr[u];
    if(t&&t.estado==='ok'&&t.k===key&&!(t.canc&&t.canc.acc)){ const o=evs.find(x=>x.uid===u); return o?String(o.titulo||'outra reunião'):'outra reunião'; }
  }
  return '';
}
// A caixa "cancelar também o ticket" só nasce marcada quando o ticket ainda é de reunião AGENDADA (a mesma guarda do agConcluiReuniao, 03)
// e não é de outra reunião; quem mexeu na caixa manda.
function agcJiraMarcado(m, ev, key){
  if(m.jiraTocado) return !!m.jira;
  return !!(key&&m.st&&AG_RE_AGENDADA.test(String(m.st.nome||''))&&!agcOutraDoTicket(ev,key));
}
// Lê o status atual do ticket (POST /api/transicao {listar}) uma vez por chave; ao chegar, redesenha o modal (se ainda é este).
function agcGaranteStatus(m, key){
  if(!key||m.stKey===key) return;
  const id=idApontar(); if(!id) return;
  m.stKey=key; m.st=null; m.stErro='';
  fetch('/api/transicao',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ issue:key, email:id.email, token:id.token, listar:true }) })
    .then(r=>r.json()).then(j=>{
      if(_agc!==m||m.stKey!==key) return;
      if(j&&j.ok&&j.status) m.st={ nome:String(j.status.nome||''), categoria:String(j.status.categoria||'') }; else m.stErro=(j&&j.erro)||'não consegui ler o status do ticket';
      if(agcAberto()&&!m.res&&!m.gravando) agcDesenha();
    }).catch(e=>{ if(_agc!==m||m.stKey!==key) return; m.stErro=humanizaErro(e); if(agcAberto()&&!m.res&&!m.gravando) agcDesenha(); });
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
        ${agcHorasHTML(m, r)}
      </div>
      <div class="alx-modal-acoes">${r.jira&&!r.jira.feito&&r.jira.motivo==='erro'?'<button class="btn" data-agc-jira-retry="1">↻ tentar cancelar o ticket de novo</button>':''}<button class="btn primario" id="gx-fechar">Fechar</button></div>`;
  } else if(c){   // já registrada (o 📝 de uma ocorrência cancelada abre aqui)
    corpo=`<div class="aviso agc-ja" data-agc-ja>🚫 <b>${esc(agcQuem(c))}</b> registrou${agcQuandoTxt(c)?` em ${esc(agcQuandoTxt(c))}`:''} que esta ocorrência não aconteceu${c.motivo?` — <i>${esc(c.motivo)}</i>`:''}. Ela não pede ticket nem horas.</div>
      ${key?`<div class="muted small" style="margin-top:8px">Ticket ligado: <a href="${jiraBase()}/browse/${encodeURIComponent(key)}" target="_blank" rel="noopener">${esc(key)} ↗</a> — desfazer não reabre o ticket no Jira.</div>`:''}
      <div class="alx-modal-acoes">${typeof aghBotaoHTML==='function'?aghBotaoHTML(ev):''}<button class="btn" data-agc-desfaz="${escA(ev.id)}">↩ desfazer</button><button class="btn primario" id="gx-fechar">Fechar</button></div>`;
  } else {
    const futura=dia>hojeSP();
    const minhas=(key&&typeof apMeuNoTicket==='function')?apMeuNoTicket(key, dia):null;
    const horasLinha=(tv.horas&&tv.horas.acc)||minhas>0
      ?`<div class="aviso agc-lin" data-agc-horas>⏱ ${[(tv.horas&&tv.horas.acc)?`As horas e os convites desta reunião já foram enviados por <b>${esc(String(tv.horas.nome||'alguém').split(/\s+/)[0])}</b>${tv.horas.em?` em ${esc(agcQuandoTxt(tv.horas))}`:''}.`:'',minhas>0?`Você tem <b>${esc(fmtH(minhas))}</b> neste ticket neste dia.`:''].filter(Boolean).join(' ')} Nada é apagado ao registrar — depois, cada pessoa pode estornar as próprias horas.${key&&typeof aghAbre==='function'?` <button class="lnk-btn" data-agh-abre="${escA(ev.uid)}">ver as horas lançadas</button>`:''}</div>`:'';
    corpo=`<div class="muted small agc-lin">Só <b>esta ocorrência</b> — a série e as próximas continuam valendo. Sai das pendências de todo o time e a automação 🔁 não cria ticket nem lança horas dela.</div>
      ${futura?'<div class="muted small agc-lin" data-agc-futura>📆 A reunião ainda vai acontecer: registrar agora evita o ticket automático e o alerta de fim do dia.</div>':''}
      ${key?`<label class="check agc-lin"><input type="checkbox" id="agc-jira" ${agcJiraMarcado(m,ev,key)?'checked':''}> Cancelar também o ticket <b>${esc(key)}</b> no Jira</label>
        ${agcAvisoJira(m,ev,key)}
        <div class="muted small" data-agc-conv-aviso>Ao registrar, os convites de apontamento ainda pendentes <b>desta reunião</b> neste dia são cancelados (horas já lançadas ficam).</div>`:'<div class="muted small agc-lin">Esta reunião não tem ticket: nada é criado nem mexido no Jira.</div>'}
      ${horasLinha}
      <div class="alx-campo"><label for="agc-motivo">Motivo <span class="muted small">(opcional)</span></label>
        <input type="text" class="alx-motivo" id="agc-motivo" value="${escA(m.motivo||'')}" maxlength="200" placeholder="ex.: cliente desmarcou" autocomplete="off" enterkeyhint="done"></div>
      <div class="ap-fb" id="agc-fb" hidden></div>
      <div class="alx-modal-acoes"><button class="btn primario" data-agc-confirma="1">🚫 Registrar que não aconteceu</button><button class="btn" id="gx-fechar">Cancelar</button></div>`;
  }
  if(!m.res&&!c&&key) agcGaranteStatus(m, key);
  const mb=document.getElementById('modal-body');
  const at=document.activeElement; const foco=(at&&at.id==='agc-motivo'); let pos=null; if(foco){ try{ pos=at.selectionStart; }catch(e){} }
  if(mb) mb.replaceChildren(el(`<div class="agc-modal" id="agc">${cab}${corpo}</div>`));
  if(foco){ const i=document.getElementById('agc-motivo'); if(i){ try{ i.focus(); if(pos!=null) i.setSelectionRange(pos,pos); }catch(e){} } }
}
function agcAvisoJira(m, ev, key){
  const outra=agcOutraDoTicket(ev,key);
  if(m.stErro&&!m.jiraTocado) return `<div class="muted small" data-agc-st-aviso>⚠ Não consegui ler o status do ticket (${esc(m.stErro)}) — por isso a caixa não vem marcada.</div>`;
  if(!m.st&&!m.jiraTocado) return `<div class="muted small" data-agc-st-aviso>Lendo o status do ticket…</div>`;
  if(outra) return `<div class="muted small" data-agc-st-aviso>ℹ Não vem marcada: o ticket ${esc(key)} também está ligado a «${esc(outra)}».</div>`;
  if(m.st&&!AG_RE_AGENDADA.test(String(m.st.nome||''))) return `<div class="muted small" data-agc-st-aviso>ℹ Não vem marcada: o ticket está em «${esc(m.st.nome)}», que não é de reunião agendada — o Hub só cancela ticket de reunião ainda agendada.</div>`;
  return '';
}
// ⏱ (R363) Quem já tinha apontado no ticket desta reunião. Sai junto com o resultado, sem atrasá-lo: a linha muda quando a leitura chega.
// `avisar` só no registro novo (reunião já registrada antes: o botão "📣 Avisar quem tem horas" fica no modal das horas).
function agcLeHoras(m, ev, avisar){
  if(typeof aghPost!=='function'||(ev.inicio||'').slice(0,10)>hojeSP()) return;
  m.lanc={ lendo:true }; m.avisar=!!avisar;
  aghPost(ev.uid, avisar?{ avisar:1 }:null).then(j=>{ m.lanc=j; if(_agc===m&&m.res&&agcAberto()) agcDesenha(); if(j.ok&&aghEu(j)&&typeof inboxAghRele==='function') inboxAghRele(ev.uid); });
}
function agcHorasHTML(m, r){
  const l=m.lanc; const ja=r.horas?`<div class="aviso agc-lin" data-agc-horas>⏱ ${r.horas}</div>`:'';
  if(!r.key||!l) return ja;
  if(l.lendo) return '<div class="muted small agc-lin" data-agc-lendo role="status">⏱ Conferindo no Jira quem já tinha lançado horas…</div>';
  if(!l.ok) return `${ja}<div class="aviso agc-lin" data-agc-horas>⚠ Não consegui conferir as horas lançadas — ${m.avisar?(l.codigo?'ninguém foi avisado ainda. Abra':'e não sei se quem tem horas foi avisado. Abra'):'abra'} "⏱ horas lançadas"${m.avisar?' e use "📣 Avisar quem tem horas"':' depois'}.</div>`;
  const t=l.total||{}; const eu=aghEu(l); const a=l.aviso; const cortada=l.truncado?' ⚠ O ticket tem apontamentos demais: a conta pode estar incompleta.':'';
  if(!t.pessoas) return `<div class="agc-lin" data-agc-horas>${l.truncado?'⚠ Este ticket tem apontamentos demais — não consegui conferir quem tinha horas neste dia.':'⏱ Ninguém tinha horas lançadas neste ticket neste dia.'}</div>`;
  const aviso=!a||t.pessoas===(eu?1:0)?'':a.falhas>0?` ⚠ Não consegui avisar ${a.falhas} pessoa(s) — tente de novo em "⏱ horas lançadas" ou fale com elas.`:' Quem tem horas foi avisado.';
  return `<div class="aviso agc-lin" data-agc-horas>⏱ Horas já lançadas: <b>${t.pessoas} pessoa${t.pessoas>1?'s':''}, ${esc(fmtH(t.seg))}</b>.${aviso}${cortada}
    <button class="lnk-btn" data-agh-abre="${escA(m.uid)}">${eu?'ver e estornar as minhas':'ver quem tem horas'}</button></div>`;
}
function agcFb(txt, erro){ const fb=document.getElementById('agc-fb'); if(!fb) return; fb.hidden=false; fb.className=erro?'ap-fb err':'ap-fb'; fb.textContent=txt; }
// Cancela o ticket da reunião no Jira com o token da pessoa (espelho de agConcluiReuniao com o filtro INVERTIDO: a transição de
// categoria `done` cujo nome casa /cancel/ — "Cancelar Reunião" no COP; nunca "Participar da Reunião"). Nunca lança.
// → {feito, motivo?, para?, de?, erro?, comentou?}   motivo ∈ erro · ja-cancelado · status (não é de reunião agendada) · sem-transicao
async function agcCancelaTicket(key, id, motivo, ev){
  id=id||idApontar(); if(!id||!key) return { feito:false, motivo:'erro', erro:'sem identidade' };
  const post=(corpo)=>fetch('/api/transicao',{ method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(Object.assign({ issue:key, email:id.email, token:id.token }, corpo)) }).then(r=>r.json());
  try{
    const j=await post({ listar:true });
    if(!j||!j.ok) return { feito:false, motivo:'erro', erro:(j&&j.erro)||'não consegui ler as transições do ticket' };
    const stN=String((j.status&&j.status.nome)||''); const stC=String((j.status&&j.status.categoria)||'');
    if(stC==='done'&&/cancel/i.test(stN)) return { feito:false, motivo:'ja-cancelado', de:stN };
    if(!AG_RE_AGENDADA.test(stN)) return { feito:false, motivo:'status', de:stN, status:stN };   // só ticket de reunião ainda AGENDADA (mesma guarda do agConcluiReuniao)
    const cands=(j.transicoes||[]).filter(t=>t.categoria==='done'&&/cancel/i.test(`${t.nome} ${t.para}`));
    const tr=cands.find(t=>/reuni/i.test(`${t.nome} ${t.para}`))||cands[0];
    if(!tr) return { feito:false, motivo:'sem-transicao', de:stN };
    const r=await post({ transitionId:tr.id, destino:{ nome:tr.para||tr.nome, categoria:'done' } });
    if(!r||!r.ok) return { feito:false, motivo:'erro', erro:(r&&r.erro)||'o Jira recusou a transição' };
    let comentou=true;
    try{   // melhor esforço: o comentário explica o cancelamento a quem abrir o ticket; falha vira só um aviso
      const dia=ev?(ev.inicio||'').slice(0,10):''; const dm=dia?dia.split('-').reverse().slice(0,2).join('/'):'';
      const quem=String(id.nome||id.email||'').trim();
      const cm=await post({ comentar:true, interno:true, texto:`🚫 Reunião não realizada${dm?` em ${dm}`:''} — registrado${quem?` por ${quem}`:''} no Dexterity Hub.${motivo?`\nMotivo: ${motivo}`:''}` });
      comentou=!!(cm&&cm.ok);
    }catch(e){ comentou=false; }
    logAcao({ acao:'status', t:key, de:stN, para:tr.para||tr.nome, motivo:'🚫 reunião não realizada', ok:true }, false);   // quem chama grava a config UMA vez
    try{ invalidaCacheDados(); }catch(e){}
    return { feito:true, de:stN, para:tr.para||tr.nome, comentou };
  }catch(e){ return { feito:false, motivo:'erro', erro:humanizaErro(e) }; }
}
function agcTiraAvisos(evId){
  Object.entries(cfg.inboxAvisos||{}).forEach(([acc,lst])=>{
    const f=(lst||[]).filter(a=>a.evId!==evId);
    if(f.length!==(lst||[]).length){ if(f.length) cfg.inboxAvisos[acc]=f; else delete cfg.inboxAvisos[acc]; }
  });
}
// Resultado em texto puro (toast) quando o modal já não está na tela.
function agcToastRes(res, ev){
  const t=String((ev&&ev.titulo)||'').slice(0,40); const falhas=[];
  if(res.jira&&!res.jira.feito&&res.jira.motivo!=='ja-cancelado'){
    falhas.push(res.jira.motivo==='status'?`o ticket ${res.key} está em «${res.jira.de||''}» e ficou como está`:res.jira.motivo==='sem-transicao'?`o fluxo não tem "Cancelar" para o ${res.key}`:`não consegui cancelar o ticket ${res.key} no Jira${res.jira.erro?` (${res.jira.erro})`:''}`); }
  if(res.convites&&res.convites.erro) falhas.push('não consegui cancelar os convites pendentes');
  toast(falhas.length?`⚠ "${t}" registrada como não realizada, mas ${falhas.join('; ')}.`:`✓ "${t}" registrada como não realizada${res.jira&&res.jira.feito?` — ticket ${res.key} → ${res.jira.para||'Cancelado'}`:''}.`, falhas.length?'warn':'ok');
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
  try{ j=await agTravaPost(Object.assign({ agtrava:'cancelar', motivo, hora:ev.diaTodo?'':String(ev.inicio||'').slice(11,16) }, agTravaMeta(ev))); }catch(e){ j={ ok:false, erro:humanizaErro(e) }; }
  if(!(j&&j.ok)){
    m.gravando=false;
    const msg=(j&&j.criando)?(j.criando.minha?'Você está criando o ticket desta reunião em outra aba — termine lá ou espere 3 min.'
        :`${(j.criando.por&&j.criando.por.nome)||'Outra pessoa'} está criando o ticket desta reunião agora — tente de novo em instantes.`)
      :(j&&j.erro)||'Não consegui registrar agora — tente de novo.';
    if(_agc===m&&agcAberto()){ const b2=document.querySelector('[data-agc-confirma]'); if(b2) b2.disabled=false; agcFb(msg, true); }
    return;
  }
  // a marca está no servidor: daqui para a frente nada a desfaz (Jira que falha só é dito)
  agGuardaTrava(ev, j.trava||Object.assign({}, tvAntes, { canc:{ acc:id.accountId||'', nome:id.nome||'', em:new Date().toISOString(), motivo } }));
  agTiraAlerta(ev.uid);
  agcTiraAvisos(ev.id);   // os avisos "reunião sem ticket" do 📥 Inbox desta reunião saem (na MESMA salvaCfg abaixo)
  const horas=(tvAntes.horas&&tvAntes.horas.acc)?`Já havia horas/convites enviados por <b>${esc(String(tvAntes.horas.nome||'alguém').split(/\s+/)[0])}</b> — nada foi apagado.`:'';
  // o ticket é o que o SERVIDOR confirmou (a tela pode estar velha): sem `trava` na resposta vale o da tela
  const keyS=j.trava?((j.trava.estado==='ok'&&j.trava.k)||''):key;
  const res={ ja:!!j.ja, key:keyS, convites:j.convites||null, jira:null, horas };
  if(keyS) agcLeHoras(m, ev, !j.ja);
  if(quer&&keyS){ res.jira=await agcCancelaTicket(keyS, id, motivo, ev); }
  if(!j.ja) logAcao({ acao:'agenda-nao-aconteceu', t:keyS||String(ev.titulo||''), para:keyS?String(ev.titulo||'').slice(0,100):'', motivo:motivo||undefined, ok:true }, false);
  salvaCfg();   // UMA gravação por ação (só sobe se a config mudou)
  m.gravando=false; m.res=res;
  if(_agc===m&&agcAberto()) agcDesenha(); else agcToastRes(res, ev);   // modal fechado no meio: o resultado (inclusive a falha do Jira) vira toast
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
  if(!confirm(key?`Desfazer o registro de "${ev.titulo}"? O ticket ${key}, se foi cancelado, continua Cancelado no Jira — reabra lá — e os convites de apontamento já cancelados não voltam (peça de novo se precisar). Horas que alguém estornou não voltam sozinhas — cada pessoa recebe o aviso para relançar.`
      :`Desfazer o registro de "${ev.titulo}"? A reunião volta às pendências.`)) return;
  _agcDesfazendo[ev.uid]=true;
  const pinta=(indo)=>document.querySelectorAll(`[data-agc-desfaz="${CSS.escape(ev.id)}"]`).forEach(b=>{ b.disabled=indo; b.textContent=indo?AGC_INDO:'↩ desfazer'; }); pinta(true);   // quem estornou é avisado: pode levar alguns segundos
  let j=null;
  try{ j=await agTravaPost({ agtrava:'cancelar', uid:ev.uid, desfazer:1 }); }catch(e){ j={ ok:false, erro:humanizaErro(e) }; }
  delete _agcDesfazendo[ev.uid]; pinta(false);
  if(!(j&&j.ok)){ toast(`⚠ Não consegui desfazer o registro${j&&j.erro?` (${j.erro})`:''} — tente de novo.`,'warn'); return; }
  agGuardaTrava(ev, j.trava||null);
  logAcao({ acao:'agenda-nao-aconteceu-desfeito', t:key||String(ev.titulo||''), para:key?String(ev.titulo||'').slice(0,100):'', ok:true }, false);
  salvaCfg();
  toast(key?`↩ Registro de "${String(ev.titulo||'').slice(0,40)}" desfeito — o ticket ${key} segue como estava no Jira (reabra lá se foi cancelado) e os convites cancelados não voltam.`
    :`↩ "${String(ev.titulo||'').slice(0,40)}" voltou às pendências.`,'ok');
  if(agcAberto()&&_agc&&_agc.evId===evId) fechaModal();   // só fecha o modal se ele ainda é o DESTA reunião
  if(key&&typeof inboxAghRele==='function') inboxAghRele();   // ⏱ (R363) o que eu tinha estornado nesta reunião vira "relance" no 📥 Inbox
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
document.addEventListener('change',(e)=>{ const t=e.target; if(_agc&&t&&t.id==='agc-jira'){ _agc.jira=t.checked; _agc.jiraTocado=true; } });
document.addEventListener('keydown',(e)=>{
  const t=e.target; if(!_agc||!t||t.id!=='agc-motivo'||e.key!=='Enter') return;
  e.preventDefault(); agcConfirma();
});
