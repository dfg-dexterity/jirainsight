// ===========================================================================
// 🤝 GRADE Projeto × Profissional × Dia — previsto × realizado (2026-11-29). Módulo PURO: sem DOM, sem rede, sem listeners.
// É a função ÚNICA dos totais da grade: rodapés, faixa do ciclo, cartão do projeto e chip da Início leem daqui — ninguém soma por conta
// própria. O previsto passa pelas MESMAS regras do 16b (trechos, estimativa AMS, 📆 diário antigo e a exceção por pessoa), então a
// grade e a nota nunca divergem:
//   INVARIANTE (por projeto e ciclo, janela = ciclo, sem filtro de pessoa):  Σ linhas.p + Σ ajuste == pcFrPrevisto(c, f, ini, fim)
//   (igualdade até o arredondamento de centavos: a grade soma o valor bruto de cada dia, o motor arredonda o total).
// Realizado = o que foi DIGITADO (mapa `real` vindo do servidor: "<frenteId>|<pid>|<AAAA-MM-DD>" → {h, o, …}); o Jira só aparece como
// dica (mapa `jira`, mesma chave → horas). Leitores não criam nada na cfg.
// ===========================================================================
const PC_GRADE_MAX_DIAS=400;
const pcGr2=(n)=>Math.round(n*100)/100;
function pcGradeChave(fid, pid, d){ return `${fid}|${pid}|${d}`; }
// Quem pode editar a linha de quem: a própria pessoa (nunca recurso de nome livre `rc:*`); gestor / admin / negócio, todas.
function pcGradePodeEditar(linha, eu, papeis){
  const pid=(typeof linha==='string')?linha:(linha&&linha.pid); const quem=(typeof eu==='string')?eu:(eu&&eu.accountId);
  const ps=(Array.isArray(papeis)?papeis:[]).map(x=>String(x||'').toLowerCase());
  if(ps.some(x=>x==='gestor'||x==='admin'||x==='negocio'||x==='negócio')) return true;
  return !!pid&&!!quem&&!String(pid).startsWith('rc:')&&String(pid)===String(quem); }
function pcGradeEhGestor(papeis){ return (Array.isArray(papeis)?papeis:[]).some(x=>{ x=String(x||'').toLowerCase(); return x==='gestor'||x==='admin'; }); }
// Projetos da grade: os cadastrados + "Sem projeto" quando sobrou trecho (ou apuração) sem projeto — como o pcFrentesEf, mas sem criar nada.
function pcGradeFrentes(c){ const fs=pcFrentes(c).slice(); if(!fs.length) return fs;
  const sobra=pcEquipeR(c).some(p=>(Array.isArray(p.regras)?p.regras:[]).some(r=>r&&pcRegraFr(c,r)===PC_SEM_FR&&Number(r.v)>0));
  const apSem=Object.keys(pcApur(c)).some(ym=>pcApurDe(c,ym,PC_SEM_FR));
  if(sobra||apSem) fs.push({ id:PC_SEM_FR, nome:'Sem projeto', tipo:'aloc' }); return fs; }
function pcGradeTemTrecho(c, fid){ return pcEquipeR(c).some(p=>(Array.isArray(p.regras)?p.regras:[]).some(r=>r&&pcRegraFr(c,r)===fid)); }
// Estimativa AMS do dia (a mesma conta do pcFrPrevistoAuto, por dia): só projeto AMS SEM trecho, dentro da janela da estimativa.
function pcGradeAmsDia(c, f, d, util){ const est=Math.max(0,Number(f.estMes)||0); if(!util||est<=0||pcFrTipo(f)!=='ams'||pcGradeTemTrecho(c,f.id)) return 0;
  const J=pcFrJanelaAms(c,f); if(!pcData(J.de)||!pcData(J.ate)||d<J.de||d>J.ate) return 0;
  const m=d.slice(0,7); const tot=pcDiasUteis(m+'-01',pcUltimoDia(m)); return tot>0?est/tot:0; }
function pcGradeDias(c, de, ate){ const out=[]; let d=de, g=0; const fim=(!c.semFim&&pcData(c.fim))?c.fim:'';
  while(d<=ate&&g++<PC_GRADE_MAX_DIAS){ out.push({ d, util:ehUtil(d)&&!ehFeriado(d), fora:(pcData(c.inicio)&&d<c.inicio)||(!!fim&&d>fim) }); d=proxDia(d); } return out; }
const pcGradeFonteRot={ apur:'apurado', parcial:'parcial', prev:'previsto' };

