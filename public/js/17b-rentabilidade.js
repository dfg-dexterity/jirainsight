// Jira Insights · 17b · 💹 RENTABILIDADE DE PROJETOS — cadastro do projeto, planner visual pessoa × mês, cenários e simulações.
// ===========================================================================
// A base é o PROJETO DO JIRA: cada plano aponta um projeto (obrigatório) e guarda
// duração (início + meses), carga de trabalho VENDIDA em HORAS POR DIA ÚTIL (ou um
// total) e o VALOR DA HORA VENDIDA → receita = horas vendidas × valor. Em cada
// CENÁRIO, a grade pessoa × mês diz quem trabalha quanto (execução ou gestão); o
// custo é SEMPRE horas × custo/h da pessoa (cfg.custosPessoa / vaga planejada) — o
// custo do funcionário serve só para medir custo, nunca entra na receita. Daí saem
// esforço previsto, eficiência (esforço ÷ vendidas), horas economizadas, margem,
// receita por hora trabalhada e a folga para alocar alguém mais barato mantendo a
// margem-meta. O REALIZADO (worklogs do Clockwork no projeto do Jira) entra na grade
// (linha "↳ realizado" sob cada pessoa), nos gráficos e na RENTABILIDADE REAL:
// custo realizado × previsto, margem real e projetada, eficiência real. Tudo salvo
// na config compartilhada (cfg.rentab); gestores editam, os demais leem.
//
// 💵 MODELO DE RECEITA POR TIPO DE PROJETO (pedido de 2026-09-13) — cada plano tem um
// `tipo`, sugerido pela categoria do projeto no Jira e ajustável:
//   • horas   (DEA/PEA/AMS): início e fim, horas por dia útil alocadas e valor da hora
//              → receita prevista mês a mês ("precisão de receita"), receita realizada
//              (horas faturáveis × valor) e a cotação no Odoo (ordem de venda com o
//              faturamento previsto por mês).
//   • fechado (DEF/PEF): valor do projeto + MARCOS DE FATURAMENTO (data, %, épico)
//              → curva de faturamento, faturado × a faturar, valor-hora efetivo.
//   • interno (IMI/IPA/ITPR): ORÇAMENTO de custo global, consumido pela alocação da
//              equipe (por período, horas/dia ou total) → saldo, consumo e projeção.
//
// 🤝 CONTRATO, ALOCAÇÃO POR REGRA, PERÍODOS DE FATURAMENTO E ODOO (pedido de 2026-09-13):
//   • p.hist[] — HISTÓRICO do plano: quem gravou/alterou o quê (dados campo a campo, cenários, alocação,
//     marcos, simulador, Odoo); edições seguidas do mesmo tipo viram um registro com contador.
//   • p.contrato — o 🤝 CONTRATO DE PARCERIA (cfg.parcerias, módulo 16b): cliente e valor-hora vêm dele e a
//     receita prevista é quebrada nos PERÍODOS DE FATURAMENTO do contrato (fechamento "até o dia N", ajustável
//     por mês) em vez do mês civil.
//   • al.regra — ALOCAÇÃO POR REGRA: % do dia da pessoa (meta diária), h/dia útil, h/mês ou total, num período
//     de DATAS; as horas de cada mês saem dos dias úteis (feriados descontados) e são recalculadas quando o
//     prazo do plano muda. Digitar na grade tira a regra (vira manual).
//   • p.odoo — a ORDEM DE VENDA no Odoo nasce com UM ITEM POR PERÍODO de faturamento (itens[] guarda o id da
//     linha por mês) e a SINCRONIZAÇÃO (/api/resumo?acao=odoo-venda-status) traz o estado da ordem, o que foi
//     faturado por linha e as faturas — o período vira "faturado"/"pago" sozinho e o histórico registra.
//
// 🔁 TERCEIRIZADO INTERNO (pedido de 2026-11-02): o terceiro papel da alocação. A pessoa é de outra área da Dexterity
// e fica "cedida" ao projeto que foi vendido; o projeto paga um VALOR-HORA DE REPASSE por alocação (al.rep, R$/h —
// vazio = o custo/h da pessoa, e aí os números são IDÊNTICOS aos da execução). Duas visões do custo:
//   • do PROJETO (custo, margem, mgp): horas × repasse para o terceirizado, horas × custo/h para os demais;
//   • CONSOLIDADA (custoCons, margemCons, mgpCons): sempre horas × custo/h real de todo mundo — o que a empresa gasta.
// A diferença (repasse − custo real) é o resultado da área que cede (resultadoCedente). rpRepH é a leitura ÚNICA do
// valor que o projeto paga por hora e rpEsf a soma ÚNICA de horas (execução + gestão + terceirizado). O realizado
// de quem tem alocação terceirizada com repasse também é custeado pelo repasse (rpCustoRealH). Tem porte no
// servidor (api/_lib/rentab.js: rpCustoH/rpRepH/rpCalcResumo/rpPrevAte/rpStatusK) e o gate de paridade confere.
//
// 🗓 CICLO DO CLIENTE × NOSSO CICLO (pedido de 2026-11-02): o NOSSO ciclo é o mês civil (planner, horas vendidas por mês, tabela
// mensal); o ciclo de FATURAMENTO do cliente (ex.: NTT fecha dia 25 e nomeia o ciclo pelo mês do fechamento) é o de cfg.clientes
// (módulo 16g, p.clienteId). Os PERÍODOS DE FATURAMENTO (rpPeriodosFat → Odoo, 🧾 Próximas notas) vêm de rpCiclosDe, na ordem:
// cliente cadastrado › 🤝 contrato de parceria (fatFecha/ajustes) › mês civil. O cliente usa o MESMO modelo de ciclo do contrato
// (fatFecha/fatDia/ajustes), por isso pcPeriodos serve aos dois sem mudar — e o servidor tem o porte (rpCiclosDe/rpPeriodosFat).
//
// 💰 FATURAMENTO PELO VENDIDO + ⚖️ VENDIDO × GASTO (pedido de 2026-11-02): no escopo aberto o cliente paga o valor CHEIO — a receita
// faturada de cada CICLO DO CLIENTE é (horas vendidas rateadas naquele ciclo × valor-hora), mesmo que a equipe gaste menos; a diferença
// é GANHO (horas gastas abaixo das faturadas, verde, sinal +) e gastar acima é PERDA (vermelho, sinal −). Regra (rpFatCalc/rpFatAte):
// ciclo FECHADO conta inteiro, o ciclo corrente conta pro rata dos dias úteis decorridos (rpFracaoCiclo), o ciclo que começa depois do fim
// do contrato conta zero — a menos que a pessoa DIGITE as horas do ciclo (p.fatMan['AAAA-MM'], vazio = volta ao automático; irmão do
// p.vendMan). p.fatBase = 'vendido' (padrão) ou 'apontado' (a regra antiga: horas faturáveis apontadas × valor-hora). rpPeriodosFat
// continua PURA (sem realizado): cada ciclo traz horasAuto (a conta), man, horas (digitada ou automática — o que vai ao Odoo) e
// encerrado; o realizado entra por rpFatCalc (rpReal.porDia → gastas, Δ, faturado até aqui, valor-hora efetivo, % do ciclo × % consumido,
// projeção no fim do ciclo). rpVendEntre (vendidas num intervalo) é o porte do servidor e alimenta as semanas (rpSemanas). Tudo tem porte em
// api/_lib/rentab.js e o gate de paridade confere. Leitores NÃO criam p.fatMan (só o setter), pela mesma razão do vendMan.
//
// 📖 INDICADORES EXPLICADOS (pedido de 2026-11-02): todo indicador da tela tem a explicação em linguagem simples em RP_EXPLICA — o texto
// ÚNICO que alimenta o tooltip (data-tip: o que é + como ler) e o glossário "📖 Como ler estes indicadores" (nome · o que significa ·
// como é calculado · o que é bom / quando acender o alerta). Indicador novo na tela = entrada em RP_EXPLICA + RP_GLOSSARIO.
// Helpers de outros módulos só em tempo de render.
// ===========================================================================
const RP_PAPEIS=[['exec','Execução'],['gestao','Gestão'],['terc','Terceirizado interno']];
const RP_PAPEL_CURTO={ exec:'execução', gestao:'gestão', terc:'terceirizado' };
const RP_CORES=['#009994','#4a3aa7','#eb6834','#008300','#B27DB4','#FFA436','#2a78d6','#C2660A','#5B8C5A','#8A5B00'];
const RP_MAX_MESES=36;
const RP_TIPOS={ horas:['⏱','Horas abertas','receita = horas vendidas × valor da hora (início, fim, horas por dia)'],
  fechado:['📦','Escopo fechado','valor do projeto + marcos de faturamento'],
  interno:['🏠','Interno','orçamento de custo consumido pela alocação da equipe'] };
function rpTipo(p){ return RP_TIPOS[p&&p.tipo]?p.tipo:'horas'; }
// Tipo sugerido pela categoria do projeto no Jira (sigla DEF/PEF → fechado; IMI/IPA/ITPR → interno; o resto → horas).
function rpTipoSugerido(key){ const pr=(_projetosCache||[]).find(x=>x.key===key); const s=pr?relSiglaDe(pr.categoria):''; return /^(DEF|PEF)$/.test(s)?'fechado':/^(IMI|IPA|ITPR)$/.test(s)?'interno':'horas'; }
function rpPlanos(){ if(!cfg.rentab||typeof cfg.rentab!=='object') cfg.rentab={planos:[]}; if(!Array.isArray(cfg.rentab.planos)) cfg.rentab.planos=[]; return cfg.rentab.planos; }
function rpPlano(id){ return rpPlanos().find(p=>p.id===id)||null; }
function rpId(pre){ return pre+Date.now().toString(36)+Math.random().toString(36).slice(2,6); }
function rpNovoCenario(nome){ return { id:rpId('cn'), nome:nome||'Base', aloc:[] }; }
function rpNovoPlano(){ const c=rpNovoCenario('Base'); const h=hojeSP();
  return { id:rpId('rp'), nome:'', cliente:'', projeto:'', tipo:'horas', inicio:h.slice(0,7)+'-01', fim:'', meses:3, modoCarga:'dia', cargaDia:0, cargaTotal:0, valorHora:0, margemMeta:30, obs:'',
    valorProjeto:0, marcos:[], orcamento:0, odoo:null, contrato:'', fatBase:'vendido', hist:[],
    cenarios:[c], cenario:c.id, criadoEm:h, atualizadoEm:h, criadoPor:'', atualizadoPor:'' }; }
// Dias úteis (seg–sex sem feriado) entre duas datas, inclusive — sem o teto de 400 dias do listaDias.
function rpDiasUteis(de, ate){ if(!de||!ate||ate<de) return 0; let n=0, d=de, g=0; while(d<=ate&&g++<1500){ if(ehUtil(d)&&!ehFeriado(d)) n++; d=proxDia(d); } return n; }
function rpUltimoDia(ym){ const y=+ym.slice(0,4), m=+ym.slice(5,7); return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10); }
const rpFimValido=(p)=>/^\d{4}-\d{2}-\d{2}$/.test(p.fim||'')&&p.fim>=(p.inicio||'');
// Meses do plano: do início até o FIM informado (quando há) ou pela duração em meses.
function rpMeses(p){ const out=[]; const ini=/^\d{4}-\d{2}/.test(p.inicio||'')?p.inicio:hojeSP(); let y=+ini.slice(0,4), m=+ini.slice(5,7);
  let n=rpFimValido(p)?((+p.fim.slice(0,4)-y)*12+(+p.fim.slice(5,7)-m)+1):Math.round(Number(p.meses)||1);
  n=Math.max(1,Math.min(RP_MAX_MESES,n));
  for(let i=0;i<n;i++){ out.push(`${y}-${String(m).padStart(2,'0')}`); m++; if(m>12){ m=1; y++; } } return out; }
function rpFim(p){ const ms=rpMeses(p); const u=rpUltimoDia(ms[ms.length-1]); return rpFimValido(p)&&p.fim<=u?p.fim:u; }
// ---- ✎ HORAS VENDIDAS DIGITADAS POR MÊS (pedido de 2026-09-21) ----
// A carga vendida (h/dia útil, total ou h/mês) é uma regra: ela acerta o mês típico e erra o mês real —
// férias coletivas, um mês em que o cliente comprou menos, o começo no meio do mês. Por isso cada mês do
// planner aceita um número DIGITADO em `p.vendMan['AAAA-MM']`, irmão do `c.prev[ym]` do contrato de parceria.
// Ele entra AQUI, na fonte única das horas vendidas, e por isso vale para tudo de uma vez: receita do mês,
// receita total, eficiência, saldo, períodos de faturamento (e os itens da ordem no Odoo), realizado ×
// previsto e os gráficos. O calculado nunca é apagado — continua ao lado, para a diferença ficar explícita.
// Leitores NÃO criam o objeto (só o setter): criar `{}` durante o render marcaria `cfg.rentab` como alterada
// por esta sessão e ela venceria o remoto no merge de conflito da config compartilhada.
function rpVendMan(p){ if(!p.vendMan||typeof p.vendMan!=='object') p.vendMan={}; return p.vendMan; }
function rpVendManDe(p, ym){ const m=p&&p.vendMan; const v=(m&&typeof m==='object')?m[ym]:null;
  return (typeof v==='number'&&isFinite(v)&&v>=0)?v:null; }
// '' / texto inválido / negativo => null (= automático). Aceita vírgula decimal.
function rpVendNum(x){ const s=String(x==null?'':x).trim().replace(',','.'); if(!s) return null;
  const n=Number(s); return (isFinite(n)&&n>=0)?Math.round(n*10)/10:null; }
function rpVendManSet(p, ym, val){ const m=rpVendMan(p); const n=rpVendNum(val); if(n==null) delete m[ym]; else m[ym]=n; return n; }
// Meses digitados que o prazo do plano não cobre mais (início/fim mudaram). Não são apagados sozinhos — se o
// mês voltar, o número volta com ele —, mas ficam avisados na tela.
function rpVendManOrfaos(p){ const ms=new Set(rpMeses(p)); return Object.keys((p&&p.vendMan)||{}).filter(ym=>!ms.has(ym)).sort(); }
// Horas vendidas por mês: h/dia útil × dias úteis do mês dentro do prazo (modo 'dia'),
// um total rateado pelos dias úteis ('total') ou o legado h/mês ('mes') — e o número digitado, quando houver.
function rpVendPorMes(p){
  const ms=rpMeses(p); const fim=rpFim(p); const out={}; const auto={}; const man={}; const du={}; let duTot=0, nMan=0;
  ms.forEach(m=>{ const a=m===ms[0]?p.inicio:m+'-01'; const b=rpUltimoDia(m)<fim?rpUltimoDia(m):fim; du[m]=rpDiasUteis(a,b); duTot+=du[m]; });
  const modo=p.modoCarga||'dia';
  ms.forEach(m=>{ auto[m]=modo==='total'?(duTot?Math.max(0,Number(p.cargaTotal)||0)*du[m]/duTot:0):modo==='mes'?Math.max(0,Number(p.cargaMes)||0):Math.max(0,Number(p.cargaDia)||0)*du[m];
    const v=rpVendManDe(p,m); man[m]=v!=null; if(v!=null) nMan++; out[m]=v!=null?v:auto[m]; });
  return { porMes:out, auto, man, nMan, diasUteis:du, diasUteisTotal:duTot };
}
function rpVendidas(p){ const v=rpVendPorMes(p).porMes; return Object.values(v).reduce((s,x)=>s+x,0); }
// Horas vendidas até uma data (pro rata pelos dias úteis já decorridos).
function rpVendAte(p, ate){ const v=rpVendPorMes(p); const ms=rpMeses(p); let s=0;
  ms.forEach(m=>{ if(m>ate.slice(0,7)) return; if(m<ate.slice(0,7)){ s+=v.porMes[m]; return; }
    const a=m===ms[0]?p.inicio:m+'-01'; const du=rpDiasUteis(a,ate); s+=v.diasUteis[m]?v.porMes[m]*du/v.diasUteis[m]:0; });
  return s; }
// Horas vendidas num INTERVALO [de, ate] (porte do api/_lib/rentab.js — o "orçado da semana" do relatório de sexta): cada mês entra pro rata
// pelos dias úteis do intervalo dentro do mês ÷ dias úteis do mês no prazo. É o que dá as vendidas de cada SEMANA (rpSemanas).
function rpVendEntre(p, de, ate){ if(!de||!ate||ate<de) return 0;
  const v=rpVendPorMes(p); const ms=rpMeses(p); const fim=rpFim(p); let s=0;
  ms.forEach(m=>{ const a=m===ms[0]?p.inicio:m+'-01'; const b=rpUltimoDia(m)<fim?rpUltimoDia(m):fim; const x=a>de?a:de; const y=b<ate?b:ate;
    if(!x||y<x) return; const du=rpDiasUteis(x,y); s+=v.diasUteis[m]?v.porMes[m]*du/v.diasUteis[m]:0; });
  return s; }
// ---- 💰 horas FATURADAS do ciclo digitadas (pedido de 2026-11-02) — irmão do vendMan, mas a chave é o CICLO do cliente (nomeado pelo mês do fechamento) ----
// p.fatBase: 'vendido' (padrão — o escopo aberto fatura o valor cheio do ciclo) ou 'apontado' (a regra antiga: horas faturáveis apontadas).
// p.fatMan['AAAA-MM'] = horas que valem NAQUELE ciclo (0 vale; vazio volta ao automático). Leitores não criam o objeto; só o setter.
const RP_FAT_BASES={ vendido:'valor vendido do ciclo', apontado:'horas faturáveis apontadas' };
function rpFatBase(p){ return p&&p.fatBase==='apontado'?'apontado':'vendido'; }
function rpFatManDe(p, ym){ const m=p&&p.fatMan; const v=(m&&typeof m==='object')?m[ym]:null; return (typeof v==='number'&&isFinite(v)&&v>=0)?v:null; }
function rpFatNum(x){ const s=String(x==null?'':x).trim().replace(',','.'); if(!s) return null; const n=Number(s); return (isFinite(n)&&n>=0)?Math.round(n*100)/100:null; }
function rpFatManSet(p, ym, val){ const n=rpFatNum(val);
  if(n==null){ if(p.fatMan&&typeof p.fatMan==='object') delete p.fatMan[ym]; return null; }   // apagar nunca cria o objeto
  if(!p.fatMan||typeof p.fatMan!=='object') p.fatMan={}; p.fatMan[ym]=n; return n; }
// Ciclos digitados que o plano não tem mais (o ciclo do cliente mudou ou o prazo encolheu). Não são apagados sozinhos, mas ficam avisados.
function rpFatManOrfaos(p){ const yms=new Set(rpPeriodosFat(p).map(P=>P.ym)); return Object.keys((p&&p.fatMan)||{}).filter(ym=>!yms.has(ym)).sort(); }
function rpCenario(p){ let c=(p.cenarios||[]).find(x=>x.id===p.cenario); if(!c){ if(!(p.cenarios||[]).length) p.cenarios=[rpNovoCenario('Base')]; c=p.cenarios[0]; p.cenario=c.id; } return c; }
function rpStatus(p){ const h=hojeSP(); if(h<(p.inicio||'')) return ['planejado','Planejado']; if(h>rpFim(p)) return ['encerrado','Encerrado']; return ['andamento','Em andamento']; }
// Pessoas disponíveis para alocar: time (sem ocultos) + vagas planejadas (custo previsto).
function rpPessoas(){
  const u=pessoasUnidas(); const ocultos=new Set((cfg.ocultos||[]).map(o=>o&&o.a).filter(Boolean));
  const out=Object.entries(u).filter(([a,p])=>!ocultos.has(a)&&!RE_EXCLUIR.test((p&&p.nome)||'')).map(([a,p])=>({a,nome:(p&&p.nome)||a,vaga:false}));
  ppLista().forEach(pp=>out.push({a:pp.id,nome:`${pp.nome||'Vaga'} 🔮`,vaga:true}));
  return out.sort((x,y)=>x.nome.localeCompare(y.nome,'pt'));
}
function rpNome(a){ const pp=ppDe(a); if(pp) return `${pp.nome||'Vaga'} 🔮`; const u=pessoasUnidas(); return (u[a]&&u[a].nome)||a; }
function rpCustoH(a){ return alocCustoH(a); }
// ---- papéis da alocação (execução · gestão · terceirizado interno) ----
// Valor desconhecido (dado antigo ou à mão) cai em execução — antes o rótulo quebrava a tela inteira.
function rpPapelVal(v){ return RP_PAPEIS.some(x=>x[0]===v)?v:'exec'; }
function rpPapel(al){ return rpPapelVal(al&&al.papel); }
function rpPapelRot(v){ const x=RP_PAPEIS.find(y=>y[0]===v); return x?x[1]:RP_PAPEIS[0][1]; }
function rpPapelCurto(v){ return RP_PAPEL_CURTO[rpPapelVal(v)]; }
// O que o PROJETO paga por hora desta alocação: o valor-hora de repasse digitado (só terceirizado interno, > 0) ou
// o custo/h da pessoa. Sem repasse, terceirizado = execução em tudo.
function rpRepH(al){ return rpPapel(al)==='terc'&&Number(al&&al.rep)>0?Number(al.rep):rpCustoH(al&&al.a); }
// Horas de uma linha (mês ou total): a ÚNICA soma de esforço — execução + gestão + terceirizado interno.
const rpEsf=(M)=>M.exec+M.gestao+M.terc;
// Taxa com que o REALIZADO de uma pessoa é custeado: o repasse da alocação terceirizada dela no cenário ativo
// (se houver e for > 0) ou o custo/h dela. Quem tem duas linhas (ex.: execução + terceirizado) usa o repasse.
function rpCustoRealH(p, c0, a){ const al=((c0&&c0.aloc)||[]).find(x=>x&&x.a===a&&rpPapel(x)==='terc'&&Number(x.rep)>0); return al?Number(al.rep):rpCustoH(a); }
const rpH=(h)=>fmtHd(h);
const rpPct=(n,d)=>(d>0?Math.round(n/d*100):null);
// ---- marcos de faturamento (escopo fechado): % do valor do projeto por data, ligados a um épico se quiser ----
function rpMarcos(p){ if(!Array.isArray(p.marcos)) p.marcos=[]; return p.marcos; }
function rpMarcosCalc(p, valor){
  const hoje=hojeSP(); let acum=0;
  const lista=(Array.isArray(p.marcos)?p.marcos:[]).slice().sort((a,b)=>(a.data||'9999').localeCompare(b.data||'9999')||String(a.nome||'').localeCompare(String(b.nome||''),'pt')).map(m=>{
    const pct=Math.max(0,Number(m.pct)||0); const v=valor*pct/100; acum+=v;
    return { ...m, pct, valor:v, acum, fat:m.status==='faturado', atrasado:m.status!=='faturado'&&!!m.data&&m.data<hoje }; });
  const pctTot=Math.round(lista.reduce((s,m)=>s+m.pct,0)*100)/100; const faturado=lista.filter(m=>m.fat).reduce((s,m)=>s+m.valor,0);
  const porMes={}; lista.forEach(m=>{ const k=(m.data||'').slice(0,7); if(k) porMes[k]=(porMes[k]||0)+m.valor; });
  return { lista, pctTot, faturado, aFaturar:Math.max(0,valor-faturado), proximo:lista.find(m=>!m.fat&&m.data&&m.data>=hoje)||null, vencidos:lista.filter(m=>m.atrasado), porMes };
}
// ---- cálculo de um cenário ----
function rpCalc(p, c){
  const meses=rpMeses(p); const vp=rpVendPorMes(p); const vendPorMes=vp.porMes; const vend=meses.reduce((s,m)=>s+vendPorMes[m],0); const vendMes=vend/meses.length; const vh=Math.max(0,Number(p.valorHora)||0);
  const vendAuto=meses.reduce((s,m)=>s+vp.auto[m],0);   // o que a carga vendida daria, para ficar ao lado do digitado
  const tipo=rpTipo(p); const valorProj=Math.max(0,Number(p.valorProjeto)||0); const orc=Math.max(0,Number(p.orcamento)||0);
  // receita por tipo: horas = vendidas × valor da hora · fechado = valor do projeto · interno = não há receita (o que se mede é o orçamento)
  const receita=tipo==='fechado'?valorProj:tipo==='interno'?0:vend*vh;
  const marcos=tipo==='fechado'?rpMarcosCalc(p,valorProj):null;
  const receitaPorMes={}; meses.forEach(m=>{ receitaPorMes[m]=tipo==='horas'?vendPorMes[m]*vh:tipo==='fechado'?(marcos.porMes[m]||0):0; });
  const porMes={}; meses.forEach(m=>{ porMes[m]={exec:0,gestao:0,terc:0,custo:0,custoTerc:0,porPessoa:{}}; });
  // custo/h = o que a pessoa custa à empresa · rep = o que o PROJETO paga por hora (= custo/h, salvo repasse do terceirizado interno)
  const porPessoa=[]; let exec=0,gestao=0,terc=0,custo=0,custoExec=0,custoGestao=0,custoTerc=0,custoCons=0,tercCons=0,semCusto=0;
  (c.aloc||[]).forEach((al,i)=>{ const ch=rpCustoH(al.a); const papel=rpPapel(al); const rep=rpRepH(al); let tot=0,cus=0,cusC=0;
    meses.forEach(m=>{ const h=Math.max(0,Number((al.h||{})[m])||0); tot+=h; cus+=h*rep; cusC+=h*ch; const M=porMes[m];
      if(papel==='gestao') M.gestao+=h; else if(papel==='terc'){ M.terc+=h; M.custoTerc+=h*rep; } else M.exec+=h; M.custo+=h*rep; M.porPessoa[i]=(M.porPessoa[i]||0)+h; });
    if(papel==='gestao'){ gestao+=tot; custoGestao+=cus; } else if(papel==='terc'){ terc+=tot; custoTerc+=cus; tercCons+=cusC; } else { exec+=tot; custoExec+=cus; }
    custo+=cus; custoCons+=cusC; if(tot>0&&!(ch>0)) semCusto++;
    porPessoa.push({ i, a:al.a, papel, nome:rpNome(al.a), ch, rep, h:tot, custo:cus }); });
  const esforco=rpEsf({exec,gestao,terc}); const margem=receita-custo; const mgp=receita>0?rpPct(margem,receita):null;
  // visão consolidada (empresa): custo/h real de todo mundo; o repasse sai da conta (é só uma transferência entre áreas)
  const resultadoCedente=custoTerc-tercCons; const margemCons=receita-custoCons; const mgpCons=receita>0?rpPct(margemCons,receita):null;
  const efic=vend>0?esforco/vend:null;           // 0,62 = 62% das horas vendidas
  const econ=vend-esforco;                        // horas economizadas (negativo = estourou)
  const recH=esforco>0?receita/esforco:null; const custoMedio=esforco>0?custo/esforco:null;
  const meta=Math.max(0,Number(p.margemMeta)||0);
  const maisBarato=porPessoa.filter(x=>x.rep>0).sort((a,b)=>a.rep-b.rep)[0]||null;   // pelo que o projeto paga por hora (repasse, no terceirizado interno)
  const folgaR=receita*(1-meta/100)-custo;        // R$ que ainda cabem sem furar a meta
  const folgaH=maisBarato?Math.max(0,folgaR)/maisBarato.rep:null;
  const vhEfetivo=tipo==='fechado'?(vend>0?valorProj/vend:null):vh;   // escopo fechado: quanto vale cada hora vendida
  const saldoOrc=orc-custo; const consumoPrev=orc>0?custo/orc:null;    // interno: o que a alocação consome do orçamento
  return { meses, vend, vendMes, vendPorMes, vendAuto, vendAutoPorMes:vp.auto, vendMan:vp.man, nVendMan:vp.nMan, diasUteis:vp.diasUteis, diasUteisTotal:vp.diasUteisTotal, vh, receita, porMes, porPessoa, exec, gestao, terc, esforco, custo, custoExec, custoGestao, custoTerc, custoCons, resultadoCedente, margemCons, mgpCons, margem, mgp, efic, econ, recH, custoMedio, meta, folgaR, folgaH, maisBarato, semCusto,
    tipo, valorProj, orc, marcos, receitaPorMes, vhEfetivo, saldoOrc, consumoPrev };
}
// ---- realizado (Clockwork) do projeto vinculado ----
function rpRealChave(p){ if(!p.projeto) return ''; const h=hojeSP(); let de=p.inicio, ate=rpFim(p)<h?rpFim(p):h; if(ate<de) return '';
  if(de<voltaDias(ate,365)) de=voltaDias(ate,365); return `${p.projeto}|${de}|${ate}`; }
// `&proj=`: o servidor manda só as horas deste projeto (e só consulta os tickets dele no Jira). O filtro do rpReal continua valendo.
function rpGaranteReal(p, forca){
  const r=estado.rentab; const k=rpRealChave(p); if(!k||r.tempo[k]||r.tempoB[k]||r.tempoErro[k]) return;
  const [,de,ate]=k.split('|'); r.tempoB[k]=true;
  fetch(`/api/tempo?desde=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}&proj=${encodeURIComponent(p.projeto)}${forca?'&nocache=1':''}`).then(x=>x.json()).then(j=>{ r.tempoB[k]=false;
    if(j&&!j.erro) r.tempo[k]=j; else r.tempoErro[k]=(j&&j.erro)||'Falha ao ler as horas.'; rpReRender();
  }).catch(e=>{ r.tempoB[k]=false; r.tempoErro[k]=humanizaErro(e); rpReRender(); });
}
function rpReal(p, calc){
  const k=rpRealChave(p); const t=k&&estado.rentab.tempo[k]; if(!t) return null;
  const porMes={}; calc.meses.forEach(m=>{ porMes[m]={h:0,hFat:0,custo:0,porPessoa:{}}; });
  // custo do realizado = o que o PROJETO paga: quem tem alocação terceirizada com repasse no cenário ativo é custeado pelo
  // repasse (rpCustoRealH); os demais, pelo custo/h. custoCons = sempre o custo/h real (o que a empresa gasta).
  const c0=rpCenario(p); const taxas={}; const taxa=(a)=>(a in taxas)?taxas[a]:(taxas[a]=rpCustoRealH(p,c0,a));
  const tercSet=new Set((c0.aloc||[]).filter(x=>x&&rpPapel(x)==='terc').map(x=>x.a));
  let h=0,hFat=0,custo=0,custoCons=0,tercH=0,tercCusto=0,tercCons=0; const pessoas={}; const tickets=new Set();
  const porDia={};   // 'AAAA-MM-DD' → {h,hFat,custo}: a base dos ciclos do cliente (rpFatCalc) e das semanas (rpSemanas) — entra o MESMO que entra em porMes
  (t.worklogs||[]).forEach(w=>{ if(w.p!==p.projeto) return; const m=(w.d||'').slice(0,7); if(!porMes[m]) return; const hh=(Number(w.s)||0)/3600; const tx=taxa(w.a); const cu=hh*tx; const cc=hh*rpCustoH(w.a);
    porMes[m].h+=hh; porMes[m].custo+=cu; porMes[m].porPessoa[w.a]=(porMes[m].porPessoa[w.a]||0)+hh; h+=hh; custo+=cu; custoCons+=cc; if(w.f){ porMes[m].hFat+=hh; hFat+=hh; }
    const dd=(w.d||'').slice(0,10); const D=porDia[dd]=porDia[dd]||{h:0,hFat:0,custo:0}; D.h+=hh; D.custo+=cu; if(w.f) D.hFat+=hh;
    const ehTerc=tercSet.has(w.a); if(ehTerc){ tercH+=hh; tercCusto+=cu; tercCons+=cc; }
    const P=pessoas[w.a]=pessoas[w.a]||{a:w.a,nome:(t.pessoas&&t.pessoas[w.a]&&t.pessoas[w.a].nome)||rpNome(w.a),h:0,custo:0,ch:tx,terc:ehTerc}; P.h+=hh; P.custo+=cu; if(w.k) tickets.add(w.k); });
  // fração do prazo já decorrida em DIAS ÚTEIS (início → data lida ÷ dias úteis do projeto)
  const hoje=hojeSP(); const ate=k.split('|')[2]; const duTot=calc.diasUteisTotal||rpDiasUteis(p.inicio,rpFim(p)); const duAte=rpDiasUteis(p.inicio,ate);
  const fracao=duTot>0?Math.min(1,duAte/duTot):1;
  const vendAteHoje=rpVendAte(p,ate); const mesAtual=ate.slice(0,7);
  // fração do mês corrente já decorrida (dias úteis) — o previsto "até aqui" e o "restante" respeitam o dia de hoje
  const fMes=(m)=>{ if(m<mesAtual) return 1; if(m>mesAtual) return 0; const a=m===calc.meses[0]?p.inicio:m+'-01'; const du=calc.diasUteis[m]||0; return du?Math.min(1,rpDiasUteis(a,ate)/du):1; };
  const prevAteHoje=calc.meses.reduce((s,m)=>s+rpEsf(calc.porMes[m])*fMes(m),0);
  const custoPrevAteHoje=calc.meses.reduce((s,m)=>s+calc.porMes[m].custo*fMes(m),0);
  const custoRestante=calc.meses.reduce((s,m)=>s+calc.porMes[m].custo*(1-fMes(m)),0);   // o que o cenário ainda prevê gastar
  // receita "até aqui" por tipo: horas = vendidas pro rata × valor (previsto) e horas FATURÁVEIS apontadas × valor (realizada);
  // fechado = valor do projeto pro rata do prazo (reconhecida) e marcos faturados (faturada); interno = não há receita.
  const receitaAteHoje=calc.tipo==='fechado'?calc.valorProj*fracao:calc.tipo==='interno'?0:vendAteHoje*calc.vh;
  // horas abertas: o faturado até aqui sai dos CICLOS do cliente (rpFatCalc): pelo valor vendido (padrão) ou pelas horas faturáveis apontadas (fatBase 'apontado' = hFat × valor-hora, o número de sempre)
  const fat=calc.tipo==='horas'?rpFatCalc(p,calc,porDia,ate):null;
  const receitaReal=calc.tipo==='horas'?fat.fatAte:calc.tipo==='fechado'?calc.marcos.faturado:0;
  const receitaBase=calc.tipo==='horas'?receitaReal:receitaAteHoje;   // a margem real usa o que foi de fato faturável (horas) ou reconhecido (fechado)
  // interno: consumo do orçamento e quando ele acaba no ritmo atual (por dia útil)
  const consumoReal=calc.orc>0?custo/calc.orc:null; const ritmoDia=duAte>0?custo/duAte:0;
  let orcAcabaEm=''; if(calc.tipo==='interno'&&calc.orc>0&&ritmoDia>0&&custo<calc.orc){ let d=ate, falta=(calc.orc-custo)/ritmoDia, g=0; while(falta>0&&g++<1500){ d=proxDia(d); if(ehUtil(d)&&!ehFeriado(d)) falta--; } orcAcabaEm=d; }
  const fracMes={}; calc.meses.forEach(m=>{ fracMes[m]=fMes(m); });   // fração decorrida de cada mês (1 = fechado, 0 = futuro) — o previsto por pessoa até aqui
  return { porMes, porDia, fat, fracMes, h, hFat, custo, custoCons, tercH, tercCusto, resultadoCedente:tercCusto-tercCons, pessoas:Object.values(pessoas).sort((a,b)=>b.h-a.h), tickets:tickets.size, fracao, vendAteHoje, prevAteHoje, custoPrevAteHoje, custoRestante, receitaAteHoje, receitaReal, fMesAtual:fMes(mesAtual),
    margemAteHoje:receitaBase-custo, receitaBase, eficReal:vendAteHoje>0?h/vendAteHoje:null, econReal:vendAteHoje-h,
    projCusto:fracao>=0.1?custo/fracao:null, custoFinalPlano:custo+custoRestante, consumoReal, ritmoDia, orcAcabaEm, ate };
}
// Ficha do projeto no Jira (épicos com datas e % concluído) — para ligar marcos de faturamento a épicos. Cache compartilhado com 📁 Projetos.
function rpGaranteFicha(p){
  const key=p&&p.projeto; if(!key||!estado.projetos) return; estado.projetos.fichas=estado.projetos.fichas||{}; const r=estado.rentab; r.fichaB=r.fichaB||{};
  if(estado.projetos.fichas[key]||r.fichaB[key]) return; r.fichaB[key]=true;
  fetch(`/api/projetos?visao=1&projeto=${encodeURIComponent(key)}`).then(x=>x.json()).then(j=>{ r.fichaB[key]=false; if(j&&!j.erro) estado.projetos.fichas[key]=j; rpReRender(); }).catch(()=>{ r.fichaB[key]=false; });
}
// Aloca uma pessoa por período: horas por dia útil, por mês ou um total, só nos meses entre `de` e `ate`.
function rpAloca(al, meses, diasUteis, modo, valor, de, ate){
  al.h={}; const alvo=meses.filter(m=>(!de||m>=de)&&(!ate||m<=ate)); if(!alvo.length) return;
  if(modo==='dia') alvo.forEach(m=>{ al.h[m]=Math.round(Math.max(0,valor)*(diasUteis[m]||0)*10)/10; });
  else if(modo==='mes') alvo.forEach(m=>{ al.h[m]=Math.round(Math.max(0,valor)*10)/10; });
  else { const cada=Math.round(Math.max(0,valor)/alvo.length*10)/10; alvo.forEach(m=>{ al.h[m]=cada; }); }
}
function rpReRender(){ if(estado.vista==='rentab') renderRentab(); else if(estado.vista==='clficha'&&typeof clfRender==='function') clfRender(); }
// ---- 🕓 histórico do plano: quem gravou/alterou o quê (pedido de 2026-09-13). Edições seguidas da mesma
// pessoa e do mesmo tipo em 10 min viram um registro só (com o contador), para a grade não gerar ruído. ----
const RP_HIST_MAX=60;
const RP_HIST_ROT={ criou:'criou', editou:'dados', cenario:'cenário', aloc:'alocação', sim:'simulador', marco:'marcos', odoo:'Odoo', contrato:'contrato', vend:'horas vendidas', fat:'horas faturadas' };
function rpHist(p){ if(!Array.isArray(p.hist)) p.hist=[]; return p.hist; }
function rpLog(p, o, d){ const h=rpHist(p); const q=pcQuem(); const em=new Date().toISOString().slice(0,16); const u=h[h.length-1]; const txt=String(d||'').slice(0,240);
  if(u&&u.o===o&&u.por===q.nome&&o!=='criou'&&(Date.parse(em+':00Z')-Date.parse((u.em||'')+':00Z'))<10*60*1000){ u.em=em; u.d=txt; u.n=(u.n||1)+1; }
  else { h.push({ em, por:q.nome, o, d:txt }); if(h.length>RP_HIST_MAX) p.hist=[h[0]].concat(h.slice(-(RP_HIST_MAX-1))); }
  p.atualizadoEm=hojeSP(); p.atualizadoPor=q.nome; }
