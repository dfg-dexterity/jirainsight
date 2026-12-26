// Jira Insights · 31c · ⏰ LEMBRETES (R210, 2026-12-06, prefixo lmb) — a tela dos lembretes por pessoa.
// O servidor (api/config.js ?lemb=1 + api/_lib/lembretes.js) guarda a preferência de cada pessoa na linha lemb_<accountId> de
// jirainsight_config (nunca na cfg) e o que o TIME liga em cfg.lembretes = {plano:{ativo,hora}, fim:{ativo,hora,limiarH}, resumo:{ativo,hora,ia?}, por, em}
// (chave de papel: só gestor/admin muda; ausente = tudo desligado). Aqui: o cartão ⏰ Meus lembretes da ⚙️ Central (cada pessoa liga/desliga,
// muda a hora dos lembretes de planejar o dia e das horas do dia, o limite deste, e pede um exemplo) e o bloco ⏰ Lembretes do time do cartão do Teams (gestor/admin).
// 🌙 LIMITE das horas do dia (R004): limiarH = 1 a 10 (horas) ou 'meta' (a meta do dia); '' na preferência da pessoa = o do time.
// Regras: o LEITOR lmbCfgTela() nunca cria cfg.lembretes (criar {} no render marcaria a chave como mexida por esta sessão e ela venceria o
// remoto na mescla); só o setter lembCfgSet(patch) cria, e faz UMA salvaCfg(). Estados do cartão: sem-id (nenhuma chamada) · carregando · erro · ok.
// ✨ PARÁGRAFO DE IA do resumo (R329): o TIME liga (cfg.lembretes.resumo.ia, nasce desligado) e só então cada pessoa vê a própria caixa (prefs.resumo.ia; só o
// `false` conta: marcada por padrão). Sem o time ligar, ou sem a chave da IA no servidor, quem não é gestor vê a tela de sempre.
// Lembrete novo = uma linha em LEMB_TIPOS (servidor) + a fase do cron; esta tela desenha o que vier em `tipos`.
const LMB_ORDEM=['plano','fim','resumo'];
const LMB_FAIXA={ plano:[7*60,12*60], fim:[15*60,19*60], resumo:[14*60,18*60] };       // só a rede de segurança quando o servidor ainda não respondeu
const LMB_PADRAO={ plano:'09:30', fim:'17:30', resumo:'16:30' };
const LMB_LIMIARES=['meta',1,2,3,4,5,6,7,8,9,10], LMB_LIMIAR_PADRAO=6;
const LMB_DESC={ plano:'Aviso no Teams e notificação se você ainda não planejou o dia no 📆 Hoje.',
  fim:'Aviso no Teams e notificação no fim do dia se as suas horas apontadas estiverem abaixo do limite — com o que falta e o atalho para apontar.',
  resumo:'Um resumo da sua semana do ⏳ Meu tempo: horas, onde foi o tempo e a qualidade dos registros.' };

