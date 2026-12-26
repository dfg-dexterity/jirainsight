// Jira Insights · 20f · 🧭 MEUS PROJETOS — o cockpit do gerente (R262, 2026-12-07, a pedido do usuário: "como meu gerente pode acompanhar os
// projetos de forma mais eficiente"; plano em docs/acompanhamento-gerente-2026-11-22.md). UMA linha por projeto, a mais urgente primeiro:
// semáforo escolhido e sugerido, há quantos dias úteis o 📋 status report não é atualizado, vencidos, parados, bloqueios, horas da semana
// e consumo do vendido. Cada número abre a tela já no projeto. Só LÊ — nada é gravado, nada vai para a cfg, sem R$.
// Fontes (cada uma independente; a tela desenha com o que já chegou — dado faltando NUNCA vira 0: "…" carregando, "?" com o motivo):
//   srs    GET /api/config?srs=1                 as situações de todos os projetos (linhas sr_<KEY>), numa leitura só (T5)
//   an     GET /api/vencimentos?analytics=1      os tickets abertos (a MESMA URL da 🧭 Pendências, divide o cache do servidor)
//   bq     bqGarante() (20d)                     os bloqueios abertos do time
//   horas  srhCarrega(semana) + srhCalc (20e)    planejado × apontado da semana padrão (régua mpSitDe)
//   foto   GET /api/config?semanal=1&n=1         foto de sexta: consumo do vendido e Δ de vencidos/parados (recorte por papel no servidor)
// FUNÇÕES PURAS (testadas em node + vm, sem DOM): ckpLinhas (fonte ÚNICA das linhas), ckpUrgencia + CKP_PESOS (a tabela ÚNICA de urgência,
// como a AX_PRIO da Início), ckpSaudeSug (aproximação da regra do 📋, dita no data-tip), ckpResumo, ckpTexto. Linha nova da tabela de pesos =
// um motivo novo em ckpUrgencia; tela nova que mostre urgência de projeto reusa estas funções, nunca refaz a conta.
// Escopo: 🙋 Os que gerencio (cfg.projGerentes) ou 👥 Todos (qualquer pessoa identificada — lente, não permissão; sem R$). URL: cke=t, ckc, ckg, cko.
const CKP_PESOS={ bqVenc:100, saudeVermelha:90, bqCrit:80, vencidos:60, srNunca:55, srVelho:50, saudeAmarela:40, divergente:35, parados:30, horasRuim:25, consumoAlto:20, horasMedio:10 };
const CKP_TETO={ vencidos:20, srVelho:25, parados:15 };      // acréscimos máximos por quantidade (vencidos +2 por ticket, parados +1, status report +5 por dia)
const CKP_SR_VELHO_DU=5, CKP_CONSUMO_ALTO=110, CKP_CRIT=90, CKP_ATEN=30;
const CKP_TTL_MS=3*60*1000, CKP_ERRO_MS=60*1000, CKP_FOTO_TTL_MS=10*60*1000;
const CKP_SEM={ verde:{ ic:'🟢', rot:'No rumo', r:0 }, amarelo:{ ic:'🟡', rot:'Atenção', r:1 }, vermelho:{ ic:'🔴', rot:'Crítico', r:2 } };
const CKP_RE_BUG=/\b(bug|erro|defeito|incidente|falha)\b/i;      // a mesma do servidor (RE_BUG_SR)
const CKP_FONTES=[ ['srs','Status reports'], ['an','Tickets abertos'], ['bq','Bloqueios'], ['horas','Horas da semana'], ['foto','Foto de sexta'] ];