const RP_CAMPOS={ nome:'nome', cliente:'cliente', projeto:'projeto', tipo:'tipo', inicio:'início', fim:'fim', meses:'duração (meses)', modoCarga:'modo da carga', cargaDia:'h por dia útil', cargaTotal:'h no total', cargaMes:'h por mês', valorHora:'valor-hora', margemMeta:'margem-meta', valorProjeto:'valor do projeto', orcamento:'orçamento', obs:'obs.', contrato:'contrato', clienteId:'ciclo do cliente', fatBase:'faturamento' };
function rpDiff(a, b){ const out=[]; Object.keys(RP_CAMPOS).forEach(k=>{ let x=a[k]==null?'':String(a[k]), y=b[k]==null?'':String(b[k]); if(x===y) return;
  if(k==='contrato'){ x=(pcDe(x)||{}).consultoria||x; y=(pcDe(y)||{}).consultoria||y; } if(k==='clienteId'){ x=(clDe(x)||{}).nome||x; y=(clDe(y)||{}).nome||y; } if(k==='fatBase'){ x=RP_FAT_BASES[rpFatBase(a)]; y=RP_FAT_BASES[rpFatBase(b)]; if(x===y) return; } if(k==='tipo'){ x=(RP_TIPOS[x]||[])[1]||x; y=(RP_TIPOS[y]||[])[1]||y; }
  out.push(`${RP_CAMPOS[k]}: ${x||'—'} → ${y||'—'}`); }); return out; }
function rpSalva(p, o, d){ if(p&&o) rpLog(p,o,d); if(p) p.atualizadoEm=hojeSP(); salvaCfg(); }
function rpHistRow(h){ return `<tr><td class="muted small">${esc(pcQuando(h.em))}</td><td>${esc(h.por||'')}</td><td><span class="badge rp-h rp-h-${esc(h.o)}">${esc(RP_HIST_ROT[h.o]||h.o)}</span></td><td class="small">${esc(h.d||'')}${h.n>1?` <span class="muted small">(${h.n}× em sequência)</span>`:''}</td></tr>`; }
function rpAbreHistorico(p){ const h=rpHist(p).slice().reverse();
  abreModal(`<h2>🕓 Histórico do plano <span class="muted small">${esc(p.nome||'')}</span></h2><div class="muted small">Criado ${p.criadoEm?dataBR(p.criadoEm):'—'}${p.criadoPor?' por '+esc(p.criadoPor):''} · ${h.length} registro(s)</div>
    <div class="scroll-x" style="margin-top:8px;max-height:60vh;overflow:auto"><table class="mp-tab-mini rp-hist"><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Detalhe</th></tr></thead><tbody>${h.map(rpHistRow).join('')}</tbody></table></div>`); }
// ---- 🤝 contrato de parceria vinculado (cliente, valor-hora e períodos de faturamento vêm dele) ----
function rpContrato(p){ return p&&p.contrato?pcDe(p.contrato):null; }
// ---- alocação por REGRA: % do dia da pessoa (meta diária), h/dia útil, h/mês ou total, num período de DATAS (feriados descontados) ----
function rpHDia(a){ const m=(cfg.metasPessoa||{})[a]; return Math.max(0,Number(m!=null&&m!==''?m:cfg.metaGlobalH)||8); }
function rpDiasUteisPorMes(de, ate){ const out={}; if(!de||!ate||ate<de) return out; let d=de, g=0; while(d<=ate&&g++<1500){ if(ehUtil(d)&&!ehFeriado(d)){ const m=d.slice(0,7); out[m]=(out[m]||0)+1; } d=proxDia(d); } return out; }
function rpAplicaRegra(p, al){ const r=al&&al.regra; if(!r) return false; const fim=rpFim(p); const ok=(s)=>/^\d{4}-\d{2}-\d{2}$/.test(s||''); const de=(ok(r.de)&&r.de>p.inicio)?r.de:p.inicio; const ate=(ok(r.ate)&&r.ate<fim)?r.ate:fim;
  al.h={}; if(ate<de) return true; const du=rpDiasUteisPorMes(de,ate); const duTot=Object.values(du).reduce((s,x)=>s+x,0); const v=Math.max(0,Number(r.v)||0);
  rpMeses(p).forEach(m=>{ if(m<de.slice(0,7)||m>ate.slice(0,7)) return; const n=du[m]||0; let h=0;
    if(r.modo==='pct') h=n*rpHDia(al.a)*v/100; else if(r.modo==='dia') h=n*v; else if(r.modo==='mes') h=v; else h=duTot?v*n/duTot:0;
    al.h[m]=Math.round(h*10)/10; });
  return true; }
function rpReaplicaRegras(p){ (p.cenarios||[]).forEach(c=>(c.aloc||[]).forEach(al=>{ if(al.regra) rpAplicaRegra(p,al); })); }
function rpRegraRot(al){ const r=al&&al.regra; if(!r) return ''; const v=Number(r.v)||0; const q=r.modo==='pct'?`${v}% do dia`:r.modo==='dia'?`${v}h/dia útil`:r.modo==='mes'?`${v}h/mês`:`${v}h no total`; return `${q} · ${r.de?dataBR(r.de):'início'} → ${r.ate?dataBR(r.ate):'fim'}`; }
function rpAbreRegra(p, i){ const al=(rpCenario(p).aloc||[])[i]; if(!al) return; const r=al.regra||{ modo:'pct', v:100, de:p.inicio, ate:rpFim(p) };
  abreModal(`<h2>Alocação de ${esc(rpNome(al.a))} <span class="muted small">${esc(p.nome||'')}</span></h2>
    <div class="muted small">Defina a dedicação e o período: as horas de cada mês são calculadas pelos <b>dias úteis</b> do período (feriados descontados) e recalculadas se o prazo do plano mudar. ${al.regra?'':'Hoje as horas desta pessoa foram digitadas na grade; aplicar uma regra substitui a grade.'}</div>
    <div class="pl-grid" style="margin-top:10px">
      <div class="campo"><label>Dedicação</label><div style="display:flex;gap:6px"><input type="number" id="rp-rg-v" min="0" step="0.5" value="${escA(String(r.v))}" style="width:90px"><select id="rp-rg-modo"><option value="pct" ${r.modo==='pct'?'selected':''}>% do dia</option><option value="dia" ${r.modo==='dia'?'selected':''}>h por dia útil</option><option value="mes" ${r.modo==='mes'?'selected':''}>h por mês</option><option value="total" ${r.modo==='total'?'selected':''}>h no total</option></select></div></div>
      <div class="campo"><label>De</label><input type="date" id="rp-rg-de" value="${escA(r.de||p.inicio)}"></div>
      <div class="campo"><label>Até</label><input type="date" id="rp-rg-ate" value="${escA(r.ate||rpFim(p))}"></div>
    </div>
    <div class="muted small">Meta diária de ${esc(rpNome(al.a))}: ${rpHDia(al.a)}h (Metas &amp; ausências) — 50% = ${rpHDia(al.a)/2}h por dia útil.</div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn primario" data-rp-rg-aplicar="${i}">Aplicar</button>${al.regra?`<button class="btn" data-rp-rg-limpar="${i}">Tirar a regra (manter as horas)</button>`:''}<button class="btn" data-rp-rg-fechar="1">Cancelar</button></div>`); }
// ---- 🗓 ciclo de faturamento do plano: cliente cadastrado (cfg.clientes, 16g) › 🤝 contrato de parceria › mês civil ----
// rpClienteDe é o leitor (não cria nada); rpCiclosDe diz DE ONDE vêm os períodos: { fonte:'cliente'|'contrato'|'mes', obj }.
function rpClienteDe(p){ return p&&p.clienteId?clDe(p.clienteId):null; }
function rpCiclosDe(p){ const cl=rpClienteDe(p); if(cl) return { fonte:'cliente', obj:cl }; const ct=rpContrato(p); if(ct) return { fonte:'contrato', obj:ct }; return { fonte:'mes', obj:null }; }
// O ciclo do plano em palavras (cabeçalho, avisos): "ciclo do cliente NTT · fecha dia 25".
function rpCicloTxt(p){ const ci=rpCiclosDe(p);
  if(ci.fonte==='cliente') return `ciclo do cliente ${ci.obj.nome||''} · ${clFechaRot(ci.obj)}${Math.round(Number(ci.obj.fatDia)||0)>0?' · nota dia '+Math.round(Number(ci.obj.fatDia)):''}`;
  if(ci.fonte==='contrato') return `ciclo do contrato ${pcCod(ci.obj)} ${ci.obj.consultoria||''} · fecha dia ${ci.obj.fatFecha||31}${ci.obj.fatDia?' · nota dia '+ci.obj.fatDia:''}`;
  return 'mês civil (nosso ciclo)'; }
// O ciclo do cliente e o do contrato ligado dão os mesmos períodos neste plano? (ym, datas e dia da nota) — null quando não há os dois ou batem.
function rpDivergeCiclo(p){ const cl=rpClienteDe(p), ct=rpContrato(p); if(!cl||!ct) return null; const fim=rpFim(p);
  const sig=(o)=>pcPeriodos(o,p.inicio,fim).map(P=>`${P.ym}|${P.iniPlano}|${P.fimPlano}|${P.nota}`); const a=sig(cl), b=sig(ct);
  const n=Math.max(a.length,b.length); let dif=0; for(let i=0;i<n;i++) if(a[i]!==b[i]) dif++;
  return dif?{ cl, ct, n:dif }:null; }
// Assinatura dos períodos que a ordem de venda levou (ym e datas) — gravada em p.odoo.ciclo na criação para avisar quando mudarem.
const rpSigPeriodos=(per)=>per.filter(P=>P.horas>0).map(P=>`${P.ym}:${P.iniPlano}:${P.fimPlano}`).join(',');
function rpOdooCicloMudou(p, per){ const o=p&&p.odoo; if(!o||!o.id) return false;
  if(o.ciclo&&typeof o.ciclo==='object'&&o.ciclo.sig) return o.ciclo.sig!==rpSigPeriodos(per);
  const its=Array.isArray(o.itens)?o.itens:[]; if(!its.length||its.some(x=>!x||!x.ym)) return false;   // ordem antiga, sem a assinatura: confere só o conjunto de ciclos
  const yI=new Set(its.map(x=>x.ym)); return its.some(x=>!per.some(P=>P.ym===x.ym))||per.some(P=>P.horas>0&&!yI.has(P.ym)); }
// ---- 🧾 períodos de faturamento previstos (horas abertas): os do ciclo do plano (rpCiclosDe) ou o mês civil ----
function rpPeriodosFat(p, calc){ const ci=rpCiclosDe(p); const fim=rpFim(p); const vp=calc||rpCalc(p,rpCenario(p)); const vh=vp.vh; const meses=vp.meses;
  const base=ci.obj?pcPeriodos(ci.obj,p.inicio,fim):meses.map((m,i)=>{ const ini=i===0?p.inicio:m+'-01'; const f=rpUltimoDia(m)<fim?rpUltimoDia(m):fim; return { ym:m, ini, fim:f, iniPlano:ini, fimPlano:f, nota:f, ajustado:false, recortado:false }; });
  const ct=rpContrato(p);   // o contrato de parceria ligado (qualquer que seja a fonte do ciclo): o ciclo que COMEÇA depois do fim dele não é faturado
  return base.map(P=>{ let h=0, du=0; meses.forEach((m,i)=>{ const a=i===0?p.inicio:m+'-01'; const b=rpUltimoDia(m)<fim?rpUltimoDia(m):fim; const x=P.iniPlano>a?P.iniPlano:a, y=P.fimPlano<b?P.fimPlano:b; if(y<x) return; const d=rpDiasUteis(x,y); du+=d; if(vp.diasUteis[m]) h+=vp.vendPorMes[m]*d/vp.diasUteis[m]; });
    // horasAuto = a conta (vendidas rateadas no ciclo); horas = o que vale (a digitada em p.fatMan, se houver) — é ela que vai ao Odoo, às notas e à receita
    const horasAuto=Math.round(h*100)/100; const fm=rpFatManDe(p,P.ym); const man=fm!=null; const horas=man?fm:horasAuto;
    return { ...P, du, horasAuto, valorAuto:horasAuto*vh, man, horas, valor:horas*vh, fonte:ci.fonte, encerrado:!!(ct&&ct.fim&&P.iniPlano>ct.fim) }; }); }
// Fração do ciclo já decorrida em DIAS ÚTEIS até `ate`: 1 = ciclo fechado, 0 = ainda não começou, entre os dois = o ciclo corrente (pro rata).
function rpFracaoCiclo(P, ate){ return P.fimPlano<=ate?1:P.iniPlano>ate?0:(P.du?rpDiasUteis(P.iniPlano,ate)/P.du:1); }
// O faturado até `ate` (porte do api/_lib/rentab.js): `per` = rpPeriodosFat, gastasFat[i] = horas faturáveis apontadas no ciclo i, hFatTotal = todas as
// faturáveis do realizado (inclusive as que caem fora de qualquer ciclo — o 'apontado' reproduz hFat × valor-hora). 'vendido': ciclo fechado conta as
// horas inteiras, o corrente pro rata (rpFracaoCiclo), o encerrado (depois do fim do contrato) zero — × valor-hora.
function rpFatAte(p, calc, per, ate, gastasFat, hFatTotal){ const vh=calc.vh; const base=rpFatBase(p); let horasAte=0, soma=0;
  const por=per.map((P,i)=>{ const fr=rpFracaoCiclo(P,ate); const hAte=P.encerrado?0:P.horas*fr; const valorAte=base==='vendido'?hAte*vh:(Number(gastasFat[i])||0)*vh; horasAte+=hAte; soma+=valorAte; return { ym:P.ym, fr, horasAte:hAte, valorAte }; });
  const fatAte=base==='vendido'?soma:(hFatTotal!=null?Number(hFatTotal):gastasFat.reduce((s,x)=>s+(Number(x)||0),0))*vh;
  return { fatAte, horasAte, por }; }
// O realizado olhado CICLO A CICLO (porDia = rpReal.porDia): gastas, Δ (horas faturadas até aqui − gastas: positivo = ganho), faturado até aqui, valor-hora
// efetivo, % do ciclo decorrido × % consumido e a projeção no fim do ciclo. Só horas abertas. Pura (não lê o estado): rpReal chama de dentro.
function rpFatCalc(p, calc, porDia, ate){
  const per=rpPeriodosFat(p,calc); const dias=Object.keys(porDia||{}); let hFatTot=0; dias.forEach(d=>{ hFatTot+=porDia[d].hFat; });
  const med=per.map(P=>{ let gastas=0, gastasFat=0, custo=0; dias.forEach(d=>{ if(d>=P.iniPlano&&d<=P.fimPlano){ const x=porDia[d]; gastas+=x.h; gastasFat+=x.hFat; custo+=x.custo; } }); return { gastas, gastasFat, custo }; });
  const A=rpFatAte(p,calc,per,ate,med.map(x=>x.gastasFat),hFatTot); const vh=calc.vh;
  const por=per.map((P,i)=>{ const m=med[i], a=A.por[i]; const delta=a.horasAte-m.gastas; const proj=a.fr>=0.1?m.gastas/a.fr:null; const horasCiclo=P.encerrado?0:P.horas;
    return { ...P, ...m, fr:a.fr, horasAte:a.horasAte, valorAte:a.valorAte, delta, deltaR:delta*vh, vhEf:m.gastas>0?a.valorAte/m.gastas:null,
      pctCiclo:a.fr*100, pctConsumo:horasCiclo>0?m.gastas/horasCiclo*100:null, proj, projDelta:proj==null?null:horasCiclo-proj }; });
  return { fatAte:A.fatAte, horasAte:A.horasAte, hFat:hFatTot, por }; }
// Semanas (seg → dom) de max(a 1ª segunda do plano, `n` semanas antes de `ate`) até `ate`: vendidas (rpVendEntre) × gastas. A última pode ser parcial (fim = ate).
// Horas apontadas antes da segunda do início do plano (no mesmo mês) contam no total do realizado mas não caem em nenhuma semana nem ciclo.
const rpSomaDias=(s,n)=>{ const [y,m,d]=s.split('-').map(Number); return new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10); };
function rpSemanas(p, real, n){ n=n||8; const ate=real.ate; const ini=p.inicio; if(!ini||ate<ini) return [];
  let seg=rpSomaDias(semChave(ate),-7*(n-1)); const prim=semChave(ini); if(seg<prim) seg=prim;
  const out=[]; const dias=Object.keys(real.porDia||{}); let g=0;
  while(seg<=ate&&g++<200){ const dom=rpSomaDias(seg,6); const fim=dom<ate?dom:ate; const de=seg<ini?ini:seg;
    let gast=0, gastFat=0; dias.forEach(d=>{ if(d>=seg&&d<=fim){ gast+=real.porDia[d].h; gastFat+=real.porDia[d].hFat; } });
    const vend=rpVendEntre(p,de,fim); out.push({ seg, dom, fim, parcial:dom>ate, vend, gast, gastFat, delta:vend-gast }); seg=rpSomaDias(seg,7); }
  return out; }
// ⚖️ Vendido × gasto: o plano até hoje, o ciclo corrente, as semanas e cada pessoa (previsto do cenário até hoje × apontado). R$ = Δ × valor-hora
// (no escopo fechado, o valor-hora efetivo; por pessoa, o custo/h dela ou o repasse). Devolve null enquanto o realizado não chegou.
function rpVgCalc(p, calc, real){ if(!real) return null; const c0=rpCenario(p);
  const vh=calc.tipo==='fechado'?(calc.vhEfetivo||0):calc.vh; const delta=real.vendAteHoje-real.h;
  const periodo={ vend:real.vendAteHoje, gasto:real.h, delta, deltaR:delta*vh, vh, vhEf:(real.h>0&&real.receitaReal>0)?real.receitaReal/real.h:null };
  let ciclo=null; const por=(real.fat&&real.fat.por)||[];
  if(por.length){ let i=por.findIndex(P=>P.iniPlano<=real.ate&&real.ate<=P.fimPlano); if(i<0&&real.ate>por[por.length-1].fimPlano) i=por.length-1; if(i>=0) ciclo=por[i]; }
  const semanas=rpSemanas(p,real,8); const completas=semanas.filter(w=>!w.parcial); const semUlt=(completas.length?completas:semanas).slice(-1)[0]||null;
  const prev={}; (c0.aloc||[]).forEach(al=>{ calc.meses.forEach(m=>{ prev[al.a]=(prev[al.a]||0)+Math.max(0,Number((al.h||{})[m])||0)*(real.fracMes[m]||0); }); });
  const ids=new Set(real.pessoas.map(x=>x.a)); (c0.aloc||[]).forEach(al=>{ if(!ppDe(al.a)&&prev[al.a]>0) ids.add(al.a); });
  const pessoas=[...ids].map(a=>{ const R=real.pessoas.find(x=>x.a===a); const plan=prev[a]||0; const rh=R?R.h:0; const taxa=rpCustoRealH(p,c0,a); const d=plan-rh;
    return { a, nome:R?R.nome:rpNome(a), plan, real:rh, delta:d, taxa, deltaR:d*taxa }; }).sort((x,y)=>Math.abs(y.deltaR)-Math.abs(x.deltaR));
  return { vh, periodo, ciclo, semanas, semUlt, pessoas }; }
const RP_ODOO_ST={ draft:'cotação em rascunho', sent:'cotação enviada', sale:'ordem de venda confirmada', done:'ordem concluída', cancel:'cancelada' };
// Item da ordem de venda de cada período: pelo mês (itens gravados na criação) ou, em cotações antigas, pela ordem das linhas lidas do Odoo.
function rpOdooItens(p, periodos){ const o=p.odoo; if(!o||!o.id) return periodos.map(()=>null); const its=Array.isArray(o.itens)&&o.itens.length?o.itens:null; const lista=(o.sync&&o.sync.lista)||[];
  return periodos.map((P,i)=>{ if(its) return its.find(x=>x.ym===P.ym)||null; return lista.length===periodos.length?lista[i]:null; }); }
function rpOdooStatusItem(p, it){ const o=p.odoo; const s=o&&o.sync; if(!o||!o.id) return { k:'sem', rot:'—' }; if(!it) return { k:'fora', rot:s?'fora da ordem':'sincronize para ligar os itens' };
  const L=s&&s.linhas&&s.linhas[it.id]; if(!s) return { k:'na', rot:`na cotação ${o.name||''}`.trim() }; if(!L) return { k:'fora', rot:'item não encontrado no Odoo' };
  const fats=(L.faturas||[]).map(id=>(s.faturas||[]).find(f=>f.id===id)).filter(Boolean); const pagas=fats.length>0&&fats.every(f=>f.pagamento==='paid'||f.pagamento==='in_payment');
  if(L.qtdFat>0&&L.qtdFat>=L.qtd-0.01) return { k:pagas?'pago':'faturado', rot:`faturado${fats.length?' '+fats.map(f=>f.nome).join(', '):''}${fats[0]&&fats[0].data?' em '+dataBR(fats[0].data):''}${fats.length?(pagas?' · pago':' · em aberto'):''}`, fats };
  if(L.qtdFat>0) return { k:'parcial', rot:`parcial: ${rpH(L.qtdFat)} de ${rpH(L.qtd)} faturadas`, fats };
  return { k:'na', rot:s.state==='sale'?'na ordem de venda · a faturar':s.state==='cancel'?'cotação cancelada':'na cotação · ainda não confirmada' }; }
// Lê no Odoo o estado da ordem, o que já foi faturado de cada item e as faturas — o que mudou vai para o histórico.
function rpSincronizaOdoo(p, forca, btn){ const r=estado.rentab; r.syncB=r.syncB||{}; r.syncErro=r.syncErro||{}; if(!p||!p.odoo||!p.odoo.id||r.syncB[p.id]) return; r.syncB[p.id]=true; delete r.syncErro[p.id];
  if(btn){ btn.disabled=true; btn.textContent='⏳ Lendo o Odoo…'; }
  fetch('/api/resumo?acao=odoo-venda-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ id:p.odoo.id, forca:forca?1:0 })}).then(x=>x.json()).then(j=>{ r.syncB[p.id]=false;
    if(!j||!j.ok){ r.syncErro[p.id]=(j&&j.erro)||'Não foi possível ler a ordem no Odoo.'; rpReRender(); return; }
    const antes=p.odoo.sync||null; const sync={ em:j.lidoEm||new Date().toISOString(), state:j.state||'', invoiceStatus:j.invoiceStatus||'', total:Number(j.total)||0, linhas:{}, lista:[], faturas:(j.faturas||[]).map(f=>({ id:f.id, nome:f.nome||'', estado:f.estado||'', data:f.data||'', vencimento:f.vencimento||'', total:Number(f.total)||0, aberto:Number(f.aberto)||0, pagamento:f.pagamento||'' })) };
    (j.linhas||[]).forEach(l=>{ sync.linhas[l.id]={ qtd:Number(l.qtd)||0, qtdFat:Number(l.qtdFat)||0, faturas:l.faturas||[] }; sync.lista.push({ id:l.id, qtd:Number(l.qtd)||0, nome:l.nome||'' }); });
    p.odoo.sync=sync; if(j.name) p.odoo.name=j.name; if(j.url) p.odoo.url=j.url;
    const mud=[]; if(antes&&antes.state!==sync.state) mud.push(`ordem ${RP_ODOO_ST[sync.state]||sync.state}`);
    sync.faturas.forEach(f=>{ const a=antes&&(antes.faturas||[]).find(x=>x.id===f.id); if(!a) mud.push(`fatura ${f.nome} emitida${f.data?' em '+dataBR(f.data):''} (${fmtBRL(f.total)})`); else if(a.pagamento!==f.pagamento&&(f.pagamento==='paid'||f.pagamento==='in_payment')) mud.push(`fatura ${f.nome} paga`); });
    if(mud.length){ rpLog(p,'odoo','Odoo: '+mud.join(' · ')); toast('Odoo: '+mud.join(' · '),'ok'); }
    if(souAprovador()) salvaCfg();   // a leitura fica na config para todos verem; sem gestor, fica só nesta sessão
    rpReRender(); }).catch(e=>{ r.syncB[p.id]=false; r.syncErro[p.id]=humanizaErro(e); rpReRender(); }); }