// pcGradeCalc(c, {de, ate, frentes?, pids?, hoje?, eu?}, real, jira?) →
//   { de, ate, hoje, semFrentes, dias:[{d,util,fora}], frentes:[{id,nome,tipo}],
//     linhas:[{fid, pid, nome, eu, orfa, trechos:[{id,de,ate,modo,v}], cel:{[d]:{p,pAuto,pMan,r,o,j,flags[]}}, totP, totR, totRAteHoje, saldo, semLanc}],
//     ajuste:{[fid]:{[d]:h}}  // "ajuste do projeto" (sem profissional): o 📆 diário antigo (c.diario − o automático) + a estimativa AMS
//     ajusteAms:{[fid]:{[d]:h}}  // a parte do ajuste que é só estimativa AMS (já está dentro de `ajuste`)
//     porDia:{[d]:{p,r,aj}}, porFrente:{[fid]:{p,r,saldo,aj}}, porPessoa:{[pid]:{p,r,saldo}},
//     ciclos:[{ym,ini,fim,nota,p,r,apur,fonte,vaiNota,parcial,porFrente:{[fid]:{p,r,h,fonte,apur,aparcial,pre}}}],
//     semLanc (nº de células: dia útil ≤ hoje, previsto > 0 e nada lançado), tot:{p,r,saldo} }
// `p` de porDia/porFrente/ciclos/tot INCLUI o ajuste; `saldo` = realizado − previsto só nos dias ≤ hoje (dia futuro não é atraso;
// "não lançado" conta 0 e é dito em semLanc).
function pcGradeCalc(c, o, real, jira){
  o=o||{}; c=c||{}; const hoje=pcData(o.hoje)?o.hoje:hojeSP(); const de=o.de, ate=o.ate;
  const out={ de, ate, hoje, semFrentes:!pcFrentes(c).length, dias:[], frentes:[], linhas:[], ajuste:{}, ajusteAms:{}, porDia:{}, porFrente:{}, porPessoa:{}, ciclos:[], semLanc:0, tot:{ p:0, r:0, saldo:0 } };
  if(!pcData(de)||!pcData(ate)||ate<de) return out;
  out.dias=pcGradeDias(c,de,ate); const mapa={}; out.dias.forEach(x=>{ mapa[x.d]=x; });
  let frs=pcGradeFrentes(c); if(Array.isArray(o.frentes)&&o.frentes.length) frs=frs.filter(f=>o.frentes.includes(f.id));
  out.frentes=frs.map(f=>({ id:f.id, nome:pcFrNome(f), tipo:pcFrTipo(f) }));
  const filtroPid=Array.isArray(o.pids)&&o.pids.length?new Set(o.pids.map(String)):null; const eu=o.eu?String(o.eu):'';
  const R=real&&typeof real==='object'?real:{}, J=jira&&typeof jira==='object'?jira:{}; const eq=pcEquipeR(c);
  const tot={ p:0, r:0, pAte:0, rAte:0 }; const porDia={}, porFr={}, porPes={};
  out.dias.forEach(x=>{ porDia[x.d]={ p:0, r:0, aj:0 }; });
  const pidsNaEquipe=new Set(eq.map(pcPid));
  frs.forEach(f=>{ const fid=f.id; const F=porFr[fid]={ p:0, r:0, pAte:0, rAte:0, aj:0 }; out.ajuste[fid]={}; out.ajusteAms[fid]={};
    // ---- linhas: quem tem trecho (ou exceção) neste projeto + quem tem realizado lançado sem estar alocado ----
    const recs=eq.filter(rec=>(Array.isArray(rec.regras)&&rec.regras.some(r=>r&&pcRegraFr(c,r)===fid))||(rec.dias&&rec.dias[fid]&&Object.keys(rec.dias[fid]).length));
    const linhas=recs.map(rec=>({ pid:pcPid(rec), rec }));
    const orfas=new Set(); Object.keys(R).forEach(k=>{ const [kf,kp,kd]=k.split('|'); if(kf===fid&&kp&&mapa[kd]&&!recs.some(rc=>pcPid(rc)===kp)) orfas.add(kp); });
    orfas.forEach(kp=>{ const rc=eq.find(r=>pcPid(r)===kp); linhas.push({ pid:kp, rec:rc||null, orfa:true }); });
    linhas.forEach(L=>{ if(filtroPid&&!filtroPid.has(L.pid)) return; const rec=L.rec;
      const trechos=rec&&Array.isArray(rec.regras)?rec.regras.filter(r=>r&&pcRegraFr(c,r)===fid).map(r=>({ id:r.id, de:r.de, ate:r.ate, modo:pcModo(r), v:Number(r.v)||0 })):[];
      const linha={ fid, pid:L.pid, nome:rec?pcNomeRec(rec):L.pid, eu:!!eu&&L.pid===eu, orfa:!!L.orfa, trechos, cel:{}, totP:0, totR:0, totRAteHoje:0, saldo:0, semLanc:0 };
      let sp=0, sr=0, srAte=0, spAte=0;
      out.dias.forEach(x=>{ const d=x.d; const pAuto=rec?pcAlocDiaAuto(rec,fid,d,c):0; const pMan=rec?pcAlocExc(rec,fid,d):null; const p=pMan!=null?pMan:pAuto;
        const k=pcGradeChave(fid,L.pid,d); const rx=R[k]; const rn=rx!=null?(typeof rx==='object'?rx.h:rx):null; const r=(rn!=null&&rn!==''&&isFinite(Number(rn)))?Number(rn):null;
        const jn=J[k]; const j=(jn!=null&&isFinite(Number(jn)))?Number(jn):null; const flags=[];
        if(!x.util) flags.push('naoUtil'); if(x.fora) flags.push('fora'); if(d>hoje) flags.push('futuro'); if(pMan!=null) flags.push('exc');
        if(r!=null&&!trechos.some(t=>pcData(t.de)&&pcData(t.ate)&&d>=t.de&&d<=t.ate)) flags.push('foraAloc');
        if(x.util&&!x.fora&&d<=hoje&&r==null&&p>0){ flags.push('semLanc'); linha.semLanc++; }
        if(j!=null&&r!=null&&Math.abs(j-r)>0.01) flags.push('divergeJira'); if(j!=null&&r==null) flags.push('soJira');
        linha.cel[d]={ p, pAuto, pMan, r, o:(rx&&typeof rx==='object'&&rx.o)||'', j, flags };
        sp+=p; if(r!=null) sr+=r; if(d<=hoje){ spAte+=p; if(r!=null) srAte+=r; }
        porDia[d].p+=p; if(r!=null) porDia[d].r+=r; });
      linha.totP=pcGr2(sp); linha.totR=pcGr2(sr); linha.totRAteHoje=pcGr2(srAte); linha.saldo=pcGr2(srAte-spAte); out.semLanc+=linha.semLanc; out.linhas.push(linha);
      F.p+=sp; F.r+=sr; F.pAte+=spAte; F.rAte+=srAte;
      const P=porPes[L.pid]||(porPes[L.pid]={ p:0, r:0, pAte:0, rAte:0 }); P.p+=sp; P.r+=sr; P.pAte+=spAte; P.rAte+=srAte; });
    // ---- ajuste do projeto (sem profissional): 📆 diário antigo = digitado − o automático das pessoas; ou só a estimativa AMS ----
    out.dias.forEach(x=>{ const d=x.d; const man=pcDiaMan(c,fid,d); const peopleAuto=eq.reduce((s,rec)=>s+pcAlocDiaAuto(rec,fid,d,c),0);
      let aj=0; if(man!=null) aj=man-peopleAuto; else { const est=pcGradeAmsDia(c,f,d,x.util); if(est){ aj=est; out.ajusteAms[fid][d]=est; } }
      if(Math.abs(aj)>1e-9){ out.ajuste[fid][d]=aj; F.aj+=aj; F.p+=aj; porDia[d].aj+=aj; porDia[d].p+=aj; if(d<=hoje) F.pAte+=aj; } });
  });
  // ---- totais ----
  out.dias.forEach(x=>{ const v=porDia[x.d]; out.porDia[x.d]={ p:pcGr2(v.p), r:pcGr2(v.r), aj:pcGr2(v.aj) }; tot.p+=v.p; tot.r+=v.r; if(x.d<=hoje){ tot.pAte+=v.p; tot.rAte+=v.r; } });
  Object.keys(porFr).forEach(k=>{ const v=porFr[k]; out.porFrente[k]={ p:pcGr2(v.p), r:pcGr2(v.r), saldo:pcGr2(v.rAte-v.pAte), aj:pcGr2(v.aj) }; });
  Object.keys(porPes).forEach(k=>{ const v=porPes[k]; out.porPessoa[k]={ p:pcGr2(v.p), r:pcGr2(v.r), saldo:pcGr2(v.rAte-v.pAte) }; });
  out.tot={ p:pcGr2(tot.p), r:pcGr2(tot.r), saldo:pcGr2(tot.rAte-tot.pAte) };
  // ---- ciclos do contrato dentro da janela: o que a grade soma × o que VAI PARA A NOTA (pcFrPeriodo) ----
  if(frs.length) pcPeriodos(c,de,ate).forEach(Pj=>{ const cic=pcPeriodos(c,Pj.ini,Pj.fim).find(q=>q.ym===Pj.ym)||Pj; const a=cic.iniPlano, b=cic.fimPlano;
    const ci={ ym:cic.ym, ini:a, fim:b, nota:cic.nota, p:0, r:0, apur:null, fonte:'', vaiNota:0, parcial:!(a>=de&&b<=ate), porFrente:{} }; const fontes=new Set(); let preH=0, nPre=0, nAp=0;
    frs.forEach(f=>{ const fid=f.id; let p=0, r=0;
      out.dias.forEach(x=>{ if(x.d<a||x.d>b) return; p+=(out.ajuste[fid][x.d]||0); });
      out.linhas.forEach(L=>{ if(L.fid!==fid) return; out.dias.forEach(x=>{ if(x.d<a||x.d>b) return; const q=L.cel[x.d]; p+=q.p; if(q.r!=null) r+=q.r; }); });
      const x=pcFrPeriodo(c,f,cic); fontes.add(x.fonte); ci.vaiNota+=x.h; if(x.ap){ ci.apur=(ci.apur||0)+(Number(x.ap.h)||0); nAp++; if(x.pre){ preH+=Number(x.ap.h)||0; nPre++; } }
      ci.porFrente[fid]={ p:pcGr2(p), r:pcGr2(r), h:x.h, fonte:x.fonte, apur:x.ap?(Number(x.ap.h)||0):null, aparcial:!!(x.ap&&x.ap.parcial), ...(x.pre?{ pre:true }:{}) }; ci.p+=p; ci.r+=r; });
    ci.p=pcGr2(ci.p); ci.r=pcGr2(ci.r); ci.vaiNota=pcGr2(ci.vaiNota); if(ci.apur!=null) ci.apur=pcGr2(ci.apur);
    if(nPre){ ci.preH=pcGr2(preH); ci.nPre=nPre; ci.nAp=nAp; }   // R108: a parte da apuração que é PRÉ (Jira) — o cabeçalho da grade a separa da oficial; sem pré o objeto é o de antes
    ci.fonte=fontes.size===1?[...fontes][0]:(fontes.size?'misto':''); out.ciclos.push(ci); });
  return out; }

