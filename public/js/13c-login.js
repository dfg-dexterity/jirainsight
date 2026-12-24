// Jira Insights · 13c · 🔑 LOGIN — "Entrar com a Microsoft" (Entra) + token do Jira pedido UMA vez por aparelho, só quando a
// pessoa for GRAVAR (2026-11-29, a pedido do usuário: "permita o login com o Microsoft Entra e com API do Jira").
//   • D1: a Microsoft IDENTIFICA a pessoa (sessão do Hub, assinada pelo servidor, em `Authorization: Bearer` — nunca cookie, nunca
//     na URL); para gravar no Jira a API só aceita o token da própria pessoa, que fica SÓ neste navegador (nunca no servidor).
//   • D2: o login é OPCIONAL — o que abria sem login continua abrindo e quem usa e-mail + token segue exatamente como antes.
// Fluxo: `lgEntrar()` (PKCE S256 + state + nonce → authorize, response_mode=fragment) → volta em `/#code=…&state=…` → o <script> do
// <head> do index.html tira o fragmento da URL (sessionStorage `jirainsight_lg_volta`) e devolve a URL de origem → `lgVolta()` confere
// o state e troca o code no servidor (`POST /api/config?auth=1 {acao:'entra'}`) → identidade `{email,nome,accountId,sessao,sessaoExp,via:'entra'}`
// no `dexterity_apontar_id_v1` (a mesma chave do e-mail + token; o token, se já houver, é mantido). O embrulho do fetch (01-nucleo.js)
// injeta o Bearer e, quando uma gravação volta 401 `precisaToken`, chama `idPedeToken()` (aqui) e REPETE o pedido uma vez.
// Prefixo `lg`. Conteúdo vindo de fora só por textContent/esc(); o token nunca vai ao sessionStorage, à URL, ao log ou à telemetria.
const LG_IDA='jirainsight_lg_ida';         // o que a ida ao authorize guarda: { state, nonce, verifier, url, motivo, em }
const LG_VOLTA='jirainsight_lg_volta';     // o que o <script> do <head> tira do fragmento: { code, state, error, desc }
const LG_TTL_MS=30*60*1000;                // uma ida que demora mais que isso para voltar não vale (o code da Microsoft vive minutos)
const LG_LINK_TOKEN='https://id.atlassian.com/manage-profile/security/api-tokens';
const lg={ cfg:null, cfgP:null, ovP:null, ocupado:false, tmP:null, tmAuth:false };

// ---------- configuração do login (consultada ao abrir o modal de identidade — nunca no boot) ----------
// `{ativo, autorizar, clientId, tenant}`; falha (rede, 5xx) devolve `{ativo:false, falhou:true}` SEM guardar: a próxima abertura tenta de novo.
function lgCfg(forca){
  if(lg.cfg&&!forca) return Promise.resolve(lg.cfg);
  if(lg.cfgP) return lg.cfgP;
  lg.cfgP=fetch('/api/config?auth=cfg',{ cache:'no-store' }).then(r=>r.ok?r.json():null).then(j=>{
    lg.cfgP=null; const e=j&&j.ok&&j.entra;
    if(!e) return { ativo:false, falhou:true };
    lg.cfg={ ativo:!!(e.ativo&&e.autorizar), autorizar:String(e.autorizar||''), clientId:String(e.clientId||''), tenant:String(e.tenant||'') };
    return lg.cfg;
  }).catch(()=>{ lg.cfgP=null; return { ativo:false, falhou:true }; });
  return lg.cfgP;
}

// ---------- PKCE ----------
function lgB64u(bytes){ let s=''; bytes.forEach(b=>{ s+=String.fromCharCode(b); }); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function lgAleatorio(n){ const b=new Uint8Array(n); crypto.getRandomValues(b); return lgB64u(b); }
async function lgDesafio(verifier){ const h=await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(verifier))); return lgB64u(new Uint8Array(h)); }

