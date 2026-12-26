// Jira Insights · 13 · ⏱ APONTAR — identidade (token da pessoa, só no navegador), minhas horas,
// apontamento rápido, transições, reagendar/transferir/comentar/reclassificar, convites, reunião em grupo.
// ============================ APONTAR (apontamento rápido) ============================
function somaDias(s,n){ let d=s; for(let i=0;i<n;i++) d=proxDia(d); return d; }
// Volta n dias no calendário (somaDias não anda para trás).
function voltaDias(s,n){ const [y,m,d]=String(s).split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d-n)).toISOString().slice(0,10); }
const fmtBR = (iso) => iso ? `${iso.slice(8,10)}/${iso.slice(5,7)}` : '';

// Identidade de quem aponta: e-mail + token de API do Jira, salvos SÓ neste navegador.
// (A API do Jira atribui o worklog ao usuário autenticado — por isso cada pessoa usa
// o próprio token; o token do painel não serve para apontar em nome de outros.)
const ID_KEY='dexterity_apontar_id_v1';
// 🔑 (2026-11-29) A identidade tem DOIS caminhos, no mesmo objeto: e-mail + token de API (como sempre) e/ou a SESSÃO do Hub emitida pelo
// login com a Microsoft (`sessao`, `sessaoExp` em ms, `via:'entra'`). `idApontar()` devolve o objeto quando há e-mail E (token OU sessão
// ainda válida) — quem entrou pela Microsoft e ainda não deu o token é "identificado" para leituras, planejamento, Hoje, Ajuda, push…;
// `id.token` fica `undefined` e as telas NÃO precisam tratar isso: o embrulho do fetch (01) injeta o Bearer, tira `x-jira-token` vazio e,
// quando uma gravação no Jira exige o token, pede-o uma vez (13c `idPedeToken`) e repete o pedido. Nenhum lugar monta `Basic` no cliente.
function idBruto(){ try{ const o=JSON.parse(localStorage.getItem(ID_KEY)); return (o&&typeof o==='object')?o:null; }catch(e){ return null; } }   // o que está guardado, vencido ou não
function idSessaoValida(o){ return !!(o&&o.sessao&&Number(o.sessaoExp)>Date.now()); }
function idApontar(){ const o=idBruto(); return (o&&o.email&&(o.token||idSessaoValida(o)))?o:null; }
function idTemToken(o){ o=o||idApontar(); return !!(o&&o.token); }
function idVia(o){ o=o||idApontar(); if(!o) return ''; return idSessaoValida(o)?'entra':(o.token?'jira':''); }
// Trocar/esquecer a identidade: as cópias offline ('ji-dados-v2', e a v1 antiga) e a inscrição de push são da pessoa ANTERIOR.
function apagaCopiaOffline(){ try{ if(window.caches){ caches.delete('ji-dados-v2').catch(()=>{}); caches.delete('ji-dados-v1').catch(()=>{}); } }catch(e){} }
// "Trocou de identidade" = outra PESSOA (e-mail), o token trocado/retirado, ou saiu. Guardar um token numa identidade que só tinha sessão e
// trocar só a SESSÃO da mesma pessoa (login de novo) NÃO contam: as cópias offline e o push são da pessoa, não da sessão.
function idMudou(ant, nova){
  if(!ant) return false; if(!nova) return true;
  const em=(x)=>String(x.email||'').trim().toLowerCase();
  if(em(ant)!==em(nova)) return true;
  const ta=String(ant.token||''); return !!ta&&ta!==String(nova.token||'');
}
function idTrocou(ant, nova){   // só em evento (o 31b carrega depois): guard typeof
  if(!idMudou(ant, nova)) return;
  apagaCopiaOffline();
  try{ if(typeof hjZera==='function'&&(!nova||String(ant.email||'').trim().toLowerCase()!==String(nova.email||'').trim().toLowerCase())) hjZera(); }catch(e){}   // 📆 Hoje: sair/outra pessoa zera o dia em memória (só trocar o token da mesma pessoa não perde a edição pendente)
  try{ if(typeof inboxZeraPd==='function') inboxZeraPd(); }catch(e){}   // 📋 decisões do plano e "vistos" são da pessoa anterior
  try{ if(typeof aghZera==='function') aghZera(); }catch(e){}   // ⏱ (R363) o modal das horas lançadas é da pessoa anterior
  try{ if(typeof aphConvZera==='function') aphConvZera(); }catch(e){}   // 🧩 conversão em sub-tarefa (#276) de outra pessoa: para de consultar e descarta
  try{ if(typeof rdgZera==='function') rdgZera(); }catch(e){}   // 📰 resumo do dia aberto por outra pessoa
  try{ if(typeof ajdZeraCache==='function'){ ajdZeraCache(); if(typeof ajdRender==='function') ajdRender(); } }catch(e){}   // ❓ a documentação em memória é da identidade anterior
  const mesmaPessoa=!!nova&&String(ant.email||'').trim().toLowerCase()===String(nova.email||'').trim().toLowerCase();   // só trocou o token: o push segue
  try{ if(!mesmaPessoa&&typeof pshSolta==='function') pshSolta(ant); }catch(e){}
}
function salvaIdApontar(o){ const ant=idBruto(); try{ localStorage.setItem(ID_KEY, JSON.stringify(o)); }catch(e){} idTrocou(ant, o); }   // `ant` = o guardado (mesmo com a sessão vencida: as cópias dele são de quem era)
function limpaIdApontar(){ const ant=idBruto(); try{ localStorage.removeItem(ID_KEY); }catch(e){} idTrocou(ant, null); }

// Converte texto de tempo em segundos: "1h30", "2h", "30m", "1:30", "1,5" (=horas).
function parseTempo(str){
  if(str==null) return null;
  const s=String(str).trim().toLowerCase().replace(/\s+/g,'').replace(',','.');
  if(!s) return null;
  let m;
  if((m=s.match(/^(\d+):([0-5]?\d)$/))) return (+m[1])*3600+(+m[2])*60;
  if((m=s.match(/^(\d+(?:\.\d+)?)h(?:([0-5]?\d)m?)?$/))) return Math.round((+m[1])*3600)+((+m[2]||0)*60);
  if((m=s.match(/^(\d+(?:\.\d+)?)m(?:in)?$/))) return Math.round((+m[1])*60);
  if((m=s.match(/^(\d+(?:\.\d+)?)$/))) return Math.round((+m[1])*3600);
  return null;
}

// Cache da lista por (data-limite × incluir-sem-vencimento).
function chaveVenc(){ const ap=estado.apontar; return (ap.ate||hojeSP())+'|'+(ap.semVenc?1:0); }
// Próxima segunda-feira (atalho "Próxima semana") a partir de hoje (fuso SP).
function proximaSegunda(){
  const h=hojeSP(); const wd=new Date(h+'T12:00:00-03:00').getUTCDay();   // 0=dom … 6=sáb
  const diff=((1-wd+7)%7)||7;                                            // dias até a próxima segunda (sempre futura)
  return somaDias(h, diff);
}
async function carregaVenc(ate, forca){
  const ap=estado.apontar;
  const key=ate+'|'+(ap.semVenc?1:0);
  if(!forca && ap.porData[key]) return ap.porData[key];
  const nc=forca||ap.paiSujo||tkNocache();   // 🧩 depois de trocar um pai — e 🪦 depois de qualquer escrita (concluir, reagendar…) — a leitura não pode vir do cache antigo do servidor
  const r=await fetch(`/api/vencimentos?ate=${encodeURIComponent(ate)}${ap.semVenc?'&incluirSemVenc=1':''}${nc?'&nocache=1':''}`);
  const j=await r.json();
  if(j.erro) throw new Error(j.erro);
  if(nc) ap.paiSujo=false;
  if(typeof aphReaplica==='function') aphReaplica(j);   // 🧩 vínculo recente que o servidor ainda não reflete
  j.lidoEm=hojeSP();      // dia (SP) em que o navegador leu — a lista de ontem não serve para o "vencido" de hoje
  j.lidoTs=Date.now();    // e a hora: o seletor 🎫 Ver meus tickets… relê quando a contagem tem mais de 5 min
  ap.porData[key]=j;
  return j;
}

// ---- 🔄 A lista não envelhece na tela (2026-11-23, "eu fecho um ticket e ele continua aberto na ferramenta") ----
// A lista do Apontar vivia a sessão inteira: ticket concluído direto no Jira (ou por um colega) seguia "aberto" até o
// ↻. Agora ela é relida em segundo plano, sem o cache do servidor, quando a pessoa VOLTA à aba (lista com mais de
// 1 min) ou quando a tela é desenhada com a lista com mais de 5 min. Regras: uma leitura em voo; nunca por baixo de
// quem está digitando, de quem trocou o dia/horas/comentário de uma linha ou com um painel/modal aberto (`apEditando`);
// só redesenha se a lista MUDOU (`apAssinatura`).
const AP_REVALIDA_VOLTA_MS=60*1000, AP_REVALIDA_TELA_MS=5*60*1000;
function apAssinatura(d){ return ((d&&d.tickets)||[]).map(t=>[t.k,t.status,t.venc,t.respId,t.seg,t.resumo,t.pai].join('|')).join('\n'); }
function apEditando(){
  const m=document.getElementById('modal'); if(m&&!m.hidden) return true;
  if(document.querySelector('.pg-bg')) return true;                       // 🚧 aviso do planejamento aberto
  const c=document.getElementById('conteudo'); if(!c) return false;
  if(c.querySelector('.ap-trans')) return true;                           // painel de status / reagendar / comentar / 🧩 pai aberto numa linha
  const a=document.activeElement; if(a&&c.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.type!=='checkbox') return true;
  // qualquer campo de uma linha que saiu do valor com que foi desenhado: horas, comentário e também o DIA (revisão do
  // PR #243 — só o dia trocado, já sem foco, voltava para hoje no redesenho e as horas seguintes iam para o dia errado)
  return [...c.querySelectorAll('.ap-row input, .ap-row textarea')].some(i=>i.type!=='checkbox'&&i.value!==i.defaultValue);
}
function apRevalida(minMs){
  const ap=estado.apontar; if(estado.vista!=='apontar'||ap.carregando||ap.revalidando) return;
  const chave=chaveVenc(); const d=ap.porData[chave]; if(!d||!d.lidoTs) return;
  if(Date.now()-d.lidoTs<minMs||apEditando()) return;
  ap.revalidando=true; const antes=apAssinatura(d); const ate=ap.ate;
  carregaVenc(ate,true).then(j=>{ ap.revalidando=false;
    if(estado.vista!=='apontar'||chaveVenc()!==chave||apAssinatura(j)===antes||apEditando()) return;   // igual, ou a pessoa começou a digitar: o próximo desenho já usa a lista nova
    renderApontar();
  }).catch(()=>{ ap.revalidando=false; });   // falhou: a lista da tela segue valendo; o ↻ e a próxima volta tentam de novo
}

// ---- Base das MINHAS horas por dia (2026-10-20, a pedido do usuário: "apontei num dia que já passou e o painel
// disse que era o primeiro lançamento do dia") ----
// Antes o total do dia somava `estado.tempo.worklogs` — o PERÍODO selecionado no topo (padrão 7 dias), que o ⏱ Apontar
// nem mostra. Dia fora dele entrava na conta só com o lançamento recém-feito. Agora o Apontar tem a própria janela:
// `estado.apontar.meusLogs = {de, ate, logs:[{d, s, k, p, dt, resumo}]}` — SÓ os meus worklogs, lidos de
// /api/tempo?desde&ate (hoje-13 → hoje; alargada para trás quando um dia mais antigo é pedido). A janela manda nos
// dias que cobre; fora dela o período do topo ainda vale; o acumulador otimista (extraPorDia) soma por cima.
function apMeusLogs(){ const m=estado.apontar.meusLogs; const id=idApontar();
  return (m&&Array.isArray(m.logs)&&id&&m.a===id.accountId)?m:null; }   // janela de OUTRA identidade não vale (trocar usuário)