// pcGradeValida(c, cels, quem, papeis, hoje, real?) — as MESMAS regras do servidor (1–7 do plano), para a tela avisar antes de enviar.
//   cels = [{f,p,d,h|null}] (ou mapa "f|p|d" → h|{h}); quem = {accountId}; papeis = papeisDe(); real = realizado já lançado (soma do dia).
//   → { ok (sem erros), cels (as válidas, h já em múltiplos de 0,25), erros:[{f,p,d,regra,motivo}], avisos:[{f,p,d,regra,motivo,confirmar?}] }
//   regra 0 = permissão (D3) · 1 vigência · 2 projeto · 3 alocação · 4 horas/Σ do dia · 5 futuro · 6 fim de semana/feriado · 7 ciclo apurado
function pcGradeValida(c, cels, quem, papeis, hoje, real){
  hoje=pcData(hoje)?hoje:hojeSP(); c=c||{}; const R=real&&typeof real==='object'?real:{};
  const lista=Array.isArray(cels)?cels:Object.keys(cels||{}).map(k=>{ const [f,p,d]=k.split('|'); const v=cels[k]; return { f, p, d, h:(v&&typeof v==='object')?v.h:v }; });
  const erros=[], avisos=[]; const ruins=new Set(); const eq=pcEquipeR(c); const eu=(quem&&quem.accountId)||''; const gestor=pcGradeEhGestor(papeis);
  const fim=(!c.semFim&&pcData(c.fim))?c.fim:'';
  const E=(x,regra,motivo,i)=>{ erros.push({ f:x.f, p:x.p, d:x.d, regra, motivo }); ruins.add(i); }; const A=(x,regra,motivo,extra)=>{ avisos.push(Object.assign({ f:x.f, p:x.p, d:x.d, regra, motivo }, extra||{})); };
  const novas=[];
  lista.forEach((x,i)=>{ if(!x||typeof x!=='object'){ erros.push({ f:'', p:'', d:'', regra:0, motivo:'célula inválida' }); ruins.add(i); return; }
    const apaga=(x.h===null||x.h===undefined||x.h==='');
    if(!pcData(x.d)){ E(x,0,'dia inválido',i); return; } if(!x.f||!x.p){ E(x,0,'célula sem projeto ou profissional',i); return; }
    if(!pcGradePodeEditar(x.p,{ accountId:eu },papeis)){ E(x,0,String(x.p).startsWith('rc:')?'só gestor lança as horas de um recurso sem conta no Jira':'só gestor edita as horas de outra pessoa',i); return; }
    if(!pcFrente(c,x.f)){ E(x,2,'o projeto não pertence ao contrato',i); return; }
    const ap=pcApurDe(c,pcYmDaData(c,x.d),x.f);
    if(ap&&!ap.parcial&&!ap.pre){ if(!gestor){ E(x,7,'o ciclo já foi apurado — só gestor altera as horas dele',i); return; } A(x,7,'o ciclo já foi apurado: a nota não muda sozinha',{ confirmar:true }); }
    if(apaga) { novas.push({ i, x, h:null }); return; }
    const n=Number(String(x.h).replace(',','.')); if(!isFinite(n)||n<0||n>24){ E(x,4,'as horas do dia vão de 0 a 24',i); return; }
    const h=Math.round(n*4)/4;
    if(pcData(c.inicio)&&x.d<c.inicio||(fim&&x.d>fim)){ E(x,1,'fora da vigência do contrato',i); return; }
    if(x.d>hoje){ E(x,5,'realizado em dia futuro não pode ser lançado',i); return; }
    const rec=eq.find(p=>pcPid(p)===x.p); const tr=rec&&Array.isArray(rec.regras)?rec.regras.filter(r=>r&&pcRegraFr(c,r)===x.f):[];
    if(!rec||!tr.length){ E(x,3,'aloque a pessoa no projeto primeiro',i); return; }
    if(!tr.some(r=>pcData(r.de)&&pcData(r.ate)&&x.d>=r.de&&x.d<=r.ate)) A(x,3,'fora do período alocado');
    if(!(ehUtil(x.d)&&!ehFeriado(x.d))) A(x,6,'fim de semana ou feriado');
    novas.push({ i, x, h }); });
  // Σ da pessoa no dia, somando TODOS os projetos do contrato (o lançado + o que está sendo enviado)
  const soma={}; Object.keys(R).forEach(k=>{ const [,p,d]=k.split('|'); const v=R[k]; const h=Number(typeof v==='object'?(v&&v.h):v); if(isFinite(h)) soma[p+'|'+d]=(soma[p+'|'+d]||0)+h; });
  const nova={}; novas.forEach(n=>{ const k=pcGradeChave(n.x.f,n.x.p,n.x.d); nova[k]=n.h; });
  Object.keys(nova).forEach(k=>{ const [f,p,d]=k.split('|'); const ant=R[k]; const a=Number(typeof ant==='object'?(ant&&ant.h):ant); soma[p+'|'+d]=(soma[p+'|'+d]||0)-(isFinite(a)?a:0)+(nova[k]==null?0:nova[k]); });
  novas.forEach(n=>{ if(n.h==null) return; const t=soma[n.x.p+'|'+n.x.d]||0;
    if(t>24+1e-9) E(n.x,4,`a soma do dia passa de 24h (${pcGr2(t)}h somando todos os projetos)`,n.i); else if(t>12+1e-9) A(n.x,4,`mais de 12h no dia (${pcGr2(t)}h somando todos os projetos)`); });
  const ok=novas.filter(n=>!ruins.has(n.i)).map(n=>({ f:n.x.f, p:n.x.p, d:n.x.d, h:n.h }));
  return { ok:!erros.length, cels:ok, erros, avisos }; }