// ---------- 🪟 dentro do Microsoft Teams (2026-12-22): o app abre como aba (`?teams=1`, marcada no sessionStorage pelo <head>) ----------
// A Microsoft recusa abrir dentro de iframe: o authorize vai para a JANELA do Teams (`/teams/entrar.html`), que devolve só {code,state};
// o verifier e o nonce ficam nesta aba, e a troca é a de sempre (`lgVolta`). O SDK do Teams só é baixado dentro do Teams.
function lgNoTeams(){ try{ return sessionStorage.getItem('jirainsight_teams')==='1'; }catch(e){ return false; } }
function lgTeamsSdk(){
  if(lg.tmP) return lg.tmP;
  lg.tmP=new Promise((ok,falha)=>{
    if(window.microsoftTeams) return ok();
    const s=document.createElement('script'); s.src='/teams/teams-js.min.js';
    s.onload=()=>ok(); s.onerror=()=>{ s.remove(); falha(new Error('sdk')); };
    document.head.appendChild(s);
  }).then(()=>{
    const mt=window.microsoftTeams; if(!mt) throw new Error('sdk');
    let t=0;
    return Promise.race([ mt.app.initialize(), new Promise((_,f)=>{ t=setTimeout(()=>f(new Error('tempo')),8000); }) ]).then(()=>{ clearTimeout(t); return mt; });
  }).catch(e=>{ lg.tmP=null; throw e; });
  return lg.tmP;
}
// `p.ida` = o mesmo objeto do `jirainsight_lg_ida`, guardado AQUI até a volta: as abas do Hub no Teams (Início, Hoje, Apontar) dividem o
// sessionStorage, e uma segunda tentativa noutra aba não pode trocar o state/verifier desta (revisão de 2026-12-22).
async function lgEntrarTeams(p){
  if(lg.tmAuth) return false;   // uma janela de login por vez
  lg.tmAuth=true;
  try{
    let res=null, mt=null;
    // `?teams=1` aberto fora do Teams (link copiado para o navegador): sem o host, a página inteira pode ir ao authorize como sempre.
    try{ mt=await lgTeamsSdk(); }
    catch(e){ if(window.self===window.top){ try{ sessionStorage.removeItem('jirainsight_teams'); }catch(e2){} return 'semTeams'; } }
    try{
      if(!mt) throw new Error('sdk');
      const bruto=await mt.authentication.authenticate({ url:location.origin+'/teams/entrar.html?state='+encodeURIComponent(p.state)+'&nonce='+encodeURIComponent(p.nonce)+'&cc='+encodeURIComponent(p.challenge), width:600, height:640 });
      res=JSON.parse(bruto);
      if(!(res&&res.code&&res.state)) throw new Error('resposta');
    }catch(e){
      const m=String((e&&e.message)||e||'');
      if(/CancelledByUser|access_denied/i.test(m)) toast('O login com a Microsoft foi cancelado — nada foi alterado.','warn');
      else if(/FailedToOpenWindow/i.test(m)) toast('O Teams não abriu a janela de login. Tente de novo.','err');
      else if(/(^|\W)app(\W|$)/.test(m)) toast('A janela de login não reconheceu este app do Teams. Avise o administrador do Hub.','err');
      else toast('Não foi possível entrar com a Microsoft pelo Teams. Tente de novo.','err');
      return false;
    }
    try{ sessionStorage.setItem(LG_IDA, JSON.stringify(p.ida)); sessionStorage.setItem(LG_VOLTA, JSON.stringify({ code:String(res.code), state:String(res.state), error:'', desc:'' })); }
    catch(e){ toast('Não consegui concluir o login: o navegador bloqueou o armazenamento temporário.','err'); return false; }
    const ok=await lgVolta();
    if(ok){ try{ fechaModal(); }catch(e){} }
    return ok;
  }finally{ lg.tmAuth=false; }
}

// ---------- ida: o botão "Entrar com a Microsoft" ----------
async function lgEntrar(motivo){
  if(!(window.crypto&&crypto.subtle&&crypto.getRandomValues)){ toast('Este navegador não permite o login seguro nesta conexão (é preciso HTTPS).','err'); return false; }
  const c=await lgCfg();
  if(!c.ativo){ toast(c.falhou?'Não consegui falar com o servidor agora — tente de novo em instantes.':'O login com a Microsoft não está ligado neste painel.','warn'); return false; }
  const verifier=lgAleatorio(48), state=lgAleatorio(24), nonce=lgAleatorio(24);
  let challenge=''; try{ challenge=await lgDesafio(verifier); }catch(e){ toast('Não consegui preparar o login seguro neste navegador.','err'); return false; }
  const ida={ state, nonce, verifier, url:location.pathname+location.search, motivo:(typeof motivo==='string'?motivo:'').slice(0,120), em:Date.now() };
  // No Teams a janela de login devolve o code a ESTA aba, que guarda o pedido em memória e só o grava na volta (lgEntrarTeams).
  if(lgNoTeams()){ if(lg.tmAuth) return false; const r=await lgEntrarTeams({ state, nonce, challenge, ida }); if(r!=='semTeams') return r; }
  // o que a volta precisa fica só no sessionStorage desta aba (some ao fechar a aba); o verifier nunca sai daqui antes da troca
  try{ sessionStorage.setItem(LG_IDA, JSON.stringify(ida)); }
  catch(e){ toast('Não consegui preparar o login: o navegador bloqueou o armazenamento temporário (modo privado?).','err'); return false; }
  const q={ response_type:'code', client_id:c.clientId, redirect_uri:location.origin+'/', response_mode:'fragment', scope:'openid profile email', state, nonce, code_challenge:challenge, code_challenge_method:'S256' };
  const qs=Object.keys(q).map(k=>k+'='+encodeURIComponent(q[k])).join('&');
  location.assign(c.autorizar+(c.autorizar.indexOf('?')>=0?'&':'?')+qs);
  return true;
}