// Meus worklogs entre dois dias (inclusive): a janela nos dias que cobre, o período do topo fora dela. Sem os extras.
function minhasLogsEntre(de, ate){
  const id=idApontar(); const out=[]; const m=apMeusLogs(); if(!(id&&id.accountId)) return out;
  (m?m.logs:[]).forEach(w=>{ if(w.d>=de&&w.d<=ate) out.push({d:w.d, s:w.s, k:w.k, p:w.p||'', dt:w.dt}); });
  ((estado.tempo&&estado.tempo.worklogs)||[]).forEach(w=>{
    if(w.a!==id.accountId) return; const d=(w.d||'').slice(0,10); if(!d||d<de||d>ate||(m&&d>=m.de&&d<=m.ate)) return;
    out.push({d, s:Number(w.s)||0, k:w.k||'', p:w.p||(w.k?String(w.k).split('-')[0]:''), dt:w.d||''});
  });
  return out;
}
// Ticket que saiu do Jira ou mudou de chave (reclassificar, vincular): o otimista dele não reconcilia nunca — sai.
function apExtrasRemoveTicket(k){
  const ap=estado.apontar; if(!k) return;
  tkSaiu(k);   // 🪦 a chave deixou de existir: sai das listas de abertos em memória e não volta pela releitura (cache do servidor)
  try{ tkEscreveuHoras(); }catch(e){}   // ⏱ as horas dela mudaram de ticket: as telas do período releem sem o cache do servidor
  ap.extraLogs=(ap.extraLogs||[]).filter(x=>x.k!==k);
  const por={}; ap.extraLogs.forEach(x=>{ por[x.d]=(por[x.d]||0)+x.s; }); ap.extraPorDia=por;
}
// ⏱ (R363) Um worklog MEU foi estornado (03c-agenda-horas): sai UM lançamento igual do que está na tela — primeiro o otimista desta sessão,
// senão o da janela (ou o do período do topo, no dia que ela não cobre) e o do card do time. O Clockwork demora a refletir o DELETE e a leitura
// de horas não traz o id do apontamento: um igual que ainda aparece pode ser o apagado OU um que existe (relançado noutro aparelho, lançado de
// novo). Quem sabe é o Jira: enquanto houver lápide (`ap.estornos`), a releitura pergunta a ele quantos iguais eu tenho (a mesma leitura do
// modal ⏱, em paralelo) e a janela fica com esse número. Sem resposta, mostra o que o Clockwork trouxe — nunca esconde hora que pode existir.
// A lápide acaba na primeira leitura que bate com o Jira (ou em 10 min; depois de relançar, só no prazo). Sem lápide nada muda na leitura.
const AP_ESTORNO_MS=10*60*1000, AP_ESTORNO_ESPERA_MS=6000;
function apEstornaLocal(dia, seg, k, uid){
  const ap=estado.apontar, id=idApontar(); if(!dia||!seg||!k||!(id&&id.accountId)) return;
  const eq=(w)=>w.d===dia&&w.k===k&&Number(w.s)===seg; const tira=(l,f)=>{ const i=Array.isArray(l)?l.findIndex(f):-1; if(i>=0) l.splice(i,1); return i>=0; };
  const janela=apMeusLogsCobre(dia)?apMeusLogs().logs:null; const doPeriodo=(w)=>w.a===id.accountId&&String(w.d||'').slice(0,10)===dia&&w.k===k&&Number(w.s)===seg;
  const base=janela||((estado.tempo&&estado.tempo.worklogs)||[]); const eqB=janela?eq:doPeriodo;
  ap.extraLogs=ap.extraLogs||[]; const n0=base.filter(eqB).length+ap.extraLogs.filter(eq).length;
  if(tira(ap.extraLogs, eq)) apExtraPorDiaRefaz(); else tira(base, eqB);
  tira(estado.acoes&&estado.acoes.sem, doPeriodo);
  if(n0) (ap.estornos=ap.estornos||[]).push({ a:id.accountId, uid:uid||'', d:dia, k, s:seg, n0, em:Date.now(), ate:Date.now()+AP_ESTORNO_MS });
  ap.meusLogsEscreveu=true; ap.recentes=null; try{ tkEscreveuHoras(); }catch(e){}
}
function apExtraPorDiaRefaz(){ const ap=estado.apontar; const por={}; (ap.extraLogs||[]).forEach(x=>{ por[x.d]=(por[x.d]||0)+x.s; }); ap.extraPorDia=por; }
// O estornado voltou ao Jira (relancei aqui, ou já tinha sido relançado noutro aparelho): a próxima leitura é nova e continua conferindo no
// Jira — o Clockwork pode mostrar os dois (o apagado e o novo) ou nenhum por alguns minutos.
function apEstornoRelancado(dia, seg, k){
  const ap=estado.apontar; const e=(ap.estornos||[]).find(x=>!x.rl&&x.d===dia&&x.k===k&&x.s===seg);
  if(e){ e.rl=true; e.ate=Date.now()+AP_ESTORNO_MS; } ap.meusLogsEscreveu=true;
}
// Pergunta ao Jira (uma vez por reunião) o que existe de verdade. null = sem lápide: a leitura segue como sempre. `extras` = o otimista no
// momento da pergunta: se mudar até a resposta, a contagem do Jira pode não incluir o lançamento novo e não vale.
function apEstornosConfere(a){
  const ap=estado.apontar; const vivas=(ap.estornos||[]).filter(e=>e.a===a&&e.ate>Date.now()); if(!vivas.length||typeof aghPost!=='function') return null;
  const extras=(ap.extraLogs||[]).slice(); const uids=[...new Set(vivas.map(e=>e.uid).filter(Boolean))]; let t;
  return Promise.race([Promise.all(uids.map(u=>aghPost(u).then(j=>[u,j]))), new Promise(r=>{ t=setTimeout(()=>r([]), AP_ESTORNO_ESPERA_MS); })])
    .then(l=>{ clearTimeout(t); return { por:Object.fromEntries(l), extras }; });
}
// Meus lançamentos iguais ao da lápide que existem no Jira, ou null (não sei: falhou, lista cortada, a reunião está noutro ticket ou dia).
function apEstornoNoJira(e, conf){
  const j=conf&&conf.por[e.uid]; if(!(j&&j.ok)||j.truncado||j.k!==e.k||!(j.dias||[j.dia]).includes(e.d)) return null;
  const eq=(x)=>x.d===e.d&&x.k===e.k&&x.s===e.s; if(conf.extras.filter(eq).length!==(estado.apontar.extraLogs||[]).filter(eq).length) return null;
  const eu=j.pessoas.find(p=>p.eu); return ((eu&&eu.itens)||[]).filter(w=>(w.dia||j.dia)===e.d&&w.seg===e.s);
}
function apEstornosAplica(logs, a, de, ate, conf, pedidoEm){
  const ap=estado.apontar; if(!(ap.estornos&&ap.estornos.length)) return;
  ap.estornos=ap.estornos.filter(e=>{
    if(e.a!==a||e.ate<=Date.now()) return false;
    if(e.d<de||e.d>ate) return true;   // esta leitura não cobre o dia
    const eq=(w)=>w.d===e.d&&w.k===e.k&&w.s===e.s; const n=logs.filter(eq).length; const tira=()=>{ for(let i=logs.length-1;i>=0;i--) if(eq(logs[i])){ logs.splice(i,1); return; } };
    if(e.em>=pedidoEm){ if(n>=e.n0) tira(); return true; }   // a leitura foi pedida antes do estorno: traz o apagado com certeza
    const real=apEstornoNoJira(e, conf); if(!real) return true;   // na dúvida mostra; a próxima leitura pergunta de novo
    for(let i=n;i>real.length;i--) tira();
    for(let i=n;i<real.length;i++) logs.push({ d:e.d, s:e.s, k:e.k, p:String(e.k).split('-')[0], dt:`${e.d}T${real[i].hora||'09:00'}:00.000-0300`, resumo:'' });   // existe no Jira e o Clockwork ainda não trouxe
    if((ap.extraLogs||[]).some(eq)){ ap.extraLogs=ap.extraLogs.filter(x=>!eq(x)); apExtraPorDiaRefaz(); }   // o otimista já está na conta do Jira
    return !!e.rl||n!==real.length;
  });
}
function apMeusLogsCobre(d){ const m=apMeusLogs(); return !!(m&&d&&d>=m.de&&d<=m.ate); }
// Quanto EU já apontei num ticket num dia, em segundos (janela ou período + o que acabei de lançar). `null` = não sei
// (nem a janela nem o período cobrem o dia). É a régua dos convites (2026-11-24): a caixa "as minhas horas" nasce
// MARCADA, a não ser que eu já tenha horas naquele ticket naquele dia — aí marcar de novo seria um segundo worklog.
function apMeuNoTicket(k, dia){
  const id=idApontar(); if(!(id&&id.accountId&&k&&dia)) return null;
  const extra=(estado.apontar.extraLogs||[]).reduce((t,x)=>t+((x.d===dia&&x.k===k)?(Number(x.s)||0):0),0);
  if(!(apMeusLogsCobre(dia)||apTempoCobre(dia))) return extra>0?extra:null;
  return minhasLogsEntre(dia,dia).reduce((t,w)=>t+(w.k===k?(Number(w.s)||0):0),0)+extra;
}
function apTempoCobre(d){ const mt=estado.tempo&&estado.tempo.meta; return !!(mt&&mt.startDate&&mt.endDate&&d>=mt.startDate&&d<=mt.endDate); }
function minhasHorasPorDia(){
  const id=idApontar(); const out={}; const m=apMeusLogs();
  if(id && id.accountId){
    (m?m.logs:[]).forEach(w=>{ out[w.d]=(out[w.d]||0)+w.s; });
    ((estado.tempo&&estado.tempo.worklogs)||[]).forEach(w=>{
      if(w.a!==id.accountId) return; const d=(w.d||'').slice(0,10); if(!d||(m&&d>=m.de&&d<=m.ate)) return;
      out[d]=(out[d]||0)+(Number(w.s)||0);
    });
  }
  const ex=estado.apontar.extraPorDia||{};
  Object.keys(ex).forEach(d=>{ out[d]=(out[d]||0)+ex[d]; });
  return out;
}
// Garante a janela cobrindo [dia (ou hoje-13, o mais antigo) → hoje]. Devolve a janela (ou null se a leitura falhou —
// quem lê cai no período do topo). Uma leitura em voo por vez; a janela só alarga, nunca encolhe.
function apGaranteMeusLogs(dia){
  const ap=estado.apontar; const id=idApontar(); if(!(id&&id.accountId)) return Promise.resolve(null);
  const hoje=hojeSP(); let de=voltaDias(hoje,13); if(dia&&/^\d{4}-\d{2}-\d{2}$/.test(dia)&&dia<de) de=dia;
  const teto=voltaDias(hoje,399); if(de<teto) de=teto;   // o /api/tempo aceita 400 dias; além disso ele cairia em silêncio nos "7 dias"
  const m=apMeusLogs();
  // meusLogsVelho (2026-11-26): o card ⏱ Apontamento do time da Início acabou de reler a semana — a janela é relida junto
  // (respeitando o cache do servidor, diferente do sujo/escreveu), senão a MINHA linha e os tiles ficavam na leitura antiga
  if(m&&m.de<=de&&m.ate>=hoje&&!ap.meusLogsSujo&&!ap.meusLogsEscreveu&&!ap.meusLogsVelho) return Promise.resolve(m);
  if(m&&m.de<de) de=m.de;
  if(ap.meusLogsP){ if(ap.meusLogsDe<=de) return ap.meusLogsP; return ap.meusLogsP.then(()=>apGaranteMeusLogs(dia)); }
  if(ap.meusLogsErro&&Date.now()-ap.meusLogsErro<30000) return Promise.resolve(null);   // acabou de falhar: não insiste
  ap.meusLogsDe=de;
  // Releitura pedida (↻, dado excluído) ou gravação feita nesta sessão: sem o cache de 20 min do servidor.
  // (2026-11-24) e também nos 21 min seguintes a QUALQUER lançamento deste navegador (`tkNocacheHoras`, vale depois do
  // F5 e entre abas): a janela decide se a caixa "as minhas horas" dos convites nasce marcada — não pode vir velha.
  // ⚡ (login-perf P7) com o servidor conferindo as marcas (X-JI-Marcas) o `meusLogsEscreveu` NÃO precisa mais furar o cache:
  // a gravação tocou a marca "horas" e o cache anterior a ela não vale. `meusLogsSujo` (↻, 🔁 automação, cada leitura do
  // período) continua pedindo `nocache=1`.
  const escreveu0=!!ap.meusLogsEscreveu;
  const fresco=!!(ap.meusLogsSujo||(escreveu0&&!window.__jiMarcas)||tkNocacheHoras());
  const pedidoEm=Date.now();   // quando ESTA leitura foi pedida (a 🔁 automação das horas só confia numa leitura sem cache feita depois de ela começar)
  const conf=apEstornosConfere(id.accountId);   // ⏱ (R363) null sem estorno recente: a leitura é a de sempre
  const p=fetch(`/api/tempo?desde=${de}&ate=${hoje}${fresco?'&nocache=1':''}`).then(r=>r.json()).then(j=>conf?conf.then(c=>[j,c]):[j,null]).then(([j,noJira])=>{
    if(!j||!Array.isArray(j.worklogs)) throw new Error((j&&j.erro)||'tempo');
    const mt=j.meta||{};   // só vale o intervalo que o servidor DEVOLVEU (um pedido inválido viria como "7 dias")
    if(mt.janela&&mt.janela!=='custom') throw new Error('intervalo');
    // ⚡ (login-perf P1) o apontamento já não espera esta leitura: ela pode chegar com um POST /api/apontar no ar. Aí não dá
    // para saber se o worklog novo entrou na resposta (e o otimista, registrado depois do POST, o contaria de novo) —
    // a resposta é descartada e `apTotalDepois` lê de novo quando a gravação termina.
    if((ap.gravando||0)>0){ ap.meusLogsDescartada=true; return m||null; }
    const deSrv=mt.startDate||de, ateSrv=mt.endDate||hoje;
    const nomes=j.resumos||{};
    const logs=j.worklogs.filter(w=>w.a===id.accountId).map(w=>({ d:(w.d||'').slice(0,10), s:Number(w.s)||0, k:w.k||'',
      p:w.p||(w.k?String(w.k).split('-')[0]:''), dt:w.d||'', resumo:nomes[w.k]||'' })).filter(w=>w.d>=deSrv&&w.d<=ateSrv);
    apEstornosAplica(logs, id.accountId, deSrv, ateSrv, noJira, pedidoEm);   // ⏱ (R363) o que acabei de estornar não volta enquanto o Clockwork não reflete
    // O que esta sessão apontou e JÁ voltou na leitura sai do acumulador otimista; o que ainda não voltou (Clockwork
    // atrasado, cache) continua contando. Só o que é NOVO em relação à base anterior pode casar com um extra — um worklog
    // igual que já existia antes do apontamento (1h + 1h no mesmo ticket) não engole o lançamento de agora.
    const chave=(w)=>`${w.d}|${w.k}|${w.s}`; const antes=new Map();
    const base=m?m.logs:minhasLogsEntre(deSrv, ateSrv);
    base.forEach(w=>{ if(w.d>=deSrv&&w.d<=ateSrv) antes.set(chave(w),(antes.get(chave(w))||0)+1); });
    const usados=new Set();
    logs.forEach((w,i)=>{ const c=chave(w); const n=antes.get(c)||0; if(n>0){ antes.set(c,n-1); usados.add(i); } });
    const sobra=[];
    (ap.extraLogs||[]).forEach(x=>{ if(x.d<deSrv||x.d>ateSrv){ sobra.push(x); return; }
      const i=logs.findIndex((w,i2)=>!usados.has(i2)&&w.d===x.d&&w.k===x.k&&w.s===x.s);
      if(i>=0) usados.add(i); else sobra.push(x); });
    ap.extraLogs=sobra; const por={}; sobra.forEach(x=>{ por[x.d]=(por[x.d]||0)+x.s; }); ap.extraPorDia=por;
    ap.meusLogs={ de:deSrv, ate:ateSrv, a:id.accountId, logs, em:pedidoEm, nc:fresco }; ap.meusLogsSujo=false; ap.meusLogsVelho=false; ap.meusLogsErro=0;
    if(fresco||escreveu0) ap.meusLogsEscreveu=false;
    if((ap.estornos||[]).some(e=>e.em>=pedidoEm)) ap.meusLogsEscreveu=true;   // estornei com esta leitura no ar: a próxima tem de ser nova
    return ap.meusLogs;
  }).catch(()=>{ ap.meusLogsErro=Date.now(); return null; }).then(x=>{ if(ap.meusLogsP===p) ap.meusLogsP=null; return x; });
  ap.meusLogsP=p; return p;
}
// Lê a janela do dia DEPOIS de uma gravação (⚡ P1): se uma leitura anterior foi descartada por haver gravação no ar,
// lê de novo (no máximo 2 vezes) — só aí o otimista e a janela voltam a concordar.
async function apTotalDepois(dia){
  const ap=estado.apontar; let m=await apGaranteMeusLogs(dia);
  for(let i=0;i<2&&ap.meusLogsDescartada&&!(ap.gravando>0);i++){ ap.meusLogsDescartada=false; m=await apGaranteMeusLogs(dia); }
  return m;
}
// Meus tickets recentes (14 dias) derivados da janela + do que esta sessão apontou — sem leitura própria.
function apRecentesDe(){
  const m=apMeusLogs(); const de=voltaDias(hojeSP(),13); const por={};
  const add=(k,p,s,d,resumo)=>{ if(!k) return; const r=por[k]=por[k]||{k, p:p||String(k).split('-')[0], seg:0, ult:'', resumo:''};
    r.seg+=s; if(d>r.ult) r.ult=d; if(!r.resumo&&resumo) r.resumo=resumo; };
  (m?m.logs:[]).forEach(w=>{ if(w.d>=de) add(w.k,w.p,w.s,w.d,w.resumo); });
  (estado.apontar.extraLogs||[]).forEach(x=>{ if(x.d>=de) add(x.k,x.p,x.s,x.d,''); });
  return Object.values(por).sort((a,b)=>b.ult.localeCompare(a.ult)||b.seg-a.seg).slice(0,6);
}
// Registra (otimista) o que acabei de apontar, para o painel refletir na hora.
// Guarda também o TICKET (k) para a grade/calendário do Meu timesheet.
// `inicio` (minuto do dia, ou null = desconhecido) só vem de quem DEVOLVE uma hora antiga (↩ relançar, 03c): ela não é "o último lançamento
// de agora" e não move o chip "desde" do ⏱ Apontar.
function registraExtraDia(dia, seg, k, inicio){
  if(!dia||!seg) return;
  const ap=estado.apontar; ap.extraPorDia=ap.extraPorDia||{}; ap.meusLogsEscreveu=true;   // a próxima leitura da janela vem sem cache
  ap.extraPorDia[dia]=(ap.extraPorDia[dia]||0)+seg;
  ap.extraLogs=ap.extraLogs||[];
  ap.extraLogs.push(Object.assign({d:dia, s:seg, k:k||'', p:k?String(k).split('-')[0]:'—'}, typeof inicio==='number'?{ m:inicio }:{}));
  if(inicio===undefined&&dia===hojeSP()&&typeof apcMarcaFim==='function') apcMarcaFim(k||'');   // 13d: fim do último lançamento de hoje neste navegador
  try{ tkEscreveuHoras(); }catch(e){}   // ⏱ as telas do período (Timesheet, Ranking…) releem ao serem abertas (01)
  // ⏱ card "Apontamento do time" da Início: reflete o meu lançamento na hora,
  // sem esperar o Clockwork (o 🔄 atualizar relê tudo do servidor).
  const ax=estado.acoes, id=idApontar();
  if(ax && Array.isArray(ax.sem) && id && id.accountId && dia>=semChave(hojeSP())){
    ax.sem.push({ a:id.accountId, d:dia, s:seg, k:k||'', p:k?String(k).split('-')[0]:'' });
  }
}
const _diaSemana=(d)=>{ try{ return new Date(d+'T12:00:00-03:00').toLocaleDateString('pt-BR',{weekday:'short'}).replace('.',''); }catch(e){ return ''; } };

// ================= ⏱ Meu timesheet (estilo ferramenta de timetracking) =================
// Duas visões sobre os MEUS worklogs (Clockwork + o que apontei nesta sessão):
// 🧮 Grade  — matriz Projeto → Ticket × dias da semana, com Σ e totais por dia;
// 🗓 Semana — calendário com blocos posicionados pela HORA de início do worklog.
// Soma dias aceitando NEGATIVOS (somaDias global só anda para frente).
function mtsSoma(s,n){ const [y,m,d]=s.split('-').map(Number);
  const x=new Date(Date.UTC(y,m-1,d,12)); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10); }
function mtsSegunda(d){ const wd=diaSemana(d); return mtsSoma(d, wd===0?-6:1-wd); }
function mtsEstado(){ const ap=estado.apontar;
  if(!ap.mtsSem) ap.mtsSem=mtsSegunda(hojeSP());
  if(!ap.mtsModo) ap.mtsModo='grade';
  if(!ap.mtsFech) ap.mtsFech={};
  return ap; }
// Worklogs meus da semana [seg0..seg0+6]: {d, s, k, p, dt(ISO c/ hora), extra}
function mtsLogsSemana(seg0){
  const id=idApontar(); const fim=mtsSoma(seg0,6); const logs=[]; const m=apMeusLogs();
  if(id&&id.accountId){
    (m?m.logs:[]).forEach(w=>{ if(w.d<seg0||w.d>fim) return;
      logs.push({d:w.d, s:w.s, k:w.k, p:w.p||'—', dt:w.dt}); });
    ((estado.tempo&&estado.tempo.worklogs)||[]).forEach(w=>{       // fora da janela: o período do topo ainda serve
      if(w.a!==id.accountId) return;
      const d=(w.d||'').slice(0,10); if(!d||d<seg0||d>fim||(m&&d>=m.de&&d<=m.ate)) return;
      logs.push({d, s:Number(w.s)||0, k:w.k||'', p:w.p||(w.k?String(w.k).split('-')[0]:'—'), dt:w.d||''});
    });
  }
  ((estado.apontar.extraLogs)||[]).forEach(x=>{
    if(x.d<seg0||x.d>fim) return;
    logs.push({d:x.d, s:x.s, k:x.k||'', p:x.p||'—', dt:'', extra:true});
  });
  return logs;
}
// Minuto do dia (fuso SP) AGORA (13d: "desde o último lançamento"); null se o navegador não souber.
function apAgoraMinSP(){ try{ const p=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour12:false,hour:'2-digit',minute:'2-digit'}).format(new Date());
  const [h,m]=p.split(':').map(Number); return (h%24)*60+m; }catch(e){ return null; } }
// Minuto do dia (fuso SP) do início do worklog; null quando não há hora útil.
function mtsMinSP(dt){
  if(!dt||dt.length<=10) return null;
  try{ const x=new Date(dt); if(isNaN(x)) return null;
    const p=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour12:false,hour:'2-digit',minute:'2-digit'}).format(x);
    const [h,m]=p.split(':').map(Number); const v=h*60+m;
    return v===0?null:v;                       // 00:00 exato = ferramenta sem hora
  }catch(e){ return null; }
}
const MTS_CORES=8;   // slots categóricos validados (dataviz); além disso vira cinza
// Recolher o timesheet (2026-11-20, a pedido do usuário: "com bastante apontamento eu tenho que rolar até o fim dele
// para ver meus tickets abertos"). Sem escolha da pessoa, nasce RECOLHIDO quando a grade da semana passa de
// MTS_RECOLHE_LINHAS linhas (projetos + tickets); a escolha (▾/▸ do título) fica no navegador e vale daí em diante.
const MTS_RECOLHE_LINHAS=8, MTS_ABERTO_KEY='jirainsight_ap_timesheet_v1';
function mtsEscolha(){ try{ const v=localStorage.getItem(MTS_ABERTO_KEY); return v==='1'?true:(v==='0'?false:null); }catch(e){ return null; } }
function mtsGuardaEscolha(aberto){ try{ localStorage.setItem(MTS_ABERTO_KEY, aberto?'1':'0'); }catch(e){} }
// Aberto? A escolha da pessoa manda; sem ela, a regra das linhas.
function mtsAberto(nLinhas){ const e=mtsEscolha(); return e!==null ? e : nLinhas<=MTS_RECOLHE_LINHAS; }
function htmlPainelHoras(){
  const id=idApontar(); if(!id||!id.accountId) return '';
  const ap=mtsEstado();
  const metaSeg=metaSegDe(id.accountId)||8*3600;
  const seg0=ap.mtsSem, dias=[...Array(7)].map((_,i)=>mtsSoma(seg0,i));
  const hoje=hojeSP();
  const logs=mtsLogsSemana(seg0);
  const resumos=(estado.tempo&&estado.tempo.resumos)||{};
  const projNomes=(estado.tempo&&estado.tempo.projetos)||{};

  // Agregações: por projeto → ticket → dia (e totais).
  const porProj=new Map();
  const porDia={}; let totalSem=0;
  logs.forEach(l=>{
    porDia[l.d]=(porDia[l.d]||0)+l.s; totalSem+=l.s;
    const pj=porProj.get(l.p)||{tot:0, dias:{}, tks:new Map()};
    pj.tot+=l.s; pj.dias[l.d]=(pj.dias[l.d]||0)+l.s;
    const tk=pj.tks.get(l.k||'—')||{tot:0, dias:{}, extra:false};
    tk.tot+=l.s; tk.dias[l.d]=(tk.dias[l.d]||0)+l.s; if(l.extra) tk.extra=true;
    pj.tks.set(l.k||'—', tk);
    porProj.set(l.p, pj);
  });
  const projs=[...porProj.entries()].sort((a,b)=>b[1].tot-a[1].tot);
  const corDe=new Map(projs.map(([p],i)=>[p, i<MTS_CORES?i+1:0]));   // 0 = cinza "outros"

  // Alvo da semana: meta × dias úteis (sem feriado/ausência), até hoje e total.
  const uteis=dias.filter(d=>ehUtil(d)&&!ehFeriado(d)&&!ehAusencia(id.accountId,d));
  const alvoSem=uteis.length*metaSeg;
  const over=dias.filter(d=>(porDia[d]||0)>metaSeg);
  const pct=alvoSem?Math.min(100,Math.round(totalSem/alvoSem*100)):0;
  const rot=(d)=>`${_diaSemana(d)} ${fmtBR(d).slice(0,5)}`;
  const clsDia=(d)=>`${!ehUtil(d)?' fds':''}${ehFeriado(d)&&ehUtil(d)?' fer':''}${d===hoje?' hj':''}`;
  const cel=(seg,forte)=> seg?`<td class="mts-v${forte?' f':''}">${fmtH(seg)}</td>`:'<td class="mts-z">·</td>';

  // Legenda de projetos (cor segue o projeto nas duas visões).
  const legenda=projs.length?`<div class="mts-leg">${projs.map(([p,pj])=>{
    const nome=(projNomes[p]&&projNomes[p].nome)?` — ${projNomes[p].nome}`:'';
    return `<span class="mts-lchip" data-tip="${escA(p)}"><i class="mts-dot c${corDe.get(p)}"></i>${esc(projNome(p))} · ${fmtH(pj.tot)}</span>`;
  }).join('')}</div>`:'';

  // ---- 🧮 Grade: Projeto → Ticket × dia ----
  let grade='';
  if(ap.mtsModo==='grade'){
    const linhas=projs.map(([p,pj])=>{
      const fech=!!ap.mtsFech[p];
      const nome=(projNomes[p]&&projNomes[p].nome)||'';
      const rowsT=fech?'':[...pj.tks.entries()].sort((a,b)=>b[1].tot-a[1].tot).map(([k,tk])=>{
        const res=resumos[k]||'';
        const rotK=k==='—'?'<span class="muted">sem ticket</span>'
          :`<a href="${jiraBase()}/browse/${encodeURIComponent(k)}" target="_blank" rel="noopener">${esc(k)}</a>`;
        return `<tr class="mts-tk"><td class="mts-c1"><span class="mts-rec">└</span> ${rotK}
            <span class="mts-res" title="${escA(res)}">${esc(res)}</span>${tk.extra?' <span class="badge" data-tip="Inclui horas apontadas agora nesta sessão (o Clockwork sincroniza em seguida)">🕓</span>':''}</td>
          <td class="mts-sig">${fmtH(tk.tot)}</td>
          ${dias.map(d=>cel(tk.dias[d])).join('')}</tr>`;
      }).join('');
      return `<tr class="mts-proj"><td class="mts-c1">
          <button class="mts-tgl" data-mts-proj="${escA(p)}" data-tip="${fech?'Mostrar':'Ocultar'} os tickets do projeto">${fech?'▸':'▾'}</button>
          <i class="mts-dot c${corDe.get(p)}"></i><strong data-tip="${escA(p)}">${esc(projNome(p))}</strong></td>
        <td class="mts-sig"><strong>${fmtH(pj.tot)}</strong></td>
        ${dias.map(d=>cel(pj.dias[d],true)).join('')}</tr>${rowsT}`;
    }).join('');
    grade=`<div class="ts-wrap"><table class="mts-tab">
      <thead><tr><th class="mts-c1">Projeto / Ticket</th><th class="mts-sig">Σ</th>
        ${dias.map(d=>`<th class="mts-d${clsDia(d)}">${esc(rot(d))}${ehFeriado(d)&&ehUtil(d)?'<br><span class="muted small">feriado</span>':''}</th>`).join('')}</tr></thead>
      <tbody>${linhas||`<tr><td colspan="9" class="muted small" style="padding:14px 10px">${(!apMeusLogsCobre(seg0)&&ap.meusLogsP)?'Carregando os apontamentos desta semana…':((apMeusLogsCobre(seg0)||apTempoCobre(seg0)||apTempoCobre(mtsSoma(seg0,6)))?'Sem apontamentos nesta semana.':'Não consegui ler os apontamentos desta semana — tente ↻ Atualizar lista.')}</td></tr>`}</tbody>
      <tfoot><tr><td class="mts-c1"><strong>Total</strong></td><td class="mts-sig"><strong>${fmtH(totalSem)}</strong></td>
        ${dias.map(d=>{ const s=porDia[d]||0; const ov=s>metaSeg;
          return `<td class="mts-v f${ov?' over':''}${clsDia(d)}">${s?fmtH(s):'·'}${ov?' ⚠':''}</td>`; }).join('')}</tr></tfoot>
    </table></div>`;
  }

  // ---- 🗓 Semana: blocos pela hora de início (fallback: empilha a partir das 08:00) ----
  let cal='';
  if(ap.mtsModo==='cal'){
    const comHora=logs.filter(l=>mtsMinSP(l.dt)!=null);
    let h0=8, h1=19;
    comHora.forEach(l=>{ const m=mtsMinSP(l.dt); h0=Math.min(h0,Math.floor(m/60)); h1=Math.max(h1,Math.ceil((m+l.s/60)/60)); });
    h1=Math.min(23,Math.max(h1,h0+6)); const escala=44/60;   // 44px por hora
    const altura=(h1-h0)*44;
    const colunas=dias.map(d=>{
      const doDia=logs.filter(l=>l.d===d).map(l=>({...l, m:mtsMinSP(l.dt)}));
      // Sem hora (Jira/apontado agora): entra na fila sequencial a partir das 08:00.
      let cursor=8*60;
      doDia.sort((a,b)=>(a.m??9e9)-(b.m??9e9));
      doDia.forEach(l=>{ if(l.m==null){ l.m=cursor; l.semHora=true; } cursor=Math.max(cursor,l.m+Math.max(l.s/60,20)); });
      // Faixas para sobreposição: desloca lateralmente quem começa antes do anterior acabar.
      const fimFaixa=[];
      const blocos=doDia.map(l=>{
        let faixa=fimFaixa.findIndex(f=>f<=l.m); if(faixa<0){ faixa=Math.min(fimFaixa.length,2); }
        fimFaixa[faixa]=l.m+Math.max(l.s/60,20);
        const top=Math.max(0,(l.m-h0*60)*escala), alt=Math.max(19,(l.s/60)*escala);
        const res=resumos[l.k]||'';
        const hIni=`${String(Math.floor(l.m/60)).padStart(2,'0')}:${String(l.m%60).padStart(2,'0')}`;
        const tip=`${l.k||'sem ticket'} — ${res||'(sem resumo)'} · ${l.semHora?'sem hora no worklog':hIni} · ${fmtH(l.s)} · ${l.p}`;
        return `<div class="mts-blk c${corDe.get(l.p)}${l.semHora?' sh':''}" style="top:${top}px;height:${alt}px;left:${faixa*12}%;width:${100-faixa*12}%"
            data-tip="${escA(tip)}"><span class="mts-blk-k">${esc(l.k||l.p)}</span><span class="mts-blk-r">${esc(res)}</span><span class="mts-blk-h">${fmtH(l.s)}</span></div>`;
      }).join('');
      const tot=porDia[d]||0, ov=tot>metaSeg;
      return `<div class="mts-col${clsDia(d)}">
        <div class="mts-col-h">${esc(rot(d))}<span class="mts-col-t${ov?' over':''}">${tot?fmtH(tot):'—'}${ov?' ⚠':''}</span></div>
        <div class="mts-col-c" style="height:${altura}px">${blocos}</div></div>`;
    }).join('');
    const horas=[...Array(h1-h0)].map((_,i)=>`<div class="mts-hora" style="top:${i*44}px">${String(h0+i).padStart(2,'0')}h</div>`).join('');
    cal=`<div class="mts-calwrap"><div class="mts-gutter" style="height:${altura+34}px">${horas}</div><div class="mts-cal">${colunas}</div></div>
      ${comHora.length?'':'<div class="muted small" style="margin-top:6px">ℹ Estes worklogs não trazem hora de início — os blocos foram empilhados a partir das 08:00 na ordem do dia.</div>'}`;
  }

  const nLinhas=projs.reduce((n,[,pj])=>n+1+pj.tks.size,0);
  const aberto=mtsAberto(nLinhas);
  const autoTxt=mtsEscolha()===null&&!aberto?` · recolhido sozinho: ${nLinhas} linhas na semana`:'';
  const tgl=`<button class="btn mts-abre" data-mts-abre="${aberto?'0':'1'}" aria-expanded="${aberto}" aria-controls="mts-corpo"
      data-tip="${aberto?'Recolher o timesheet — a lista de tickets sobe':'Mostrar a grade/calendário da semana'}">${aberto?'▾ Recolher':'▸ Mostrar'}</button>`;
  if(!aberto){
    return `<div class="card full mh-card mts-fechado" id="mh-card">
    <div class="mts-tit"><h2>⏱ Meu timesheet</h2>${tgl}</div>
    <div class="mts-resumo" data-tip="Apontado na semana ÷ meta (${fmtH(metaSeg)} × ${uteis.length} dia(s) útil(eis), já sem feriados e ausências)">
      <span>Semana ${esc(fmtBR(seg0).slice(0,5))} – ${esc(fmtBR(mtsSoma(seg0,6)).slice(0,5))}</span>
      <span><strong>${fmtH(totalSem)}</strong> de ${fmtH(alvoSem)}</span>
      <span class="mts-prog"><i style="width:${pct}%"></i></span><span class="muted small">${pct}%</span>
      ${over.length?`<span class="mts-over">⚠ acima da meta em ${over.length} dia(s)</span>`:''}
      <span class="muted small">${projs.length} projeto(s)${esc(autoTxt)}</span>
    </div>
  </div>`;
  }
  return `<div class="card full mh-card" id="mh-card">
    <div class="mts-tit"><h2>⏱ Meu timesheet <span>meta ${fmtH(metaSeg)}/dia · seus apontamentos, independente do período do topo</span></h2>${tgl}</div>
    <div id="mts-corpo">
    <div class="mts-head">
      <div class="mts-nav">
        <button class="btn" data-mts-nav="-1" data-tip="Semana anterior">‹</button>
        <button class="btn" data-mts-nav="0" data-tip="Voltar à semana atual">hoje</button>
        <button class="btn" data-mts-nav="1" data-tip="Próxima semana">›</button>
        <strong>Semana ${esc(fmtBR(seg0).slice(0,5))} – ${esc(fmtBR(mtsSoma(seg0,6)).slice(0,5))}</strong>
      </div>
      <div class="mts-alvo" data-tip="Apontado na semana ÷ meta (${fmtH(metaSeg)} × ${uteis.length} dia(s) útil(eis), já sem feriados e ausências)">
        <span><strong>${fmtH(totalSem)}</strong> de ${fmtH(alvoSem)}</span>
        <span class="mts-prog"><i style="width:${pct}%"></i></span><span class="muted small">${pct}%</span>
      </div>
      <span class="spacer"></span>
      <div class="ap-chips">
        <button class="chip" aria-pressed="${ap.mtsModo==='grade'}" data-mts-modo="grade">🧮 Grade</button>
        <button class="chip" aria-pressed="${ap.mtsModo==='cal'}" data-mts-modo="cal">🗓 Calendário</button>
      </div>
    </div>
    ${over.length?`<div class="aviso">⚠ Você passou da meta de <strong>${fmtH(metaSeg)}/dia</strong> em: ${over.map(d=>`${esc(fmtBR(d))} (<strong>${fmtH(porDia[d])}</strong>)`).join(' · ')}.</div>`:''}
    ${legenda}
    ${grade}${cal}
    </div>
  </div>`;
}
// Atualiza só o painel (sem re-renderizar a lista) após um apontamento.
function atualizaPainelHoras(){
  if(typeof apcAtualizaTudo==='function') apcAtualizaTudo();   // 13d: chips dinâmicos e faixa acompanham o total do dia
  const alvo=document.getElementById('mh-card'); if(!alvo) return;
  const novo=el(htmlPainelHoras()); if(novo) alvo.replaceWith(novo);
}