// Agregado acima do contrato: a soma das grades dos contratos de UM parceiro (realPorContrato: {contratoId → mapa cel}).
function pcGradeParceiro(parceiroId, o, realPorContrato, jiraPorContrato){
  o=o||{}; const out={ parceiroId, contratos:[], porDia:{}, tot:{ p:0, r:0, saldo:0 }, semLanc:0 }; if(!parceiroId) return out;
  pcListaR().forEach(c=>{ const p=pcParceiroDe(c); if(!p||p.id!==parceiroId) return;
    const g=pcGradeCalc(c,{ de:o.de, ate:o.ate, hoje:o.hoje, eu:o.eu },(realPorContrato||{})[c.id]||{},(jiraPorContrato||{})[c.id]||{});
    out.contratos.push({ id:c.id, cod:(c.cod||''), nome:c.consultoria||'', grade:g });
    out.tot.p+=g.tot.p; out.tot.r+=g.tot.r; out.tot.saldo+=g.tot.saldo; out.semLanc+=g.semLanc;
    Object.keys(g.porDia).forEach(d=>{ const x=out.porDia[d]||(out.porDia[d]={ p:0, r:0 }); x.p=pcGr2(x.p+g.porDia[d].p); x.r=pcGr2(x.r+g.porDia[d].r); }); });
  out.tot={ p:pcGr2(out.tot.p), r:pcGr2(out.tot.r), saldo:pcGr2(out.tot.saldo) }; return out; }