// ---------- volta: conclui o login no boot ----------
// A identidade nova entra no MESMO objeto do e-mail + token; se a pessoa já tinha token neste aparelho (mesmo e-mail), ele é mantido.
function lgGuardaSessao(j){
  const ant=(typeof idBruto==='function')?idBruto():null;
  const mesma=!!(ant&&String(ant.email||'').trim().toLowerCase()===String(j.email||'').trim().toLowerCase());
  const nova={ email:String(j.email||''), nome:j.nome||j.email||'', accountId:j.accountId||'', sessao:String(j.sessao||''), sessaoExp:Number(j.exp)||0, via:'entra' };
  if(mesma&&ant.token) nova.token=ant.token;
  salvaIdApontar(nova);
  return nova;
}
// Depois de entrar/sair: o que dependia de quem é a pessoa é relido (como o "Validar e salvar" já fazia).
function lgRefaz(){
  try{ if(estado.apontar){ Object.assign(estado.apontar,{ meusLogs:null, recentes:null, extraLogs:[], extraPorDia:{}, meusLogsErro:0 }); estado.apontar.convites=null; } }catch(e){}
  try{ if(idApontar()&&typeof buscaConvites==='function') buscaConvites(); else if(typeof pintaBadgeConvites==='function') pintaBadgeConvites(0); }catch(e){}
  try{ if(idApontar()&&typeof carregaInbox==='function') carregaInbox(true); }catch(e){}
  try{ if(estado.tempo&&typeof render==='function') render(); }catch(e){}   // sem dados ainda = o boot ainda vai desenhar, já com a identidade
}
async function lgVolta(){
  let v=null, ida=null;
  try{ v=JSON.parse(sessionStorage.getItem(LG_VOLTA)||'null'); ida=JSON.parse(sessionStorage.getItem(LG_IDA)||'null'); }catch(e){}
  if(!v||typeof v!=='object') return false;
  try{ sessionStorage.removeItem(LG_VOLTA); sessionStorage.removeItem(LG_IDA); }catch(e){}   // uso único: nada de verifier/code sobrando
  if(v.error&&!v.code){
    const cancelou=/access_denied|consent_required|interaction_required|login_required/i.test(String(v.error));
    toast(cancelou?'O login com a Microsoft foi cancelado ou recusado — nada foi alterado.':'A Microsoft não concluiu o login: '+String(v.desc||v.error).slice(0,160),cancelou?'warn':'err');
    return false;
  }
  const idadeOk=!!(ida&&Date.now()-Number(ida.em||0)<=LG_TTL_MS);
  if(!(v.code&&v.state&&ida&&idadeOk&&String(ida.state)===String(v.state)&&ida.verifier&&ida.nonce)){
    toast(ida&&!idadeOk?'O login demorou demais e expirou. Entre de novo.':'Não consegui confirmar o login: a resposta não corresponde ao pedido feito neste aparelho. Entre de novo.','err'); return false;
  }
  let r=null, j=null;
  try{
    r=await fetch('/api/config?auth=1',{ method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ acao:'entra', code:String(v.code), verifier:String(ida.verifier), nonce:String(ida.nonce), redirect:location.origin+'/' }) });
    j=await r.json().catch(()=>null);
  }catch(e){ toast('Sem conexão com o servidor — o login não foi concluído. Entre de novo.','err'); return false; }
  if(r.ok&&j&&j.ok&&j.sessao){
    const nova=lgGuardaSessao(j); lgRefaz();
    const m=String(ida.motivo||'');
    toast(`Olá, ${nova.nome}! Você entrou com a Microsoft.`+(m?` Agora repita: ${m}.`:''),'ok');
    return true;
  }
  if(j&&j.semJira){
    abreIdentidade(undefined,{ aviso:`A conta Microsoft ${j.email||''} não é um usuário ativo do Jira (o e-mail precisa ser o mesmo do Jira). Peça ao gestor para conferir o seu cadastro — ou entre com o e-mail do Jira + token de API abaixo.` });
    return false;
  }
  const st=r&&r.status;
  toast(st===429?'Muitas tentativas de login. Espere um minuto e tente de novo.':st===503?'O login com a Microsoft ainda não está configurado neste painel.':((j&&j.erro)||'Não foi possível concluir o login com a Microsoft.'),'err');
  return false;
}

