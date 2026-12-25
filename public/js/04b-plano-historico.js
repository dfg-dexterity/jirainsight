// Jira Insights · 04b · 🕓 HISTÓRICO DO PLANO DA SEMANA e 💬 RESPOSTA AO GESTOR (R307, 2026-12-25) — prefixo mph.
// Um modal só: a lista (cada envio, decisão e resposta, semana a semana) e, quando a pessoa responde, o formulário em cima.
// Regras: (a) leitura que chega troca SÓ #mph-lista — o formulário nunca é redesenhado por leitura; (b) o que a pessoa escreve mora em
// _mphF[chave] junto com o `rid` do envio: fechar e reabrir não perde o texto, e repetir o envio com o mesmo `rid` não duplica;
// (c) leitura que falha é erro com "tentar de novo", nunca "sem registros"; (d) todo retorno de await confere a pessoa (`a`) antes de mexer em algo;
// (e) nada na `cfg`; (f) reenviar pede confirmação DENTRO do modal (dois cliques): `window.confirm` pode ser bloqueado no iframe do Teams;
// (g) o reenvio só vale para a decisão e a versão do plano que a pessoa viu — decisão nova encerra o formulário, edição de outra aba manda abrir o plano. No carregamento este arquivo só declara e registra ouvintes. Rotas: POST /api/config?plan=1 {acao:'historico'|'responder'}.
const MPH_MAX=800, MPH_POR_DECISAO=5, MPH_ARMA_MS=10000, MPH_DUPLO_MS=400;
const MPH_TIPOS={ enviado:['📨','Enviado para aprovação'], reenviado:['📨','Reenviado'], envio_retirado:['↩','Envio retirado'], reaberto:['🔓','Reaberto (nova versão)'],
  aprovado:['✅','Aprovado'], devolvido:['↩','Devolvido para ajustes'], resposta:['💬','Resposta ao gestor'], outro:['•','Registro'] };
let _mph=null;        // o modal aberto: {a, acc, nome, semana, f, dados, erro, carregando, seq, novas}
let _mphF={};         // formulários por decisão (chave): {a, chave, semana, status, em, por, comentario, txt, rid, enviando, fim, falta (respondida, só falta reenviar), editado, armado, armadoEm, base, fb}
let _mphFDe='';       // de quem são os formulários guardados
let _mphSeq=0;

function mphEu(){ return String((idApontar()||{}).accountId||''); }
function mphAberto(){ const m=document.getElementById('modal'); return !!(_mph&&m&&!m.hidden&&document.querySelector('#modal-body .mph')); }
function mphMostra(F){ return mphAberto()&&_mph.f===F; }
function mphUuid(){
  if(window.crypto&&typeof crypto.randomUUID==='function') return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16)); b[6]=(b[6]&15)|64; b[8]=(b[8]&63)|128;
  const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
