// Jira Insights · 02c · 📁 PROJETO EM FOCO — UM projeto compartilhado pelas quatro telas "de um projeto" do grupo 📁 Projeto
// (ficha · 📅 Marcos e Cronograma · 📋 Status report · 🧭 Pendências) e a barra #pf-barra que o mostra e o troca.
// ---------------------------------------------------------------------------------------------------------------------
// 2026-12-11 (a pedido do usuário: "separe melhor na visão da entrega a visão de um projeto … a ficha, o marcos e cronograma e o
// status report sempre focados em UM projeto; o 'meus projetos' é a visão de vários"). Antes cada aba guardava o SEU projeto, em
// campo, URL e memória diferentes (estado.projetos.sel · estado.cronograma.proj · estado.sr.proj · estado.gp.proj): trocar de aba
// podia trocar de projeto sem a pessoa pedir. Agora:
//   • `pfProj()` é o LEITOR (foco da sessão › memória do navegador › o 1º projeto que a pessoa gerencia › ''). Nunca grava.
//   • `pfSet(k, o)` é o ÚNICO escritor: grava a sessão e a memória (`localStorage jirainsight_proj_foco_v1`; na 1ª leitura adota o
//     `jirainsight_sr_proj_v1` antigo do status report) e propaga o valor ao campo de CADA tela (as telas continuam lendo o campo de
//     sempre — a mudança nelas é mínima). Não navega nem redesenha: quem chama decide. `o.aba` = aba da ficha; `o.gp` = zera também
//     o filtro de pessoa da 🧭 e sai do modo "vários"; `o.semGp` = não mexe na 🧭 (link com vários projetos).
//   • `pfSincroniza(v)` roda no render() antes do despacho: é a REDE DE SEGURANÇA de quem ainda escreve direto no campo da tela
//     (link antigo ?cproj=/?srproj=/?gproj=, push, dashboard…). Campo preenchido com UM projeto e diferente do que o pfSet gravou
//     (`estado.pfoco.vis[v]`) = foi escrito à mão → o campo VENCE (vira o foco); senão, se o campo difere do foco, ele é acertado.
//   • `estado.gp.varios` (só sessão) = a 🧭 Pendências está mostrando VÁRIOS projetos (chip 👤 Meus projetos, "todos" no seletor ou link
//     com várias chaves): o foco não manda nela até a pessoa escolher UM projeto.
//   • URL: `fp=KEY` (e `pfa=<aba>` na ficha) nas quatro vistas; `cproj`/`srproj`/`gproj` continuam LIDOS (links antigos nunca quebram).
// Quem abre uma tela de um projeto passa por `pfSet` (ou `projAbreFicha`, que o chama) — nunca escreve o campo da tela.
const PF_KEY='jirainsight_proj_foco_v1';
const PF_KEY_SR_ANTIGO='jirainsight_sr_proj_v1';
const PF_VISTAS=['projetos','cronograma','statusrep','gp'];
const PF_RE=/^[A-Z][A-Z0-9_]*$/;
const PF_ABAS=['geral','epicos','categorias','evolucao','inconsist'];
function pfOk(k){ return PF_RE.test(String(k||'')); }
function pfMemLe(){
  try{ let k=String(localStorage.getItem(PF_KEY)||'').toUpperCase(); if(pfOk(k)) return k;
    k=String(localStorage.getItem(PF_KEY_SR_ANTIGO)||'').toUpperCase(); if(pfOk(k)) return k; }catch(e){}
  return '';
}
// LEITOR: o projeto em foco. Nunca grava (nem estado, nem memória, nem cfg).
function pfProj(){
  const f=estado.pfoco; if(f&&f.proj) return f.proj;
  const m=pfMemLe(); if(m) return m;
  const id=(typeof idApontar==='function')?idApontar():null;
  const ms=(id&&id.accountId&&typeof meusProjetos==='function')?meusProjetos(id.accountId):[];
  return ms.length?ms[0]:'';
}
// O que cada tela guarda hoje (só leitura): a rede de segurança compara com o que o pfSet gravou.
function pfCampo(v){
  if(v==='projetos') return String((estado.projetos&&estado.projetos.sel)||'');
  if(v==='cronograma') return String((estado.cronograma&&estado.cronograma.proj)||'');
  if(v==='statusrep') return String((estado.sr&&estado.sr.proj)||'');
  if(v==='gp') return String((estado.gp&&estado.gp.proj)||'');
  return '';
}
// Grava `k` no campo da tela `v` (e só nele). Os zeramentos são os que cada tela já fazia ao trocar de projeto.
function pfAplica(v,k,o){
  o=o||{};
  if(v==='projetos'){ const p=estado.projetos; if(!p) return;
    if(o.aba&&PF_ABAS.indexOf(o.aba)>=0) p.aba=o.aba; else if(p.sel!==k) p.aba='geral';
    p.sel=k; }
  else if(v==='cronograma'){ if(estado.cronograma) estado.cronograma.proj=k; }
  else if(v==='statusrep'){ const s=estado.sr; if(!s) return;
    if(s.proj!==k){ s.erro=''; s.cab=null; s.cabProj=''; s.cabErro=''; s.cabRev=''; s.edit=false; s.rasc=null; s.cabConf=null; s.cabFb=''; s.histAberto=false; }
    if(typeof srProjSet==='function') srProjSet(k); else s.proj=k; }
  else if(v==='gp'){ const g=estado.gp; if(!g||o.semGp) return;
    if(g.proj!==k||g.varios||o.gp){ g.proj=k; g.meus=false; g.varios=false; if(!o.mantemResp) g.resp=''; } }   // o.mantemResp = o filtro de pessoa vem da URL (?resp=), não é do projeto anterior
}
// ÚNICO escritor do foco. Devolve true quando gravou. Não navega e não redesenha.
function pfSet(k,o){
  o=o||{}; k=String(k||'').toUpperCase(); if(!pfOk(k)) return false;
  const f=estado.pfoco; f.proj=k; f.vis=f.vis||{};
  try{ localStorage.setItem(PF_KEY,k); }catch(e){}
  PF_VISTAS.forEach((v)=>{ pfAplica(v,k,o); f.vis[v]=k; });
  return true;
}
// Rede de segurança (render): ver o cabeçalho. Para a 🧭 com vários projetos não faz nada.
function pfSincroniza(v){
  if(PF_VISTAS.indexOf(v)<0) return;
  const f=estado.pfoco; f.vis=f.vis||{}; const vis=f.vis[v]||''; const campo=pfCampo(v);
  if(v==='gp'){ const g=estado.gp; if(!g) return;
    if(campo.indexOf(',')>=0){ g.varios=true; return; }           // link/aviso com vários projetos: modo "vários"
    if(campo&&campo!==vis){ pfSet(campo); return; }                // escrito direto (push, dashboard, link): vira o foco
    if(g.varios) return;
    if(!campo){ const k=pfProj(); if(k){ g.proj=k; g.meus=false; f.vis.gp=k; } }
    return; }
  if(campo&&campo!==vis){ pfSet(campo); return; }                  // escrito direto na tela (link antigo, código não migrado): o campo vence
  const k=pfProj(); if(k&&campo!==k){ pfAplica(v,k,{}); f.vis[v]=k; }
}