// Ao abrir o plano: sincroniza sozinho se a última leitura tem mais de 10 minutos.
function rpGaranteSyncOdoo(p){ if(!p||!p.odoo||!p.odoo.id) return; const r=estado.rentab; r.syncB=r.syncB||{}; r.syncErro=r.syncErro||{}; const s=p.odoo.sync; const velho=!s||!s.em||(Date.now()-Date.parse(s.em))>10*60*1000; if(velho&&!r.syncB[p.id]&&!r.syncErro[p.id]) rpSincronizaOdoo(p,false); }
const rpSem=(cls,rot)=>`<span class="ct-sem ${cls}">${esc(rot)}</span>`;
function rpSemMargem(mgp, meta){ if(mgp==null) return rpSem('na','sem receita'); return mgp>=meta?rpSem('ok',`≥ meta (${meta}%)`):(mgp>=meta/2?rpSem('aten','abaixo da meta'):rpSem('crit','no vermelho')); }
// ---- 📖 INDICADORES EXPLICADOS: o texto ÚNICO do tooltip (data-tip = o que é · data-tip2 = como ler) e do glossário "Como ler estes indicadores" ----
// Cada entrada: nome · oque (o que significa) · calc (como é calculado, em palavras) · ler (o que é bom / quando acender o alerta) · t (tipos de plano onde aparece:
// h = horas abertas, f = escopo fechado, i = interno; ausente = todos). Linguagem para quem não vive de indicador: sem sigla, sem fórmula de código.
// Indicador novo na tela = entrada aqui + chave em RP_GLOSSARIO + data-rp-ind (rpTipAttr/rpKpi/rpTh) no elemento.
const RP_EXPLICA={
  // ---- o plano em números ----
  receita:{ t:'h', nome:'Receita prevista', oque:'Quanto o cliente deve pagar por este plano inteiro.', calc:'Horas vendidas no prazo × valor da hora vendida.', ler:'É o teto do que entra no caixa. Quanto menos o custo consumir dessa receita, maior a margem.' },
  valorProjeto:{ t:'f', nome:'Valor do projeto', oque:'Quanto o cliente paga pelo escopo fechado inteiro, gaste a equipe as horas que gastar.', calc:'Valor combinado, digitado nos dados do plano e faturado pelos marcos.', ler:'Se a equipe gastar menos horas do que as vendidas, a diferença vira margem; se gastar mais, o prejuízo é nosso.' },
  vendidas:{ t:'hf', nome:'Horas vendidas', oque:'As horas de trabalho que o cliente comprou no prazo do plano.', calc:'Carga por dia útil × dias úteis do mês (feriados descontados), ou o total informado; cada mês aceita um número digitado.', ler:'É a régua de tudo: o esforço e as horas gastas são comparados com ela.' },
  valorHora:{ t:'h', nome:'Valor da hora vendida', oque:'Quanto o cliente paga por cada hora de consultoria.', calc:'Valor combinado em contrato, digitado nos dados do plano.', ler:'Multiplicado pelas horas vendidas dá a receita; comparado com o custo por hora, mostra a folga de cada hora trabalhada.' },
  esforco:{ nome:'Esforço previsto', oque:'Quantas horas a equipe planejou gastar no projeto (execução, gestão e terceirizados).', calc:'Soma das horas de todas as pessoas na grade do cenário ativo.', ler:'Compare com as horas vendidas: abaixo delas sobram horas (bom); acima delas o projeto vai estourar (ruim).' },
  eficiencia:{ t:'hf', nome:'Eficiência', oque:'Que parte das horas vendidas a equipe planeja usar de verdade.', calc:'Esforço previsto ÷ horas vendidas.', ler:'60% = entregar com 60% das horas que o cliente paga. Até 80% é verde, até 100% amarelo e acima de 100% vermelho (estourou o vendido).' },
  custo:{ t:'hf', nome:'Custo previsto', oque:'Quanto a equipe planejada custa ao projeto.', calc:'Horas de cada pessoa × custo por hora dela (no terceirizado interno, × o valor-hora de repasse).', ler:'Quanto menor, melhor. Se aparecer aviso de pessoa sem custo por hora, o custo está subestimado.' },
  margem:{ t:'hf', nome:'Margem prevista', oque:'O que sobra da receita depois de pagar o custo da equipe.', calc:'Receita prevista − custo previsto; a porcentagem é sobre a receita.', ler:'Verde quando bate a margem-meta, amarelo se passa de metade dela e vermelho abaixo disso.' },
  margemMeta:{ t:'hf', nome:'Margem-meta', oque:'A margem mínima que a empresa espera deste projeto.', calc:'Percentual digitado nos dados do plano.', ler:'É a régua das cores da margem: acima dela está bom; bem abaixo, o projeto não se paga.' },
  recH:{ t:'h', nome:'Receita por hora trabalhada', oque:'Quanto o projeto fatura, em média, por cada hora que a equipe trabalha.', calc:'Receita prevista ÷ esforço previsto.', ler:'Quanto maior, melhor. Se ficar abaixo do custo médio por hora (escrito embaixo), cada hora trabalhada dá prejuízo.' },
  folga:{ t:'h', nome:'Folga até a meta', oque:'Quantas horas da pessoa mais barata do cenário ainda cabem no projeto sem a margem cair abaixo da meta.', calc:'(Receita × (1 − margem-meta) − custo previsto) ÷ custo por hora da pessoa mais barata.', ler:'Verde = ainda dá para alocar mais gente; vermelho = o cenário já está abaixo da meta (o texto diz quanto falta).' },
  vhProjeto:{ t:'f', nome:'Valor-hora efetivo do escopo fechado', oque:'Quanto vale, em média, cada hora vendida de um projeto de valor fechado.', calc:'Valor do projeto ÷ horas vendidas.', ler:'Compare com a hora de tabela e com o custo médio por hora: se for menor que o custo, o projeto já nasce no prejuízo.' },
  faturadoAFaturar:{ t:'f', nome:'Faturado × a faturar', oque:'Quanto do valor do projeto já foi faturado e quanto ainda falta.', calc:'Soma dos marcos marcados como faturados; o resto é o valor do projeto menos o faturado.', ler:'Vermelho = há marco vencido sem faturar (dinheiro parado); amarelo = os marcos não somam 100% do valor.' },
  proximoMarco:{ t:'f', nome:'Próximo marco', oque:'A data do próximo marco de faturamento que ainda não foi faturado.', calc:'A menor data de marco previsto de hoje em diante.', ler:'Amarelo = faltam 14 dias ou menos: prepare a nota.' },
  orcamento:{ t:'i', nome:'Orçamento de custo', oque:'O custo total que a empresa aceita investir neste projeto interno.', calc:'Valor digitado nos dados do plano.', ler:'É o limite: a alocação e o realizado vão consumindo esse valor.' },
  custoAloc:{ t:'i', nome:'Custo previsto (alocação)', oque:'Quanto a equipe planejada vai consumir do orçamento.', calc:'Horas de cada pessoa × custo por hora dela.', ler:'Até 90% do orçamento é verde, até 100% amarelo; acima disso a alocação já estoura o orçamento.' },
  saldoPrev:{ t:'i', nome:'Saldo previsto do orçamento', oque:'O que sobra do orçamento depois da alocação planejada.', calc:'Orçamento − custo previsto.', ler:'Positivo = sobra; negativo (vermelho) = o plano estoura o orçamento antes mesmo de começar.' },
  // ---- planner (pessoa × mês) e cascata ----
  papel:{ nome:'Papel', oque:'Como a hora da pessoa conta no projeto: execução (trabalho entregue), gestão (acompanhamento) ou terceirizado interno (pessoa de outra área cedida ao projeto).', calc:'Escolhido linha a linha na grade.', ler:'Só o terceirizado interno custa ao projeto o valor-hora de repasse; os demais custam o custo por hora real da pessoa.' },
  custoH:{ nome:'Custo por hora', oque:'Quanto a pessoa custa à empresa por hora de trabalho.', calc:'Cadastrado na Controladoria (ou na vaga planejada).', ler:'Serve só para medir custo, nunca entra na receita. "Sem custo/h" em vermelho = o custo do projeto está subestimado.' },
  repasseH:{ nome:'Valor-hora de repasse', oque:'O que ESTE projeto paga, por hora, à área que cede um terceirizado interno.', calc:'Valor digitado na linha da pessoa; vazio = o custo por hora dela (e aí os números são iguais aos da execução).', ler:'Acima do custo real a área que cede ganha; abaixo, o projeto ganha e a área cedente perde. A margem consolidada mostra o efeito para a empresa toda.' },
  totalPessoa:{ nome:'Total da pessoa', oque:'As horas que a pessoa dedica ao projeto, somando todos os meses.', calc:'Soma das células dos meses; editar o total redistribui igualmente pelos meses.', ler:'Compare com o que ela realmente apontou (linha "realizado" logo abaixo).' },
  saldoGrade:{ nome:'Saldo (vendidas − previsto)', oque:'Em cada mês, quantas horas vendidas ainda sobram depois da alocação.', calc:'Horas vendidas do mês − esforço previsto do mês.', ler:'Positivo (verde) = sobra de horas, que pode virar margem ou um consultor mais barato; negativo (vermelho) = alocou mais do que vendeu.' },
  realGrade:{ nome:'Realizado (Clockwork)', oque:'As horas que as pessoas realmente apontaram no projeto.', calc:'Soma dos apontamentos do projeto do Jira, mês a mês.', ler:'Compare com o previsto: acima, a equipe está gastando mais do que o planejado.' },
  difAteAqui:{ nome:'Realizado − previsto até aqui', oque:'Quanto a equipe gastou a mais (ou a menos) do que o planejado até hoje.', calc:'Horas apontadas − horas previstas proporcionais aos dias úteis já decorridos.', ler:'Atenção ao sinal: aqui é de GASTO. "+" em vermelho = gastou acima do plano; "−" em verde = gastou abaixo.' },
  custoExec:{ nome:'Custo de execução', oque:'Quanto custa o trabalho de execução planejado.', calc:'Horas de execução × custo por hora de cada pessoa.', ler:'Costuma ser a maior fatia do custo; reduzi-la (menos horas ou gente mais barata) aumenta a margem.' },
  custoGestao:{ nome:'Custo de gestão', oque:'Quanto custa o tempo de acompanhamento do projeto.', calc:'Horas de gestão × custo por hora de quem gere.', ler:'Gestão também custa: se pesar demais perto da receita, vale rever.' },
  repasseCasc:{ nome:'Repasse interno (terceirizado)', oque:'O que o projeto paga à área que cede os terceirizados internos.', calc:'Horas dos terceirizados × valor-hora de repasse.', ler:'É custo do projeto, mas o dinheiro fica dentro da empresa: veja o resultado da área que cede e a margem consolidada.' },
  resultadoCedente:{ nome:'Resultado da área que cede', oque:'O ganho (ou a perda) da área que empresta a pessoa ao projeto.', calc:'Repasse pago pelo projeto − custo real da pessoa, nas horas cedidas.', ler:'Positivo = a área cedente ganha com o repasse; negativo = repassou abaixo do custo.' },
  margemCons:{ nome:'Margem consolidada', oque:'A margem da empresa toda, contando o custo real das pessoas cedidas em vez do repasse.', calc:'Receita − (horas × custo real por hora de todo mundo).', ler:'É o que de fato sobra para a empresa; o repasse só muda a conta entre áreas, não o total.' },
  // ---- faturamento: nosso ciclo (mês civil) e ciclo do cliente ----
  nossoCiclo:{ t:'h', nome:'Nosso ciclo (mês civil)', oque:'O mês-calendário usado no planejamento interno: planner, horas vendidas por mês e a tabela mensal.', calc:'Do dia 1 ao último dia de cada mês.', ler:'É só a visão interna. O que vale para a nota é o ciclo do cliente (tabela de períodos de faturamento).' },
  fatBaseTxt:{ t:'h', nome:'Base do faturamento', oque:'Como o plano calcula o que já foi faturado: pelo valor vendido do ciclo ou pelas horas apontadas.', calc:'Valor vendido: horas vendidas do ciclo × valor da hora, mesmo que a equipe gaste menos. Horas apontadas: só as horas faturáveis apontadas × valor da hora.', ler:'No escopo aberto o padrão é o valor vendido: gastar menos horas do que as faturadas é ganho; gastar mais é perda.' },
  recPrev:{ t:'h', nome:'Receita prevista do mês', oque:'O que o plano espera faturar naquele mês civil.', calc:'Horas vendidas do mês × valor da hora.', ler:'É a referência para comparar com o que de fato foi faturado.' },
  hFatReal:{ t:'h', nome:'Horas faturáveis realizadas', oque:'Horas apontadas no mês em tipos de trabalho que o cliente paga.', calc:'Soma dos apontamentos faturáveis do mês (os não faturáveis aparecem como "n/f").', ler:'Só vira receita quando o plano fatura pelas horas apontadas; no faturamento pelo vendido é apenas informação.' },
  recMesReal:{ t:'h', nome:'Receita realizada do mês', oque:'O que já foi faturado no mês civil.', calc:'Pelo valor vendido: receita prevista do mês × fração do mês já decorrida. Pelas horas apontadas: horas faturáveis × valor da hora.', ler:'Mês fechado = valor cheio; mês corrente = proporcional aos dias úteis; mês futuro = zero.' },
  difReceita:{ t:'h', nome:'Diferença de receita', oque:'Quanto a receita realizada está acima ou abaixo da prevista.', calc:'Receita realizada − receita prevista.', ler:'Verde (+) = faturou mais que o previsto; vermelho (−) = faturou menos.' },
  acumulado:{ t:'h', nome:'Acumulado (previsto / realizado)', oque:'A soma, mês a mês, da receita prevista e da realizada.', calc:'Soma acumulada das colunas anteriores.', ler:'Duas linhas andando juntas = plano em dia; a realizada ficando para trás = o caixa está atrasando.' },
  ciclo:{ t:'h', nome:'Ciclo de faturamento', oque:'O período que o cliente usa para fechar a conta (por exemplo, de 26 a 25), nomeado pelo mês em que termina.', calc:'Vem do cliente cadastrado, do contrato de parceria ou do mês civil — nessa ordem.', ler:'É o ciclo que vale para a nota e para o Odoo; o nosso ciclo (mês civil) é só para o planejamento interno.' },
  fechamento:{ t:'h', nome:'Fechamento', oque:'O último dia do ciclo do cliente.', calc:'Dia de fechamento do cliente ou do contrato (ou o ajuste daquele mês).', ler:'Depois dele, as horas já pertencem ao ciclo seguinte.' },
  nota:{ t:'h', nome:'Nota', oque:'A data prevista para emitir a nota fiscal do ciclo.', calc:'Dia de faturamento combinado (ou o próprio fechamento).', ler:'Um ⚠ vermelho quer dizer que a data já passou e o item ainda não foi faturado no Odoo.' },
  diasUteis:{ t:'h', nome:'Dias úteis', oque:'Quantos dias de trabalho tem o ciclo (sem fim de semana nem feriado).', calc:'Contagem de segunda a sexta, descontados os feriados.', ler:'Mais dias úteis = mais horas vendidas no ciclo.' },
  horasFat:{ t:'h', nome:'Horas faturadas', oque:'As horas que serão cobradas do cliente naquele ciclo.', calc:'Horas vendidas rateadas no ciclo pelos dias úteis — ou o número que você digitar no campo ✎.', ler:'Digitar vale para tudo (valor, Odoo e ganho). Apagar o campo volta ao cálculo, que continua visível como "calc.".' },
  valorPer:{ t:'h', nome:'Valor do ciclo', oque:'Quanto será cobrado no ciclo inteiro.', calc:'Horas faturadas × valor da hora.', ler:'É o valor do item do ciclo na ordem de venda do Odoo.' },
  gastas:{ t:'h', nome:'Horas gastas no ciclo', oque:'As horas que a equipe realmente apontou dentro das datas do ciclo.', calc:'Soma dos apontamentos do projeto entre o início e o fim do ciclo.', ler:'Compare com as horas faturadas até aqui: gastar menos é ganho.' },
  deltaCiclo:{ t:'h', nome:'Δ do ciclo (ganho)', oque:'A diferença entre as horas faturadas até aqui e as horas gastas no ciclo.', calc:'Horas faturadas × parte do ciclo já decorrida − horas gastas.', ler:'Positivo e verde = entregamos com menos horas do que cobramos (bom); negativo e vermelho = gastamos mais do que cobramos.' },
  fatAte:{ t:'h', nome:'Faturado até aqui', oque:'O valor do ciclo que já pode ser considerado faturado hoje.', calc:'Ciclo fechado = valor cheio; ciclo corrente = valor × parte dos dias úteis já decorrida; ciclo que começa depois do fim do contrato = zero.', ler:'A soma dos ciclos é a receita realizada do plano.' },
  vhEfCiclo:{ t:'h', nome:'R$/h efetivo', oque:'Quanto o cliente pagou, na prática, por cada hora que a equipe gastou no ciclo.', calc:'Faturado até aqui ÷ horas gastas.', ler:'Acima do valor da hora vendida = entregamos mais rápido que o vendido (bom); abaixo = gastamos mais horas do que o cobrado.' },
  pctCiclo:{ t:'h', nome:'% do ciclo × % consumido', oque:'Quanto do ciclo já passou e quanto das horas faturadas já foi gasto.', calc:'Dias úteis decorridos ÷ dias úteis do ciclo, ao lado de horas gastas ÷ horas faturadas do ciclo.', ler:'Consumo menor que o tempo decorrido = ritmo bom; consumo maior = vai estourar antes do ciclo fechar.' },
  projCiclo:{ t:'h', nome:'Projeção no fim do ciclo', oque:'Quantas horas serão gastas até o fim do ciclo se o ritmo atual continuar — e se vai sobrar ou faltar.', calc:'Horas gastas ÷ parte do ciclo já decorrida (só depois de 10% do ciclo).', ler:'Verde ("sobra") = fecha com ganho; vermelho ("falta") = no ritmo atual o ciclo fecha em prejuízo.' },
  odooCol:{ t:'h', nome:'Odoo', oque:'A situação do item deste ciclo na ordem de venda do Odoo.', calc:'Lida do Odoo (a cada 10 minutos ao abrir o plano, ou pelo botão ↻).', ler:'Faturado e pago = tudo certo; "fora da ordem" ou "item não encontrado" pedem uma conferência.' },
  // ---- ⚖️ vendido × gasto ----
  vgPeriodo:{ t:'hf', nome:'Vendido × gasto — período', oque:'Quantas horas o plano vendeu até hoje contra quantas a equipe gastou.', calc:'Horas vendidas até hoje − horas apontadas no projeto; em reais, multiplicado pelo valor da hora.', ler:'Positivo e verde = entregamos com menos horas do que vendemos (bom); negativo e vermelho = gastamos mais do que o cliente paga.' },
  vgCiclo:{ t:'h', nome:'Vendido × gasto — ciclo atual', oque:'A mesma comparação, só dentro do ciclo de faturamento do cliente que está em andamento.', calc:'Horas faturadas do ciclo até hoje (proporcional aos dias úteis) − horas gastas no ciclo.', ler:'Mostra cedo se o ciclo vai fechar com ganho ou perda; abaixo vêm o % do ciclo, o % consumido e a projeção.' },
  vgSemana:{ t:'hf', nome:'Vendido × gasto — última semana', oque:'A comparação da última semana fechada (de segunda a domingo).', calc:'Horas vendidas na semana (pelos dias úteis) − horas apontadas na semana.', ler:'Uma semana ruim isolada não preocupa; várias seguidas em vermelho pedem ação (a tabela ao lado mostra a tendência).' },
  vgPessoa:{ t:'hf', nome:'Δ por pessoa', oque:'Quanto cada pessoa gastou a mais ou a menos do que o planejado para ela até hoje.', calc:'Horas planejadas para a pessoa até hoje (proporcionais aos dias úteis) − horas que ela apontou; em reais, × o custo por hora dela (o repasse, no terceirizado interno).', ler:'Verde = gastou menos que o planejado; vermelho = gastou mais. Quem não estava no cenário aparece só em vermelho.' },
  vhEfetivo:{ t:'hf', nome:'Valor-hora efetivo', oque:'Quanto o projeto está faturando por cada hora que a equipe de fato gastou.', calc:'Receita realizada ÷ horas gastas.', ler:'Acima do valor da hora vendida = estamos sendo mais rápidos que o vendido (bom). Abaixo = gastando mais horas do que o cobrado.' },
  custoHoraGasta:{ t:'hf', nome:'Custo por hora gasta', oque:'Quanto custa, em média, cada hora que a equipe apontou.', calc:'Custo realizado ÷ horas gastas.', ler:'Compare com o valor-hora efetivo: a diferença entre os dois é a margem de cada hora. Custo acima do valor-hora = hora no prejuízo.' },
  margemRealPrev:{ t:'hf', nome:'Margem real × prevista', oque:'A margem que o projeto está dando de verdade, ao lado da que o plano prometia.', calc:'(Receita realizada − custo realizado) ÷ receita realizada; a prevista é a margem do cenário.', ler:'Real igual ou acima da prevista = no rumo; bem abaixo = custo ou horas fugiram do plano. As cores seguem a margem-meta.' },
  repasseInterno:{ t:'hf', nome:'Repasse interno', oque:'Quanto do custo do projeto é pago à área que cede terceirizados internos.', calc:'Horas dos terceirizados × valor-hora de repasse; a porcentagem é sobre o custo total do projeto.', ler:'Não é perda da empresa, é transferência entre áreas: olhe o resultado da área que cede e a margem consolidada.' },
  vgChip:{ t:'hf', nome:'⚖️ no cartão do plano', oque:'A diferença entre as horas vendidas até hoje e as gastas, direto no cartão do plano.', calc:'Horas vendidas até hoje − horas apontadas no projeto.', ler:'Verde (+) = ganhando horas; vermelho (−) = gastando acima do vendido.' },
  // ---- 📈 histórico (fotos do servidor) ----
  histFotos:{ nome:'Fotos do servidor', oque:'Todo dia útil, às 6h, o servidor tira uma "foto" dos números do plano (horas vendidas e gastas, custo, margem) e guarda. O histórico é a sequência dessas fotos: como o plano estava a cada dia e a cada semana.', calc:'O servidor refaz as contas do plano com as horas apontadas até aquele dia e grava o resultado; a foto da semana é a soma das 7 fotos dos dias, de segunda a domingo.', ler:'Mostra a tendência sem depender de alguém ter aberto a tela. A foto congela o plano como ele estava no dia: mexer no plano hoje não muda o passado.' },
  histSemana:{ nome:'Semana (histórico)', oque:'A semana da foto, de segunda a domingo. Quando a semana tem menos de 7 fotos (o plano começou no meio dela, por exemplo), o número de dias aparece ao lado.', calc:'Uma foto por semana, gravada pelo servidor quando a semana termina.', ler:'A semana em curso ainda não tem foto: ela aparece na linha do domingo.' },
  histVendidas:{ t:'hf', nome:'Vendidas na semana (histórico)', oque:'As horas que o cliente comprou para aquela semana.', calc:'Soma, dia a dia, das horas vendidas dos dias úteis da semana (feriados descontados).', ler:'É a régua da semana: compare com as horas gastas ao lado.' },
  histGastas:{ nome:'Gastas na semana (histórico)', oque:'As horas que a equipe apontou no projeto naquela semana.', calc:'Soma das horas apontadas em cada dia da semana (sábado e domingo entram, se houve apontamento).', ler:'Horas lançadas com atraso não voltam para a semana que já foi fotografada: entram no total acumulado das fotos seguintes.' },
  histDeltaH:{ t:'hf', nome:'Δ h da semana (histórico)', oque:'Quantas horas a equipe gastou a menos (ou a mais) do que o vendido na semana.', calc:'Horas vendidas na semana − horas gastas na semana.', ler:'Verde com + = gastou menos do que o cliente paga (ganho); vermelho com − = gastou mais (perda). Várias semanas seguidas em vermelho pedem ação.' },
  histDeltaR:{ t:'hf', nome:'Δ R$ da semana (histórico)', oque:'O mesmo Δ da semana, em reais.', calc:'Δ em horas × o valor da hora do plano em cada dia (no escopo fechado, o valor do projeto dividido pelas horas vendidas).', ler:'Mesma leitura do Δ em horas: verde = ganho, vermelho = perda.' },
  histCusto:{ nome:'Custo da semana (histórico)', oque:'Quanto custaram ao projeto as horas apontadas naquela semana.', calc:'Soma do custo de cada dia: horas de cada pessoa × o custo por hora dela (o valor de repasse, no terceirizado interno).', ler:'Compare com o Δ em reais: custo alto com Δ vermelho é a semana que mais machuca a margem.' },
  histMargem:{ nome:'Margem até a semana (histórico)', oque:'A margem, em reais, que o plano tinha acumulada no fim daquela semana.', calc:'Receita realizada (horas abertas: o faturado até o dia; escopo fechado e interno: a receita reconhecida) menos o custo realizado, ambos desde o início do plano.', ler:'Não é a margem da semana, é o acumulado até ela: veja se sobe ou desce de uma semana para a outra. Vermelho = margem negativa.' },
  histFaixa:{ nome:'Faixa dos últimos 30 dias', oque:'Uma coluna por dia: a barra clara são as horas vendidas no dia e a escura, as horas gastas. Sábado, domingo e dia sem foto ficam sombreados.', calc:'Vem das fotos diárias do servidor (horas vendidas do dia e horas apontadas no dia).', ler:'Barra escura mais alta que a clara = gastamos mais do que o vendido naquele dia. Passe o mouse (ou toque) numa coluna para ver os números e o Δ acumulado até o dia.' },
  // ---- realizado (Clockwork) ----
  horasReal:{ nome:'Horas realizadas', oque:'O total de horas que as pessoas apontaram no projeto até a data indicada.', calc:'Soma dos apontamentos do projeto do Jira (Clockwork).', ler:'Compare com as horas vendidas até aqui (escritas embaixo): acima delas, a equipe está gastando mais que o vendido.' },
  eficReal:{ t:'hf', nome:'Eficiência real', oque:'Que parte das horas vendidas (proporcionais ao prazo decorrido) a equipe já usou.', calc:'Horas realizadas ÷ horas vendidas até hoje.', ler:'Abaixo de 100% = entregando mais rápido do que o cliente paga (bom). Até 80% é verde, até 100% amarelo, acima disso vermelho.' },
  prevAteAqui:{ nome:'Previsto até aqui (cenário)', oque:'Quantas horas o cenário previa gastar até hoje.', calc:'Horas da grade, com o mês corrente proporcional aos dias úteis já decorridos.', ler:'Verde = gastou até o previsto; amarelo = passou do previsto.' },
  prazoDecorrido:{ nome:'Prazo decorrido', oque:'Quanto do tempo do projeto já passou.', calc:'Dias úteis desde o início ÷ dias úteis do prazo.', ler:'Use como régua: se o consumo (de horas ou de orçamento) está bem à frente do prazo, o ritmo está acelerado demais.' },
  custoReal:{ nome:'Custo realizado', oque:'Quanto as horas apontadas custaram até hoje.', calc:'Horas apontadas × custo por hora de cada pessoa (o repasse, no terceirizado interno).', ler:'Verde = abaixo do custo previsto até aqui; amarelo = acima dele.' },
  recReal:{ t:'h', nome:'Receita realizada', oque:'Quanto do plano já foi faturado até hoje.', calc:'Pelo valor vendido: soma dos ciclos do cliente (fechado = cheio, corrente = proporcional, depois do fim do contrato = zero, ou as horas que você digitou). Pelas horas apontadas: horas faturáveis × valor da hora.', ler:'Verde = no nível do previsto até aqui; amarelo = abaixo dele.' },
  fatReal:{ t:'f', nome:'Faturado até aqui', oque:'Quanto do valor do projeto já foi faturado pelos marcos.', calc:'Soma dos marcos marcados como faturados.', ler:'Vermelho = há marco vencido sem faturar.' },
  margemReal:{ t:'hf', nome:'Margem real até aqui', oque:'A margem que o projeto deu até hoje.', calc:'(Receita realizada − custo realizado) ÷ receita realizada.', ler:'Verde = bateu a meta; amarelo = passa de metade dela; vermelho = abaixo. Compare com a prevista.' },
  margemProj:{ t:'hf', nome:'Margem projetada', oque:'A margem com que o projeto deve terminar se o resto for como o cenário prevê.', calc:'(Receita do plano − (custo real + custo ainda previsto)) ÷ receita do plano; ao lado, o mesmo no ritmo atual.', ler:'Se ficar bem abaixo da prevista, ainda dá tempo de realocar ou renegociar.' },
  custoDia:{ t:'i', nome:'Custo por dia útil', oque:'Quanto o projeto interno está custando por dia de trabalho.', calc:'Custo realizado ÷ dias úteis decorridos.', ler:'Multiplique pelos dias que faltam para ver se o orçamento chega ao fim do prazo.' },
  orcConsumido:{ t:'i', nome:'Orçamento consumido', oque:'Que parte do orçamento já foi gasta.', calc:'Custo realizado ÷ orçamento.', ler:'Compare com o prazo decorrido: consumir mais do que o prazo que passou quer dizer que o orçamento acaba antes do fim.' },
  custoFinalCen:{ nome:'Custo final (real + restante do cenário)', oque:'Quanto o projeto deve custar no fim, se o resto seguir o cenário.', calc:'Custo realizado + custo que o cenário ainda prevê.', ler:'Verde = cabe no orçamento; vermelho = estoura (o texto diz quanto).' },
  custoFinalRitmo:{ t:'i', nome:'Custo final (no ritmo atual)', oque:'Quanto o projeto deve custar se o ritmo de gasto até hoje continuar.', calc:'Custo realizado ÷ parte do prazo já decorrida (só depois de 10% do prazo).', ler:'Vermelho = no ritmo atual o orçamento acaba antes do fim (o texto diz a data).' },
  horasPessoa:{ nome:'Horas realizadas (pessoa)', oque:'As horas que cada pessoa apontou no projeto.', calc:'Soma dos apontamentos da pessoa no projeto do Jira.', ler:'Pessoas "fora do cenário" trabalharam sem estar planejadas.' },
  planPessoa:{ nome:'Planejado (cenário)', oque:'O total de horas planejado para a pessoa no cenário, no prazo inteiro do projeto.', calc:'Soma das células da pessoa na grade.', ler:'Não é "até hoje": para a comparação até hoje veja o Δ por pessoa.' },
  difPessoa:{ nome:'Diferença (pessoa)', oque:'Horas apontadas menos horas planejadas, no projeto todo.', calc:'Horas realizadas − horas planejadas.', ler:'Atenção ao sinal: aqui é de GASTO. "+" em vermelho = já passou do total planejado; "−" em verde = ainda dentro.' },
  pctHoras:{ nome:'% das horas', oque:'A fatia do total apontado que é desta pessoa.', calc:'Horas da pessoa ÷ horas realizadas do projeto.', ler:'Mostra quem carrega o projeto; uma pessoa só com a maior parte pode ser risco.' }
};
// Como o glossário agrupa as chaves (a ordem é a de leitura). Toda chave de RP_EXPLICA tem de estar aqui (o teste confere).
const RP_GLOSSARIO=[
  ['📌 O plano em números',['receita','valorProjeto','vendidas','valorHora','esforco','eficiencia','custo','margem','margemMeta','recH','folga','vhProjeto','faturadoAFaturar','proximoMarco','orcamento','custoAloc','saldoPrev']],
  ['🗓 Planner (pessoa × mês) e cascata',['papel','custoH','repasseH','totalPessoa','saldoGrade','realGrade','difAteAqui','custoExec','custoGestao','repasseCasc','resultadoCedente','margemCons']],
  ['💵 Faturamento: nosso ciclo e ciclo do cliente',['nossoCiclo','fatBaseTxt','recPrev','hFatReal','recMesReal','difReceita','acumulado','ciclo','fechamento','nota','diasUteis','horasFat','valorPer','gastas','deltaCiclo','fatAte','vhEfCiclo','pctCiclo','projCiclo','odooCol']],
  ['⚖️ Vendido × gasto',['vgPeriodo','vgCiclo','vgSemana','vgPessoa','vhEfetivo','custoHoraGasta','margemRealPrev','repasseInterno','vgChip']],
  ['📈 Histórico (fotos do servidor)',['histFotos','histSemana','histVendidas','histGastas','histDeltaH','histDeltaR','histCusto','histMargem','histFaixa']],
  ['⏱ Realizado (Clockwork)',['horasReal','eficReal','prevAteAqui','prazoDecorrido','custoReal','recReal','fatReal','margemReal','margemProj','custoDia','orcConsumido','custoFinalCen','custoFinalRitmo','horasPessoa','planPessoa','difPessoa','pctHoras']]
];
// Atributos do tooltip de um indicador: data-tip = o que é · data-tip2 = como ler. Chave desconhecida não gera nada.
function rpTipAttr(k){ const e=k&&RP_EXPLICA[k]; if(!e) return ''; return ` data-rp-ind="${escA(k)}" data-tip="${escA(e.oque)}" data-tip2="${escA('Como ler: '+e.ler)}"`; }
const rpTh=(k,txt,cls)=>`<th${cls?` class="${cls}"`:''}${rpTipAttr(k)}>${txt}</th>`;
// "📖 Como ler estes indicadores": só as entradas do tipo do plano, com nome · o que significa · como é calculado · o que é bom / alerta.
function rpGlossarioHTML(tipo, aberto){
  const t=tipo==='fechado'?'f':tipo==='interno'?'i':'h';
  const grupos=RP_GLOSSARIO.map(([tit,keys])=>{ const itens=keys.filter(k=>RP_EXPLICA[k]&&(RP_EXPLICA[k].t||'hfi').includes(t)); if(!itens.length) return '';
    return `<div class="rp-gl-g"><h4>${esc(tit)}</h4><div class="rp-gl-lista">${itens.map(k=>{ const e=RP_EXPLICA[k];
      return `<div class="rp-gl-i" data-rp-gl="${escA(k)}"><b>${esc(e.nome)}</b><p><span>O que significa</span> ${esc(e.oque)}</p><p><span>Como é calculado</span> ${esc(e.calc)}</p><p><span>O que é bom · quando acender o alerta</span> ${esc(e.ler)}</p></div>`; }).join('')}</div></div>`; }).join('');
  return `<details class="rp-glossario rm-det"${aberto?' open':''}><summary>📖 Como ler estes indicadores <span class="muted small">— o que cada número significa, como é calculado e quando acende o alerta</span></summary>
    <div class="muted small" style="margin:6px 0 4px">Passe o mouse (ou toque) em qualquer número da tela com ⓘ ou com o título pontilhado para ver a explicação curta. Aqui está a lista completa. <b>Verde</b> é bom, <b>amarelo</b> pede atenção e <b>vermelho</b> é alerta.</div>${grupos}</details>`;
}
// Δ com sinal e cor: positivo = ganho (verde, +), negativo = perda (vermelho, −), perto de zero = neutro. tipo 'h' (horas) ou 'r' (R$).
function rpDeltaHTML(v, tipo){ const n=Number(v)||0; const abs=Math.abs(n); const zero=tipo==='r'?abs<0.005:abs<0.05; const txt=tipo==='r'?fmtBRL(abs):rpH(abs);
  if(zero) return `<span class="rp-zero">${txt}</span>`; return `<span class="${n>0?'rp-pos':'rp-neg'}">${n>0?'+':'−'}${txt}</span>`; }
