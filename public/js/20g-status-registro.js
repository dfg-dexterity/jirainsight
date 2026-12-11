// Jira Insights · 20g · 📌 REGISTRO SEMANAL DO STATUS REPORT (2026-12-11, a pedido do usuário: "no status report você possa registrar um
// resumo do status report — principais riscos, atividades para a próxima semana — tudo isso deve ficar gravado para consultas posteriores").
// ---------------------------------------------------------------------------------------------------------------------------------
// A SITUAÇÃO do projeto (`sr_<KEY>`, 20c) é uma linha que cada "Salvar" sobrescreve. Aqui mora o REGISTRO: UM por projeto e por semana
// (seg → dom), feito pelo botão 📌 Registrar, refazível na semana corrente e na anterior (a anterior fica marcada como retroativa) e
// consultável depois (abrir, comparar com o anterior, copiar, imprimir). O servidor é o api/_lib/statusRegistro.js (`?srreg`); nada vai
// para a `cfg`. Registrar TAMBÉM atualiza a situação do projeto, salvo a caixa desmarcada (o servidor confere a versão dela: conflito = nada gravado).
// Ganchos no 20c (uma linha cada, com guarda `typeof`): `srrSecaoHTML(c)` no renderSr, `srrFocoGuarda/Restaura` em volta do replaceChildren e
// `srrLinhaUltimo()` no 📋 Copiar. URL: `srw=AAAA-MM-DD` = registro aberto (29-url-topo.js).
// Regras: (1) o formulário NUNCA é redesenhado sob quem digita — `input` só copia para `estado.srr.rasc`, e todo redesenho devolve foco e cursor;
// (2) salvar liga o botão como ocupado ANTES de qualquer await e reusa o mesmo `idem` depois de falha de rede (um registro, nunca dois);
// (3) leitura que chega depois de um await confere `estado.vista==='statusrep' && srProjAtual()===proj`; (4) dado faltando (null) nunca vira 0;
// (5) risco leva nível em TEXTO + ícone (nunca só cor); (6) nenhum R$ e nenhum accountId na tela ou no texto copiado.
const SRR_TTL_MS=5*60*1000;
const SRR_RE_SEM=/^\d{4}-\d{2}-\d{2}$/;
const SRR_SEM={ verde:{ic:'🟢',rot:'No rumo'}, amarelo:{ic:'🟡',rot:'Atenção'}, vermelho:{ic:'🔴',rot:'Crítico'} };
const SRR_NIVEIS={ alto:{ic:'🔴',rot:'Alto'}, medio:{ic:'🟡',rot:'Médio'}, baixo:{ic:'🟢',rot:'Baixo'} };
const SRR_NUM_ROT={ vencidos:'⏰ vencidos', semana:'📅 esta semana', proxima:'📅 próxima semana', bugs:'🐞 bugs abertos', mudos:'🔇 sem status report', total:'📦 itens no relatório' };
const SRR_NUM_CHAVES=['vencidos','semana','proxima','bugs','mudos','total'];
const SRR_MAX_RISCOS=12;
const SRR_MAX_ATIV=20;
const SRR_N_FAIXA=12;
estado.srr=estado.srr||{ idk:'', proj:'', carr:{}, lista:{}, um:{}, rasc:null, rasc0:'', form:false, refaz:false, ver:'', cmp:false, salvando:false, todas:false, fb:'', conf:null, idem:'', prepSeq:0 };
const srrSt=()=>estado.srr;
let SRR_FID=0;   // id do formulário aberto (estado.srr.fid): a resposta de um envio só mexe no formulário se ele ainda é o MESMO

// ------------------------------------------------------------------ puras (testáveis em node + vm)
const srrNorm=(t)=>String(t==null?'':t).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const srrDm=(iso)=>SRR_RE_SEM.test(String(iso||''))?`${iso.slice(8,10)}/${iso.slice(5,7)}`:'';
const srrDmA=(iso)=>SRR_RE_SEM.test(String(iso||''))?`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`:'';
function srrQuando(iso){ const t=Date.parse(iso||''); if(!Number.isFinite(t)) return '';
  try{ return new Date(t).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(',',''); }catch(e){ return ''; } }