// ---- 🧩 A barra "📁 Projeto em foco" (#pf-barra, logo abaixo das abas) — só nas quatro vistas de PF_VISTAS ----
function pfBarraRender(){
  const box=document.getElementById('pf-barra'); if(!box) return;
  const v=estado.vista;
  if(PF_VISTAS.indexOf(v)<0){ if(!box.hidden){ box.hidden=true; box.innerHTML=''; box.removeAttribute('data-sig'); } return; }
  const foco=pfProj(); const g=estado.gp;
  const varios=v==='gp'&&!!g&&(!!g.varios||String(g.proj||'').indexOf(',')>=0);
  const rc=(typeof relCtxAtivo==='function')?relCtxAtivo(v):null;
  const cat=(typeof _projetosCache!=='undefined'&&Array.isArray(_projetosCache))?_projetosCache:null;
  if(typeof _projetosCache!=='undefined'&&!_projetosCache&&!estado.pfoco.catB&&typeof garanteProjetos==='function'){
    estado.pfoco.catB=true; garanteProjetos().then(()=>{ pfBarraRender(); }).catch(()=>{}); }
  const id=(typeof idApontar==='function')?idApontar():null;
  const meus=(id&&id.accountId&&typeof meusProjetos==='function')?meusProjetos(id.accountId):[];
  const pode=(k,c)=>!rc||(typeof relProjOk==='function'?relProjOk(k,c):true);
  const nomeDe=(k)=>((typeof projNomeCod==='function')?projNomeCod(k):k);
  const meusOk=meus.filter((k)=>pode(k));
  const resto=(cat||[]).filter((p)=>p&&p.key&&pode(p.key,p.categoria)&&meusOk.indexOf(p.key)<0).sort((a,b)=>String(a.nome||a.key).localeCompare(String(b.nome||b.key),'pt')).map((p)=>p.key);
  const naLista=!!foco&&(meusOk.indexOf(foco)>=0||resto.indexOf(foco)>=0);
  const opt=(k)=>`<option value="${escA(k)}"${(!varios&&k===foco)?' selected':''}>${esc(nomeDe(k))}</option>`;
  let ops='';
  if(varios) ops+='<option value="" selected>— vários projetos —</option>';
  else if(!foco||(!naLista&&rc&&cat)) ops+='<option value="" selected>— escolha o projeto —</option>';
  else if(!naLista) ops+=opt(foco);   // o catálogo ainda não chegou: o foco aparece mesmo assim
  if(meusOk.length) ops+=`<optgroup label="Meus projetos">${meusOk.map(opt).join('')}</optgroup>`;
  ops+=meusOk.length?`<optgroup label="Todos os projetos">${resto.map(opt).join('')}</optgroup>`:resto.map(opt).join('');
  const sig=[v,foco,varios?1:0,cat?cat.length:-1,rc?rc.id:'',meusOk.join(','),resto.length].join('|');
  if(!box.hidden&&box.getAttribute('data-sig')===sig) return;   // nada mudou: não redesenha (não rouba o foco do select)
  const tinha=!!(document.activeElement&&document.activeElement.id==='pf-proj');
  const pj=cat&&foco?cat.find((p)=>p&&p.key===foco):null; const categoria=pj&&pj.categoria?pj.categoria:'';
  box.innerHTML=`<span class="pf-rot" data-tip="Um projeto por vez: a ficha, os Marcos e Cronograma, o Status report e as Pendências mostram SEMPRE este projeto — trocou aqui, trocou em todas as abas">📁 Projeto em foco</span>
    <select id="pf-proj" class="pf-sel" aria-label="Projeto em foco">${ops}</select>
    <button type="button" class="btn pf-trocar" data-pf-trocar="1" aria-label="Escolher o projeto numa lista com busca" data-tip="Escolher o projeto numa lista com busca (Enter escolhe o primeiro)">🔎</button>
    ${categoria&&!varios?`<span class="pf-cat muted small">${esc(categoria)}</span>`:''}
    ${varios?'<span class="pf-varios" role="status">🧭 mostrando vários projetos — escolha um para focar</span>':''}
    <button type="button" class="btn pf-carteira" data-pf-carteira="1" data-goto="cockpit" data-tip="Voltar à 🗂 Carteira: todos os projetos que você gerencia numa tela, o mais urgente primeiro">‹ Carteira</button>`;
  box.setAttribute('data-sig',sig); box.hidden=false;
  if(tinha){ const s=document.getElementById('pf-proj'); if(s) try{ s.focus(); }catch(e){} }
}