// Mini-barras dos Δ semanais (positivo sobe, verde; negativo desce, vermelho) — o sparkline() do app só desenha valores positivos.
function rpBarrasDelta(vals, w, h){ w=w||260; h=h||46; if(!vals.length) return ''; const max=Math.max(1,...vals.map(v=>Math.abs(v))); const mid=h/2;
  const bw=Math.max(5,Math.min(26,(w/vals.length)*0.6)); const gap=(w-bw*vals.length)/(vals.length+1);
  const barras=vals.map((v,i)=>{ const x=gap+i*(bw+gap); const alt=Math.max(1,Math.abs(v)/max*(mid-3)); const y=v>=0?mid-alt:mid;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${alt.toFixed(1)}" rx="2" fill="${v>=0?'var(--musgo)':'var(--err)'}"></rect>`; }).join('');
  return `<svg class="rp-bars" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Δ semanal: ${vals.map(v=>(v>0?'+':v<0?'−':'')+rpH(Math.abs(v))).join(', ')}"><line x1="0" x2="${w}" y1="${mid}" y2="${mid}" stroke="var(--linha)" stroke-width="1"></line>${barras}</svg>`; }
// Rótulo do KPI → chave de RP_EXPLICA (o rótulo é único por indicador; "Horas realizadas até DD/MM" muda com a data, por isso o prefixo).
const RP_KPI_CHAVE={ 'Receita prevista':'receita','Valor do projeto':'valorProjeto','Esforço previsto':'esforco','Custo previsto':'custo','Margem prevista':'margem','Receita por hora trabalhada':'recH',
  'Folga até a meta':'folga','Faturado × a faturar':'faturadoAFaturar','Próximo marco':'proximoMarco','Orçamento de custo':'orcamento','Custo previsto (alocação)':'custoAloc','Saldo previsto':'saldoPrev',
  'Custo realizado':'custoReal','Projeção no ritmo atual':'custoFinalRitmo','Custo final (no ritmo atual)':'custoFinalRitmo','Custo final (real + restante do cenário)':'custoFinalCen','Orçamento consumido':'orcConsumido',
  'Custo por dia útil':'custoDia','Eficiência real':'eficReal','Previsto até aqui (cenário)':'prevAteAqui','Prazo decorrido':'prazoDecorrido','Receita realizada':'recReal','Faturado até aqui':'fatReal',
  'Margem real até aqui':'margemReal','Margem projetada (real + restante do cenário)':'margemProj','Valor-hora efetivo':'vhEfetivo','Custo por hora gasta':'custoHoraGasta','Margem real × prevista':'margemRealPrev',
  'Projeção no fim do ciclo':'projCiclo','Repasse interno':'repasseInterno' };
const rpKpiChave=(l)=>RP_KPI_CHAVE[l]||(/^Horas realizadas/.test(l)?'horasReal':/^Período · vendido/.test(l)?'vgPeriodo':/^(Ciclo atual|Último ciclo)/.test(l)?'vgCiclo':/^Última semana/.test(l)?'vgSemana':'');
const rpKpi=(v,l,cls,s,k)=>`<div class="vg-k ${cls||''}"${rpTipAttr(k||rpKpiChave(l))}><div class="v">${v}</div><div class="l">${esc(l)}</div>${s?`<div class="s">${s}</div>`:''}</div>`;

// ---- 🔁 valor-hora de REPASSE do terceirizado interno: o campo mora na coluna Custo/h, logo abaixo do custo real da pessoa ----
// Vazio = o projeto paga o custo/h dela (o placeholder mostra o valor) e os números são os da execução; digitar vale só para esta alocação.
function rpRepNum(x){ const s=String(x==null?'':x).trim().replace(',','.'); if(!s) return null; const n=Number(s); return (isFinite(n)&&n>=0)?Math.round(n*100)/100:null; }
function rpRepHTML(al, i, P, gestor){
  const rep=Number(al.rep)>0?Number(al.rep):0;
  if(!gestor) return `<div class="rp-rep"><span class="rp-rep-l">${rep?`repasse ${fmtBRL(rep)}/h`:'repasse = custo/h'}</span></div>`;
  return `<div class="rp-rep"><input type="number" class="rp-rep-i${rep?' rp-man':''}" data-rp-rep="${i}" min="0" step="0.01" value="${rep?escA(String(rep)):''}" placeholder="${escA(String(Math.round((P.ch||0)*100)/100))}" aria-label="${escA('Valor-hora de repasse de '+P.nome)}" data-tip="${escA('Valor-hora de repasse: quanto ESTE projeto paga por hora à área que cede '+P.nome+'. Vazio = o custo/h da pessoa ('+fmtBRL(P.ch)+') — aí os números são os mesmos da execução. O custo real dela continua valendo no resultado consolidado.')}"><span class="rp-rep-l">R$/h repasse</span></div>`;
}

// ---- tela ----
function renderRentab(){
  const cont=document.getElementById('conteudo'); const r=estado.rentab; const gestor=souAprovador();
  if(!_projetosCache) garanteProjetos().then(rpReRender).catch(()=>{});
  const planos=rpPlanos();
  if(r.sel&&!rpPlano(r.sel)) r.sel='';
  const intro=`<div class="card full"><h2>💹 Rentabilidade de projetos <span>cadastre o projeto, planeje quem faz o quê mês a mês e simule cenários</span></h2>
    <div class="muted small">A base é o <b>projeto do Jira</b> e o <b>tipo</b> define o modelo de receita: <b>⏱ horas abertas</b> (início, fim, horas por dia e valor da hora → receita prevista mês a mês, receita realizada e a cotação no Odoo), <b>📦 escopo fechado</b> (valor do projeto e <b>marcos de faturamento</b>) e <b>🏠 interno</b> (um <b>orçamento de custo</b> consumido pela alocação da equipe). Em cada <b>cenário</b> você aloca as pessoas (por período, em horas por dia útil, por mês ou no total; execução, gestão ou terceirizado interno) e vê na hora o <b>esforço previsto</b>, o <b>custo</b> (sempre horas × custo/h de cada pessoa), a <b>margem</b> ou o <b>saldo do orçamento</b>. As <b>horas realizadas</b> do projeto (Clockwork) entram na comparação com o planejado e na rentabilidade real. ${gestor?'':'<b>Somente gestores editam</b>; você está vendo em modo leitura.'}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${gestor?'<button class="btn primario" data-rp-novo="1">＋ Novo plano</button>':''}
      ${r.sel?'<button class="btn" data-rp-voltar="1">‹ Todos os planos</button>':''}</div></div>`;
  if(r.novo&&gestor){ cont.replaceChildren(el(`<div class="rp-tela">${intro}${rpFormHTML(r.rasc||rpNovoPlano(),true)}</div>`)); rpFormAjustaTipo(); return; }
  if(!r.sel){
    const cards=planos.map(p=>{ const c=rpCalc(p,rpCenario(p)); const [stc,str]=rpStatus(p); const T=RP_TIPOS[c.tipo];
      const kpi1=c.tipo==='interno'?['Orçamento',fmtBRL(c.orc),'orcamento']:c.tipo==='fechado'?['Valor do projeto',fmtBRL(c.valorProj),'valorProjeto']:['Receita prevista',fmtBRL(c.receita),'receita'];
      const kpi4=c.tipo==='interno'?['Saldo do orçamento',`<span class="${c.saldoOrc<0?'rp-neg':'rp-pos'}">${fmtBRL(c.saldoOrc)}</span> <span class="muted small">${c.consumoPrev==null?'':Math.round(c.consumoPrev*100)+'% consumido'}</span>`,'saldoPrev']:['Margem',`${c.mgp==null?'—':c.mgp+'%'} ${rpSemMargem(c.mgp,c.meta)}`,'margem'];
      const linha=c.tipo==='fechado'?`${c.marcos.lista.length} marco(s) · faturado ${fmtBRL(c.marcos.faturado)}`:c.tipo==='interno'?`${rpH(c.esforco)} alocadas`:`${rpCargaRot(p)} · ${rpH(c.vend)} vendidas · hora vendida ${fmtBRL(c.vh)}`;
      return `<div class="ad-card rp-card rp-t-${c.tipo}" data-rp-abrir="${escA(p.id)}" role="button" tabindex="0">
        <div class="ad-top"><strong>${esc(p.nome||'(sem nome)')}</strong> <span class="badge rp-st-${stc}">${str}</span> <span class="badge rp-tipo" data-tip="${escA(T[2])}">${T[0]} ${T[1]}</span>${rpVgChip(p,c)}<span class="spacer"></span><span class="muted small">${esc(p.cliente||'')}</span></div>
        <div class="muted small">${p.projeto?`${esc(projNome(p.projeto))} (${esc(p.projeto)}) · `:''}${dataBR(p.inicio)} → ${dataBR(rpFim(p))} · ${c.meses.length} mês(es) · ${linha}</div>
        <div class="ams-dgrid rp-mini">
          <div class="ams-dl"><div class="dt"${rpTipAttr(kpi1[2])}>${kpi1[0]}</div><div class="dd">${kpi1[1]}</div></div>
          <div class="ams-dl"><div class="dt"${rpTipAttr('esforco')}>Esforço previsto</div><div class="dd">${rpH(c.esforco)} <span class="muted small">${c.efic==null?'':Math.round(c.efic*100)+'%'}</span></div></div>
          <div class="ams-dl"><div class="dt"${rpTipAttr(c.tipo==='interno'?'custoAloc':'custo')}>Custo</div><div class="dd">${fmtBRL(c.custo)}</div></div>
          <div class="ams-dl"><div class="dt"${rpTipAttr(kpi4[2])}>${kpi4[0]}</div><div class="dd">${kpi4[1]}</div></div></div>
        <div class="muted small" style="margin-top:6px">${(p.cenarios||[]).length} cenário(s) · ${(rpCenario(p).aloc||[]).length} pessoa(s) alocada(s)${rpContrato(p)?` · 🤝 ${esc(rpContrato(p).consultoria||'')}`:''}${rpClienteDe(p)?` · 🗓 ${esc(rpClienteDe(p).nome||'')} (${esc(clFechaRot(rpClienteDe(p)))})`:''}${p.odoo&&p.odoo.id?` · 🧾 ${esc(p.odoo.name||'Odoo')}`:''}${p.atualizadoEm?` · atualizado ${dataBR(p.atualizadoEm)}${p.atualizadoPor?' por '+esc(p.atualizadoPor):''}`:''}</div></div>`; }).join('');
    cont.replaceChildren(el(`<div class="rp-tela">${intro}<div class="card full"><h2>Planos <span>${planos.length} plano(s)</span></h2>
      ${planos.length?`<div class="ad-grid">${cards}</div>`:`<div class="estado">Nenhum plano ainda. ${gestor?'Clique em <b>＋ Novo plano</b>, escolha o projeto do Jira e informe duração, horas vendidas por dia e o valor da hora vendida para começar a simular.':'Peça a um gestor para cadastrar o primeiro plano.'}</div>`}</div></div>`));
    return;
  }
  const p=rpPlano(r.sel); const c0=rpCenario(p); const c=rpCalc(p,c0); const tipo=c.tipo; const T=RP_TIPOS[tipo]; const ct=rpContrato(p); const ctSt=ct?pcStatus(ct):null;
  rpGaranteReal(p); const real=rpReal(p,c); const chaveReal=rpRealChave(p);
  if(tipo==='horas') rpGaranteSyncOdoo(p);
  if(tipo==='fechado') rpGaranteFicha(p);
  const [stc,str]=rpStatus(p); const ciclo=rpCiclosDe(p);
  const dados=tipo==='fechado'?`
      <div class="ams-dl"><div class="dt"${rpTipAttr('valorProjeto')}>Valor do projeto</div><div class="dd">${fmtBRL(c.valorProj)}</div></div>
      <div class="ams-dl"><div class="dt">Marcos de faturamento</div><div class="dd">${c.marcos.lista.length} <span class="muted small">· ${c.marcos.pctTot}% do valor</span></div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('vendidas')}>Horas vendidas</div><div class="dd">${c.vend?`${rpH(c.vend)} <span class="muted small">· ${rpCargaRot(p)}</span>`:'<span class="muted">não informadas</span>'}</div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('vhProjeto')}>Valor-hora efetivo</div><div class="dd">${c.vhEfetivo==null?'—':fmtBRL(c.vhEfetivo)} <span class="muted small">valor ÷ horas vendidas</span></div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('margemMeta')}>Margem-meta</div><div class="dd">${c.meta}%</div></div>`
    :tipo==='interno'?`
      <div class="ams-dl"><div class="dt"${rpTipAttr('orcamento')}>Orçamento de custo</div><div class="dd">${fmtBRL(c.orc)}</div></div>
      <div class="ams-dl"><div class="dt">Prazo</div><div class="dd">${c.diasUteisTotal} dia(s) útil(eis)</div></div>
      <div class="ams-dl"><div class="dt">Horas alocadas</div><div class="dd">${rpH(c.esforco)}</div></div>
      <div class="ams-dl"><div class="dt">Custo médio previsto</div><div class="dd">${c.custoMedio==null?'—':fmtBRL(c.custoMedio)+'/h'}</div></div>`
    :`
      <div class="ams-dl"><div class="dt">Carga vendida</div><div class="dd">${rpCargaRot(p)} <span class="muted small">· ${c.diasUteisTotal} dia(s) útil(eis)</span></div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('vendidas')}>Horas vendidas</div><div class="dd">${rpH(c.vend)} <span class="muted small">no prazo</span></div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('valorHora')}>Valor da hora vendida</div><div class="dd">${fmtBRL(c.vh)}</div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('receita')}>Receita prevista</div><div class="dd">${fmtBRL(c.receita)}</div></div>
      <div class="ams-dl rp-fatbase-dl"><div class="dt"${rpTipAttr('fatBaseTxt')}>💰 Faturamento</div><div class="dd">${rpFatBase(p)==='vendido'?'valor vendido do ciclo':'horas apontadas'}<div class="muted small">${rpFatBase(p)==='vendido'?'o escopo aberto fatura o valor cheio':'só as horas faturáveis apontadas'}</div></div></div>
      <div class="ams-dl"><div class="dt">🤝 Contrato de parceria</div><div class="dd">${ct?`<span class="lnk" data-goto="parcerias">${esc(ct.consultoria||'')}</span> <span class="muted small">fecha dia ${ct.fatFecha||31}${ct.fatDia?' · nota dia '+ct.fatDia:''}${ctSt&&ctSt.k!=='vigente'?' · '+esc(ctSt.rot):''}</span>`:'<span class="muted">sem contrato</span>'}</div></div>
      <div class="ams-dl rp-ciclo-dl"><div class="dt">🗓 ${ciclo.fonte==='cliente'?'Ciclo do cliente':ciclo.fonte==='contrato'?'Ciclo do contrato':'Ciclo de faturamento'}</div><div class="dd">${ciclo.fonte==='cliente'?`<span class="lnk" data-goto="admin">${esc(ciclo.obj.nome||'')}</span> <span class="muted small">${esc(clFechaRot(ciclo.obj))}${Math.round(Number(ciclo.obj.fatDia)||0)>0?' · nota dia '+Math.round(Number(ciclo.obj.fatDia)):''}</span>`:ciclo.fonte==='contrato'?`<span class="muted small">o do 🤝 contrato · fecha dia ${ciclo.obj.fatFecha||31}</span>`:'<span class="muted small">mês civil</span>'} <div class="muted small">nosso ciclo: mês civil</div></div></div>
      <div class="ams-dl"><div class="dt"${rpTipAttr('margemMeta')}>Margem-meta</div><div class="dd">${c.meta}%</div></div>`;
  const cab=`<div class="card full"><h2>💹 ${esc(p.nome||'(sem nome)')} <span class="badge rp-st-${stc}">${str}</span> <span class="badge rp-tipo" data-tip="${escA(T[2])}">${T[0]} ${T[1]}</span> <span>${esc(p.cliente||'')}${p.projeto?` · ${esc(projNome(p.projeto))} (${esc(p.projeto)})`:''} · ${dataBR(p.inicio)} → ${dataBR(rpFim(p))} · ${c.meses.length} mês(es)</span></h2>
    <div class="rp-dados">${dados}
      ${p.obs?`<div class="ams-dl" style="grid-column:span 2"><div class="dt">Obs.</div><div class="dd small">${esc(p.obs)}</div></div>`:''}
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center"><button class="btn" data-rp-voltar="1">‹ Todos os planos</button>${p.projeto?`<button class="btn" data-proj-ficha="${escA(p.projeto)}" data-tip="Abrir a ficha de ${escA(projNome(p.projeto))} em 📁 Projetos (🦴 espinha)">📁 Ficha do projeto</button>`:''}${gestor?`<button class="btn" data-rp-editar="1">✏️ Dados do projeto</button><button class="btn" data-rp-dup="1">📋 Duplicar plano</button><button class="btn" data-rp-del="1">🗑 Excluir</button>`:'<span class="muted small">🔒 Somente gestores editam — você está em modo leitura.</span>'}</div>
    ${r.edit&&gestor?rpFormHTML(r.rasc||p,false):''}</div>`;
  // cenários
  const chips=`<div class="ap-chips rp-cen">${(p.cenarios||[]).map(x=>`<button class="chip ${x.id===c0.id?'on':''}" data-rp-cen="${escA(x.id)}">${esc(x.nome||'Cenário')}</button>`).join('')}
    ${gestor?`<button class="btn rt-step" data-rp-cen-novo="1" data-tip="Cria um cenário vazio">＋ cenário</button><button class="btn rt-step" data-rp-cen-dup="1" data-tip="Copia o cenário atual para simular uma variação">📋 duplicar</button><button class="btn rt-step" data-rp-cen-ren="1">✏️ renomear</button>${(p.cenarios||[]).length>1?'<button class="btn rt-step" data-rp-cen-del="1">🗑</button>':''}`:''}</div>`;
  const kEsf=rpKpi(rpH(c.esforco),'Esforço previsto',c.efic==null?'':(c.efic<=0.8?'good':(c.efic<=1?'warn':'bad')),c.efic==null?(tipo==='interno'?`${c.custoMedio==null?'—':fmtBRL(c.custoMedio)+'/h'} de custo médio`:'sem carga vendida'):`${Math.round(c.efic*100)}% das horas vendidas · ${c.econ>=0?'economiza':'estoura'} ${rpH(Math.abs(c.econ))}`);
  const kCusto=rpKpi(fmtBRL(c.custo),'Custo previsto',c.semCusto?'bad':'',c.semCusto?`⚠ ${c.semCusto} pessoa(s) sem custo/h`:`execução ${fmtBRL(c.custoExec)} · gestão ${fmtBRL(c.custoGestao)}${c.terc>0?` · repasse ${fmtBRL(c.custoTerc)}`:''}`);
  const kMargem=rpKpi(fmtBRL(c.margem),'Margem prevista',c.mgp==null?'':(c.mgp>=c.meta?'good':(c.mgp>=c.meta/2?'warn':'bad')),c.mgp==null?'—':`${c.mgp}% · meta ${c.meta}%`);
  let hero;
  if(tipo==='fechado'){ const M=c.marcos; const prox=M.proximo;
    hero=`<div class="vg-hero">
    ${rpKpi(fmtBRL(c.valorProj),'Valor do projeto','',c.vhEfetivo==null?'informe as horas vendidas para ver o valor-hora efetivo':`${rpH(c.vend)} vendidas · ${fmtBRL(c.vhEfetivo)}/h efetivo`)}
    ${kEsf}${kCusto}${kMargem}
    ${rpKpi(fmtBRL(M.faturado),'Faturado × a faturar',M.vencidos.length?'bad':(M.pctTot!==100?'warn':''),M.vencidos.length?`⚠ ${M.vencidos.length} marco(s) vencido(s) sem faturar`:`a faturar ${fmtBRL(M.aFaturar)}${M.pctTot!==100?` · marcos somam ${M.pctTot}%`:''}`)}
    ${rpKpi(prox?dataBR(prox.data):'—','Próximo marco',prox&&crDias(hojeSP(),prox.data)<=14?'warn':'',prox?`${esc(prox.nome||'')} · ${fmtBRL(prox.valor)}${prox.epico?` · ${esc(prox.epico)}`:''}`:(M.lista.length?'todos faturados ou vencidos':'cadastre os marcos abaixo'))}</div>`; }
  else if(tipo==='interno'){
    hero=`<div class="vg-hero">
    ${rpKpi(fmtBRL(c.orc),'Orçamento de custo','',`${c.diasUteisTotal} dia(s) útil(eis) · ${dataBR(p.inicio)} → ${dataBR(rpFim(p))}`)}
    ${rpKpi(fmtBRL(c.custo),'Custo previsto (alocação)',c.consumoPrev==null?'':(c.consumoPrev<=0.9?'good':(c.consumoPrev<=1?'warn':'bad')),c.consumoPrev==null?'informe o orçamento':`${Math.round(c.consumoPrev*100)}% do orçamento`)}
    ${rpKpi(fmtBRL(c.saldoOrc),'Saldo previsto',c.saldoOrc>=0?'good':'bad',c.saldoOrc>=0?'sobra prevista do orçamento':'a alocação estoura o orçamento')}
    ${kEsf}
    ${rpKpi(real?fmtBRL(real.custo):'—','Custo realizado',real&&real.consumoReal!=null?(real.consumoReal<=real.fracao+0.05?'good':'warn'):'',real?(real.consumoReal==null?'sem orçamento':`${Math.round(real.consumoReal*100)}% consumido · ${Math.round(real.fracao*100)}% do prazo decorrido`):'aguardando as horas')}
    ${rpKpi(real&&real.projCusto!=null?fmtBRL(real.projCusto):'—','Projeção no ritmo atual',real&&real.projCusto!=null&&c.orc?(real.projCusto<=c.orc?'good':'bad'):'',real&&real.projCusto!=null?(c.orc?(real.projCusto<=c.orc?`cabe no orçamento (sobra ${fmtBRL(c.orc-real.projCusto)})`:`estoura em ${fmtBRL(real.projCusto-c.orc)}${real.orcAcabaEm?` · orçamento acaba em ${dataBR(real.orcAcabaEm)}`:''}`):'sem orçamento'):'ainda cedo para projetar')}</div>`; }
  else hero=`<div class="vg-hero">
    ${rpKpi(fmtBRL(c.receita),'Receita prevista','',`${rpH(c.vend)} × ${fmtBRL(c.vh)}`)}
    ${kEsf}${kCusto}${kMargem}
    ${rpKpi(c.recH==null?'—':fmtBRL(c.recH),'Receita por hora trabalhada','',c.custoMedio==null?'—':`custo médio ${fmtBRL(c.custoMedio)}/h`)}
    ${rpKpi(c.folgaH==null?'—':rpH(c.folgaH),'Folga até a meta',c.folgaR>=0?'good':'bad',c.maisBarato?(c.folgaR>=0?`cabem mais horas de ${esc(c.maisBarato.nome.split(' ')[0])} (${fmtBRL(c.maisBarato.rep)}/h)`:`faltam ${fmtBRL(-c.folgaR)} para a meta`):'aloque alguém com custo/h')}</div>`;
  // simulador rápido (por tipo: horas mexe no valor-hora; fechado no valor do projeto; interno no orçamento)
  const sim=gestor?`<div class="rp-sim">
    <div class="campo"><label${rpTipAttr('esforco')}>Esforço total previsto (h)</label><input type="number" id="rp-sim-esf" min="0" step="1" value="${Math.round(c.esforco)}" data-tip="Redistribui proporcionalmente as horas de EXECUÇÃO para fechar neste total"></div>
    ${tipo!=='interno'?`<div class="campo"><label${rpTipAttr('eficiencia')}>Eficiência (% das vendidas)</label><input type="number" id="rp-sim-efic" min="1" max="300" step="1" value="${c.efic==null?'':Math.round(c.efic*100)}" data-tip="Ex.: 60 = fazer o projeto com 60% das horas vendidas" ${c.vend?'':'disabled'}></div>`:''}
    ${tipo==='horas'?`<div class="campo"><label${rpTipAttr('valorHora')}>Valor da hora vendida (R$)</label><input type="number" id="rp-sim-vh" min="0" step="0.01" value="${c.vh}"></div>`:tipo==='fechado'?`<div class="campo"><label${rpTipAttr('valorProjeto')}>Valor do projeto (R$)</label><input type="number" id="rp-sim-valor" min="0" step="0.01" value="${c.valorProj}"></div>`:`<div class="campo"><label${rpTipAttr('orcamento')}>Orçamento de custo (R$)</label><input type="number" id="rp-sim-orc" min="0" step="0.01" value="${c.orc}"></div>`}
    ${tipo!=='interno'?`<div class="campo"><label${rpTipAttr('margemMeta')}>Margem-meta (%)</label><input type="number" id="rp-sim-meta" min="0" max="100" step="1" value="${c.meta}"></div>`:''}
    <div class="campo"><label>&nbsp;</label><span class="muted small">Mude um valor e a grade, os KPIs e os gráficos se recalculam. Nada é perdido: cada cenário fica salvo.</span></div></div>`:'';
  // grade pessoa × mês
  const pessoas=rpPessoas(); const alocIds=new Set((c0.aloc||[]).map(x=>x.a));
  const cols=c.meses.map(m=>`<th class="num">${esc(labelMesAbbr(m))}</th>`).join('');
  const linhas=(c0.aloc||[]).map((al,i)=>{ const P=c.porPessoa[i]; const cor=RP_CORES[i%RP_CORES.length];
    return `<tr><td><i class="rp-sw" style="background:${cor}"></i><b>${esc(P.nome)}</b>${P.ch>0?'':' <span class="ct-sem crit" data-tip="Sem custo/h cadastrado: o custo desta pessoa está em R$ 0. Cadastre na 🏦 Controladoria (⚙️) ou na vaga planejada.">sem custo/h</span>'}${al.regra?` <span class="rp-regra${gestor?' lnk':''}" ${gestor?`data-rp-regra="${i}" role="button" tabindex="0"`:''} data-tip="${escA('Regra de alocação: '+rpRegraRot(al)+' — horas por mês pelos dias úteis (feriados descontados)'+(gestor?' · clique para ajustar':''))}">${esc(rpRegraRot(al))}</span>`:(gestor?` <span class="rp-regra lnk" data-rp-regra="${i}" role="button" tabindex="0" data-tip="Horas digitadas na grade · clique para definir uma regra (% do dia, h/dia útil, período)">manual</span>`:'')}</td>
      <td>${gestor?`<select data-rp-papel="${i}">${RP_PAPEIS.map(([v,l])=>`<option value="${v}" ${P.papel===v?'selected':''}>${l}</option>`).join('')}</select>`:esc(rpPapelRot(P.papel))}</td>
      <td class="num">${fmtBRL(P.ch)}${P.papel==='terc'?rpRepHTML(al,i,P,gestor):''}</td>
      <td class="num">${gestor?`<input type="number" class="rp-tot" data-rp-tot="${i}" min="0" step="1" value="${Math.round(P.h*10)/10}" data-tip="Total da pessoa: distribui igualmente pelos meses">`:rpH(P.h)}</td>
      <td class="num">${fmtBRL(P.custo)}</td>
      ${c.meses.map(m=>`<td class="num"><input type="number" class="rp-cel" data-rp-cel="${i}|${m}" min="0" step="1" value="${(al.h||{})[m]!=null&&(al.h||{})[m]!==''?Math.round(Number((al.h||{})[m])*10)/10:''}" ${gestor?'':'disabled'}></td>`).join('')}
      <td>${gestor?`<button class="btn rt-step" data-rp-rm="${i}" data-tip="Tirar esta pessoa do cenário">✕</button>`:''}</td></tr>
      ${real&&!ppDe(al.a)?(()=>{ const rh=c.meses.map(m=>real.porMes[m].porPessoa[al.a]||0); const tot=rh.reduce((s,x)=>s+x,0); const ehG=al.papel==='gestao';
        return `<tr class="rp-real-row" data-tip="${escA(`${P.nome}: horas apontadas no projeto (Clockwork) — comparadas com o planejado${ehG?' (a pessoa também pode ter horas de execução nesta linha)':''}`)}"><td class="muted small">↳ realizado</td><td></td><td></td><td class="num">${tot?rpH(tot):'—'}</td><td class="num">${tot?fmtBRL(tot*rpCustoRealH(p,c0,al.a)):''}</td>
          ${c.meses.map((m,j)=>{ const v=rh[j]; const pl=Math.max(0,Number((al.h||{})[m])||0); return `<td class="num ${v>pl&&pl>0?'rp-neg':''}">${v?rpH(v):(m<=hojeSP().slice(0,7)?'0h':'')}</td>`; }).join('')}<td></td></tr>`; })():''}`; }).join('');
  const foot=(rot,fn,cls,k)=>`<tr class="${cls||''}"><td colspan="3"${rpTipAttr(k)}><b>${rot}</b></td><td class="num"><b>${fn('tot')}</b></td><td class="num">${fn('custo')}</td>${c.meses.map(m=>`<td class="num">${fn(m)}</td>`).join('')}<td></td></tr>`;
  // 🧾 Horas vendidas: a linha do rodapé é EDITÁVEL (gestores). O campo vazio mostra o cálculo como placeholder
  // (= automático) e, quando alguém digita, o calculado fica logo abaixo ("calc. 168h") para a diferença ficar à
  // vista. Apagar o campo volta ao automático; o ↺ ao lado da receita devolve o plano inteiro.
  const nuV=(v)=>String(Math.round((Number(v)||0)*10)/10);
  const celVend=(m)=>{ const man=c.vendMan[m]; const auto=c.vendAutoPorMes[m];
    return gestor
      ? `<input type="number" min="0" step="0.5" class="rp-vend-i${man?' rp-man':''}" data-rp-vend="${escA(m)}"
           value="${man?escA(nuV(c.vendPorMes[m])):''}" placeholder="${escA(rpH(auto))}" aria-label="Horas vendidas em ${escA(labelMesAbbr(m))}"
           data-tip="${escA(man?`Horas digitadas — apague para voltar ao cálculo (${rpCargaRot(p)} × ${c.diasUteis[m]} dia(s) útil(eis) = ${rpH(auto)})`:`Calculado: ${rpCargaRot(p)} × ${c.diasUteis[m]} dia(s) útil(eis). Digite para substituir só este mês`)}">
         ${man?`<span class="rp-vend-calc">calc. ${rpH(auto)}</span>`:`<span class="rp-vend-du muted small">${c.diasUteis[m]}d</span>`}`
      : `${rpH(c.vendPorMes[m])} ${man?`<span class="pc-man-selo" data-tip="${escA(`Ajustado à mão — o cálculo dava ${rpH(auto)}`)}">✎</span>`:`<span class="muted small" data-tip="dias úteis no mês">${c.diasUteis[m]}d</span>`}`; };
  const linhaVend=`<tr class="rp-f-vend"><td colspan="3"${rpTipAttr('vendidas')}><b>Horas vendidas</b>${c.nVendMan?` <span class="muted small">✎ ${c.nVendMan} mês(es) digitado(s)</span>`:''}</td>
    <td class="num"><b>${rpH(c.vend)}</b>${Math.abs(c.vend-c.vendAuto)>0.05?`<span class="rp-vend-calc">calc. ${rpH(c.vendAuto)}</span>`:''}</td>
    <td class="num"><span class="muted small">receita ${fmtBRL(c.receita)}</span>${gestor&&c.nVendMan?` <button class="btn rt-step" data-rp-vend-limpar="1" data-tip="Volta as horas vendidas de todos os meses ao cálculo da carga vendida">↺</button>`:''}</td>
    ${c.meses.map(m=>`<td class="num rp-vend-c">${celVend(m)}</td>`).join('')}<td></td></tr>`;
  const grade=`<div class="scroll-x"><table class="mp-tab-mini rp-grade"><thead><tr><th>Pessoa</th>${rpTh('papel','Papel')}${rpTh('custoH','Custo/h','num')}${rpTh('totalPessoa','Total','num')}<th class="num">Custo</th>${cols}<th></th></tr></thead>
    <tbody>${linhas||`<tr><td colspan="${6+c.meses.length}" class="mp-dim">Ninguém alocado neste cenário ainda${gestor?' — adicione uma pessoa abaixo':''}.</td></tr>`}</tbody>
    <tfoot>
      ${foot('Esforço previsto',(k)=>k==='tot'?rpH(c.esforco):(k==='custo'?fmtBRL(c.custo):rpH(rpEsf(c.porMes[k]))),'rp-f-prev','esforco')}
      ${linhaVend}
      ${foot('Saldo (vendidas − previsto)',(k)=>{ const v=k==='tot'?c.econ:(k==='custo'?null:c.vendPorMes[k]-rpEsf(c.porMes[k])); return v==null?'':`<span class="${v<0?'rp-neg':'rp-pos'}">${v<0?'−':'+'}${rpH(Math.abs(v))}</span>`; },'rp-f-saldo','saldoGrade')}
      ${real?foot('Realizado (Clockwork)',(k)=>k==='tot'?rpH(real.h):(k==='custo'?fmtBRL(real.custo):(real.porMes[k].h?rpH(real.porMes[k].h):'—')),'rp-f-real','realGrade'):''}
      ${real?foot('Realizado − previsto até aqui',(k)=>{ if(k==='custo') return `<span class="${real.custo>real.custoPrevAteHoje?'rp-neg':'rp-pos'}">${fmtBRL(real.custo-real.custoPrevAteHoje)}</span>`; const mesAtual=real.ate.slice(0,7); if(k!=='tot'&&k>mesAtual) return '';
        const v=k==='tot'?real.h-real.prevAteHoje:real.porMes[k].h-rpEsf(c.porMes[k])*(k===mesAtual?real.fMesAtual:1); return `<span class="${v>0?'rp-neg':'rp-pos'}" data-tip="${k===mesAtual?'mês corrente: previsto proporcional aos dias úteis já decorridos':''}">${v>0?'+':'−'}${rpH(Math.abs(v))}</span>`; },'rp-f-dif','difAteAqui'):''}
    </tfoot></table></div>
    ${gestor?`<div class="pl-grid" style="margin-top:8px"><div class="campo"><label>Adicionar pessoa</label><select id="rp-add-pessoa"><option value="">— escolha —</option>${pessoas.map(x=>`<option value="${escA(x.a)}">${esc(x.nome)}${alocIds.has(x.a)?' (já no cenário)':''} · ${fmtBRL(rpCustoH(x.a))}/h</option>`).join('')}</select></div>
      <div class="campo"><label>Papel</label><select id="rp-add-papel">${RP_PAPEIS.map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></div>
      <div class="campo"><label>Dedicação</label><div style="display:flex;gap:6px"><input type="number" id="rp-add-h" min="0" step="0.5" placeholder="ex.: 50" style="width:90px"><select id="rp-add-modo" data-tip="% do dia da pessoa (meta diária × dias úteis do período, feriados descontados), horas por dia útil, horas por mês ou um total distribuído pelos dias úteis"><option value="pct">% do dia</option><option value="dia">h por dia útil</option><option value="mes">h por mês</option><option value="total">h no total</option></select></div></div>
      <div class="campo"><label>Período (datas)</label><div style="display:flex;gap:6px;align-items:center"><input type="date" id="rp-add-de" value="${escA(p.inicio)}" min="${escA(p.inicio)}" max="${escA(rpFim(p))}"><span class="muted small">até</span><input type="date" id="rp-add-ate" value="${escA(rpFim(p))}" min="${escA(p.inicio)}" max="${escA(rpFim(p))}"></div></div>
      <div class="campo"><label>&nbsp;</label><button class="btn primario" id="rp-add">＋ Adicionar ao cenário</button></div>
      <div class="campo"><label>&nbsp;</label><span class="muted small">Ex.: Diego 50% de 15/03 a 15/04 e Ana 100% o plano inteiro — a regra fica guardada na pessoa (clique nela para ajustar) e as horas de cada mês saem dos dias úteis, feriados descontados. Vagas 🔮 vêm de Pessoas planejadas, com o custo previsto.</span></div></div>`:''}`;
  // gráficos
  const serie=[{nome:'Horas vendidas',cor:cores.grafite,vals:c.meses.map(m=>({x:m,v:Math.round(c.vendPorMes[m]*10)/10})),tipo:'line',dash:1},
    {nome:'Esforço previsto',cor:cores.cerceta,vals:c.meses.map(m=>({x:m,v:Math.round(rpEsf(c.porMes[m])*10)/10})),tipo:'area'}];
  if(real) serie.push({nome:'Realizado',cor:cores.amarelo,vals:c.meses.map(m=>({x:m,v:Math.round(real.porMes[m].h*10)/10})),tipo:'line'});
  const maxMes=Math.max(1,...c.meses.map(m=>Math.max(c.vendPorMes[m],rpEsf(c.porMes[m]),real?real.porMes[m].h:0)));
  const stack=`<div class="rp-stack">${c.meses.map(m=>{ const M=c.porMes[m]; const tot=rpEsf(M);
    const segs=(c0.aloc||[]).map((al,i)=>{ const h=M.porPessoa[i]||0; if(!h) return ''; return `<i style="height:${(h/maxMes*100).toFixed(1)}%;background:${RP_CORES[i%RP_CORES.length]}" data-tip="${escA(`${c.porPessoa[i].nome} · ${labelMesAbbr(m)} · ${rpH(h)} · ${fmtBRL(h*c.porPessoa[i].ch)}`)}"></i>`; }).join('');
    const realB=real&&real.porMes[m].h?`<b class="rp-realb" style="height:${(real.porMes[m].h/maxMes*100).toFixed(1)}%" data-tip="${escA(`realizado em ${labelMesAbbr(m)}: ${rpH(real.porMes[m].h)}`)}"></b>`:'';
    return `<div class="rp-col"><div class="rp-colw"><div class="rp-colb"><em class="rp-mark" style="bottom:${(c.vendPorMes[m]/maxMes*100).toFixed(1)}%" data-tip="${escA(`vendidas em ${labelMesAbbr(m)}: ${rpH(c.vendPorMes[m])}`)}"></em>${segs}</div>${realB}</div><div class="rp-rot"><b>${esc(labelMesAbbr(m))}</b>${rpH(tot)}</div></div>`; }).join('')}</div>
    <div class="pp-legend" style="margin-top:6px">${c.porPessoa.map(P=>`<span><i style="background:${RP_CORES[P.i%RP_CORES.length]}"></i>${esc(P.nome)} (${rpPapelCurto(P.papel)})</span>`).join('')}<span><i style="background:transparent;border-top:2px dashed var(--grafite)"></i>vendidas no mês</span>${real?'<span><i style="background:var(--amarelo)"></i>realizado</span>':''}</div>`;
  const wfMax=Math.max(1,tipo==='interno'?Math.max(c.orc,c.custo):c.receita); const wf=(rot,v,cor,extra,k)=>`<div class="rp-wf"><div class="rp-wf-l"${rpTipAttr(k)}>${rot}</div><div class="rp-wf-t"><i style="width:${(Math.abs(v)/wfMax*100).toFixed(1)}%;background:${cor}"></i></div><div class="rp-wf-v ${v<0?'rp-neg':''}">${fmtBRL(v)}${extra?` <span class="muted small">${extra}</span>`:''}</div></div>`;
  // 🔁 terceirizado interno: o repasse é custo do PROJETO; embaixo, o que sobra para a área que cede a pessoa e a margem da empresa toda
  const wfTerc=c.terc>0?wf('− Repasse interno (terceirizado)',-c.custoTerc,RP_CORES[2],`${rpH(c.terc)}`,'repasseCasc'):'';
  const wfCons=Math.abs(c.resultadoCedente)>0.005?`<div class="rp-wf-cons muted small" data-rp-ind="resultadoCedente" data-tip="${escA('Repasse pago pelo projeto − o custo/h real das pessoas cedidas. A margem consolidada desconta o custo real (não o repasse): é o que sobra para a Dexterity como um todo.')}">resultado da área que cede <b class="${c.resultadoCedente<0?'rp-neg':'rp-pos'}">${c.resultadoCedente<0?'−':'+'}${fmtBRL(Math.abs(c.resultadoCedente))}</b>${c.mgpCons==null?'':` · margem consolidada <b>${c.mgpCons}%</b>`}</div>`:'';
  const cascata=tipo==='interno'
    ?`${wf('Orçamento de custo',c.orc,cores.grafite,'','orcamento')}${wf('− Custo de execução',-c.custoExec,cores.cerceta,`${rpH(c.exec)}`,'custoExec')}${wf('− Custo de gestão',-c.custoGestao,cores.roxo,`${rpH(c.gestao)}`,'custoGestao')}${wfTerc}${wf('= Saldo do orçamento',c.saldoOrc,c.saldoOrc>=0?cores.musgo:'var(--err)',c.consumoPrev==null?'':`${Math.round(c.consumoPrev*100)}% consumido`,'saldoPrev')}${wfCons}`
    :`${wf(tipo==='fechado'?'Valor do projeto':'Receita',c.receita,cores.grafite,'',tipo==='fechado'?'valorProjeto':'receita')}${wf('− Custo de execução',-c.custoExec,cores.cerceta,`${rpH(c.exec)}`,'custoExec')}${wf('− Custo de gestão',-c.custoGestao,cores.roxo,`${rpH(c.gestao)}`,'custoGestao')}${wfTerc}${wf('= Margem',c.margem,c.margem>=0?cores.musgo:'var(--err)',c.mgp==null?'':`${c.mgp}%`,'margem')}${wfCons}`;
  // ---- bloco do tipo: receita mensal + Odoo (horas) · marcos de faturamento (fechado) · consumo do orçamento (interno) ----
  let tipoHtml='';
  if(tipo==='horas'){
    const mesAtual=hojeSP().slice(0,7); let accP=0, accR=0; const baseFat=rpFatBase(p); const mesReal=real?real.ate.slice(0,7):'';
    // receita realizada do mês CIVIL (nosso ciclo): pelo vendido = receita do mês × fração decorrida (mês fechado = cheio, corrente = pro rata dos dias úteis, futuro = 0); pelas horas apontadas = faturáveis × valor-hora (a regra de sempre)
    const recMes=(m)=>!real?null:baseFat==='vendido'?c.receitaPorMes[m]*(m<mesReal?1:m>mesReal?0:real.fMesAtual):real.porMes[m].hFat*c.vh;
    const fracM=(m)=>m<mesReal?1:m>mesReal?0:real.fMesAtual;   // no vendido o mês corrente é comparado com o previsto PRO RATA (senão o mês em curso sempre pareceria atrasado)
    const rows=c.meses.map(m=>{ const rp=c.receitaPorMes[m]; const rr=recMes(m); accP+=rp; if(rr!=null) accR+=rr; const dif=rr==null?null:rr-(baseFat==='vendido'?rp*fracM(m):rp);
      return `<tr class="${m===mesAtual?'rm-destaque':''}"><td><b>${esc(labelMesAbbr(m))}</b></td><td class="num">${rpH(c.vendPorMes[m])} <span class="muted small">${c.diasUteis[m]}d</span></td><td class="num">${fmtBRL(rp)}</td><td class="num">${real?rpH(real.porMes[m].hFat):'—'}${real&&real.porMes[m].h>real.porMes[m].hFat?` <span class="muted small" data-tip="horas não faturáveis no mês">+${rpH(real.porMes[m].h-real.porMes[m].hFat)} n/f</span>`:''}</td><td class="num">${rr==null?'—':fmtBRL(rr)}</td><td class="num">${dif==null||(m>mesAtual)?'':`<span class="${dif<0?'rp-neg':'rp-pos'}">${dif<0?'−':'+'}${fmtBRL(Math.abs(dif))}</span>`}</td><td class="num muted small">${fmtBRL(accP)}${rr!=null&&m<=mesAtual?` / ${fmtBRL(accR)}`:''}</td></tr>`; }).join('');
    // períodos de faturamento (cliente › contrato › mês civil) × itens da ordem de venda no Odoo — com o realizado CICLO A CICLO (gastas, Δ, faturado, projeção) quando as horas já chegaram
    const fat=real&&real.fat; const per=fat?fat.por:rpPeriodosFat(p,c); const its=rpOdooItens(p,per); const stItens=per.map((P,i)=>rpOdooStatusItem(p,its[i]));
    const totPer=per.reduce((s,P)=>s+P.valor,0); const fatV=per.reduce((s,P,i)=>s+((stItens[i].k==='faturado'||stItens[i].k==='pago')?P.valor:0),0); const pagoV=per.reduce((s,P,i)=>s+(stItens[i].k==='pago'?P.valor:0),0);
    const hojeS=hojeSP(); const temOdoo=!!(p.odoo&&p.odoo.id); const temR=!!fat; const nMan=per.filter(P=>P.man).length;
    // ✎ Horas faturadas do ciclo (gestores digitam; vazio mostra o cálculo no placeholder e = automático; digitado mostra "calc." logo abaixo)
    const nuF=(v)=>String(Math.round((Number(v)||0)*100)/100);
    const celFat=(P)=>gestor
      ? `<input type="number" min="0" step="0.5" class="rp-fat-i${P.man?' rp-man':''}" data-rp-fat="${escA(P.ym)}" value="${P.man?escA(nuF(P.horas)):''}" placeholder="${escA(rpH(P.horasAuto))}" aria-label="Horas faturadas do ciclo ${escA(labelMesAbbr(P.ym))}"
           data-tip="${escA(P.man?`Horas digitadas — apague para voltar ao cálculo (${rpH(P.horasAuto)} = horas vendidas rateadas neste ciclo)`:`Calculado: ${rpH(P.horasAuto)} (horas vendidas rateadas neste ciclo pelos dias úteis). Digite para substituir só este ciclo`)}">${P.man?`<span class="rp-vend-calc">calc. ${rpH(P.horasAuto)}</span>`:''}`
      : `${rpH(P.horas)}${P.man?` <span class="pc-man-selo" data-tip="${escA(`Ajustado à mão — o cálculo dava ${rpH(P.horasAuto)}`)}">✎</span>`:''}`;
    const extraTd=(P)=>{ if(!temR) return ''; const ini=P.fr>0||P.gastas>0; const sub=(h)=>`<span class="rp-vend-calc">${h}</span>`;
      const proj=(P.proj!=null&&P.fr<1)?`${rpH(P.proj)}${sub(`<span class="${P.projDelta>=0?'rp-pos':'rp-neg'}">${P.projDelta>=0?'sobra':'falta'} ${rpH(Math.abs(P.projDelta))}</span>`)}`:(P.fr>=1?'<span class="muted small">fechado</span>':'—');
      return `<td class="num">${P.gastas>0?rpH(P.gastas):(P.fr>0?'0h':'—')}</td><td class="num">${ini?`${rpDeltaHTML(P.delta,'h')}${sub(rpDeltaHTML(P.deltaR,'r'))}`:'—'}</td><td class="num">${P.fr>0||P.valorAte>0?fmtBRL(P.valorAte):'—'}</td><td class="num">${P.vhEf==null?'—':fmtBRL(P.vhEf)}</td><td class="num">${P.fr>0?`${Math.round(P.pctCiclo)}% × ${P.pctConsumo==null?'—':Math.round(P.pctConsumo)+'%'}`:'—'}</td><td class="num">${proj}</td>`; };
    const rowsP=per.map((P,i)=>{ const st=stItens[i]; const cls=st.k==='pago'||st.k==='faturado'?'ok':st.k==='parcial'?'aten':st.k==='fora'?'crit':'na'; const atrasada=temOdoo&&P.nota<hojeS&&st.k==='na';
      return `<tr class="rp-per rp-per-${st.k} ${P.iniPlano<=hojeS&&hojeS<=P.fimPlano?'rm-destaque':''}" data-rp-per="${escA(P.ym)}"><td><b>${esc(labelMesAbbr(P.ym))}</b>${P.ajustado?' <span class="muted small" data-tip="datas ajustadas no contrato para este mês">✎</span>':''}${P.encerrado?' <span class="ct-sem crit" data-tip="Este ciclo começa depois do fim do contrato: não entra no faturado até aqui">após o contrato</span>':''}</td><td>${dataBR(P.iniPlano)} → ${dataBR(P.fimPlano)}${P.recortado?' <span class="muted small" data-tip="período do ciclo recortado pelo prazo do plano">◧</span>':''}</td><td>${dataBR(P.fim)}</td><td>${dataBR(P.nota)}${atrasada?' <span class="rp-neg" data-tip="a data da nota já passou e o item ainda não foi faturado no Odoo">⚠</span>':''}</td><td class="num">${P.du}</td><td class="num rp-fat-c">${celFat(P)}</td><td class="num"><b>${fmtBRL(P.valor)}</b></td>${extraTd(P)}<td><span class="ct-sem ${cls}">${esc(st.rot)}</span></td></tr>`; }).join('');
    const cicloDim=ciclo.fonte==='cliente'?`${esc(rpCicloTxt(p))} · cada ciclo leva o nome do mês em que termina · nosso ciclo é o mês civil`
      :ciclo.fonte==='contrato'?`contrato ${esc(ct.consultoria||'')} · fecha dia ${ct.fatFecha||31}${ct.fatDia?' · nota dia '+ct.fatDia:''}${ct.conta?' · conta '+esc(ct.conta):''} · nosso ciclo é o mês civil`
      :'mês civil (o nosso ciclo) — cadastre o ciclo do cliente em 📑 Contratos › 🏢 Clientes ou ligue um 🤝 contrato de parceria para usar o fechamento do cliente';
    const avisoOdooCiclo=rpOdooCicloMudou(p,per)?`<div class="aviso rp-odoo-ciclo">⚠ Os <b>períodos de faturamento mudaram</b> desde que a ordem <b>${esc(p.odoo.name||('#'+p.odoo.id))}</b> foi criada (hoje: ${esc(rpCicloTxt(p))}). A ordem não se recria sozinha — ${gestor?'use <b>esquecer vínculo</b> e crie outra com os períodos de hoje, ou ajuste os itens no Odoo':'peça a um gestor para esquecer o vínculo e criar outra, ou ajustar os itens no Odoo'}.</div>`:'';
    const sumGas=temR?per.reduce((x,P)=>x+P.gastas,0):0; const sumDel=temR?per.reduce((x,P)=>x+P.delta,0):0; const sumHor=per.reduce((x,P)=>x+P.horas,0); const sumAuto=per.reduce((x,P)=>x+P.horasAuto,0);
    const extraTh=temR?`${rpTh('gastas','Gastas','num')}${rpTh('deltaCiclo','Δ (ganho)','num')}${rpTh('fatAte','Faturado até aqui','num')}${rpTh('vhEfCiclo','R$/h efetivo','num')}${rpTh('pctCiclo','% ciclo × consumo','num')}${rpTh('projCiclo','Projeção no fim','num')}`:'';
    const extraTf=temR?`<td class="num"><b>${rpH(sumGas)}</b></td><td class="num">${rpDeltaHTML(sumDel,'h')}<span class="rp-vend-calc">${rpDeltaHTML(sumDel*c.vh,'r')}</span></td><td class="num"><b>${fmtBRL(fat.fatAte)}</b></td><td class="num">${sumGas>0?fmtBRL(fat.fatAte/sumGas):'—'}</td><td></td><td></td>`:'';
    const perHtml=`<div class="mp-h3" style="margin-top:12px">🧾 Períodos de faturamento previstos <span class="mp-dim">${cicloDim}</span></div>
      <div class="scroll-x"><table class="mp-tab-mini rp-per-tab"><thead><tr>${rpTh('ciclo',ciclo.fonte==='mes'?'Mês':'Ciclo')}<th>Período</th>${rpTh('fechamento','Fechamento')}${rpTh('nota','Nota')}${rpTh('diasUteis','Dias úteis','num')}${rpTh('horasFat','Horas faturadas'+(gestor?' ✎':''),'num')}${rpTh('valorPer','Valor','num')}${extraTh}${rpTh('odooCol','Odoo')}</tr></thead><tbody>${rowsP}</tbody>
        <tfoot><tr><td colspan="5"><b>Total</b> <span class="muted small">${per.length} período(s)</span></td><td class="num"><b>${rpH(sumHor)}</b>${nMan?`<span class="rp-vend-calc">calc. ${rpH(sumAuto)}</span>`:''}${gestor&&nMan?` <button class="btn rt-step" data-rp-fat-limpar="1" data-tip="Volta as horas faturadas de todos os ciclos ao cálculo (horas vendidas rateadas)">↺</button>`:''}</td><td class="num"><b>${fmtBRL(totPer)}</b></td>${extraTf}<td>${temOdoo?`<span class="muted small">faturado ${fmtBRL(fatV)} · pago ${fmtBRL(pagoV)} · a faturar ${fmtBRL(Math.max(0,totPer-fatV))}</span>`:''}</td></tr></tfoot></table></div>${avisoOdooCiclo}`;
    const sy=p.odoo&&p.odoo.sync; const syncErro=estado.rentab.syncErro&&estado.rentab.syncErro[p.id]; const syncB=estado.rentab.syncB&&estado.rentab.syncB[p.id];
    const od=temOdoo?`<div class="aviso ok rp-odoo">🧾 Ordem de venda no Odoo: <a href="${escA(p.odoo.url||'#')}" target="_blank" rel="noopener"><b>${esc(p.odoo.name||('#'+p.odoo.id))}</b> ↗</a> criada em ${dataBR((p.odoo.em||'').slice(0,10))}${p.odoo.por?` por ${esc(p.odoo.por)}`:''} · ${fmtBRL(p.odoo.total||0)} em ${p.odoo.linhas||0} item(ns)${sy?` · <b>${esc(RP_ODOO_ST[sy.state]||sy.state||'')}</b> · ${(sy.faturas||[]).length} fatura(s) · lido ${esc(pcQuando(sy.em))}`:''}${syncErro?` · <span class="rp-neg">⚠ ${esc(syncErro)}</span>`:''}
        <button class="btn rt-step" data-rp-odoo-sync="1" ${syncB?'disabled':''}>${syncB?'⏳ Lendo o Odoo…':'↻ Sincronizar com o Odoo'}</button>${gestor?' <button class="btn rt-step" data-rp-odoo-limpar="1" data-tip="Esquece o vínculo para poder criar outra ordem">esquecer vínculo</button>':''}
        <div class="muted small">Quando um item é faturado no Odoo, o período correspondente passa a <b>faturado</b> (e <b>pago</b> quando a fatura é liquidada) e o histórico do plano registra. A leitura acontece ao abrir o plano (a cada 10 min) ou pelo ↻.</div>
        ${sy&&(sy.faturas||[]).length?`<div class="small rp-fats">${sy.faturas.map(f=>{ const paga=f.pagamento==='paid'||f.pagamento==='in_payment'; return `<span class="ct-sem ${paga?'ok':'aten'}" data-tip="${escA(`${f.estado==='posted'?'lançada':f.estado} · vence ${f.vencimento?dataBR(f.vencimento):'—'} · em aberto ${fmtBRL(f.aberto)}`)}">${esc(f.nome)} · ${f.data?dataBR(f.data):'—'} · ${fmtBRL(f.total)} · ${f.pagamento==='paid'?'paga':f.pagamento==='in_payment'?'em pagamento':f.pagamento==='partial'?'parcial':'em aberto'}</span>`; }).join(' ')}</div>`:''}</div>`
      :(ct&&typeof pcOdoo==='function'&&pcOdoo(ct))?`<div class="aviso ok rp-odoo">🧾 A ordem de venda deste contrato é gerida no 🤝 contrato de parceria: <a href="${escA(pcOdoo(ct).url||'#')}" target="_blank" rel="noopener noreferrer"><b>${esc(pcOdoo(ct).name||('#'+pcOdoo(ct).id))}</b> ↗</a>${pcOdoo(ct).sync?` · ${esc(RP_ODOO_ST[pcOdoo(ct).sync.state]||pcOdoo(ct).sync.state||'')}`:''} <button class="btn rt-step" data-rp-ct-fat="${escA(ct.id)}">🤝 Abrir os faturamentos do contrato</button>
        <div class="muted small">Desde 2026-09-20 o contrato é o dono da ordem: um item por período de faturamento + um por hora extra, com o rateio por objeto de resultado e a sincronização (↻) em 📑 Contratos › 🤝 Parceiros › 🧾 Faturamentos.</div></div>`
      :gestor?`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><button class="btn primario" data-rp-odoo="1" ${c.receita>0?'':'disabled'} data-tip="Cria no Odoo (Vendas) uma COTAÇÃO em rascunho com um item por período de faturamento: horas previstas × valor da hora. Nada é confirmado automaticamente.">🧾 Criar ordem de venda no Odoo — um item por período</button><span class="muted small">${per.length} item(ns) · total ${fmtBRL(totPer)} · cliente <b>${esc(p.cliente||(ct?ct.consultoria:'')||'(informe o cliente)')}</b>${ct?' · <b>dica:</b> crie a ordem pelo 🤝 contrato (🧾 Faturamentos) para ter horas extras e objetos de resultado':''}</span></div><div id="rp-odoo-fb" class="ap-fb" hidden></div>`
      :'';
    tipoHtml=`<section class="rm-bloco"><h3 class="mp-h3">🗓 Nosso ciclo (mês civil) — 💵 Precisão de receita: prevista × faturada por mês <span class="mp-dim">nosso ciclo: o mês civil · horas por dia útil × dias úteis × valor da hora${rpFatBase(p)==='vendido'?' · faturado = valor vendido do ciclo':' · faturado = horas faturáveis apontadas'}</span></h3>
      <div class="scroll-x"><table class="mp-tab-mini rp-rec"><thead><tr><th>Mês</th>${rpTh('vendidas','Horas vendidas','num')}${rpTh('recPrev','Receita prevista','num')}${rpTh('hFatReal','Horas faturáveis realizadas','num')}${rpTh('recMesReal','Receita realizada','num')}${rpTh('difReceita','Diferença','num')}${rpTh('acumulado','Acumulado (prev. / real.)','num')}</tr></thead>
        <tbody>${rows}</tbody><tfoot><tr><td><b>Total</b></td><td class="num"><b>${rpH(c.vend)}</b></td><td class="num"><b>${fmtBRL(c.receita)}</b></td><td class="num">${real?rpH(real.hFat):'—'}</td><td class="num">${real?fmtBRL(real.receitaReal):'—'}${real&&Math.abs(accR-real.receitaReal)>0.5?`<span class="rp-vend-calc" data-tip="${escA('Os ciclos do cliente cortam as horas de outro jeito que o mês civil (e podem ter horas digitadas): o total acima é o dos ciclos; a soma dos meses civis é '+fmtBRL(accR)+'.')}">meses civis: ${fmtBRL(accR)}</span>`:''}</td><td class="num">${real?`<span class="${real.receitaReal<real.receitaAteHoje?'rp-neg':'rp-pos'}" data-tip="realizada − prevista até hoje (pro rata)">${real.receitaReal<real.receitaAteHoje?'−':'+'}${fmtBRL(Math.abs(real.receitaReal-real.receitaAteHoje))}</span>`:''}</td><td></td></tr></tfoot></table></div>
      ${perHtml}
      ${od}
      ${ctExpl('a <b>receita prevista</b> de cada mês é a carga por dia útil × os dias úteis do mês × o valor da hora; a <b>realizada</b> segue a base do faturamento do plano: no <b>valor vendido</b> (padrão do escopo aberto) o cliente paga o valor cheio — mês fechado conta inteiro, o mês corrente conta proporcional aos dias úteis e o futuro conta zero, <b>gaste a equipe mais ou menos horas</b> (a diferença é ganho ou perda, veja ⚖️ Vendido × gasto); nas <b>horas apontadas</b> são as horas <b>faturáveis</b> apontadas no projeto (Clockwork) × o valor da hora — horas não faturáveis (reunião interna, ADM…) aparecem como n/f e não geram receita. Os <b>períodos de faturamento</b> seguem o ciclo do <b>cliente</b> cadastrado em 📑 Contratos › 🏢 Clientes (ex.: NTT fecha dia 25, e o ciclo leva o nome do mês em que termina), o fechamento do 🤝 contrato de parceria ("até o dia 25": de 26 a 25, nota no dia combinado) ou o mês civil — nessa ordem. O <b>nosso ciclo</b> (a tabela mensal acima, o planner e as horas vendidas) é sempre o mês civil. A <b>ordem de venda no Odoo</b> nasce com <b>um item por período</b> (horas previstas × valor da hora) e a sincronização traz de volta o que foi faturado e pago.')}</section>`;
  } else if(tipo==='fechado'){
    const M=c.marcos; const ficha=p.projeto&&estado.projetos&&estado.projetos.fichas&&estado.projetos.fichas[p.projeto]; const epicos=(ficha&&ficha.epicos)||[];
    const rows=M.lista.map(m=>{ const ep=epicos.find(e=>e.k===m.epico);
      return `<tr class="${m.fat?'rp-m-fat':(m.atrasado?'rp-m-atr':'')}" data-rp-marco="${escA(m.id)}">
        <td>${gestor?`<input type="text" data-rp-marco-f="${escA(m.id)}|nome" value="${escA(m.nome||'')}" placeholder="ex.: Go-live" style="min-width:150px">`:esc(m.nome||'')}</td>
        <td class="num">${gestor?`<input type="date" data-rp-marco-f="${escA(m.id)}|data" value="${escA(m.data||'')}">`:(m.data?dataBR(m.data):'—')}${m.atrasado?' <span class="rp-neg" data-tip="Marco vencido e ainda não faturado">⚠</span>':''}</td>
        <td class="num">${gestor?`<input type="number" data-rp-marco-f="${escA(m.id)}|pct" min="0" max="100" step="0.5" value="${m.pct}" style="width:70px">`:m.pct+'%'}</td>
        <td class="num"><b>${fmtBRL(m.valor)}</b></td><td class="num muted small">${fmtBRL(m.acum)}</td>
        <td>${gestor?`<select data-rp-marco-f="${escA(m.id)}|epico"><option value="">— nenhum —</option>${epicos.map(e=>`<option value="${escA(e.k)}" ${e.k===m.epico?'selected':''}>${esc(e.k)} · ${esc((e.resumo||'').slice(0,40))}</option>`).join('')}${m.epico&&!ep?`<option value="${escA(m.epico)}" selected>${esc(m.epico)}</option>`:''}</select>`:(m.epico?`<b>${esc(m.epico)}</b>`:'<span class="muted">—</span>')}${ep?`<div class="muted small">${esc(ep.status||'')} · ${Math.round(ep.pct||0)}% dos itens${ep.fim?` · limite ${dataBR(ep.fim)}`:''}</div>`:''}</td>
        <td>${m.fat?`<span class="ct-sem ok">faturado${m.faturadoEm?' '+dataBR(m.faturadoEm):''}</span>`:(m.atrasado?'<span class="ct-sem crit">vencido</span>':'<span class="ct-sem na">previsto</span>')}</td>
        <td>${gestor?`<button class="btn rt-step" data-rp-marco-fat="${escA(m.id)}">${m.fat?'↩ desfazer':'✓ faturado'}</button> <button class="btn rt-step" data-rp-marco-rm="${escA(m.id)}" data-tip="Tirar este marco">✕</button>`:''}</td></tr>`; }).join('');
    const add=gestor?`<div class="pl-grid" style="margin-top:8px"><div class="campo"><label>Novo marco</label><input type="text" id="rp-marco-nome" placeholder="ex.: Aceite da fase Explore" style="min-width:200px"></div>
      <div class="campo"><label>Data</label><input type="date" id="rp-marco-data"></div>
      <div class="campo"><label>% do valor</label><input type="number" id="rp-marco-pct" min="0" max="100" step="0.5" placeholder="${Math.max(0,100-M.pctTot)}" style="width:80px"></div>
      <div class="campo"><label>Épico (opcional)</label><select id="rp-marco-epico"><option value="">— nenhum —</option>${epicos.map(e=>`<option value="${escA(e.k)}">${esc(e.k)} · ${esc((e.resumo||'').slice(0,40))}${e.fim?` · ${dataBR(e.fim)}`:''}</option>`).join('')}</select></div>
      <div class="campo"><label>&nbsp;</label><button class="btn primario" id="rp-marco-add">＋ Adicionar marco</button></div>
      ${epicos.length?`<div class="campo"><label>&nbsp;</label><button class="btn" id="rp-marco-epicos" data-tip="Cria um marco por épico do projeto, com a Data limite do épico e o valor dividido igualmente">⚡ Um marco por épico (${epicos.length})</button></div>`:''}</div>`:'';
    // curva: faturamento acumulado × custo acumulado (previsto e realizado)
    let fa=0, ca=0, ra=0; const serieF=[{nome:'Faturamento previsto (acum.)',cor:cores.grafite,vals:c.meses.map(m=>{ fa+=c.receitaPorMes[m]; return {x:m,v:Math.round(fa)}; }),tipo:'line'},
      {nome:'Custo previsto (acum.)',cor:cores.cerceta,vals:c.meses.map(m=>{ ca+=c.porMes[m].custo; return {x:m,v:Math.round(ca)}; }),tipo:'area'}];
    if(real) serieF.push({nome:'Custo realizado (acum.)',cor:cores.amarelo,vals:c.meses.filter(m=>m<=real.ate.slice(0,7)).map(m=>{ ra+=real.porMes[m].custo; return {x:m,v:Math.round(ra)}; }),tipo:'line'});
    tipoHtml=`<section class="rm-bloco"><h3 class="mp-h3">🧾 Marcos de faturamento <span class="mp-dim">${M.lista.length} marco(s) · ${M.pctTot}% do valor · faturado ${fmtBRL(M.faturado)} · a faturar ${fmtBRL(M.aFaturar)}</span></h3>
      ${M.pctTot&&M.pctTot!==100?`<div class="aviso">⚠ Os marcos somam <b>${M.pctTot}%</b> do valor do projeto — ajuste os percentuais para fechar em 100%.</div>`:''}
      <div class="scroll-x"><table class="mp-tab-mini rp-marcos"><thead><tr><th>Marco</th><th class="num">Data</th><th class="num">%</th><th class="num">Valor</th><th class="num">Acumulado</th><th>Épico do Jira</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows||`<tr><td colspan="8" class="mp-dim">Nenhum marco ainda${gestor?' — cadastre abaixo (ou gere um por épico).':'.'}</td></tr>`}</tbody></table></div>${add}
      <div class="rm-2col" style="margin-top:12px"><div><div class="mp-h3">Faturamento × custo (acumulado)</div>${tsChart(serieF,{fmt:v=>fmtBRL(v),xlabel:x=>labelMesAbbr(x),h:190})}</div>
        <div><div class="mp-h3">Como ler</div><div class="muted small">A linha do <b>faturamento</b> sobe a cada marco; a área do <b>custo previsto</b> sobe todo mês com a alocação. Quando o custo acumulado passa o faturamento acumulado, o projeto está <b>financiando o cliente</b> — antecipe um marco ou renegocie. Marcos ligados a um <b>épico</b> mostram o andamento dele (% dos itens) e a data limite, direto do Jira.</div></div></div>
      ${ctExpl('<b>Marcos de faturamento</b> = quando e quanto do valor do projeto é faturado (ex.: 30% no kick-off, 40% no aceite do Realize, 30% no go-live). Marque <b>✓ faturado</b> quando emitir a nota — o KPI "Faturado × a faturar" e a rentabilidade real usam isso. O <b>valor-hora efetivo</b> é o valor do projeto ÷ horas vendidas: compare com a sua hora de tabela.')}</section>`;
  } else {
    let ca=0, ra=0; const serieO=[{nome:'Orçamento',cor:cores.grafite,vals:c.meses.map(m=>({x:m,v:Math.round(c.orc)})),tipo:'line',dash:1},
      {nome:'Custo previsto (acum.)',cor:cores.cerceta,vals:c.meses.map(m=>{ ca+=c.porMes[m].custo; return {x:m,v:Math.round(ca)}; }),tipo:'area'}];
    if(real) serieO.push({nome:'Custo realizado (acum.)',cor:cores.amarelo,vals:c.meses.filter(m=>m<=real.ate.slice(0,7)).map(m=>{ ra+=real.porMes[m].custo; return {x:m,v:Math.round(ra)}; }),tipo:'line'});
    let acc=0, accR=0; const mesAtual=hojeSP().slice(0,7);
    const rows=c.meses.map(m=>{ acc+=c.porMes[m].custo; const rr=real&&m<=mesAtual?real.porMes[m].custo:null; if(rr!=null) accR+=rr;
      return `<tr class="${m===mesAtual?'rm-destaque':''}"><td><b>${esc(labelMesAbbr(m))}</b></td><td class="num">${rpH(rpEsf(c.porMes[m]))}</td><td class="num">${fmtBRL(c.porMes[m].custo)}</td><td class="num">${fmtBRL(acc)}</td><td class="num">${c.orc?`<span class="${acc>c.orc?'rp-neg':''}">${Math.round(acc/c.orc*100)}%</span>`:'—'}</td><td class="num">${rr==null?'—':fmtBRL(rr)}</td><td class="num">${rr==null?'':`${fmtBRL(accR)} <span class="muted small">${c.orc?Math.round(accR/c.orc*100)+'%':''}</span>`}</td></tr>`; }).join('');
    tipoHtml=`<section class="rm-bloco"><h3 class="mp-h3">🧯 Consumo do orçamento <span class="mp-dim">a alocação da equipe consome o custo global orçado</span></h3>
      <div class="rm-2col"><div>${tsChart(serieO,{fmt:v=>fmtBRL(v),xlabel:x=>labelMesAbbr(x),h:190})}</div>
        <div class="scroll-x"><table class="mp-tab-mini"><thead><tr><th>Mês</th><th class="num">Horas</th><th class="num">Custo previsto</th><th class="num">Acumulado</th><th class="num">% do orçamento</th><th class="num">Realizado</th><th class="num">Acum. realizado</th></tr></thead><tbody>${rows}</tbody></table></div></div>
      ${ctExpl('o <b>orçamento</b> é o custo global que você aceita investir neste projeto interno. A alocação (pessoa × mês, em horas por dia útil, por mês ou no total) vira <b>custo previsto</b> = horas × custo/h de cada pessoa; o <b>realizado</b> vem das horas apontadas no projeto. Se a curva do realizado sobe mais rápido que a do previsto, o orçamento acaba antes do prazo — a projeção no ritmo atual diz quando.')}</section>`;
  }
  // realizado
  let realHtml='';
  if(p.projeto){
    if(!chaveReal) realHtml='<div class="muted small">O projeto ainda não começou — o realizado aparece a partir da data de início.</div>';
    else if(estado.rentab.tempoErro[chaveReal]) realHtml=`<div class="aviso">⚠ ${esc(estado.rentab.tempoErro[chaveReal])} <button class="btn" data-rp-real-retry="${escA(chaveReal)}">Tentar de novo</button></div>`;
    else if(!real) realHtml='<div class="muted small">⏳ Lendo as horas apontadas no projeto…</div>';
    else { const ef=real.eficReal; const custoFinal=real.projCusto; const vgPes=(()=>{ try{ return (rpVgCalc(p,c,real)||{pessoas:[]}).pessoas; }catch(e){ return []; } })(); const mgAte=real.receitaBase>0?rpPct(real.margemAteHoje,real.receitaBase):null;
      const mgPlano=rpPct(c.receita-real.custoFinalPlano,c.receita); const mgRitmo=custoFinal==null?null:rpPct(c.receita-custoFinal,c.receita);
      const semClasse=(m)=>m==null?'':(m>=c.meta?'good':(m>=c.meta/2?'warn':'bad'));
      const rentab=tipo==='interno'
        ?`<div class="mp-h3" style="margin-top:10px">🧯 Orçamento × realizado</div><div class="vg-hero rm-hero4">
        ${rpKpi(fmtBRL(real.custo),'Custo realizado',real.custo<=real.custoPrevAteHoje?'good':'warn',`previsto até aqui ${fmtBRL(real.custoPrevAteHoje)} · ${real.custo<=real.custoPrevAteHoje?'abaixo':'acima'} do plano`)}
        ${rpKpi(real.consumoReal==null?'—':`${Math.round(real.consumoReal*100)}%`,'Orçamento consumido',real.consumoReal==null?'':(real.consumoReal<=real.fracao+0.05?'good':(real.consumoReal<=1?'warn':'bad')),real.consumoReal==null?'sem orçamento':`${Math.round(real.fracao*100)}% do prazo decorrido · saldo ${fmtBRL(c.orc-real.custo)}`)}
        ${rpKpi(fmtBRL(real.custoFinalPlano),'Custo final (real + restante do cenário)',c.orc?(real.custoFinalPlano<=c.orc?'good':'bad'):'',c.orc?(real.custoFinalPlano<=c.orc?`sobra ${fmtBRL(c.orc-real.custoFinalPlano)}`:`estoura ${fmtBRL(real.custoFinalPlano-c.orc)}`):'sem orçamento')}
        ${rpKpi(custoFinal==null?'—':fmtBRL(custoFinal),'Custo final (no ritmo atual)',custoFinal==null||!c.orc?'':(custoFinal<=c.orc?'good':'bad'),custoFinal==null?'ainda cedo para projetar':(real.orcAcabaEm?`orçamento acaba em ${dataBR(real.orcAcabaEm)}`:(c.orc&&custoFinal<=c.orc?'cabe no orçamento':'sem orçamento')))}</div>`
        :`<div class="mp-h3" style="margin-top:10px">💰 Rentabilidade real</div><div class="vg-hero rm-hero4">
        ${rpKpi(fmtBRL(real.custo),'Custo realizado',real.custo<=real.custoPrevAteHoje?'good':'warn',`previsto até aqui ${fmtBRL(real.custoPrevAteHoje)} · ${real.custo<=real.custoPrevAteHoje?'abaixo':'acima'} do plano${real.tercH>0?` · inclui repasse ${fmtBRL(real.tercCusto)} (custo real da empresa ${fmtBRL(real.custoCons)})`:''}`)}
        ${tipo==='fechado'?rpKpi(fmtBRL(real.receitaReal),'Faturado até aqui',c.marcos.vencidos.length?'bad':'',`${c.marcos.lista.filter(m=>m.fat).length} de ${c.marcos.lista.length} marco(s) · reconhecido pro rata ${fmtBRL(real.receitaAteHoje)}`)
          :(rpFatBase(p)==='vendido'
          ?rpKpi(fmtBRL(real.receitaReal),'Receita realizada',real.receitaReal>=real.receitaAteHoje*0.995?'good':'warn',`valor vendido dos ciclos: ${rpH(real.fat.horasAte)} × ${fmtBRL(c.vh)} · prevista até aqui ${fmtBRL(real.receitaAteHoje)}${real.h>real.hFat?` · ${rpH(real.h-real.hFat)} n/f não mudam o faturado`:''}`)
          :rpKpi(fmtBRL(real.receitaReal),'Receita realizada',real.receitaReal>=real.receitaAteHoje?'good':'warn',`${rpH(real.hFat)} faturáveis × ${fmtBRL(c.vh)} · prevista até aqui ${fmtBRL(real.receitaAteHoje)}`))}
        ${rpKpi(mgAte==null?'—':`${mgAte}%`,'Margem real até aqui',semClasse(mgAte),mgAte==null?'sem receita':`${fmtBRL(real.margemAteHoje)} sobre ${fmtBRL(real.receitaBase)} ${tipo==='fechado'?'reconhecidos pro rata':'de receita realizada'} · prevista ${c.mgp==null?'—':c.mgp+'%'}`)}
        ${rpKpi(mgPlano==null?'—':`${mgPlano}%`,'Margem projetada (real + restante do cenário)',semClasse(mgPlano),`custo final ${fmtBRL(real.custoFinalPlano)} · restante previsto ${fmtBRL(real.custoRestante)}${mgRitmo==null?'':` · no ritmo atual ${mgRitmo}%`}`)}</div>`;
      realHtml=`<div class="vg-hero rm-hero4">
        ${rpKpi(rpH(real.h),'Horas realizadas até '+dataBR(real.ate),'',`${real.tickets} ticket(s)${tipo==='interno'?'':' · vendidas até aqui '+rpH(real.vendAteHoje)}`)}
        ${tipo==='interno'?rpKpi(fmtBRL(real.ritmoDia),'Custo por dia útil','',`ritmo até aqui · ${rpDiasUteis(p.inicio,real.ate)} dia(s) útil(eis)`):rpKpi(ef==null?'—':Math.round(ef*100)+'%','Eficiência real',ef==null?'':(ef<=0.8?'good':(ef<=1?'warn':'bad')),ef==null?'—':`realizado ÷ vendidas pro rata · ${real.econReal>=0?'economizou':'estourou'} ${rpH(Math.abs(real.econReal))}`)}
        ${rpKpi(rpH(real.prevAteHoje),'Previsto até aqui (cenário)',real.h<=real.prevAteHoje?'good':'warn',real.h<=real.prevAteHoje?`${rpH(real.prevAteHoje-real.h)} abaixo do plano`:`${rpH(real.h-real.prevAteHoje)} acima do plano`)}
        ${rpKpi(`${Math.round(real.fracao*100)}%`,'Prazo decorrido','',`${rpDiasUteis(p.inicio,real.ate)} de ${c.diasUteisTotal} dia(s) útil(eis)`)}</div>
      ${rentab}
        ${real.pessoas.length?`<div class="scroll-x"><table class="mp-tab-mini"><thead><tr><th>Quem trabalhou</th>${rpTh('horasPessoa','Horas realizadas','num')}${rpTh('planPessoa','Planejado (cenário)','num')}${rpTh('difPessoa','Diferença','num')}${rpTh('custoH','Custo/h','num')}<th class="num">Custo realizado</th>${rpTh('pctHoras','% das horas','num')}${rpTh('vgPessoa','Δ até aqui','num')}</tr></thead><tbody>${real.pessoas.map(x=>{ const pl=c.porPessoa.filter(P=>P.a===x.a).reduce((s,P)=>s+P.h,0); const dif=x.h-pl;
          return `<tr><td>${esc(x.nome)}${pl?'':' <span class="muted small">(fora do cenário)</span>'}</td><td class="num">${rpH(x.h)}</td><td class="num">${pl?rpH(pl):'—'}</td><td class="num"><span class="${dif>0?'rp-neg':'rp-pos'}">${dif>0?'+':'−'}${rpH(Math.abs(dif))}</span></td><td class="num">${fmtBRL(x.ch)}${x.terc&&x.ch!==rpCustoH(x.a)?` <span class="ct-sem na" data-tip="${escA(`Valor-hora de repasse do terceirizado interno — o custo/h real de ${x.nome} é ${fmtBRL(rpCustoH(x.a))}`)}">repasse</span>`:''}</td><td class="num">${fmtBRL(x.custo)}</td><td class="num">${rpPct(x.h,real.h)}%</td><td class="num">${(()=>{ const pv=vgPes.find(v=>v.a===x.a); return pv?`${rpDeltaHTML(pv.deltaR,'r')}<span class="rp-vend-calc">${rpDeltaHTML(pv.delta,'h')}</span>`:'—'; })()}</td></tr>`; }).join('')}</tbody></table></div>`:''}`; }
  } else realHtml=`<div class="aviso">⚠ Este plano não tem <b>projeto do Jira</b> — escolha o projeto em ✏️ Dados do projeto: é ele que traz as horas realizadas para comparar com o planejado e medir a rentabilidade real.</div>`;
  // comparação de cenários
  let comp='';
  if((p.cenarios||[]).length>1){
    const rows=(p.cenarios||[]).map(x=>{ const k=rpCalc(p,x); return `<tr class="${x.id===c0.id?'rm-destaque':''}"><td><b>${esc(x.nome)}</b>${x.id===c0.id?' <span class="muted small">(ativo)</span>':''}</td><td class="num">${rpH(k.esforco)}</td><td class="num">${k.efic==null?'—':Math.round(k.efic*100)+'%'}</td><td class="num">${fmtBRL(k.custo)}</td><td class="num">${fmtBRL(k.margem)}</td><td class="num">${k.mgp==null?'—':k.mgp+'%'} ${rpSemMargem(k.mgp,k.meta)}</td><td class="num">${k.recH==null?'—':fmtBRL(k.recH)}</td><td class="num">${k.folgaH==null?'—':rpH(k.folgaH)}</td></tr>`; }).join('');
    comp=`<section class="rm-bloco"><h3 class="mp-h3">🧪 Comparação de cenários</h3><div class="scroll-x"><table class="mp-tab-mini"><thead><tr><th>Cenário</th><th class="num">Esforço</th><th class="num">Eficiência</th><th class="num">Custo</th><th class="num">Margem</th><th class="num">Margem %</th><th class="num">Receita/h</th><th class="num">Folga</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
  }
  const avisos=[];
  if(!p.projeto) avisos.push('⚠ Este plano não tem <b>projeto do Jira</b> — a base do plano é o projeto: escolha-o em ✏️ Dados do projeto para o realizado entrar na comparação.');
  if(tipo==='horas'&&!c.vend) avisos.push('⚠ Informe a <b>carga de trabalho vendida</b> (horas por dia útil ou total) em ✏️ Dados do projeto — sem ela não há receita nem eficiência.');
  if(tipo==='horas'&&c.vend&&!c.vh) avisos.push('⚠ Informe o <b>valor da hora vendida</b> — sem ele a receita e a margem ficam em zero.');
  if(tipo==='fechado'&&!c.valorProj) avisos.push('⚠ Informe o <b>valor do projeto</b> em ✏️ Dados do projeto — é a receita do escopo fechado.');
  if(tipo==='fechado'&&c.valorProj&&!c.marcos.lista.length) avisos.push('💡 Cadastre os <b>marcos de faturamento</b> (data e % do valor) para ver quando a receita entra — dá para gerar um marco por épico do Jira.');
  if(tipo==='interno'&&!c.orc) avisos.push('⚠ Informe o <b>orçamento de custo</b> em ✏️ Dados do projeto — é ele que a alocação consome.');
  if(c.semCusto) avisos.push(`⚠ <b>${c.semCusto} pessoa(s) sem custo/h</b> neste cenário — o custo fica menor do que é. Cadastre o custo/h na 🏦 Controladoria (⚙️) ou o custo previsto da vaga em Pessoas planejadas.`);
  const vendOrf=rpVendManOrfaos(p);
  if(vendOrf.length) avisos.push(`✎ Há <b>horas vendidas digitadas</b> para ${vendOrf.map(ym=>`<b>${esc(labelMesAbbr(ym))}</b>`).join(' · ')}, fora do prazo atual do plano (${dataBR(p.inicio)} → ${dataBR(rpFim(p))}). Elas voltam a valer se o prazo cobrir esses meses de novo.${gestor?' <button class="btn rt-step" data-rp-vend-orf="1">🗑 descartar</button>':''}`);
  // 🗂 o projeto é um PROJETO de um contrato de parceria (pedido de 2026-10-05): as horas FATURADAS (alocação + apuração)
  // moram no contrato; aqui elas viram as horas vendidas, e o custo continua sendo o esforço real da equipe no Jira.
  const frc=(tipo==='horas'&&p.projeto&&typeof pcFrenteDoProjeto==='function')?(pcFrenteDoProjeto(p.projeto,ct?ct.id:'')||(!ct?pcFrenteDoProjeto(p.projeto):null)):null;
  if(frc&&(!ct||ct.id!==frc.c.id)) avisos.push(`🗂 Este projeto é o <b>${esc(pcFrNome(frc.f))}</b> do contrato de parceria <b>${esc(pcCod(frc.c))} ${esc(frc.c.consultoria||'')}</b> — ligue o plano a ele para o cliente, o valor-hora, os períodos e as horas faturadas virem de lá.${gestor?` <button class="btn rt-step" data-rp-fr-ligar="${escA(frc.c.id)}">🤝 Ligar ao contrato</button>`:''}`);
  else if(frc){ const hm=pcFrHorasPorMes(frc.c,frc.f.id); const vp=rpVendPorMes(p); const ms=rpMeses(p);
    // só os meses que o contrato cobre entram na comparação
    const dif=ms.filter(m=>hm[m]!=null&&Math.abs(hm[m]-(vp.porMes[m]||0))>=0.5); const fonte=p.vendFonte&&p.vendFonte.f===frc.f.id;
    avisos.push(`🗂 As horas <b>faturadas</b> deste projeto vêm do contrato <b>${esc(pcCod(frc.c))} ${esc(frc.c.consultoria||'')}</b> › <b>${esc(pcFrNome(frc.f))}</b> (${esc(PC_FR_TIPOS[pcFrTipo(frc.f)][1].toLowerCase())}: o parceiro paga as horas ${pcFrTipo(frc.f)==='ams'?'atendidas':'alocadas'}, apuradas no sistema dele). Aqui elas são as <b>horas vendidas</b> — a receita —, e o <b>custo</b> continua sendo o esforço real da equipe no Jira: é nessa diferença que aparece o ganho de repassar tarefas ou usar um acelerador.
      ${dif.length?`<br>⚠ <b>${dif.length} mês(es) diferente(s)</b> do contrato: ${dif.slice(0,6).map(m=>`${esc(labelMesAbbr(m))} plano ${rpH(vp.porMes[m]||0)} × contrato ${rpH(hm[m]||0)}`).join(' · ')}${dif.length>6?' …':''}.${gestor?` <button class="btn rt-step" data-rp-fr-trazer="${escA(frc.c.id)}|${escA(frc.f.id)}" data-tip="Grava as horas do contrato (alocação e apuração, rateadas por mês civil) como horas vendidas de cada mês do plano">↻ Trazer as horas do contrato</button>`:''}`
        :`<br>✓ As horas vendidas do plano batem com o contrato${fonte&&p.vendFonte.em?` (trazidas em ${dataBR(p.vendFonte.em)})`:''}.`}`); }
  if(tipo==='horas'&&!ct&&!frc&&pcLista().length) avisos.push('💡 Ligue o plano a um <b>🤝 contrato de parceria</b> em ✏️ Dados do projeto: o cliente, o valor-hora e os <b>períodos de faturamento</b> (fechamento da consultoria) passam a vir do contrato.');
  if(ct&&ctSt&&ctSt.k==='avencer') avisos.push(`⏰ O contrato <b>${esc(ct.consultoria||'')}</b> vence em ${dataBR(ct.fim)} — aviso prévio ${ctSt.avisoPassou?'<b>deveria ter sido dado</b> até':'até'} ${dataBR(ctSt.avisoAte)}.`);
  if(ct&&ctSt&&ctSt.k==='encerrado') avisos.push(`⚠ O contrato <b>${esc(ct.consultoria||'')}</b> está <b>encerrado</b> desde ${dataBR(ct.fim)} — renove-o em 🤝 Contratos de parceria.`);
  if(ct&&((ct.inicio&&p.inicio<ct.inicio)||(ct.fim&&rpFim(p)>ct.fim))) avisos.push(`⚠ O prazo do plano (${dataBR(p.inicio)} → ${dataBR(rpFim(p))}) sai da validade do contrato (${dataBR(ct.inicio)} → ${ct.fim?dataBR(ct.fim):'sem fim'}).`);
  // 🗓 o ciclo do cliente e o do contrato ligado não dão os mesmos períodos: a Rentabilidade usa o do cliente; o Odoo do contrato, o do contrato
  const dv=tipo==='horas'?rpDivergeCiclo(p):null;
  if(dv) avisos.push(`⚠ O <b>ciclo do cliente ${esc(dv.cl.nome||'')}</b> (${esc(clFechaRot(dv.cl))}, ${esc(clNotaRot(dv.cl))}${clNAjustes(dv.cl)?`, ${clNAjustes(dv.cl)} ciclo(s) ajustado(s)`:''}) <b>não é o do contrato ${esc(pcCod(dv.ct))} ${esc(dv.ct.consultoria||'')}</b> (${esc(clFechaRot(dv.ct))}, ${esc(clNotaRot(dv.ct))}${clNAjustes(dv.ct)?`, ${clNAjustes(dv.ct)} ciclo(s) ajustado(s)`:''}): ${dv.n} período(s) deste plano ficam com datas diferentes. Aqui vale o do cliente; a ordem de venda do contrato no Odoo e as notas dele continuam pelo ciclo do contrato.${gestor?` <button class="btn rt-step" data-rp-cl-para-ct="${escA(dv.cl.id)}|${escA(dv.ct.id)}" data-tip="Grava o fechamento, o dia da nota e os ciclos ajustados do cliente no contrato — os dois passam a dar os mesmos períodos">📋 Copiar o ciclo do cliente para o contrato</button>`:''}`);
  if(tipo==='horas'&&p.clienteId&&!rpClienteDe(p)) avisos.push('⚠ O cliente ligado a este plano (ciclo de faturamento) <b>não existe mais</b> no cadastro — os períodos voltaram ao do contrato ou ao mês civil. Escolha outro em ✏️ Dados do projeto ou cadastre-o de novo em 📑 Contratos › 🏢 Clientes.');
  const fatOrf=tipo==='horas'?rpFatManOrfaos(p):[];
  if(fatOrf.length) avisos.push(`✎ Há <b>horas faturadas digitadas</b> para ${fatOrf.map(ym=>`<b>${esc(labelMesAbbr(ym))}</b>`).join(' · ')}, em ciclos que o plano não tem mais (${esc(rpCicloTxt(p))}). Elas voltam a valer se o ciclo existir de novo.${gestor?' <button class="btn rt-step" data-rp-fat-orf="1">🗑 descartar</button>':''}`);
  const hist=rpHist(p).slice().reverse();
  const histHtml=`<section class="rm-bloco"><h3 class="mp-h3">🕓 Histórico do plano <span class="mp-dim">criado ${p.criadoEm?dataBR(p.criadoEm):'—'}${p.criadoPor?' por '+esc(p.criadoPor):''} · última alteração ${p.atualizadoEm?dataBR(p.atualizadoEm):'—'}${p.atualizadoPor?' por '+esc(p.atualizadoPor):''}</span></h3>
    ${hist.length?`<div class="scroll-x"><table class="mp-tab-mini rp-hist"><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Detalhe</th></tr></thead><tbody>${hist.slice(0,12).map(rpHistRow).join('')}</tbody></table></div>${hist.length>12?`<button class="btn rt-step" data-rp-hist-tudo="1">ver todos os ${hist.length} registros</button>`:''}`:'<div class="muted small">Ainda sem registros — daqui em diante toda gravação e alteração do plano fica aqui: quem, quando e o quê (dados, cenários, alocação, marcos, simulador e Odoo).</div>'}
    ${ctExpl('cada gravação do plano registra <b>quem</b> (identidade do ⏱ Apontar), <b>quando</b> e <b>o quê</b> mudou — os dados do projeto aparecem campo a campo (antes → depois). Alterações seguidas do mesmo tipo pela mesma pessoa, em 10 minutos, viram um registro só com o contador.')}</section>`;
  cont.replaceChildren(el(`<div class="rp-tela">${cab}
    <div class="card full">
      <h3 class="mp-h3">🧪 Cenários</h3>${chips}
      ${avisos.map(a=>`<div class="aviso">${a}</div>`).join('')}
      ${rpGlossarioHTML(tipo,!!r.glosAberto)}
      ${hero}${sim}${rpVgHTML(p,c,real,chaveReal)}
      <section class="rm-bloco"><h3 class="mp-h3">🗓 Planner visual — quem faz o quê, mês a mês <span class="mp-dim">horas por pessoa e por mês; execução, gestão e terceirizado interno</span></h3>
        ${grade}
        ${ctExpl('cada célula é <b>quantas horas</b> a pessoa vai dedicar naquele mês; o <b>Total</b> redistribui igualmente pelos meses. <b>Execução</b> é o trabalho entregue; <b>Gestão</b> é o acompanhamento (o seu tempo de gestão também custa); <b>Terceirizado interno</b> é uma pessoa de outra área da Dexterity cedida a este projeto — o projeto paga o <b>valor-hora de repasse</b> que você digita na coluna Custo/h (vazio = o custo/h da pessoa, e aí é igual à execução) e o resultado da área que cede aparece na cascata. As <b>horas vendidas</b> de cada mês nascem da carga por dia útil × os dias úteis do mês (feriados descontados), mas <b>aceitam o número que você digitar</b> naquele mês — o calculado fica logo abaixo ("calc. 168h") e o ↺ ao lado da receita devolve o plano inteiro ao automático. O que você digita vale para tudo: receita do mês, eficiência, saldo, períodos de faturamento e o realizado × previsto. O rodapé compara o esforço previsto com as vendidas: <b>saldo positivo</b> é o que você economiza — e pode virar horas de um consultor mais barato. A linha <b>↳ realizado</b> sob cada pessoa são as horas que ela de fato apontou no projeto (vermelho quando passou do planejado).')}</section>
      <section class="rm-bloco"><h3 class="mp-h3">📊 Visão mensal e composição do custo</h3>
        <div class="rm-2col"><div><div class="mp-h3">Vendidas × previsto${real?' × realizado':''}</div>${tsChart(serie,{fmt:v=>rpH(v),xlabel:x=>labelMesAbbr(x),h:190})}</div>
          <div><div class="mp-h3">Alocação por mês (por pessoa)</div>${stack}</div></div>
        <div class="mp-h3" style="margin-top:12px">${tipo==='interno'?'Do orçamento ao saldo':'Da receita à margem'}</div>${cascata}
        ${ctExpl(tipo==='interno'?'o <b>orçamento</b> é o custo global aceito para o projeto interno; o custo é sempre <b>horas × custo/h de cada pessoa</b>. O <b>saldo</b> é o que sobra do orçamento depois da alocação prevista — negativo quer dizer que o plano já estoura o orçamento antes de começar.':tipo==='fechado'?'no escopo fechado a <b>receita é o valor do projeto</b>, faturado pelos marcos; o custo é sempre <b>horas × custo/h de cada pessoa</b>. <b>Eficiência</b> = esforço previsto ÷ horas vendidas (quando informadas); o <b>valor-hora efetivo</b> (valor ÷ horas vendidas) mostra quanto vale cada hora que você vendeu.':'<b>Receita</b> = horas vendidas × <b>valor da hora vendida</b>. O custo é <b>horas × custo/h de cada pessoa</b> (o que o funcionário custa por hora — serve só para medir custo, nunca entra na receita); só o <b>terceirizado interno</b> custa ao projeto o valor-hora de repasse combinado, e a <b>margem consolidada</b> volta ao custo/h real. <b>Eficiência</b> = esforço previsto ÷ horas vendidas: 60% quer dizer fazer o projeto com 60% das horas que o cliente paga; o que sobra é margem ou horas para alocar alguém mais barato. <b>Folga até a meta</b> = quantas horas da pessoa mais barata do cenário ainda cabem sem a margem cair abaixo da meta.')}</section>
      ${tipoHtml}
      <section class="rm-bloco"><h3 class="mp-h3">⏱ Realizado (Clockwork) × previsto</h3>${realHtml}
        ${real?ctExpl('as horas realizadas são os apontamentos do Clockwork no projeto do Jira. <b>Eficiência real</b> = realizadas ÷ vendidas proporcionais aos dias úteis já decorridos — abaixo de 100% você está entregando mais rápido do que o cliente paga (a métrica de "sempre realizo mais rápido"). <b>Rentabilidade real</b>: o custo realizado (horas de cada pessoa × custo/h) contra o previsto até aqui; a <b>margem real até aqui</b> usa a receita pro rata; a <b>projetada</b> soma ao custo real o que o cenário ainda prevê (ou extrapola o ritmo atual).'):''}</section>
      ${rpHfHTML(p,c)}
      ${comp}
      ${histHtml}
    </div></div>`));
  rpFormAjustaTipo();   // o formulário abre já só com os campos do tipo escolhido (antes só ao trocar o Tipo)
  if(r.focoCel){ const e=cont.querySelector(`[data-rp-cel="${r.focoCel}"]`); if(e){ e.focus(); try{ e.select(); }catch(x){} } r.focoCel=''; }
  if(r.focoVend){ const e=cont.querySelector(`[data-rp-vend="${r.focoVend}"]`); if(e){ e.focus(); try{ e.select(); }catch(x){} } r.focoVend=''; }
  if(r.focoFat){ const e=cont.querySelector(`[data-rp-fat="${r.focoFat}"]`); if(e){ e.focus(); try{ e.select(); }catch(x){} } r.focoFat=''; }
}
// ⚖️ chip do cartão da lista: vendidas até hoje − gastas, SÓ quando as horas do plano já estão em memória (a lista nunca dispara leitura).
function rpVgChip(p, c){ if(c.tipo==='interno'||!(c.vend>0)) return ''; const k=rpRealChave(p); if(!k||!estado.rentab.tempo[k]) return '';
  let real=null; try{ real=rpReal(p,c); }catch(e){ real=null; } if(!real) return ''; const d=real.vendAteHoje-real.h; const zero=Math.abs(d)<0.05;
  return `<span class="badge rp-vgchip ${zero?'':d>0?'rp-pos':'rp-neg'}"${rpTipAttr('vgChip')}>⚖️ ${zero?'0h':(d>0?'+':'−')+rpH(Math.abs(d))}</span>`; }
// ⚖️ Vendido × gasto: o período inteiro, o ciclo do cliente em andamento, a última semana, a tendência semanal e cada pessoa — em horas e em R$.
// Horas abertas e escopo fechado com horas vendidas; interno não tem vendido. Verde (+) = ganho (gastou menos do que o vendido); vermelho (−) = perda.
function rpVgHTML(p, c, real, chaveReal){
  if(c.tipo==='interno'||!p.projeto||!(c.vend>0)) return '';
  const tit=`<h3 class="mp-h3">⚖️ Vendido × gasto <span class="mp-dim">horas que o cliente paga × horas que a equipe gastou · verde (+) = ganho, vermelho (−) = perda</span></h3>`;
  if(!real){ if(!chaveReal||estado.rentab.tempoErro[chaveReal]) return ''; return `<section class="rm-bloco rp-vg">${tit}<div class="muted small">⏳ Lendo as horas apontadas no projeto…</div></section>`; }
  const vg=rpVgCalc(p,c,real); if(!vg) return '';
  const cls=(d)=>d>0.05?'good':d<-0.05?'bad':''; const dm=(d)=>dataBR(d).slice(0,5); const P=vg.periodo; const C=vg.ciclo; const W=vg.semUlt; const vh=vg.vh;
  const k1=rpKpi(rpDeltaHTML(P.delta,'h'),'Período · vendido × gasto',cls(P.delta),`${rpDeltaHTML(P.deltaR,'r')} · vendidas até hoje ${rpH(P.vend)} × gastas ${rpH(P.gasto)}`);
  let k2; if(C){ const andamento=C.fr<1;
    k2=rpKpi(rpDeltaHTML(C.delta,'h'),`${andamento?'Ciclo atual':'Último ciclo'} · ${labelMesAbbr(C.ym)}`,cls(C.delta),`${rpDeltaHTML(C.deltaR,'r')} · faturadas até hoje ${rpH(C.horasAte)} × gastas ${rpH(C.gastas)}<br>${andamento?`${Math.round(C.pctCiclo)}% do ciclo decorrido × ${C.pctConsumo==null?'—':Math.round(C.pctConsumo)+'%'} consumido`:'ciclo fechado'}`); }
  else k2=rpKpi('—','Ciclo atual','',c.tipo==='fechado'?'o escopo fechado não tem ciclos de faturamento':'o plano ainda não tem ciclo em andamento');
  const k3=W?rpKpi(rpDeltaHTML(W.delta,'h'),`Última semana · ${dm(W.seg)}–${dm(W.fim)}`,cls(W.delta),`${rpDeltaHTML(W.delta*vh,'r')} · vendidas ${rpH(W.vend)} × gastas ${rpH(W.gast)}${W.parcial?' (semana em curso)':''}`):rpKpi('—','Última semana','','nenhuma semana com horas ainda');
  const mgAte=real.receitaBase>0?rpPct(real.margemAteHoje,real.receitaBase):null; const semM=(m)=>m==null?'':(m>=c.meta?'good':(m>=c.meta/2?'warn':'bad'));
  const k4=rpKpi(P.vhEf==null?'—':fmtBRL(P.vhEf)+'/h','Valor-hora efetivo',P.vhEf==null?'':(P.vhEf>=P.vh?'good':'warn'),P.vhEf==null?'ainda sem horas ou sem receita realizada':`vendida a ${fmtBRL(P.vh)}/h · ${fmtBRL(real.receitaReal)} ÷ ${rpH(real.h)} gastas`);
  const k5=rpKpi(real.h>0?fmtBRL(real.custo/real.h)+'/h':'—','Custo por hora gasta',real.h>0&&P.vhEf!=null?(real.custo/real.h<=P.vhEf?'good':'bad'):'',real.h>0?`${fmtBRL(real.custo)} ÷ ${rpH(real.h)}${c.custoMedio==null?'':` · previsto ${fmtBRL(c.custoMedio)}/h`}`:'ainda sem horas');
  const k6=rpKpi(mgAte==null?'—':`${mgAte}%`,'Margem real × prevista',semM(mgAte),mgAte==null?'sem receita realizada':`prevista ${c.mgp==null?'—':c.mgp+'%'} · meta ${c.meta}% · ${fmtBRL(real.margemAteHoje)}`);
  let k7=''; if(C){ const pr=C.proj!=null&&C.fr<1;
    k7=rpKpi(pr?rpDeltaHTML(C.projDelta,'h'):'—','Projeção no fim do ciclo',pr?cls(C.projDelta):'',pr?`no ritmo atual: ${rpH(C.proj)} gastas de ${rpH(C.encerrado?0:C.horas)} faturadas → ${C.projDelta>=0?'sobra':'falta'} ${rpH(Math.abs(C.projDelta))}`:(C.fr>=1?'o ciclo já fechou: vale o Δ ao lado':'cedo para projetar (menos de 10% do ciclo)')); }
  const k8=c.terc>0?rpKpi(fmtBRL(c.custoTerc),'Repasse interno','',`${c.custo>0?Math.round(c.custoTerc/c.custo*100):0}% do custo · ${rpH(c.terc)} cedidas · resultado da área que cede ${rpDeltaHTML(c.resultadoCedente,'r')}${c.mgpCons==null?'':` · margem consolidada ${c.mgpCons}%`}`):'';
  const rowsS=vg.semanas.slice().reverse().map(w=>`<tr><td>${dm(w.seg)} – ${dm(w.fim)}${w.parcial?' <span class="muted small">em curso</span>':''}</td><td class="num">${rpH(w.vend)}</td><td class="num">${rpH(w.gast)}</td><td class="num">${rpDeltaHTML(w.delta,'h')}</td><td class="num">${rpDeltaHTML(w.delta*vh,'r')}</td></tr>`).join('');
  const sV=vg.semanas.reduce((x,w)=>x+w.vend,0), sG=vg.semanas.reduce((x,w)=>x+w.gast,0);
  const rowsP=vg.pessoas.map(x=>`<tr><td>${esc(x.nome)}</td><td class="num">${rpH(x.plan)}</td><td class="num">${rpH(x.real)}</td><td class="num">${rpDeltaHTML(x.delta,'h')}</td><td class="num">${rpDeltaHTML(x.deltaR,'r')}</td></tr>`).join('');
  return `<section class="rm-bloco rp-vg">${tit}
    <div class="vg-hero rm-hero3">${k1}${k2}${k3}</div>
    <div class="vg-hero rp-vg-h2">${k4}${k5}${k6}${k7}${k8}</div>
    <div class="rm-2col rp-vg-duo"><div><div class="mp-h3">Semana a semana <span class="mp-dim">últimas ${vg.semanas.length} · vendidas × gastas</span></div>
        <div class="scroll-x"><table class="mp-tab-mini rp-vg-sem"><thead><tr>${rpTh('vgSemana','Semana')}<th class="num">Vendidas</th><th class="num">Gastas</th><th class="num">Δ h</th><th class="num">Δ R$</th></tr></thead><tbody>${rowsS||'<tr><td colspan="5" class="mp-dim">Sem semanas ainda.</td></tr>'}</tbody>
          <tfoot><tr><td><b>Total</b></td><td class="num"><b>${rpH(sV)}</b></td><td class="num"><b>${rpH(sG)}</b></td><td class="num">${rpDeltaHTML(sV-sG,'h')}</td><td class="num">${rpDeltaHTML((sV-sG)*vh,'r')}</td></tr></tfoot></table></div>
        <div class="rp-vg-bars" aria-hidden="false">${rpBarrasDelta(vg.semanas.map(w=>w.delta),260,46)}</div></div>
      <div><div class="mp-h3">Δ por pessoa <span class="mp-dim">previsto no cenário até hoje × apontado</span></div>
        <div class="scroll-x"><table class="mp-tab-mini rp-vg-pes"><thead><tr><th>Pessoa</th>${rpTh('planPessoa','Previsto até hoje','num')}<th class="num">Gastas</th>${rpTh('vgPessoa','Δ h','num')}<th class="num">Δ R$</th></tr></thead><tbody>${rowsP||'<tr><td colspan="5" class="mp-dim">Ninguém alocado nem apontando ainda.</td></tr>'}</tbody></table></div></div></div>
    ${ctExpl('o <b>Δ</b> é sempre <b>vendido (ou faturado) − gasto</b>: <b>verde com +</b> quer dizer que a equipe entregou com menos horas do que o cliente paga — esse é o ganho do escopo aberto —; <b>vermelho com −</b> é perda. Em reais, o Δ vale o <b>valor da hora</b> (por pessoa, o custo por hora dela). O <b>ciclo atual</b> compara as horas faturadas até hoje com as gastas dentro das datas do ciclo do cliente; a <b>projeção</b> mostra como ele fecha se o ritmo continuar. Passe o mouse nos títulos para a explicação curta de cada número.')}</section>`;
}
// ---- 📈 Histórico (fotos do servidor) ----
// Todo dia útil o servidor fotografa o plano (api/_lib/rentabFoto.js: `rpdia_` por dia corrido e `rpsem_` por semana; formato v1 no cabeçalho dele) e
// GET /api/config?rentabhist=1 devolve a fatia de UM plano, em ordem cronológica. A tela lê SOB DEMANDA, ao abrir o plano: as 12 últimas semanas e os
// últimos 30 dias (duas chamadas em paralelo, uma por granularidade — a rota serve uma só). Estado SÓ da sessão em estado.rentab.hist/histB/histErro:
// nunca na cfg (custo e R$ não podem descer com a config compartilhada). Regras anti-laço: UMA leitura em voo por plano (histB); depois de um erro o
// desenho não tenta de novo sozinho (só o botão "tentar de novo"); dado com menos de RP_HF_TTL não é relido; e a tela só é redesenhada quando o
// resultado MUDOU (assinatura `sig`) ou quando havia um aviso na tela (carregando/erro). `ate` = hoje, ou fim do plano + 30 dias se ele já acabou:
// o servidor só fotografa o plano até 30 dias depois do fim e devolve as N linhas mais recentes ATÉ essa data (passando hoje, a fatia viria vazia).
const RP_HF_SEM_N=12, RP_HF_DIA_N=30, RP_HF_TTL=30*60*1000;
const RP_HF_RE_DATA=/^\d{4}-\d{2}-\d{2}$/;
const RP_HF_DOW=['dom','seg','ter','qua','qui','sex','sáb'];
const rpHfN=(x)=>{ const n=Number(x); return isFinite(n)?n:0; };
function rpHfSt(){ const r=estado.rentab; if(!r.hist) r.hist={}; if(!r.histB) r.histB={}; if(!r.histErro) r.histErro={}; if(!r.histForca) r.histForca={}; return r; }
const rpHfIdOk=(p)=>!!(p&&/^rp[a-z0-9]+$/.test(String(p.id||''))&&String(p.id).length<=40);
function rpHfAte(p){ const h=hojeSP(); const lim=rpSomaDias(rpFim(p),30); return lim<h?lim:h; }
function rpHfHeaders(){ const id=idApontar()||{}; return { 'x-jira-email':id.email||'', 'x-jira-token':id.token||'' }; }
// dado de fora: só entram linhas objeto com a data no formato certo
const rpHfLimpa=(itens,chave)=>(Array.isArray(itens)?itens:[]).filter(x=>x&&typeof x==='object'&&RP_HF_RE_DATA.test(String(x[chave]||''))).sort((a,b)=>a[chave]<b[chave]?-1:a[chave]>b[chave]?1:0);
function rpHfRedesenha(id){ if(estado.vista==='rentab'&&estado.rentab.sel===id&&!estado.rentab.novo) renderRentab(); }
function rpGaranteHist(p, forca){
  const r=rpHfSt(); if(!p||!p.projeto||!rpHfIdOk(p)||!idApontar()) return;
  const id=p.id; if(r.histB[id]) return;
  if(forca){ delete r.histErro[id]; r.histForca[id]=true; }
  else if(r.histErro[id]||(r.hist[id]&&Date.now()-r.hist[id].em<RP_HF_TTL)) return;
  r.histB[id]=true;
  const ate=rpHfAte(p); const hd=rpHfHeaders();
  const le=(gran,n)=>fetch('/api/config?'+new URLSearchParams({ rentabhist:'1', plano:id, gran, ate, n:String(n) }),{ headers:hd, cache:'no-store' })
    .then(x=>x.json().catch(()=>null).then(j=>{ if(!j||j.ok===false||!Array.isArray(j.itens)){ const e=new Error((j&&j.erro)||`O servidor respondeu ${x.status} e não devolveu o histórico.`); e.servidor=true; throw e; } return j.itens; }));
  Promise.all([le('semana',RP_HF_SEM_N),le('dia',RP_HF_DIA_N)]).then(([sem,dia])=>{
    const semanas=rpHfLimpa(sem,'semana'), dias=rpHfLimpa(dia,'dia'); const sig=JSON.stringify([semanas,dias]);
    const antes=r.hist[id]; const avisava=!!r.histErro[id]||!!r.histForca[id];
    r.histB[id]=false; delete r.histErro[id]; delete r.histForca[id];
    r.hist[id]={ em:Date.now(), ate, semanas, dias, sig };
    if(!antes||antes.sig!==sig||avisava) rpHfRedesenha(id);
  }).catch(e=>{
    r.histB[id]=false; delete r.histForca[id]; r.histErro[id]=(e&&e.servidor)?e.message:humanizaErro(e);
    rpHfRedesenha(id);
  });
}
const rpHfMargem=(v)=>{ const n=rpHfN(v); return n<0?`<span class="rp-neg">−${fmtBRL(-n)}</span>`:fmtBRL(n); };
const rpHfSinalH=(n)=>Math.abs(n)<0.05?'0h':(n>0?'+':'−')+rpH(Math.abs(n));
// A faixa dos últimos 30 dias: uma coluna por dia corrido entre a 1ª e a última foto (no máximo 30); dia sem foto fica vazio e sombreado.
function rpHfFaixa(dias, semVend){
  if(!dias.length) return '';
  const dm=(d)=>dataBR(d).slice(0,5); const ult=dias[dias.length-1].dia; const piso=rpSomaDias(ult,-(RP_HF_DIA_N-1)); const ini=dias[0].dia>piso?dias[0].dia:piso;
  const por={}; dias.forEach(x=>{ por[x.dia]=x; });
  const lista=[]; for(let d=ini,g=0; d<=ult&&g<RP_HF_DIA_N; d=rpSomaDias(d,1),g++) lista.push(d);
  const max=Math.max(1,...lista.map(d=>{ const x=por[d]; return x?Math.max(rpHfN(x.vendDia),rpHfN(x.realDia)):0; }));
  const alt=(v)=>v>0?Math.max(4,Math.round(v/max*100)):0;
  let sV=0, sG=0, nFoto=0;
  const cols=lista.map(d=>{ const x=por[d]; const dow=new Date(d+'T12:00:00Z').getUTCDay(); const fds=dow===0||dow===6; const rot=`${dm(d)} (${RP_HF_DOW[dow]})`;
    if(!x) return `<div class="rp-hf-d rp-hf-sem${fds?' rp-hf-fds':''}" data-dia="${d}" data-tip="${escA(rot)}" data-tip2="sem foto neste dia"></div>`;
    const v=rpHfN(x.vendDia), g=rpHfN(x.realDia); sV+=v; sG+=g; nFoto++;
    const tip2=semVend?`gastas ${rpH(g)}`:`vendidas ${rpH(v)} · gastas ${rpH(g)} · Δ acumulado até o dia ${rpHfSinalH(rpHfN(x.deltaH))}`;
    return `<div class="rp-hf-d${fds?' rp-hf-fds':''}" data-dia="${d}" data-vend="${v}" data-real="${g}" data-tip="${escA(rot)}" data-tip2="${escA(tip2)}">${semVend?'':`<i class="rp-hf-v" style="height:${alt(v)}%"></i>`}<i class="rp-hf-r" style="height:${alt(g)}%"></i></div>`; }).join('');
  const arial=`${semVend?'Horas gastas':'Horas vendidas e gastas'} por dia, de ${dm(ini)} a ${dm(ult)}: ${semVend?'':`vendidas ${rpH(sV)}, `}gastas ${rpH(sG)}`;
  return `<div class="rp-hf-faixa-bloco"><div class="mp-h3"${rpTipAttr('histFaixa')}>Dia a dia <span class="mp-dim">${lista.length} dia(s) · de ${dm(ini)} a ${dm(ult)}</span></div>
    <div class="rp-hf-faixa" role="img" aria-label="${escA(arial)}" style="--n:${lista.length}">${cols}</div>
    <div class="rp-hf-eixo"><span>${dm(ini)}</span><span>${dm(ult)}</span></div>
    <div class="rp-hf-leg">${semVend?'':'<span><i class="rp-hf-v"></i> vendidas no dia</span>'}<span><i class="rp-hf-r"></i> gastas no dia</span><span class="muted small">${nFoto} foto(s) · ${semVend?`gastas ${rpH(sG)}`:`vendidas ${rpH(sV)} × gastas ${rpH(sG)} → ${rpDeltaHTML(sV-sG,'h')}`}</span></div></div>`;
}
// A seção inteira do plano aberto. `c` = rpCalc do cenário (só para saber se o plano tem horas vendidas: interno não tem Δ).
function rpHfHTML(p, c){
  const r=rpHfSt(); const id=p.id; const semVend=!(c.vend>0);
  const sec=(corpo,extra)=>`<section class="rm-bloco rp-hist-fotos"><h3 class="mp-h3 rp-hf-tit"${rpTipAttr('histFotos')}>📈 Histórico (fotos do servidor) <span class="mp-dim">${extra||'o servidor fotografa o plano todo dia útil'}</span></h3>${corpo}</section>`;
  if(!p.projeto) return sec('<div class="muted small rp-hf-nota">Plano sem projeto do Jira não é fotografado — escolha o projeto em ✏️ Dados do projeto para o servidor começar o histórico.</div>');
  if(!rpHfIdOk(p)) return sec('<div class="muted small rp-hf-nota">Este plano tem um código fora do padrão e o servidor não o fotografa.</div>');
  if(!idApontar()) return sec(`<div class="aviso rp-hf-id">🔑 O histórico fica guardado no servidor e só abre para quem se identificou no Jira (e-mail + token, a mesma identificação do ⏱ Apontar) — é só leitura, nada é gravado no seu nome. <button class="btn rt-step" data-rp-hf-id="1">Identificar-se</button></div>`);
  rpGaranteHist(p);
  const H=r.hist[id]; const B=!!r.histB[id]; const E=r.histErro[id]; const forca=!!r.histForca[id];
  const btn=`<button class="btn rt-step" data-rp-hf-reler="1"${B?' disabled':''} data-tip="Lê de novo as fotos do servidor">↻ atualizar</button>`;
  const falha=(msg)=>`<div class="aviso rp-hf-erro">⚠ Não consegui ler o histórico: ${esc(msg)} <button class="btn rt-step" data-rp-hf-retry="1">tentar de novo</button></div>`;
  if(!H) return sec(E?falha(E):'<div class="muted small rp-hf-carrega">⏳ Lendo as fotos do servidor…</div>');
  if(!H.semanas.length&&!H.dias.length) return sec(`${E?falha(E):''}<div class="estado rp-hf-vazio">📸 Ainda sem fotos deste plano: o servidor fotografa todo dia útil às 6h — a primeira foto sai no próximo dia útil.</div><div class="rp-hf-acoes">${btn}</div>`);
  const dm=(d)=>dataBR(d).slice(0,5);
  const ultDia=H.dias.length?H.dias[H.dias.length-1].dia:(H.semanas.length?(H.semanas[H.semanas.length-1].ate||H.semanas[H.semanas.length-1].semana):'');
  const soma=(k)=>H.semanas.reduce((s,w)=>s+rpHfN(w[k]),0);
  const rowsS=H.semanas.slice().reverse().map(w=>{ const fim=(w.fim&&typeof w.fim==='object')?w.fim:{}; const dom=RP_HF_RE_DATA.test(String(w.ate||''))?w.ate:rpSomaDias(w.semana,6); const nd=rpHfN(w.dias);
    return `<tr data-sem="${escA(w.semana)}"><td>${dm(w.semana)} – ${dm(dom)}${nd>0&&nd<7?` <span class="muted small">${nd} dia(s)</span>`:''}</td>${semVend?'':`<td class="num">${rpH(rpHfN(w.vendSem))}</td>`}<td class="num">${rpH(rpHfN(w.realSem))}</td>${semVend?'':`<td class="num">${rpDeltaHTML(rpHfN(w.deltaH),'h')}</td><td class="num">${rpDeltaHTML(rpHfN(w.deltaR),'r')}</td>`}<td class="num">${fmtBRL(rpHfN(w.custoSem))}</td><td class="num">${rpHfMargem(fim.margemAte)}</td></tr>`; }).join('');
  const tabS=H.semanas.length?`<div class="scroll-x"><table class="mp-tab-mini rp-hf-tab"><thead><tr>${rpTh('histSemana','Semana')}${semVend?'':rpTh('histVendidas','Vendidas','num')}${rpTh('histGastas','Gastas','num')}${semVend?'':rpTh('histDeltaH','Δ h','num')+rpTh('histDeltaR','Δ R$','num')}${rpTh('histCusto','Custo','num')}${rpTh('histMargem','Margem até a semana','num')}</tr></thead>
      <tbody>${rowsS}</tbody><tfoot><tr><td><b>Total</b> <span class="muted small">${H.semanas.length} semana(s)</span></td>${semVend?'':`<td class="num"><b>${rpH(soma('vendSem'))}</b></td>`}<td class="num"><b>${rpH(soma('realSem'))}</b></td>${semVend?'':`<td class="num">${rpDeltaHTML(soma('deltaH'),'h')}</td><td class="num">${rpDeltaHTML(soma('deltaR'),'r')}</td>`}<td class="num"><b>${fmtBRL(soma('custoSem'))}</b></td><td class="num">—</td></tr></tfoot></table></div>
      ${semVend?'':`<div class="rp-vg-bars rp-hf-bars">${rpBarrasDelta(H.semanas.map(w=>rpHfN(w.deltaH)),260,46)}</div><div class="muted small rp-hf-cap">Δ h por semana, da mais antiga (esquerda) à mais recente</div>`}`
    :`<div class="muted small rp-hf-nota">Nenhuma semana fotografada ainda — a foto da semana sai quando ela termina (no domingo).</div>`;
  return sec(`${E?falha(E):''}
    <div class="rp-hf-acoes">${btn}${forca?' <span class="muted small">⏳ atualizando…</span>':''}</div>
    <div class="mp-h3">Semana a semana <span class="mp-dim">últimas ${H.semanas.length} · ${semVend?'horas gastas':'vendidas × gastas'}</span></div>${tabS}
    ${rpHfFaixa(H.dias,semVend)}
    ${ctExpl('cada linha vem de uma <b>foto</b> que o servidor tira todo dia útil às 6h e guarda — é o <b>passado do plano</b>, não um recálculo de hoje (mexer no plano agora não muda as semanas já fotografadas). O <b>Δ</b> é sempre <b>vendido − gasto</b>: <b>verde com +</b> = a equipe gastou menos horas do que o cliente paga (ganho); <b>vermelho com −</b> = gastou mais (perda). A <b>margem</b> é o acumulado até o fim da semana, não a margem da semana. Na faixa dos dias, a barra clara é o vendido e a escura o gasto. Passe o mouse nos títulos e nas colunas para a explicação de cada número.')}`,
    `última foto de ${ultDia?dm(ultDia):'—'} · ${H.semanas.length} semana(s) · ${H.dias.length} dia(s)`);
}
function rpCargaRot(p){ const modo=p.modoCarga||'dia';
  return modo==='total'?`${rpH(Number(p.cargaTotal)||0)} no total`:modo==='mes'?`${rpH(Number(p.cargaMes)||0)}/mês`:`${rpH(Number(p.cargaDia)||0)} por dia útil`; }
function rpFormHTML(p, novo){
  const projs=(_projetosCache||[]).slice().sort((a,b)=>(a.nome||a.key).localeCompare(b.nome||b.key,'pt'));
  const modo=p.modoCarga||'dia'; const carga=modo==='total'?(p.cargaTotal||''):modo==='mes'?(p.cargaMes||''):(p.cargaDia||''); const tipo=rpTipo(p);
  return `<div class="rp-form" data-rp-form-tipo="${tipo}">
    <h3 class="mp-h3">${novo?'＋ Novo plano de rentabilidade':'✏️ Dados do projeto'}</h3>
    <div class="pl-grid">
      <div class="campo"><label>Projeto do Jira <span class="muted">(a base do plano)</span></label><select id="rp-f-projeto"><option value="">— escolha o projeto —</option>${projs.map(x=>`<option value="${escA(x.key)}" ${p.projeto===x.key?'selected':''}>${esc(x.nome||x.key)} (${esc(x.key)})</option>`).join('')}</select>${projs.length?'':'<span class="muted small">carregando projetos do Jira…</span>'}</div>
      <div class="campo"><label>Tipo de projeto <span class="muted">(modelo de receita)</span></label><select id="rp-f-tipo">${Object.entries(RP_TIPOS).map(([k,t])=>`<option value="${k}" ${tipo===k?'selected':''}>${t[0]} ${t[1]}</option>`).join('')}</select><div class="muted small" id="rp-f-tipo-dica">${esc(RP_TIPOS[tipo][2])}</div></div>
      <div class="campo"><label>Nome do plano</label><input type="text" id="rp-f-nome" value="${escA(p.nome||'')}" placeholder="preenchido pelo projeto; ajuste se quiser" style="min-width:240px"></div>
      <div class="campo"><label>Cliente</label><input type="text" id="rp-f-cliente" value="${escA(p.cliente||'')}" placeholder="nome do cliente"></div>
      <div class="campo" data-rp-f-so="horas fechado"><label>🤝 Contrato de parceria</label><select id="rp-f-contrato"><option value="">— nenhum —</option>${pcLista().map(x=>`<option value="${escA(x.id)}" ${p.contrato===x.id?'selected':''}>${esc(pcCod(x))} · ${esc(x.consultoria||'')} · ${esc(PC_MODAL[pcModal(x)][1])} · fecha dia ${x.fatFecha||31}</option>`).join('')}</select><div class="muted small">cliente, valor-hora e períodos de faturamento vêm do contrato${pcLista().length?'':' — <span class="lnk" data-goto="parcerias">cadastre um</span>'}</div></div>
      <div class="campo" data-rp-f-so="horas"><label>🗓 Ciclo de faturamento do cliente</label><select id="rp-f-cliente-id"><option value="">— nenhum (vale o do contrato, ou o mês civil) —</option>${clLista().map(x=>`<option value="${escA(x.id)}" ${p.clienteId===x.id?'selected':''}>${esc(x.nome||x.id)} · ${esc(clFechaRot(x))}</option>`).join('')}${p.clienteId&&!clDe(p.clienteId)?`<option value="${escA(p.clienteId)}" selected>(cliente removido)</option>`:''}<option value="__novo">＋ cadastrar este cliente com o nome acima</option></select><div class="muted small" id="rp-f-cl-dica">${rpClienteDica(p.clienteId)}</div></div>
      <div class="campo"><label>Início</label><input type="date" id="rp-f-inicio" value="${escA(p.inicio||'')}"></div>
      <div class="campo"><label>Fim</label><input type="date" id="rp-f-fim" value="${escA(p.fim||'')}" data-tip="Data de fim do projeto; a duração em meses é calculada a partir dela"></div>
      <div class="campo"><label>Duração (meses)</label><input type="number" id="rp-f-meses" min="1" max="${RP_MAX_MESES}" step="1" value="${escA(String(p.meses||3))}" style="width:90px" data-tip="Sem data de fim, o plano vai até o último dia do último mês"></div>
      <div class="campo" data-rp-f-so="horas fechado"><label><span data-rp-f-rot="carga">${tipo==='fechado'?'Horas vendidas (opcional)':'Carga de trabalho vendida'}</span></label><div style="display:flex;gap:6px"><input type="number" id="rp-f-carga" min="0" step="0.5" value="${escA(String(carga))}" placeholder="ex.: 8" style="width:90px"><select id="rp-f-modo"><option value="dia" ${modo==='dia'?'selected':''}>horas por dia útil</option><option value="total" ${modo==='total'?'selected':''}>horas no total</option>${modo==='mes'?'<option value="mes" selected>horas por mês (antigo)</option>':''}</select></div></div>
      <div class="campo" data-rp-f-so="horas"><label>Valor da hora vendida (R$)</label><input type="number" id="rp-f-vh" min="0" step="0.01" value="${escA(String(p.valorHora||''))}" placeholder="ex.: 220" style="width:120px"></div>
      <div class="campo" data-rp-f-so="horas"><label${rpTipAttr('fatBaseTxt')}>💰 Como o faturamento é calculado</label><select id="rp-f-fatbase"><option value="vendido" ${rpFatBase(p)==='vendido'?'selected':''}>Valor vendido do ciclo (o escopo aberto fatura o cheio)</option><option value="apontado" ${rpFatBase(p)==='apontado'?'selected':''}>Horas faturáveis apontadas</option></select><div class="muted small">Vendido: cada ciclo do cliente fatura as horas vendidas dele × valor-hora — gastar menos é ganho. Apontado: só as horas faturáveis apontadas × valor-hora (a regra antiga).</div></div>
      <div class="campo" data-rp-f-so="fechado"><label>Valor do projeto (R$)</label><input type="number" id="rp-f-valor" min="0" step="0.01" value="${escA(String(p.valorProjeto||''))}" placeholder="ex.: 120000" style="width:140px"></div>
      <div class="campo" data-rp-f-so="interno"><label>Orçamento de custo (R$)</label><input type="number" id="rp-f-orc" min="0" step="0.01" value="${escA(String(p.orcamento||''))}" placeholder="ex.: 50000" style="width:140px" data-tip="Custo global que você aceita investir; a alocação da equipe consome este valor"></div>
      <div class="campo" data-rp-f-so="horas fechado"><label>Margem-meta (%)</label><input type="number" id="rp-f-meta" min="0" max="100" step="1" value="${escA(String(p.margemMeta!=null?p.margemMeta:30))}" style="width:80px"></div>
    </div>
    <div class="campo"><label>Observações</label><input type="text" id="rp-f-obs" value="${escA(p.obs||'')}" placeholder="opcional"></div>
    <div class="muted small" id="rp-f-dica" style="margin-top:6px">${rpDicaTipo(tipo)}</div>
    <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"><button class="btn primario" id="rp-f-salvar">${novo?'Criar plano':'Salvar dados'}</button><button class="btn" id="rp-f-cancelar">Cancelar</button></div>
    <div class="ap-fb" id="rp-f-fb" hidden></div></div>`;
}
// Dica do select de ciclo do cliente: o que o cliente escolhido faz (ou o que o "＋ cadastrar" vai criar).
function rpClienteDica(id){
  if(id==='__novo') return 'Cadastra um cliente com o nome do campo <b>Cliente</b>, partindo do ciclo do contrato escolhido (ou do mês civil) — depois ajuste o calendário em 📑 Contratos › 🏢 Clientes.';
  const cl=clDe(id); if(!cl) return `Vale o ciclo do cliente cadastrado em 📑 Contratos › 🏢 Clientes${clLista().length?'':' — <span class="lnk" data-goto="admin">cadastre o primeiro</span>'}; sem ele, o do 🤝 contrato; sem os dois, o mês civil (nosso ciclo).`;
  const P=pcPeriodo(cl,pcYmDaData(cl,hojeSP()));
  return `🗓 <b>${esc(cl.nome||'')}</b>: ${esc(clFechaRot(cl))}, ${esc(clNotaRot(cl))}. Ciclo de hoje: <b>${esc(labelMesAbbr(P.ym))}</b> = ${dataBR(P.ini)} → ${dataBR(P.fim)}. Vale antes do ciclo do contrato; o nosso ciclo segue sendo o mês civil.`;
}
function rpDicaTipo(tipo){
  return tipo==='fechado'?'Escopo fechado: a receita é o <b>valor do projeto</b>, faturado pelos <b>marcos</b> (cadastrados depois de criar o plano). As horas vendidas são opcionais e servem para a eficiência e o valor-hora efetivo.'
    :tipo==='interno'?'Projeto interno: não há receita — informe o <b>orçamento de custo</b> global; a alocação da equipe (por período, horas por dia útil, por mês ou no total) consome esse valor e a tela mostra saldo, consumo e projeção.'
    :'Horas vendidas = carga por dia útil × dias úteis do prazo (feriados descontados). O <b>valor da hora vendida</b> é o que o cliente paga; o custo/h de cada pessoa (Controladoria) é usado só para medir o custo. Escolha o <b>🤝 contrato de parceria</b>: o cliente e o valor-hora vêm dele e a receita é quebrada nos <b>períodos de faturamento</b> da consultoria — cada período vira um item da <b>ordem de venda no Odoo</b>.';
}
// Mostra só os campos do tipo escolhido no formulário (sem redesenhar: preserva o que já foi digitado).
function rpFormAjustaTipo(){
  const sel=document.getElementById('rp-f-tipo'); const form=sel&&sel.closest('.rp-form'); if(!form) return; const tipo=RP_TIPOS[sel.value]?sel.value:'horas';
  form.setAttribute('data-rp-form-tipo',tipo);
  form.querySelectorAll('[data-rp-f-so]').forEach(c=>{ c.hidden=!c.getAttribute('data-rp-f-so').split(' ').includes(tipo); });
  const rot=form.querySelector('[data-rp-f-rot="carga"]'); if(rot) rot.textContent=tipo==='fechado'?'Horas vendidas (opcional)':'Carga de trabalho vendida';
  const d=document.getElementById('rp-f-tipo-dica'); if(d) d.textContent=RP_TIPOS[tipo][2]; const dica=document.getElementById('rp-f-dica'); if(dica) dica.innerHTML=rpDicaTipo(tipo);
}
function rpLeForm(p){
  const v=(id)=>{ const e=document.getElementById(id); return e?String(e.value).trim():''; };
  p.projeto=v('rp-f-projeto'); p.nome=v('rp-f-nome')||(p.projeto?projNome(p.projeto):''); p.cliente=v('rp-f-cliente'); p.inicio=v('rp-f-inicio')||p.inicio;
  p.tipo=RP_TIPOS[v('rp-f-tipo')]?v('rp-f-tipo'):'horas'; const fim=v('rp-f-fim'); p.fim=/^\d{4}-\d{2}-\d{2}$/.test(fim)?fim:''; p.contrato=pcDe(v('rp-f-contrato'))?v('rp-f-contrato'):''; const ct=pcDe(p.contrato);
  p.meses=Math.max(1,Math.min(RP_MAX_MESES,Math.round(Number(v('rp-f-meses'))||1))); if(rpFimValido(p)) p.meses=rpMeses(p).length;   // com fim informado, a duração vem dele
  const modo=v('rp-f-modo'); p.modoCarga=modo==='total'?'total':modo==='mes'?'mes':'dia';
  const carga=Math.max(0,Number(v('rp-f-carga'))||0); if(p.modoCarga==='total') p.cargaTotal=carga; else if(p.modoCarga==='mes') p.cargaMes=carga; else p.cargaDia=carga;
  p.valorHora=Math.max(0,Number(v('rp-f-vh'))||0); p.margemMeta=Math.max(0,Math.min(100,Number(v('rp-f-meta'))||0)); p.obs=v('rp-f-obs');
  p.valorProjeto=Math.max(0,Number(v('rp-f-valor'))||0); p.orcamento=Math.max(0,Number(v('rp-f-orc'))||0); if(!Array.isArray(p.marcos)) p.marcos=[];
  if(!p.projeto) return 'Escolha o projeto do Jira — é a base do plano.'; if(!p.nome) return 'Dê um nome ao plano.'; if(!/^\d{4}-\d{2}-\d{2}$/.test(p.inicio||'')) return 'Informe a data de início.';
  if(fim&&fim<p.inicio) return 'A data de fim precisa ser depois do início.';
  if(p.tipo==='horas'){ if(!carga) return 'Informe a carga de trabalho vendida (horas por dia útil ou total).'; if(!p.valorHora) return 'Informe o valor da hora vendida.'; }
  if(p.tipo==='fechado'&&!p.valorProjeto) return 'Informe o valor do projeto (escopo fechado).';
  if(p.tipo==='interno'&&!p.orcamento) return 'Informe o orçamento de custo do projeto interno.';
  // 🗓 ciclo de faturamento do cliente (só horas abertas): um cliente do cadastro, nenhum, ou "＋ cadastrar" — que só nasce aqui, depois de todas as validações
  if(p.tipo==='horas'){ const cid=v('rp-f-cliente-id');
    if(cid==='__novo'){ if(!p.cliente) return 'Informe o nome do cliente (campo Cliente) para cadastrá-lo com o ciclo de faturamento.';
      const ja=clPorNome(p.cliente); const c=ja||clCria(p.cliente,{ fatFecha:ct?ct.fatFecha:31, fatDia:ct?ct.fatDia:0, ajustes:ct?ct.ajustes:{} }); p.clienteId=c.id;
      if(!ja) toast(`Cliente ${c.nome} cadastrado com o ${ct?'ciclo do contrato '+(ct.consultoria||''):'mês civil'} — ajuste o calendário em 📑 Contratos › 🏢 Clientes.`,'ok'); }
    else if(cid&&clDe(cid)) p.clienteId=cid; else delete p.clienteId;
    p.fatBase=v('rp-f-fatbase')==='apontado'?'apontado':'vendido'; }
  return '';
}
// Redistribui as horas de EXECUÇÃO do cenário para fechar em `alvo` horas (proporcional; sem alocação, nada a fazer).
function rpEscalaExec(p, c, alvo){
  const calc=rpCalc(p,c); const base=calc.exec+calc.terc; if(base<=0) return false; const f=Math.max(0,alvo)/base; let ult=null;   // o terceirizado interno escala junto com a execução
  (c.aloc||[]).forEach(al=>{ if(rpPapel(al)==='gestao') return; Object.keys(al.h||{}).forEach(m=>{ al.h[m]=Math.round((Number(al.h[m])||0)*f*10)/10; if(al.h[m]>0) ult=[al,m]; }); });
  if(ult){ const nc=rpCalc(p,c); const novo=nc.exec+nc.terc; const resto=Math.round((Math.max(0,alvo)-novo)*10)/10; if(resto) ult[0].h[ult[1]]=Math.max(0,Math.round((ult[0].h[ult[1]]+resto)*10)/10); }   // resíduo do arredondamento na última célula
  return true;
}
function rpDistribui(al, meses, total){ const n=meses.length||1; const cada=Math.round(Math.max(0,total)/n*10)/10; al.h={}; meses.forEach(m=>{ al.h[m]=cada; }); }

// ---- listeners delegados desta tela ----
document.getElementById('conteudo').addEventListener('change',(e)=>{
  if(estado.vista!=='rentab') return; const r=estado.rentab; const t=e.target; if(!t) return;
  const p=r.sel?rpPlano(r.sel):null; const gestor=souAprovador();
  if(t.id==='rp-f-tipo'){ rpFormAjustaTipo(); return; }
  if(t.id==='rp-f-contrato'){   // 🤝 o contrato traz o cliente e o valor-hora (sem sobrescrever o que a pessoa digitou)
    const c=pcDe(t.value); const dica=document.getElementById('rp-f-dica'); if(!c){ if(dica) dica.innerHTML=rpDicaTipo((document.getElementById('rp-f-tipo')||{}).value||'horas'); return; }
    const cl=document.getElementById('rp-f-cliente'); if(cl&&(!cl.value||cl.getAttribute('data-auto')==='1')){ cl.value=c.consultoria||''; cl.setAttribute('data-auto','1'); }
    const vh=document.getElementById('rp-f-vh'); if(vh&&(!Number(vh.value)||vh.getAttribute('data-auto')==='1')&&Number(c.valorHora)>0){ vh.value=c.valorHora; vh.setAttribute('data-auto','1'); }
    if(dica) dica.innerHTML=`🤝 Contrato <b>${esc(c.consultoria||'')}</b> (${esc(PC_MODAL[pcModal(c)][1])}): valor-hora ${Number(c.valorHora)>0?fmtBRL(c.valorHora):'não informado'} · fecha dia ${c.fatFecha||31}${c.fatDia?' · nota dia '+c.fatDia:''} · validade ${dataBR(c.inicio)} → ${c.fim?dataBR(c.fim):'sem fim'}${c.conta?' · conta '+esc(c.conta):''}. A receita prevista será quebrada nos períodos de faturamento deste contrato.`; return; }
  if(t.id==='rp-f-cliente-id'){   // 🗓 o cliente escolhido traz o nome (sem sobrescrever o que a pessoa digitou) e a dica do ciclo
    const cl=clDe(t.value); const dica=document.getElementById('rp-f-cl-dica'); if(dica) dica.innerHTML=rpClienteDica(t.value);
    const nm=document.getElementById('rp-f-cliente'); if(cl&&nm&&(!nm.value||nm.getAttribute('data-auto')==='1')){ nm.value=cl.nome||''; nm.setAttribute('data-auto','1'); }
    return; }
  if(t.id==='rp-f-fim'||t.id==='rp-f-meses'||t.id==='rp-f-inicio'){   // fim ⇄ duração: um preenche o outro
    const ini=(document.getElementById('rp-f-inicio')||{}).value||''; const fim=document.getElementById('rp-f-fim'); const ms=document.getElementById('rp-f-meses'); if(!ini||!fim||!ms) return;
    if(t.id==='rp-f-meses'&&Number(ms.value)>0){ const n=Math.max(1,Math.min(RP_MAX_MESES,Math.round(Number(ms.value)))); fim.value=rpFim({inicio:ini,meses:n,fim:''}); }
    else if(fim.value&&fim.value>=ini){ ms.value=rpMeses({inicio:ini,fim:fim.value,meses:1}).length; }
    return; }
  if(t.id==='rp-f-projeto'){   // o projeto é a base: nome vem dele; a categoria sugere o tipo; contrato do Admin sugere valor-hora, horas e cliente
    const nm=document.getElementById('rp-f-nome'); if(nm&&t.value&&(!nm.value||nm.getAttribute('data-auto')==='1')){ nm.value=projNome(t.value); nm.setAttribute('data-auto','1'); }
    const st=document.getElementById('rp-f-tipo'); if(st&&t.value&&(r.novo||st.getAttribute('data-auto')==='1')){ st.value=rpTipoSugerido(t.value); st.setAttribute('data-auto','1'); rpFormAjustaTipo(); }
    const c=(cfg.contratos||[]).find(x=>x&&(x.projetos||[]).includes(t.value)); if(!c) return;
    if(c.clienteId&&clDe(c.clienteId)){ const sc=document.getElementById('rp-f-cliente-id'); if(sc&&!sc.value){ sc.value=c.clienteId; const dc=document.getElementById('rp-f-cl-dica'); if(dc) dc.innerHTML=rpClienteDica(c.clienteId); } }   // 🗓 o contrato da 🏢 já aponta o ciclo do cliente
    const vh=document.getElementById('rp-f-vh'), cg=document.getElementById('rp-f-carga'), md=document.getElementById('rp-f-modo'), dica=document.getElementById('rp-f-dica');
    if(vh&&!Number(vh.value)&&Number(c.valorHora)>0) vh.value=c.valorHora;
    const hvP=ctHorasDoProjeto(c,t.value);   // horas abertas: o alocado a ESTE projeto, não o total do contrato
    if(cg&&md&&(md.value!=='total'||!Number(cg.value))&&hvP>0&&c.tipo!=='ams'&&!(Number(cg.value)>0&&md.value==='dia')){ cg.value=hvP; md.value='total'; }
    if(dica) dica.innerHTML=`💡 Contrato <b>${esc(c.cliente||'')}</b> encontrado: ${Number(c.valorHora)>0?`valor-hora ${fmtBRL(c.valorHora)}`:'sem valor-hora'}${c.tipo==='horas'?(hvP>0?` · ${hvP}h alocadas a este projeto (de ${Number(c.horasContratadas)||0}h do contrato de horas abertas)`:' · contrato de horas abertas ainda sem horas alocadas a este projeto'):(Number(c.horasContratadas)>0?` · ${c.horasContratadas}h contratadas`:'')}. Prefere horas por dia útil? Troque o modo e informe a carga diária.`;
    const cl=document.getElementById('rp-f-cliente'); if(cl&&!cl.value&&c.cliente) cl.value=c.cliente; return; }
  if(!p||!gestor) return;
  const c0=rpCenario(p); const meses=rpMeses(p);
  if(t.hasAttribute('data-rp-cel')){ const [i,m]=t.getAttribute('data-rp-cel').split('|'); const al=(c0.aloc||[])[+i]; if(!al) return;
    al.h=al.h||{}; const v=Number(t.value); if(t.value===''||isNaN(v)) delete al.h[m]; else al.h[m]=Math.max(0,Math.round(v*10)/10); delete al.regra;   // digitou na grade: vira manual
    if(!r.focoCel) r.focoCel=t.getAttribute('data-rp-cel');   // sem navegação por tecla: o foco volta à mesma célula
    rpSalva(p,'aloc',`${rpNome(al.a)} · ${labelMesAbbr(m)} = ${al.h[m]==null?'—':rpH(al.h[m])} (grade)`); renderRentab(); return; }
  // ✎ horas vendidas do mês digitadas à mão (vazio = volta ao cálculo da carga vendida)
  if(t.hasAttribute('data-rp-vend')){ const m=t.getAttribute('data-rp-vend'); const bruto=String(t.value||'').trim();
    if(bruto&&rpVendNum(bruto)==null){ toast('Digite um número igual ou maior que zero — ou deixe em branco para voltar ao cálculo.','warn'); renderRentab(); return; }
    const antes=rpVendManDe(p,m); const n=rpVendManSet(p,m,bruto);
    if(!r.focoVend) r.focoVend=m;   // sem navegação por tecla: o foco volta ao mesmo mês
    if(n===antes){ renderRentab(); return; }
    rpSalva(p,'vend',`${labelMesAbbr(m)}: horas vendidas ${n==null?`de volta ao cálculo (${rpH(rpVendPorMes(p).auto[m]||0)})`:'→ '+rpH(n)}`); renderRentab(); return; }
  // 💰 horas FATURADAS do ciclo digitadas à mão (vazio = volta ao cálculo: as vendidas rateadas no ciclo)
  if(t.hasAttribute('data-rp-fat')){ const m=t.getAttribute('data-rp-fat'); const bruto=String(t.value||'').trim();
    if(bruto&&rpFatNum(bruto)==null){ toast('Digite um número igual ou maior que zero — ou deixe em branco para voltar ao cálculo.','warn'); renderRentab(); return; }
    const antes=rpFatManDe(p,m); const n=rpFatManSet(p,m,bruto);
    if(!r.focoFat) r.focoFat=m;   // sem navegação por tecla: o foco volta ao mesmo ciclo
    if(n===antes){ renderRentab(); return; }
    const auto=(rpPeriodosFat(p).find(P=>P.ym===m)||{}).horasAuto||0;
    rpSalva(p,'fat',`ciclo ${labelMesAbbr(m)}: horas faturadas ${n==null?`de volta ao cálculo (${rpH(auto)})`:'→ '+rpH(n)}`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-tot')){ const al=(c0.aloc||[])[+t.getAttribute('data-rp-tot')]; if(!al) return; delete al.regra; rpDistribui(al,meses,Number(t.value)||0); rpSalva(p,'aloc',`${rpNome(al.a)} · total ${rpH(Number(t.value)||0)} distribuído pelos meses`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-papel')){ const al=(c0.aloc||[])[+t.getAttribute('data-rp-papel')]; if(!al) return; al.papel=rpPapelVal(t.value); rpSalva(p,'aloc',`${rpNome(al.a)} · papel → ${rpPapelRot(al.papel).toLowerCase()}`); renderRentab(); return; }
  // 🔁 valor-hora de repasse do terceirizado interno (vazio / 0 = o projeto paga o custo/h da pessoa)
  if(t.hasAttribute('data-rp-rep')){ const al=(c0.aloc||[])[+t.getAttribute('data-rp-rep')]; if(!al||rpPapel(al)!=='terc') return; const bruto=String(t.value||'').trim();
    if(bruto&&rpRepNum(bruto)==null){ toast('Digite o valor-hora de repasse em R$ (zero ou mais) — ou deixe em branco para o projeto pagar o custo/h da pessoa.','warn'); renderRentab(); return; }
    const antes=Number(al.rep)>0?Number(al.rep):0; const n=bruto?rpRepNum(bruto):0; if(n===antes){ renderRentab(); return; }
    if(n>0) al.rep=n; else delete al.rep;
    rpSalva(p,'aloc',`${rpNome(al.a)} · repasse → ${n>0?fmtBRL(n)+'/h':'custo/h da pessoa (padrão)'}`); renderRentab(); return; }
  if(t.id==='rp-sim-esf'){ const alvo=Math.max(0,(Number(t.value)||0)-rpCalc(p,c0).gestao);   // total inclui a gestão; só a execução é reescalada
    if(rpEscalaExec(p,c0,alvo)){ rpSalva(p,'sim',`esforço total → ${rpH(Number(t.value)||0)}`); renderRentab(); } else toast('Aloque alguém em execução antes de simular o esforço.','warn'); return; }
  if(t.id==='rp-sim-efic'){ const vend=rpVendidas(p); const alvo=vend*(Math.max(1,Number(t.value)||0)/100)-rpCalc(p,c0).gestao; if(rpEscalaExec(p,c0,Math.max(0,alvo))){ rpSalva(p,'sim',`eficiência → ${Math.round(Number(t.value)||0)}% das vendidas`); renderRentab(); } else toast('Aloque alguém em execução antes de simular a eficiência.','warn'); return; }
  if(t.id==='rp-sim-vh'){ p.valorHora=Math.max(0,Number(t.value)||0); rpSalva(p,'sim',`valor-hora → ${fmtBRL(p.valorHora)}`); renderRentab(); return; }
  if(t.id==='rp-sim-valor'){ p.valorProjeto=Math.max(0,Number(t.value)||0); rpSalva(p,'sim',`valor do projeto → ${fmtBRL(p.valorProjeto)}`); renderRentab(); return; }
  if(t.id==='rp-sim-orc'){ p.orcamento=Math.max(0,Number(t.value)||0); rpSalva(p,'sim',`orçamento → ${fmtBRL(p.orcamento)}`); renderRentab(); return; }
  if(t.id==='rp-sim-meta'){ p.margemMeta=Math.max(0,Math.min(100,Number(t.value)||0)); rpSalva(p,'sim',`margem-meta → ${p.margemMeta}%`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-marco-f')){ const [id,campo]=t.getAttribute('data-rp-marco-f').split('|'); const m=rpMarcos(p).find(x=>x.id===id); if(!m) return;
    if(campo==='pct') m.pct=Math.max(0,Math.min(100,Number(t.value)||0)); else if(campo==='data') m.data=/^\d{4}-\d{2}-\d{2}$/.test(t.value)?t.value:''; else if(campo==='epico') m.epico=String(t.value||''); else m.nome=String(t.value||'').trim().slice(0,80);
    rpSalva(p,'marco',`marco "${m.nome||''}" · ${campo==='pct'?'% → '+m.pct+'%':campo==='data'?'data → '+(m.data?dataBR(m.data):'—'):campo==='epico'?'épico → '+(m.epico||'—'):'renomeado'}`); renderRentab(); return; }
});
// Enter numa célula pula para a próxima; setas navegam a grade. Vale para a grade (pessoa × mês) e para a
// linha ✎ Horas vendidas — cada uma navega dentro do próprio grupo (na linha de vendidas ↑/↓ não têm par).
document.getElementById('conteudo').addEventListener('keydown',(e)=>{
  if(estado.vista!=='rentab') return; const t=e.target; if(!t||!t.hasAttribute) return;
  const ehVend=t.hasAttribute('data-rp-vend'), ehFat=t.hasAttribute('data-rp-fat'); if(!ehVend&&!ehFat&&!t.hasAttribute('data-rp-cel')) return;
  if(!['Enter','Tab','ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)) return;
  const attr=ehFat?'data-rp-fat':ehVend?'data-rp-vend':'data-rp-cel';
  const cels=[...document.querySelectorAll(`[${attr}]`)]; const idx=cels.indexOf(t); if(idx<0) return;
  const porLinha=(ehVend||ehFat)?0:(document.querySelectorAll('.rp-grade thead th').length-6);
  const frente=e.key==='Enter'||e.key==='ArrowRight'||(e.key==='Tab'&&!e.shiftKey);
  const alvo=frente?idx+1:(e.key==='ArrowLeft'||e.key==='Tab')?idx-1:e.key==='ArrowDown'?idx+porLinha:idx-porLinha;
  if(!cels[alvo]||alvo===idx) return;
  e.preventDefault(); const foco=cels[alvo].getAttribute(attr);
  if(ehFat) estado.rentab.focoFat=foco; else if(ehVend) estado.rentab.focoVend=foco; else estado.rentab.focoCel=foco;
  t.blur();   // dispara o change (que salva e redesenha, devolvendo o foco à célula-alvo)
  const e2=document.querySelector(`[${attr}="${foco}"]`); if(e2){ e2.focus(); try{ e2.select(); }catch(x){} }
});
document.getElementById('conteudo').addEventListener('click',(e)=>{
  if(estado.vista!=='rentab') return; const r=estado.rentab; const gestor=souAprovador();
  const card=e.target.closest&&e.target.closest('[data-rp-abrir]'); if(card){ r.sel=card.getAttribute('data-rp-abrir'); r.edit=false; renderRentab(); estadoParaURL(); return; }
  const rg=e.target.closest&&e.target.closest('[data-rp-regra]'); if(rg){ if(!gestor) return; const p=rpPlano(r.sel); if(p) rpAbreRegra(p,+rg.getAttribute('data-rp-regra')); return; }
  const t=e.target.closest&&e.target.closest('button'); if(!t) return;
  if(t.hasAttribute('data-rp-hist-tudo')){ const p=rpPlano(r.sel); if(p) rpAbreHistorico(p); return; }
  // 📈 histórico (fotos do servidor): ↻ atualizar / tentar de novo relê as duas fatias; Identificar-se abre a identificação e a leitura segue sozinha
  if(t.hasAttribute('data-rp-hf-reler')||t.hasAttribute('data-rp-hf-retry')){ const p=rpPlano(r.sel); if(!p) return; rpGaranteHist(p,true); if(rpHfSt().histB[p.id]) renderRentab(); return; }
  if(t.hasAttribute('data-rp-hf-id')){ abreIdentidade('ver o histórico (fotos do servidor) deste plano',{ leitura:true, depois:()=>rpReRender() }); return; }
  // ✎ horas vendidas: ↺ devolve o plano inteiro ao cálculo · 🗑 descarta os meses fora do prazo atual
  if(t.hasAttribute('data-rp-vend-limpar')){ const p=rpPlano(r.sel); if(!p||!gestor) return; const n=Object.keys(p.vendMan||{}).length; if(!n) return;
    if(!confirm(`Voltar as horas vendidas de ${n} mês(es) ao cálculo automático (${rpCargaRot(p)})?`)) return;
    p.vendMan={}; rpSalva(p,'vend',`horas vendidas de ${n} mês(es) de volta ao cálculo`); renderRentab(); return; }
  // 🗂 projeto de contrato de parceria: ligar o plano ao contrato · trazer as horas faturadas (alocação + apuração) do contrato
  if(t.hasAttribute('data-rp-fr-ligar')){ const p=rpPlano(r.sel); const c=pcDe(t.getAttribute('data-rp-fr-ligar')); if(!p||!c||!gestor) return;
    p.contrato=c.id; if(!p.cliente) p.cliente=c.consultoria||''; if(!(Number(p.valorHora)>0)&&Number(c.valorHora)>0) p.valorHora=Number(c.valorHora);
    rpSalva(p,'dados',`ligado ao contrato de parceria ${pcCod(c)} ${c.consultoria||''}`); toast(`Plano ligado ao contrato ${pcCod(c)}.`,'ok'); renderRentab(); return; }
  if(t.hasAttribute('data-rp-fr-trazer')){ const p=rpPlano(r.sel); if(!p||!gestor) return; const [cid,fid]=t.getAttribute('data-rp-fr-trazer').split('|'); const c=pcDe(cid); const f=c&&pcFrente(c,fid); if(!f) return;
    const hm=pcFrHorasPorMes(c,fid); const ms=rpMeses(p); const fora=Object.keys(hm).filter(m=>!ms.includes(m)&&hm[m]>0);
    if(!confirm(`Gravar as horas do contrato (${pcFrNome(f)}) como horas vendidas dos ${ms.filter(m=>hm[m]!=null).length} mês(es) do plano que ele cobre?${fora.length?` O contrato tem horas fora do prazo do plano (${fora.map(labelMesAbbr).join(', ')}) — ajuste o início/fim do plano para incluí-las.`:''}`)) return;
    const cob=ms.filter(m=>hm[m]!=null);   // mês que o contrato não cobre fica com as horas do próprio plano
    if(!cob.length){ toast('O contrato não tem horas neste projeto dentro do prazo do plano.','warn'); return; }
    cob.forEach(m=>{ rpVendManSet(p,m,String(Math.round(hm[m]*10)/10)); }); p.vendFonte={ c:c.id, f:fid, em:hojeSP() };
    rpSalva(p,'vend',`horas vendidas trazidas do contrato ${pcCod(c)} › ${pcFrNome(f)}: ${cob.map(m=>labelMesAbbr(m)+' '+rpH(hm[m])).join(' · ')}`); toast('Horas vendidas atualizadas a partir do contrato.','ok'); renderRentab(); return; }
  if(t.hasAttribute('data-rp-fat-limpar')){ const p=rpPlano(r.sel); if(!p||!gestor) return; const n=Object.keys(p.fatMan||{}).length; if(!n) return;
    if(!confirm(`Voltar as horas faturadas de ${n} ciclo(s) ao cálculo automático (as vendidas rateadas em cada ciclo)?`)) return;
    p.fatMan={}; rpSalva(p,'fat',`horas faturadas de ${n} ciclo(s) de volta ao cálculo`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-fat-orf')){ const p=rpPlano(r.sel); if(!p||!gestor) return; const orf=rpFatManOrfaos(p); if(!orf.length) return;
    if(!confirm(`Descartar as horas faturadas digitadas de ${orf.map(labelMesAbbr).join(', ')}? Esses ciclos não existem mais neste plano.`)) return;
    orf.forEach(ym=>{ delete p.fatMan[ym]; });
    rpSalva(p,'fat',`horas faturadas descartadas: ${orf.map(labelMesAbbr).join(', ')}`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-vend-orf')){ const p=rpPlano(r.sel); if(!p||!gestor) return; const orf=rpVendManOrfaos(p); if(!orf.length) return;
    if(!confirm(`Descartar as horas vendidas digitadas de ${orf.map(labelMesAbbr).join(', ')}? Esses meses estão fora do prazo atual do plano.`)) return;
    orf.forEach(ym=>{ delete rpVendMan(p)[ym]; });
    rpSalva(p,'vend',`horas vendidas descartadas: ${orf.map(labelMesAbbr).join(', ')}`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-odoo-sync')){ const p=rpPlano(r.sel); if(p) rpSincronizaOdoo(p,true,t); return; }
  if(t.hasAttribute('data-rp-ct-fat')){ const st=estado.parcerias=estado.parcerias||{}; const id=t.getAttribute('data-rp-ct-fat'); st.destaque=id; st.aba={ id, qual:'fat' }; st.novo=false; st.editId=null; st.rasc=null; vaiPara('parcerias'); return; }
  if(t.hasAttribute('data-rp-voltar')){ r.sel=''; r.edit=false; r.novo=false; renderRentab(); estadoParaURL(); return; }
  if(t.hasAttribute('data-rp-cen')){ const p=rpPlano(r.sel); if(!p) return; p.cenario=t.getAttribute('data-rp-cen'); if(gestor) rpSalva(p); renderRentab(); return; }
  if(!gestor) return;
  // 🗓 migração: grava o fechamento, o dia da nota e os ciclos ajustados do CLIENTE no contrato ligado (o Odoo do contrato lê o contrato)
  if(t.hasAttribute('data-rp-cl-para-ct')){ const [cid,tid]=t.getAttribute('data-rp-cl-para-ct').split('|'); const cl=clDe(cid), ct=pcDe(tid); const p=rpPlano(r.sel); if(!cl||!ct||!p) return;
    const odoo=typeof pcOdoo==='function'&&pcOdoo(ct);
    if(!confirm(`Copiar o ciclo do cliente ${cl.nome} (${clFechaRot(cl)}, ${clNotaRot(cl)}${clNAjustes(cl)?`, ${clNAjustes(cl)} ciclo(s) ajustado(s)`:''}) para o contrato ${pcCod(ct)} ${ct.consultoria||''}?\n\nO contrato passa a fechar igual ao cliente — o que ele tinha (fecha dia ${ct.fatFecha||31}, nota dia ${ct.fatDia||0}, ${clNAjustes(ct)} ciclo(s) ajustado(s)) é substituído.${odoo?'\n\nEste contrato tem ordem de venda no Odoo: os itens já criados não mudam sozinhos, mas os períodos que ainda não foram gerados seguem as novas datas.':''}`)) return;
    const antes=`fecha dia ${ct.fatFecha||31}, nota dia ${ct.fatDia||0}, ${clNAjustes(ct)} ajuste(s)`;
    ct.fatFecha=clFechaDia(cl); ct.fatDia=Math.max(0,Math.min(31,Math.round(Number(cl.fatDia)||0))); ct.ajustes=clCopiaAjustes(cl.ajustes);
    pcLog(ct,'ciclo',`ciclo copiado do cliente ${cl.nome}: ${clFechaRot(cl)}, ${clNotaRot(cl)}, ${clNAjustes(cl)} ciclo(s) ajustado(s) (antes: ${antes})`);
    rpSalva(p,'contrato',`ciclo do cliente ${cl.nome} copiado para o contrato ${pcCod(ct)} ${ct.consultoria||''}`); toast(`Ciclo de ${cl.nome} copiado para o contrato ${pcCod(ct)}.`,'ok'); renderRentab(); return; }
  if(t.hasAttribute('data-rp-novo')){ r.novo=true; r.rasc=rpNovoPlano(); renderRentab(); return; }
  if(t.id==='rp-f-cancelar'){ r.novo=false; r.edit=false; r.rasc=null; renderRentab(); return; }
  if(t.id==='rp-f-salvar'){ const fb=document.getElementById('rp-f-fb');
    if(r.novo){ const p=r.rasc||rpNovoPlano(); const erro=rpLeForm(p); if(erro){ if(fb){ fb.hidden=false; fb.className='ap-fb err'; fb.textContent=erro; } return; }
      p.criadoEm=hojeSP(); p.criadoPor=pcQuem().nome; rpReaplicaRegras(p); rpPlanos().push(p); r.novo=false; r.rasc=null; r.sel=p.id;
      rpSalva(p,'criou',`${RP_TIPOS[rpTipo(p)][1]} · ${p.projeto} · ${dataBR(p.inicio)} → ${dataBR(rpFim(p))}${rpContrato(p)?' · contrato '+(rpContrato(p).consultoria||''):''}`); toast('Plano criado. Agora aloque as pessoas no cenário Base.','ok'); renderRentab(); estadoParaURL(); return; }
    const p=rpPlano(r.sel); if(!p) return; const antes=JSON.parse(JSON.stringify(p)); const erro=rpLeForm(p); if(erro){ if(fb){ fb.hidden=false; fb.className='ap-fb err'; fb.textContent=erro; } return; }
    rpReaplicaRegras(p);   // prazo/datas mudaram → as alocações por regra acompanham
    const dif=rpDiff(antes,p); r.edit=false; rpSalva(p,'editou',dif.length?dif.join('; '):'dados salvos sem mudança'); renderRentab(); return; }
  const p=rpPlano(r.sel); if(!p) return; const c0=rpCenario(p); const meses=rpMeses(p);
  if(t.hasAttribute('data-rp-editar')){ r.edit=!r.edit; renderRentab(); return; }
  if(t.hasAttribute('data-rp-dup')){ const n=JSON.parse(JSON.stringify(p)); n.id=rpId('rp'); n.nome=(p.nome||'Plano')+' (cópia)'; n.criadoEm=hojeSP(); n.criadoPor=pcQuem().nome; n.hist=[]; n.odoo=null;   // a cópia não herda a ordem de venda
    n.cenarios.forEach(x=>{ x.id=rpId('cn'); }); n.cenario=n.cenarios[0].id; rpPlanos().push(n); r.sel=n.id; rpSalva(n,'criou',`duplicado do plano "${p.nome||''}"`); renderRentab(); estadoParaURL(); return; }
  if(t.hasAttribute('data-rp-del')){ if(!confirm(`Excluir o plano "${p.nome}" e todos os cenários?`)) return; cfg.rentab.planos=rpPlanos().filter(x=>x.id!==p.id); r.sel=''; salvaCfg(); renderRentab(); estadoParaURL(); return; }
  if(t.hasAttribute('data-rp-cen-novo')){ const c=rpNovoCenario('Cenário '+((p.cenarios||[]).length+1)); p.cenarios.push(c); p.cenario=c.id; rpSalva(p,'cenario',`novo cenário "${c.nome}"`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-cen-dup')){ const c=JSON.parse(JSON.stringify(c0)); c.id=rpId('cn'); c.nome=(c0.nome||'Cenário')+' (cópia)'; p.cenarios.push(c); p.cenario=c.id; rpSalva(p,'cenario',`cenário "${c0.nome||''}" duplicado em "${c.nome}"`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-cen-ren')){ const n=prompt('Nome do cenário:',c0.nome||''); if(n==null) return; const antigo=c0.nome; c0.nome=String(n).trim().slice(0,40)||c0.nome; rpSalva(p,'cenario',`cenário "${antigo||''}" renomeado para "${c0.nome}"`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-cen-del')){ if((p.cenarios||[]).length<2) return; if(!confirm(`Excluir o cenário "${c0.nome}"?`)) return; p.cenarios=p.cenarios.filter(x=>x.id!==c0.id); p.cenario=p.cenarios[0].id; rpSalva(p,'cenario',`cenário "${c0.nome||''}" excluído`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-rm')){ const i=+t.getAttribute('data-rp-rm'); const al=(c0.aloc||[])[i]; c0.aloc=(c0.aloc||[]).filter((x,j)=>j!==i); rpSalva(p,'aloc',`✕ ${al?rpNome(al.a):'pessoa'} tirada do cenário "${c0.nome||''}"`); renderRentab(); return; }
  if(t.id==='rp-add'){ const a=(document.getElementById('rp-add-pessoa')||{}).value||''; if(!a){ toast('Escolha uma pessoa.','warn'); return; }
    const papel=rpPapelVal((document.getElementById('rp-add-papel')||{}).value); const h=Number((document.getElementById('rp-add-h')||{}).value)||0; if(!(h>0)){ toast('Informe a dedicação (ex.: 50 = metade do dia).','warn'); return; }
    const modo=(document.getElementById('rp-add-modo')||{}).value||'pct'; let de=(document.getElementById('rp-add-de')||{}).value||'', ate=(document.getElementById('rp-add-ate')||{}).value||''; if(de&&ate&&ate<de){ const x=de; de=ate; ate=x; }
    const al={ a, papel, h:{}, regra:{ modo:['pct','dia','mes','total'].includes(modo)?modo:'pct', v:h, de, ate } }; rpAplicaRegra(p,al); c0.aloc=c0.aloc||[]; c0.aloc.push(al);
    rpSalva(p,'aloc',`＋ ${rpNome(a)} · ${rpRegraRot(al)} (${rpPapelCurto(papel)}) no cenário "${c0.nome||''}"`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-real-retry')){ delete r.tempoErro[t.getAttribute('data-rp-real-retry')]; renderRentab(); return; }
  // marcos de faturamento (escopo fechado)
  if(t.id==='rp-marco-add'){ const nome=((document.getElementById('rp-marco-nome')||{}).value||'').trim(); const data=(document.getElementById('rp-marco-data')||{}).value||''; const pct=Number((document.getElementById('rp-marco-pct')||{}).value); const epico=(document.getElementById('rp-marco-epico')||{}).value||'';
    if(!nome){ toast('Dê um nome ao marco.','warn'); return; } if(!/^\d{4}-\d{2}-\d{2}$/.test(data)){ toast('Informe a data do marco.','warn'); return; }
    const M=rpMarcosCalc(p,1); const resto=Math.max(0,100-M.pctTot); const pf=isNaN(pct)||pct<=0?resto:Math.max(0,Math.min(100,pct));
    rpMarcos(p).push({ id:rpId('mk'), nome:nome.slice(0,80), data, pct:Math.round(pf*100)/100, epico, status:'previsto' }); rpSalva(p,'marco',`＋ marco "${nome.slice(0,80)}" · ${dataBR(data)} · ${Math.round(pf*100)/100}%`); renderRentab(); return; }
  if(t.id==='rp-marco-epicos'){ const f=estado.projetos&&estado.projetos.fichas&&estado.projetos.fichas[p.projeto]; const eps=((f&&f.epicos)||[]).slice().sort((a,b)=>(a.fim||a.vencFilhos||'9999').localeCompare(b.fim||b.vencFilhos||'9999')); if(!eps.length){ toast('A ficha do projeto ainda não carregou.','warn'); return; }
    const ja=new Set(rpMarcos(p).map(m=>m.epico)); const novos=eps.filter(e=>!ja.has(e.k)); if(!novos.length){ toast('Todos os épicos já têm marco.','warn'); return; }
    const livre=Math.max(0,100-rpMarcosCalc(p,1).pctTot); const cada=Math.round(livre/novos.length*100)/100;
    novos.forEach(e=>rpMarcos(p).push({ id:rpId('mk'), nome:String(e.resumo||e.k).slice(0,80), data:e.fim||e.vencFilhos||rpFim(p), pct:cada, epico:e.k, status:e.sc==='done'?'previsto':'previsto' }));
    rpSalva(p,'marco',`${novos.length} marco(s) criado(s) a partir dos épicos`); toast(`${novos.length} marco(s) criado(s) a partir dos épicos — ajuste datas e percentuais.`,'ok'); renderRentab(); return; }
  if(t.hasAttribute('data-rp-marco-rm')){ const id=t.getAttribute('data-rp-marco-rm'); const m=rpMarcos(p).find(x=>x.id===id); p.marcos=rpMarcos(p).filter(x=>x.id!==id); rpSalva(p,'marco',`✕ marco "${m?m.nome||'':''}" removido`); renderRentab(); return; }
  if(t.hasAttribute('data-rp-marco-fat')){ const m=rpMarcos(p).find(x=>x.id===t.getAttribute('data-rp-marco-fat')); if(!m) return; if(m.status==='faturado'){ m.status='previsto'; delete m.faturadoEm; } else { m.status='faturado'; m.faturadoEm=hojeSP(); } rpSalva(p,'marco',`marco "${m.nome||''}" → ${m.status==='faturado'?'faturado':'previsto'}`); renderRentab(); return; }
  // ordem de venda no Odoo (horas abertas): um item por período de faturamento
  if(t.hasAttribute('data-rp-odoo')){ rpCriaCotacaoOdoo(p, t); return; }
  if(t.hasAttribute('data-rp-odoo-limpar')){ if(!confirm('Esquecer o vínculo com a ordem de venda do Odoo? (ela continua existindo lá)')) return; const nome=p.odoo&&(p.odoo.name||('#'+p.odoo.id)); p.odoo=null; delete (r.syncErro||{})[p.id]; rpSalva(p,'odoo',`vínculo com a ordem ${nome||''} esquecido`); renderRentab(); return; }
});
// Modal da regra de alocação (% do dia · h/dia · h/mês · total, num período de datas).
document.getElementById('modal-body').addEventListener('click',(e)=>{
  if(estado.vista!=='rentab') return; const t=e.target.closest&&e.target.closest('button'); if(!t) return; const p=rpPlano(estado.rentab.sel); if(!p||!souAprovador()) return;
  if(t.hasAttribute('data-rp-rg-fechar')){ fechaModal(); return; }
  if(t.hasAttribute('data-rp-rg-limpar')){ const al=(rpCenario(p).aloc||[])[+t.getAttribute('data-rp-rg-limpar')]; if(al){ delete al.regra; rpSalva(p,'aloc',`${rpNome(al.a)} · regra removida (horas mantidas na grade)`); } fechaModal(); renderRentab(); return; }
  if(t.hasAttribute('data-rp-rg-aplicar')){ const al=(rpCenario(p).aloc||[])[+t.getAttribute('data-rp-rg-aplicar')]; if(!al) return; const v=Number((document.getElementById('rp-rg-v')||{}).value)||0; const modo=(document.getElementById('rp-rg-modo')||{}).value||'pct'; let de=(document.getElementById('rp-rg-de')||{}).value||'', ate=(document.getElementById('rp-rg-ate')||{}).value||''; if(de&&ate&&ate<de){ const x=de; de=ate; ate=x; }
    if(!(v>0)){ toast('Informe a dedicação.','warn'); return; } al.regra={ modo:['pct','dia','mes','total'].includes(modo)?modo:'pct', v, de, ate }; rpAplicaRegra(p,al); rpSalva(p,'aloc',`${rpNome(al.a)} · ${rpRegraRot(al)} (${rpPapelCurto(al.papel)})`); fechaModal(); renderRentab(); return; }
});
// Cria no Odoo (Vendas) uma cotação em rascunho com UM ITEM POR PERÍODO DE FATURAMENTO do plano de horas abertas
// (períodos do 🤝 contrato ou mês civil). Usa a identidade do Jira da pessoa só para o servidor confirmar quem
// pediu; a escrita no Odoo é pela conta de serviço. Os ids dos itens ficam no plano para a sincronização.
function rpCriaCotacaoOdoo(p, btn, parceiroId){
  const id=idApontar(); if(!id){ abreIdentidade(); return; }
  const c=rpCalc(p,rpCenario(p)); if(c.tipo!=='horas'||!(c.receita>0)){ toast('A ordem de venda usa a receita prevista de um plano de horas abertas.','warn'); return; }
  const fb=document.getElementById('rp-odoo-fb'); const diz=(cls,html)=>{ if(fb){ fb.hidden=false; fb.className='ap-fb '+cls; fb.innerHTML=html; } };
  const ct=rpContrato(p); const per=rpPeriodosFat(p,c).filter(P=>P.horas>0); const cliente=p.cliente||(ct?ct.consultoria:'')||'';
  const linhas=per.map(P=>({ mes:P.ym, de:P.iniPlano, ate:P.fimPlano, nota:P.nota, descricao:`${p.nome||projNome(p.projeto)} — consultoria ${dataBR(P.iniPlano)} a ${dataBR(P.fimPlano)} (${Math.round(P.horas*10)/10}h × ${fmtBRL(c.vh)}) · nota ${dataBR(P.nota)}`, qtd:Math.round(P.horas*100)/100, unitario:c.vh }));
  const rot='🧾 Criar ordem de venda no Odoo — um item por período'; if(btn){ btn.disabled=true; btn.textContent='⏳ Criando a ordem no Odoo…'; }
  fetch('/api/resumo?acao=odoo-venda',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ planoId:p.id, nome:p.nome, cliente, projeto:p.projeto, inicio:p.inicio, fim:rpFim(p), linhas, obs:p.obs||'',
      contrato:ct?{ consultoria:ct.consultoria||'', conta:ct.conta||'', fatFecha:ct.fatFecha||31, fatDia:ct.fatDia||0, modalidade:PC_MODAL[pcModal(ct)][1] }:null, parceiroId:parceiroId||null, email:id.email, token:id.token })})
    .then(r=>r.json()).then(j=>{
      if(j&&j.ok){ const itens=Array.isArray(j.itens)?j.itens.map((x,i)=>({ id:x.id, ym:x.mes||(linhas[i]&&linhas[i].mes)||'', qtd:Number(x.qtd)||0 })).filter(x=>x.id):[];
        const ci=rpCiclosDe(p);   // 🗓 de onde vieram os períodos desta ordem — se mudarem, a tela avisa (a ordem não se recria sozinha)
        p.odoo={ id:j.id, name:j.name||'', url:j.url||'', em:new Date().toISOString(), por:id.nome||id.email, total:j.total||c.receita, linhas:linhas.length, itens, ciclo:{ f:ci.fonte, id:(ci.obj&&ci.obj.id)||'', sig:rpSigPeriodos(per) }, sync:null }; delete (estado.rentab.syncErro||{})[p.id];
        rpSalva(p,'odoo',`ordem de venda ${j.name||('#'+j.id)} criada no Odoo — ${linhas.length} item(ns) por período, ${fmtBRL(j.total||c.receita)}${ct?' · contrato '+(ct.consultoria||''):''}`); toast(`Cotação ${j.name||''} criada no Odoo (rascunho, ${linhas.length} item(ns)).`,'ok'); renderRentab(); return; }
      if(j&&Array.isArray(j.escolher)&&j.escolher.length){ diz('warn',`Mais de um cliente no Odoo parece com <b>${esc(cliente)}</b> — escolha: <select id="rp-odoo-parc">${j.escolher.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select> <button class="btn primario" data-rp-odoo-parc="1">Criar com este cliente</button>`); if(btn){ btn.disabled=false; btn.textContent=rot; } return; }
      diz('err',`⚠ ${esc((j&&j.erro)||'Não foi possível criar a ordem de venda.')}${j&&j.dica?`<div class="muted small">${esc(j.dica)}</div>`:''}`); if(btn){ btn.disabled=false; btn.textContent=rot; }
    }).catch(e=>{ diz('err','⚠ '+esc(humanizaErro(e))); if(btn){ btn.disabled=false; btn.textContent=rot; } });
}
document.getElementById('conteudo').addEventListener('click',(e)=>{
  if(estado.vista!=='rentab') return; const t=e.target.closest&&e.target.closest('[data-rp-odoo-parc]'); if(!t) return;
  const p=rpPlano(estado.rentab.sel); const sel=document.getElementById('rp-odoo-parc'); if(!p||!sel||!souAprovador()) return;
  rpCriaCotacaoOdoo(p, document.querySelector('[data-rp-odoo]'), Number(sel.value)||null);
});
// 📖 o glossário lembra se estava aberto (cada ação redesenha a tela): o evento `toggle` não borbulha, por isso a captura.
document.getElementById('conteudo').addEventListener('toggle',(e)=>{ const d=e.target; if(d&&d.classList&&d.classList.contains('rp-glossario')) estado.rentab.glosAberto=d.open; },true);