// ===========================================================================
// 🛠️ PRÉ-APURAÇÃO DO AMS PELOS CHAMADOS DO JIRA (R108, 2026-12-03). Módulo PURO (sem DOM, sem rede): a tela (16j) e a 🗓 grade só consomem.
// Enquanto a planilha do parceiro não chega, as horas apontadas nos chamados da frente 🛠️ AMS (projeto `f.proj` no Jira) viram uma
// PRÉ-apuração: `c.apur[ym][fid] = {h, fonte:'jira', pre:true, n, em, por[, parcial, ate]}` — o MESMO lugar das apurações, então nota,
// Odoo e caixa seguem lendo `pcFrPeriodo` sem conta nova. A apuração OFICIAL (planilha, ✔ digitada, timesheet) sempre a substitui e a
// pré nunca sobrescreve uma oficial (pcPreGrava). Regra da frente: `f.jira = { termos:'Cast > Axia; INC0', tk:{ 'DCP-14':1, 'DCP-1':0 } }`
// — `termos` casa o TÍTULO do chamado principal; `tk` são só as exceções decididas à mão (1 = entra, 0 = ignorado nesta frente).
// Leitores NUNCA criam `f.jira`; só os setters (pcPreTermosSet / pcPreTkSet) e quem chama faz salvaCfg().
// ===========================================================================
const PC_PRE_TK_MAX=300;
const PC_PRE_RE_CHAVE=/^[A-Z][A-Z0-9_]*-\d+$/;
function pcPreNorm(s){ return pcNomeNorm(s); }
// A regra da frente: { proj, termos:[norm…], tk:{K:0|1}, ativa } — ativa = AMS com projeto e (algum termo ou algum tk===1).
function pcPreRegra(f){ const j=(f&&f.jira&&typeof f.jira==='object')?f.jira:null; const proj=String((f&&f.proj)||'').trim().toUpperCase();
  const termos=String((j&&j.termos)||'').split(';').map(pcPreNorm).filter(Boolean); const tk={};
  if(j&&j.tk&&typeof j.tk==='object') Object.keys(j.tk).forEach(k=>{ const v=Number(j.tk[k]); if(v===1||v===0) tk[String(k).trim().toUpperCase()]=v; });
  const ativa=pcFrTipo(f)==='ams'&&!!proj&&(termos.length>0||Object.keys(tk).some(k=>tk[k]===1));
  return { proj, termos, tk, ativa }; }
function pcPreCasa(f, resumo){ const t=pcPreNorm(resumo); if(!t) return false; return pcPreRegra(f).termos.some(x=>t.includes(x)); }
// As frentes AMS de TODOS os contratos ligadas a um projeto do Jira (ordem estável: contrato, frente).
// Com a janela [ini, fim] só disputam o chamado as frentes VIGENTES nela: contrato que já acabou (ou que só começa depois) e frente AMS
// que só vale a partir de `f.de` depois da janela ficam de fora — o contrato renovado (⧉ duplicado) não entra em conflito com o antigo.
// Sem janela (ini/fim inválidos) = todas, como antes.
function pcPreVigente(c, f, ini, fim){ if(!pcData(ini)||!pcData(fim)) return true;
  if(pcData(c.inicio)&&c.inicio>fim) return false; if(pcData(c.fim)&&!c.semFim&&c.fim<ini) return false; if(pcData(f.de)&&f.de>fim) return false; return true; }
// `sempre` = ids de frente que entram mesmo fora da vigência (a que a tela está mostrando).
function pcPreFrentesDoProjeto(proj, ini, fim, sempre){ const k=String(proj||'').trim().toUpperCase(); const out=[]; if(!k) return out;
  pcListaR().forEach(c=>{ pcFrentes(c).forEach(f=>{ if(pcFrTipo(f)==='ams'&&String(f.proj||'').trim().toUpperCase()===k&&(pcPreVigente(c,f,ini,fim)||(sempre&&sempre.has&&sempre.has(f.id)))) out.push({ c, f }); }); }); return out; }
// A regra com as decisões ainda não salvas do modal por cima (null apaga a exceção salva).
function pcPreRegraCom(f, tkExtra){ const R=pcPreRegra(f); if(tkExtra&&typeof tkExtra==='object') Object.keys(tkExtra).forEach(k0=>{ const k=String(k0).trim().toUpperCase(); const v=tkExtra[k0];
    if(v===1||v===0||v==='1'||v==='0') R.tk[k]=Number(v); else delete R.tk[k]; });
  R.ativa=pcFrTipo(f)==='ams'&&!!R.proj&&(R.termos.length>0||Object.keys(R.tk).some(k=>R.tk[k]===1)); return R; }