function lmbS(){ return estado.lembretes||(estado.lembretes={ cfg:null, carregou:false, carregando:false, erro:'', ocupado:'', msgs:{}, idk:'', seq:0 }); }
function lmbHoras(k){
  const s=lmbS(); const t=s.cfg&&s.cfg.tipos&&s.cfg.tipos[k];
  if(t&&Array.isArray(t.horas)&&t.horas.length) return t.horas;
  const f=LMB_FAIXA[k]||[0,0]; const out=[];
  for(let m=f[0]; m<=f[1]; m+=30) out.push(String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'));
  return out;
}
// O limite das horas do dia: as opções (as do servidor, quando já respondeu), o rótulo e a ida e volta com o <select> (que só tem texto).
function lmbLimiares(){ const t=lmbS().cfg&&lmbS().cfg.tipos&&lmbS().cfg.tipos.fim; const o=t&&t.limiar&&t.limiar.opcoes; return Array.isArray(o)&&o.length?o:LMB_LIMIARES; }
function lmbLimiarRot(v){ return v==='meta'?'a meta do dia':v+'h'; }
function lmbLimiarDe(txt){ return lmbLimiares().find(v=>String(v)===String(txt)); }
function lmbLimiarOpcoes(atual){ return lmbLimiares().map(v=>`<option value="${escA(v)}" ${atual===v?'selected':''}>${esc(lmbLimiarRot(v))}</option>`).join(''); }
// LEITOR do que o time ligou (cfg.lembretes): normaliza e NUNCA cria a chave.
function lembCfgTela(){ return lmbCfgTela(); }
function lmbCfgTela(){
  const L=(cfg&&cfg.lembretes&&typeof cfg.lembretes==='object'&&!Array.isArray(cfg.lembretes))?cfg.lembretes:{};
  const out={ por:String(L.por||''), em:String(L.em||'') };
  LMB_ORDEM.forEach(k=>{ const x=(L[k]&&typeof L[k]==='object')?L[k]:{}; out[k]={ ativo:x.ativo===true, hora:lmbHoras(k).includes(x.hora)?x.hora:LMB_PADRAO[k] }; if(k==='resumo') out[k].ia=x.ia===true; if(k==='fim') out[k].limiarH=lmbLimiares().includes(x.limiarH)?x.limiarH:LMB_LIMIAR_PADRAO; });
  return out;
}
// A chave da IA no servidor: true · false · null (ainda não li, ou o servidor não disse).
function lmbIaChave(){ const c=lmbS().cfg; return c&&c.ia&&typeof c.ia.chave==='boolean'?c.ia.chave:null; }
// A caixa ✨ da pessoa só existe com o resumo E o parágrafo ligados pelo time e a IA disponível no servidor.
function lmbIaPessoal(k, tm){ return k==='resumo'&&!!tm&&tm.ativo&&tm.ia===true&&lmbIaChave()!==false; }
function lmbPodeEditarTime(){ try{ return !!idApontar()&&(souAprovador()||temPapel('admin')); }catch(e){ return false; } }
// SETTER: grava o que o gestor mudou em cfg.lembretes (patch = {plano:{ativo?,hora?}, resumo:{…}}), com por/em, histórico e UMA salvaCfg().
function lembCfgSet(patch){
  if(!lmbPodeEditarTime()){ toast('Só gestores ou admin do painel ligam os lembretes do time.','warn'); return false; }
  const p=(patch&&typeof patch==='object')?patch:{}; const id=idApontar()||{};
  const L=(cfg.lembretes&&typeof cfg.lembretes==='object'&&!Array.isArray(cfg.lembretes))?cfg.lembretes:{};
  const nova=Object.assign({}, L); const mudou=[];
  LMB_ORDEM.forEach(k=>{ if(!p[k]||typeof p[k]!=='object') return;
    const x=(L[k]&&typeof L[k]==='object')?L[k]:{}; const a=Object.assign({ ativo:false, hora:LMB_PADRAO[k] }, k==='fim'?{ limiarH:LMB_LIMIAR_PADRAO }:{}, x);
    if(typeof p[k].ativo==='boolean'&&a.ativo!==p[k].ativo){ a.ativo=p[k].ativo; mudou.push(k+(a.ativo?' ligado':' desligado')); }
    if(typeof p[k].hora==='string'&&lmbHoras(k).includes(p[k].hora)&&a.hora!==p[k].hora){ a.hora=p[k].hora; mudou.push(k+' às '+a.hora); }
    if(k==='fim'&&lmbLimiares().includes(p[k].limiarH)&&a.limiarH!==p[k].limiarH){ a.limiarH=p[k].limiarH; mudou.push(k+' limite '+lmbLimiarRot(a.limiarH)); }
    if(k==='resumo'&&typeof p[k].ia==='boolean'&&(a.ia===true)!==p[k].ia){ a.ia=p[k].ia; mudou.push('parágrafo de IA'+(a.ia?' ligado':' desligado')); }
    nova[k]=a; });
  if(!mudou.length) return false;
  nova.por=String(id.nome||id.email||'').slice(0,80); nova.em=new Date().toISOString();
  cfg.lembretes=nova;
  logAcao({ acao:'lembretes-config', para:mudou.join(' · '), motivo:'Lembretes do time' }, false);
  salvaCfg();
  return true;
}

// ---------- leitura (uma vez por pessoa, só com identidade) ----------
function lmbEstado(){
  if(!idApontar()) return 'sem-id';
  const s=lmbS(); if(!s.carregou||s.carregando) return 'carregando';
  return s.cfg?'ok':'erro';
}
async function lmbCarrega(){
  const s=lmbS(); const id=idApontar(); if(!id) return;
  const k=id.email||''; const seq=++s.seq; s.idk=k; s.carregando=true; s.erro='';
  try{
    const r=await fetch('/api/config?lemb=1',{ headers:pshHeaders() });
    const j=await r.json().catch(()=>({}));
    if(seq!==s.seq) return;                                         // outra leitura (ou outra pessoa) já tomou o lugar
    if(r.ok&&j&&j.ok) s.cfg=j; else { s.cfg=null; s.erro=(j&&j.erro)||('HTTP '+r.status); }
  }catch(err){ if(seq!==s.seq) return; s.cfg=null; s.erro=String(err&&err.message||err); }
  s.carregando=false; s.carregou=true; lmbRepinta();
}
// Seguro para chamar em todo render da ⚙️: não repete leitura em voo, relê se a pessoa trocou e nunca lê sem identidade.
function lmbGarante(forca){
  const s=lmbS(); const id=idApontar(); const k=id?(id.email||''):'';
  if(forca||(s.idk!==k&&(s.carregou||s.carregando))){ s.seq++; s.carregou=false; s.carregando=false; s.cfg=null; s.erro=''; s.msgs={}; s.ocupado=''; s.idk=k; }
  if(!id||s.carregou||s.carregando) return;
  lmbCarrega();
}

// ---------- ações da pessoa ----------
function lmbMsg(k, txt, tipo){ const s=lmbS(); if(txt) s.msgs[k]={ txt:String(txt), tipo:tipo||'' }; else delete s.msgs[k]; }
async function lmbPref(k, patch){
  const s=lmbS(); if(!s.cfg||!LMB_ORDEM.includes(k)) return false;
  const antes=JSON.parse(JSON.stringify(s.cfg.prefs||{}));
  const atual=Object.assign({ on:true, hora:'' }, antes[k]||{});
  s.cfg.prefs=Object.assign({}, antes, { [k]:Object.assign(atual, patch) }); lmbMsg(k,''); lmbRepinta();
  const seq=s.seq;
  try{
    const r=await fetch('/api/config?lemb=1',{ method:'POST', headers:pshHeaders(), body:JSON.stringify({ acao:'prefs', prefs:{ [k]:patch } }) });
    const j=await r.json().catch(()=>({}));
    if(!(r.ok&&j&&j.ok)) throw new Error((j&&j.erro)||('HTTP '+r.status));
    if(seq===s.seq&&s.cfg) s.cfg.prefs=Object.assign({}, s.cfg.prefs, j.prefs||{});
    lmbRepinta(); return true;
  }catch(err){
    if(seq===s.seq&&s.cfg){   // desfaz SÓ o que esta chamada mudou (um 2º clique que gravou — outro campo ou outro lembrete — não some da tela)
      const cur=Object.assign({}, (s.cfg.prefs||{})[k]||{}); const ant=antes[k]||{};
      Object.keys(patch||{}).forEach(f=>{ if(Object.prototype.hasOwnProperty.call(ant,f)) cur[f]=ant[f]; else delete cur[f]; });
      s.cfg.prefs=Object.assign({}, s.cfg.prefs, { [k]:cur }); lmbMsg(k,'Não consegui salvar a preferência (voltei ao que estava): '+String(err&&err.message||err),'err'); lmbRepinta(); }
    return false;
  }
}
async function lmbTestar(k){
  const s=lmbS(); if(s.ocupado||!s.cfg||!LMB_ORDEM.includes(k)) return false;
  const pr=(s.cfg.prefs||{})[k]||{}; const comIa=lmbIaPessoal(k, lmbCfgTela()[k])&&pr.ia!==false;
  s.ocupado=k; lmbMsg(k,''); lmbRepinta(); const seq=s.seq;
  try{
    const r=await fetch('/api/config?lemb=1',{ method:'POST', headers:pshHeaders(), body:JSON.stringify(Object.assign({ acao:'testar', qual:k }, comIa?{ ia:true }:{})) });
    const j=await r.json().catch(()=>({}));
    if(seq!==s.seq) return false;
    if(r.ok&&j&&j.ok){
      const partes=[]; if(j.teams) partes.push('Teams: '+(j.teams.enviados||0)); if(j.push) partes.push('notificação: '+(j.push.enviados||0));
      lmbMsg(k,'🧪 Exemplo enviado'+(partes.length?' ('+partes.join(' · ')+')':'')+' — deve chegar em instantes.','ok'); return true;
    }
    if(r.status===429) lmbMsg(k,(j&&j.erro)||'Um teste por minuto — aguarde um instante.','warn');
    else if(r.status===400) lmbMsg(k,'Este lembrete ainda não tem mensagem de exemplo'+(j&&j.erro&&!/mensagem de exemplo/i.test(j.erro)?' ('+j.erro+')':'')+'.','warn');
    else lmbMsg(k,(j&&j.erro)||('Não consegui enviar o exemplo (HTTP '+r.status+').'),'err');
    return false;
  }catch(err){ if(seq===s.seq) lmbMsg(k,'Não deu para enviar o exemplo: '+String(err&&err.message||err),'err'); return false; }
  finally{ if(seq===s.seq){ s.ocupado=''; lmbRepinta(); } }
}

// ---------- desenho ----------
function lmbItemHTML(k, tp, prefs, tm){
  const s=lmbS(); const p=Object.assign({ on:true, hora:'' }, prefs[k]||{}); const on=p.on!==false; const ocup=!!s.ocupado;
  let hora='';
  if(tp.horaPessoa){
    const opts=(Array.isArray(tp.horas)?tp.horas:lmbHoras(k)).map(h=>`<option value="${escA(h)}" ${p.hora===h?'selected':''}>${esc(h)}</option>`).join('');
    hora=`<div class="campo lmb-hora"><label for="lmb-hora-${escA(k)}">Hora do lembrete</label>
      <select id="lmb-hora-${escA(k)}" data-lmb-hora="${escA(k)}" ${on?'':'disabled'}><option value="" ${p.hora?'':'selected'}>padrão do time (${esc(tm.hora)})</option>${opts}</select></div>`;
  } else hora=`<div class="muted small lmb-fixo">Chega no último dia útil da semana, a partir das ${esc(tm.hora)} (hora do time).</div>`;
  const comLim=!!(tp.limiar&&Array.isArray(tp.limiar.opcoes));
  const limite=comLim?`<div class="campo lmb-hora"><label for="lmb-limiar-${escA(k)}">Avisar abaixo de</label>
      <select id="lmb-limiar-${escA(k)}" data-lmb-limiar="${escA(k)}" ${on?'':'disabled'}><option value="" ${lmbLimiarDe(p.limiarH)===undefined?'selected':''}>padrão do time (${esc(lmbLimiarRot(tm.limiarH))})</option>${lmbLimiarOpcoes(p.limiarH)}</select></div>`:'';
  const aviso=tm.ativo?'':'<div class="aviso lmb-aviso" role="note">O gestor ainda não ligou este lembrete para o time.</div>';
  const ia=lmbIaPessoal(k, tm)?`<label class="cfgc-tog lmb-tog" style="margin-left:26px"><input type="checkbox" data-lmb-ia="${escA(k)}" ${p.ia!==false?'checked':''} ${on?'':'disabled'}> <span><strong>✨ Parágrafo escrito por IA</strong><br><span class="muted small">Um parágrafo sobre a sua semana, escrito a partir dos mesmos números (sem o seu nome). Desmarque para receber só os números: nada do seu resumo vai à IA.</span></span></label>`:'';
  const m=s.msgs[k]; const msg=m?`<div class="aviso lmb-msg ${m.tipo==='ok'?'ok':''}" role="status">${esc(m.txt)}</div>`:'';
  return `<div class="lmb-item" data-lmb-tipo="${escA(k)}">
    <label class="cfgc-tog lmb-tog"><input type="checkbox" data-lmb-on="${escA(k)}" ${on?'checked':''}> <span><strong>${esc(tp.rot||k)}</strong><br><span class="muted small">${esc(LMB_DESC[k]||'')}</span></span></label>
    ${aviso}${ia}
    <div class="lmb-linha">${hora}${limite}<button class="btn lmb-testar" data-lmb-testar="${escA(k)}" ${ocup?'disabled':''}>${s.ocupado===k?'⏳ Enviando…':'🧪 Enviar um exemplo'}</button></div>${comLim?'<div class="muted small lmb-nota">O limite nunca passa da sua meta do dia.</div>':''}${msg}</div>`;
}
function lmbCorpoHTML(){
  const st=lmbEstado(); const s=lmbS();
  if(st==='sem-id') return `<div class="muted small">Os lembretes são por pessoa — o painel precisa saber quem você é. Identifique-se com o seu e-mail e o token do Jira (o mesmo do ⏱ Apontar).</div>
    <div style="margin-top:10px"><button class="btn primario" data-ap-act="config-id">Identificar-se</button></div>`;
  if(st==='carregando') return '<div class="muted small">Carregando os seus lembretes…</div>';
  if(st==='erro') return `<div class="muted small">Não consegui consultar o servidor${s.erro?': '+esc(s.erro):''}.</div><div style="margin-top:10px"><button class="btn" data-lmb-retry>↻ Tentar de novo</button></div>`;
  const j=s.cfg; const tm=lmbCfgTela(); const tipos=(j.tipos&&typeof j.tipos==='object')?j.tipos:{}; const prefs=(j.prefs&&typeof j.prefs==='object')?j.prefs:{};
  const ks=LMB_ORDEM.filter(k=>tipos[k]);
  const c=j.canais||{}; const semCanal=c.teams===false&&c.push===false;
  const canais=semCanal?'<div class="aviso lmb-aviso" role="note">Nenhum canal configurado no servidor — os lembretes não têm como chegar até você (faltam o fluxo de mensagem direta do Teams e as chaves de notificação).</div>'
    :`<div class="muted small">Chegam por ${c.teams===false?'':'mensagem direta no <strong>Teams</strong>, só para você, com os detalhes e os atalhos'}${c.teams!==false&&c.push!==false?', e por ':''}${c.push===false?'':'<strong>notificação</strong> do aparelho, só com o título e uma linha (ative em 🔔 Notificações)'}. Nunca trazem valores em R$.</div>`;
  return canais+ks.map(k=>lmbItemHTML(k,tipos[k],prefs,tm[k])).join('')+'<div class="muted small lmb-nota">Os lembretes só saem em dia útil, fora de ausência e férias. O de planejar some depois que você planeja o dia; o das horas, quando você passa do limite.</div>';
}
function lmbCardHTML(){
  return `<div class="card cfgc lmb-card" id="lmb-card"><h2>⏰ Meus lembretes <span>por mensagem no Teams e notificação</span></h2><div class="lmb-corpo" aria-live="polite">${lmbCorpoHTML()}</div></div>`;
}
function lmbTimeHTML(){
  const L=lmbCfgTela(); const pode=lmbPodeEditarTime(); const dis=pode?'':'disabled';
  const sel=(k)=>`<select id="cf-lemb-${k}-hora" ${(pode&&L[k].ativo)?'':'disabled'}>${lmbHoras(k).map(h=>`<option value="${escA(h)}" ${L[k].hora===h?'selected':''}>${esc(h)}</option>`).join('')}</select>`;
  const chave=lmbIaChave(); const verIa=L.resumo.ativo&&(pode||(L.resumo.ia&&!!lmbS().cfg&&chave!==false));
  const ia=verIa?`<label class="cfgc-tog lmb-tog" style="margin-left:26px"><input type="checkbox" id="cf-lemb-resumo-ia" ${L.resumo.ia?'checked':''} ${dis}> <span><strong>✨ Incluir um parágrafo escrito por IA</strong><br><span class="muted small">A IA recebe só números e as siglas dos projetos (horas, meta, nota, tendência e as dicas do painel); nunca nome, ticket nem comentário. Se a IA falhar, o resumo sai igual, só com os números. Cada pessoa pode desligar o seu em ⏰ Meus lembretes.</span></span></label>
    ${L.resumo.ia&&chave===false?'<div class="aviso lmb-aviso lmb-ia-aviso" role="note">A chave da IA não está configurada no servidor — por enquanto o resumo sai sem o parágrafo.</div>':''}`:'';
  const por=L.por?`<div class="muted small lmb-por">Última mudança: <strong>${esc(L.por)}</strong>${/^\d{4}-\d{2}-\d{2}/.test(L.em)?' em '+esc(L.em.slice(8,10)+'/'+L.em.slice(5,7)+'/'+L.em.slice(0,4)):''}.</div>`:'';
  return `<div class="cfgc-sec lmb-time" id="lmb-time"><h3>⏰ Lembretes do time</h3>
    <div class="muted small">Mensagem direta no Teams e notificação para <strong>cada pessoa</strong> (não vai ao canal). Nascem <strong>desligados</strong>; cada pessoa pode mudar a própria hora ou desligar em ⚙️ Central › ⏰ Meus lembretes. Só dia útil, fora de ausência e férias.</div>
    <label class="cfgc-tog lmb-tog"><input type="checkbox" id="cf-lemb-plano-ativo" ${L.plano.ativo?'checked':''} ${dis}> <span><strong>🌅 Lembrar quem ainda não planejou o dia</strong><br><span class="muted small">No 📆 Hoje, até 2h30 depois da hora escolhida.</span></span></label>
    <div class="mt-form"><div class="campo" style="max-width:200px"><label for="cf-lemb-plano-hora">Hora padrão do time</label>${sel('plano')}</div></div>
    <label class="cfgc-tog lmb-tog"><input type="checkbox" id="cf-lemb-fim-ativo" ${L.fim.ativo?'checked':''} ${dis}> <span><strong>🌙 Lembrar quem está com poucas horas no fim do dia</strong><br><span class="muted small">Às ${esc(L.fim.hora)}, para quem apontou menos que o limite. Uma vez por dia, só para a própria pessoa.</span></span></label>
    <div class="mt-form"><div class="campo" style="max-width:200px"><label for="cf-lemb-fim-hora">Hora padrão do time</label>${sel('fim')}</div>
      <div class="campo" style="max-width:200px"><label for="cf-lemb-fim-limiar">Avisar abaixo de</label><select id="cf-lemb-fim-limiar" ${(pode&&L.fim.ativo)?'':'disabled'}>${lmbLimiarOpcoes(L.fim.limiarH)}</select></div></div>
    <label class="cfgc-tog lmb-tog"><input type="checkbox" id="cf-lemb-resumo-ativo" ${L.resumo.ativo?'checked':''} ${dis}> <span><strong>⏳ Resumo semanal do Meu tempo</strong><br><span class="muted small">No último dia útil da semana: horas, onde foi o tempo e a qualidade dos registros.</span></span></label>
    <div class="mt-form"><div class="campo" style="max-width:200px"><label for="cf-lemb-resumo-hora">A partir das</label>${sel('resumo')}</div></div>${ia}
    ${pode?'':'<div class="muted small">Só gestores ou admin do painel ligam os lembretes do time — aqui você vê como está.</div>'}${por}</div>`;
}
// Repinta só o cartão da pessoa e o bloco do time; devolve o foco ao controle que estava ativo (a mudança acabou de acontecer nele).
function lmbRepinta(){
  try{
    const f=document.activeElement; let sel='';
    if(f&&f.getAttribute){ ['data-lmb-on','data-lmb-hora','data-lmb-limiar','data-lmb-ia','data-lmb-testar'].forEach(a=>{ if(!sel&&f.hasAttribute(a)) sel=`[${a}="${f.getAttribute(a)}"]`; }); if(!sel&&f.id&&/^cf-lemb-/.test(f.id)) sel='#'+f.id; }
    document.querySelectorAll('.lmb-corpo').forEach(n=>{ n.innerHTML=lmbCorpoHTML(); });
    document.querySelectorAll('#lmb-time').forEach(n=>{ n.outerHTML=lmbTimeHTML(); });
    if(sel){ const n=document.querySelector(sel); if(n&&!n.disabled&&n.focus) n.focus(); }
  }catch(e){}
}

document.addEventListener('click', (e)=>{
  const t=e.target.closest&&e.target.closest('[data-lmb-testar],[data-lmb-retry]'); if(!t) return;
  if(t.hasAttribute('data-lmb-retry')) lmbGarante(true);
  else lmbTestar(t.getAttribute('data-lmb-testar'));
});
document.addEventListener('change', (e)=>{
  const t=e.target; if(!t||!t.getAttribute) return;
  if(t.hasAttribute('data-lmb-on')){ lmbPref(t.getAttribute('data-lmb-on'), { on:!!t.checked }); return; }
  if(t.hasAttribute('data-lmb-hora')){ lmbPref(t.getAttribute('data-lmb-hora'), { hora:String(t.value||'') }); return; }
  if(t.hasAttribute('data-lmb-limiar')){ const v=lmbLimiarDe(t.value); lmbPref(t.getAttribute('data-lmb-limiar'), { limiarH:v===undefined?'':v }); return; }
  if(t.hasAttribute('data-lmb-ia')){ lmbPref(t.getAttribute('data-lmb-ia'), { ia:!!t.checked }); return; }
  const m=/^cf-lemb-(plano|fim|resumo)-(ativo|hora|ia|limiar)$/.exec(t.id||''); if(!m) return;
  const k=m[1];
  const ok=lembCfgSet({ [k]:m[2]==='limiar'?{ limiarH:lmbLimiarDe(t.value) }:{ [m[2]]:m[2]==='hora'?String(t.value||''):!!t.checked } });
  if(ok){
    const L=lmbCfgTela(); const rot={ plano:'🌅 Lembrete de planejar o dia', fim:'🌙 Lembrete das horas do dia', resumo:'⏳ Resumo semanal' }[k];
    const lim=k==='fim'?lmbLimiarRot(L.fim.limiarH):'';
    if(m[2]==='ia') toast(L[k].ia?'✨ Parágrafo de IA do resumo: LIGADO para o time.':'✨ Parágrafo de IA do resumo: desligado.','ok');
    else if(m[2]==='limiar') toast(`${rot} — limite: ${lim}.`,'ok');
    else if(k==='fim'&&m[2]==='ativo'&&L.fim.ativo) toast(`${rot}: LIGADO para o time — às ${L.fim.hora}, abaixo ${lim==='a meta do dia'?'da meta do dia':'de '+lim}.`,'ok');
    else toast(m[2]==='ativo'?(L[k].ativo?`${rot}: LIGADO para o time — a partir das ${L[k].hora}.`:`${rot}: desligado.`):`${rot}: hora do time às ${L[k].hora}.`,'ok');
  }
  lmbRepinta();
});