// Meus tickets recentes (onde EU apontei nos últimos 14 dias) — usado pelo ⏱ Apontar e pelas 📞 Ligações (14c).
function apCarregaRecentes(hoje){
  const ap=estado.apontar; const id=idApontar();
  if(!(id && id.accountId) || ap.recentes!==null || ap.recCarr) return;
  hoje=hoje||hojeSP();
  // A janela de 14 dias já está na memória: deriva na hora (o que foi apontado nesta sessão entra pelo extraLogs).
  if(apMeusLogsCobre(voltaDias(hoje,13))&&apMeusLogsCobre(hoje)&&!ap.meusLogsSujo){ ap.recentes=apRecentesDe(); return; }
  ap.recCarr=true;
  apGaranteMeusLogs().then(()=>{
    ap.recCarr=false; ap.recentes=apRecentesDe();
    if(estado.vista==='apontar') renderApontar();
    else if(estado.vista==='chamadas' && typeof chmAtualizaModal==='function') chmAtualizaModal();
  });
}
function renderApontar(){
  const cont=document.getElementById('conteudo');
  const ap=estado.apontar;
  planGatePreCarrega();   // ⚡ trava do planejamento ligada: o plano da semana já está a caminho quando a pessoa apontar (04)
  if(!ap.ate) ap.ate=hojeSP();

  let dados=ap.porData[chaveVenc()];
  // Aba aberta desde ontem: a lista em memória é de OUTRO dia (o que é "vencido" muda à meia-noite) → relê.
  if(dados && dados.lidoEm && dados.lidoEm!==hojeSP()){ delete ap.porData[chaveVenc()]; dados=null; }
  if(!dados){
    if(!ap.carregando){
      ap.carregando=true;
      carregaVenc(ap.ate).then(()=>{ ap.carregando=false; if(estado.vista==='apontar') renderApontar(); })
        .catch(e=>{ ap.carregando=false;
          cont.replaceChildren(el(`<div class="erro"><strong>Falha ao buscar os chamados.</strong> ${esc(e.message||e)}</div>`)); });
    }
    cont.replaceChildren(el('<div class="estado">Buscando chamados com vencimento até '+esc(fmtBR(ap.ate))+'…</div>'));
    return;
  }

  setTimeout(()=>apRevalida(AP_REVALIDA_TELA_MS),0);   // 🔄 lista com mais de 5 min: relê por trás (só redesenha se mudou)
  const hoje=dados.meta.hoje||hojeSP();
  const id=idApontar();
  const projs=dados.projetos||{};
  const nomeProj=(k)=>(projs[k]&&projs[k].nome)?`${k} — ${projs[k].nome}`:k;

  // ---- KPIs no MESMO recorte da lista: com "Só os meus" ligado os números são SÓ os meus (o card
  //      "⚠ Meus tickets vencidos: N" da Início tem de bater com o KPI Vencidos daqui — antes o KPI
  //      somava o time inteiro e parecia errado, 2026-10-01). Categoria/projeto/busca continuam só na lista. ----
  const todos=dados.tickets||[];
  const meusSo=!!(ap.soMeus && id && id.accountId);
  const base=meusSo?todos.filter(t=>t.respId===id.accountId):todos;
  const vencidos=base.filter(t=>t.venc&&t.venc<hoje);
  const semHoras=base.filter(t=>!t.seg);
  const venceHoje=base.filter(t=>t.venc===hoje);
  const semVenc=base.filter(t=>!t.venc);

  // ---- Filtros da tela ----
  const catDe=(pk)=>(projs[pk]&&projs[pk].categoria)||'Sem categoria';
  let lista=todos;
  if(ap.fil==='semhoras') lista=lista.filter(t=>!t.seg);
  else if(ap.fil==='vencidos') lista=lista.filter(t=>t.venc&&t.venc<hoje);
  else if(ap.fil==='vencehoje') lista=lista.filter(t=>t.venc===hoje);
  else if(ap.fil==='semvenc') lista=lista.filter(t=>!t.venc);
  if(ap.cat) lista=lista.filter(t=>catDe(t.p)===ap.cat);
  if(ap.proj) lista=lista.filter(t=>t.p===ap.proj);
  if(ap.soMeus && id && id.accountId) lista=lista.filter(t=>t.respId===id.accountId);
  if(ap.busca){ const q=ap.busca.toLowerCase();
    lista=lista.filter(t=>(t.k+' '+t.resumo+' '+t.p+' '+(t.resp||'')).toLowerCase().includes(q)); }
  ap.listaVisivel=lista.map(t=>t.k);   // 🧩 o "vincular vários" do seletor só pega o que está à vista

  // ---- Faixa de identidade ----
  const faixaId = id
    ? `<div class="ap-id">⏱ Apontando como <strong>${esc(id.nome||id.email)}</strong>
         <span class="muted small">(worklog criado no seu usuário do Jira — aparece no Clockwork${idSessaoValida(id)?` · entrou com a Microsoft${id.token?'':' — o token do Jira é pedido na primeira gravação'}`:''})</span>
         <span class="spacer"></span>
         <button class="btn" data-ap-act="grupo" data-tip="Reunião? Aponte para o time inteiro ou para algumas pessoas de uma vez">👥 Apontar reunião p/ várias pessoas</button>
         <button class="btn" data-ap-act="rateio" data-tip="Vários tickets de uma vez: divida as horas totais por igual, percentual ou fatias">➗ Rateio em massa</button>
         <button class="btn" data-ap-act="trocar-id">Trocar usuário</button></div>`
    : `<div class="ap-id sem">Para apontar, identifique-se uma única vez — entre com a Microsoft ou com e-mail + token de API do Jira.
         <span class="spacer"></span><button class="btn" data-ap-act="config-id">Identificar-se</button></div>`;

  // ---- Convites de reunião aguardando a confirmação desta pessoa ----
  if(id && id.accountId && ap.convites===null && !ap.convitesBusca) buscaConvites();
  const cvs=ap.convites||[];
  const bannerConvites = (id && cvs.length) ? `
    <div class="card full cv-card">
      <h2>📥 Apontamentos de reunião aguardando você <span>${cvs.length} convite(s) — confirme com 1 clique (o worklog sai no seu usuário)</span></h2>
      <div class="cv-lista">${cvs.map(c=>`
        <div class="cv-row" data-cv-id="${escA(c.id)}">
          <a href="${jiraBase()}/browse/${encodeURIComponent(c.issue)}" target="_blank" rel="noopener"><strong>${esc(c.issue)}</strong> ↗</a>
          <span class="ap-resumo">${esc(c.resumo||'')}</span>
          <span class="badge com-horas">${fmtH(c.segundos)}</span>
          <span class="badge">${fmtBR(c.inicio)}</span>
          ${/^\d{2}:\d{2}$/.test(c.hora||'')?`<span class="badge cv-hora" data-tip="Hora da reunião — o worklog sai nela">🕘 ${esc(c.hora)}</span>`:''}
          ${c.comentario?`<span class="badge" data-tip="${escA(c.comentario)}">💬</span>`:''}
          ${c.origem==='bot'?'<span class="badge cv-bot" data-tip="Você pediu no chat do Teams — confirme e o worklog sai no seu usuário">🤖 pedido seu no Teams</span>':`<span class="badge" data-tip="Quem convidou">por ${esc(c.criadoPor||'?')}</span>`}
          <span class="spacer"></span>
          <button class="btn primario" data-cv-conf="${escA(c.id)}">✓ Apontar ${fmtH(c.segundos)}</button>
          <button class="btn" data-cv-rec="${escA(c.id)}" data-tip="Não participei / não vou apontar">✕</button>
          <div class="ap-fb" hidden></div>
        </div>`).join('')}
      </div>
      ${cvs.length>1?`<div style="margin-top:10px"><button class="btn primario" id="cv-todos">✓ Confirmar todos (${cvs.length})</button></div>`:''}
    </div>` : '';

  // ---- Meus tickets recentes: onde VOCÊ apontou nos últimos 14 dias (reapontar com 1 clique) ----
  apCarregaRecentes(hoje);
  // (recRow/blocoRecentes agora vivem DEPOIS da linhaTicket — os recentes reusam a
  //  linha completa do apontamento rápido; ver "🕑 Meus tickets recentes" abaixo.)

  // ---- Barra de filtros ----
  const chipsData=[['Hoje',hoje],['Amanhã',somaDias(hoje,1)],['+7 dias',somaDias(hoje,7)]];
  const filtros=`<div class="ap-filtros">
    <div class="campo"><label>Vencimento até</label>
      <input type="date" id="ap-ate" value="${escA(ap.ate)}"></div>
    <div class="campo"><label>Atalhos</label><div class="ap-chips">${
      chipsData.map(([r,d])=>`<button class="chip" aria-pressed="${ap.ate===d}" data-ap-ate="${escA(d)}">${r}</button>`).join('')}</div></div>
    <div class="campo"><label>Mostrar</label><div class="ap-chips">
      <button class="chip" aria-pressed="${ap.fil==='todos'}" data-ap-fil="todos">Todos</button>
      <button class="chip" aria-pressed="${ap.fil==='semhoras'}" data-ap-fil="semhoras">Sem horas apontadas</button>
      <button class="chip" aria-pressed="${ap.fil==='vencidos'}" data-ap-fil="vencidos">Vencidos</button>
      <button class="chip" aria-pressed="${ap.fil==='vencehoje'}" data-ap-fil="vencehoje">Vencem hoje</button>
      <button class="chip" aria-pressed="${ap.fil==='semvenc'}" data-ap-fil="semvenc" data-tip="Chamados abertos sem data de vencimento — para programar">Sem vencimento</button></div></div>
    <div class="campo"><label>Categoria</label><select id="ap-cat">
      <option value="">Todas</option>${
      [...new Set(Object.values(projs).map(p=>p.categoria||'Sem categoria'))].sort((a,b)=>a.localeCompare(b,'pt'))
        .map(c=>`<option value="${escA(c)}" ${ap.cat===c?'selected':''}>${esc(c)}</option>`).join('')}</select></div>
    <div class="campo"><label>Projeto</label><select id="ap-proj">
      <option value="">Todos</option>${
      Object.keys(projs).filter(k=>!ap.cat||catDe(k)===ap.cat).sort()
        .map(k=>`<option value="${escA(k)}" ${ap.proj===k?'selected':''}>${esc(projNome(k))}${esc(projCod(k))}</option>`).join('')}${
      /* filtro de projeto que a lista não tem (2026-10-27: 👤 › 🎫 Ver meus tickets… num projeto sem chamados aqui) precisa
         aparecer no select — senão "Todos" fica à vista enquanto o filtro esconde tudo, e não há como tirá-lo */
      (ap.proj&&!projs[ap.proj])?`<option value="${escA(ap.proj)}" selected>${esc(projNome(ap.proj))} (sem chamados nesta lista)</option>`:''}</select></div>
    ${id?`<label class="check" style="padding-bottom:9px"><input type="checkbox" id="ap-meus" ${ap.soMeus?'checked':''}> Só os meus</label>`:''}
    <label class="check" style="padding-bottom:9px" data-tip="Traz também os chamados abertos que ainda não têm data de vencimento, para você programá-los"><input type="checkbox" id="ap-semvenc" ${ap.semVenc?'checked':''}> Incluir sem vencimento</label>
    <div class="campo"><label>Buscar</label>
      <input type="search" id="ap-busca" placeholder="código, resumo, projeto…" value="${escA(ap.busca)}"></div>
    <div class="campo"><label>&nbsp;</label><button class="btn" id="ap-refresh">Atualizar lista</button></div>
  </div>`;

  // ---- Linhas ----
  const badgeVenc=(v)=>{
    if(!v) return '<span class="badge sem-venc">sem vencimento</span>';
    if(v<hoje){ const d=Math.round((new Date(hoje)-new Date(v))/86400000);
      return `<span class="badge venc-passado">⚠ venceu ${fmtBR(v)} (há ${d}d)</span>`; }
    if(v===hoje) return `<span class="badge venc-hoje">vence hoje</span>`;
    return `<span class="badge">vence ${fmtBR(v)}</span>`;
  };
  // Versão clicável (abre o painel de reagendar) — só para quem está identificado.
  const reagBtn=(t)=>{
    if(!t.venc) return `<button class="badge st-btn sem-venc" data-ap-venc="${escA(t.k)}" data-tip="Sem data — clique para definir o vencimento">📅 definir vencimento ▾</button>`;
    let cls='', txt='';
    if(t.venc<hoje){ const d=Math.round((new Date(hoje)-new Date(t.venc))/86400000); cls=' venc-passado'; txt=`⚠ venceu ${fmtBR(t.venc)} (há ${d}d)`; }
    else if(t.venc===hoje){ cls=' venc-hoje'; txt='vence hoje'; }
    else txt=`vence ${fmtBR(t.venc)}`;
    return `<button class="badge st-btn${cls}" data-ap-venc="${escA(t.k)}" data-tip="Vencimento — clique para reagendar">📅 ${txt} ▾</button>`;
  };
  // Indicador de horas já apontadas no ticket (total, somando todos os usuários).
  const pilulaHoras=(seg)=> seg
    ? `<span class="ap-horas tem" data-tip="Total de horas já apontadas neste ticket (todos os usuários)">⏱ ${fmtH(seg)} já apontadas</span>`
    : `<span class="ap-horas zero" data-tip="Este ticket ainda não tem horas apontadas">⏱ sem horas ainda</span>`;
  const infoLog=(seg)=> seg
    ? `⏱ <strong>${fmtH(seg)}</strong> já apontadas neste ticket — o que você lançar abaixo <strong>soma</strong> a esse total.`
    : '⏱ Este ticket ainda <strong>não tem horas</strong> apontadas — registre o seu tempo abaixo.';
  // Responsável: clicável (abre o painel de transferência) quando identificado.
  const respBtn=(t)=> t.resp
    ? `<button class="badge st-btn" data-ap-resp="${escA(t.k)}" data-tip="Responsável — clique para transferir">👤 ${esc(t.resp)} ▾</button>`
    : `<button class="badge st-btn sem-venc" data-ap-resp="${escA(t.k)}" data-tip="Sem responsável — clique para atribuir">👤 atribuir ▾</button>`;
  // `pula` (🧩 2026-10-27): níveis do topo do caminho que o cartão não repete — no agrupado por épico, a raiz é o cabeçalho.
  const apcDin=(id&&id.accountId&&typeof apcChipsHTML==='function')?apcChipsHTML(hoje):'';   // 13d: uma vez por render
  const linhaTicket=(t,extras,pula)=>{
    const url=`${jiraBase()}/browse/${encodeURIComponent(t.k)}`;
    const ehReuniao = RE_ROTINA.test(t.t||'') || /reuni/i.test(t.resumo||'');
    const logCtrl = id ? `
      <div class="ap-log">
        <div class="ap-log-info ${t.seg?'tem':'zero'}">${infoLog(t.seg)}</div>
        <div class="ap-chips">${['30m','1h','2h','4h','8h'].map(c=>`<button class="chip" data-ap-chip="${c}">${c}</button>`).join('')}${apcDin}</div>
        <input type="text" class="ap-tempo" placeholder="1h30" aria-label="Tempo">
        <input type="date" class="ap-data" value="${escA(hoje)}" max="${escA(hoje)}" aria-label="Dia do trabalho">
        <input type="text" class="ap-coment" placeholder="comentário (opcional)" aria-label="Comentário">
        <button class="btn primario" data-ap-key="${escA(t.k)}">Apontar</button>
        ${ehReuniao?`<button class="btn" data-ap-grupo="${escA(t.k)}" data-tip="Apontar esta reunião para o time inteiro ou para algumas pessoas">👥 em grupo</button>`:''}
        <div class="ap-fb" hidden></div>
      </div>` : '';
    return `<div class="ap-row ${t.seg?'tem-horas':'zero-horas'}${t.pai?' aph-com-pai':''}" data-k="${escA(t.k)}">
      ${aphCadeiaHTML(t, pula)}
      <div class="ap-l1">
        <a href="${url}" target="_blank" rel="noopener">${esc(t.k)} ↗</a>
        ${typeof bqSeloHTML==='function'?bqSeloHTML(t.k):''}${typeof trgSeloHTML==='function'?trgSeloHTML(t):''}
        <span class="ap-resumo">${esc(t.resumo||'')}</span>
        <span class="spacer"></span>
        ${pilulaHoras(t.seg)}${extras||''}
      </div>
      <div class="ap-l2">
        <span class="badge tipo-badge" data-tip="Tipo: ${escA(t.t)}">${t.tIcon?`<img class="ji-ic" src="${escA(t.tIcon)}" alt="" loading="lazy" onerror="this.remove()">`:''}${esc(t.t)}</span>
        ${id?`<button class="badge st-btn" data-ap-st="${escA(t.k)}" data-tip="Status atual — clique para mover o ticket">${esc(t.status)} ▾</button>`
            :`<span class="badge">${esc(t.status)}</span>`}
        ${t.prio?`<span class="badge prio-badge" data-tip="Prioridade: ${escA(t.prio)}">${t.prioIcon?`<img class="ji-ic" src="${escA(t.prioIcon)}" alt="" loading="lazy" onerror="this.remove()">`:''}${esc(t.prio)}</span>`:''}
        ${id?aphBotaoHTML(t):''}
        ${id?reagBtn(t):badgeVenc(t.venc)}
        ${id?respBtn(t):(t.resp?`<span class="badge" data-tip="Responsável">${esc(t.resp)}</span>`:'<span class="badge">sem responsável</span>')}
        ${id?`<button class="badge st-btn" data-ap-coment="${escA(t.k)}" data-tip="Adicionar um comentário ao chamado">💬 comentar</button>`:''}
        ${id&&typeof bqBotaoHTML==='function'?bqBotaoHTML(t.k,'badge st-btn'):''}
        ${id?`<button class="badge st-btn" data-ap-conv="${escA(t.k)}" data-tip="Convidar pessoas do time a apontar horas neste ticket — cada uma confirma com 1 clique (aviso por chat individual do Teams)">📨 convidar</button>`:''}
        ${id?`<button class="badge st-btn" data-ap-mover="${escA(t.k)}" data-tip="Reclassificar: mover este chamado para outro projeto">🔀 mover</button>`:''}
        ${id?`<button class="badge st-btn" data-tft-abre="${escA(t.k)}" data-tip="Transferir ticket: leva todo o histórico (comentários, anexos, vínculos, horas e status) para outro ticket e exclui este">🔗 transferir</button>`:''}
        ${id&&ehReuniao?`<button class="badge st-btn" data-ap-vinc="${escA(t.k)}" data-tip="Vincular esta reunião a um ticket: cria um ticket de apoio funcional (ou comenta num ticket aberto) com os detalhes e EXCLUI a reunião — o mesmo assistente da tela Vincular Reuniões">🔗 vincular a ticket</button>`:''}
      </div>
      ${logCtrl}
    </div>`;
  };
  // ---- 🕑 Meus tickets recentes: MESMAS funcionalidades do apontamento rápido ----
  // Reusa a linhaTicket (status, reagendar, responsável, comentar, mover, vincular,
  // chips e apontar). Ticket fora da lista de abertos (ex.: concluído ou vencendo
  // longe) busca a ficha completa via ?detalhe= e entra com tudo também.
  // Busca a ficha de um ticket fora da lista (uma vez por chave; falha libera para tentar de novo).
  const garanteDet=(r)=>{
    if(!ap.recDetB[r.k]){ ap.recDetB[r.k]=true;
      fetch(`/api/vencimentos?detalhe=${encodeURIComponent(r.k)}`).then(x=>x.json()).then(j=>{
        ap.recDet[r.k]=(j&&j.k)?j:{ k:r.k, resumo:r.resumo||'', p:r.p||'', t:'', tIcon:'', status:'', venc:'', resp:'', respId:'', prio:'', prioIcon:'', seg:r.seg||0, est:0 };
        if(estado.vista==='apontar') renderApontar();
      }).catch(()=>{ ap.recDetB[r.k]=false; });
    }
  };
  const recRow=(r)=>{
    const selo=`<span class="badge codigo-proj" data-tip="${escA(r.p)}">${esc(projNome(r.p))}</span>
      <span class="badge com-horas" data-tip="Suas horas neste ticket nos últimos 14 dias">você: ${fmtH(r.seg)}</span>
      <span class="badge" data-tip="Seu último apontamento neste ticket">último: ${fmtBR(r.ult)}</span>`;
    const tk=todos.find(t=>t.k===r.k) || ap.recDet[r.k];
    if(tk) return linhaTicket(tk, selo);
    garanteDet(r);
    return `<div class="ap-row ap-rec" data-k="${escA(r.k)}"><div class="ap-l1">
      <a href="${jiraBase()}/browse/${encodeURIComponent(r.k)}" target="_blank" rel="noopener">${esc(r.k)} ↗</a>
      <span class="ap-resumo">${esc(r.resumo||'')}</span><span class="spacer"></span>${selo}
      <span class="muted small">carregando a ficha…</span></div></div>`;
  };
  // ---- 🕑 13d: linha de apontamento aberta no topo ("Continuar de onde parei") ----
  const apcAb=(id&&id.accountId&&ap.apcAberto&&ap.apcAberto.a===id.accountId)?ap.apcAberto:null;
  let apcLinha='';
  if(apcAb){
    const tk=todos.find(t=>t.k===apcAb.k)||ap.recDet[apcAb.k];
    const fecha=`<button class="badge st-btn apc-fecha" data-apc-fecha aria-label="Fechar a linha" data-tip="Fechar esta linha">✕</button>`;
    if(tk) apcLinha=`<div class="apc-linha" id="apc-linha">${linhaTicket(tk, fecha)}</div>`;
    else { garanteDet({k:apcAb.k, p:String(apcAb.k).split('-')[0], resumo:'', seg:0});
      apcLinha=`<div class="apc-linha" id="apc-linha"><div class="ap-row ap-rec" data-k="${escA(apcAb.k)}"><div class="ap-l1"><strong>${esc(apcAb.k)}</strong><span class="spacer"></span><span class="muted small">carregando a ficha…</span>${fecha}</div></div></div>`; }
  }
  // Fica no FIM da página e recolhido por padrão: o protagonista da aba é o
  // ⏱ Meu timesheet — os recentes são um atalho de reapontamento, não o foco.
  const recs=ap.recentes||[];
  const blocoRecentes = (id && id.accountId && (recs.length||ap.recCarr)) ? `
    <div class="card full">
      <h2><button class="ap-rec-tgl" id="ap-rec-toggle" aria-expanded="${!ap.recFechado}">${ap.recFechado?'▸':'▾'}</button>
        🕑 Meus tickets recentes${recs.length?` (${recs.length})`:''} <span>onde você apontou nos últimos 14 dias — com as mesmas ações do apontamento rápido</span></h2>
      ${ap.recFechado?'' : (ap.recCarr?'<div class="muted small">Carregando seus apontamentos recentes…</div>'
        : `<div class="ap-lista">${recs.map(recRow).join('')}</div>`)}
    </div>` : '';
  // ---- Tabela (visão densa para leitura) ----
  const htmlTabela=()=>{
    const arr=lista.slice().sort((a,b)=>((a.venc||'9999-99-99').localeCompare(b.venc||'9999-99-99'))||a.p.localeCompare(b.p));
    const tr=arr.map(t=>`<tr>
      <td><a href="${jiraBase()}/browse/${encodeURIComponent(t.k)}" target="_blank" rel="noopener">${esc(t.k)} ↗</a></td>
      <td class="ap-tab-res">${esc(t.resumo||'')}${t.pai?`<div class="aph-tab-cad" title="Caminho até este ticket">🧩 ${esc(aphCadeia(t).map(n=>n.k+(n.r?' '+n.r:'')).join(' › '))}</div>`:''}</td>
      <td data-tip="${escA(t.p)}">${esc(projNome(t.p))}</td>
      <td>${t.tIcon?`<img class="ji-ic" src="${escA(t.tIcon)}" alt="" loading="lazy" onerror="this.remove()"> `:''}${esc(t.t)}</td>
      <td>${esc(t.status)}</td>
      <td>${t.prio?(t.prioIcon?`<img class="ji-ic" src="${escA(t.prioIcon)}" alt="" loading="lazy" onerror="this.remove()"> `:'')+esc(t.prio):'—'}</td>
      <td class="${t.venc&&t.venc<hoje?'ap-tab-venc':''}">${t.venc?(t.venc<hoje?'⚠ ':'')+esc(fmtBR(t.venc)):'—'}</td>
      <td>${esc(t.resp||'—')}</td>
      <td class="num">${t.seg?fmtH(t.seg):'—'}</td></tr>`).join('');
    return `<div class="scroll-x"><table class="ap-tab"><thead><tr>
      <th>Chave</th><th>Resumo</th><th>Projeto</th><th>Tipo</th><th>Status</th><th>Prioridade</th><th>Vencimento</th><th>Responsável</th><th class="num">Horas</th>
      </tr></thead><tbody>${tr}</tbody></table></div>
      <div class="muted small" style="margin-top:8px">Para apontar/editar (status, vencimento, responsável, mover…), use a visão <b>Lista</b>.</div>`;
  };
  // ---- Quadro (kanban por status) ----
  const htmlQuadro=()=>{
    const porSt={}; lista.forEach(t=>{ const s=t.status||'—'; (porSt[s]=porSt[s]||[]).push(t); });
    const cols=Object.keys(porSt).sort((a,b)=>porSt[b].length-porSt[a].length || a.localeCompare(b,'pt'));
    return `<div class="kanban">${cols.map(s=>{
      const arr=porSt[s].slice().sort((a,b)=>(a.venc||'9999-99-99').localeCompare(b.venc||'9999-99-99'));
      return `<div class="kb-col"><div class="kb-head">${esc(s)} <span>${arr.length}</span></div>
        <div class="kb-cards">${arr.map(t=>`<a class="kb-card" href="${jiraBase()}/browse/${encodeURIComponent(t.k)}" target="_blank" rel="noopener">
          <div class="kb-top"><span class="kb-k">${esc(t.k)}</span><span class="badge codigo-proj" data-tip="${escA(t.p)}">${esc(projNome(t.p))}</span></div>
          <div class="kb-res">${esc(t.resumo||'')}</div>
          <div class="kb-meta">
            ${t.tIcon?`<img class="ji-ic" src="${escA(t.tIcon)}" alt="" loading="lazy" onerror="this.remove()">`:''}
            ${t.venc?`<span class="badge ${t.venc<hoje?'venc-passado':(t.venc===hoje?'venc-hoje':'')}">${t.venc<hoje?'⚠ ':''}${esc(fmtBR(t.venc))}</span>`:''}
            ${t.seg?`<span class="badge com-horas">${fmtH(t.seg)}</span>`:'<span class="badge sem-horas">0h</span>'}
            ${t.resp?`<span class="badge" data-tip="Responsável">${esc(t.resp)}</span>`:''}
          </div></a>`).join('')}</div></div>`;
    }).join('')}</div>
    <div class="muted small" style="margin-top:8px">Para apontar/editar, use a visão <b>Lista</b>.</div>`;
  };

  // ---- Seletor de visualização (lista | tabela | quadro) ----
  const viewToggle=`<div class="ap-vis"><span class="muted small">Visualização:</span>
    <button class="chip" aria-pressed="${ap.vis==='lista'}" data-ap-vis="lista">▤ Lista</button>
    <button class="chip" aria-pressed="${ap.vis==='tabela'}" data-ap-vis="tabela">▦ Tabela</button>
    <button class="chip" aria-pressed="${ap.vis==='quadro'}" data-ap-vis="quadro">🗂 Quadro</button>
    ${(ap.vis||'lista')==='lista'?`<button class="chip aph-agrupa" aria-pressed="${aphAgrupaLigado()}" data-aph-agrupa data-tip="Dentro de cada projeto, um bloco por épico (ou pai): os filhos aparecem recuados debaixo do pai, e os soltos ficam em “Sem épico/pai”">🧩 Agrupar por épico/pai</button>`:''}</div>`;

  const vazio = `<div class="estado">Nenhum chamado ${ap.fil==='vencidos'?'vencido':ap.fil==='semhoras'?'sem horas':''} para os filtros atuais.
     ${ap.soMeus&&id?'<br><span class="small">Dica: desmarque “Só os meus” para ver os chamados de todo o time.</span>':''}</div>`;

  let corpoLista;
  if(!lista.length){ corpoLista=vazio; }
  else if(ap.vis==='tabela'){ corpoLista=htmlTabela(); }
  else if(ap.vis==='quadro'){ corpoLista=htmlQuadro(); }
  else {
    // Lista: agrupada por projeto, com cabeçalho clicável (expandir/recolher).
    const porProj={};
    lista.forEach(t=>{ (porProj[t.p]=porProj[t.p]||[]).push(t); });
    const chavesProj=Object.keys(porProj).sort((a,b)=>a.localeCompare(b));
    const rows=chavesProj.map(pk=>{
      const grupo=porProj[pk]; const recolhido=!!ap.recolhidos[pk];
      const cab=`<button class="ap-proj-head${recolhido?' recolhido':''}" data-ap-projtoggle="${escA(pk)}" aria-expanded="${!recolhido}" data-tip="${escA(projNomeCod(pk))} — clique para ${recolhido?'expandir':'recolher'}">
        <span class="ap-proj-chev">▾</span>
        <span class="ap-proj-cod">${esc(projNome(pk))}</span>
        <span class="ap-proj-nome">${esc(pk)}</span>
        <span class="spacer"></span>
        <span class="ap-proj-cont">${grupo.length} chamado(s)</span></button>`;
      return cab + (recolhido?'':(aphAgrupaLigado()?aphGrupoHTML(grupo, linhaTicket, pk):grupo.map(t=>linhaTicket(t)).join('')));   // sem o índice do map: ele caía em `extras` e virava um número solto ao lado das horas
    }).join('');
    const barraGrupos = chavesProj.length>1
      ? `<div class="ap-grp-bar"><span class="muted small">${chavesProj.length} projetos</span><span class="spacer"></span>
          <button class="chip" id="ap-expandir">▾ Expandir todos</button>
          <button class="chip" id="ap-recolher">▸ Recolher todos</button></div>`
      : '';
    corpoLista = barraGrupos + `<div class="ap-lista">${rows}</div>`;
  }

  cont.replaceChildren(el(`<div class="tela-apontar">
    ${faixaId}
    <div class="apc-bloco" id="apc-bloco"><div id="apc-slot">${typeof apcFaixaHTML==='function'?apcFaixaHTML():''}</div>${apcLinha}</div>
    ${bannerConvites}
    ${htmlPainelHoras()}
    <div class="kpis ts-kpis">
      <div class="kpi a" data-ap-fil="todos" aria-pressed="${ap.fil==='todos'}" data-tip="Mostrar todos" data-tipk="clique para filtrar">
        <div class="v">${base.length}</div><div class="l">Chamados até ${fmtBR(ap.ate)}${meusSo?' · só os meus':''}</div></div>
      <div class="kpi w" data-ap-fil="vencidos" aria-pressed="${ap.fil==='vencidos'}" data-tip="${meusSo?'Só os meus vencidos':'Só os vencidos'}" data-tipk="clique para filtrar">
        <div class="v">${vencidos.length}</div><div class="l">Vencidos${meusSo?' (meus)':''}</div></div>
      <div class="kpi w" data-ap-fil="semhoras" aria-pressed="${ap.fil==='semhoras'}" data-tip="Só os sem horas apontadas" data-tipk="clique para filtrar">
        <div class="v">${semHoras.length}</div><div class="l">Sem horas apontadas</div></div>
      <div class="kpi t" data-ap-fil="vencehoje" aria-pressed="${ap.fil==='vencehoje'}" data-tip="Só os que vencem hoje" data-tipk="clique para filtrar">
        <div class="v">${venceHoje.length}</div><div class="l">Vencem hoje</div></div>
      ${ap.semVenc?`<div class="kpi a" data-ap-fil="semvenc" aria-pressed="${ap.fil==='semvenc'}" data-tip="Só os sem data de vencimento" data-tipk="clique para filtrar">
        <div class="v">${semVenc.length}</div><div class="l">Sem vencimento</div></div>`:''}
    </div>
    <div class="card full">
      <h2>Apontamento rápido <span>chamados abertos com vencimento até ${fmtBR(ap.ate)}${ap.semVenc?' (+ sem vencimento)':''} · exibindo ${lista.length} de ${base.length}${meusSo?' (só os meus)':''}${dados.meta.truncado?' (lista parcial)':''} · clique no 📅 para reagendar</span></h2>
      ${filtros}
      ${viewToggle}
      ${corpoLista}
    </div>
    ${blocoRecentes}
  </div>`));
  if(typeof apcDepoisRender==='function') apcDepoisRender();
}