function srrAdd(iso,n){ const [y,m,d]=String(iso).split('-').map(Number); return new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10); }
// Segunda-feira da semana de uma data AAAA-MM-DD ('' se inválida).
function srrSegunda(iso){
  if(!SRR_RE_SEM.test(String(iso||''))) return '';
  const [y,m,d]=iso.split('-').map(Number); const dt=new Date(Date.UTC(y,m-1,d));
  if(dt.toISOString().slice(0,10)!==iso) return '';
  dt.setUTCDate(dt.getUTCDate()-((dt.getUTCDay()+6)%7)); return dt.toISOString().slice(0,10);
}
// As duas semanas que aceitam registro: a corrente e a anterior (segundas). Pura.
function srrSemanaRef(hoje){ const c=srrSegunda(hoje); return c?{ corrente:c, anterior:srrAdd(c,-7) }:{ corrente:'', anterior:'' }; }
// "texto de riscos" da situação (uma linha = um risco; o formato "[ALTO] risco — ação (quem)" que o servidor escreve volta inteiro). Pura.
function srrRiscosDeTexto(txt){
  const out=[];
  String(txt==null?'':txt).split(/\r?\n/).forEach((l0)=>{
    let l=l0.replace(/^\s*(?:[-•*·–]|\d+[.)])\s+/,'').trim(); if(!l) return;
    let nivel='medio', acao='', quem='', estr=false;
    const m=/^\[(alto|m[eé]dio|baixo)\]\s*/i.exec(l);
    if(m){ estr=true; const n=srrNorm(m[1]); nivel=n==='alto'?'alto':(n==='baixo'?'baixo':'medio'); l=l.slice(m[0].length).trim(); }
    if(estr){
      const q=/\s*\(([^()]{1,80})\)\s*$/.exec(l); if(q){ quem=q[1].trim(); l=l.slice(0,q.index).trim(); }
      const i=l.indexOf(' — '); if(i>0){ acao=l.slice(i+3).trim(); l=l.slice(0,i).trim(); }
    }
    if(l) out.push({ t:l.slice(0,300), nivel, acao:acao.slice(0,300), quem:quem.slice(0,80) });
  });
  return out.slice(0,SRR_MAX_RISCOS);
}
// Atividades da próxima semana: os próximos passos da situação + os itens que vencem na próxima semana. Sem repetir chave nem texto; até 20. Pura.
function srrSugereAtividades(c,cab){
  const out=[]; const vk=new Set(); const vt=new Set();
  const add=(a)=>{ const t=String(a.t||'').trim().slice(0,200); if(!t||out.length>=SRR_MAX_ATIV) return;
    const k=String(a.k||''); const nt=srrNorm(t); if((k&&vk.has(k))||vt.has(nt)) return;
    if(k) vk.add(k); vt.add(nt);
    const o={ t, quando:SRR_RE_SEM.test(String(a.quando||''))?a.quando:'', quem:String(a.quem||'').slice(0,80) }; if(k) o.k=k; out.push(o); };
  (cab&&Array.isArray(cab.proximos)?cab.proximos:[]).forEach((p)=>{ if(p&&typeof p==='object'&&p.t) add({ t:p.t, quando:p.quando, quem:p.quem }); });
  const cc=c||{};
  const base=Array.isArray(cc.todos)?cc.todos.filter((t)=>t&&t.venc&&t.venc>cc.fimSemana&&t.venc<=cc.ate):((cc.g&&Array.isArray(cc.g.proxima))?cc.g.proxima:[]);
  base.slice().sort((a,b)=>(a.venc<b.venc?-1:a.venc>b.venc?1:0)||String(a.k).localeCompare(String(b.k)))
    .forEach((t)=>add({ t:`${t.k}${t.resumo?` — ${t.resumo}`:''}`, quando:t.venc, quem:t.resp||'', k:t.k }));
  return out;
}
// Os números do momento (da lista da TELA, sem os filtros de pessoa/"só sem status report"). null = não informado, nunca 0. Pura.
function srrNumeros(c,horas){
  const o={ vencidos:null, semana:null, proxima:null, bugs:null, mudos:null, total:null, horas:null };
  const cc=c||{};
  if(Array.isArray(cc.todos)&&typeof srGrupos==='function'){
    const g=srGrupos(cc.todos,cc.hoje,cc.fimSemana,cc.ate);
    o.vencidos=g.vencidos.length; o.semana=g.semana.length; o.proxima=g.proxima.length; o.bugs=g.bugs.length; o.total=cc.todos.length;
    if(typeof srSemSR==='function') o.mudos=cc.todos.filter((t)=>srSemSR(t,cc)).length;
  } else if(cc.kpis&&typeof cc.kpis==='object'){
    ['vencidos','semana','proxima','bugs','mudos'].forEach((k)=>{ if(Number.isInteger(cc.kpis[k])) o[k]=cc.kpis[k]; });
    if(Array.isArray(cc.itens)) o.total=cc.itens.length;
  }
  if(horas&&typeof horas==='object'){ const p=Number(horas.plan); const r=Number(horas.real);
    if((horas.plan!=null&&Number.isFinite(p))||(horas.real!=null&&Number.isFinite(r))) o.horas={ plan:(horas.plan!=null&&Number.isFinite(p))?Math.round(p*100)/100:null, real:(horas.real!=null&&Number.isFinite(r))?Math.round(r*100)/100:null }; }
  return o;
}
// Rascunho de um registro NOVO: semáforo = o manual da situação (senão o sugerido), resumo da situação, riscos do registro anterior (senão do texto da
// situação), atividades sugeridas. `ant` = `dados` do registro anterior (ou null). Pura.
function srrRascunhoDe(c,cab,ant){
  const cb=(cab&&typeof cab==='object')?cab:{};
  const manual=SRR_SEM[cb.saude]?cb.saude:'';
  const auto=(c&&c.auto&&SRR_SEM[c.auto.saude])?c.auto.saude:'verde';
  const rs=(ant&&Array.isArray(ant.riscos)&&ant.riscos.length)
    ?ant.riscos.map((x)=>({ t:String(x.t||''), nivel:SRR_NIVEIS[x.nivel]?x.nivel:'medio', acao:String(x.acao||''), quem:String(x.quem||'') })).slice(0,SRR_MAX_RISCOS)
    :srrRiscosDeTexto(cb.riscos);
  return { sem:'', baseReg:'', saude:manual||auto, saudeOrigem:manual?'manual':'auto', resumo:String(cb.resumo||''), feito:'', riscos:rs,
    atividades:srrSugereAtividades(c,cb), atualizaSit:true };
}
// Rascunho para REFAZER um registro já gravado (`dados` do servidor). Pura.
function srrRascunhoDoRegistro(reg,rev){
  const r=(reg&&typeof reg==='object')?reg:{};
  return { sem:String(r.sem||''), baseReg:String(rev||''), saude:SRR_SEM[r.saude]?r.saude:'verde', saudeOrigem:r.saudeOrigem==='auto'?'auto':'manual', resumo:String(r.resumo||''), feito:String(r.feito||''),
    riscos:(Array.isArray(r.riscos)?r.riscos:[]).map((x)=>({ t:String(x.t||''), nivel:SRR_NIVEIS[x.nivel]?x.nivel:'medio', acao:String(x.acao||''), quem:String(x.quem||'') })),
    atividades:(Array.isArray(r.atividades)?r.atividades:[]).map((a)=>{ const o={ t:String(a.t||''), quando:String(a.quando||''), quem:String(a.quem||'') }; if(a.k) o.k=String(a.k); return o; }), atualizaSit:true };
}
// Compara o registro ANTERIOR (`ant`) com o ATUAL (`atu`): riscos novos / encerrados / mantidos (por texto normalizado), as atividades que a anterior
// planejou e SEGUEM planejadas no atual, as novas, o semáforo e a variação de cada número (null de qualquer lado = sem variação). Pura.
function srrDif(ant,atu){
  const A=(ant&&typeof ant==='object')?ant:{}; const B=(atu&&typeof atu==='object')?atu:{};
  const rA=Array.isArray(A.riscos)?A.riscos:[]; const rB=Array.isArray(B.riscos)?B.riscos:[];
  const nA=new Set(rA.map((x)=>srrNorm(x.t))); const nB=new Set(rB.map((x)=>srrNorm(x.t)));
  const aA=Array.isArray(A.atividades)?A.atividades:[]; const aB=Array.isArray(B.atividades)?B.atividades:[];
  const chaveAtiv=(a)=>(a.k?`k:${a.k}`:`t:${srrNorm(a.t)}`);
  const kB=new Set(aB.map(chaveAtiv)); const tB=new Set(aB.map((a)=>srrNorm(a.t))); const kA=new Set(aA.map(chaveAtiv)); const tA=new Set(aA.map((a)=>srrNorm(a.t)));
  const nums={};
  const nuA=(A.numeros&&typeof A.numeros==='object')?A.numeros:{}; const nuB=(B.numeros&&typeof B.numeros==='object')?B.numeros:{};
  SRR_NUM_CHAVES.forEach((k)=>{ const a=Number.isFinite(nuA[k])?nuA[k]:null; const b=Number.isFinite(nuB[k])?nuB[k]:null; nums[k]={ a, b, d:(a==null||b==null)?null:b-a }; });
  const hA=nuA.horas&&typeof nuA.horas==='object'?nuA.horas:null; const hB=nuB.horas&&typeof nuB.horas==='object'?nuB.horas:null;
  const hd=(k)=>{ const a=hA&&Number.isFinite(hA[k])?hA[k]:null; const b=hB&&Number.isFinite(hB[k])?hB[k]:null; return { a, b, d:(a==null||b==null)?null:Math.round((b-a)*100)/100 }; };
  nums.horasPlan=hd('plan'); nums.horasReal=hd('real');
  return {
    saude:{ a:A.saude||'', b:B.saude||'', mudou:!!(A.saude&&B.saude&&A.saude!==B.saude) },
    riscos:{ novos:rB.filter((x)=>!nA.has(srrNorm(x.t))), encerrados:rA.filter((x)=>!nB.has(srrNorm(x.t))), mantidos:rB.filter((x)=>nA.has(srrNorm(x.t))) },
    atividades:{ planejadas:aA, seguem:aA.filter((a)=>kB.has(chaveAtiv(a))||tB.has(srrNorm(a.t))), novas:aB.filter((a)=>!kA.has(chaveAtiv(a))&&!tA.has(srrNorm(a.t))) },
    numeros:nums };
}
// O texto do 📋 Copiar de um registro (sem R$, sem accountId; número nulo não aparece). Pura.
function srrTexto(reg){
  const r=(reg&&typeof reg==='object')?reg:{};
  const s=SRR_SEM[r.saude]||{ ic:'⚪', rot:'sem semáforo' };
  const L=[`📌 Registro do status report — ${r.proj||''} — semana de ${srrDmA(r.de||r.sem)} a ${srrDmA(r.ate)}`];
  L.push(`Semáforo: ${s.ic} ${s.rot}${r.saudeOrigem==='auto'?` (sugerido pelos números${r.saudeAuto&&r.saudeAuto.motivo?`: ${r.saudeAuto.motivo}`:''})`:' (manual)'}`);
  const por=(r.por&&typeof r.por==='object')?r.por.nome:r.por;
  L.push(`Registrado${por?` por ${por}`:''}${r.em?` em ${srrQuando(r.em)}`:''}${r.retro?' — retroativo (feito depois do fim da semana)':''}${r.n>1?` — regravado ${r.n-1} vez${r.n-1>1?'es':''}`:''}`);
  if(r.resumo) L.push('',`Resumo: ${r.resumo}`);
  if(r.feito) L.push('',`✅ O que foi feito: ${r.feito}`);
  const rs=Array.isArray(r.riscos)?r.riscos:[];
  if(rs.length){ L.push('','⚠ Principais riscos:'); rs.forEach((x)=>L.push(`• [${(SRR_NIVEIS[x.nivel]||SRR_NIVEIS.medio).rot.toUpperCase()}] ${x.t}${x.acao?` — ação: ${x.acao}`:''}${x.quem?` (${x.quem})`:''}`)); }
  const as=Array.isArray(r.atividades)?r.atividades:[];
  if(as.length){ L.push('','🎯 Atividades da próxima semana:'); as.forEach((a)=>L.push(`• ${a.t}${a.quando?` — ${srrDm(a.quando)}`:''}${a.quem?` — ${a.quem}`:''}`)); }
  const n=(r.numeros&&typeof r.numeros==='object')?r.numeros:null;
  if(n){ const p=[]; SRR_NUM_CHAVES.forEach((k)=>{ if(Number.isFinite(n[k])&&k!=='total') p.push(`${SRR_NUM_ROT[k]} ${n[k]}`); });
    if(n.horas&&(Number.isFinite(n.horas.real)||Number.isFinite(n.horas.plan))) p.push(`⏱ ${Number.isFinite(n.horas.real)?`${n.horas.real} h apontadas`:'—'}${Number.isFinite(n.horas.plan)?` de ${n.horas.plan} h planejadas`:''}`);
    if(p.length) L.push('',`Números do momento: ${p.join(' · ')}`); }
  return L.join('\n');
}