// De quem é cada chamado PRINCIPAL do projeto (a classificação ÚNICA — pcPreCalc e a 🗓 grade usam esta):
//   lista = [{c, f, R}] (as frentes AMS do projeto, R = regra efetiva); devolve { [principal]: {c,f,porque} | {c:null,f:null,conflito:[{c,f}]} | null }.
//   1) tk===1 numa só frente → dela ('manual'); em 2+ → conflito · 2) sem manual: termo casa (e tk!==0 naquela frente) numa só → dela ('termo');
//   em 2+ → conflito · 3) ninguém → null. Quem tem tk===0 perde o casamento por termo SÓ naquela frente.
function pcPreDonoLista(tempo, proj, lista){ const out={}; const P=String(proj||'').trim().toUpperCase(); const W=(tempo&&Array.isArray(tempo.worklogs))?tempo.worklogs:[]; const res=(tempo&&tempo.resumos)||{};
  W.forEach(w=>{ if(!w||String(w.p||'').toUpperCase()!==P) return; const k=w.pk||w.k; if(!k||k in out) return; const tit=pcPreNorm(res[k]);
    const man=lista.filter(x=>x.R.tk[k]===1);
    if(man.length===1){ out[k]={ c:man[0].c, f:man[0].f, porque:'manual' }; return; }
    if(man.length>1){ out[k]={ c:null, f:null, conflito:man.map(x=>({ c:x.c, f:x.f })) }; return; }
    const ter=tit?lista.filter(x=>x.R.tk[k]!==0&&x.R.termos.some(t=>tit.includes(t))):[];
    if(ter.length===1) out[k]={ c:ter[0].c, f:ter[0].f, porque:'termo' }; else if(ter.length>1) out[k]={ c:null, f:null, conflito:ter.map(x=>({ c:x.c, f:x.f })) }; else out[k]=null; });
  return out; }
function pcPreDonoDe(tempo, proj, o){ o=o||{}; const lista=pcPreFrentesDoProjeto(proj,o.ini,o.fim,o.sempre).map(x=>({ c:x.c, f:x.f, R:pcPreRegraCom(x.f,o.tkDe&&o.tkDe[x.f.id]) })); return pcPreDonoLista(tempo,proj,lista); }
const pcPre2=(n)=>Math.round(n*100)/100;
// pcPreCalc(c, f, per, tempo, o) — a pré-apuração de UMA frente num ciclo (fonte ÚNICA). per = {ym, ini, fim} (iniPlano/fimPlano do pcPeriodos);
//   tempo = payload do /api/tempo ({meta, worklogs, resumos, chamados, pessoas}); o = { hoje, tk? } (tk = decisões ainda não salvas do modal).
//   → { ok, motivo:''|'sem-proj'|'sem-regra'|'sem-dados'|'fora-da-leitura', ym, ini, fim, ate, parcial, h, seg, n,
//       tickets:[{k,resumo,tipo,h,seg,porque,subs:[k…],pessoas:[{a,nome,h}]}], porPessoa:[{a,nome,h}], porDia:{d:h},
//       semRegra:[{k,resumo,tipo,h}], hSemRegra, conflitos:[{k,resumo,h,frentes:[nome…]}], ignorados:[{k,resumo,h}], naoFat:{h,n}, truncado }
//   `sem-regra` (frente AMS com projeto mas sem termo nem chamado incluído) devolve ok:false MAS com as listas calculadas (o ❓ serve para incluir à mão).
function pcPreCalc(c, f, per, tempo, o){ o=o||{}; per=per||{}; const hoje=pcData(o.hoje)?o.hoje:hojeSP(); const ini=per.ini, fim=per.fim;
  const ate=(pcData(fim)&&fim<hoje)?fim:hoje; const parcial=pcData(fim)?hoje<fim:false;
  const out={ ok:false, motivo:'', ym:per.ym||'', ini, fim, ate, parcial, h:0, seg:0, n:0, tickets:[], porPessoa:[], porDia:{}, semRegra:[], hSemRegra:0, conflitos:[], ignorados:[], naoFat:{ h:0, n:0 }, truncado:!!(tempo&&tempo.meta&&tempo.meta.truncado) };
  const R=pcPreRegraCom(f,o.tk); if(!R.proj){ out.motivo='sem-proj'; return out; }
  if(!tempo||typeof tempo!=='object'||!Array.isArray(tempo.worklogs)){ out.motivo='sem-dados'; return out; }
  const M=tempo.meta||{}; if(M.janela!=='custom'||!pcData(M.startDate)||!pcData(M.endDate)||!pcData(ini)||M.startDate>ini||M.endDate<ate){ out.motivo='fora-da-leitura'; return out; }
  // as frentes que disputam os chamados do projeto: as do cfg (a frente passada vale no lugar da salva — o modal pode ter termos novos)
  const lista=pcPreFrentesDoProjeto(R.proj,ini,pcData(fim)?fim:ate).map(x=>(x.f.id===f.id&&(!c||x.c.id===c.id))?{ c:c||x.c, f, R }:{ c:x.c, f:x.f, R:pcPreRegraCom(x.f) });
  if(!lista.some(x=>x.f.id===f.id&&x.c&&c&&x.c.id===c.id)&&!lista.some(x=>x.f===f)) lista.push({ c, f, R });
  const dono=pcPreDonoLista(tempo,R.proj,lista); const meu=(d)=>!!(d&&d.f&&d.f.id===f.id&&(!c||!d.c||d.c.id===c.id));
  const res=tempo.resumos||{}, cham=tempo.chamados||{}, pes=tempo.pessoas||{}; const nomeDe=(a)=>{ const p=pes[a]; return (typeof p==='string'?p:(p&&p.nome))||a; };
  // soma em SEGUNDOS por chamado principal (só o recorte do ciclo, só o projeto da frente)
  const por={}; const naoFat={}; 
  tempo.worklogs.forEach(w=>{ if(!w||String(w.p||'').toUpperCase()!==R.proj) return; const d=String(w.d||'').slice(0,10); if(!pcData(d)||d<ini||d>ate) return;
    const k=w.pk||w.k; if(!k) return; const seg=Number(w.s)||0; const fat=(w.f===undefined||w.f===null)?true:!!Number(w.f);
    if(!fat){ naoFat[k]=(naoFat[k]||0)+seg; return; }
    const x=por[k]||(por[k]={ k, seg:0, subs:new Set(), pes:{}, dia:{}, tipo:'' }); x.seg+=seg; if(w.pk&&w.k&&w.k!==w.pk) x.subs.add(w.k); else if(!x.tipo&&w.t) x.tipo=w.t;
    x.pes[w.a]=(x.pes[w.a]||0)+seg; x.dia[d]=(x.dia[d]||0)+seg; });
  const nomeFr=(x,mais)=>(mais&&typeof pcCod==='function'&&x.c)?`${pcCod(x.c)} · ${pcFrNome(x.f)}`:pcFrNome(x.f);   // frentes de contratos diferentes: o código do contrato distingue
  const linha=(x)=>({ k:x.k, resumo:res[x.k]||'', tipo:(cham[x.k]&&cham[x.k].t)||x.tipo||'', h:pcPre2(x.seg/3600), seg:x.seg });
  let seg=0; const pesTot={}, diaTot={};
  Object.keys(por).forEach(k=>{ const x=por[k]; const d=dono[k]; const tk=R.tk[k];
    if(meu(d)){ const L=linha(x); out.tickets.push({ ...L, porque:d.porque, subs:[...x.subs].sort(), pessoas:Object.keys(x.pes).map(a=>({ a, nome:nomeDe(a), h:pcPre2(x.pes[a]/3600) })).sort((p,q)=>q.h-p.h) });
      seg+=x.seg; Object.keys(x.pes).forEach(a=>{ pesTot[a]=(pesTot[a]||0)+x.pes[a]; }); Object.keys(x.dia).forEach(dd=>{ diaTot[dd]=(diaTot[dd]||0)+x.dia[dd]; }); return; }
    if(tk===0){ out.ignorados.push(linha(x)); return; }
    if(d&&d.f) return;                                                  // é de OUTRA frente
    if(d&&d.conflito){ if(d.conflito.some(y=>meu({ c:y.c, f:y.f }))) out.conflitos.push({ ...linha(x), frentes:d.conflito.map(y=>nomeFr(y,new Set(d.conflito.map(z=>z.c&&z.c.id)).size>1)) }); return; }
    out.semRegra.push(linha(x)); });
  Object.keys(naoFat).forEach(k=>{ const d=dono[k]; if(d&&d.f&&!meu(d)) return; out.naoFat.h+=naoFat[k]; out.naoFat.n++; });
  const ord=(a,b)=>b.seg-a.seg||(a.k<b.k?-1:1); out.tickets.sort(ord); out.semRegra.sort(ord); out.ignorados.sort(ord); out.conflitos.sort(ord);
  out.seg=seg; out.h=pcPre2(seg/3600); out.n=out.tickets.length;
  out.porPessoa=Object.keys(pesTot).map(a=>({ a, nome:nomeDe(a), h:pcPre2(pesTot[a]/3600) })).sort((p,q)=>q.h-p.h);
  Object.keys(diaTot).sort().forEach(d=>{ out.porDia[d]=pcPre2(diaTot[d]/3600); });
  out.hSemRegra=pcPre2(out.semRegra.reduce((s,x)=>s+x.seg,0)/3600); out.naoFat.h=pcPre2(out.naoFat.h/3600);
  out.ok=R.ativa; out.motivo=R.ativa?'':'sem-regra'; return out; }