// Modal de identificação (uma vez por navegador). `motivo` (2026-10-27, opcional): quando uma ação "a frio" do menu
// 👤 Meu trabalho pede a identidade, o modal diz PARA QUÊ — senão parece erro. `opts.leitura` troca a frase (ação que
// só LÊ: a identidade serve para saber quem você é, não grava nada no seu nome); `opts.depois` é chamado quando a
// identidade é validada, para a ação continuar sozinha. Chamar sem `depois` esquece o anterior.
let _idDepois=null; let _idMotivo='';
// 🔑 (2026-11-29) Duas portas: 🪟 "Entrar com a Microsoft" (só quando ?auth=cfg diz `ativo`; consultado AO ABRIR o modal, 1× por sessão — nunca no
// boot — e o formulário de token já fica utilizável enquanto isso) e, abaixo, "ou e-mail + token de API do Jira" (o formulário de sempre).
// Quem já entrou pela Microsoft vê, no lugar do formulário: quem é, por onde entrou, se há token neste aparelho, o campo para
// informar/trocar o token e o botão Sair (13c). `opts.aviso` = texto de fora já escapado aqui (ex.: conta Microsoft sem usuário no Jira).
// O `depois` roda quando a identidade é validada por e-mail + token; no login pela Microsoft a página recarrega (vai e volta do
// authorize) e a closure não sobrevive — a vista de origem é restaurada e o toast de boas-vindas diz o `motivo` para a pessoa repetir.
function abreIdentidade(motivo, opts){
  const raw=idBruto()||{}; const id=idApontar()||{};
  const o=(opts&&typeof opts==='object')?opts:{};
  _idDepois=(typeof o.depois==='function')?o.depois:null; _idMotivo=(typeof motivo==='string')?motivo:'';
  const pq=(typeof motivo==='string'&&motivo)
    ?`<div class="aviso" style="margin:6px 0 10px">${o.leitura
        ?`Para <b>${esc(motivo)}</b> o painel precisa saber quem você é no Jira — é só leitura, nada é gravado no seu nome.`
        :`Para <b>${esc(motivo)}</b> o painel usa o <strong>seu</strong> token do Jira — a ação sai no seu nome.`} Identifique-se uma vez${_idDepois?' e a ação continua sozinha':' e volte ao menu'}.</div>`
    :'';
  const aviso=o.aviso?`<div class="aviso lg-aviso" role="alert">${esc(o.aviso)}</div>`:'';
  const expirou=(!idApontar()&&raw.sessao&&raw.email)?'<div class="aviso lg-aviso">A sua sessão da Microsoft <b>expirou</b>. Entre de novo ou use o e-mail + token de API do Jira.</div>':'';
  const entrou=idSessaoValida(id)&&id.email;   // sessão viva = entrou pela Microsoft
  if(entrou){
    abreModal(`<h2>Sua identificação</h2>${pq}${aviso}${lgEuHTML(id)}`);
    return;
  }
  abreModal(`
    <h2>Identificação para apontar</h2>${pq}${aviso}${expirou}
    <div id="lg-ms" class="lg-ms"></div>
    <div class="muted small">O apontamento é criado <strong>no seu usuário do Jira</strong> (vale para Clockwork,
      ranking e timesheet). Para isso você precisa de um token de API — é grátis e leva 2 minutos:</div>
    <ol class="ap-passos">
      <li>Abra <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener">id.atlassian.com → Tokens de API ↗</a></li>
      <li>Clique em <strong>Criar token de API</strong>, dê um nome (ex.: “Apontamento”) e copie o token.</li>
      <li>Cole abaixo com o seu e-mail do Jira e clique em <strong>Validar e salvar</strong>.</li>
    </ol>
    <div class="mt-form" style="margin-top:14px">
      <div class="campo" style="flex:1;min-width:220px"><label>Seu e-mail do Jira</label>
        <input type="text" id="ap-id-email" value="${escA(id.email||raw.email||'')}" placeholder="voce@dexterity.com.br"></div>
      <div class="campo" style="flex:1;min-width:220px"><label>Token de API</label>
        <input type="password" id="ap-id-token" value="" placeholder="cole o token aqui"></div>
      <button class="btn primario" id="ap-id-validar">Validar e salvar</button>
    </div>
    <div class="ap-fb" id="ap-id-fb" hidden></div>
    <div class="muted small" style="margin-top:12px">O token fica salvo <strong>apenas neste navegador</strong> e é
      usado só para criar os seus worklogs. ${id.email?'<button class="btn" id="ap-id-sair" style="margin-left:6px">Esquecer minhas credenciais</button>':''}</div>
  `);
  try{ lgPintaBotao(); }catch(e){}
}