// ------------------------------------------------------------------ estado, identidade e leitura
const srrIdk=()=>{ const id=(typeof idApontar==='function')?idApontar():null; return id?String(id.accountId||id.email||''):''; };
// Zera o que é de outra identidade ou de outro projeto (o cache por projeto fica).
function srrGuarda(proj){
  const S=estado.srr; const idk=srrIdk();
  if(S.idk!==idk){ if(S.idk){ S.carr={}; S.lista={}; S.um={}; S.fid=0; S.rasc=null; S.rasc0=''; S.form=false; S.refaz=false; S.ver=''; S.cmp=false; S.fb=''; S.conf=null; S.todas=false; } S.idk=idk; }
  if(S.proj&&S.proj!==proj){ S.fid=0; S.rasc=null; S.rasc0=''; S.form=false; S.refaz=false; S.ver=''; S.cmp=false; S.fb=''; S.conf=null; S.todas=false; S.prepSeq++; }
  S.proj=proj;
}
const srrVivo=(proj)=>estado.vista==='statusrep'&&typeof srProjAtual==='function'&&srProjAtual()===proj;
const srrNovoIdem=()=>{ const a=new Uint8Array(12); try{ crypto.getRandomValues(a); }catch(e){ for(let i=0;i<12;i++) a[i]=Math.floor(Math.random()*256); } return 'srr'+Array.from(a,(b)=>b.toString(16).padStart(2,'0')).join(''); };
function srrAbertas(proj){ const L=estado.srr.lista[proj]; if(L&&Array.isArray(L.abertas)&&L.abertas.length) return L.abertas; const r=srrSemanaRef(hojeSP()); return [r.corrente,r.anterior]; }
// Lista dos registros (índice) do projeto: uma leitura em voo por projeto, TTL 5 min, falha NÃO insiste sozinha (o botão tenta de novo).
function srrCarregaLista(proj,forca){
  const S=estado.srr; if(!proj||!srrIdk()) return;
  const L=S.lista[proj];
  if(!forca&&L&&(L.estado==='erro'||L.estado==='carr'||(L.estado==='ok'&&(Date.now()-L.em)<SRR_TTL_MS))) return;
  if(S.carr['l'+proj]) return;
  const idk=srrIdk(); S.carr['l'+proj]=true;
  if(!L||L.estado!=='ok') S.lista[proj]={ estado:'carr', itens:[], abertas:[], em:0, erro:'' };
  fetch(`/api/config?srreg=${encodeURIComponent(proj)}`,{ headers:mpHeaders() }).then((r)=>r.json().catch(()=>null)).then((j)=>{
    delete S.carr['l'+proj]; if(idk!==srrIdk()) return;
    if(!j||j.ok===false||j.erro||!Array.isArray(j.itens)) S.lista[proj]={ estado:'erro', itens:[], abertas:[], em:Date.now(), erro:(j&&j.erro)||'resposta inválida' };
    else S.lista[proj]={ estado:'ok', itens:j.itens.filter((x)=>x&&SRR_RE_SEM.test(String(x.sem||''))), abertas:Array.isArray(j.abertas)?j.abertas:[], em:Date.now(), erro:'' };
    if(srrVivo(proj)){ srrPintaTopo(); if(estado.srr.ver) srrPintaCorpo(); }
  }).catch((e)=>{
    delete S.carr['l'+proj]; if(idk!==srrIdk()) return;
    S.lista[proj]={ estado:'erro', itens:[], abertas:[], em:Date.now(), erro:humanizaErro(e) };
    if(srrVivo(proj)) srrPintaTopo();
  });
}
// Um registro (semana). Devolve uma promessa que SEMPRE resolve com a entrada { estado:'ok'|'erro', rev, dados, erro } (ou null se a identidade mudou).
function srrLeUm(proj,sem,forca){
  const S=estado.srr; const k=`${proj}|${sem}`; const e0=S.um[k];
  if(!forca&&e0&&e0.estado==='ok'&&(Date.now()-e0.em)<SRR_TTL_MS) return Promise.resolve(e0);
  if(S.carr['u'+k]) return S.carr['u'+k];
  const idk=srrIdk();
  if(!e0||e0.estado!=='ok') S.um[k]={ estado:'carr', em:0 };
  const p=fetch(`/api/config?srreg=${encodeURIComponent(proj)}&sem=${encodeURIComponent(sem)}`,{ headers:mpHeaders() }).then((r)=>r.json().catch(()=>null)).then((j)=>{
    delete S.carr['u'+k]; if(idk!==srrIdk()) return null;
    if(!j||j.ok===false||j.erro) S.um[k]={ estado:'erro', erro:(j&&j.erro)||'resposta inválida', em:Date.now() };
    else S.um[k]={ estado:'ok', rev:String(j.rev||''), dados:(j.dados&&typeof j.dados==='object')?j.dados:null, em:Date.now() };
    return S.um[k];
  }).catch((e)=>{ delete S.carr['u'+k]; if(idk!==srrIdk()) return null; S.um[k]={ estado:'erro', erro:humanizaErro(e), em:Date.now() }; return S.um[k]; });
  S.carr['u'+k]=p; return p;
}
// Aplica um registro gravado/lido ao índice em memória (mesmo item por semana; ordem decrescente).
function srrAplicaLista(proj,reg){
  const S=estado.srr; if(!reg||!SRR_RE_SEM.test(String(reg.sem||''))) return;
  const L=S.lista[proj]=S.lista[proj]||{ estado:'ok', itens:[], abertas:[], em:Date.now(), erro:'' };
  if(L.estado!=='ok'){ L.estado='ok'; L.erro=''; L.itens=[]; L.em=Date.now(); }
  if(!L.abertas||!L.abertas.length){ const r=srrSemanaRef(hojeSP()); L.abertas=[r.corrente,r.anterior]; }
  const item={ sem:reg.sem, em:String(reg.em||''), por:(reg.por&&typeof reg.por==='object')?String(reg.por.nome||''):String(reg.por||''), saude:String(reg.saude||''),
    nR:(reg.riscos||[]).length, nA:(reg.atividades||[]).length, n:Number(reg.n)||1 };
  L.itens=[...L.itens.filter((x)=>x.sem!==reg.sem),item].sort((a,b)=>(a.sem<b.sem?1:a.sem>b.sem?-1:0));
}