// ---------- sair ----------
// O MESMO caminho de "Esquecer minhas credenciais" (limpaIdApontar → idTrocou): cópias offline apagadas e push da pessoa solto.
function lgSair(){
  limpaIdApontar();
  lgRefaz();
  try{ fechaModal(); }catch(e){}
  toast('Você saiu: a sessão e o token foram removidos deste aparelho.','ok');
}

// ---------- validar um token digitado debaixo de uma identidade (sessão ou token recusado) ----------
// `POST ?auth=1 {acao:'eu'}` com o par (e-mail da identidade + token digitado). Só vale `via:'jira'` (o servidor responde pelo TOKEN quando ele
// confere) e o accountId TEM de ser o da identidade — um token válido de outra conta não entra.
async function lgValidaToken(email, token, ref){
  let r=null, j=null;
  try{ r=await fetch('/api/config?auth=1',{ method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ acao:'eu', email, token }) }); j=await r.json().catch(()=>null); }
  catch(e){ return { ok:false, erro:'Sem conexão com o servidor — tente de novo.' }; }
  if(!(r.ok&&j&&j.ok)) return { ok:false, erro:(j&&j.erro)||'O Jira não aceitou esse e-mail + token.' };
  if(j.via!=='jira') return { ok:false, erro:`O Jira não aceitou esse token para ${email}. Confira se é o token de API do SEU usuário e se foi copiado inteiro.` };
  if(ref&&ref.accountId&&j.accountId&&j.accountId!==ref.accountId) return { ok:false, outra:true, erro:`Este token é de outra conta do Jira — use o token de API do seu próprio usuário (${email}).` };
  return { ok:true, j };
}
function lgGuardaToken(token, j){
  const raw=idBruto()||{};
  const nova=Object.assign({}, raw, { token, accountId:raw.accountId||(j&&j.accountId)||'', nome:raw.nome||(j&&j.nome)||raw.email });
  salvaIdApontar(nova);
  return nova;
}