// Valida e-mail+token no servidor e salva a identidade.
async function validaIdentidade(){
  const email=document.getElementById('ap-id-email').value.trim();
  const token=document.getElementById('ap-id-token').value.trim();
  const fb=document.getElementById('ap-id-fb'); fb.hidden=false; fb.className='ap-fb';
  if(!email||!token){ fb.classList.add('err'); fb.textContent='Preencha o e-mail e o token.'; return; }
  fb.textContent='Validando…';
  try{
    const j=await fetch('/api/apontar',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({validar:true,email,token})}).then(r=>r.json());
    if(j.ok){ const bruto=idBruto(); const mesma=!!(bruto&&bruto.sessao&&String(bruto.email||'').trim().toLowerCase()===String(j.email||email).trim().toLowerCase());   // 🔑 a sessão da Microsoft (se for desta pessoa) não se perde
      salvaIdApontar(Object.assign({email:j.email||email,token,nome:j.nome||email,accountId:j.accountId||''}, mesma?{sessao:bruto.sessao,sessaoExp:bruto.sessaoExp,via:'entra'}:{}));
      Object.assign(estado.apontar,{ meusLogs:null, recentes:null, extraLogs:[], extraPorDia:{}, meusLogsErro:0 });   // horas da identidade anterior não valem
      estado.apontar.convites=null;   // recarrega os convites do (novo) usuário
      buscaConvites();                 // atualiza o selo de convites pendentes na aba
      fb.classList.add('ok'); fb.textContent=`✓ Olá, ${j.nome||email}! Credenciais salvas.`;
      setTimeout(()=>{ fechaModal(); if(estado.vista==='apontar') renderApontar(); else if(estado.vista==='meustickets') renderMeusTickets(); else if(estado.vista==='chamadas') renderChamadas();
        const d=_idDepois; _idDepois=null; if(d){ try{ d(); }catch(e){} } },700);   // a ação do menu que pediu a identidade continua
    } else { fb.classList.add('err'); fb.textContent=j.erro||'Não foi possível validar.'; }
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e); }
}

// 🛡 Um Enter, um apontamento (2026-12-08, revisão de desempenho, medido: Enter duas vezes com o envio no ar gravava DOIS worklogs).
// A TRAVA é síncrona — antes de qualquer `await` (planGate, POST) — e por TICKET (`estado.apontar.travaK`), não por nó: o redesenho da
// lista troca a linha e o botão no meio do envio. Enter e clique passam por aqui; o 2º pedido com o 1º no ar é ignorado. Solta em
// toda saída (validação, trava do planejamento, sucesso, falha, exceção) pelo `finally`. A semântica do envio não mudou.
async function fazApontamento(btn){
  const k=btn&&btn.getAttribute('data-ap-key'); if(!k) return;
  const ap=estado.apontar; const trava=ap.travaK||(ap.travaK=new Set());
  if(trava.has(k)) return;
  trava.add(k); ocupado(btn,true);   // o botão já fica "ocupado" ANTES de ler o plano da semana
  try{ await fazApontamentoEnvia(btn); }
  finally{ trava.delete(k); ocupado(btn,false); }
}
// Envia o apontamento de uma linha e dá o feedback inline.
async function fazApontamentoEnvia(btn){
  let row=btn.closest('.ap-row'); if(!row) return;
  const k=btn.getAttribute('data-ap-key');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  // o retorno vai para o .ap-fb da LINHA DE APONTAR — os painéis abertos no cartão (🧩, status…) têm o deles
  const fbDe=(r)=>r.querySelector('.ap-log .ap-fb')||r.querySelector('.ap-fb');
  let tempoEl=row.querySelector('.ap-tempo'), comEl=row.querySelector('.ap-coment'), fb=fbDe(row);
  const dataEl=row.querySelector('.ap-data');
  const seg=parseTempo(tempoEl.value);
  fb.hidden=false; fb.className='ap-fb';
  if(seg==null){ fb.classList.add('err'); fb.textContent='Tempo inválido — use 1h30, 2h, 45m ou 1,5.'; tempoEl.focus(); return; }
  if(seg<60||seg>24*3600){ fb.classList.add('err'); fb.textContent='Tempo fora do limite (mínimo 1m, máximo 24h).'; tempoEl.focus(); return; }
  const inicio=dataEl.value||hojeSP(); const comentario=comEl.value.trim();
  // 13d: a hora do chip "desde as HH:MM" só vai com o chip intacto (texto não mexido) e para hoje
  const horaChip=(tempoEl.dataset.apcHora&&tempoEl.dataset.apcVal===tempoEl.value.trim()&&inicio===hojeSP())?tempoEl.dataset.apcHora:'';
  const naFaixa=!!row.closest('#apc-linha');
  if(!(await planGate(inicio))){ fb.hidden=true; return; }   // 🚧 dia sem planejamento: avisa ou bloqueia (cfg.planGate — porta única no 04)
  ocupado(btn,true); fb.textContent='Apontando…';
  const ap=estado.apontar; ap.gravando=(ap.gravando||0)+1; let noAr=true;
  const solta=()=>{ if(noAr){ noAr=false; ap.gravando=Math.max(0,(ap.gravando||1)-1); } };
  try{
    // ⚡ (login-perf P1, 2026-11-28) NENHUMA leitura antes do POST. Antes o clique esperava a janela das minhas horas
    // (`GET /api/tempo?desde=hoje-13&nocache=1` — a leitura mais pesada do sistema, sempre "suja" depois do 1º lançamento) para
    // só então gravar: do 2º apontamento em diante eram 2 idas em série. Agora: janela na memória cobrindo o dia (mesmo suja)
    // → total do dia = memória + otimista, na hora; não cobre → grava primeiro e a MESMA mensagem ganha o total quando a
    // leitura (depois do POST, em segundo plano) chegar. A reconciliação do otimista (contagem por d|k|s) não mudou.
    const j=await fetch('/api/apontar',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({issue:k,segundos:seg,inicio,comentario,...(horaChip?{hora:horaChip}:{}),email:id.email,token:id.token})}).then(r=>r.json());
    solta();
    // uma leitura que chegou durante o POST pode ter redesenhado a lista (apCarregaRecentes → renderApontar): a linha capturada saiu da tela
    // (13d: só reobtém se a linha saiu do DOM — e na mesma zona, faixa do topo × lista, quando há duas linhas do mesmo ticket)
    const cands=row.isConnected?[]:[...document.querySelectorAll(`#conteudo .ap-row[data-k="${CSS.escape(k)}"]`)];
    const rowNova=cands.find(r=>!!r.closest('#apc-linha')===naFaixa)||cands[0];
    if(rowNova&&rowNova!==row){ row=rowNova; tempoEl=row.querySelector('.ap-tempo'); comEl=row.querySelector('.ap-coment'); fb=fbDe(row);
      btn=row.querySelector(`[data-ap-key="${CSS.escape(k)}"]`)||btn; fb.hidden=false; fb.className='ap-fb'; ocupado(btn,true); }
    if(j.ok){
      row.classList.add('feito'); tempoEl.value=''; comEl.value=''; delete tempoEl.dataset.apcHora; delete tempoEl.dataset.apcVal;
      // Atualiza o total do ticket na lista (otimista) e derruba caches locais.
      const dados=estado.apontar.porData[chaveVenc()];
      const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===k); if(t) t.seg=(t.seg||0)+seg;
      const novoTotal=t?t.seg:seg;
      // Reflete o novo total na pílula do título, na faixa lateral e no aviso do campo.
      row.classList.remove('zero-horas'); row.classList.add('tem-horas');
      const pil=row.querySelector('.ap-horas');
      if(pil){ pil.className='ap-horas tem'; pil.textContent=`⏱ ${fmtH(novoTotal)} já apontadas`; }
      const info=row.querySelector('.ap-log-info');
      if(info){ info.className='ap-log-info tem';
        info.innerHTML=`⏱ <strong>${fmtH(novoTotal)}</strong> já apontadas neste ticket — o que você lançar abaixo <strong>soma</strong> a esse total.`; }
      // Painel "Meu timesheet": registra e avisa se passou da meta diária.
      registraExtraDia(inicio, seg, k); atualizaPainelHoras();
      // A mensagem da linha. `conf`: true = o total do dia foi conferido · false = sem base do dia (só este lançamento foi
      // contado) · 'espera' = a leitura do dia ainda vem (a mensagem é refeita quando ela chegar, só se a linha ainda é esta).
      const pinta=(f, conf, jaAvisou)=>{
        const meuId=idApontar(); const metaSeg=metaSegDe(meuId&&meuId.accountId)||8*3600;
        const totalDia=minhasHorasPorDia()[inicio]||0;
        if(conf===true&&totalDia>metaSeg){ f.className='ap-fb warn';
          f.textContent=`⚠ ${fmtH(seg)} apontadas em ${k}. Você já tem ${fmtH(totalDia)} em ${fmtBR(inicio)} — acima da meta de ${fmtH(metaSeg)}/dia.`;
          toast(`Apontado em ${k}, mas você já passou da meta de ${fmtH(metaSeg)} em ${fmtBR(inicio)}.`,'warn'); }
        else { f.className='ap-fb ok';
          f.textContent=`✓ ${fmtH(seg)} apontadas em ${k} (${fmtBR(inicio)}). `+(conf===true?`Total do dia ${fmtBR(inicio)}: ${fmtH(totalDia)}.`
            :conf==='espera'?`Total do dia ${fmtBR(inicio)}: conferindo…`
            :`Não consegui somar o que você já tinha em ${fmtBR(inicio)} — só este lançamento foi contado.`);
          if(!jaAvisou) toast(`✓ ${fmtH(seg)} apontadas em ${k}.`,'ok'); } };
      const conferido=apMeusLogsCobre(inicio)||apTempoCobre(inicio);   // sem base do dia, o total seria só este lançamento
      if(conferido) pinta(fb, true);
      else {
        const token=String(Date.now())+Math.random().toString(36).slice(2,6); fb.setAttribute('data-ap-conf',token); pinta(fb,'espera');
        apTotalDepois(inicio).then(()=>{
          const r2=document.querySelector(`#conteudo .ap-row[data-k="${CSS.escape(k)}"]`); const f2=r2&&fbDe(r2);
          if(!f2||f2.getAttribute('data-ap-conf')!==token) return;   // a linha foi redesenhada ou reusada: nada a corrigir
          f2.removeAttribute('data-ap-conf'); pinta(f2, apMeusLogsCobre(inicio)||apTempoCobre(inicio), true); atualizaPainelHoras(); });
      }
      // uma leitura descartada por este POST no ar (apGaranteMeusLogs): relê agora que a gravação terminou
      if(conferido&&ap.meusLogsDescartada) apTotalDepois(inicio).then(()=>{ try{ atualizaPainelHoras(); }catch(e){} });
      logAcao({acao:'apontar', t:k, para:fmtH(seg)+' em '+inicio+(horaChip?' '+horaChip:''), ok:true});
      // "Meus tickets recentes" acompanha sem nova busca.
      const recs=estado.apontar.recentes;
      if(Array.isArray(recs)){
        const rec=recs.find(r=>r.k===k);
        if(rec){ rec.seg+=seg; if(inicio>rec.ult) rec.ult=inicio; }
        else{ recs.unshift({k, p:(t&&t.p)||k.split('-')[0], seg, ult:inicio}); recs.length=Math.min(recs.length,6); }
      }
      invalidaCacheDados();   // painéis recarregam dados frescos na próxima navegação
    } else { const m=humanizaErro(j.erro||'Falha ao apontar.'); fb.classList.add('err'); fb.textContent=m; toast(m,'err'); }
  }catch(e){ solta(); const m=humanizaErro(e); fb.classList.add('err'); fb.textContent=m; toast(m,'err'); }
  ocupado(btn,false);
}

// ---- ⚡ Status ▾: lista de transições em cache + pré-busca (login-perf P4, 2026-11-28) ----
// Abrir o ▾ custava uma ida (`listar`, que no servidor são 2 leituras do Jira) antes de aparecerem as opções. Agora o `listar`
// de cada ticket fica 2 min na memória, é PEDIDO quando o ponteiro chega ao botão (ou ele recebe foco / o toque começa) e o
// clique que vem em seguida já encontra a resposta (ou a leitura em voo). O cache some quando o ticket muda de status por
// qualquer rota (o embrulho do fetch chama `apTrInvalida`) e quando a lista da tela passa a mostrar outro status que o de
// quando ele foi guardado (alguém mexeu fora do painel).
const AP_TRANS_TTL_MS=2*60*1000;
function apTrStatusDaTela(k){
  for(const d of Object.values((estado.apontar&&estado.apontar.porData)||{})){ const t=d&&d.tickets&&d.tickets.find(x=>x.k===k); if(t&&t.status) return t.status; }
  const tg=((estado.gestao&&estado.gestao.dados&&estado.gestao.dados.tickets)||[]).find(x=>x.k===k); return (tg&&tg.status)||'';
}
function apTrInvalida(k){ const c=estado.apontar&&estado.apontar.trCache; if(c&&k) delete c[k]; }
function apTransicoes(k, id, forca){
  const ap=estado.apontar; const c=(ap.trCache=ap.trCache||{}); const e=c[k]; const st=apTrStatusDaTela(k);
  if(e&&!forca&&e.a===id.email&&e.st===st){
    if(e.p) return e.p;                                                   // já em voo (pré-busca): a mesma leitura
    if(e.j&&(Date.now()-e.em)<AP_TRANS_TTL_MS) return Promise.resolve(e.j);
  }
  const p=fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({listar:true,issue:k,email:id.email,token:id.token})}).then(r=>r.json()).then(j=>{
      if(c[k]&&c[k].p===p){ if(j&&j.ok) c[k]={ a:id.email, st, em:Date.now(), j, p:null }; else delete c[k]; }
      return j; }).catch(err=>{ if(c[k]&&c[k].p===p) delete c[k]; throw err; });
  c[k]={ a:id.email, st, em:Date.now(), j:null, p };
  return p;
}
function apTrPreBusca(ev){
  const b=ev.target&&ev.target.closest&&ev.target.closest('[data-ap-st]'); if(!b) return;
  if(ev.type==='pointerover'&&ev.relatedTarget&&b.contains(ev.relatedTarget)) return;   // só a chegada ao botão
  const id=idApontar(); if(!id||!idTemToken(id)) return;   // 🔑 sem token a leitura das transições exige o token: pré-buscar abriria a sobreposição sem a pessoa ter pedido nada
  const k=b.getAttribute('data-ap-st'); const vai=()=>{ apTransicoes(k, id).catch(()=>{}); };
  // Revisão: o ponteiro só PASSANDO pela coluna dos ▾ (descer a lista com o mouse) não pode virar um `listar` por ticket — cada um
  // são 2 leituras do Jira com o token da pessoa. O ponteiro precisa PARAR no botão (AP_TR_PARADA_MS); foco pelo teclado vai na hora.
  clearTimeout(_apTrPre.t);
  if(ev.type==='pointerover'){ _apTrPre.b=b; _apTrPre.t=setTimeout(()=>{ if(_apTrPre.b===b&&b.isConnected) vai(); }, AP_TR_PARADA_MS); }
  else vai();
}
const AP_TR_PARADA_MS=120; const _apTrPre={ t:0, b:null };
document.addEventListener('pointerover', apTrPreBusca);
document.addEventListener('pointerout', (ev)=>{ const b=ev.target&&ev.target.closest&&ev.target.closest('[data-ap-st]');
  if(b&&b===_apTrPre.b&&!(ev.relatedTarget&&b.contains(ev.relatedTarget))){ clearTimeout(_apTrPre.t); _apTrPre.b=null; } });
document.addEventListener('focusin', apTrPreBusca);

// Abre/fecha o painel de transições de status de um chamado (lazy: busca no clique — ou já veio da pré-busca).
async function toggleTransicoes(btn){
  const row=btn.closest('.ap-row'); if(!row) return;
  const k=btn.getAttribute('data-ap-st');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const aberto=row.querySelector('.ap-trans:not(.aph-painel)');   // o 🧩 seletor de pai (13b) é outro painel: não conta
  if(aberto){ aberto.remove(); return; }                 // segundo clique fecha
  const area=document.createElement('div'); area.className='ap-trans';
  area.innerHTML='<span class="muted small">Carregando transições…</span>';
  row.querySelector('.ap-l2').after(area);
  try{
    const j=await apTransicoes(k,id);
    if(!area.isConnected) return;   // a pessoa fechou o painel (ou a tela mudou) enquanto a lista vinha
    if(!j.ok){ area.innerHTML=`<span class="ap-fb err">${esc(j.erro||'Falha ao listar transições.')}</span>`; return; }
    if(!(j.transicoes||[]).length){ area.innerHTML='<span class="muted small">Nenhuma transição disponível para você neste ticket.</span>'; return; }
    area.innerHTML='<span class="ap-trans-rot">Mover para:</span>'+j.transicoes.map(tr=>
      `<button class="chip st-${escA(tr.categoria)}" data-ap-trans="${escA(tr.id)}"
         data-ap-trans-issue="${escA(k)}" data-ap-trans-nome="${escA(tr.para||tr.nome)}"
         data-ap-trans-cat="${escA(tr.categoria)}"
         data-tip="${escA(tr.nome+(tr.para&&tr.para!==tr.nome?' → '+tr.para:''))}">${esc(tr.para||tr.nome)}</button>`).join('');
  }catch(e){ area.innerHTML=`<span class="ap-fb err">Erro de rede: ${esc(e.message||e)}</span>`; }
}

// Executa a transição escolhida e atualiza a linha.
async function executaTransicao(btn){
  const row=btn.closest('.ap-row'); const area=btn.closest('.ap-trans'); if(!row||!area) return;
  const k=btn.getAttribute('data-ap-trans-issue');
  const tid=btn.getAttribute('data-ap-trans');
  const novo=btn.getAttribute('data-ap-trans-nome');
  const catg=btn.getAttribute('data-ap-trans-cat');
  const id=idApontar(); if(!id) return;
  [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=true; });
  btn.textContent='Movendo…';
  try{
    // ⚡ `destino` = o status em que a opção escolhida (vinda do `listar` deste ticket) o deixa: o servidor não precisa reler o status
    const destino=(novo&&/^(new|indeterminate|done)$/.test(catg||''))?{nome:novo,categoria:catg}:undefined;
    const j=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({issue:k,transitionId:tid,destino,email:id.email,token:id.token})}).then(r=>r.json());
    apTrInvalida(k);
    if(j.ok){
      const stBtn=row.querySelector('[data-ap-st]'); if(stBtn) stBtn.textContent=`${novo} ▾`;
      Object.values(estado.apontar.porData).forEach(d=>{   // todas as datas em memória, não só a da tela
        const t=d&&d.tickets&&d.tickets.find(x=>x.k===k); if(t) t.status=novo; });
      const tg=((estado.gestao&&estado.gestao.dados&&estado.gestao.dados.tickets)||[]).find(x=>x.k===k); if(tg) tg.status=novo;
      // 🪦 O status em que o ticket FICOU manda (a resposta traz `status`; sem ele vale a categoria do botão):
      // concluído sai de TODAS as cópias em memória (Apontar de qualquer data, Início, Gestão…) e ganha a lápide —
      // antes só a lista desta data perdia o ticket, e qualquer releitura o trazia de volta como aberto.
      const catFinal=(j.status&&j.status.categoria)||catg;
      tkStatusMudou(k, catFinal);
      const fechou=(catFinal==='done');
      invalidaCacheDados();   // painéis recarregam dados frescos na próxima navegação
      if(fechou){
        // Concluído: o chamado SOME da lista (a tela mostra só abertos). Mostra o ✓,
        // esmaece a linha e re-renderiza (KPIs e contadores atualizam juntos).
        row.classList.add('feito');
        area.innerHTML=`<span class="ap-fb ok">✓ ${esc(k)} concluído — saindo da lista…</span>`;
        row.style.transition='opacity .5s ease'; row.style.opacity='.35';
        setTimeout(()=>{ if(estado.vista==='apontar') renderApontar(); else if(estado.vista==='gestao') renderGestao(); }, 400);   // ⚡ era 1100 ms só para a pessoa ver o ✓
      } else {
        area.innerHTML=`<span class="ap-fb ok">✓ Status atualizado para “${esc(novo)}”.</span>`;
        setTimeout(()=>{ area.remove(); }, 3000);
      }
    } else { area.innerHTML=`<span class="ap-fb err">${esc(j.erro||'Falha ao mover o ticket.')}</span>`; }
  }catch(e){ area.innerHTML=`<span class="ap-fb err">Erro de rede: ${esc(e.message||e)}</span>`; }
}

// ---------------- Reagendar: muda a data de vencimento do chamado ----------------
// Abre/fecha o painel de reagendamento (lazy, sob a linha) — espelha toggleTransicoes.
function toggleReagendar(btn){
  const row=btn.closest('.ap-row'); if(!row) return;
  const k=btn.getAttribute('data-ap-venc');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const aberto=row.querySelector('.ap-reag'); if(aberto){ aberto.remove(); return; }
  const dados=estado.apontar.porData[chaveVenc()];
  const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===k);
  const hoje=(dados&&dados.meta&&dados.meta.hoje)||hojeSP();
  const temData=!!(t&&t.venc);
  const area=document.createElement('div'); area.className='ap-trans ap-reag';
  area.innerHTML=`<span class="ap-trans-rot">Reagendar para:</span>
    <button class="chip" data-ap-reag="HOJE" data-ap-reag-k="${escA(k)}">Hoje</button>
    <button class="chip" data-ap-reag="AMANHA" data-ap-reag-k="${escA(k)}">Amanhã</button>
    <button class="chip" data-ap-reag="PROX" data-ap-reag-k="${escA(k)}" data-tip="Próxima segunda-feira">Próxima semana</button>
    <input type="date" class="ap-reag-data" value="${escA(temData?t.venc:hoje)}" aria-label="Nova data de vencimento">
    <button class="chip primario-chip" data-ap-reag="DATA" data-ap-reag-k="${escA(k)}">aplicar data</button>
    ${temData?`<button class="chip" data-ap-reag="LIMPAR" data-ap-reag-k="${escA(k)}" data-tip="Tirar a data de vencimento">remover data</button>`:''}
    <div class="ap-fb" hidden></div>`;
  row.querySelector('.ap-l2').after(area);
}