// Grava a pré-apuração do ciclo na cfg (NÃO chama salvaCfg): { ok:true, ap } | { ok:false, motivo:'oficial'|'vazio'|'sem-regra' }.
// I2: nunca sobrescreve uma apuração oficial (a que existe e não é `pre`).
function pcPreGrava(c, f, ym, R, quem){ const ant=pcApurDe(c,ym,f.id); if(ant&&!ant.pre) return { ok:false, motivo:'oficial' };
  if(!R||R.motivo==='sem-regra') return { ok:false, motivo:'sem-regra' }; if(!R.ok||!(R.n>0)) return { ok:false, motivo:'vazio' };
  const por=String((quem&&typeof quem==='object')?(quem.nome||quem.email||''):(quem||'')).trim()||'alguém';
  const ap={ h:pcPre2(R.h), fonte:'jira', pre:true, n:R.n, em:hojeSP(), por, ks:R.tickets.map(t=>t.k).sort().slice(0,PC_PRE_TK_MAX), ...(R.parcial?{ parcial:true, ate:R.ate }:{}) };   // `ks` = os chamados principais usados (pcPreSobrepoe avisa quando mudam de frente)
  pcApurSet(c,ym,f.id,ap); return { ok:true, ap }; }
function pcApurOficial(ap){ return !!ap&&!ap.pre; }
// Mescla de três vias da cfg (01 › cfgAdotaRemoto): a pré NUNCA se mistura com uma oficial. `mesclado` é o resultado do cfgMescla3 (alterado no lugar e devolvido);
// onde um lado é oficial (existe e não é `pre`) e o OUTRO é uma pré, o mesclado fica com a entrada oficial INTEIRA (cópia); duas oficiais, ausência ou exclusão = mescla normal.
// Casa contratos por `id` em `parcerias[]`; contrato que não existe mais no mesclado é ignorado.
function pcApurMesclaGuarda(local, remoto, mesclado, base){
  const L=(local&&Array.isArray(local.parcerias))?local.parcerias:[], R=(remoto&&Array.isArray(remoto.parcerias))?remoto.parcerias:[], M=(mesclado&&Array.isArray(mesclado.parcerias))?mesclado.parcerias:[], B=(base&&Array.isArray(base.parcerias))?base.parcerias:[];
  const igual=(a,b)=>JSON.stringify(a===undefined?null:a)===JSON.stringify(b===undefined?null:b);
  const of=(x)=>!!x&&typeof x==='object'&&!x.pre; const cp=(x)=>JSON.parse(JSON.stringify(x));
  const ent=(c,ym,fid)=>{ const a=c&&c.apur&&typeof c.apur==='object'?c.apur[ym]:null; return (a&&typeof a==='object')?a[fid]:undefined; };
  M.forEach(cm=>{ if(!cm||typeof cm!=='object'||!cm.id) return; const cl=L.find(x=>x&&x.id===cm.id), cr=R.find(x=>x&&x.id===cm.id), cb=B.find(x=>x&&x.id===cm.id);
    const ap=(c)=>(c&&c.apur&&typeof c.apur==='object')?c.apur:{}; const yms=new Set([...Object.keys(ap(cl)),...Object.keys(ap(cr))]);
    yms.forEach(ym=>{ const fids=new Set([...Object.keys(ap(cl)[ym]||{}),...Object.keys(ap(cr)[ym]||{})]);
      fids.forEach(fid=>{ const lo=ent(cl,ym,fid), re=ent(cr,ym,fid), ba=ent(cb,ym,fid); let poe=null;
        if(of(lo)&&of(re)) return;                         // duas oficiais: mescla normal
        // só o caso da pré × oficial (o resto — apagar, ausente — é da mescla normal). Vale a oficial INTEIRA, a não ser que o lado
        // oficial seja o que veio da base sem mudança e o da pré tenha mudado: aí quem gravou a pré tirou a oficial de propósito (↺).
        if(of(re)&&lo&&lo.pre) poe=(igual(re,ba)&&!igual(lo,ba))?lo:re; else if(of(lo)&&re&&re.pre) poe=(igual(lo,ba)&&!igual(re,ba))?re:lo; else return;
        if(!cm.apur||typeof cm.apur!=='object') cm.apur={}; if(!cm.apur[ym]||typeof cm.apur[ym]!=='object') cm.apur[ym]={}; cm.apur[ym][fid]=cp(poe); }); }); });
  return mesclado; }