// ---------- 🔑 sobreposição do token (uma por vez; pedidos simultâneos aguardam a MESMA Promise) ----------
// Resolve com a identidade nova (já com token) ou null (cancelou). Sobreposição PRÓPRIA (.lg-bg) — não o #modal: a 🛠 Gestão, as 📞
// Ligações e o 👥 convite já estão num modal. Esc é capturado antes do Esc global (que fecharia o modal de baixo).
function idPedeToken(motivo, opc){
  if(lg.ovP) return lg.ovP;
  const o=opc||{}; const raw=idBruto()||{}; const invalido=o.invalido===true;
  const email=String(raw.email||'');
  lg.ovP=new Promise((resolve)=>{
    const voltaFoco=document.activeElement;
    const titulo=invalido?'🔑 O Jira recusou o seu token':'🔑 Token do Jira — uma vez neste aparelho';
    const txt=invalido
      ?'O token de API guardado neste aparelho foi recusado pelo Jira (venceu, foi revogado ou está errado). Cole um token novo — o antigo só sai quando você confirmar o novo.'
      :'Você entrou com a Microsoft, que identifica você. Para <b>gravar no Jira</b> (apontar horas, mudar status, criar tickets…) a ação sai no <b>seu</b> usuário e o Jira só aceita o seu token de API — informe-o uma vez e ele fica só neste navegador.';
    const box=document.createElement('div'); box.className='lg-bg'; box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true'); box.setAttribute('aria-labelledby','lg-ov-tit'); box.setAttribute('data-invalido',invalido?'1':'0');
    box.innerHTML=`<div class="lg-box">
      <h3 id="lg-ov-tit">${titulo}</h3>
      <div class="small lg-ov-txt">${txt}</div>
      <ol class="lg-passos"><li>Abra <a href="${LG_LINK_TOKEN}" target="_blank" rel="noopener">id.atlassian.com → Tokens de API ↗</a></li>
        <li>Clique em <strong>Criar token de API</strong>, dê um nome (ex.: “Apontamento”) e copie o token.</li><li>Cole abaixo e confirme.</li></ol>
      <div class="lg-campos"><div class="campo"><label for="lg-ov-email">E-mail do Jira</label><input type="text" id="lg-ov-email" value="${escA(email)}" readonly></div>
        <div class="campo"><label for="lg-ov-token">Token de API</label><input type="password" id="lg-ov-token" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="cole o token aqui"></div></div>
      <div class="ap-fb" id="lg-ov-fb" role="status" aria-live="polite" hidden></div>
      <div class="lg-acoes"><button type="button" class="btn primario" id="lg-ov-ok">Validar e guardar</button><button type="button" class="btn" id="lg-ov-cancela">Cancelar</button></div>
      <div class="muted small lg-ov-nota">O token fica salvo <strong>apenas neste navegador</strong> e nunca é guardado no servidor.</div></div>`;
    const campo=box.querySelector('#lg-ov-token'), fb=box.querySelector('#lg-ov-fb'), bOk=box.querySelector('#lg-ov-ok'), bNo=box.querySelector('#lg-ov-cancela');
    let ocupado=false;
    const fim=(v)=>{ document.removeEventListener('keydown',teclas,true); box.remove(); lg.ovP=null;
      try{ if(voltaFoco&&voltaFoco.isConnected&&voltaFoco.focus) voltaFoco.focus(); }catch(e){}
      resolve(v); };
    const msg=(t,cls)=>{ fb.hidden=!t; fb.className='ap-fb'+(cls?' '+cls:''); fb.textContent=t||''; };
    const valida=async()=>{
      if(ocupado) return; const token=campo.value.trim();
      if(!token){ msg('Cole o token de API do Jira.','err'); campo.focus(); return; }
      ocupado=true; bOk.disabled=true; msg('Validando…','');
      const r=await lgValidaToken(email, token, raw);
      if(!r.ok){ ocupado=false; bOk.disabled=false; msg(r.erro,'err'); campo.focus(); campo.select&&campo.select(); return; }
      const nova=lgGuardaToken(token, r.j); campo.value='';
      try{ toast('🔑 Token guardado neste aparelho.','ok'); }catch(e){}
      fim(nova);
    };
    // Esc fecha SÓ esta sobreposição (captura, antes do Esc global); Tab fica preso dentro dela; Enter no campo valida
    function teclas(e){
      if(e.key==='Escape'){ e.stopImmediatePropagation(); e.preventDefault(); if(!ocupado) fim(null); return; }
      if(e.key==='Enter'&&e.target===campo){ e.preventDefault(); valida(); return; }
      if(e.key!=='Tab') return;
      const f=[...box.querySelectorAll('a[href],button:not([disabled]),input:not([readonly]):not([disabled])')].filter(x=>x.offsetParent!==null);
      if(!f.length) return;
      const a=document.activeElement; const dentro=box.contains(a);
      if(e.shiftKey&&(!dentro||a===f[0])){ e.preventDefault(); f[f.length-1].focus(); }
      else if(!e.shiftKey&&(!dentro||a===f[f.length-1])){ e.preventDefault(); f[0].focus(); }
    }
    bOk.addEventListener('click', valida);
    bNo.addEventListener('click', ()=>{ if(!ocupado) fim(null); });
    box.addEventListener('mousedown', (e)=>{ if(e.target===box&&!ocupado) fim(null); });
    document.addEventListener('keydown', teclas, true);
    document.body.appendChild(box);
    try{ campo.focus(); }catch(e){}
  });
  return lg.ovP;
}