// Aplica a nova data (ou remove) via /api/transicao (modo reagendar), com o token da pessoa.
async function executaReagendar(btn){
  const row=btn.closest('.ap-row'); const area=btn.closest('.ap-reag'); if(!row||!area) return;
  const k=btn.getAttribute('data-ap-reag-k'); const acao=btn.getAttribute('data-ap-reag');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const ap=estado.apontar; const hoje=hojeSP();
  const fb=area.querySelector('.ap-fb'); fb.hidden=false; fb.className='ap-fb';
  let nova=null;
  if(acao==='HOJE') nova=hoje;
  else if(acao==='AMANHA') nova=somaDias(hoje,1);
  else if(acao==='PROX') nova=proximaSegunda();
  else if(acao==='LIMPAR') nova=null;
  else if(acao==='DATA'){ const inp=area.querySelector('.ap-reag-data'); nova=(inp&&inp.value)||'';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(nova)){ fb.classList.add('err'); fb.textContent='Escolha uma data válida.'; return; } }
  [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=true; });
  fb.textContent='Reagendando…';
  try{
    const j=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({reagendar:true,issue:k,duedate:nova,email:id.email,token:id.token})}).then(r=>r.json());
    if(j.ok){
      const dados=ap.porData[chaveVenc()];
      const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===k); if(t) t.venc=nova||'';
      const tg=((estado.gestao&&estado.gestao.dados&&estado.gestao.dados.tickets)||[]).find(x=>x.k===k); if(tg) tg.venc=nova||'';
      invalidaCacheDados();
      // Sai da lista se deixou de pertencer à janela atual (sem data e não estamos incluindo sem-data; ou venc além da data-limite).
      const saiu=(!nova && !ap.semVenc) || (nova && nova>ap.ate);
      if(saiu && dados&&dados.tickets) dados.tickets=dados.tickets.filter(x=>x.k!==k);
      fb.classList.add('ok');
      fb.textContent = nova ? `✓ ${k} reagendado para ${fmtBR(nova)}.` : `✓ Vencimento de ${k} removido.`;
      row.classList.add('feito');
      if(saiu){ row.style.transition='opacity .5s ease'; row.style.opacity='.35'; }
      setTimeout(()=>{ if(estado.vista==='apontar') renderApontar(); else if(estado.vista==='gestao') renderGestao(); }, saiu?1100:850);
    } else { fb.classList.add('err'); fb.textContent=j.erro||'Falha ao reagendar.';
      [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e);
    [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
}

// ---------------- Transferir responsável (assignee) ----------------
function toggleTransferir(btn){
  const row=btn.closest('.ap-row'); if(!row) return;
  const k=btn.getAttribute('data-ap-resp');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const aberto=row.querySelector('.ap-resp-panel'); if(aberto){ aberto.remove(); return; }
  const dados=estado.apontar.porData[chaveVenc()];
  const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===k);
  const pessoas=Object.entries(pessoasUnidas()).filter(([a,p])=>!RE_EXCLUIR.test((p&&p.nome)||''))
    .sort((x,y)=>((x[1]&&x[1].nome)||'').localeCompare((y[1]&&y[1].nome)||'','pt'));
  const opts='<option value="">— escolha a pessoa —</option>'+pessoas.map(([a,p])=>
    `<option value="${escA(a)}" ${t&&t.respId===a?'selected':''}>${esc((p&&p.nome)||a)}</option>`).join('');
  const area=document.createElement('div'); area.className='ap-trans ap-resp-panel';
  area.innerHTML=`<span class="ap-trans-rot">Transferir para:</span>
    <select class="ap-resp-sel" aria-label="Nova pessoa responsável">${opts}</select>
    <button class="chip primario-chip" data-ap-resp-do="${escA(k)}">Transferir</button>
    ${id.accountId?`<button class="chip" data-ap-resp-do="${escA(k)}" data-mim="1" data-tip="Atribuir para mim">para mim</button>`:''}
    <button class="chip" data-ap-resp-do="${escA(k)}" data-limpar="1" data-tip="Deixar sem responsável">remover responsável</button>
    <div class="ap-fb" hidden></div>`;
  row.querySelector('.ap-l2').after(area);
}
async function executaTransferir(btn){
  const row=btn.closest('.ap-row'); const area=btn.closest('.ap-resp-panel'); if(!row||!area) return;
  const k=btn.getAttribute('data-ap-resp-do');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const ap=estado.apontar;
  const limpar=btn.getAttribute('data-limpar')==='1';
  const aMim=btn.getAttribute('data-mim')==='1';
  const sel=area.querySelector('.ap-resp-sel');
  const accountId = limpar ? '' : (aMim ? id.accountId : ((sel&&sel.value)||''));
  const fb=area.querySelector('.ap-fb'); fb.hidden=false; fb.className='ap-fb';
  if(!limpar && !accountId){ fb.classList.add('err'); fb.textContent='Escolha uma pessoa.'; return; }
  [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=true; });
  fb.textContent='Transferindo…';
  try{
    const j=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({atribuir:true,issue:k,accountId,email:id.email,token:id.token})}).then(r=>r.json());
    if(j.ok){
      const nomes=pessoasUnidas();
      const novoNome = accountId ? ((nomes[accountId]&&nomes[accountId].nome)||(aMim?(id.nome||id.email):accountId)) : '';
      const dados=ap.porData[chaveVenc()];
      const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===k);
      if(t){ t.respId=accountId||''; t.resp=novoNome||''; }
      const tg=((estado.gestao&&estado.gestao.dados&&estado.gestao.dados.tickets)||[]).find(x=>x.k===k); if(tg){ tg.respId=accountId||''; tg.resp=novoNome||''; }
      invalidaCacheDados();
      // Some da lista se o filtro "Só os meus" estiver ligado e não for mais minha.
      const saiu = ap.soMeus && id.accountId && (accountId!==id.accountId);
      if(saiu && dados&&dados.tickets) dados.tickets=dados.tickets.filter(x=>x.k!==k);
      fb.classList.add('ok'); fb.textContent = accountId?`✓ ${k} transferido para ${novoNome}.`:`✓ ${k} sem responsável.`;
      row.classList.add('feito');
      if(saiu){ row.style.transition='opacity .5s ease'; row.style.opacity='.35'; }
      setTimeout(()=>{ if(estado.vista==='apontar') renderApontar(); else if(estado.vista==='gestao') renderGestao(); }, saiu?1100:850);
    } else { fb.classList.add('err'); fb.textContent=j.erro||'Falha ao transferir.';
      [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e);
    [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
}

// ---------------- Comentar no chamado ----------------
// O painel tem um seletor de @menções próprio (isolado por painel — várias linhas
// podem estar abertas ao mesmo tempo): chips por pessoa + atalho "marcar o time".
function toggleComentar(btn){
  const row=btn.closest('.ap-row'); if(!row) return;
  const k=btn.getAttribute('data-ap-coment');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const aberto=row.querySelector('.ap-coment-panel'); if(aberto){ aberto.remove(); return; }
  const area=document.createElement('div'); area.className='ap-trans ap-coment-panel';
  area.innerHTML=`<span class="ap-trans-rot">Comentar em ${esc(k)}:</span>
    <textarea class="ap-coment-txt" rows="2" placeholder="Escreva um comentário para o chamado…" aria-label="Comentário"></textarea>
    <button class="chip primario-chip" data-ap-coment-do="${escA(k)}">Enviar comentário</button>
    <div class="ap-com-menc"><span class="muted small">Marcar (@) — o Jira notifica cada pessoa:</span>
      <span class="mn-chips ap-com-chips"></span>
      <select class="ap-com-add" aria-label="Marcar pessoa"></select>
      <button type="button" class="chip ap-com-todos" data-tip="Marca todas as pessoas ativas do time de uma vez">👥 marcar o time</button></div>
    <div class="ap-fb" hidden></div>`;
  row.querySelector('.ap-l2').after(area);
  const menc=new Map(); area._menc=menc;
  const chips=area.querySelector('.ap-com-chips'), sel=area.querySelector('.ap-com-add');
  const pessoas=()=>Object.entries(pessoasUnidas()).filter(([,p])=>p&&p.nome)
    .sort((x,y)=>(x[1].nome||'').localeCompare(y[1].nome||'','pt'));
  const desenha=()=>{
    chips.innerHTML=[...menc.entries()].map(([a,n])=>
      `<span class="mn-chip">@${esc(n)} <button type="button" data-ap-com-del="${escA(a)}" title="Remover">×</button></span>`).join('')
      ||'<span class="muted small">ninguém marcado</span>';
    sel.innerHTML='<option value="">+ marcar pessoa…</option>'+pessoas().filter(([a])=>!menc.has(a))
      .map(([a,p])=>`<option value="${escA(a)}">${esc(p.nome)}</option>`).join('');
  };
  sel.addEventListener('change',()=>{ const a=sel.value; if(!a) return;
    const p=pessoasUnidas()[a]; menc.set(a,(p&&p.nome)||a); desenha(); });
  chips.addEventListener('click',(e)=>{ const b=e.target.closest('[data-ap-com-del]'); if(!b) return;
    menc.delete(b.getAttribute('data-ap-com-del')); desenha(); });
  area.querySelector('.ap-com-todos').addEventListener('click',()=>{
    pessoas().forEach(([a,p])=>{ menc.set(a,p.nome); }); desenha(); });
  desenha();
  const ta=area.querySelector('.ap-coment-txt'); if(ta) ta.focus();
}
async function executaComentar(btn){
  const area=btn.closest('.ap-coment-panel'); if(!area) return;
  const k=btn.getAttribute('data-ap-coment-do');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const ta=area.querySelector('.ap-coment-txt'); const texto=((ta&&ta.value)||'').trim();
  const fb=area.querySelector('.ap-fb'); fb.hidden=false; fb.className='ap-fb';
  if(!texto){ fb.classList.add('err'); fb.textContent='Escreva algo antes de enviar.'; if(ta) ta.focus(); return; }
  const marcados=area._menc?[...area._menc.keys()].slice(0,30):[];
  [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=true; });
  fb.textContent='Enviando…';
  try{
    const j=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({comentar:true,issue:k,texto,...(marcados.length?{mencionar:marcados}:{}),email:id.email,token:id.token})}).then(r=>r.json());
    if(j.ok){ fb.classList.add('ok');
      fb.textContent=`✓ Comentário enviado em ${k}${marcados.length?` marcando ${marcados.length} pessoa(s)`:''}.`;
      if(ta) ta.value=''; invalidaCacheDados();
      setTimeout(()=>{ const a=area; if(a) a.remove(); }, 2500);
    } else { fb.classList.add('err'); fb.textContent=j.erro||'Falha ao comentar.';
      [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e);
    [...area.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
}

// ---------------- Reclassificar: mover o chamado para outro projeto ----------------
// Carrega (uma vez) a lista de projetos com seus tipos; reaproveita o cache do Planejar.
let _projetosPromise=null, _projetosCache=null;
// ---- Nome do projeto na interface (regra de produto de 2026-08-10) ----------
// Em relatórios, tabelas, gráficos e legendas a ferramenta mostra o NOME do
// projeto — nunca só a sigla. O código continua existindo (links do Jira, JQL,
// chaves de ticket) e aparece no tooltip/legenda de apoio.
// Fontes, nesta ordem: projetos que vêm com os worklogs (/api/tempo) e o
// catálogo do Jira (/api/projetos, que tem o nome oficial de todos).
let _projNomeMap=null, _projNomeSel='', _projNomeBusca=false;
function projNomes(){
  const tp=(estado.tempo&&estado.tempo.projetos)||{};
  const sel=`${(_projetosCache||[]).length}|${Object.keys(tp).length}`;
  if(_projNomeMap&&_projNomeSel===sel) return _projNomeMap;
  const m={};
  Object.keys(tp).forEach(k=>{ if(tp[k]&&tp[k].nome) m[k]=tp[k].nome; });
  (_projetosCache||[]).forEach(p=>{ if(p&&p.key&&p.nome) m[p.key]=p.nome; });   // catálogo prevalece
  _projNomeMap=m; _projNomeSel=sel;
  return m;
}
// Nome do projeto; enquanto o catálogo não chegou, devolve a própria chave e
// dispara UMA busca — quando responder, a tela se redesenha com os nomes.
function projNome(k){
  const key=String(k==null?'':k).trim();
  if(!key||key==='—') return key||'—';
  const n=projNomes()[key];
  if(!n && !_projetosCache && !_projNomeBusca){
    _projNomeBusca=true;
    garanteProjetos().then(()=>{ _projNomeBusca=false; _projNomeMap=null; try{ render(); }catch(e){} })
      .catch(()=>{ _projNomeBusca=false; });
  }
  return n||key;
}
// " (COD)" para pendurar no title/tooltip — vazio quando o nome é a própria sigla.
function projCod(k){ const key=String(k==null?'':k).trim(); return (key&&projNome(key)!==key)?` (${key})`:''; }
// Nome + código, para tooltips e listas de apoio.
function projNomeCod(k){ const key=String(k==null?'':k).trim(); return projNome(key)+projCod(key); }
let _projetosSeq=0, _projetosAplicada=0;   // nº da última releitura FORÇADA pedida / aplicada: resposta de uma leitura que começou antes de uma forçada já aplicada nunca a sobrescreve
function garanteProjetos(forca){
  const seq=forca?++_projetosSeq:_projetosSeq;
  if(forca){
    _projetosPromise=null;
    return fetch('/api/projetos?nocache=1').then(r=>{ if(!r.ok) throw new Error('catálogo '+r.status); return r.json(); }).then(j=>{
      if(!j||!Array.isArray(j.projetos)) throw new Error('catálogo inválido');
      if(seq<_projetosAplicada) return _projetosCache||j.projetos;   // uma releitura forçada MAIS NOVA já respondeu: esta, mais velha, nunca sobrescreve
      _projetosAplicada=seq;
      const ps=j.projetos; _projetosCache=ps; _projNomeMap=null;
      if(estado.planejar) estado.planejar.projetos=ps;
      window._projetosMeta={em:j.geradoEm||'',total:typeof j.total==='number'?j.total:ps.length,truncado:!!j.truncado,limitado:!!j.limitado};
      return ps;
    });
  }
  if(estado.planejar && estado.planejar.projetos){ _projetosCache=estado.planejar.projetos; return Promise.resolve(estado.planejar.projetos); }
  if(!_projetosPromise){
    _projetosPromise=fetch('/api/projetos').then(r=>r.json()).then(j=>{
      const ps=j.projetos||[];
      if(seq<_projetosAplicada&&Array.isArray(_projetosCache)) return _projetosCache;   // uma releitura forçada mais nova já respondeu
      _projetosCache=ps;
      window._projetosMeta={em:j.geradoEm||'',total:typeof j.total==='number'?j.total:ps.length,truncado:!!j.truncado};
      if(estado.planejar && !estado.planejar.projetos) estado.planejar.projetos=ps;
      return ps;
    });
  }
  return _projetosPromise;
}
// Popula o seletor de TIPO do destino conforme o projeto escolhido (default = tipo de origem, se existir).
function preencheTiposDestino(area){
  const sel=area.querySelector('.ap-mover-sel'); const tipoSel=area.querySelector('.ap-mover-tipo');
  const moverBtn=area.querySelector('[data-ap-mover-do]');
  const proj=(sel&&sel.value)||'';
  if(!proj){ tipoSel.innerHTML='<option>tipo…</option>'; tipoSel.disabled=true; if(moverBtn) moverBtn.disabled=true; return; }
  const p=(_projetosCache||[]).find(x=>x.key===proj);
  const tipos=((p&&p.tipos)||[]).filter(tp=>!tp.subtarefa).sort((a,b)=>(a.nome||'').localeCompare(b.nome||'','pt'));
  const orig=(area.dataset.tipoOrig||'').toLowerCase();
  tipoSel.innerHTML=tipos.length
    ? tipos.map(tp=>`<option value="${escA(tp.nome)}" ${(tp.nome||'').toLowerCase()===orig?'selected':''}>${esc(tp.nome)}</option>`).join('')
    : '<option value="">(projeto sem tipos)</option>';
  tipoSel.disabled=!tipos.length; if(moverBtn) moverBtn.disabled=!tipos.length;
}
function toggleReclass(btn){
  const row=btn.closest('.ap-row'); if(!row) return;
  const k=btn.getAttribute('data-ap-mover');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const aberto=row.querySelector('.ap-mover-panel'); if(aberto){ aberto.remove(); return; }
  const dados=estado.apontar.porData[chaveVenc()];
  const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===k);
  const area=document.createElement('div'); area.className='ap-trans ap-mover-panel';
  area.dataset.tipoOrig=(t&&t.t)||'';
  area.innerHTML=`<span class="ap-trans-rot">Mover para:</span>
    <select class="ap-mover-sel" aria-label="Projeto destino" disabled><option>carregando projetos…</option></select>
    <select class="ap-mover-tipo" aria-label="Tipo no destino" disabled><option>tipo…</option></select>
    <button class="chip primario-chip" data-ap-mover-do="${escA(k)}" disabled>Mover →</button>
    <div class="ap-fb" hidden></div>`;
  row.querySelector('.ap-l2').after(area);
  garanteProjetos().then(ps=>{
    if(!area.isConnected) return;
    const sel=area.querySelector('.ap-mover-sel');
    const outros=ps.filter(p=>p.key!==(t&&t.p)).sort((a,b)=>a.key.localeCompare(b.key));
    sel.innerHTML='<option value="">— escolha o projeto —</option>'+outros.map(p=>`<option value="${escA(p.key)}">${esc(p.nome||p.key)} (${esc(p.key)})</option>`).join('');
    sel.disabled=false;
  }).catch(()=>{ const sel=area.querySelector('.ap-mover-sel'); if(sel){ sel.innerHTML='<option>erro ao carregar projetos</option>'; } });
}
async function executaReclass(btn){
  const row=btn.closest('.ap-row'); const area=btn.closest('.ap-mover-panel'); if(!row||!area) return;
  const k=btn.getAttribute('data-ap-mover-do');
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const sel=area.querySelector('.ap-mover-sel'); const alvo=(sel&&sel.value)||'';
  const tipoSel=area.querySelector('.ap-mover-tipo'); const tipoDestino=(tipoSel&&tipoSel.value)||'';
  const fb=area.querySelector('.ap-fb'); fb.hidden=false; fb.className='ap-fb';
  if(!alvo){ fb.classList.add('err'); fb.textContent='Escolha o projeto destino.'; return; }
  if(!tipoDestino){ fb.classList.add('err'); fb.textContent='Escolha o tipo no destino.'; return; }
  const dados=estado.apontar.porData[chaveVenc()];
  const trava=(v)=>[...area.querySelectorAll('button,select')].forEach(b=>{ b.disabled=v; });
  trava(true); fb.textContent='Movendo… (pode levar alguns segundos)';
  try{
    let j=await fetch('/api/reunioes',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({alvo,itens:[{id:k,tipo:tipoDestino}],email:id.email,token:id.token})}).then(r=>r.json());
    let tentativas=0;
    while(j.ok && j.status==='andamento' && j.taskId && tentativas<8){
      await new Promise(r=>setTimeout(r,2500)); tentativas++;
      j=await fetch('/api/reunioes',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({taskId:j.taskId,email:id.email,token:id.token})}).then(r=>r.json());
    }
    if(j.ok && j.status==='completo'){
      const mov=j.movidos&&j.movidos[0]; const novaChave=(mov&&mov.key)||'';
      if(dados&&dados.tickets) dados.tickets=dados.tickets.filter(x=>x.k!==k);   // mudou de projeto/chave: sai da lista
      apExtrasRemoveTicket(k); estado.apontar.meusLogsSujo=true;
      invalidaCacheDados();
      fb.classList.add('ok'); fb.textContent=`✓ ${k} movido para ${alvo}${(novaChave&&novaChave!==k)?` (agora ${novaChave})`:''}.`;
      row.classList.add('feito'); row.style.transition='opacity .5s ease'; row.style.opacity='.35';
      setTimeout(()=>{ if(estado.vista==='apontar') renderApontar(); }, 1300);
    } else if(j.ok && j.status==='andamento'){
      fb.textContent='Ainda em andamento no Jira — atualize a lista em instantes.'; trava(false);
    } else {
      fb.classList.add('err'); fb.textContent=j.erro||'Falha ao mover o chamado.'; trava(false);
    }
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e); trava(false); }
}

// ---------------- Reunião em grupo: convites de apontamento ----------------
// Quem organizou a reunião dispara um convite (ticket + tempo + dia + pessoas);
// cada convidado confirma com 1 clique e o worklog é criado NO USUÁRIO DELE.
// Pinta um selo com o nº de convites pendentes no botão da aba ⏱ Apontar (visível
// de qualquer aba, para quem está identificado).
function pintaBadgeConvites(n){
  // Pinta o selo só no item ⏱ Apontar — o cabeçalho do grupo 👤 Meu trabalho é do
  // selo do Inbox (pintaBadgeInbox), que já soma convites + menções + aprovações.
  [document.querySelector('#seg-vista [data-v="apontar"]')].forEach(el=>{
    if(!el) return; let b=el.querySelector('.tab-badge');
    if(n>0){ if(!b){ b=document.createElement('span'); b.className='tab-badge'; el.appendChild(b); }
      b.textContent=n; b.title=n+' convite(s) de reunião aguardando você'; }
    else if(b){ b.remove(); }
  });
}
function buscaConvites(){
  const id=idApontar(); if(!id||!id.accountId){ pintaBadgeConvites(0); return; }
  const ap=estado.apontar; ap.convitesBusca=true;
  fetch(`/api/apontar?convites=1&accountId=${encodeURIComponent(id.accountId)}`)
    .then(r=>r.json())
    .then(j=>{ ap.convites=(j&&j.convites)||[]; ap.convitesBusca=false;
      pintaBadgeConvites(ap.convites.length);
      if(ap.convites.length && estado.vista==='apontar') renderApontar(); })
    .catch(()=>{ ap.convites=[]; ap.convitesBusca=false; });
}