// ------------------------------------------------------------------ desenho
const srrBadge=(s)=>{ const x=SRR_SEM[s]; return x?`${x.ic} ${esc(x.rot)}`:'⚪ sem semáforo'; };
function srrTopoHTML(proj){
  const S=estado.srr; const L=S.lista[proj]; const corr=srrAbertas(proj)[0];
  let msg='';
  if(!L||L.estado==='carr') msg='<span class="muted small">Lendo os registros do projeto…</span>';
  else if(L.estado==='erro') msg=`<span class="srr-erro" role="status">⚠ Não consegui ler os registros (${esc(L.erro)}).</span> <button type="button" class="btn" data-srr-recarrega="1">Tentar de novo</button>`;
  else { const it=L.itens.find((x)=>x.sem===corr);
    msg=it?`<span class="srr-ok" role="status">✔ Esta semana (${esc(srrDm(corr))}) já foi registrada${it.por?` por <b>${esc(it.por)}</b>`:''}${it.em?` em ${esc(srrQuando(it.em))}`:''}${it.n>1?` · regravada ${it.n-1}×`:''}.</span>`
      :`<span class="srr-pend" role="status">⚠ Esta semana (${esc(srrDm(corr))}) ainda sem registro.</span>`; }
  const ja=!!(L&&L.estado==='ok'&&L.itens.some((x)=>x.sem===corr));
  const desliga=(!L||L.estado==='carr'||S.form)?'disabled':'';
  return `<div class="srr-topo-l">${msg}<button type="button" class="btn primario" data-srr-registrar="1" ${desliga} data-tip="Guarda o status report DESTA semana (semáforo, resumo, riscos e atividades da próxima semana) para consulta depois — e atualiza a situação do projeto">${ja?'📌 Refazer o registro da semana':'📌 Registrar o status report da semana'}</button></div>`;
}
function srrFaixaHTML(proj){
  const S=estado.srr; const L=S.lista[proj]; if(!L||L.estado!=='ok') return '';
  if(!L.itens.length) return '<div class="muted small srr-vazio">Nenhum registro guardado ainda — o primeiro aparece aqui, uma bolinha por semana.</div>';
  const mostra=S.todas?L.itens:L.itens.slice(0,SRR_N_FAIXA);
  const bt=mostra.map((x)=>{ const sm=SRR_SEM[x.saude]; const rot=sm?sm.rot:'sem semáforo';
    return `<button type="button" class="srr-sem${S.ver===x.sem?' on':''}" data-srr-sem="${escA(x.sem)}" aria-pressed="${S.ver===x.sem?'true':'false'}" aria-label="${escA(`Registro da semana de ${srrDm(x.sem)}: ${rot}${x.por?`, por ${x.por}`:''}`)}" title="${escA(`${rot}${x.por?` · ${x.por}`:''}${x.em?` · ${srrQuando(x.em)}`:''} · ${x.nR} risco(s) · ${x.nA} atividade(s)`)}"><span aria-hidden="true">${sm?sm.ic:'⚪'}</span> sem. ${esc(srrDm(x.sem))}</button>`; }).join('');
  const mais=L.itens.length>SRR_N_FAIXA?`<button type="button" class="btn srr-todas" data-srr-todas="1">${S.todas?'mostrar só as 12 últimas':`ver todas (${L.itens.length})`}</button>`:'';
  return `<div class="srr-linha" role="group" aria-label="Registros por semana">${bt}${mais}</div>`;
}
const srrNomesDo=(c)=>{ try{ const pes=srPessoasDo(c); return [...new Set([...pes.proj,...pes.outras].map((a)=>pes.todas[a]).filter(Boolean))]; }catch(e){ return []; } };
function srrNumsHTML(num){
  const p=[]; SRR_NUM_CHAVES.forEach((k)=>{ if(k==='total') return; p.push(`<span class="srr-n" data-srr-num="${k}">${esc(SRR_NUM_ROT[k])} <b>${num[k]==null?'—':num[k]}</b></span>`); });
  if(num.horas) p.push(`<span class="srr-n" data-srr-num="horas">⏱ <b>${num.horas.real==null?'—':num.horas.real} h</b> apontadas${num.horas.plan!=null?` de ${num.horas.plan} h planejadas`:''}</span>`);
  return p.join(' ');
}
function srrFormHTML(c,proj){
  const S=estado.srr; const r=S.rasc;
  if(!r) return '<div class="srr-form srr-carr muted small" role="status" id="srr-form-carr">Lendo os registros anteriores para pré-preencher… <button type="button" class="btn" id="srr-cancelar">Cancelar</button></div>';
  const ab=srrAbertas(proj); const nomes=srrNomesDo(c);
  const optSem=ab.map((w,i)=>`<option value="${escA(w)}" ${r.sem===w?'selected':''}>${i===0?'Esta semana':'Semana anterior'} — ${esc(srrDm(w))} a ${esc(srrDm(srrAdd(w,6)))}</option>`).join('');
  const retro=r.sem&&r.sem!==ab[0];
  const sv=r.saudeOrigem==='auto'?'':r.saude;
  const optSaude=`<option value="" ${sv===''?'selected':''}>automático (sugerido: ${SRR_SEM[c.auto.saude].ic} ${esc(SRR_SEM[c.auto.saude].rot)})</option>`+Object.keys(SRR_SEM).map((k)=>`<option value="${k}" ${sv===k?'selected':''}>${SRR_SEM[k].ic} ${esc(SRR_SEM[k].rot)}</option>`).join('');
  const risco=(x,i)=>`<div class="srr-r" data-srr-risco-i="${i}">
      <input type="text" class="srr-r-t" maxlength="300" value="${escA(x.t)}" placeholder="Qual é o risco" aria-label="Risco ${i+1}" autocomplete="off">
      <select class="srr-r-n" aria-label="Nível do risco ${i+1}">${Object.keys(SRR_NIVEIS).map((k)=>`<option value="${k}" ${x.nivel===k?'selected':''}>${SRR_NIVEIS[k].ic} ${esc(SRR_NIVEIS[k].rot)}</option>`).join('')}</select>
      <input type="text" class="srr-r-a" maxlength="300" value="${escA(x.acao)}" placeholder="Ação / mitigação" aria-label="Ação do risco ${i+1}" autocomplete="off">
      <input type="text" class="srr-r-q" maxlength="80" value="${escA(x.quem)}" list="srr-pessoas" placeholder="Quem" aria-label="Quem cuida do risco ${i+1}" autocomplete="off">
      <button type="button" class="gp-mini" data-srr-risco-rm="${i}" aria-label="Remover o risco ${i+1}" data-tip="Remover este risco">✕</button></div>`;
  const ativ=(x,i)=>`<div class="srr-a" data-srr-ativ-i="${i}" ${x.k?`data-k="${escA(x.k)}"`:''}>
      <input type="text" class="srr-a-t" maxlength="200" value="${escA(x.t)}" placeholder="O que vai acontecer na próxima semana" aria-label="Atividade ${i+1}" autocomplete="off">
      <input type="date" class="srr-a-q" value="${escA(x.quando)}" aria-label="Data da atividade ${i+1}">
      <input type="text" class="srr-a-w" maxlength="80" value="${escA(x.quem)}" list="srr-pessoas" placeholder="Quem" aria-label="Quem faz a atividade ${i+1}" autocomplete="off">
      <button type="button" class="gp-mini" data-srr-ativ-rm="${i}" aria-label="Remover a atividade ${i+1}" data-tip="Remover esta atividade">✕</button></div>`;
  const cf=S.conf?`<div class="sr-conflito srr-conflito" role="status"><b>⚠ ${esc(S.conf.por||'Outra pessoa')} ${S.conf.onde==='situacao'?'alterou a situação do projeto antes de você':'registrou esta semana antes de você'}${S.conf.em?` (${esc(srrQuando(S.conf.em))})`:''}.</b> ${S.conf.onde==='situacao'?'Nada foi gravado e a tela já mostra a versão dela. ':'Veja o registro dela na faixa acima. '}O que você digitou foi mantido — salve de novo para valer o seu${S.conf.onde==='situacao'?' (ou desmarque "também atualizar a situação")':''}.</div>`:'';
  const num=srrNumeros(c,srrHorasDaTela());
  const sitOk=estado.sr.cabProj===proj&&!estado.sr.cabErro;   // a caixa só vale com a situação LIDA (senão não há versão para conferir)
  return `<div id="srr-form" class="srr-form" role="group" aria-label="Registrar o status report da semana">${cf}
    <datalist id="srr-pessoas">${nomes.map((n)=>`<option value="${escA(n)}"></option>`).join('')}</datalist>
    <div class="srr-cab"><div class="campo"><label for="srr-sem">Semana</label><select id="srr-sem">${optSem}</select></div>
      <div class="campo"><label for="srr-saude">Semáforo</label><select id="srr-saude">${optSaude}</select></div></div>
    ${S.refaz?`<div class="muted small srr-refaz">✏️ Esta semana já tinha registro — o formulário abriu com ele; salvar o substitui (fica anotado quem regravou).</div>`:''}
    ${retro?'<div class="muted small srr-retro">⏪ Semana anterior: o registro fica marcado como <b>retroativo</b> (feito depois do fim da semana).</div>':''}
    <div class="campo"><label for="srr-resumo">Resumo da semana <span class="muted small">— o que o time precisa saber</span></label><textarea id="srr-resumo" rows="3" maxlength="1500">${esc(r.resumo)}</textarea></div>
    <div class="campo"><label for="srr-feito">✅ O que foi feito <span class="muted small">— opcional</span></label><textarea id="srr-feito" rows="3" maxlength="1500">${esc(r.feito)}</textarea></div>
    <div class="campo"><label>⚠ Principais riscos <span class="muted small">— até ${SRR_MAX_RISCOS}; nível, ação e quem cuida</span></label>
      <div class="srr-ls srr-riscos-ls">${r.riscos.map(risco).join('')}</div>
      <button type="button" class="btn" data-srr-risco-add="1">➕ Adicionar risco</button></div>
    <div class="campo"><label>🎯 Atividades da próxima semana <span class="muted small">— até ${SRR_MAX_ATIV}; já vêm os próximos passos da situação e os itens que vencem na próxima semana</span></label>
      <div class="srr-ls srr-ativ-ls">${r.atividades.map(ativ).join('')}</div>
      <button type="button" class="btn" data-srr-ativ-add="1">➕ Adicionar atividade</button> <button type="button" class="btn" data-srr-ativ-sug="1" data-tip="Traz de novo os próximos passos e os itens da próxima semana que ainda não estão na lista — sem apagar o que você digitou">↻ Sugerir de novo</button></div>
    <div class="srr-nums" data-srr-nums="1" aria-label="Números do momento"><b>Números do momento:</b> ${srrNumsHTML(num)}</div>
    <label class="srr-sit"><input type="checkbox" id="srr-atualiza-sit" ${(r.atualizaSit&&sitOk)?'checked':''} ${sitOk?'':'disabled'}> também atualizar a situação do projeto <span class="muted small" id="srr-sit-dica">${sitOk?'(semáforo, resumo, riscos e atividades — o que todo mundo vê no topo)':(estado.sr.cabErro&&estado.sr.cabProj===proj?'— não consegui ler a situação agora, então o registro sai sem atualizá-la (use o ↻ do status report e tente de novo)':'— lendo a situação do projeto…')}</span></label>
    <div class="alx-fb ap-fb${S.fb?' erro':''}" id="srr-fb" role="alert" ${S.fb?'':'hidden'}>${esc(S.fb)}</div>
    <div class="srr-acoes"><button type="button" class="btn primario" id="srr-salvar" ${S.salvando?'disabled':''}>📌 Registrar</button><button type="button" class="btn" id="srr-cancelar">Cancelar</button></div></div>`;
}
const srrHorasDaTela=()=>{ try{ const hx=(typeof srhContexto==='function')?srhContexto():null;
  if(hx&&hx.h&&hx.h.aberto&&hx.c&&typeof srhResumo==='function'){ const r=srhResumo(hx.c);
    // o srhResumo devolve plan:0 quando os planos não foram lidos ou ninguém tem plano: no REGISTRO isso é "não informado" (null), nunca 0 h planejadas
    const temPlano=!!(hx.c.temPlanos&&Array.isArray(hx.c.pessoas)&&hx.c.pessoas.some((p)=>p&&p.temPlano));
    return { plan:temPlano?r.plan:null, real:r.real }; } }catch(e){} return null; };