// ---- Ficha sem projeto em foco (estado vazio com a escolha) ----
function pfVazioHTML(){
  const id=(typeof idApontar==='function')?idApontar():null;
  const meus=(id&&id.accountId&&typeof meusProjetos==='function')?meusProjetos(id.accountId):[];
  const rec=(typeof tkbRecentes==='function')?tkbRecentes():[];
  const ks=[...new Set([].concat(meus,rec))].filter(pfOk).slice(0,12);
  const bt=ks.map((k)=>`<button type="button" class="chip" data-pf-escolhe="${escA(k)}">📁 ${esc((typeof projNomeCod==='function')?projNomeCod(k):k)}</button>`).join(' ');
  return `<div class="pj-tela"><div class="card full" data-pf-vazio="1"><h2>📁 Ficha do projeto <span>escolha o projeto em foco</span></h2>
    <div class="estado">A ficha mostra <b>um projeto por vez</b> — o mesmo dos Marcos e Cronograma, do Status report e das Pendências. Escolha o projeto abaixo ou na barra <b>📁 Projeto em foco</b>.</div>
    ${bt?`<div class="pf-vazio-l"><span class="muted small">Seus projetos e os recentes:</span> ${bt}</div>`:''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button type="button" class="btn primario" data-pf-trocar="1">🔎 Escolher o projeto…</button><button type="button" class="btn" data-goto="portfolio">🗂 Ver o portfólio</button></div></div></div>`;
}

// ---- Listeners (delegados no document: a barra e o estado vazio vivem fora do #conteudo / dentro dele) ----
function pfEscolheEVai(k){ if(!pfSet(k)) return; render(); estadoParaURL(); }
function pfAbreEscolha(){
  if(typeof abreEscolheProjeto!=='function') return;
  abreEscolheProjeto({ titulo:'🔎 Escolher o projeto em foco', sub:'a ficha, os Marcos e Cronograma, o Status report e as Pendências passam a mostrar este projeto', aoEscolher:(k)=>pfEscolheEVai(k) });
}
document.addEventListener('change',(e)=>{
  const t=e.target; if(!t||t.id!=='pf-proj') return;
  const k=String(t.value||'').toUpperCase(); if(!pfOk(k)) return;
  pfEscolheEVai(k);
});
document.addEventListener('click',(e)=>{
  const c=(s)=>e.target.closest&&e.target.closest(s);
  if(c('[data-pf-trocar]')){ pfAbreEscolha(); return; }
  const es=c('[data-pf-escolhe]'); if(es){ pfEscolheEVai(es.getAttribute('data-pf-escolhe')); return; }
});