// Confirma (ou recusa) um convite do banner. Confirmação = worklog no próprio usuário.
// ⚡ (login-perf P5, 2026-11-28) a lista só é redesenhada quando a resposta chega (antes: +1400 ms fixos "para ver o ✓") e só
// quando NENHUM outro convite está em voo — um redesenho no meio apagaria o "Apontando…" dos vizinhos e reabriria os botões.
// `opt.gateOk` = a trava do planejamento já foi conferida (confirmar todos: um aviso por DIA, antes) · `opt.lote` = quem chamou
// redesenha no fim. Devolve true (feito) · false (falhou) · null (a pessoa desistiu na trava).
let _cvVoo=0, _cvRedes=false, _cvLote=false;
function cvRedesenha(){ _cvRedes=false; if(estado.vista==='apontar') renderApontar(); else if(estado.vista==='inbox'&&typeof renderInbox==='function') renderInbox(); }
async function respondeConvite(btn, recusa, opt){
  opt=opt||{};
  const row=btn.closest('.cv-row'); if(!row) return null;
  const cid=btn.getAttribute(recusa?'data-cv-rec':'data-cv-conf');
  // 🤖 qualquer resposta manual para a contagem do ?cvc= ANTES de enviar (senão o fim dela dispararia um 2º pedido para o mesmo convite)
  if(!opt.doLink&&typeof cvLinkParar==='function') cvLinkParar(false);
  const voo=(estado.apontar.cvEmVoo=estado.apontar.cvEmVoo||new Set());
  if(voo.has(cid)) return null;   // já há um pedido em voo para este convite
  voo.add(cid);
  try{ return await respondeConviteImpl(btn,recusa,opt,row,cid); }
  finally{ voo.delete(cid); }
}
async function respondeConviteImpl(btn, recusa, opt, row, cid){
  const id=idApontar(); if(!id){ abreIdentidade(); return null; }
  const fb=row.querySelector('.ap-fb'); fb.hidden=false; fb.className='ap-fb';
  if(!recusa&&!opt.gateOk){ const cv=(estado.apontar.convites||[]).find(c=>c.id===cid);
    if(cv&&cv.inicio&&!(await planGate(cv.inicio))){ fb.hidden=true; return null; } }   // 🚧 dia sem planejamento: avisa ou bloqueia (cfg.planGate — porta única no 04)
  [...row.querySelectorAll('button')].forEach(b=>{ b.disabled=true; });
  fb.textContent=recusa?'Recusando…':'Apontando…';
  _cvVoo++; let resultado=false;
  try{
    const corpo=recusa?{recusarConvite:cid}:{confirmarConvite:cid};
    const j=await fetch('/api/apontar',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...corpo,email:id.email,token:id.token})}).then(r=>r.json());
    if(j.ok&&j.ja&&j.status==='recusado'&&!recusa){   // 🚫 o convite foi cancelado (a reunião não aconteceu) enquanto a lista estava aberta: nada foi lançado
      resultado=true;
      row.classList.add('feito'); fb.classList.add('ok'); fb.textContent='Convite cancelado — a reunião não aconteceu.';
      estado.apontar.convites=(estado.apontar.convites||[]).filter(c=>c.id!==cid);
      pintaBadgeConvites(estado.apontar.convites.length); pintaBadgeInbox();
      if(!opt.lote) toast('Convite cancelado — a reunião não aconteceu.','warn');
      _cvRedes=true;
    } else if(j.ok){
      resultado=true;
      row.classList.add('feito');
      fb.classList.add('ok');
      fb.textContent=recusa?'Convite recusado.':`✓ ${fmtH(j.segundos||0)} apontadas em ${j.issue||''} (${fmtBR(j.inicio||'')}).`;
      estado.apontar.convites=(estado.apontar.convites||[]).filter(c=>c.id!==cid);
      pintaBadgeConvites(estado.apontar.convites.length); pintaBadgeInbox();
      if(!recusa && j.inicio && j.segundos){ registraExtraDia(j.inicio, j.segundos, j.issue); atualizaPainelHoras(); }
      // ✅ JI-153: o ticket da reunião ainda em "📆 Reunião Agendada" (convite antigo, ou o organizador não conseguiu) sai
      // para Feito com o token de quem confirma; em qualquer outro status o agConcluiReuniao (03) não mexe — e falha é silenciosa aqui.
      if(!recusa && j.issue){ agConcluiReuniao(j.issue, id).then(c=>{ if(c&&c.feito){ salvaCfg(); toast(`✓ ${j.issue} → ${c.para}`,'ok'); } }).catch(()=>{}); }
      invalidaCacheDados();   // painéis recarregam dados frescos na próxima navegação
      if(!recusa&&!opt.lote) toast(`✓ ${fmtH(j.segundos||0)} apontadas em ${j.issue||''} (${fmtBR(j.inicio||'')}).`,'ok');   // a linha some na hora: o aviso fica no toast
      _cvRedes=true;
    } else { fb.classList.add('err'); fb.textContent=j.erro||'Falha ao confirmar.';
      [...row.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e);
    [...row.querySelectorAll('button')].forEach(b=>{ b.disabled=false; }); }
  finally{ _cvVoo--; if(_cvVoo<=0&&_cvRedes&&!_cvLote) cvRedesenha(); }
  return resultado;
}

// 🤖 Botão "✓ Confirmar agora" do cartão do bot do Teams (R308): /?v=inbox&cvc=<id do convite> (o parâmetro é lido e retirado da URL no 29).
// O bot NUNCA lança nada: quem lança é este painel, com o token da pessoa e a 🚧 trava do planejamento (respondeConvite). O convite é achado
// pelo id, destacado (.cv-alvo) e — só se foi pedido PELO BOT há ≤ 30 min — o painel avisa "⏱ Lançando… em 3…" no topo do Inbox, com
// "Não lançar agora"; terminada a contagem, e só com a aba visível, chama o mesmo respondeConvite do ✓ Apontar. Qualquer outro convite só é
// destacado. Uma vez por abertura (`cvLink.feito`).
const CV_LINK_AUTO_MS=30*60*1000, CV_LINK_CONTA_S=3;
let _cvLinkTimer=null;
function cvLinkHora(iso){ const d=new Date(iso); if(isNaN(d)) return ''; try{ return new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}).format(d); }catch(e){ return ''; } }
function cvLinkTexto(L){
  const c=(estado.apontar.convites||[]).find(x=>x.id===L.alvo); if(!c) return '';
  const quando=cvLinkHora(c.criadoEm);
  const pedido=quando?` (pedido seu no Teams às ${quando})`:' (pedido seu no Teams)';
  const resta=document.visibilityState==='visible'?` em ${L.resta}…`:' — volte a esta aba para lançar.';
  return `⏱ Lançando ${fmtH(c.segundos)} em ${c.issue} — ${fmtBR(c.inicio)}${/^\d{2}:\d{2}$/.test(c.hora||'')?` às ${c.hora}`:''}${pedido}${resta}`;
}
function cvLinkPinta(){
  const L=estado.apontar.cvLink; const cont=document.getElementById('conteudo'); if(!L||!cont) return;
  cont.querySelectorAll('.cv-row.cv-alvo').forEach(r=>{ if(r.getAttribute('data-cv-id')!==L.alvo) r.classList.remove('cv-alvo'); });
  if(L.alvo){ const row=[...cont.querySelectorAll('.cv-row')].find(r=>r.getAttribute('data-cv-id')===L.alvo); if(row) row.classList.add('cv-alvo'); }
  let av=document.getElementById('cv-link-aviso');
  if(L.fase==='contando'){
    if(!av){ av=document.createElement('div'); av.id='cv-link-aviso'; av.className='aviso cv-link-aviso'; av.setAttribute('role','status'); av.setAttribute('aria-live','polite');
      const tx=document.createElement('span'); tx.className='cv-link-tx';
      const b=document.createElement('button'); b.type='button'; b.className='btn'; b.setAttribute('data-cv-link-parar',''); b.textContent='Não lançar agora';
      av.append(tx,b); cont.prepend(av); }
    av.querySelector('.cv-link-tx').textContent=cvLinkTexto(L);
  } else if(av) av.remove();
}
function cvLinkParaTimer(){ if(_cvLinkTimer){ clearInterval(_cvLinkTimer); _cvLinkTimer=null; } }
function cvLinkParar(avisa){
  const L=estado.apontar.cvLink; cvLinkParaTimer(); if(!L||L.fase!=='contando') return;
  L.fase=''; cvLinkPinta(); if(avisa) toast('Parei. Confira e toque em ✓ Apontar.','warn');
}
async function cvLinkLanca(){
  const L=estado.apontar.cvLink; cvLinkParaTimer(); if(!L||L.fase!=='contando') return;
  L.fase='lancando'; cvLinkPinta();
  const row=[...document.querySelectorAll('.cv-row')].find(r=>r.getAttribute('data-cv-id')===L.alvo);
  const btn=row&&row.querySelector('[data-cv-conf]');
  const pendente=(estado.apontar.convites||[]).some(x=>x.id===L.alvo);
  const voo=estado.apontar.cvEmVoo;
  if(!btn||btn.disabled||!pendente||(voo&&voo.has(L.alvo))||estado.vista!=='inbox'){ L.fase=''; cvLinkPinta(); return; }
  const r=await respondeConvite(btn,false,{doLink:true});
  L.fase='';
  if(r===true) L.alvo=''; else toast('Não lancei agora — confira e toque em ✓ Apontar.','warn');   // null = a trava do planejamento/identidade barrou; false = erro (a linha diz qual)
  cvLinkPinta();
}
function cvLinkTick(){
  const L=estado.apontar.cvLink;
  if(!L||L.fase!=='contando'){ cvLinkParaTimer(); return; }
  if(estado.vista!=='inbox'){ cvLinkParar(false); return; }   // saiu do Inbox: nada é lançado sozinho
  if(document.visibilityState!=='visible'){ cvLinkPinta(); return; }   // aba escondida: a contagem espera
  L.resta-=1;
  if(L.resta<=0) cvLinkLanca(); else cvLinkPinta();
}
function cvLinkTenta(){
  const L=estado.apontar.cvLink; if(!L) return;
  if(L.feito){ cvLinkPinta(); return; }   // redesenho do Inbox no meio da contagem: refaz o destaque e o aviso
  if(estado.vista!=='inbox'){ vaiPara('inbox'); return; }   // o renderInbox chama de novo
  const id=idApontar();
  if(!id||!id.accountId){
    if(!L.pediuId){ L.pediuId=true; abreIdentidade('confirmar o que você pediu no Teams',{ depois:()=>{ L.pediuId=false; render(); } }); }
    return;
  }
  const ib=estado.inbox; if(!ib||!ib.carregou) return;
  if(ib.convErro){   // a leitura dos convites falhou: não dá para dizer que o pedido "já foi confirmado" — mantém o link para a próxima leitura
    L.feito=false; if(!L.avisouErro){ L.avisouErro=true; toast('Não consegui ler os seus convites agora — tente de novo.','warn'); } return; }
  L.feito=true;
  const c=(estado.apontar.convites||[]).find(x=>x.id===L.id);
  if(!c){ toast('Esse pedido já foi confirmado, recusado ou expirou.','warn'); return; }
  L.alvo=c.id;
  const recente=c.origem==='bot'&&(Date.now()-Date.parse(c.criadoEm))<=CV_LINK_AUTO_MS;
  if(recente){ L.fase='contando'; L.resta=CV_LINK_CONTA_S; cvLinkPinta(); _cvLinkTimer=setInterval(cvLinkTick,1000); }
  else { cvLinkPinta(); toast('Confira e toque em ✓ Apontar.','info'); }
  const row=[...document.querySelectorAll('.cv-row')].find(r=>r.getAttribute('data-cv-id')===c.id);
  if(row&&row.scrollIntoView) row.scrollIntoView({block:'center'});
}
document.addEventListener('click',(e)=>{ const b=e.target&&e.target.closest&&e.target.closest('[data-cv-link-parar]'); if(b) cvLinkParar(true); });

// Confirma todos os convites pendentes: 3 por vez (⚡ era um a um), com a trava do planejamento conferida ANTES, uma vez por
// DIA distinto (um aviso por dia, não um por convite — o aviso é uma sobreposição só). Um convite que falha não derruba os outros.
async function confirmaTodosConvites(btn){
  if(typeof cvLinkParar==='function') cvLinkParar(false);
  btn.disabled=true;
  const botoes=[...document.querySelectorAll('[data-cv-conf]')].filter(b=>!b.disabled);
  const porId=new Map((estado.apontar.convites||[]).map(c=>[c.id,c]));
  const diaDe=(b)=>((porId.get(b.getAttribute('data-cv-conf'))||{}).inicio)||'';
  const barrados=new Set();
  for(const d of [...new Set(botoes.map(diaDe).filter(Boolean))].sort()){ if(!(await planGate(d))) barrados.add(d); }
  const fila=botoes.filter(b=>!barrados.has(diaDe(b)));
  if(!fila.length){ btn.disabled=false; return; }
  _cvLote=true; let feitos=0, falhas=0, i=0;
  const trabalhador=async()=>{ while(i<fila.length){ const b=fila[i++]; const r=await respondeConvite(b,false,{gateOk:true,lote:true}); if(r===true) feitos++; else if(r===false) falhas++; } };
  try{ await Promise.all([trabalhador(),trabalhador(),trabalhador()]); }
  finally{ _cvLote=false; }
  if(feitos) toast(`✓ ${feitos} convite(s) confirmado(s).`,'ok');
  if(falhas) toast(`⚠ ${falhas} convite(s) não foram confirmados — veja o motivo na linha e tente de novo.`,'warn');
  if(_cvRedes&&_cvVoo<=0) cvRedesenha();
  if(!falhas&&barrados.size===0) return;
  btn.disabled=false;   // sobrou convite (falha ou dia barrado): o botão volta
}

// Times salvos (presets de pessoas) — só neste navegador, de quem organiza.
const RG_TIMES_KEY='dexterity_rg_times_v1', RG_SEL_KEY='dexterity_rg_sel_v1';
function rgTimes(){ try{ const t=JSON.parse(localStorage.getItem(RG_TIMES_KEY)); if(t&&typeof t==='object') return t; }catch(e){} return {}; }
function rgSalvaTimes(t){ try{ localStorage.setItem(RG_TIMES_KEY, JSON.stringify(t)); }catch(e){} }
function rgSelecionados(){ return [...document.querySelectorAll('#rg-pessoas input[data-rg-p]:checked')].map(c=>c.getAttribute('data-rg-p')); }
function rgAplicaSelecao(ids){ const set=new Set(ids||[]);
  document.querySelectorAll('#rg-pessoas input[data-rg-p]').forEach(c=>{ c.checked=set.has(c.getAttribute('data-rg-p')); });
  rgSincroniza(); }
// 👥 Tempo de CADA pessoa (GitHub #267): ao lado de cada nome marcado há um campo `[data-rg-t]` que nasce com o "Tempo da reunião" e o
// acompanha enquanto a pessoa não o editar (`data-rg-auto="1"`). Só o `rgSincroniza` acerta campos e resumo — todo caminho que marca,
// desmarca ou troca o tempo da reunião chama por ele. O tempo NÃO é lembrado (times salvos e a última seleção guardam só as pessoas).
function rgLinhaHTML(a,p,marcado,euAcc){
  const nome=(p&&p.nome)||a;
  return `<div class="rg-linha" data-rg-linha="${escA(a)}" data-rg-nome="${escA(nome)}"><label class="check"><input type="checkbox" data-rg-p="${escA(a)}" ${marcado?'checked':''}> ${esc(nome)}${a===euAcc?' <span class="muted small">(você)</span>':''}</label>`
    +`<input type="text" class="rg-t" data-rg-t="${escA(a)}" data-rg-auto="1" autocomplete="off" maxlength="8" placeholder="—" aria-label="${escA('Tempo de '+nome)}" disabled></div>`;
}
function rgListaHTML(pessoas,marcar,euAcc){ return pessoas.map(([a,p])=>rgLinhaHTML(a,p,marcar.has(a),euAcc)).join(''); }
function rgTempoReuniao(){ const i=document.getElementById('rg-tempo'); const s=i?parseTempo(i.value):null; return (s!=null&&s>=60&&s<=24*3600)?s:null; }
function rgSincroniza(){
  const ger=document.getElementById('rg-tempo'); const txtGeral=ger?String(ger.value||'').trim():''; const segG=rgTempoReuniao();
  let n=0, soma=0, dif=0, ruim=0;
  document.querySelectorAll('#rg-pessoas .rg-linha').forEach(l=>{
    const cb=l.querySelector('input[data-rg-p]'), t=l.querySelector('input[data-rg-t]'); if(!cb||!t) return;
    if(!cb.checked){ t.disabled=true; t.value=''; t.setAttribute('data-rg-auto','1'); t.classList.remove('err'); t.removeAttribute('aria-invalid'); return; }
    t.disabled=false;
    if(segG==null&&t.getAttribute('data-rg-auto')!=='0'){ n++; t.classList.remove('err'); t.removeAttribute('aria-invalid'); return; }   // sem tempo da reunião válido: o automático fica como estava e ninguém é acusado
    if(t.getAttribute('data-rg-auto')!=='0') t.value=txtGeral;
    const txt=String(t.value||'').trim(); const s=txt===''?segG:parseTempo(txt);
    const bom=s!=null&&s>=60&&s<=24*3600;
    t.classList.toggle('err',!bom); if(bom) t.removeAttribute('aria-invalid'); else t.setAttribute('aria-invalid','true');
    n++; if(bom){ soma+=s; if(segG!=null&&s!==segG) dif++; } else ruim++;
  });
  const r=document.getElementById('rg-resumo');
  if(r&&segG==null&&n) r.textContent='Informe o tempo da reunião.';
  else if(r) r.textContent=n?`${n} pessoa${n>1?'s':''} · ${fmtH(soma)} no total${dif?` · ${dif} com tempo diferente da reunião`:''}${ruim?` · ⚠ ${ruim} com tempo inválido`:''}`:'Nenhuma pessoa marcada.';
  const ig=document.getElementById('rg-igualar'); if(ig) ig.hidden=segG==null||!(dif||ruim);
}
// Tempo de cada pessoa marcada: campo vazio = o tempo da reunião; inválido (0, texto, > 24 h) devolve `erro` com o NOME e nada é enviado.
function rgColetaTempos(){
  const segG=rgTempoReuniao(); const itens=[]; let erro=null;
  document.querySelectorAll('#rg-pessoas .rg-linha').forEach(l=>{
    const cb=l.querySelector('input[data-rg-p]'), t=l.querySelector('input[data-rg-t]'); if(!cb||!cb.checked) return;
    const a=cb.getAttribute('data-rg-p'); const nome=l.getAttribute('data-rg-nome')||a;
    const txt=t?String(t.value||'').trim():''; const s=txt===''?segG:parseTempo(txt);
    if(s==null||s<60||s>24*3600){ if(!erro) erro={a,nome}; return; }
    itens.push({a,nome,seg:s});
  });
  return {itens,erro};
}
function rgRenderTimes(){
  const cont=document.getElementById('rg-times'); if(!cont) return;
  const times=rgTimes(); const nomes=Object.keys(times).sort((a,b)=>a.localeCompare(b,'pt'));
  cont.innerHTML = nomes.length
    ? nomes.map(n=>`<span style="display:inline-flex;align-items:center;gap:2px">
        <button class="chip" data-rg-time="${escA(n)}" data-tip="Selecionar as ${times[n].length} pessoa(s) deste time">${esc(n)} (${times[n].length})</button>
        <button class="chip" data-rg-time-del="${escA(n)}" data-tip="Excluir este time salvo">×</button></span>`).join('')
    : '<span class="muted small">Nenhum time salvo ainda — selecione as pessoas e salve com um nome para reusar.</span>';
}