// Chamados que mudaram de frente depois de uma pré gravada (modal 🛠️ depois de gravar/salvar): devolve [{ c, f, ym, lado:'esta'|'outra' }] — a pré de `lado` está velha.
//   Compara os `ks` gravados com os chamados que CADA frente tem hoje (pcPreCalc com a mesma leitura). Pré antiga sem `ks` = nunca avisa. o = { hoje, perDe(c2)→{ym,ini,fim} }.
function pcPreSobrepoe(c, f, ym, per, tempo, o){ o=o||{}; const out=[]; if(!c||!f||!f.proj||!tempo) return out;
  const R1=pcPreCalc(c,f,per,tempo,{ hoje:o.hoje }); const k1=new Set((R1.tickets||[]).map(t=>t.k)); const me=pcApurDe(c,ym,f.id);
  pcPreFrentesDoProjeto(f.proj,per.ini,per.fim).forEach(x=>{ if(x.f.id===f.id&&x.c.id===c.id) return; const per2=(typeof o.perDe==='function'&&x.c.id!==c.id)?o.perDe(x.c):per; if(!per2) return;
    const R2=pcPreCalc(x.c,x.f,per2,tempo,{ hoje:o.hoje }); const k2=new Set((R2.tickets||[]).map(t=>t.k)); const ap2=pcApurDe(x.c,ym,x.f.id);
    if(me&&me.pre&&Array.isArray(me.ks)&&me.ks.some(k=>k2.has(k))) out.push({ c, f, ym, lado:'esta' });
    if(ap2&&ap2.pre&&Array.isArray(ap2.ks)&&ap2.ks.some(k=>k1.has(k))) out.push({ c:x.c, f:x.f, ym, lado:'outra' }); });
  return out; }
// Setters da regra (criam `f.jira`; quem chama faz salvaCfg()). Termos: texto livre separado por `;`. Exceção: v = 1 | 0 | null (apaga).
function pcPreLimpaJira(f){ const j=f.jira; if(!j) return; if(j.tk&&!Object.keys(j.tk).length) delete j.tk; if(!String(j.termos||'').trim()) delete j.termos; if(!Object.keys(j).length) delete f.jira; }
function pcPreTermosSet(f, txt){ const s=String(txt==null?'':txt).replace(/\s+/g,' ').trim().slice(0,300); if(!s&&!f.jira) return ''; if(!f.jira||typeof f.jira!=='object') f.jira={};
  if(s) f.jira.termos=s; else delete f.jira.termos; pcPreLimpaJira(f); return s; }
function pcPreTkSet(f, k, v){ const K=String(k||'').trim().toUpperCase(); if(!PC_PRE_RE_CHAVE.test(K)) return false; const n=(v===1||v===0||v==='1'||v==='0')?Number(v):null;
  if(n==null){ if(f.jira&&f.jira.tk){ delete f.jira.tk[K]; pcPreLimpaJira(f); } return true; }
  if(!f.jira||typeof f.jira!=='object') f.jira={}; if(!f.jira.tk||typeof f.jira.tk!=='object') f.jira.tk={};
  if(!(K in f.jira.tk)&&Object.keys(f.jira.tk).length>=PC_PRE_TK_MAX){ pcPreLimpaJira(f); return false; }
  f.jira.tk[K]=n; return true; }