// ---------------------------------------------------------------- pequenas funções puras
const ckpNorm=(s)=>String(s==null?'':s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
function ckpDiaSP(v){ const s=String(v||''); if(/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const d=new Date(s); if(isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA',{ timeZone:'America/Sao_Paulo' }).format(d); }
function ckpDomProx(hoje){ const p=String(hoje||'').split('-').map(Number); if(p.length!==3||!p[0]) return '';
  const dt=new Date(Date.UTC(p[0],p[1]-1,p[2],12)); const wd=(dt.getUTCDay()+6)%7; dt.setUTCDate(dt.getUTCDate()-wd+13); return dt.toISOString().slice(0,10); }
function ckpDiasDesde(hoje, iso){ const d=String(iso||'').slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!hoje) return 999;
  return Math.max(0,Math.round((Date.parse(hoje+'T12:00:00Z')-Date.parse(d+'T12:00:00Z'))/86400000)); }
// Dias úteis DEPOIS do dia da última atualização, até hoje (hoje conta): atualizou hoje = 0; sexta → segunda = 1; feriado no meio não conta.
function ckpDiasUteisSR(atualizadoEm, hoje){ const d=ckpDiaSP(atualizadoEm); if(!d||!hoje) return null; if(d>=hoje) return 0; return pcDiasUteis(proxDia(d), hoje); }
function ckpMeus(cfgx, eu){ const m=cfgx&&cfgx.projGerentes; const a=String(eu||''); if(!a||!m||typeof m!=='object') return [];
  return Object.keys(m).filter(k=>Array.isArray(m[k])&&m[k].includes(a)).sort(); }
// O universo de projetos: 🙋 os que a pessoa gerencia; 👥 todos = linhas sr_, projetos com ticket aberto e chaves com gerente cadastrado.
function ckpUniverso(F, o){ F=F||{}; o=o||{};
  if(o.escopo==='meus') return ckpMeus(F.cfg, o.eu);
  const pg=(F.cfg&&F.cfg.projGerentes&&typeof F.cfg.projGerentes==='object')?F.cfg.projGerentes:{}; const s=new Set();
  Object.keys(F.srs||{}).forEach(k=>s.add(k));
  (Array.isArray(F.abertos)?F.abertos:[]).forEach(t=>{ if(t&&t.p) s.add(t.p); });
  Object.keys(pg).forEach(k=>{ if(Array.isArray(pg[k])&&pg[k].filter(Boolean).length) s.add(k); });
  return [...s].sort(); }
function ckpSitHoras(pl, re){ return (typeof mpSitDe==='function')?mpSitDe(pl,re):{ sit:'', cor:'', desvio:null }; }

// ---------------------------------------------------------------- 🧭 semáforo sugerido (aproximação da regra do 📋 Status report)
// A regra do 📋 (srSaudeAuto) usa os marcadores de comentário de cada ticket, lidos um projeto por vez (?statusrep=KEY) — pesado demais para
// uma tela de N projetos. Aqui: universo `rel` = abertos que vencem até o domingo da próxima semana ou são bugs, fora os tipos excluídos do
// projeto. 🔴 bloqueio crítico, 3+ vencidos ou 30%+ do universo vencido · 🟡 algum vencido, bloqueio aberto ou 3+ parados · senão 🟢.
// Sem os tickets abertos (leitura ausente) não sugere nada (null).
function ckpSaudeSug(l){
  if(!l||!l.anOk) return null;
  const crit=l.bqOk?(l.bqCrit||0):0, ab=l.bqOk?(l.bqAb||0):0; const v=l.relVenc||0, rel=l.rel||0, par=l.parados||0; const mot=[];
  let saude='verde';
  if(crit>0||v>=3||(rel>0&&v/rel>=0.3)){
    saude='vermelho';
    if(crit>0) mot.push(`${crit} bloqueio${crit>1?'s':''} crítico${crit>1?'s':''}`);
    if(v>0) mot.push(`${v} vencido${v>1?'s':''}${rel>0?` de ${rel}`:''}`);
  } else if(v>0||ab>0||par>=3){
    saude='amarelo';
    if(v>0) mot.push(`${v} vencido${v>1?'s':''}`);
    if(ab>0) mot.push(`${ab} bloqueio${ab>1?'s':''} aberto${ab>1?'s':''}`);
    if(par>=3) mot.push(`${par} parados`);
  } else mot.push('nada vencido, bloqueado ou parado');
  if(!l.bqOk) mot.push('sem ler os bloqueios');
  return { saude, motivo:mot.join(' · ') };
}

// ---------------------------------------------------------------- 🔥 urgência (tabela de pesos única)
function ckpUrgencia(l){
  const P=CKP_PESOS; const m=[]; const add=(id,txt,peso,goto)=>m.push({ id, txt, peso, goto });
  if(!l) return { score:0, cls:'ok', motivos:[] };
  if(l.bqOk&&l.bqVenc>0) add('bqVenc',`${l.bqVenc} bloqueio${l.bqVenc>1?'s':''} com prazo vencido`,P.bqVenc,'bloqueios');
  if(l.saude==='vermelho') add('saudeVermelha','semáforo escolhido: vermelho',P.saudeVermelha,'statusrep');
  if(l.bqOk&&l.bqCrit>0) add('bqCrit',`${l.bqCrit} bloqueio${l.bqCrit>1?'s':''} crítico${l.bqCrit>1?'s':''} aberto${l.bqCrit>1?'s':''}`,P.bqCrit,'bloqueios');
  if(l.anOk&&l.venc>0) add('vencidos',`${l.venc} ticket${l.venc>1?'s':''} vencido${l.venc>1?'s':''}`,P.vencidos+Math.min(CKP_TETO.vencidos,2*l.venc),'gp');
  if(l.srOk&&l.srNunca) add('srNunca','nunca teve situação salva no status report',P.srNunca,'statusrep');
  else if(l.srDias!=null&&l.srDias>=CKP_SR_VELHO_DU) add('srVelho',`status report há ${l.srDias} dias úteis`,P.srVelho+Math.min(CKP_TETO.srVelho,5*(l.srDias-CKP_SR_VELHO_DU)),'statusrep');
  if(l.saude==='amarelo') add('saudeAmarela','semáforo escolhido: amarelo',P.saudeAmarela,'statusrep');
  if(l.saude&&CKP_SEM[l.saude]&&l.sug&&CKP_SEM[l.sug.saude]&&CKP_SEM[l.saude].r<CKP_SEM[l.sug.saude].r)
    add('divergente',`semáforo escolhido (${CKP_SEM[l.saude].rot.toLowerCase()}) mais otimista que o sugerido (${CKP_SEM[l.sug.saude].rot.toLowerCase()})`,P.divergente,'statusrep');
  if(l.anOk&&l.parados>0) add('parados',`${l.parados} ticket${l.parados>1?'s':''} parado${l.parados>1?'s':''}`,P.parados+Math.min(CKP_TETO.parados,l.parados),'gp');
  if(l.horas&&l.horas.cor==='ruim') add('horasRuim','horas da semana muito fora do planejado',P.horasRuim,'horas');
  if(l.consumo!=null&&l.consumo>CKP_CONSUMO_ALTO) add('consumoAlto',`consumo de ${Math.round(l.consumo)}% do vendido`,P.consumoAlto,'horas');
  if(l.horas&&l.horas.cor==='medio') add('horasMedio','horas da semana fora do planejado',P.horasMedio,'horas');
  m.sort((a,b)=>b.peso-a.peso);
  const score=m.reduce((s,x)=>s+x.peso,0);
  return { score, cls:score>=CKP_CRIT?'crit':(score>=CKP_ATEN?'aten':'ok'), motivos:m };
}

// ---------------------------------------------------------------- as linhas (fonte ÚNICA)
// F = { cfg, hoje, N, nFoto, projetos:{KEY:{nome,cat}}, srs:{KEY:{…}}|null, abertos:[…]|null, bq:[{p,nivel,venc}]|null, horas:{KEY:{pl,re}}|null,
//       foto:{KEY:{consumo,vencidos,parados}}|null, nomeDe?, nomeProj?, exclSet?, sigla? }   (null = a leitura não chegou: o campo fica null, nunca 0)
// o = { escopo:'meus'|'todos', eu, cat, ger, ord:'urg'|'sr'|'nome' }
function ckpLinhas(F, o){
  F=F||{}; o=o||{};
  const hoje=F.hoje||''; const N=Number(F.N)>0?Number(F.N):5; const nFoto=Number(F.nFoto)>0?Number(F.nFoto):5;
  const pg=(F.cfg&&F.cfg.projGerentes&&typeof F.cfg.projGerentes==='object')?F.cfg.projGerentes:{};
  const srsOk=!!F.srs&&typeof F.srs==='object', anOk=Array.isArray(F.abertos), bqOk=Array.isArray(F.bq), hOk=!!F.horas&&typeof F.horas==='object', fotoOk=!!F.foto&&typeof F.foto==='object';
  const nomeDe=typeof F.nomeDe==='function'?F.nomeDe:(a)=>(typeof nomePessoaDe==='function'?nomePessoaDe(a):a);
  const nomeProj=typeof F.nomeProj==='function'?F.nomeProj:(k)=>((F.projetos&&F.projetos[k]&&F.projetos[k].nome)||k);
  const exclSet=typeof F.exclSet==='function'?F.exclSet:(k)=>(typeof srExclNorm==='function'?srExclNorm(k):new Set());
  const siglaDe=typeof F.sigla==='function'?F.sigla:(c,n)=>(typeof fatSiglaDe==='function'?fatSiglaDe(c,n):'');
  const dom=ckpDomProx(hoje);
  const aPor={}, bPor={};
  if(anOk) F.abertos.forEach(t=>{ if(t&&t.p) (aPor[t.p]=aPor[t.p]||[]).push(t); });
  if(bqOk) F.bq.forEach(b=>{ if(b&&b.p) (bPor[b.p]=bPor[b.p]||[]).push(b); });
  const linhas=ckpUniverso(F,o).map(k=>{
    const P=(F.projetos&&F.projetos[k])||{}; const nome=nomeProj(k)||k; const sr=srsOk?(F.srs[k]||null):null;
    const gerIds=Array.isArray(pg[k])?pg[k].filter(Boolean):[];
    const l={ k, nome, cat:siglaDe(P.cat,nome)||'', gerIds, gerentes:gerIds.map(a=>String(nomeDe(a)||a)),
      srOk:srsOk, srNunca:srsOk&&!sr, saude:(sr&&CKP_SEM[sr.saude])?sr.saude:'', resumo:sr?String(sr.resumo||''):'', srEm:sr?String(sr.atualizadoEm||''):'', srPor:sr?String(sr.por||''):'',
      reg:ckpRegDe(F,sr,srsOk),
      srDias:sr?ckpDiasUteisSR(sr.atualizadoEm,hoje):null, proximos:sr?(Number(sr.proximos)||0):null, riscos:sr?!!sr.riscos:null,
      anOk, abertos:null, venc:null, parados:null, rel:null, relVenc:null, dVenc:null, dPar:null,
      bqOk, bqAb:null, bqCrit:null, bqVenc:null, horas:null, consumo:null, fotoSem:false, sug:null };
    if(anOk){
      const A=aPor[k]||[]; const excl=exclSet(k);
      const vencido=(t)=>!!(t.venc&&t.venc<hoje);
      l.abertos=A.length; l.venc=A.filter(vencido).length;
      const lado=(t)=>typeof trgForaCobranca==='function'&&trgForaCobranca(t,hoje);   // 🧟 postos de lado (R319): fora dos parados, como na 🧭 Pendências e na foto
      l.parados=A.filter(t=>t.statCat==='indeterminate'&&ckpDiasDesde(hoje,t.up)>=N&&!lado(t)).length;
      const nl=A.filter(lado).length; if(nl) l.deLado=nl;
      const rel=A.filter(t=>{ if(excl&&excl.has&&excl.has(ckpNorm(t.t))) return false; return !!(t.venc&&t.venc<=dom)||CKP_RE_BUG.test(t.t||''); });
      l.rel=rel.length; l.relVenc=rel.filter(vencido).length;
    }
    if(bqOk){ const B=(bPor[k]||[]).filter(b=>b.nivel!=='cien'); l.bqAb=B.length; l.bqCrit=B.filter(b=>b.nivel==='crit').length; l.bqVenc=B.filter(b=>b.venc).length; }
    if(hOk&&F.horas[k]){
      const h=F.horas[k]; const pl=(h.pl==null)?null:Number(h.pl); const re=Number(h.re)||0; let cor='', sit='', desvio=null;
      if(pl==null){ if(re>0){ cor='nd'; sit='sem plano'; } }
      else if(!(pl===0&&re===0)){ const r=ckpSitHoras(pl,re); cor=r.cor; sit=r.sit; desvio=r.desvio; }
      l.horas={ pl, re, cor, sit, desvio };
    }
    if(fotoOk){ const FP=F.foto[k]||null;
      if(FP){ if(FP.consumo!=null) l.consumo=Number(FP.consumo);
        if(anOk&&typeof FP.vencidos==='number') l.dVenc=l.venc-FP.vencidos;
        if(anOk&&typeof FP.parados==='number'&&N===nFoto) l.dPar=l.parados-FP.parados; }
      else l.fotoSem=true; }
    l.sug=ckpSaudeSug(l);
    l.urg=ckpUrgencia(l);
    return l;
  });
  let r=linhas;
  if(o.cat) r=r.filter(l=>l.cat===o.cat);
  if(o.ger) r=r.filter(l=>l.gerIds.includes(o.ger));
  const porNome=(a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR');
  if(o.ord==='nome') r=r.slice().sort(porNome);
  else if(o.ord==='sr'){
    const chave=(l)=>l.srNunca?1e9:(l.srDias==null?-1:l.srDias);   // nunca primeiro, depois o mais antigo; sem leitura por último
    r=r.slice().sort((a,b)=>(chave(b)-chave(a))||(b.urg.score-a.urg.score)||porNome(a,b));
  } else r=r.slice().sort((a,b)=>(b.urg.score-a.urg.score)||porNome(a,b));
  return r;
}
// Os 5 números do topo. Cada um é null quando a fonte dele não chegou.
function ckpResumo(ls){
  ls=Array.isArray(ls)?ls:[]; const soma=(f,ok)=>ls.length&&!ls.every(l=>l[ok])?null:ls.reduce((s,l)=>s+(l[f]||0),0);
  return { n:ls.length, criticos:ls.filter(l=>l.urg.cls==='crit').length,
    semStatus:ls.length&&!ls.every(l=>l.srOk)?null:ls.filter(l=>l.srNunca||(l.srDias!=null&&l.srDias>=CKP_SR_VELHO_DU)).length,
    vencidos:soma('venc','anOk'), bqVenc:soma('bqVenc','bqOk') };
}
// 📌 Último registro semanal do status report (só informação: não entra em ckpUrgencia nem em CKP_PESOS).
// undefined = não sei (fonte não chegou, regOk não é true ou o projeto não tem situação salva); null = sem registro; {sem,em} = o último.
function ckpRegDe(F, sr, srsOk){
  if(!srsOk||!sr||F.srsRegOk!==true) return undefined;
  const r=sr.reg; if(r&&typeof r==='object'&&/^\d{4}-\d{2}-\d{2}$/.test(String(r.sem||''))) return { sem:String(r.sem), em:String(r.em||'') };
  return null;
}
function ckpRegTxt(r){ return r?`sem. ${String(r.sem).slice(8,10)}/${String(r.sem).slice(5,7)}`:'sem registro'; }
// 📋 Copiar: uma linha por projeto, sem R$. `rotulo` = o escopo em palavras.
function ckpTexto(ls, hoje, rotulo){
  const hb=hoje?`${hoje.slice(8,10)}/${hoje.slice(5,7)}/${hoje.slice(0,4)}`:'';
  const h=(x)=>(Math.round(Number(x)*10)/10).toLocaleString('pt-BR')+'h'; const q=(v,f)=>(v==null?'?':(f?f(v):String(v)));
  const L=[`🧭 Meus projetos — ${hb}${rotulo?` (${rotulo})`:''}`];
  (ls||[]).forEach(l=>{
    const sem=!l.srOk?'?':(l.saude?CKP_SEM[l.saude].rot.toLowerCase():'sem semáforo')+((l.sug&&l.saude!==l.sug.saude)?` (sugerido: ${CKP_SEM[l.sug.saude].rot.toLowerCase()})`:'');
    const sr=!l.srOk?'?':(l.srNunca?'nunca':(l.srDias==null?'sem data':(l.srDias===0?'hoje':(l.srDias===1?'há 1 dia útil':`há ${l.srDias} dias úteis`))));
    const bq=!l.bqOk?'?':`${l.bqAb}${l.bqVenc?` (${l.bqVenc} vencido${l.bqVenc>1?'s':''})`:''}`;
    const hr=!l.horas?'?':(l.horas.pl==null?`${h(l.horas.re)} apontadas, sem plano`:`${h(l.horas.re)} de ${h(l.horas.pl)}`);
    const cls=l.urg.cls==='crit'?'crítico':(l.urg.cls==='aten'?'atenção':'em dia');
    L.push(`• ${l.k} ${l.nome} — ${cls} · semáforo: ${sem} · status report: ${sr}${l.reg===undefined?'':` (📌 ${l.reg?'registro da '+ckpRegTxt(l.reg):'sem registro'})`} · vencidos: ${q(l.venc)} · parados: ${q(l.parados)} · bloqueios: ${bq} · horas da semana: ${hr} · consumo: ${l.consumo==null?'—':Math.round(l.consumo)+'%'}${l.urg.motivos.length?` — ${l.urg.motivos[0].txt}`:''}`);
  });
  return L.join('\n');
}

// ---------------------------------------------------------------- estado e leituras
function ckpEstado(){
  const c=estado.cockpit=estado.cockpit||{};
  if(c.escopo!=='meus'&&c.escopo!=='todos') c.escopo='';
  if(typeof c.cat!=='string') c.cat='';
  if(typeof c.ger!=='string') c.ger='';
  if(['urg','sr','nome'].indexOf(c.ord)<0) c.ord='urg';
  ['srs','foto'].forEach(k=>{ if(!c[k]||typeof c[k]!=='object') c[k]={ dados:null, ok:null, em:0, erro:'', erroEm:0, carr:false }; });
  if(!c.an||typeof c.an!=='object') c.an={ m:{}, carr:'' };
  if(typeof c.idk!=='string') c.idk='';
  if(typeof c.ult!=='string') c.ult='';
  return c;
}
const ckpAcc=()=>{ const id=(typeof idApontar==='function')?idApontar():null; return (id&&id.accountId)?String(id.accountId):''; };
function ckpTrocaIdentidade(acc){ const c=ckpEstado();
  if(c.idk&&c.idk!==acc){ c.srs={ dados:null, ok:null, em:0, erro:'', erroEm:0, carr:false }; c.foto={ dados:null, ok:null, em:0, erro:'', erroEm:0, carr:false }; c.an={ m:{}, carr:'' }; c.ult=''; _ckpHM=null; }
  c.idk=acc; }
// 🙋 ou 👥: o que a pessoa escolheu; sem escolha, 🙋 quando gerencia algum projeto, senão 👥 com o aviso.
function ckpEscopoAtual(){ const c=ckpEstado(); const m=ckpMeus(cfg,ckpAcc());
  if(c.escopo==='todos') return { escopo:'todos', semGerencia:false, meus:m };
  if(m.length) return { escopo:'meus', semGerencia:false, meus:m };
  return { escopo:'todos', semGerencia:true, meus:m }; }
function ckpAnChave(e){ const ks=e.escopo==='meus'?e.meus.slice().sort():null; return `${gpDiasFetch()}|${ks?ks.join(','):'*'}`; }
const ckpMsgHttp=(st,j)=>(j&&j.erro)?String(j.erro):(st===401?'identifique-se de novo':(st===502?'o banco não respondeu':`o servidor respondeu ${st}`));
// Resposta do pedido com o status HTTP junto (a rota devolve 401/502 com corpo).
function ckpGet(url, init){ return fetch(url, init).then(r=>r.json().catch(()=>({ ok:false, erro:'resposta inválida' })).then(j=>({ st:r.status, j }))); }
function ckpCarregaSrs(forca){
  const s=ckpEstado().srs; if(s.carr) return; const idk=ckpAcc(); if(!idk) return;
  if(!forca){ if(s.dados&&Date.now()-s.em<CKP_TTL_MS) return; if(s.erro&&Date.now()-s.erroEm<CKP_ERRO_MS) return; }
  s.carr=true;
  ckpGet('/api/config?srs=1',{ headers:mpHeaders() }).then(({ st, j })=>{
    s.carr=false; if(ckpAcc()!==idk) return ckpAoChegar();
    if(!j||j.ok!==true||!j.itens||typeof j.itens!=='object'){ s.erro=ckpMsgHttp(st,j); s.erroEm=Date.now(); }
    else { s.dados={ itens:j.itens, em:j.em||'', n:j.n||0, truncado:!!j.truncado, regOk:j.regOk===true }; s.em=Date.now(); s.erro=''; s.erroEm=0; }
    ckpAoChegar();
  }).catch(e=>{ s.carr=false; s.erro=humanizaErro(e); s.erroEm=Date.now(); ckpAoChegar(); });
}
function ckpCarregaAn(forca){
  const c=ckpEstado(); const e=ckpEscopoAtual(); const chave=ckpAnChave(e); const idk=ckpAcc(); if(!idk) return;
  const m=c.an.m[chave]=c.an.m[chave]||{ dados:null, em:0, erro:'', erroEm:0 };
  if(c.an.carr===chave) return;
  if(!forca){ if(m.dados&&Date.now()-m.em<CKP_TTL_MS) return; if(m.erro&&Date.now()-m.erroEm<CKP_ERRO_MS) return; }
  const ks=e.escopo==='meus'?e.meus.slice().sort():null; c.an.carr=chave;
  ckpGet(`/api/vencimentos?analytics=1&dias=${gpDiasFetch()}${ks?`&projetos=${encodeURIComponent(ks.join(','))}`:''}${(forca||tkNocache())?'&nocache=1':''}`).then(({ st, j })=>{
    if(c.an.carr===chave) c.an.carr=''; if(ckpAcc()!==idk) return ckpAoChegar();
    if(!j||j.erro||!Array.isArray(j.abertos)){ m.erro=ckpMsgHttp(st,j); m.erroEm=Date.now(); }
    else { m.dados=j; m.em=Date.now(); m.erro=''; m.erroEm=0; }
    ckpAoChegar();
  }).catch(er=>{ if(c.an.carr===chave) c.an.carr=''; m.erro=humanizaErro(er); m.erroEm=Date.now(); ckpAoChegar(); });
}
function ckpCarregaFoto(forca){
  const f=ckpEstado().foto; if(f.carr) return; const idk=ckpAcc(); if(!idk) return;
  if(!forca){ if(f.ok!==null&&Date.now()-f.em<CKP_FOTO_TTL_MS) return; if(f.erro&&Date.now()-f.erroEm<CKP_ERRO_MS) return; }
  f.carr=true;
  ckpGet('/api/config?semanal=1&n=1',{ headers:mpHeaders() }).then(({ st, j })=>{
    f.carr=false; if(ckpAcc()!==idk) return ckpAoChegar();
    const F=j&&Array.isArray(j.semanas)?j.semanas[0]:null;
    if(st===401||st===404||(st>=200&&st<300)){ f.dados=(F&&F.v===1&&F.projetos)?F:null; f.ok=!!f.dados; f.em=Date.now(); f.erro=''; f.erroEm=0; }
    else { f.erro=ckpMsgHttp(st,j); f.erroEm=Date.now(); }
    ckpAoChegar();
  }).catch(er=>{ f.carr=false; f.erro=humanizaErro(er); f.erroEm=Date.now(); ckpAoChegar(); });
}
function ckpCarregaHoras(forca){
  if(typeof srhCarrega!=='function'||!ckpAcc()) return;
  const h=srhEstado(); const w=srhJanela(hojeSP(),'').w;
  if(forca){ delete h.erro[w]; srhCarrega(w,true); ckpVigia(); return; }
  const cc=h.cache[w]; if(cc&&cc.idk===ckpAcc()&&Date.now()-cc.em<SRH_CACHE_MIN*60000) return;
  if(h.erro[w]||h.carregando===w) { if(h.carregando===w) ckpVigia(); return; }
  srhCarrega(w); ckpVigia();
}
function ckpCarregaBq(forca){ if(typeof bqGarante!=='function'||!ckpAcc()) return; bqGarante(!!forca); ckpVigia(); }
function ckpGarante(){ ckpCarregaSrs(false); ckpCarregaAn(false); ckpCarregaBq(false); ckpCarregaHoras(false); ckpCarregaFoto(false); }
function ckpRecarrega(){ const c=ckpEstado(); c.srs.erro=''; c.foto.erro='';
  ckpCarregaSrs(true); ckpCarregaAn(true); ckpCarregaBq(true); ckpCarregaHoras(true); ckpCarregaFoto(true); renderCockpit(); }
function ckpTenta(fonte){
  if(fonte==='srs') ckpCarregaSrs(true); else if(fonte==='an') ckpCarregaAn(true); else if(fonte==='bq'){ estado.bq.erroEm=0; ckpCarregaBq(true); }
  else if(fonte==='horas') ckpCarregaHoras(true); else if(fonte==='foto') ckpCarregaFoto(true);
  renderCockpit(); }
// O 20d e o 20e avisam a chegada dos dados só às telas deles: aqui um vigia curto (≤ 48 s, só enquanto há leitura em voo) redesenha quando muda.
let _ckpV=null;
function ckpVigia(){
  if(_ckpV) return; let n=0;
  _ckpV=setInterval(()=>{
    n++;
    if(estado.vista!=='cockpit'||n>120){ clearInterval(_ckpV); _ckpV=null; return; }
    const emVoo=!!estado.bq.carregando||(typeof srhEstado==='function'&&srhEstado().carregando!=='');
    ckpAoChegar();
    if(!emVoo){ clearInterval(_ckpV); _ckpV=null; }
  },400);
}

// ---------------------------------------------------------------- fontes → F (para ckpLinhas)
let _ckpHM=null;
function ckpHorasMapa(keys){
  if(typeof srhEstado!=='function') return null;
  const h=srhEstado(); const jan=srhJanela(hojeSP(),''); const cc=h.cache[jan.w]; const acc=ckpAcc();
  if(!cc||cc.idk!==acc) return null;
  const sig=`${cc.em}|${jan.w}|${((typeof cfg!=='undefined'&&cfg.ocultos)||[]).length}|${keys.join(',')}`;
  if(_ckpHM&&_ckpHM.sig===sig) return _ckpHM.map;
  const map={}; keys.forEach(k=>{ try{ const r=srhCalc(k,jan,cc); map[k]={ pl:(r.temPlanos&&!r.antesVig)?r.tot.plan:null, re:r.tot.real }; }catch(e){ map[k]=null; } });
  _ckpHM={ sig, map }; return map;
}
function ckpProjetosMapa(){
  const m={}; const cat=(typeof _projetosCache!=='undefined'&&Array.isArray(_projetosCache))?_projetosCache:[];
  cat.forEach(p=>{ if(p&&p.key) m[p.key]={ nome:p.nome||p.key, cat:p.categoria||p.cat||'' }; });
  return m;
}
function ckpBqFlat(){
  const s=estado.bq; if(!s||!s.dados||typeof bqLinhas!=='function') return null;
  const hoje=(typeof bqHoje==='function')?bqHoje():hojeSP();
  return bqLinhas().map(x=>({ p:x.it.p, nivel:x.b.nivel, venc:bqVenc(x.b,hoje) }));
}
function ckpFontes(){
  const c=ckpEstado(); const e=ckpEscopoAtual(); const acc=ckpAcc(); const A=c.an.m[ckpAnChave(e)]; const an=A&&A.dados?A.dados:null;
  const F={ cfg, hoje:hojeSP(), N:gpDias(), nFoto:gpDiasPadrao(), projetos:ckpProjetosMapa(),
    srs:c.srs.dados?c.srs.dados.itens:null, srsRegOk:c.srs.dados?c.srs.dados.regOk===true:false, abertos:an?(an.abertos||[]):null, bq:ckpBqFlat(), horas:null,
    foto:(c.foto.dados&&c.foto.dados.projetos)||null,
    nomeDe:(a)=>nomePessoaDe(a), nomeProj:(k)=>projNome(k), exclSet:(k)=>srExclNorm(k), sigla:(ct,n)=>fatSiglaDe(ct,n) };
  const o={ escopo:e.escopo, eu:acc, cat:c.cat, ger:c.ger, ord:c.ord };
  F.horas=ckpHorasMapa(ckpUniverso(F,o));
  return { F, o, e };
}
// Estado de cada fonte: ok | carr | erro (+ mensagem). Dado antigo na tela conta como ok.
function ckpEstadoFontes(){
  const c=ckpEstado(); const e=ckpEscopoAtual(); const A=c.an.m[ckpAnChave(e)]; const out={};
  out.srs=c.srs.dados?{ s:'ok' }:(c.srs.carr?{ s:'carr' }:(c.srs.erro?{ s:'erro', msg:c.srs.erro }:{ s:'carr' }));
  out.an=(A&&A.dados)?{ s:'ok' }:((A&&A.erro&&c.an.carr!==ckpAnChave(e))?{ s:'erro', msg:A.erro }:{ s:'carr' });
  const bq=estado.bq; out.bq=bq.dados?{ s:'ok' }:((bq.erro&&!bq.carregando)?{ s:'erro', msg:bq.erro }:{ s:'carr' });
  const h=(typeof srhEstado==='function')?srhEstado():null; const w=h?srhJanela(hojeSP(),'').w:''; const cc=h&&h.cache[w];
  out.horas=(cc&&cc.idk===ckpAcc())?{ s:'ok', planoErro:cc.planoErro||'' }:((h&&h.erro[w])?{ s:'erro', msg:h.erro[w] }:{ s:'carr' });
  out.foto=c.foto.ok===true?{ s:'ok' }:(c.foto.ok===false?{ s:'nada' }:(c.foto.erro&&!c.foto.carr?{ s:'erro', msg:c.foto.erro }:{ s:'carr' }));
  return out;
}
function ckpAssin(){ try{ const { F, o }=ckpFontes(); return JSON.stringify([ckpLinhas(F,o), ckpEstadoFontes(), ckpEscopoAtual().escopo, F.hoje]); }catch(e){ return String(Math.random()); } }
function ckpAoChegar(){ if(estado.vista!=='cockpit') return;
  if(ckpAssin()!==ckpEstado().ult) renderCockpit();
  if(typeof renderAbas==='function'){ try{ renderAbas(); }catch(e){} } }
// 🔢 contador da aba: projetos críticos, só com dado já carregado (nada é lido por causa da aba).
function ckpPendN(){ try{ const c=ckpEstado(); if(!ckpAcc()||!c.srs.dados) return null; const { F, o }=ckpFontes(); if(!F.abertos) return null;
  return ckpLinhas(F,o).filter(l=>l.urg.cls==='crit').length; }catch(e){ return null; } }

// ---------------------------------------------------------------- tela
const ckpH=(x)=>(Math.round(Number(x)*10)/10).toLocaleString('pt-BR')+'h';
function ckpNdHTML(fonte, S){
  const s=S[fonte]||{ s:'carr' };
  if(s.s==='carr') return `<span class="ckp-nd" data-tip="Carregando…" aria-label="carregando">…</span>`;
  const motivo=s.s==='nada'?'ainda não há foto de sexta':(s.msg||'não consegui ler esta fonte');
  return `<span class="ckp-nd ckp-nd-erro" data-tip="${escA(motivo)}" aria-label="${escA('sem dado: '+motivo)}">?</span>`;
}
function ckpSrDiasTxt(l){
  if(l.srNunca) return 'nunca'; if(l.srDias==null) return 'sem data'; if(l.srDias===0) return 'hoje';
  return `há ${l.srDias} d.u.`;
}
function ckpLinhaHTML(l, S, N){
  const nd=(f)=>ckpNdHTML(f,S);
  const sem=l.srOk?(l.saude?`<span class="ckp-sem ${l.saude}" data-tip="Semáforo ESCOLHIDO no 📋 Status report">${CKP_SEM[l.saude].ic} ${CKP_SEM[l.saude].rot}</span>`:`<span class="ckp-sem nenhum" data-tip="Ninguém escolheu o semáforo deste projeto">— sem semáforo</span>`):nd('srs');
  const sug=(l.srOk&&l.sug&&l.sug.saude!==l.saude)?`<span class="ckp-sug" data-tip="${escA('Sugerido pelos números (aproximação da regra do 📋: universo = abertos que vencem até o domingo da próxima semana ou bugs; 🔴 bloqueio crítico, 3+ vencidos ou 30%+ vencido · 🟡 algum vencido, bloqueio ou 3+ parados). Agora: '+l.sug.motivo)}">sugerido ${CKP_SEM[l.sug.saude].ic} ${CKP_SEM[l.sug.saude].rot}</span>`:'';
  const velho=l.srNunca||(l.srDias!=null&&l.srDias>=CKP_SR_VELHO_DU);
  const srTip=l.srOk&&!l.srNunca?`Última atualização: ${l.srEm?dataBR(ckpDiaSP(l.srEm)):'—'}${l.srPor?` por ${l.srPor}`:''} — dias úteis depois dela, até hoje`:'Quantos dias úteis se passaram desde a última atualização da situação do projeto';
  const resumo1=(l.srOk&&l.resumo)?`<div class="ckp-res muted small">${esc(String(l.resumo).split('\n')[0].slice(0,110))}</div>`:'';
  const regTip=l.reg?`Último registro semanal: semana de ${dataBR(l.reg.sem)}${l.reg.em?` (registrado em ${dataBR(ckpDiaSP(l.reg.em))})`:''}`:'Nenhum registro semanal deste projeto no 📌 Registros do status report';
  const reg1=(l.srOk&&l.reg!==undefined)?`<div class="ckp-reg ${l.reg?'':'sem'} muted small" data-ckp-reg="${l.reg?escA(l.reg.sem):'nenhum'}" data-tip="${escA(regTip)}">📌 ${esc(ckpRegTxt(l.reg))}</div>`:'';
  const sr=l.srOk?`<button type="button" class="ckp-num ${velho?'ruim':''}" data-ckp-ir="statusrep" data-tip="${escA(srTip)}">${esc(ckpSrDiasTxt(l))}</button>${reg1}${resumo1}`:nd('srs');
  const dlt=(d,tip)=>(d==null||d===0)?'':`<span class="ckp-d ${d>0?'ruim':'bom'}" data-tip="${escA(tip)}">${d>0?'▲':'▼'}${Math.abs(d)}</span>`;
  const venc=l.anOk?`<button type="button" class="ckp-num ${l.venc?'ruim':'zero'}" data-ckp-ir="gp" data-tip="Tickets abertos com vencimento anterior a hoje — a mesma conta da 🧭 Pendências">${l.venc}</button>${dlt(l.dVenc,'Diferença para a foto de sexta')}`:nd('an');
  const par=l.anOk?`<button type="button" class="ckp-num ${l.parados?'aten':'zero'}" data-ckp-ir="gp" data-tip="${escA(`Tickets em andamento sem atualização há ${N} dias ou mais (a mesma regra da 🧭 Pendências, fora os ⏸ postos de lado na triagem)`)}">${l.parados}</button>${dlt(l.dPar,'Diferença para a foto de sexta')}${l.deLado?`<div class="muted small" data-ckp-lado="${l.deLado}" title="Despriorizados ou backlog, com a revisão no futuro: fora da conta dos parados">⏸ ${l.deLado} posto${l.deLado>1?'s':''} de lado</div>`:''}`:nd('an');
  const bq=l.bqOk?`<button type="button" class="ckp-num ${l.bqVenc?'ruim':(l.bqCrit?'aten':'zero')}" data-ckp-ir="bloqueios" data-tip="Bloqueios abertos (🔴 crítico e 🟡 importante; 🔵 ciência não conta) e quantos estão com o prazo vencido">${l.bqAb}${l.bqVenc?` · ${l.bqVenc} vencido${l.bqVenc>1?'s':''}`:''}</button>`:nd('bq');
  let hor;
  if(l.horas){ const H=l.horas; const sim=H.cor==='ok'?'✓':(H.cor==='nd'?'∅':(H.desvio!=null&&H.desvio<0?'▼':'▲'));
    const txt=H.pl==null?`${ckpH(H.re)} apontadas · sem plano`:((H.pl===0&&H.re===0)?'—':(H.pl===0?`${ckpH(H.re)} apontadas · nada planejado`:`${ckpH(H.re)} de ${ckpH(H.pl)} ${H.cor?sim:''}`));
    hor=`<button type="button" class="ckp-num ckp-h ${esc(H.cor||'')}" data-ckp-ir="horas" data-tip="${escA('Apontado × planejado da semana até ontem (a régua do 📋 Status report › ⏱ Horas da semana)'+(H.sit?': '+H.sit:''))}">${esc(txt)}</button>`; }
  else hor=S.horas&&S.horas.s==='ok'?`<span class="ckp-nd ckp-nd-erro" data-tip="Não consegui calcular as horas deste projeto" aria-label="sem dado">?</span>`:nd('horas');
  const cons=l.consumo!=null?`<span class="ckp-num ${l.consumo>CKP_CONSUMO_ALTO?'ruim':''}" data-tip="Horas apontadas ÷ horas vendidas, na semana da foto de sexta">${Math.round(l.consumo)}%</span>`
    :(S.foto&&S.foto.s==='ok'?`<span class="ckp-nd" data-tip="Só o gerente do projeto, gestores e diretoria veem as horas vendidas — ou o projeto não tem horas vendidas">—</span>`
      :(S.foto&&S.foto.s==='nada'?`<span class="ckp-nd" data-tip="Ainda não há foto de sexta">—</span>`:nd('foto')));
  const U=l.urg; const top=U.motivos[0];
  const todos=U.motivos.length?U.motivos.map(m=>`${m.txt} (+${m.peso})`).join(' · ')+` · total ${U.score}`:'Nada pendente nas fontes lidas';
  const ic=U.cls==='crit'?'🔴':(U.cls==='aten'?'🟡':'🟢'); const rot=U.cls==='crit'?'crítico':(U.cls==='aten'?'atenção':'em dia');
  const por=`<button type="button" class="ckp-por ${U.cls}" ${top&&top.goto?`data-ckp-ir="${escA(top.goto)}"`:''} data-tip="${escA(todos)}">${ic} ${esc(top?top.txt:rot)}</button>`;
  return `<tr class="ckp-l ckp-${U.cls}" data-ckp-p="${escA(l.k)}" tabindex="0" aria-label="${escA(`${l.nome}: ${rot}`)}">
    <td class="ckp-c-p" data-rot="Projeto"><button type="button" class="lnk-ficha" data-proj-ficha="${escA(l.k)}" data-tip="Abrir a ficha do projeto em 📁 Projetos">📁 ${esc(l.nome)}</button>
      <div class="muted small">${esc(l.k)}${l.cat?` · ${esc(l.cat)}`:''}${l.gerentes.length?` · gerente: ${esc(l.gerentes.join(', '))}`:' · sem gerente'}</div></td>
    <td data-rot="Semáforo">${sem}${sug}</td>
    <td data-rot="Status report">${sr}</td>
    <td data-rot="Vencidos">${venc}</td>
    <td data-rot="Parados">${par}</td>
    <td data-rot="Bloqueios">${bq}</td>
    <td data-rot="Horas da semana">${hor}</td>
    <td data-rot="Consumo">${cons}</td>
    <td class="ckp-c-por" data-rot="Por quê">${por}</td></tr>`;
}
function ckpFocoGuarda(){ const a=document.activeElement; if(!a||a===document.body) return null; const c=document.getElementById('conteudo'); if(!c||!c.contains(a)) return null;
  if(a.id) return '#'+a.id;
  const tr=a.closest&&a.closest('tr[data-ckp-p]');
  if(tr&&tr!==a){   // controle DENTRO de uma linha (número, ficha, motivo): a mesma linha + o mesmo controle (a n-ésima ocorrência do atributo)
    for(const at of ['data-ckp-ir','data-proj-ficha']) if(a.hasAttribute(at)){ const v=a.getAttribute(at); const mesmos=[...tr.querySelectorAll('['+at+']')].filter(x=>x.getAttribute(at)===v);
      return { p:tr.getAttribute('data-ckp-p'), at, v, i:mesmos.indexOf(a) }; }
  }
  if(a.hasAttribute('data-ckp-p')) return `[data-ckp-p="${a.getAttribute('data-ckp-p')}"]`;
  for(const at of ['data-ckp-esc','data-ckp-ord','data-ckp-rel','data-ckp-copia','data-ckp-retry']) if(a.hasAttribute(at)) return `[${at}="${a.getAttribute(at)}"]`;
  return null; }
function ckpFocoRestaura(sel){ if(!sel) return;
  try{
    if(typeof sel==='object'){ const tr=[...document.querySelectorAll('#conteudo tr[data-ckp-p]')].find(t=>t.getAttribute('data-ckp-p')===sel.p); if(!tr) return;
      const mesmos=[...tr.querySelectorAll('['+sel.at+']')].filter(x=>x.getAttribute(sel.at)===sel.v); const n=mesmos[Math.max(0,sel.i)]||mesmos[0]; if(n&&n.focus) n.focus({ preventScroll:true }); return; }
    const n=document.querySelector('#conteudo '+sel); if(n&&n.focus) n.focus({ preventScroll:true });
  }catch(e){} }
const ckpSemIdHTML=()=>`<div class="ckp-tela"><div class="card full ckp-topo"><h2>🧭 Meus projetos <span>o cockpit do gerente</span></h2>
  <div class="estado">🔐 O cockpit mostra os projetos que você gerencia — o painel precisa saber quem você é.<br>Identifique-se uma vez (e-mail + token do Jira) no ⏱ Apontar e volte aqui.</div>
  <div style="margin-top:10px"><button type="button" class="btn" data-ckp-apontar="1">⏱ Ir para o Apontar e me identificar</button></div></div></div>`;
function renderCockpit(){
  const cont=document.getElementById('conteudo'); if(!cont) return;
  const acc=ckpAcc();
  if(!acc){ cont.replaceChildren(el(ckpSemIdHTML())); ckpEstado().ult=''; estadoParaURL(); return; }
  ckpTrocaIdentidade(acc);
  if(typeof _projetosCache!=='undefined'&&!_projetosCache&&!ckpEstado().catB){ ckpEstado().catB=true; garanteProjetos().then(()=>{ if(estado.vista==='cockpit') renderCockpit(); }).catch(()=>{}); }
  ckpGarante();
  const c=ckpEstado(); const { F, o, e }=ckpFontes(); const S=ckpEstadoFontes();
  const sem=ckpLinhas(F,Object.assign({},o,{ cat:'', ger:'' }));
  const cats=[...new Set(sem.map(l=>l.cat).filter(Boolean))].sort();
  const gers=[...new Map(sem.reduce((a,l)=>a.concat(l.gerIds.map((id,i)=>[id,l.gerentes[i]||id])),[])).entries()].sort((x,y)=>String(x[1]).localeCompare(String(y[1]),'pt-BR'));
  const catOk=(typeof _projetosCache==='undefined')||!!_projetosCache;   // sem o catálogo a lista de categorias vem vazia: não é motivo para apagar o ckc= do link
  if(c.cat&&catOk&&!cats.includes(c.cat)&&S.an.s==='ok'&&S.srs.s==='ok') c.cat='';
  const ls=ckpLinhas(F,Object.assign({},o,{ cat:c.cat, ger:e.escopo==='todos'?c.ger:'' }));
  const R=ckpResumo(ls); const foco=ckpFocoGuarda();
  const kpi=(rot,v,sev,tip)=>`<div class="vg-k ${sev||''}" data-tip="${escA(tip)}"><div class="v">${v==null?'?':v}</div><div class="l">${rot}</div></div>`;
  const kpis=`<div class="ckp-kpis" aria-label="Resumo">${kpi('projetos',R.n,'','Quantos projetos aparecem com os filtros de agora')}
    ${kpi('críticos',R.criticos,R.criticos?'bad':'good',`Projetos com urgência ≥ ${CKP_CRIT} na tabela de pesos (o semáforo escolhido vermelho, bloqueio vencido ou crítico, vários vencidos…)`)}
    ${kpi('sem status há ≥ 5 d.u.',R.semStatus,R.semStatus?'warn':'good','Projetos cuja situação nunca foi salva ou não é atualizada há 5 dias úteis ou mais')}
    ${kpi('tickets vencidos',R.vencidos,R.vencidos?'bad':'good','Soma dos vencidos dos projetos da tela')}
    ${kpi('bloqueios vencidos',R.bqVenc,R.bqVenc?'bad':'good','Bloqueios abertos (fora os de ciência) com o prazo vencido')}</div>`;
  const chip=(at,v,rot,on,tip)=>`<button type="button" class="chip" data-${at}="${escA(v)}" aria-pressed="${on}" data-tip="${escA(tip)}">${rot}</button>`;
  const ords=[['urg','🔥 Mais urgente','Ordem da tabela de pesos: o que mais precisa de você primeiro'],['sr','⏳ Status mais antigo','Quem está há mais tempo sem atualizar a situação (os que nunca atualizaram primeiro)'],['nome','🔤 Nome','Ordem alfabética']];
  const filtros=`<div class="ap-filtros ckp-filtros">
    <div class="campo"><label>Escopo</label><div class="ckp-chips">${chip('ckp-esc','meus',`🙋 Os que gerencio (${e.meus.length})`,e.escopo==='meus','Os projetos em que você é gerente (cadastre na ficha do 📁 projeto › 🧭 Gerentes)')}
      ${chip('ckp-esc','todos','👥 Todos',e.escopo==='todos','Todos os projetos — qualquer pessoa identificada vê; nenhum valor em R$')}</div></div>
    <div class="campo"><label for="ckp-cat">Categoria</label><select id="ckp-cat"><option value="">todas</option>${cats.map(x=>`<option value="${escA(x)}" ${c.cat===x?'selected':''}>${esc(x)}</option>`).join('')}</select></div>
    ${e.escopo==='todos'?`<div class="campo"><label for="ckp-ger">Gerente</label><select id="ckp-ger"><option value="">todos</option>${gers.map(([id,n])=>`<option value="${escA(id)}" ${c.ger===id?'selected':''}>${esc(n)}</option>`).join('')}</select></div>`:''}
    <div class="campo"><label>Ordem</label><div class="ckp-chips">${ords.map(x=>chip('ckp-ord',x[0],x[1],c.ord===x[0],x[2])).join('')}</div></div>
    <div class="campo"><label>&nbsp;</label><div class="ckp-chips"><button type="button" class="btn" data-ckp-rel="1" ${(c.srs.carr||c.an.carr)?'disabled':''} data-tip="Reler todas as fontes sem o cache">${(c.srs.carr||c.an.carr)?'↻ lendo…':'↻ Atualizar'}</button>
      <button type="button" class="btn" data-ckp-copia="1" data-tip="Copia uma linha por projeto (sem valores em R$) para colar na reunião ou no chat">📋 Copiar</button></div></div></div>`;
  const falhas=CKP_FONTES.filter(([id])=>S[id]&&S[id].s==='erro');
  const faixa=falhas.length?`<div class="ckp-fontes" role="alert">${falhas.map(([id,rot])=>`<span data-ckp-fonte="${id}">⚠ ${esc(rot)}: ${esc(S[id].msg||'falhou')} <button type="button" class="btn" data-ckp-retry="${id}">Tentar de novo</button></span>`).join(' ')}</div>`:'';
  const an=c.an.m[ckpAnChave(e)]; const trunc=!!(an&&an.dados&&an.dados.meta&&an.dados.meta.truncado&&an.dados.meta.truncado.abertos);
  const avisos=[];
  if(e.semGerencia) avisos.push('Você não é gerente de nenhum projeto (📁 ficha do projeto › 🧭 Gerentes) — mostrando todos.');
  if(trunc) avisos.push('⚠ O servidor cortou a lista de tickets abertos (são muitos): os números podem estar abaixo do real.');
  if(c.srs.dados&&c.srs.dados.truncado) avisos.push('⚠ Há mais situações salvas do que a tela lê de uma vez.');
  if(S.horas.s==='ok'&&S.horas.planoErro) avisos.push(`⚠ Os planos da semana não foram lidos (${S.horas.planoErro}) — as horas aparecem sem comparação.`);
  const ems=[c.srs.dados&&c.srs.em, an&&an.dados&&an.em].filter(Boolean); const lido=ems.length?new Date(Math.min(...ems)).toLocaleTimeString('pt-BR',{ hour:'2-digit', minute:'2-digit', timeZone:'America/Sao_Paulo' }):'';
  const jan=(typeof srhJanela==='function')?srhJanela(F.hoje,''):null;
  const sub=`${e.escopo==='meus'?'os projetos que você gerencia':'todos os projetos'} · o mais urgente primeiro${lido?` · lido às ${lido}`:''}`;
  let corpo;
  if(!ls.length){
    const carregando=(S.srs.s==='carr'&&S.an.s==='carr');
    corpo=`<div class="estado ckp-vazio">${carregando?'Lendo os projetos…':(c.cat||c.ger?'Nenhum projeto com esses filtros.':(e.escopo==='meus'?'Você ainda não é gerente de nenhum projeto — cadastre na ficha do 📁 projeto (🧭 Gerentes) ou veja 👥 Todos.':'Nenhum projeto encontrado.'))}</div>`;
  } else {
    corpo=`<div class="scroll-x"><table class="ckp-tab"><thead><tr><th>Projeto</th><th>Semáforo</th><th>Status report</th><th>Vencidos</th><th>Parados</th><th>Bloqueios</th><th data-tip="${escA(jan?`Semana de ${dataBR(jan.de)} até ${dataBR(jan.ate)}`:'')}">Horas da semana</th><th>Consumo</th><th>Por quê</th></tr></thead>
      <tbody>${ls.map(l=>ckpLinhaHTML(l,S,F.N)).join('')}</tbody></table></div>`;
  }
  const rodape=`<div class="muted small ckp-rodape">Urgência = soma de pesos (bloqueio vencido 100 · semáforo vermelho 90 · bloqueio crítico 80 · vencidos 60+ · nunca atualizado 55 · status report ≥ 5 d.u. 50+ · …) — passe o mouse no motivo para ver a conta. Dado que não chegou aparece como … (lendo) ou ? (falhou), nunca como 0.${F.foto?'':' O consumo vem da foto de sexta do 📊 Relatório semanal.'}</div>`;
  cont.replaceChildren(el(`<div class="ckp-tela"><div class="card full ckp-topo"><h2>🧭 Meus projetos <span>${esc(sub)}</span></h2>${filtros}${avisos.map(a=>`<div class="ckp-aviso">${esc(a)}</div>`).join('')}${faixa}${kpis}</div>
    <div class="card full ckp-lista">${corpo}${rodape}</div></div>`));
  c.ult=ckpAssin();
  ckpFocoRestaura(foco);
  estadoParaURL();
  if(typeof renderAbas==='function'){ try{ renderAbas(); }catch(er){} }   // o contador da aba segue o escopo escolhido (o clique não passa pelo render())
}

// ---------------------------------------------------------------- navegação: cada número abre a tela já no projeto
function ckpIr(k, dest){
  k=String(k||'').toUpperCase(); if(!k) return;
  // 📁 o projeto clicado vira o projeto em foco (02c): ficha, cronograma, status report e pendências o acompanham
  if(dest==='gp'){ pfSet(k,{ gp:true }); vaiPara('gp'); }
  else if(dest==='bloqueios'){ const b=estado.bq; b.escopo='time'; b.fil={ papel:'', proj:k, nivel:'', venc:false, q:'' }; b.foco=''; vaiPara('bloqueios'); }
  else if(dest==='horas'){ pfSet(k); srhEstado().aberto=true; vaiPara('statusrep'); }
  else { pfSet(k); vaiPara('statusrep'); }
}
function ckpCopia(){
  const { F, o, e }=ckpFontes(); const ls=ckpLinhas(F,Object.assign({},o,{ ger:e.escopo==='todos'?o.ger:'' }));
  const txt=ckpTexto(ls,F.hoje,e.escopo==='meus'?'os que gerencio':'todos os projetos');
  if(typeof gpCopia==='function') gpCopia(txt,'📋 Copiado — cole na reunião de status ou no chat.');
  else if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(()=>toast('📋 Copiado.','ok')).catch(()=>{});
}

// ---------------------------------------------------------------- listeners desta tela
document.getElementById('conteudo').addEventListener('click',(ev)=>{
  if(estado.vista!=='cockpit') return;
  const cl=(s)=>ev.target.closest&&ev.target.closest(s); const c=ckpEstado();
  const ap=cl('[data-ckp-apontar]'); if(ap){ vaiPara('apontar'); return; }
  const es=cl('[data-ckp-esc]'); if(es){ c.escopo=es.getAttribute('data-ckp-esc')==='todos'?'todos':'meus'; if(c.escopo==='meus') c.ger=''; renderCockpit(); return; }
  const od=cl('[data-ckp-ord]'); if(od){ c.ord=od.getAttribute('data-ckp-ord'); renderCockpit(); return; }
  if(cl('[data-ckp-rel]')){ ckpRecarrega(); return; }
  if(cl('[data-ckp-copia]')){ ckpCopia(); return; }
  const rt=cl('[data-ckp-retry]'); if(rt){ ckpTenta(rt.getAttribute('data-ckp-retry')); return; }
  const ir=cl('[data-ckp-ir]'); if(ir){ const tr=ir.closest('tr[data-ckp-p]'); if(tr) ckpIr(tr.getAttribute('data-ckp-p'),ir.getAttribute('data-ckp-ir')); return; }
});
document.getElementById('conteudo').addEventListener('change',(ev)=>{
  if(estado.vista!=='cockpit') return; const t=ev.target; if(!t||!t.id) return; const c=ckpEstado();
  if(t.id==='ckp-cat'){ c.cat=t.value; renderCockpit(); } else if(t.id==='ckp-ger'){ c.ger=t.value; renderCockpit(); }
});
document.getElementById('conteudo').addEventListener('keydown',(ev)=>{
  if(estado.vista!=='cockpit'||ev.key!=='Enter') return;
  const tr=ev.target&&ev.target.matches&&ev.target.matches('tr[data-ckp-p]')?ev.target:null; if(!tr) return;
  ev.preventDefault(); ckpIr(tr.getAttribute('data-ckp-p'),'statusrep');
});