// Modal "apontar reunião para várias pessoas" (preKey opcional = ticket pré-escolhido).
function abreReuniaoGrupo(preKey){
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const hoje=hojeSP();
  let ultima=[]; try{ ultima=JSON.parse(localStorage.getItem(RG_SEL_KEY))||[]; }catch(e){}
  // Você nasce SEMPRE marcado (2026-11-24): a última seleção guardada podia não ter você — e o texto do modal diz
  // "você aponta o seu na hora". Quem não quer as próprias horas desmarca o próprio nome (e o resultado diz isso).
  const marcar=new Set(ultima.length?ultima:[]); marcar.add(id.accountId);
  const pessoas=Object.entries(estado.usuarios||{})
    .filter(([a,p])=>!RE_EXCLUIR.test(p.nome||''))
    .sort((x,y)=>(x[1].nome||'').localeCompare(y[1].nome||'','pt'));
  const lista = pessoas.length ? rgListaHTML(pessoas,marcar,id.accountId) : '<span class="muted small">Carregando pessoas…</span>';
  abreModal(`
    <h2>👥 Apontar reunião para várias pessoas</h2>
    <div class="muted small">Você aponta o seu na hora; os demais recebem um <strong>convite</strong> e confirmam com
      <strong>1 clique</strong> na aba ⏱ Apontar — o worklog de cada um sai <strong>no usuário da própria pessoa</strong>.</div>
    <div class="mt-form" style="margin-top:14px">
      <div class="campo"><label>Ticket da reunião</label>
        <input type="text" id="rg-issue" value="${escA(preKey||'')}" placeholder="RDF-123" style="width:130px;text-transform:uppercase"></div>
      <div class="campo"><label for="rg-tempo">Tempo da reunião</label>
        <input type="text" id="rg-tempo" value="1h" placeholder="1h30" style="width:84px;text-align:center"></div>
      <div class="campo"><label>Atalhos</label><div class="ap-chips">${
        ['30m','1h','1h30','2h'].map(c=>`<button class="chip" data-rg-chip="${c}">${c}</button>`).join('')}</div></div>
      <div class="campo"><label>Dia da reunião</label>
        <input type="date" id="rg-data" value="${escA(hoje)}" max="${escA(hoje)}"></div>
    </div>
    <div class="campo" style="margin-top:10px"><label>Comentário (opcional, vai no worklog de todos)</label>
      <input type="text" id="rg-coment" placeholder="ex.: Reunião semanal de status" style="width:100%;box-sizing:border-box"></div>
    <div style="margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <strong style="font-size:13px">Quem participou</strong>
      <button class="chip" id="rg-todos">marcar todos</button>
      <button class="chip" id="rg-nenhum">desmarcar todos</button>
      <span class="spacer"></span>
      <span id="rg-times" style="display:inline-flex;gap:6px;flex-wrap:wrap"></span>
    </div>
    <div class="muted small" style="margin-top:6px">Cada nome marcado tem o <strong>seu tempo</strong> ao lado: nasce igual ao da reunião; mude só de quem ficou menos (ex.: 1h30 · 1h · 30m). Para tirar alguém, desmarque.</div>
    <div class="rg-pessoas" id="rg-pessoas">${lista}</div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap">
      <span id="rg-resumo" class="muted small" aria-live="polite"></span>
      <button class="chip" id="rg-igualar" hidden data-tip="Todos os marcados voltam ao tempo da reunião">↺ igualar todos ao tempo da reunião</button>
    </div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap">
      <input type="text" id="rg-time-nome" placeholder="nome do time (ex.: Sustentação)" style="width:200px">
      <button class="chip" id="rg-time-salvar" data-tip="Salva a seleção atual como um time para reusar">💾 Salvar seleção como time</button>
    </div>
    <div style="margin-top:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <button class="btn primario" id="rg-enviar">Apontar / convidar →</button>
      <label class="check" style="padding-bottom:0" data-tip="Com TEAMS_DM_WEBHOOK_URL configurada na Vercel, cada convidado recebe uma mensagem individual (chat privado); sem ela, o aviso vai ao canal"><input type="checkbox" id="rg-teams" checked> avisar no Teams</label>
    </div>
    <div class="ap-fb" id="rg-fb" hidden></div>
  `);
  rgRenderTimes(); rgSincroniza();
  // Elenco ainda não carregado (ex.: entrou direto na aba Apontar): busca agora.
  if(!pessoas.length){
    usuariosP().then(j=>{
      estado.usuarios=Object.assign({}, j.pessoas||{}, estado.usuarios||{});
      const cont=document.getElementById('rg-pessoas'); if(!cont) return;
      cont.innerHTML=rgListaHTML(Object.entries(estado.usuarios).filter(([a,p])=>!RE_EXCLUIR.test(p.nome||''))
        .sort((x,y)=>(x[1].nome||'').localeCompare(y[1].nome||'','pt')),marcar,id.accountId);
      rgSincroniza();
    }).catch(()=>{});
  }
}

// Envia o convite do grupo (e o apontamento do organizador, se ele se marcou). Cada pessoa leva o SEU tempo (`pessoas[].segundos`);
// o `segundos` geral é o tempo da reunião e o fallback do servidor.
async function enviaReuniaoGrupo(){
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const btn=document.getElementById('rg-enviar'); if(!btn||btn.disabled) return;   // duplo clique / Enter durante a espera do plano
  const issue=(document.getElementById('rg-issue').value||'').trim().toUpperCase();
  const seg=parseTempo(document.getElementById('rg-tempo').value);
  const inicio=document.getElementById('rg-data').value||hojeSP();
  const comentario=(document.getElementById('rg-coment').value||'').trim();
  const avisarTeams=!!(document.getElementById('rg-teams')||{}).checked;
  const ids=rgSelecionados();
  const fb=document.getElementById('rg-fb'); fb.hidden=false; fb.className='ap-fb';
  if(!/^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(issue)){ fb.classList.add('err'); fb.textContent='Informe o ticket (ex.: RDF-123).'; return; }
  if(seg==null||seg<60||seg>24*3600){ fb.classList.add('err'); fb.textContent='Tempo da reunião inválido — use 1h30, 2h, 45m ou 1,5.'; return; }
  if(!ids.length){ fb.classList.add('err'); fb.textContent='Selecione pelo menos uma pessoa.'; return; }
  const col=rgColetaTempos();
  if(col.erro){
    fb.classList.add('err'); fb.textContent=`Tempo inválido para ${col.erro.nome} — use 1h30, 45m ou 1,5 (para tirar alguém, desmarque).`;
    const campo=document.querySelector(`#rg-pessoas input[data-rg-t="${CSS.escape(col.erro.a)}"]`); if(campo) campo.focus();
    return;
  }
  btn.disabled=true;   // ANTES de qualquer await: o planGate pode demorar e um segundo envio mandaria dois pedidos
  try{ localStorage.setItem(RG_SEL_KEY, JSON.stringify(ids)); }catch(e){}
  if(ids.includes(id.accountId)&&!(await planGate(inicio))){ fb.hidden=true; btn.disabled=false; return; }   // 🚧 dia sem planejamento: avisa ou bloqueia (cfg.planGate — porta única no 04)
  // email = para o aviso INDIVIDUAL no Teams (chat privado); o servidor completa
  // pelo cadastro do Jira se faltar aqui.
  const pessoas=col.itens.map(x=>{ const u=pessoasUnidas()[x.a]||estado.usuarios[x.a]||{};
    return { accountId:x.a, nome:u.nome||x.nome||x.a, email:(u.email||'').toLowerCase(), segundos:x.seg }; });
  const diferem=col.itens.some(x=>x.seg!==seg);
  const meu=col.itens.find(x=>x.a===id.accountId);
  fb.textContent='Enviando…';
  // Falha CERTA × incerta (mesmo critério do 📝 da Agenda): fetch rejeitado = nada saiu; resposta sem JSON legível ou 5xx = incerto
  // (o servidor pode já ter criado convites e o meu worklog) — o botão segue desligado e a pessoa confere antes de reenviar.
  let resp=null;
  try{
    resp=await fetch('/api/apontar',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({convidar:true,issue,segundos:seg,inicio,comentario,pessoas,avisarTeams,
        email:id.email,token:id.token})});
  }catch(e){ fb.classList.add('err'); fb.textContent='Erro de rede: '+(e.message||e); btn.disabled=false; return; }
  let j=null; try{ j=await resp.json(); }catch(e){ j=null; }
  if(!j||typeof j!=='object'||(!j.ok&&resp.status>=500)){
    fb.classList.add('err'); fb.textContent='Não sei se os convites saíram — confira no ⏱ Apontar/Jira antes de reenviar.'; return;
  }
  try{
    if(j.ok){
      const antigo=!j.porPessoa;   // servidor anterior à entrega: ignora o tempo de cada um e usa o da reunião para todos
      const segMeu=(j.proprio&&j.proprio.segundos)||(antigo?seg:(meu&&meu.seg))||seg;
      const partes=[];
      if(antigo&&diferem) partes.push(`⚠ o servidor ainda não foi atualizado: todos receberam o tempo da reunião (${fmtH(seg)}) — ajuste no Jira quem ficou diferente`);
      if(j.proprio) partes.push(j.proprio.ok?`seu apontamento foi registrado (${fmtH(segMeu)})`:`⚠ o SEU apontamento NÃO saiu (${j.proprio.erro||'o Jira recusou'}) — lance pelo ⏱ Apontar`);
      else partes.push('ℹ as SUAS horas não foram lançadas (o seu nome estava desmarcado)');
      if(j.diretos) partes.push(`${j.diretos} apontado(s) direto via Clockwork`);
      if(j.pendentes) partes.push(`${j.pendentes} convite(s) aguardando confirmação`);
      // Aviso no Teams: individual (chat privado) quando configurado; senão, canal.
      if(avisarTeams && j.pendentes){
        if(j.teamsInfo){ const ti=j.teamsInfo;
          if(ti.enviados) partes.push(`✉️ ${ti.enviados} aviso(s) individual(is) no Teams`);
          if(ti.semEmail&&ti.semEmail.length) partes.push(`⚠ sem e-mail no Jira: ${ti.semEmail.join(', ')}`);
          if(ti.falhas&&ti.falhas.length) partes.push(`⚠ falha em ${ti.falhas.length} aviso(s)`);
          if(!ti.enviados) partes.push(ti.fallbackCanal==='enviado'?'aviso enviado ao canal (fallback)':'⚠ nenhum aviso saiu');
        }
        else if(j.teams==='enviado') partes.push('avisado no canal do Teams');
        else if(j.teams==='nao-configurado') partes.push('⚠ Teams não configurado (defina TEAMS_WEBHOOK_URL)');
        else if(j.teams && /^erro/i.test(j.teams)) partes.push('⚠ falha ao avisar no Teams');
      }
      const lista=diferem&&!antigo
        ? `<br><span class="muted small">Tempos: ${esc(col.itens.slice(0,8).map(x=>`${x.nome.split(' ')[0]} ${fmtH(x.seg)}`).join(' · '))}${col.itens.length>8?esc(` · +${col.itens.length-8}`):''}</span>` : '';
      fb.classList.add('ok');
      fb.innerHTML=`✓ <strong>${esc(j.issue)}</strong>: ${esc(partes.join(' · ')||'nada a fazer')}.${lista}
        ${j.pendentes?'<br><span class="muted small">Os convidados veem o convite no topo da aba ⏱ Apontar (precisam estar identificados com o token do Jira) e confirmam com 1 clique.</span>':''}`;
      logAcao({ acao:'apontar-grupo', t:j.issue, para:col.itens.map(x=>`${x.nome.split(' ')[0]} ${fmtH(antigo?seg:x.seg)}`).join(', ').slice(0,120), motivo:`${fmtBR(inicio)} · ${col.itens.length} pessoa(s)`, ok:true }, false);
      invalidaCacheDados();
      // Atualiza o total do ticket na lista (otimista), como no apontamento individual — com o MEU tempo, não o da reunião.
      if(j.proprio&&j.proprio.ok){
        const dados=estado.apontar.porData[chaveVenc()];
        const t=dados&&dados.tickets&&dados.tickets.find(x=>x.k===j.issue); if(t) t.seg=(t.seg||0)+segMeu;
        registraExtraDia(inicio, segMeu, j.issue); atualizaPainelHoras();
      }
      // Só fecha sozinho quando as SUAS horas saíram; sem elas o aviso fica na tela até você fechar.
      if(j.proprio&&j.proprio.ok&&!(antigo&&diferem)) setTimeout(()=>{ fechaModal(); if(estado.vista==='apontar') renderApontar(); }, j.teams==='nao-configurado'?4200:2600);
      else if(estado.vista==='apontar') renderApontar();   // o botão segue desabilitado: os convites JÁ saíram — reenviar duplicaria
    } else { fb.classList.add('err'); fb.textContent=j.erro||'Falha ao enviar os convites.'; btn.disabled=false;
      if(j.pessoa){ const campo=document.querySelector(`#rg-pessoas input[data-rg-t="${CSS.escape(j.pessoa)}"]`); if(campo) campo.focus(); } }
  }catch(e){ fb.classList.add('err'); fb.textContent='Não consegui mostrar o resultado ('+(e.message||e)+') — confira no ⏱ Apontar/Jira antes de reenviar.'; if(!j.ok) btn.disabled=false; }
}

// ---- Listeners delegados desta tela (#conteudo / #modal-body / document) ----
// ---- Tela Apontar: cliques (chips, KPIs-filtro, identidade, enviar) ----
document.getElementById('conteudo').addEventListener('click', (e)=>{
  // Filtro de exibição: serve para os chips E para os cards de KPI do topo.
  const fl=e.target.closest && e.target.closest('[data-ap-fil]');
  if(fl){ escondeTip(); const v=fl.getAttribute('data-ap-fil'); estado.apontar.fil=v;
    if(v==='semvenc' && !estado.apontar.semVenc) estado.apontar.semVenc=true;   // precisa carregar os sem-data
    renderApontar(); estadoParaURL(); return; }
  const t=e.target.closest('button'); if(!t) return;
  if(t.hasAttribute('data-ap-ate')){ estado.apontar.ate=t.getAttribute('data-ap-ate'); renderApontar(); estadoParaURL(); }
  else if(t.hasAttribute('data-ap-chip')){ const row=t.closest('.ap-row');
    const inp=row&&row.querySelector('.ap-tempo'); if(inp){ inp.value=t.getAttribute('data-ap-chip'); inp.focus(); } }
  else if(t.hasAttribute('data-ap-key')){ fazApontamento(t); }
  else if(t.hasAttribute('data-ap-st')){ escondeTip(); toggleTransicoes(t); }
  else if(t.hasAttribute('data-ap-trans')){ escondeTip(); executaTransicao(t); }
  else if(t.hasAttribute('data-ap-venc')){ escondeTip(); toggleReagendar(t); }
  else if(t.hasAttribute('data-ap-reag')){ escondeTip(); executaReagendar(t); }
  else if(t.hasAttribute('data-ap-resp')){ escondeTip(); toggleTransferir(t); }
  else if(t.hasAttribute('data-ap-resp-do')){ executaTransferir(t); }
  else if(t.hasAttribute('data-ap-coment')){ escondeTip(); toggleComentar(t); }
  else if(t.hasAttribute('data-ap-conv')){ escondeTip(); abreConvidarApontar(t.getAttribute('data-ap-conv')); }
  else if(t.id==='qk-criar'){ qkCria(); }
  else if(t.id==='qk-mic'){ qkMic(); }
  else if(t.id==='qk-siri'){ qkSiriModal(); }
  else if(t.hasAttribute('data-ap-coment-do')){ executaComentar(t); }
  // ---- ⏱ Meu timesheet (grade × calendário, navegação de semana, recolher projeto) ----
  else if(t.hasAttribute('data-mts-abre')){ const ab=t.getAttribute('data-mts-abre')==='1'; mtsGuardaEscolha(ab); escondeTip(); atualizaPainelHoras();
    const b=document.querySelector('#mh-card [data-mts-abre]'); if(b) b.focus(); }
  else if(t.hasAttribute('data-mts-modo')){ mtsEstado().mtsModo=t.getAttribute('data-mts-modo'); escondeTip(); atualizaPainelHoras(); }
  else if(t.hasAttribute('data-mts-nav')){ const ap=mtsEstado(); const n=+t.getAttribute('data-mts-nav');
    ap.mtsSem=n===0?mtsSegunda(hojeSP()):mtsSoma(ap.mtsSem, n*7); escondeTip();
    if(!apMeusLogsCobre(ap.mtsSem)){ const alvo=ap.mtsSem;   // semana anterior ao que já foi lido: alarga a janela e redesenha
      apGaranteMeusLogs(alvo).then(()=>{ if(estado.vista==='apontar'&&estado.apontar.mtsSem===alvo) atualizaPainelHoras(); }); }
    atualizaPainelHoras(); }
  else if(t.hasAttribute('data-mts-proj')){ const ap=mtsEstado(); const p=t.getAttribute('data-mts-proj');
    ap.mtsFech[p]=!ap.mtsFech[p]; escondeTip(); atualizaPainelHoras(); }
  else if(t.hasAttribute('data-ap-mover')){ escondeTip(); toggleReclass(t); }
  else if(t.hasAttribute('data-ap-mover-do')){ executaReclass(t); }
  else if(t.hasAttribute('data-ap-projtoggle')){ escondeTip(); const pk=t.getAttribute('data-ap-projtoggle');
    estado.apontar.recolhidos[pk]=!estado.apontar.recolhidos[pk]; renderApontar(); }
  else if(t.hasAttribute('data-ap-vis')){ estado.apontar.vis=t.getAttribute('data-ap-vis'); renderApontar(); estadoParaURL(); }
  else if(t.id==='ap-expandir'){ estado.apontar.recolhidos={}; renderApontar(); }
  else if(t.id==='ap-recolher'){ const r={};
    [...document.querySelectorAll('[data-ap-projtoggle]')].forEach(b=>{ r[b.getAttribute('data-ap-projtoggle')]=true; });
    estado.apontar.recolhidos=r; renderApontar(); }
  else if(t.getAttribute('data-ap-act')==='grupo'){ escondeTip(); abreReuniaoGrupo(''); }
  else if(t.getAttribute('data-ap-act')==='rateio'){ escondeTip(); vaiPara('rateio'); }
  else if(t.hasAttribute('data-ap-grupo')){ escondeTip(); abreReuniaoGrupo(t.getAttribute('data-ap-grupo')); }
  else if(t.hasAttribute('data-ap-vinc')){ escondeTip(); abreRvWizard(t.getAttribute('data-ap-vinc')); }
  else if(t.hasAttribute('data-cv-conf')){ respondeConvite(t,false); }
  else if(t.hasAttribute('data-cv-rec')){ escondeTip(); respondeConvite(t,true); }
  else if(t.id==='cv-todos'){ confirmaTodosConvites(t); }
  else if(t.getAttribute('data-ap-act')==='config-id'||t.getAttribute('data-ap-act')==='trocar-id'){ abreIdentidade(); }
  else if(t.id==='ap-refresh'){ t.disabled=true; t.textContent='Atualizando…';
    estado.apontar.recentes=null; estado.apontar.meusLogsSujo=true;   // recarrega também os recentes e as minhas horas por dia
    carregaVenc(estado.apontar.ate,true)
      .then(()=>{ if(estado.vista==='apontar') renderApontar(); })
      .catch(()=>{ t.disabled=false; t.textContent='Atualizar lista'; }); }
  else if(t.id==='ap-rec-toggle'){ estado.apontar.recFechado=!estado.apontar.recFechado; renderApontar(); }
});
// Fim da composição (acento confirmado): dispara o fluxo normal da busca.
document.getElementById('conteudo').addEventListener('compositionend',(e)=>{
  const id2=e.target&&e.target.id;
  if(id2==='ap-busca'||id2==='gx-busca'||id2==='rc-busca'){
    setTimeout(()=>{ if(e.target&&e.target.isConnected) e.target.dispatchEvent(new Event('input',{bubbles:true})); },0);
  }
});
// Busca da tela Apontar (mantém o foco ao re-renderizar).
document.getElementById('conteudo').addEventListener('input', (e)=>{
  if(e.target && e.target.id==='ap-busca'){
    buscaComposta(e,(v)=>{ estado.apontar.busca=v; },renderApontar,'ap-busca');
  }
});
// Enter no campo de tempo/comentário envia o apontamento da linha.
document.getElementById('conteudo').addEventListener('keydown', (e)=>{
  if(e.key!=='Enter'||!e.target.classList) return;
  if(e.target.classList.contains('ap-tempo')||e.target.classList.contains('ap-coment')){
    const row=e.target.closest('.ap-row'); const b=row&&row.querySelector('[data-ap-key]');
    if(b){ e.preventDefault(); fazApontamento(b); }
  }
});
// Escolher um dia na linha já lê as minhas horas daquele dia (o clique em Apontar não espera a leitura).
document.getElementById('conteudo').addEventListener('change', (e)=>{
  if(estado.vista!=='apontar') return; const t=e.target;
  if(t&&t.classList&&t.classList.contains('ap-data')&&t.value) apGaranteMeusLogs(t.value);
});
// 🔄 Voltou à aba (do Jira, de outra janela): a lista com mais de 1 min é relida por trás — ticket concluído lá fora sai sozinho.
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') apRevalida(AP_REVALIDA_VOLTA_MS); });

// 👥 Tempo por pessoa no modal "apontar reunião p/ várias pessoas": digitar num campo o torna manual; vazio ao sair volta ao tempo da reunião;
// marcar/desmarcar e o tempo da reunião (campo ou chip) fazem os campos automáticos acompanharem. Delegado no document (o modal é recriado).
document.addEventListener('input', (e)=>{
  const t=e.target; if(!t||!t.closest) return;
  if(t.matches&&t.matches('#rg-pessoas input[data-rg-t]')){ t.setAttribute('data-rg-auto','0'); rgSincroniza(); }
  else if(t.id==='rg-tempo') rgSincroniza();
});
document.addEventListener('change', (e)=>{
  const t=e.target; if(t&&t.matches&&t.matches('#rg-pessoas input[data-rg-p]')) rgSincroniza();
});
document.addEventListener('focusout', (e)=>{
  const t=e.target; if(!t||!t.matches||!t.matches('#rg-pessoas input[data-rg-t]')) return;
  if(String(t.value||'').trim()===''){ t.setAttribute('data-rg-auto','1'); rgSincroniza(); }
});
// Enter num campo de tempo não envia o convite: confirma o campo e leva o foco ao próximo campo de tempo habilitado (ou ao botão, se for o último).
document.addEventListener('keydown', (e)=>{
  if(e.key==='Enter'&&e.target&&e.target.matches&&e.target.matches('#rg-pessoas input[data-rg-t]')){
    e.preventDefault();
    const campos=[...document.querySelectorAll('#rg-pessoas input[data-rg-t]:not([disabled])')]; const i=campos.indexOf(e.target);
    const prox=i>=0&&campos[i+1]; const bt=document.getElementById('rg-enviar');
    if(prox) prox.focus(); else if(bt) bt.focus(); else e.target.blur();
  }
});