// ---------- dentro do modal de identidade ----------
// Quem entrou pela Microsoft: quem é, por onde entrou, se há token neste aparelho, campo para informar/trocar o token, Sair.
function lgEuHTML(id){
  const tem=!!id.token; const ate=Number(id.sessaoExp)?new Date(Number(id.sessaoExp)).toLocaleDateString('pt-BR',{ timeZone:'America/Sao_Paulo' }):'';
  return `<div class="lg-eu">
    <div class="lg-eu-quem">🪟 <b class="lg-eu-nome">${esc(id.nome||id.email)}</b> <span class="muted small">${esc(id.email)}</span></div>
    <div class="small">Entrou com a <b class="lg-eu-via">Microsoft</b>${ate?` · sessão válida até ${esc(ate)}`:''}. As telas de leitura, o planejamento e o 📆 Hoje já funcionam.</div>
    <div class="lg-eu-token small" data-tem="${tem?'1':'0'}">🔑 Token do Jira neste aparelho: <b>${tem?'sim':'ainda não'}</b> — ${tem
      ?'você já pode gravar no Jira (apontar, mudar status, criar tickets). Cole um novo abaixo se quiser trocá-lo.'
      :'ele é pedido uma única vez, na primeira vez que você gravar no Jira. Dá para informar já abaixo.'}</div>
    <div class="mt-form lg-eu-form"><div class="campo" style="flex:1;min-width:220px"><label for="lg-token-campo">${tem?'Trocar o token de API':'Token de API do Jira'}</label>
      <input type="password" id="lg-token-campo" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="cole o token aqui"></div>
      <button type="button" class="btn primario" id="lg-token-salvar">Validar e guardar</button></div>
    <div class="ap-fb" id="lg-token-fb" role="status" aria-live="polite" hidden></div>
    <div class="muted small">Não tem o token? <a href="${LG_LINK_TOKEN}" target="_blank" rel="noopener">id.atlassian.com → Tokens de API ↗</a> → <strong>Criar token de API</strong>. Ele fica salvo <strong>apenas neste navegador</strong>.</div>
    <div class="lg-eu-sair"><button type="button" class="btn" id="lg-sair">Sair</button> <span class="muted small">remove a sessão e o token deste aparelho</span></div>
  </div>`;
}
// O botão "Entrar com a Microsoft" entra no espaço reservado `#lg-ms` do modal quando o servidor diz que o login está ligado.
function lgPintaBotao(){
  const ms=document.getElementById('lg-ms'); if(!ms) return;
  lgCfg().then(c=>{
    const alvo=document.getElementById('lg-ms'); if(!alvo||!c.ativo) return;
    alvo.innerHTML=`<button type="button" class="btn primario lg-entra" id="id-entra">🪟 Entrar com a Microsoft</button>
      <div class="muted small lg-ms-txt">A Microsoft identifica você; o token do Jira só é pedido na primeira vez que você gravar algo.</div>
      <div class="lg-ou"><span>ou e-mail + token de API do Jira</span></div>`;
  });
}
async function lgSalvaTokenDoModal(){
  const campo=document.getElementById('lg-token-campo'), fb=document.getElementById('lg-token-fb'), b=document.getElementById('lg-token-salvar');
  if(!campo||!fb) return;
  const msg=(t,cls)=>{ fb.hidden=!t; fb.className='ap-fb'+(cls?' '+cls:''); fb.textContent=t||''; };
  const token=campo.value.trim(); const raw=idBruto()||{};
  if(!token){ msg('Cole o token de API do Jira.','err'); campo.focus(); return; }
  if(b) b.disabled=true; msg('Validando…','');
  const r=await lgValidaToken(raw.email, token, raw);
  if(b) b.disabled=false;
  if(!r.ok){ msg(r.erro,'err'); return; }
  lgGuardaToken(token, r.j); campo.value='';
  try{ toast('🔑 Token guardado neste aparelho.','ok'); }catch(e){}
  abreIdentidade();   // redesenha: "Token do Jira neste aparelho: sim"
}

// ---------- listeners (delegados, no fim do arquivo da tela) ----------
document.addEventListener('click', (e)=>{
  const t=e.target&&e.target.closest?e.target.closest('#id-entra,#lg-sair,#lg-token-salvar'):null; if(!t) return;
  if(t.id==='id-entra') lgEntrar(_idMotivo||undefined);
  else if(t.id==='lg-sair') lgSair();
  else if(t.id==='lg-token-salvar') lgSalvaTokenDoModal();
});
document.addEventListener('keydown', (e)=>{
  if(e.key==='Enter'&&e.target&&e.target.id==='lg-token-campo'){ e.preventDefault(); lgSalvaTokenDoModal(); }
});
// A volta do login roda DEPOIS de todos os scripts (os adiados executam antes do DOMContentLoaded) — a identidade nova já vale no 1º desenho.
if(document.readyState!=='complete') document.addEventListener('DOMContentLoaded', ()=>{ lgVolta(); }); else setTimeout(()=>{ lgVolta(); },0);   // (scripts adiados executam com readyState 'interactive', ANTES do DOMContentLoaded)
// 🪟 No Teams: avisa o host que a aba carregou e aquece o SDK (o clique em "Entrar" não pode esperar o download).
if(lgNoTeams()) lgTeamsSdk().then(mt=>mt.app.notifySuccess()).catch(()=>{});