function mphQuando(iso, soDia){
  const t=Date.parse(iso||''); if(!Number.isFinite(t)) return '—';
  const o={timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit'}; if(!soDia) Object.assign(o,{year:'numeric', hour:'2-digit', minute:'2-digit'});
  return new Intl.DateTimeFormat('pt-BR',o).format(new Date(t)).replace(',','');
}
function mphGestor(por){ return !por||por==='gestor'?'o gestor':por; }
// {status, j}: j=null quando não veio JSON. Nunca lança (rede fora = status 0).
async function mphApi(corpo){
  let status=0;
  try{ const r=await fetch('/api/config?plan=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify(corpo) }); status=r.status; return { status, j:await r.json() }; }
  catch(e){ return { status, j:null, offline:!!(e&&e.message===OFFLINE_FRASE) }; }   // offline = o embrulho do fetch (01) nem deixou sair
}
// Erro CERTO = o servidor respondeu que não fez. Sem JSON, 5xx ou formato estranho = não dá para saber.
function mphErroCerto(r){ return !!(r.j&&r.j.ok===false&&r.j.erro&&r.status>=200&&r.status<500); }

// ---- abrir / fechar ----
function mphAbre(o){
  o=o||{}; const a=mphEu();
  if(!a){ if(typeof abreIdentidade==='function') abreIdentidade('ver o histórico do seu planejamento',{leitura:true, depois:()=>mphAbre(o)}); return; }
  if(_mphFDe!==a){ _mphF={}; _mphFDe=a; }
  _mph={ a, acc:o.acc||'', nome:o.nome||'', semana:o.semana||'', f:o.dec?mphForm(o.dec):null, dados:null, erro:'', carregando:false, seq:0, novas:[] };
  abreModal(`<div class="mph"><h2>🕓 Histórico do plano <span class="muted small" id="mph-sub"></span></h2>
    <div id="mph-form"></div>
    <div id="mph-lista" aria-live="polite"></div>
    <div class="mp-form-acoes"><button class="mp-btn" data-mph-fecha="1">Fechar</button></div></div>`);
  mphFormPinta(true); mphCarrega();
}
function mphAbreResposta(chave){
  const d=(typeof mpDecisoes==='function'?mpDecisoes():[]).find(x=>x&&x.chave===chave); if(!d) return;
  mphAbre({semana:d.semana, dec:d});
}
// Trocou ou esqueceu a identidade (inboxZeraPd, 19): nada da pessoa anterior fica na tela nem na memória.
function mphZera(){ if(_mphFDe&&mphEu()===_mphFDe) return; const aberto=mphAberto(); _mphF={}; _mphFDe=''; _mph=null; if(aberto) fechaModal(); }
// O formulário de uma decisão ({chave, semana, status, em, por, comentario}); reabrir devolve o mesmo, com o texto e o `rid`.
function mphForm(d){
  const F=_mphF[d.chave]=_mphF[d.chave]||{ a:mphEu(), chave:d.chave, semana:d.semana, status:d.status, em:d.em, por:d.por||'', comentario:d.comentario||'', txt:'', rid:'', enviando:'', fim:false, falta:false, editado:false, armado:false, armadoEm:0, incerto:false, base:'', fb:null };
  mphDesarma(F);
  if(!F.enviando){ F.fim=false; if(!F.incerto&&!F.falta) F.fb=null; if(!F.rid) F.rid=mphUuid(); }   // `falta` sobrevive: a resposta já foi, reabrir não pode pedir outra
  return F;
}

// ---- histórico ----
async function mphCarrega(){
  const M=_mph; if(!M) return; const s=M.seq=++_mphSeq;
  M.dados=null; M.erro=''; M.carregando=true; mphListaPinta();
  const r=await mphApi({acao:'historico', ...(M.acc?{accountId:M.acc}:{}), ...(M.semana?{semana:M.semana}:{})});
  if(_mph!==M||M.seq!==s||!mphAberto()) return;
  if(mphEu()!==M.a){ fechaModal(); return; }
  M.carregando=false; const j=r.j;
  if(j&&j.ok&&Array.isArray(j.planos)){ M.dados=j; M.novas.forEach(n=>mphJunta(j,n)); if(!M.nome&&j.pessoa&&j.pessoa.nome&&!j.meu) M.nome=j.pessoa.nome; }
  else M.erro=r.offline?'📡 Sem conexão — tente quando a internet voltar.':(r.status&&j&&j.erro)||'Não consegui ler o histórico agora.';
  mphListaPinta(); mphFormSinc();
}
// Acrescenta a resposta recém-enviada ao histórico em memória (uma vez, pelo id).
function mphJunta(dados, n){
  const p=((dados&&dados.planos)||[]).find(x=>x.id===n.plano); if(!p||p.eventos.some(e=>e.id===n.ev.id)) return;
  p.eventos.push(n.ev);
  if(p.decisao&&p.decisao.chave===n.chave){ p.respostas=(Number(p.respostas)||0)+1; p.podeResponder=!!dados.meu&&p.respostas<MPH_POR_DECISAO; }
}
function mphListaPinta(){
  if(!mphAberto()) return; const M=_mph;
  const sub=document.getElementById('mph-sub'); const lista=document.getElementById('mph-lista'); if(!sub||!lista) return;
  const s=M.semana?isoSemana(M.semana):null;
  sub.textContent=[M.nome, s?`semana ${s.num}/${s.ano} (${fmtBR(M.semana).slice(0,5)})`:'todas as semanas'].filter(Boolean).join(' · ');
  lista.innerHTML=mphListaHTML(M);
}
function mphListaHTML(M){
  const todas=M.semana?'<button class="mp-btn" data-mph-todas="1">Ver todas as semanas</button>':'';
  if(M.carregando) return '<div class="estado">Carregando o histórico…</div>';
  if(M.erro) return `<div class="erro">${esc(M.erro)} <button class="mp-btn" data-mph-retry="1">Tentar de novo</button></div>`;
  const D=M.dados; if(!D) return '';
  const semEv=!D.planos.some(p=>p.eventos.length);
  return `${semEv?'<div class="estado">Sem registros de envio ou decisão.</div>':D.planos.map(p=>mphSemanaHTML(p,M)).join('')}
    ${D.mais?'<div class="mp-dim">Mostrando as 26 semanas mais recentes.</div>':''}
    ${D.truncado?'<div class="mp-dim">Histórico longo: mostrando os registros mais recentes.</div>':''}
    ${todas?`<div class="mph-todas">${todas}</div>`:''}`;
}
function mphSemanaHTML(p, M){
  const s=isoSemana(p.semana); let v=1;
  const evs=p.eventos.map(e=>{ const muda=e.versao!==v; v=e.versao; return mphEventoHTML(e,muda,M); }).join('');
  const form=M.f&&p.decisao&&M.f.chave===p.decisao.chave;
  return `<section class="mph-sem" data-mph-semana="${escA(p.semana)}">
    <h3 class="mph-sem-h">Semana ${s.num}/${s.ano} · ${esc(fmtBR(p.semana))} <span class="badge">${esc(MP_STATUS[p.status]||p.status)}</span>${p.versao>1?` <span class="badge" data-tip="Versão atual do plano">v${esc(p.versao)}</span>`:''}</h3>
    ${evs||'<div class="mp-dim">Sem registros de envio ou decisão.</div>'}
    ${p.podeResponder&&!form?`<button class="mp-btn" data-mph-resp="${escA(p.decisao.chave)}">💬 Responder ao gestor</button>`:''}
  </section>`;
}
function mphEventoHTML(e, mudaVersao, M){
  const t=MPH_TIPOS[e.tipo]||MPH_TIPOS.outro; const lado=e.lado==='gestor'?'gestor':'dono';
  const por=e.por||(lado==='gestor'?'gestor':(M.dados&&M.dados.meu?'você':(M.nome||'a pessoa')));
  return `<div class="mph-ev mph-${lado}" data-mph-t="${escA(e.tipo)}">
    <div class="mph-ev-h"><b>${t[0]} ${t[1]}</b> <span class="mp-dim">por ${esc(por)} · ${esc(mphQuando(e.em))}${e.sintetico?' (recuperado do plano)':''}</span>${mudaVersao?` <span class="badge">v${esc(e.versao)}</span>`:''}</div>
    ${e.texto?`<div class="mph-q">${esc(e.texto)}</div>`:''}</div>`;
}

// ---- 💬 formulário de resposta ----
function mphFormPinta(foco){   // só por ação da pessoa (abrir, responder, resultado do envio que muda a forma do formulário)
  const cx=document.getElementById('mph-form'); if(!cx||!mphAberto()) return;
  const F=_mph.f; if(!F){ cx.innerHTML=''; return; }
  const dev=F.status==='devolvido';
  cx.innerHTML=`<div class="mph-dec"><b>${dev?'↩ Devolvido':'✅ Aprovado'}</b> por <b>${esc(F.por||'gestor')}</b> em ${esc(mphQuando(F.em,true))}${F.comentario?`<div class="mph-q">${esc(F.comentario)}</div>`:''}</div>
    ${F.falta?'':`<label class="mph-lbl" for="mph-txt">Sua resposta <span class="mp-dim" id="mph-cont"></span></label>
      <textarea id="mph-txt" class="alx-coment" maxlength="${MPH_MAX}" placeholder="Escreva o que ${escA(mphGestor(F.por))} precisa saber"></textarea>`}
    <div class="mp-form-acoes">${F.falta?'':'<button class="mp-btn mp-btn-p" data-mph-enviar="1">Enviar resposta</button>'}
      ${dev&&!F.editado?`<button class="mp-btn${F.falta?' mp-btn-p':''}" data-mph-reenviar="1" aria-describedby="mph-dica">${F.falta?'Reenviar o plano':'Responder e reenviar o plano'}</button>`:''}
      <button class="mp-btn${F.editado?' mp-btn-p':''}" data-mph-plano="${escA(F.semana)}">Abrir o plano →</button></div>
    ${dev&&!F.editado?'<div class="mp-dim" id="mph-dica" aria-live="polite"></div>':''}
    <div class="ap-fb" id="mph-fb" role="status" hidden></div>`;
  const campo=document.getElementById('mph-txt'); if(campo) campo.value=F.txt;
  mphFormSinc();
  if(foco&&campo&&!window.matchMedia('(pointer:coarse)').matches) campo.focus();
}
// Acerta o que já está na tela (contador, botões, aviso) sem redesenhar: não rouba o foco nem mexe no texto que a pessoa está escrevendo.
function mphFormSinc(){
  if(!mphAberto()||!_mph.f) return; const F=_mph.f; const q=(s)=>document.querySelector(`#mph-form ${s}`);
  const campo=q('#mph-txt'); if(campo){ if(campo.value!==F.txt) campo.value=F.txt; campo.readOnly=!!F.enviando||F.fim; }
  const cont=q('#mph-cont'); if(cont) cont.textContent=`${F.txt.length}/${MPH_MAX}`;
  const sujo=mphPlanoSujo(); if(sujo||F.enviando||F.fim) mphDesarma(F);
  const bE=q('[data-mph-enviar]'); if(bE){ bE.disabled=!!F.enviando||F.fim; bE.textContent=F.enviando==='enviar'?'Enviando…':'Enviar resposta'; }
  const bR=q('[data-mph-reenviar]'); if(bR){ bR.disabled=!!F.enviando||F.fim||sujo; bR.classList.toggle('mph-armado',F.armado); bR.textContent=F.enviando==='reenviar'?'Enviando…':F.armado?'Confirmar o reenvio':(F.falta?'Reenviar o plano':'Responder e reenviar o plano'); }
  const dica=q('#mph-dica'); if(dica){ dica.classList.toggle('mph-armado',F.armado); const m=sujo?'Há alterações do plano sendo salvas — abra o plano para reenviar.'
      :F.armado?`Confirma? ${F.falta?'O plano':'A resposta é enviada e o plano'} da semana ${fmtBR(F.semana).slice(0,5)} vai para aprovação como está salvo e fica bloqueado para edição até a decisão. Para seguir, use “Confirmar o reenvio” em até ${MPH_ARMA_MS/1000} segundos (Esc desiste).`
      :'Reenviar manda o plano como está salvo. Para mudar as atividades, abra o plano.';
    if(dica.textContent!==m) dica.textContent=m; }
  const fb=q('#mph-fb'); if(fb){ fb.hidden=!F.fb; fb.className=`ap-fb ${F.fb?F.fb.t:''}`; fb.textContent=F.fb?F.fb.m:''; }
}
function mphPlanoSujo(){ const mp=estado.minhasemana||{}; return !!(mp.sujo||mp.salvando); }
// Confirmação do reenvio: o 1º clique arma por MPH_ARMA_MS, o 2º envia. Clique duplo ou Enter segurado não confirmam (cada clique cedo demais adia).
let _mphArmaT=null;
function mphArma(F){ F.armado=true; F.armadoEm=Date.now(); F.fb=null; clearTimeout(_mphArmaT); _mphArmaT=setTimeout(()=>{ mphDesarma(F); if(mphMostra(F)) mphFormSinc(); }, MPH_ARMA_MS); mphFormSinc(); }
function mphDesarma(F){ if(!F.armado) return; F.armado=false; clearTimeout(_mphArmaT); }
// O 04 acabou de gravar o plano por esta aba: o que a pessoa editou aqui ela viu, então a base do reenvio pendente acompanha.
function mphPlanoSalvo(w, antes, depois){ Object.values(_mphF).forEach(F=>{ if(F.semana===w&&antes&&depois&&(F.editado||(F.base&&F.base===antes.atualizadoEm))){ F.base=depois.atualizadoEm||''; F.editado=false; } }); }
// O plano `p` ainda está na decisão que o formulário mostra?
function mphMesmaDecisao(F, p){ return !!p&&p.status===F.status&&Date.parse(F.status==='devolvido'?p.devolvidoEm:p.aprovadoEm)===Date.parse(F.em); }
// O resultado aparece no formulário; com o modal já fechado (ou noutra decisão), num aviso.
function mphDiz(F, t, m){ F.fb={t,m}; if(mphMostra(F)) mphFormSinc(); else toast(m, t); }

async function mphEnvia(reenviar, multiplo){
  const F=_mph&&_mph.f; if(!mphAberto()||!F||F.enviando||F.fim) return;
  if(mphEu()!==F.a){ fechaModal(); toast('A identidade mudou — abra de novo.','warn'); return; }
  const texto=F.txt.trim();
  if(!F.falta&&!texto){ mphDiz(F,'err','Escreva a resposta.'); const c=document.getElementById('mph-txt'); if(c) c.focus(); return; }
  if(reenviar){
    if(F.status!=='devolvido') return;
    if(mphPlanoSujo()){ mphFormSinc(); return; }
    if(!F.armado){ mphArma(F); return; }
    if(multiplo||Date.now()-F.armadoEm<MPH_DUPLO_MS){ F.armadoEm=Date.now(); return; }   // duplo clique, por mais lento que seja, não confirma
  }
  mphDesarma(F);
  F.enviando=reenviar?'reenviar':'enviar'; F.fb=null; mphFormSinc();
  try{
    const segue=F.falta||await mphResponde(F, texto, reenviar);
    if(segue&&reenviar) await mphReenvia(F);
  } finally { F.enviando=''; if(mphMostra(F)) mphFormSinc(); }
}
// Grava a resposta. Devolve true quando ela está gravada e o plano pode seguir para o reenvio.
async function mphResponde(F, texto, reenviar){
  const r=await mphApi({acao:'responder', chave:F.chave, texto, rid:F.rid}); const j=r.j;
  if(mphEu()!==F.a){ if(mphMostra(F)) fechaModal(); return false; }
  if(j&&j.ok&&j.resposta){
    F.incerto=false; F.rid=mphUuid();
    const visto=((estado.minhasemana.meu||{})[F.semana]||{}).plano;   // a versão que esta aba já mostrou; se outra aba editou depois, o reenvio dá conflito e a pessoa abre o plano
    F.base=(mphMesmaDecisao(F,visto)&&visto.atualizadoEm)||(j.plano&&j.plano.atualizadoEm)||'';
    mphAplica(F, j);
    if(j.mudou){ if(!j.outroTexto) F.txt=''; mphMudou(F, j.plano, `Sua resposta${j.outroTexto?` (“${j.resposta.texto}”)`:''} já tinha sido registrada.`); return false; }
    if(j.outroTexto){ mphDiz(F,'warn',`A primeira versão desta resposta já tinha sido enviada: “${j.resposta.texto}”. O texto do campo ainda não foi${reenviar?', e o plano não foi reenviado':''} — envie de novo se quiser mandá-lo também.`); return false; }
    F.txt='';
    if(reenviar) return true;
    const a=j.aviso||{}; const quem=mphGestor(F.por); const saiu=((a.teams&&a.teams.enviados)||0)+((a.push&&a.push.enviados)||0)>0;
    const ve=`${quem} vê nas aprovações e no histórico do plano.`;
    mphDiz(F,'ok', saiu?`Resposta enviada — avisamos ${quem}.`:j.ja?`Esta resposta já estava registrada — ${ve}`
      :a.tempoEsgotado?`Resposta registrada, mas não deu para confirmar o aviso — ${ve}`:a.semDestino?`Resposta registrada — ${ve}`:`Resposta registrada, mas o aviso não saiu — ${ve}`);
    return false;
  }
  if(mphErroCerto(r)){
    F.incerto=false;
    if(j.mudou||j.limite) F.fim=true;
    if(r.status===409) F.rid=mphUuid();
    mphDiz(F, F.fim?'warn':'err', F.fim?`${j.erro} ${j.limite||j.registrada===false?'Esta resposta não foi enviada.':'Confira no histórico abaixo se a resposta chegou.'}`:j.erro);
    if(j.mudou){ mphReleMeu(F.semana); if(mphMostra(F)) mphCarrega(); }
    return false;
  }
  if(r.offline){   // certo: nada saiu agora (uma tentativa anterior sem confirmação continua em dúvida)
    mphDiz(F,'err',F.incerto?'📡 Sem conexão — esta tentativa não saiu, e a anterior segue sem confirmação. Tente quando a internet voltar: repetir é seguro, a resposta não duplica.':OFFLINE_FRASE);
    return false;
  }
  F.incerto=true;
  mphDiz(F,'err','Não consegui confirmar o envio. Tente de novo: repetir é seguro, a resposta não duplica.');
  return false;
}
// Reenvia o plano como está salvo. A resposta já está gravada: daqui em diante ela nunca é mandada de novo.
async function mphReenvia(F){
  const r=await mphApi({acao:'enviar', semana:F.semana, base:F.base}); const j=r.j;
  if(mphEu()!==F.a){ if(mphMostra(F)) fechaModal(); return; }
  const p=j&&j.plano; const mp=estado.minhasemana;
  if((j&&j.ok)||(p&&p.status==='enviado')){   // "não está em edição" com o plano já enviado = a tentativa anterior tinha valido
    if(p&&p.itens){ mp.meu=mp.meu||{}; mp.meu[F.semana]={plano:p}; } else if(mp.meu) delete mp.meu[F.semana];
    if(mp.rascW===F.semana&&!mphPlanoSujo()) mp.rascW='';
    F.falta=false; F.editado=false; F.fb=null; mpTiraDecisoes(p);
    if(mphMostra(F)) fechaModal();
    toast('Resposta enviada e plano reenviado para aprovação.','ok'); mphRepinta(); return;
  }
  if(p&&!mphMesmaDecisao(F,p)){ F.falta=false; mphMudou(F, p, 'Sua resposta está registrada, e o plano não foi reenviado agora.'); return; }
  F.falta=true;
  if(j&&j.conflito&&p){   // mesma decisão, plano editado fora daqui: a base nova NÃO é adotada — a pessoa precisa ver o plano antes
    F.editado=true; mphGuardaPlano(F.semana, p);
    F.fb={t:'warn', m:'A resposta foi enviada, mas o plano NÃO foi reenviado (continua devolvido): ele foi editado em outra aba ou aparelho. Abra o plano, confira e envie para aprovação por lá.'};
  } else F.fb={t:'err', m:r.offline?'A resposta foi enviada, mas o plano NÃO foi reenviado: 📡 sem conexão. Tente reenviar quando a internet voltar — a resposta não vai de novo.'
    :mphErroCerto(r)?`A resposta foi enviada, mas o plano NÃO foi reenviado (continua devolvido): ${j.erro}`
    :'A resposta foi enviada, mas o plano NÃO foi reenviado: não consegui confirmar. Tente reenviar o plano — a resposta não vai de novo.'};
  if(estado.vista==='inbox') renderInbox();   // com `falta`, o 💬 Responder da linha segue ligado mesmo na 5ª resposta
  if(mphMostra(F)) mphFormPinta(false); else toast(F.fb.m,F.fb.t);
}
// A versão que o servidor devolveu passa a ser a desta aba (o rascunho com alteração por salvar não é tocado).
function mphGuardaPlano(sem, p){ const mp=estado.minhasemana; if(mphPlanoSujo()) return; if(p&&p.itens){ mp.meu=mp.meu||{}; mp.meu[sem]={plano:p}; } else if(mp.meu) delete mp.meu[sem]; if(mp.rascW===sem) mp.rascW=''; }
// O plano saiu da decisão deste formulário (reenviado, decidido de novo…): o formulário acaba aqui. Devolvido de novo = abre o da decisão NOVA, com o
// motivo novo à vista; nos outros casos fica só o aviso. O plano, o Inbox e o histórico são relidos.
function mphMudou(F, p, antes){
  mphDesarma(F); F.fim=true; F.falta=false; const mostra=mphMostra(F);
  const de=p&&p.status==='devolvido'&&p.devolvidoEm&&!mphMesmaDecisao(F,p);
  const m=`${antes} ${de?'O gestor devolveu o plano de novo: veja o novo motivo antes de responder ou reenviar.':`O plano mudou depois desta decisão (situação agora: ${MP_STATUS[p&&p.status]||'outra'}).`}`;
  F.fb={t:'warn', m};
  if(p) mphGuardaPlano(F.semana, p);
  if(mostra&&de){
    const N=mphForm({chave:`${p.id}|${p.devolvidoEm}`, semana:F.semana, status:'devolvido', em:p.devolvidoEm, por:String(p.devolvidoPor||'').split('<')[0].trim()||'gestor', comentario:p.comentarioGestor||''});
    if(!N.txt) N.txt=F.txt;   // o que ainda não foi enviado continua no campo
    N.fb={t:'warn', m}; _mph.f=N;
  }
  if(mostra){ mphFormPinta(false); mphCarrega(); } else toast(m,'warn');
  mphReleMeu(F.semana);
}
// Reflete a resposta gravada: a linha do Inbox, a lista aberta e, no plano aprovado, o "visto".
function mphAplica(F, j){
  const rs=j.resposta; const d=mpDecisoes().find(x=>x.chave===F.chave);
  const ev={ id:rs.id, tipo:'resposta', versao:(j.plano&&j.plano.versao)||1, em:rs.em, por:(idApontar()||{}).nome||'', lado:'dono', texto:rs.texto, de:F.status, para:F.status };
  const M=_mph&&_mph.a===F.a?_mph:null; const n={ plano:F.chave.split('|')[0], chave:F.chave, ev };
  if(M&&(!M.acc||M.acc===F.a)){ M.novas.push(n); if(M.dados) mphJunta(M.dados,n); mphListaPinta(); }
  if(d){
    const p=((M&&M.dados&&M.dados.planos)||[]).find(x=>x.decisao&&x.decisao.chave===F.chave);   // o histórico lido é a melhor contagem: já tem esta resposta uma vez só
    const contada=j.ja&&!!(d.ultimaResposta&&Date.parse(d.ultimaResposta.em)===Date.parse(rs.em));
    if(typeof d.respostas==='number') d.respostas=p?p.respostas:d.respostas+(contada?0:1);   // sem o campo = a leitura falhou: não vira número
    d.ultimaResposta={em:rs.em, texto:String(rs.texto||'').slice(0,200)};
  }
  if(F.status==='aprovado'&&typeof inboxPlanoDecisoes==='function'&&inboxPlanoDecisoes().some(x=>x.chave===F.chave)) inboxPdVisto(F.chave);
  if(typeof pintaBadgeInbox==='function') pintaBadgeInbox();
  if(estado.vista==='inbox') renderInbox();   // o 📋 Meu Planejamento não mostra a resposta: redesenhá-lo apagaria uma atividade em digitação
}
function mphRepinta(){
  if(typeof pintaBadgeInbox==='function') pintaBadgeInbox();
  if(estado.vista==='inbox') renderInbox(); else if(estado.vista==='minhasemana') renderMinhaSemana(); else if(typeof agendaRenderAcoes==='function') agendaRenderAcoes();
}
// O plano mudou por trás: relê a semana dele (a resposta do `meu` traz as decisões de TODAS as semanas, então o Inbox se corrige junto).
function mphReleMeu(sem){
  mpGaranteMeu(sem, true, ()=>{ const mp=estado.minhasemana; if(mp.rascW===sem&&!mphPlanoSujo()) mp.rascW=''; });
}

// ---- trechos usados pelo 📥 Inbox (19) ----
function mphInboxBotoesHTML(d){
  const cheio=typeof d.respostas==='number'&&d.respostas>=MPH_POR_DECISAO&&!(_mphF[d.chave]&&_mphF[d.chave].falta);   // falta só reenviar: o formulário segue útil
  return `<button class="btn" data-mph-resp="${escA(d.chave)}"${cheio?` disabled title="Você já respondeu ${MPH_POR_DECISAO} vezes a esta decisão"`:''}>💬 Responder</button>
        <button class="btn" data-mph-abre="1" data-mph-sem="${escA(d.semana)}" aria-label="Histórico deste plano" data-tip="Histórico deste plano: envios, decisões e respostas">🕓</button>`;
}
function mphInboxRespostaHTML(d){
  const u=d.ultimaResposta; if(!u) return '';
  return `<div class="ib-pd-resp">💬 Você respondeu em ${esc(mphQuando(u.em,true))}: “${esc(u.texto)}${String(u.texto||'').length>=200?'…':''}”${d.respostas>1?` · ${esc(d.respostas)} respostas`:''}</div>`;
}

// ---- trechos usados pelo gestor: Aprovações e 👤 análise da pessoa (04) ----
function mphBotaoHTML(acc, nome, sem, rot){
  return `<button class="mp-btn" data-mph-abre="1" data-mph-acc="${escA(acc)}" data-mph-nome="${escA(nome||'')}" data-mph-sem="${escA(sem||'')}">${esc(rot)}</button>`;
}
// A última decisão do plano e o que a pessoa respondeu a ela. Sem conversa (ou com a leitura falha: conversa null) o cartão fica como sempre.
function mphConversaHTML(pl){
  const c=pl.conversa; if(!c||!c.decisao) return ''; const d=c.decisao, rs=c.respostas||[];
  if(d.status!=='devolvido'&&!rs.length) return '';
  return `<div class="mph-conv" data-mph-conv="${escA(pl.id)}">
    <div class="mph-ev" data-mph-t="${escA(d.status)}"><div class="mph-ev-h"><b>${d.status==='devolvido'?'↩ Devolvido antes':'✅ Aprovado antes'}</b> <span class="mp-dim">por ${esc(d.por||'gestor')} · ${esc(mphQuando(d.em))}</span></div>${d.comentario?`<div class="mph-q">${esc(d.comentario)}</div>`:''}</div>
    ${rs.map(r=>`<div class="mph-ev" data-mph-t="resposta"><div class="mph-ev-h"><b>💬 ${esc(r.por||pl.nome||'A pessoa')} respondeu</b> <span class="mp-dim">${esc(mphQuando(r.em))}</span></div><div class="mph-q">${esc(r.texto)}</div></div>`).join('')}
  </div>`;
}
// null = não consegui ler (diz isso); lista vazia = sem cartão.
function mphRespostasCardHTML(lista){
  if(lista&&!lista.length) return '';
  return `<div class="card full mp-card" id="mph-resps"><h2>💬 Respostas recentes <span>o que o time respondeu às decisões nos últimos 14 dias</span></h2>
    ${lista?lista.map(r=>{ const s=isoSemana(r.semana); const nome=r.nome||nomePessoaDe(r.accountId); const d=r.decisao;
      const sobre=d?`respondeu à ${d.status==='aprovado'?'aprovação':'devolução'} ${r.minha?'que você fez':`de ${esc(d.por||'gestor')}`}`:'respondeu';
      return `<div class="mph-resp-row" data-mph-r="${escA(r.chave)}">
        <div class="mph-ev-h"><b>${esc(nome)}</b> <span class="mp-dim">${sobre} · ${esc(mphQuando(r.em))}</span></div>
        <div class="mph-q">${esc(r.texto)}</div>
        <div class="mph-resp-pe"><span class="badge">Semana ${s.num}/${s.ano} · ${esc(fmtBR(r.semana))}</span> <span class="badge" data-tip="Situação do plano agora">${esc(MP_STATUS[r.statusPlano]||r.statusPlano)}</span><span class="spacer"></span>${mphBotaoHTML(r.accountId,nome,r.semana,'🕓 Histórico')}</div>
      </div>`; }).join(''):'<div class="erro">Não consegui ler as respostas agora. <button class="mp-btn" data-mp-repend="1">Tentar de novo</button></div>'}
  </div>`;
}

document.addEventListener('click',(e)=>{
  const t=e.target.closest&&e.target.closest('[data-mph-abre],[data-mph-resp],[data-mph-enviar],[data-mph-reenviar],[data-mph-fecha],[data-mph-todas],[data-mph-retry],[data-mph-plano]');
  if(!t||t.disabled) return; const tem=(x)=>t.hasAttribute(`data-mph-${x}`); const val=(x)=>t.getAttribute(`data-mph-${x}`)||'';
  if(tem('abre')){ mphAbre({acc:val('acc'), nome:val('nome'), semana:val('sem')}); return; }
  if(tem('resp')){
    if(!mphAberto()){ mphAbreResposta(val('resp')); return; }
    const p=((_mph.dados&&_mph.dados.planos)||[]).find(x=>x.decisao&&x.decisao.chave===val('resp')); if(!p) return;
    _mph.f=mphForm({...p.decisao, semana:p.semana}); mphFormPinta(true); mphListaPinta();
    document.getElementById('mph-form').scrollIntoView({block:'nearest'}); return; }
  if(!mphAberto()) return;
  if(tem('enviar')) mphEnvia(false);
  else if(tem('reenviar')) mphEnvia(true, e.detail>1);
  else if(tem('fecha')) fechaModal();
  else if(tem('todas')){ _mph.semana=''; mphCarrega(); }
  else if(tem('retry')) mphCarrega();
  else if(tem('plano')){ const mp=estado.minhasemana; mp.w=val('plano'); mp.aba='plano'; mp.form=null; fechaModal(); vaiPara('minhasemana'); }
});
document.addEventListener('input',(e)=>{ if(e.target&&e.target.id==='mph-txt'&&_mph&&_mph.f&&!_mph.f.enviando){ _mph.f.txt=e.target.value; mphDesarma(_mph.f); mphFormSinc(); } });
// Enter segurado: a repetição do teclado viraria um clique atrás do outro e confirmaria o reenvio sozinha. Só a tecla apertada de novo vale.
document.addEventListener('keydown',(e)=>{ if(e.key==='Enter'&&e.repeat&&e.target.closest&&e.target.closest('[data-mph-reenviar],[data-mph-enviar]')) e.preventDefault(); }, true);
// Esc com o reenvio armado só desarma (antes do Esc global, que fecharia o modal).
document.addEventListener('keydown',(e)=>{ if(e.key!=='Escape'||!mphAberto()||!_mph.f||!_mph.f.armado) return; e.preventDefault(); e.stopImmediatePropagation(); mphDesarma(_mph.f); mphFormSinc(); }, true);