const srrDeltaTxt=(d)=>d==null?'—':(d>0?`▲ +${d}`:(d<0?`▼ −${Math.abs(d)}`:'= igual'));
function srrDifHTML(dif,ant,atu){
  const li=(x,cls,ic)=>`<li class="${cls}"><span aria-hidden="true">${ic}</span> ${esc(x.t)}${(SRR_NIVEIS[x.nivel])?` <span class="muted small">· ${SRR_NIVEIS[x.nivel].ic} ${esc(SRR_NIVEIS[x.nivel].rot)}</span>`:''}</li>`;
  const r=dif.riscos; const a=dif.atividades;
  const rows=SRR_NUM_CHAVES.filter((k)=>k!=='total').map((k)=>{ const x=dif.numeros[k];
    return `<tr data-srr-d="${k}"><td>${esc(SRR_NUM_ROT[k])}</td><td>${x.a==null?'—':x.a}</td><td>${x.b==null?'—':x.b}</td><td class="srr-d ${x.d>0?'srr-up':(x.d<0?'srr-down':'')}">${esc(srrDeltaTxt(x.d))}</td></tr>`; }).join('');
  const horas=(dif.numeros.horasReal.a!=null||dif.numeros.horasReal.b!=null)?`<tr data-srr-d="horas"><td>⏱ horas apontadas</td><td>${dif.numeros.horasReal.a==null?'—':dif.numeros.horasReal.a}</td><td>${dif.numeros.horasReal.b==null?'—':dif.numeros.horasReal.b}</td><td class="srr-d">${esc(srrDeltaTxt(dif.numeros.horasReal.d))}</td></tr>`:'';
  return `<div class="srr-dif" id="srr-dif" role="region" aria-label="Comparação com o registro anterior"><h4>🔀 Comparado com a semana de ${esc(srrDm(ant.sem))}</h4>
    <p>Semáforo: ${srrBadge(ant.saude)} → ${srrBadge(atu.saude)}${dif.saude.mudou?' <b>(mudou)</b>':' (igual)'}</p>
    <div class="srr-dif-g"><div><h5>⚠ Riscos</h5><ul>${r.novos.map((x)=>li(x,'srr-novo','🆕 novo')).join('')}${r.encerrados.map((x)=>li(x,'srr-fim','✔ encerrado')).join('')}${r.mantidos.map((x)=>li(x,'srr-mant','↻ segue')).join('')}${(r.novos.length+r.encerrados.length+r.mantidos.length)?'':'<li class="muted">nenhum risco em nenhuma das duas semanas</li>'}</ul></div>
      <div><h5>🎯 O que a semana anterior planejou</h5><ul>${a.planejadas.map((x)=>{ const segue=a.seguem.indexOf(x)>=0; return `<li class="${segue?'srr-mant':''}">${esc(x.t)} <span class="muted small">${segue?'↻ segue planejada':'— não se repete nesta semana'}</span></li>`; }).join('')||'<li class="muted">nada planejado</li>'}</ul>
        ${a.novas.length?`<h5>🆕 Atividades novas</h5><ul>${a.novas.map((x)=>`<li class="srr-novo">${esc(x.t)}</li>`).join('')}</ul>`:''}</div></div>
    <table class="srr-tab srr-tab-num"><thead><tr><th>Número</th><th>${esc(srrDm(ant.sem))}</th><th>${esc(srrDm(atu.sem))}</th><th>Variação</th></tr></thead><tbody>${rows}${horas}</tbody></table></div>`;
}
function srrVerHTML(proj){
  const S=estado.srr; const sem=S.ver; const k=`${proj}|${sem}`; const u=S.um[k];
  const fecha='<button type="button" class="gp-mini" data-srr-fechar="1" aria-label="Fechar o registro">✕</button>';
  if(!u||u.estado==='carr') return `<div id="srr-ver" class="srr-ver" role="status"><span class="muted small">Lendo o registro da semana de ${esc(srrDm(sem))}…</span> ${fecha}</div>`;
  if(u.estado==='erro') return `<div id="srr-ver" class="srr-ver"><span class="srr-erro" role="status">⚠ Não consegui ler o registro (${esc(u.erro)}).</span> <button type="button" class="btn" data-srr-ver-retry="1">Tentar de novo</button> ${fecha}</div>`;
  const d=u.dados;
  if(!d) return `<div id="srr-ver" class="srr-ver"><span class="muted">Não há registro da semana de ${esc(srrDm(sem))}.</span> ${fecha}</div>`;
  const abertas=srrAbertas(proj); const pode=abertas.indexOf(sem)>=0;
  const por=(d.por&&typeof d.por==='object')?d.por.nome:d.por;
  const rs=Array.isArray(d.riscos)?d.riscos:[]; const as=Array.isArray(d.atividades)?d.atividades:[];
  const num=(d.numeros&&typeof d.numeros==='object')?d.numeros:null;
  const numH=num?SRR_NUM_CHAVES.filter((x)=>x!=='total'&&Number.isFinite(num[x])).map((x)=>`<span class="srr-n">${esc(SRR_NUM_ROT[x])} <b>${num[x]}</b></span>`).join(' ')+(num.horas&&(Number.isFinite(num.horas.real)||Number.isFinite(num.horas.plan))?` <span class="srr-n">⏱ <b>${Number.isFinite(num.horas.real)?num.horas.real:'—'} h</b> apontadas${Number.isFinite(num.horas.plan)?` de ${num.horas.plan} h planejadas`:''}</span>`:''):'';
  let cmp='';
  if(S.cmp){ const L=S.lista[proj]; const i=L?L.itens.findIndex((x)=>x.sem===sem):-1; const ai=(L&&i>=0)?L.itens[i+1]:null;
    if(!ai) cmp='<div class="srr-dif muted" id="srr-dif" role="status">Não há registro anterior para comparar.</div>';
    else { const ua=S.um[`${proj}|${ai.sem}`];
      if(!ua||ua.estado==='carr') cmp='<div class="srr-dif muted" id="srr-dif" role="status">Lendo o registro anterior…</div>';
      else if(ua.estado==='erro'||!ua.dados) cmp=`<div class="srr-dif" id="srr-dif"><span class="srr-erro" role="status">⚠ Não consegui ler o registro anterior${ua.erro?` (${esc(ua.erro)})`:''}.</span> <button type="button" class="btn" data-srr-ver-retry="1">Tentar de novo</button></div>`;
      else cmp=srrDifHTML(srrDif(ua.dados,d),ua.dados,d); } }
  const regs=Array.isArray(d.regs)&&d.regs.length>1?`<details class="srr-regs"><summary>🕓 Gravações (${d.regs.length})</summary><ul>${d.regs.map((x)=>`<li>${esc(srrQuando(x.em))} · ${esc(x.por||'')} · ${srrBadge(x.saude)}</li>`).join('')}</ul></details>`:'';
  return `<div id="srr-ver" class="srr-ver" role="region" aria-label="Registro da semana de ${escA(srrDm(d.sem))}">
    <div class="srr-ver-h"><h3>📌 Registro da semana de ${esc(srrDm(d.de||d.sem))} a ${esc(srrDm(d.ate))} <span class="muted small">· ${esc(d.proj||proj)}</span></h3>${fecha}</div>
    <p class="muted small srr-meta">Registrado${por?` por <b>${esc(por)}</b>`:''}${d.em?` em ${esc(srrQuando(d.em))}`:''}${d.retro?' · <span class="srr-retro-t">⏪ retroativo</span>':''}${d.n>1?` · regravado ${d.n-1} vez${d.n-1>1?'es':''}`:''}</p>
    <p class="srr-sem-l"><b>Semáforo:</b> ${srrBadge(d.saude)} <span class="muted small">${d.saudeOrigem==='auto'?`(sugerido pelos números${d.saudeAuto&&d.saudeAuto.motivo?`: ${esc(d.saudeAuto.motivo)}`:''})`:'(escolhido por uma pessoa)'}</span></p>
    ${d.resumo?`<div class="srr-bloco"><h4>Resumo</h4><p>${esc(d.resumo).replace(/\n/g,'<br>')}</p></div>`:''}
    ${d.feito?`<div class="srr-bloco"><h4>✅ O que foi feito</h4><p>${esc(d.feito).replace(/\n/g,'<br>')}</p></div>`:''}
    <div class="srr-bloco"><h4>⚠ Principais riscos</h4>${rs.length?`<table class="srr-tab"><thead><tr><th>Risco</th><th>Nível</th><th>Ação</th><th>Quem</th></tr></thead><tbody>${rs.map((x)=>`<tr><td data-l="Risco">${esc(x.t)}</td><td data-l="Nível">${(SRR_NIVEIS[x.nivel]||SRR_NIVEIS.medio).ic} ${esc((SRR_NIVEIS[x.nivel]||SRR_NIVEIS.medio).rot)}</td><td data-l="Ação">${esc(x.acao||'—')}</td><td data-l="Quem">${esc(x.quem||'—')}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">Nenhum risco registrado.</p>'}</div>
    <div class="srr-bloco"><h4>🎯 Atividades da próxima semana</h4>${as.length?`<ul class="srr-ul">${as.map((x)=>`<li>${esc(x.t)}${x.quando?` <span class="muted small">· ${esc(srrDm(x.quando))}</span>`:''}${x.quem?` <span class="muted small">· ${esc(x.quem)}</span>`:''}</li>`).join('')}</ul>`:'<p class="muted">Nenhuma atividade registrada.</p>'}</div>
    ${numH?`<div class="srr-bloco srr-nums-ver"><h4>Números do momento</h4><p>${numH}</p></div>`:''}${regs}
    <div class="srr-ver-acoes">
      <button type="button" class="btn" data-srr-copiar="1" data-tip="Copia o registro em texto simples — para a ata, o Teams ou o e-mail">📋 Copiar</button>
      <button type="button" class="btn" data-srr-imprimir="1" data-tip="Imprime só este registro (ou salva em PDF pelo navegador)">🖨 Imprimir / PDF</button>
      <button type="button" class="btn${S.cmp?' on':''}" data-srr-comparar="1" aria-pressed="${S.cmp?'true':'false'}" data-tip="Mostra o que mudou em relação ao registro anterior: riscos novos e encerrados, atividades planejadas e a variação dos números">🔀 Comparar com o anterior</button>
      ${pode?'<button type="button" class="btn" data-srr-refazer="1" data-tip="Abre o formulário já com este registro — salvar o substitui (só a semana atual e a anterior)">✏️ Refazer</button>':''}</div>${cmp}</div>`;
}
function srrCorpoHTML(c,proj){
  const S=estado.srr; let h='';
  if(S.form&&c) h+=srrFormHTML(c,proj);
  if(S.ver) h+=srrVerHTML(proj);
  return h;
}
function srrSemIdHTML(){
  return `<div class="card full srr" id="srr"><h2>📌 Registros do status report <span>o que foi dito em cada semana, guardado para consulta</span></h2>
    <div class="muted small">Identifique-se para registrar o status report da semana (riscos e atividades da próxima semana) e para consultar os registros anteriores.</div>
    <div class="srr-topo-l"><button type="button" class="btn" data-srr-id="1">🔑 Identificar-se</button></div></div>`;
}
// A seção inteira (chamada pelo renderSr do 20c, entre a situação e os KPIs). Dispara as leituras; o que chega depois só repinta os pedaços.
function srrSecaoHTML(c){
  const proj=srProjAtual(); if(!proj) return '';
  srrGuarda(proj);
  if(!srrIdk()) return srrSemIdHTML();
  const S=estado.srr;
  srrCarregaLista(proj,false);
  if(S.ver&&!S.um[`${proj}|${S.ver}`]){ const sem=S.ver; srrLeUm(proj,sem,false).then(()=>{ if(srrVivo(proj)&&estado.srr.ver===sem) srrPintaCorpo(); }); }
  return `<div class="card full srr" id="srr"><h2>📌 Registros do status report <span>um por semana, guardado para consulta depois</span></h2>
    <div id="srr-topo">${srrTopoHTML(proj)}</div><div id="srr-faixa">${srrFaixaHTML(proj)}</div><div id="srr-corpo">${srrCorpoHTML(c,proj)}</div></div>`;
}
// ------------------------------------------------------------------ pintura parcial (nunca redesenha o que a pessoa está digitando sem devolver foco e cursor)
function srrFocoGuarda(){
  const a=document.activeElement; if(!a||!a.closest||!a.closest('#srr')) return null;
  const o={ id:a.id||'', ini:null, fim:null, lin:null };
  try{ if(typeof a.selectionStart==='number'){ o.ini=a.selectionStart; o.fim=a.selectionEnd; } }catch(e){}
  const r=a.closest('[data-srr-risco-i]'); const t=a.closest('[data-srr-ativ-i]');
  if(!o.id){
    if(r) o.lin={ tipo:'risco', i:r.getAttribute('data-srr-risco-i'), cls:[...a.classList].find((x)=>/^srr-r-/.test(x))||'' };
    else if(t) o.lin={ tipo:'ativ', i:t.getAttribute('data-srr-ativ-i'), cls:[...a.classList].find((x)=>/^srr-a-/.test(x))||'' };
    else { const dk=['data-srr-registrar','data-srr-sem','data-srr-todas','data-srr-comparar','data-srr-copiar','data-srr-imprimir','data-srr-refazer','data-srr-risco-add','data-srr-ativ-add','data-srr-ativ-sug'].find((n)=>a.hasAttribute(n)); if(dk) o.lin={ tipo:'attr', attr:dk, v:a.getAttribute(dk) }; }
  }
  return o;
}
function srrFocoRestaura(g){
  if(!g) return;
  let e=null;
  if(g.id) e=document.getElementById(g.id);
  else if(g.lin){
    if(g.lin.tipo==='attr') e=document.querySelector(`#srr [${g.lin.attr}${g.lin.v?`="${CSS.escape(g.lin.v)}"`:''}]`);
    else { const sel=g.lin.tipo==='risco'?'[data-srr-risco-i]':'[data-srr-ativ-i]'; const ln=document.querySelector(`#srr ${sel}[${g.lin.tipo==='risco'?'data-srr-risco-i':'data-srr-ativ-i'}="${g.lin.i}"]`); e=ln&&g.lin.cls?ln.querySelector('.'+g.lin.cls):null; }
  }
  if(!e||e.disabled) return;
  try{ e.focus({ preventScroll:true });
    const texto=e.tagName==='TEXTAREA'||/^(text|search|url|tel|password)$/.test(e.type||'');
    if(g.ini!=null&&texto&&typeof e.setSelectionRange==='function') e.setSelectionRange(g.ini,g.fim); }catch(x){}
}
function srrPintaTopo(){
  if(estado.vista!=='statusrep') return; const proj=srProjAtual(); const t=document.getElementById('srr-topo'); const f=document.getElementById('srr-faixa'); if(!t||!f||!proj) return;
  const g=srrFocoGuarda(); t.innerHTML=srrTopoHTML(proj); f.innerHTML=srrFaixaHTML(proj); srrFocoRestaura(g);
}
function srrPintaCorpo(){
  if(estado.vista!=='statusrep') return; const proj=srProjAtual(); const b=document.getElementById('srr-corpo'); if(!b||!proj) return;
  const c=(typeof srCalc==='function')?srCalc():null;
  const g=srrFocoGuarda(); b.innerHTML=srrCorpoHTML(c,proj); srrFocoRestaura(g);
}
function srrPintaTudo(){ srrPintaTopo(); srrPintaCorpo(); }
function srrFb(msg){
  const S=estado.srr; S.fb=msg||''; const e=document.getElementById('srr-fb'); if(!e) return;
  e.textContent=S.fb; e.hidden=!S.fb; e.classList.toggle('erro',!!S.fb);
}
// ------------------------------------------------------------------ formulário
// Copia o formulário aberto para estado.srr.rasc (a cada input/change — nunca redesenha).
function srrLeForm(){
  const S=estado.srr; const f=document.getElementById('srr-form'); if(!f||!S.rasc) return S.rasc;
  const r=S.rasc; const v=(id)=>{ const e=document.getElementById(id); return e?e.value:''; };
  const sv=v('srr-saude'); if(sv===''){ r.saudeOrigem='auto'; } else if(SRR_SEM[sv]){ r.saudeOrigem='manual'; r.saude=sv; }
  r.resumo=v('srr-resumo'); r.feito=v('srr-feito');
  r.riscos=[...f.querySelectorAll('[data-srr-risco-i]')].map((l)=>({ t:l.querySelector('.srr-r-t').value, nivel:l.querySelector('.srr-r-n').value, acao:l.querySelector('.srr-r-a').value, quem:l.querySelector('.srr-r-q').value }));
  r.atividades=[...f.querySelectorAll('[data-srr-ativ-i]')].map((l)=>{ const o={ t:l.querySelector('.srr-a-t').value, quando:l.querySelector('.srr-a-q').value, quem:l.querySelector('.srr-a-w').value }; const k=l.getAttribute('data-k'); if(k) o.k=k; return o; });
  const ck=document.getElementById('srr-atualiza-sit'); if(ck&&!ck.disabled) r.atualizaSit=!!ck.checked;
  return r;
}
const srrSujo=()=>{ const S=estado.srr; return !!(S.rasc&&S.rasc0&&JSON.stringify(srrLeForm())!==S.rasc0); };
// Monta o rascunho (lendo o registro da semana, se existe, e o anterior) e pinta o formulário.
async function srrPreparaForm(proj,sem){
  const S=estado.srr; const tok=++S.prepSeq; const L=S.lista[proj]; const itens=(L&&L.estado==='ok')?L.itens:[];
  const existe=itens.find((x)=>x.sem===sem); const antItem=itens.find((x)=>x.sem<sem);
  let reg=null, ant=null;
  const ps=[];
  if(existe) ps.push(srrLeUm(proj,sem,true).then((e)=>{ reg=e; }));
  if(antItem) ps.push(srrLeUm(proj,antItem.sem,false).then((e)=>{ ant=e; }));
  await Promise.all(ps);
  const t0=Date.now(); const s=estado.sr;
  while(!(s.cabProj===proj||s.cabErro)&&Date.now()-t0<3000){ await new Promise((ok)=>setTimeout(ok,100)); if(tok!==S.prepSeq) return; }
  if(tok!==S.prepSeq) return;
  // a pessoa saiu da aba (ou o relatório sumiu) durante o preparo: o formulário NÃO fica preso em "Lendo…" — fecha; ela abre de novo ao voltar
  if(!S.form||!srrVivo(proj)||!srCalc()){ if(S.form&&!S.rasc){ S.form=false; S.fb=''; if(srrVivo(proj)) srrPintaTudo(); } return; }
  const c=srCalc();
  const cab=(s.cabProj===proj&&s.cab)?s.cab:null;
  let fb='';
  S.refaz=false;
  if(existe&&reg&&reg.estado==='ok'&&reg.dados){ S.rasc=srrRascunhoDoRegistro(reg.dados,reg.rev); S.refaz=true; }
  else {
    if(existe) fb='Não consegui ler o registro desta semana — abri um formulário novo; se alguém já registrou, o servidor avisa antes de gravar.';
    S.rasc=srrRascunhoDe(c,cab,(ant&&ant.estado==='ok')?ant.dados:null); S.rasc.baseReg='';
  }
  S.rasc.sem=sem; S.rasc0=JSON.stringify(S.rasc); S.fb=fb;
  srrPintaTudo();
  const e=document.getElementById('srr-resumo'); if(e&&!document.activeElement.closest('#srr-form')) { try{ e.focus({ preventScroll:false }); }catch(x){} }
}
async function srrAbreForm(sem){
  const S=estado.srr;
  if(!srrIdk()){ abreIdentidade('registrar o status report da semana',{ depois:()=>{ if(estado.vista==='statusrep') srrAbreForm(sem); } }); return; }
  const proj=srProjAtual(); if(!proj||!srCalc()) return;
  const L=S.lista[proj]; if(L&&L.estado==='carr') return;
  const ab=srrAbertas(proj); const alvo=(sem&&ab.indexOf(sem)>=0)?sem:ab[0];
  if(S.form&&S.rasc){ const e=document.getElementById('srr-resumo'); if(e) e.focus(); return; }
  S.form=true; S.rasc=null; S.rasc0=''; S.fb=''; S.conf=null; S.refaz=false; S.idem=srrNovoIdem(); S.fid=++SRR_FID;
  srrPintaTudo();
  await srrPreparaForm(proj,alvo);
}
function srrFechaForm(){
  const S=estado.srr; S.form=false; S.fid=0; S.rasc=null; S.rasc0=''; S.fb=''; S.conf=null; S.refaz=false; S.prepSeq++;
  srrPintaTudo();
}
function srrTrocaSem(nova){
  const S=estado.srr; const proj=srProjAtual(); const r=srrLeForm(); if(!r||!proj||nova===r.sem) return;
  const L=S.lista[proj]; const existe=!!(L&&L.estado==='ok'&&L.itens.some((x)=>x.sem===nova));
  if(existe){
    if(srrSujo()&&!window.confirm('Trocar de semana descarta o que você digitou neste formulário. Continuar?')){ const e=document.getElementById('srr-sem'); if(e) e.value=r.sem; return; }
    S.rasc=null; S.rasc0=''; S.idem=srrNovoIdem(); srrPintaCorpo(); srrPreparaForm(proj,nova); return; }
  r.sem=nova; r.baseReg=''; S.refaz=false; S.rasc0=JSON.stringify(r); S.idem=srrNovoIdem(); srrPintaCorpo();
}
function srrAdiciona(tipo){
  const S=estado.srr; const r=srrLeForm(); if(!r) return;
  const lim=tipo==='risco'?SRR_MAX_RISCOS:SRR_MAX_ATIV; const ls=tipo==='risco'?r.riscos:r.atividades;
  if(ls.length>=lim){ srrFb(`Máximo de ${lim} ${tipo==='risco'?'riscos':'atividades'}.`); return; }
  if(tipo==='risco') r.riscos.push({ t:'', nivel:'medio', acao:'', quem:'' }); else r.atividades.push({ t:'', quando:'', quem:'' });
  S.fb=''; srrPintaCorpo();
  const q=document.querySelectorAll(tipo==='risco'?'#srr-form .srr-r-t':'#srr-form .srr-a-t'); if(q.length) q[q.length-1].focus();
}
function srrRemove(tipo,i){
  const r=srrLeForm(); if(!r) return; (tipo==='risco'?r.riscos:r.atividades).splice(i,1); estado.srr.fb=''; srrPintaCorpo();
  const q=document.querySelectorAll(tipo==='risco'?'#srr-form .srr-r-t':'#srr-form .srr-a-t'); const f=q[Math.min(i,q.length-1)]; if(f) f.focus(); else { const b=document.querySelector(tipo==='risco'?'[data-srr-risco-add]':'[data-srr-ativ-add]'); if(b) b.focus(); }
}
function srrSugereDeNovo(){
  const r=srrLeForm(); const c=srCalc(); if(!r||!c) return; const s=estado.sr; const cab=(s.cabProj===srProjAtual()&&s.cab)?s.cab:null;
  const tem=new Set(r.atividades.map((a)=>(a.k?`k:${a.k}`:`t:${srrNorm(a.t)}`))); const tt=new Set(r.atividades.map((a)=>srrNorm(a.t)));
  let n=0; srrSugereAtividades(c,cab).forEach((a)=>{ if(r.atividades.length>=SRR_MAX_ATIV) return; if(tem.has(a.k?`k:${a.k}`:`t:${srrNorm(a.t)}`)||tt.has(srrNorm(a.t))) return; r.atividades.push(a); n++; });
  estado.srr.fb=''; srrPintaCorpo(); toast(n?`🎯 ${n} atividade${n>1?'s':''} sugerida${n>1?'s':''} a mais.`:'Nada novo para sugerir — já está tudo na lista.',n?'ok':'info');
}
// ------------------------------------------------------------------ salvar
function srrDadosDe(r,c){
  const auto=r.saudeOrigem==='auto';
  return { saude:auto?c.auto.saude:r.saude, saudeOrigem:auto?'auto':'manual', saudeAuto:{ saude:c.auto.saude, motivo:String(c.auto.motivo||'').slice(0,200) },
    resumo:r.resumo.trim(), feito:r.feito.trim(),
    riscos:r.riscos.filter((x)=>String(x.t||'').trim()).map((x)=>({ t:x.t.trim(), nivel:x.nivel, acao:String(x.acao||'').trim(), quem:String(x.quem||'').trim() })),
    atividades:r.atividades.filter((x)=>String(x.t||'').trim()).map((x)=>{ const o={ t:x.t.trim(), quando:x.quando||'', quem:String(x.quem||'').trim() }; if(x.k) o.k=x.k; return o; }),
    numeros:srrNumeros(c,srrHorasDaTela()) };
}
async function srrSalva(){
  const S=estado.srr; if(!S.form||!S.rasc) return;
  if(S.salvando){ if(S.salvandoFid!==S.fid) srrFb('Ainda estou enviando o registro anterior — tente de novo em instantes.'); return; }
  const btn=document.getElementById('srr-salvar'); if(btn&&btn.disabled) return;
  if(!srrIdk()){ abreIdentidade('registrar o status report da semana',{ depois:()=>{ if(estado.vista==='statusrep') srrSalva(); } }); return; }
  const proj=srProjAtual(); const c=srCalc(); if(!proj||!c) return;
  const r=srrLeForm(); if(!r) return;
  if(r.riscos.length>SRR_MAX_RISCOS){ srrFb(`Máximo de ${SRR_MAX_RISCOS} riscos.`); return; }
  if(r.atividades.length>SRR_MAX_ATIV){ srrFb(`Máximo de ${SRR_MAX_ATIV} atividades.`); return; }
  const sc=estado.sr;
  // a situação só é atualizada em cima de uma versão que FOI lida (`baseSit`): ainda lendo = espera; leitura que falhou = o registro sai sem atualizá-la (a caixa já avisa)
  if(r.atualizaSit&&sc.cabProj!==proj){ srrFb('Ainda estou lendo a situação do projeto — tente de novo em instantes, ou desmarque "também atualizar a situação".'); return; }
  const atualiza=!!r.atualizaSit&&!sc.cabErro;
  const fid=S.fid;   // esta resposta só mexe no formulário se ele ainda for ESTE (a pessoa pode trocar de projeto com o envio no ar)
  S.salvando=true; S.salvandoFid=fid; if(btn) ocupado(btn,true); srrFb('');   // o botão fica ocupado ANTES do primeiro await: clique/Enter duplo = 1 pedido
  const corpo={ acao:'registrar', proj, sem:r.sem, idem:S.idem, baseReg:r.baseReg||'', baseSit:atualiza?String(sc.cabRev||''):'', atualizarSituacao:atualiza, dados:srrDadosDe(r,c) };
  const idk=srrIdk(); let j=null, status=0;
  try{ const resp=await fetch('/api/config?srreg=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify(corpo) }); status=resp.status; j=await resp.json().catch(()=>null); }
  catch(e){ j={ ok:false, erro:humanizaErro(e), _rede:true }; }
  if(!j) j={ ok:false, erro:'Não recebi uma resposta válida do servidor.', _rede:true };   // 504/HTML: pode ter gravado — o mesmo idem evita o registro em dobro (e o servidor aceita o texto corrigido)
  S.salvando=false; S.salvandoFid=0;
  if(idk!==srrIdk()) return;
  const mesmo=(S.fid===fid&&S.proj===proj);   // o formulário deste envio ainda é o aberto?
  const b2=document.getElementById('srr-salvar'); if(b2) ocupado(b2,false);   // inclusive o botão do formulário de OUTRO projeto, que nasceu desligado com este envio no ar (só um envio por vez)
  const definitivo=!!(j&&typeof j==='object'&&!j._rede&&status>0&&status<500);
  const naTela=srrVivo(proj);
  if(j&&j.ok){
    if(mesmo){ S.form=false; S.fid=0; S.rasc=null; S.rasc0=''; S.fb=''; S.conf=null; S.refaz=false; S.idem=''; S.prepSeq++; }
    if(j.dados){ srrAplicaLista(proj,j.dados); S.um[`${proj}|${corpo.sem}`]={ estado:'ok', rev:String(j.rev||''), dados:j.dados, em:Date.now() }; }
    const si=j.situacao;
    if(si&&si.ok&&sc.proj===proj){ sc.cab=(si.dados&&typeof si.dados==='object')?si.dados:null; sc.cabRev=String(si.rev||''); sc.cabProj=proj; sc.cabErro=''; }
    else if((si||(j.ja&&atualiza))&&sc.cabProj===proj){ sc.cabProj=''; }   // a situação pode ter mudado (ou não mudou): o render seguinte a relê
    try{ logAcao({ acao:'status-registro', t:proj, motivo:`sem. ${srrDm(corpo.sem)}`, ok:true },false); }catch(e){}
    toast(j.ja?'✓ Esta semana já estava registrada — nada foi duplicado.':`✓ Status report${mesmo?'':` de ${proj}`} da semana de ${srrDm(corpo.sem)} registrado${si&&si.ok?' e situação atualizada':''}.`,'ok');
    if(si&&!si.ok) toast(si.conflito?'O registro foi salvo, mas a situação do projeto NÃO foi atualizada: outra pessoa a mudou antes de você.':`O registro foi salvo, mas não consegui atualizar a situação${si.erro?` (${si.erro})`:''}.`,'warn');
    if(j.indice===false){ toast('O registro foi salvo, mas a lista de registros não pôde ser atualizada agora — ele aparece na faixa na próxima leitura.','warn'); srrCarregaLista(proj,true); }
    if(naTela) renderSr();
    return;
  }
  if(j&&j.conflito){
    const at=j.atual||{}; const d=(at.dados&&typeof at.dados==='object')?at.dados:null;
    if(j.onde==='situacao'){ if(sc.proj===proj){ sc.cab=d; sc.cabRev=String(at.rev||''); sc.cabProj=proj; sc.cabErro=''; } if(mesmo) S.conf={ onde:'situacao', por:d&&d.por?(d.por.nome||''):'', em:d?d.atualizadoEm:'' }; }
    else { if(mesmo) r.baseReg=String(at.rev||''); if(d){ srrAplicaLista(proj,d); S.um[`${proj}|${corpo.sem}`]={ estado:'ok', rev:String(at.rev||''), dados:d, em:Date.now() }; } if(mesmo) S.conf={ onde:'registro', por:d&&d.por?(d.por.nome||''):'', em:d?d.em:'' }; }
    if(mesmo){ S.rasc0=''; S.idem=srrNovoIdem(); S.fb=''; }
    toast(!mesmo?`O registro de ${proj} não foi gravado: outra pessoa mexeu antes de você — abra o status report de ${proj} para conferir.`:(j.onde==='situacao'?'A situação do projeto foi alterada por outra pessoa — nada foi gravado; o seu texto foi mantido.':'Outra pessoa registrou esta semana antes de você — o seu texto foi mantido.'),'warn');
    if(mesmo&&naTela){ if(j.onde==='situacao') renderSr(); else srrPintaTudo(); }
    return;
  }
  const msg=(j&&j.erro)?String(j.erro):'Não consegui registrar.';
  if(!mesmo){ toast(`Não consegui registrar o status report de ${proj}: ${msg}`,'warn'); return; }
  if(definitivo) S.idem=srrNovoIdem();
  S.fb=j&&j._rede?`${msg} Tente de novo — o registro não será duplicado.`:msg;
  if(naTela) srrFb(S.fb);
}
// ------------------------------------------------------------------ consulta
function srrAbreVer(sem){
  const S=estado.srr; const proj=srProjAtual(); if(!proj) return;
  if(S.ver===sem){ srrFechaVer(); return; }
  S.ver=sem; S.cmp=false; const u=S.um[`${proj}|${sem}`];
  srrPintaTudo(); estadoParaURL();
  if(!u||u.estado!=='ok') srrLeUm(proj,sem,true).then(()=>{ if(srrVivo(proj)&&estado.srr.ver===sem) srrPintaCorpo(); });
}
function srrFechaVer(){ const S=estado.srr; S.ver=''; S.cmp=false; srrPintaTudo(); estadoParaURL(); }
function srrAlternaComparar(){
  const S=estado.srr; const proj=srProjAtual(); if(!proj||!S.ver) return; S.cmp=!S.cmp; srrPintaCorpo();
  if(S.cmp){ const L=S.lista[proj]; const i=L?L.itens.findIndex((x)=>x.sem===S.ver):-1; const ai=(L&&i>=0)?L.itens[i+1]:null;
    if(ai){ const sem=S.ver; srrLeUm(proj,ai.sem,false).then(()=>{ if(srrVivo(proj)&&estado.srr.ver===sem&&estado.srr.cmp) srrPintaCorpo(); }); } }
}
function srrCopiar(){ const S=estado.srr; const u=S.um[`${srProjAtual()}|${S.ver}`]; if(u&&u.dados) gpCopia(srrTexto(u.dados),'📋 Registro copiado — cole na ata, no Teams ou no e-mail.'); }
function srrImprime(){
  const fim=()=>{ document.body.classList.remove('srr-print'); window.removeEventListener('afterprint',fim); };
  document.body.classList.add('srr-print'); window.addEventListener('afterprint',fim);
  try{ window.print(); }catch(e){ fim(); return; }
  setTimeout(fim,120000);
}
// A linha do 📋 Copiar relatório (20c): o último registro guardado do projeto. '' quando não se sabe.
function srrLinhaUltimo(){
  const proj=srProjAtual(); const L=proj?estado.srr.lista[proj]:null;
  if(!L||L.estado!=='ok'||!L.itens.length) return '';
  const it=L.itens[0]; return `📌 Último registro: sem. ${srrDm(it.sem)}${it.por?` (por ${it.por})`:''}`;
}
// O que o cockpit (T4) lê: o último registro de um projeto já em memória, ou null.
function srrUltimoDe(proj){ const L=estado.srr.lista[proj]; return (L&&L.estado==='ok'&&L.itens.length)?L.itens[0]:null; }

// ------------------------------------------------------------------ listeners (delegados em #conteudo)
document.getElementById('conteudo').addEventListener('click',(e)=>{
  if(estado.vista!=='statusrep') return;
  const cl=(q)=>e.target.closest&&e.target.closest(q); const S=estado.srr;
  if(cl('#sr-refresh')){ const p=srProjAtual(); if(p&&srrIdk()) srrCarregaLista(p,true); return; }
  const bt=cl('#srr button, #srr [data-srr-sem]'); if(!bt) return;
  if(bt.hasAttribute('data-srr-registrar')){ if(!bt.disabled) srrAbreForm(); return; }
  const sm=bt.getAttribute('data-srr-sem'); if(sm){ srrAbreVer(sm); return; }
  if(bt.hasAttribute('data-srr-todas')){ S.todas=!S.todas; srrPintaTopo(); return; }
  if(bt.hasAttribute('data-srr-id')){ abreIdentidade('registrar e consultar os registros do status report',{ depois:()=>{ if(estado.vista==='statusrep') renderSr(); } }); return; }
  if(bt.hasAttribute('data-srr-recarrega')){ const p=srProjAtual(); if(p) srrCarregaLista(p,true); srrPintaTopo(); return; }
  if(bt.hasAttribute('data-srr-ver-retry')){ const p=srProjAtual(); if(!p||!S.ver) return; const sem=S.ver; srrLeUm(p,sem,true).then(()=>{ if(srrVivo(p)&&estado.srr.ver===sem) srrPintaCorpo(); }); if(S.cmp){ const L=S.lista[p]; const i=L?L.itens.findIndex((x)=>x.sem===sem):-1; const ai=(L&&i>=0)?L.itens[i+1]:null; if(ai) srrLeUm(p,ai.sem,true).then(()=>{ if(srrVivo(p)&&estado.srr.ver===sem) srrPintaCorpo(); }); } srrPintaCorpo(); return; }
  if(bt.hasAttribute('data-srr-fechar')){ srrFechaVer(); return; }
  if(bt.hasAttribute('data-srr-copiar')){ srrCopiar(); return; }
  if(bt.hasAttribute('data-srr-imprimir')){ srrImprime(); return; }
  if(bt.hasAttribute('data-srr-comparar')){ srrAlternaComparar(); return; }
  if(bt.hasAttribute('data-srr-refazer')){ const sem=S.ver; if(S.form&&S.rasc){ const e2=document.getElementById('srr-resumo'); if(e2) e2.focus(); return; } srrAbreForm(sem); return; }
  if(bt.hasAttribute('data-srr-risco-add')){ srrAdiciona('risco'); return; }
  if(bt.hasAttribute('data-srr-ativ-add')){ srrAdiciona('ativ'); return; }
  const rr=bt.getAttribute('data-srr-risco-rm'); if(rr!=null){ srrRemove('risco',Number(rr)); return; }
  const ar=bt.getAttribute('data-srr-ativ-rm'); if(ar!=null){ srrRemove('ativ',Number(ar)); return; }
  if(bt.hasAttribute('data-srr-ativ-sug')){ srrSugereDeNovo(); return; }
  if(bt.id==='srr-salvar'){ if(!bt.disabled) srrSalva(); return; }
  if(bt.id==='srr-cancelar'){ srrFechaForm(); }
});
['input','change'].forEach((ev)=>document.getElementById('conteudo').addEventListener(ev,(e)=>{
  if(estado.vista!=='statusrep'||!estado.srr.form) return;
  const t=e.target; if(!t||!t.closest||!t.closest('#srr-form')) return;
  if(ev==='change'&&t.id==='srr-sem'){ srrTrocaSem(t.value); return; }
  srrLeForm();
}));
document.getElementById('conteudo').addEventListener('keydown',(e)=>{
  if(estado.vista!=='statusrep'||!estado.srr.form||!e.target||!e.target.closest||!e.target.closest('#srr-form')) return;
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){ e.preventDefault(); srrSalva(); }
});
