// Jira Insights · 16b · 🤝 CONTRATOS DE PARCERIA — cadastro dos contratos com as consultorias parceiras
// (quem contrata a Dexterity), pedido de 2026-09-13.
// ===========================================================================
// Cada contrato guarda: a CONSULTORIA, a MODALIDADE (⏱ horas abertas · 🛠️ atendimento AMS · 📦 demanda com
// horas fechadas), a VALIDADE (início/fim), o VALOR DA HORA negociada, o PERÍODO DE AVISO (dias de aviso
// prévio para encerrar/renovar), o PERÍODO DE FATURAMENTO — o dia em que o período fecha ("até o dia 25")
// e o DIA DA NOTA — ambos AJUSTÁVEIS MÊS A MÊS (cfg.parcerias[].ajustes['AAAA-MM']) — e a CONTA BANCÁRIA de
// recebimento. Tudo mora em cfg.parcerias (config compartilhada); quem se identificou no painel edita
// (PC_SO_GESTORES religa a restrição aos gestores).
// 📅 CICLOS DE FATURAMENTO COM INÍCIO E FIM PRÓPRIOS (pedido de 2026-10-05): cada ciclo (chave AAAA-MM) pode ter as
// datas digitadas no 📅 — "25/08 → 25/09", "20/10 → 21/11" —, sem se prender ao mês civil. O modelo continua o mesmo:
// o ciclo é definido pelo FIM (`ajustes[ym].fecha`) e começa no dia seguinte ao fim do anterior; por isso editar o
// INÍCIO de um ciclo grava o fim do ciclo anterior (pcCicloAjusta). Os ciclos são contíguos: nenhum dia fica fora.
// 📆 PREVISÃO DIÁRIA POR PROJETO (mesmo pedido): dentro de cada ciclo, cada projeto aceita as horas previstas DIA A DIA
// (`c.diario[frente][AAAA-MM-DD] = h`) — 4h num dia, 6h noutro —; o total do projeto no ciclo é a soma dos dias
// (pcFrPrevisto = automático dos trechos + Σ(digitado − automático do dia)). É PREVISÃO: a ✔ apuração (horas
// aprovadas no parceiro) continua separada e é ela que vai para a nota quando existe.
// A 💹 Rentabilidade liga cada plano de horas abertas a um contrato: cliente e valor-hora vêm dele e a receita
// prevista é quebrada nos PERÍODOS DE FATURAMENTO do contrato — um item da ordem de venda no Odoo por período.
// Regra do período: o período do mês M vai do dia seguinte ao fechamento de M−1 até o fechamento de M; a nota
// sai no "dia da nota" do próprio mês (se ≥ fechamento) ou do mês seguinte (se < fechamento).
// Helpers de outros módulos (souAprovador, salvaCfg, ehUtil/ehFeriado, rpPlanos…) só em tempo de render.
// ===========================================================================
const PC_MODAL={ horas:['⏱','Horas abertas','o cliente paga as horas trabalhadas ao valor-hora negociado, por período de faturamento'],
  ams:['🛠️','Atendimento AMS','pacote de horas por ciclo (a apuração do banco de horas fica na aba AMS / Contratos do Admin)'],
  fechado:['📦','Demanda com horas fechadas','escopo e horas fechados por demanda; o valor-hora é a referência para precificar'] };
function pcLista(){ if(!Array.isArray(cfg.parcerias)) cfg.parcerias=[]; return cfg.parcerias; }
function pcDe(id){ return id?pcLista().find(c=>c&&c.id===id)||null:null; }
function pcModal(c){ return PC_MODAL[c&&c.modalidade]?c.modalidade:'horas'; }
// 🔓 Quem pode GERIR os contratos (pedido do usuário, 2026-09-30: "dê acesso para todo mundo; depois bloqueamos no
// futuro"): TODO MUNDO identificado no painel (⏱ Apontar: e-mail + token do Jira) edita, exclui e gerencia. O servidor já
// exige essa identidade para gravar a config compartilhada, então sem ela não há o que abrir — a tela explica e leva ao
// ⏱ Apontar. Para voltar a restringir aos gestores (cfg.gestores), basta PC_SO_GESTORES=true: todos os pontos da
// 🤝 Parcerias (16b) e do 🧾 Odoo do contrato (16c) passam por pcPodeEditar().
const PC_SO_GESTORES=false;
function pcPodeEditar(){ return PC_SO_GESTORES ? souAprovador() : !!idApontar(); }
// Quem está mexendo (identidade do ⏱ Apontar) — só o nome/e-mail, para o histórico.
function pcQuem(){ const id=idApontar()||{}; return { nome:String(id.nome||id.email||'alguém').trim(), email:String(id.email||'') }; }
function pcNovo(){ const h=hojeSP(); return { id:'pc'+Date.now().toString(36)+Math.random().toString(36).slice(2,6), consultoria:'', modalidade:'horas', inicio:h.slice(0,7)+'-01', fim:'', valorHora:0, avisoDias:30, fatFecha:25, fatDia:30, prazoReceb:30, conta:'', contato:'', obs:'', pasta:'', docs:[], frentes:[], equipe:[], ajustes:{}, hist:[] }; }
// 💰 Prazo de recebimento (dias corridos depois da nota) — vazio/inválido = 30. Base do 💰 fluxo de caixa.
function pcPrazo(c){ const s=c&&c.prazoReceb; if(s==null||String(s).trim()==='') return 30; const n=Math.round(Number(s)); return (isFinite(n)&&n>=0)?Math.min(n,365):30; }
// ---- datas ----
function pcUltimoDia(ym){ const y=+ym.slice(0,4), m=+ym.slice(5,7); return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10); }
function pcDiaNoMes(ym, dia){ const u=pcUltimoDia(ym); const d=Math.max(1,Math.min(31,Math.round(Number(dia)||31))); const dd=Math.min(d,+u.slice(8,10)); return `${ym}-${String(dd).padStart(2,'0')}`; }
function pcYmSoma(ym, n){ let y=+ym.slice(0,4), m=+ym.slice(5,7)+n; while(m>12){ m-=12; y++; } while(m<1){ m+=12; y--; } return `${y}-${String(m).padStart(2,'0')}`; }
function pcDias(a,b){ if(!a||!b) return 0; return Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/86400000); }
function pcDiasUteis(de, ate){ if(!de||!ate||ate<de) return 0; let n=0, d=de, g=0; while(d<=ate&&g++<800){ if(ehUtil(d)&&!ehFeriado(d)) n++; d=proxDia(d); } return n; }
const pcData=(s)=>/^\d{4}-\d{2}-\d{2}$/.test(s||'');
function pcAjuste(c, ym){ const a=c&&c.ajustes&&c.ajustes[ym]; return a&&typeof a==='object'?a:null; }
// Fechamento do período de faturamento do mês ym: ajuste do mês ou o dia padrão do contrato (31 = último dia).
function pcFechamento(c, ym){ const a=pcAjuste(c,ym); if(a&&pcData(a.fecha)) return a.fecha; return pcDiaNoMes(ym, c.fatFecha||31); }
// Dia da nota do mês ym: ajuste do mês; senão o dia de faturamento no próprio mês (≥ fechamento) ou no seguinte.
function pcNota(c, ym){ const a=pcAjuste(c,ym); if(a&&pcData(a.nota)) return a.nota; const fd=Math.round(Number(c.fatDia)||0); const fecha=pcFechamento(c,ym); if(!fd) return fecha;
  const d=pcDiaNoMes(ym,fd); return d>=fecha?d:pcDiaNoMes(pcYmSoma(ym,1),fd); }
function pcPeriodo(c, ym){ const fim=pcFechamento(c,ym); let ini=proxDia(pcFechamento(c,pcYmSoma(ym,-1))); if(ini>fim) ini=fim; return { ym, ini, fim, nota:pcNota(c,ym), ajustado:!!pcAjuste(c,ym) }; }
// Períodos de faturamento que cobrem [de, ate] — recortados nas pontas (iniPlano/fimPlano).
function pcPeriodos(c, de, ate){ const out=[]; if(!pcData(de)||!pcData(ate)||ate<de) return out; let ym=de.slice(0,7); if(pcFechamento(c,ym)<de) ym=pcYmSoma(ym,1); let g=0;
  while(g++<60){ const P=pcPeriodo(c,ym); if(P.ini>ate) break; out.push({ ...P, iniPlano:P.ini<de?de:P.ini, fimPlano:P.fim>ate?ate:P.fim, recortado:P.ini<de||P.fim>ate }); ym=pcYmSoma(ym,1); }
  return out; }
// ---- 📅 ciclos de faturamento (pedido de 2026-10-05: "informar manualmente as datas de início e fim de cada ciclo") ----
// Os ciclos que a tela mostra (📅 calendário e o seletor da 📆 previsão diária): do 1º ciclo do contrato (até 18 meses
// para trás) a 12 meses à frente, ou até o fim do contrato — no máximo 36.
function pcCiclosLista(c, hoje){ const h=hoje||hojeSP(); let ym=pcYmSoma(h.slice(0,7),-1); const piso=pcYmSoma(h.slice(0,7),-18);
  if(pcData(c.inicio)){ const y0=pcYmDaData(c,c.inicio); ym=y0<piso?piso:y0; }
  let fim=pcYmSoma(h.slice(0,7),12); if(pcData(c.fim)){ const yf=pcYmDaData(c,c.fim); if(yf>fim) fim=yf; }
  const out=[]; let g=0; while(ym<=fim&&g++<36){ out.push(ym); ym=pcYmSoma(ym,1); } return out; }
// Grava uma data do ciclo `ym`: 'fecha' (o fim), 'ini' (o início = o fim do ciclo ANTERIOR, no dia anterior) ou 'nota'.
// Devolve '' quando gravou ou a mensagem do que impede — os ciclos são contíguos, então o fim de um ciclo precisa ficar
// depois do fim do anterior e antes do fim do seguinte. Não grava a config: quem chama faz salvaCfg().
function pcCicloAjusta(c, ym, campo, val){
  if(!pcData(val)) return 'Data inválida.'; if(!c.ajustes||typeof c.ajustes!=='object') c.ajustes={};
  const grava=(y, k, v, padrao)=>{ const a=c.ajustes[y]||{}; if(v===padrao) delete a[k]; else a[k]=v; if(Object.keys(a).length) c.ajustes[y]=a; else delete c.ajustes[y]; };
  if(campo==='nota'){ grava(ym,'nota',val,pcNota({ ...c, ajustes:{ ...c.ajustes, [ym]:{ ...(c.ajustes[ym]||{}), nota:'' } } },ym)); return ''; }
  const yA=campo==='ini'?pcYmSoma(ym,-1):ym;                       // o ciclo cujo FIM vai mudar
  const fecha=campo==='ini'?pcMaisDias(val,-1):val;                 // início = fim do anterior + 1 dia
  const antes=pcFechamento(c,pcYmSoma(yA,-1)), depois=pcFechamento(c,pcYmSoma(yA,1));
  if(fecha<=antes) return `${campo==='ini'?'O início de '+labelMesAbbr(ym):'O fim de '+labelMesAbbr(ym)} precisa ficar depois do fim de ${labelMesAbbr(pcYmSoma(yA,-1))} (${dataBR(antes)}) — ajuste primeiro o ciclo anterior.`;
  if(fecha>=depois) return `${campo==='ini'?'O início de '+labelMesAbbr(ym)+' precisa ficar até o fim dele':'O fim de '+labelMesAbbr(ym)+' precisa ficar antes do fim de '+labelMesAbbr(pcYmSoma(yA,1))} (${dataBR(depois)})${campo==='ini'?'':' — ajuste primeiro o ciclo seguinte'}.`;
  grava(yA,'fecha',fecha,pcDiaNoMes(yA,c.fatFecha||31)); return '';
}
// Situação do contrato hoje: futuro · vigente · a vencer (dentro do período de aviso) · encerrado.
function pcStatus(c){ const h=hojeSP(); const fim=pcData(c.fim)?c.fim:''; const aviso=Math.max(0,Math.round(Number(c.avisoDias)||0)); const avisoAte=fim?voltaDias(fim,aviso):'';
  if(pcData(c.inicio)&&h<c.inicio) return { k:'futuro', rot:'Começa em '+dataBR(c.inicio), avisoAte };
  if(fim&&h>fim) return { k:'encerrado', rot:'Encerrado em '+dataBR(fim), avisoAte };
  if(fim&&avisoAte&&h>=avisoAte) return { k:'avencer', rot:`Vence em ${pcDias(h,fim)} dia(s)`, avisoAte, avisoPassou:h>avisoAte };
  return { k:'vigente', rot:fim?'Vigente':(c.semFim?'Vigente (prazo indeterminado)':'Vigente (sem fim definido)'), avisoAte }; }
// Histórico do contrato (quem gravou/alterou o quê) — mesmo formato do plano de rentabilidade.
function pcLog(c, o, d){ if(!Array.isArray(c.hist)) c.hist=[]; const q=pcQuem(); c.hist.push({ em:new Date().toISOString().slice(0,16), por:q.nome, o, d:String(d||'').slice(0,240) }); if(c.hist.length>40) c.hist=[c.hist[0]].concat(c.hist.slice(-39)); c.atualizadoEm=hojeSP(); c.atualizadoPor=q.nome; }
function pcQuando(em){ if(!em) return ''; const d=new Date(em.length===16?em+':00Z':em); if(isNaN(d)) return em; return d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}); }
const PC_CAMPOS={ consultoria:'consultoria', modalidade:'modalidade', inicio:'início', fim:'fim', valorHora:'valor-hora', avisoDias:'aviso (dias)', fatFecha:'fechamento (dia)', fatDia:'nota (dia)', prazoReceb:'recebimento (dias após a nota)', retPct:'retenção na fonte (%)', conta:'conta', semFim:'prazo indeterminado', contato:'contato', obs:'obs.', pasta:'pasta do contrato' };
function pcDiff(a, b){ const out=[]; Object.keys(PC_CAMPOS).forEach(k=>{ const x=a[k]==null?'':String(a[k]), y=b[k]==null?'':String(b[k]); if(x!==y) out.push(`${PC_CAMPOS[k]}: ${x||'—'} → ${y||'—'}`); }); return out; }
// Planos da 💹 Rentabilidade ligados a este contrato.
function pcPlanosDe(id){ const r=cfg.rentab&&Array.isArray(cfg.rentab.planos)?cfg.rentab.planos:[]; return r.filter(p=>p&&p.contrato===id); }
function pcContas(){ const s=new Set(); pcLista().forEach(c=>{ if(c.conta) s.add(c.conta); }); return [...s]; }
function pcId(pre){ return pre+Date.now().toString(36)+Math.random().toString(36).slice(2,6); }
// 🔖 Código visível do contrato de parceria (PC-001…) — mesma regra do 🏢 Clientes (ctCod/ctProxCod, módulo 16).
const pcCod=(c)=>ctCod(pcLista(), c, 'PC', 'pcSeq');
// ⧉ Duplicar: vira o RASCUNHO de um contrato novo (só grava em "Cadastrar contrato"). Vem a configuração — modalidade,
// valores, faturamento, conta, contato, pasta e documentos, equipe com os trechos, rateio padrão —; ficam de fora o que
// é da vida DESTE contrato: a ordem de venda no Odoo, as horas extras, a previsão digitada (por período e a 📆 diária),
// os ajustes de datas e o histórico. Ids novos para documentos, recursos e trechos (os da cópia não podem colidir com os do original).
function pcCopia(c){ const x=JSON.parse(JSON.stringify(c||{}));
  ['odoo','extras','prev','diario','ajustes','rateios','apur','odooDesde','hist','cod','criadoEm','criadoPor','atualizadoEm','atualizadoPor'].forEach(k=>{ delete x[k]; });
  x.id=pcId('pc'); x.ajustes={}; x.hist=[]; x.consultoria=(String(c.consultoria||'').trim()+' (cópia)').slice(0,120);
  x.docs=(Array.isArray(x.docs)?x.docs:[]).map(d=>Object.assign({}, d, { id:pcId('dc') }));
  const frIds={}; x.frentes=(Array.isArray(x.frentes)?x.frentes:[]).filter(f=>f&&f.id).map(f=>{ const n=pcId('fr'); frIds[f.id]=n; const q=Object.assign({}, f, { id:n });
    if(q.jira&&typeof q.jira==='object'){ const t=String(q.jira.termos||'').trim(); if(t) q.jira={ termos:t }; else delete q.jira; } else delete q.jira;   // 🛠️ a regra de texto acompanha; as exceções ticket a ticket (jira.tk) são da vida DESTE contrato
    return q; });   // 🗂 projetos com ids novos; os trechos acompanham
  x.equipe=(Array.isArray(x.equipe)?x.equipe:[]).map(p=>{ const q=Object.assign({}, p, { id:pcId('rc'), regras:(Array.isArray(p.regras)?p.regras:[]).map(r=>Object.assign({}, r, { id:pcId('rg'), fr:(r&&r.fr&&frIds[r.fr])||'' })) }); delete q.dias; return q; });   // rec.dias (exceção por dia) é da vida DESTE contrato e vem chaveado pelos ids antigos dos projetos
  x._dupDe={ id:c.id, cod:pcCod(c), nome:c.consultoria||'' }; return x; }

// ===========================================================================
// 📂 DOCUMENTOS DO CONTRATO (pedido de 2026-09-14)
// A pasta do contrato no SharePoint e os arquivos (contrato, aditivos, proposta) ficam como LINKS: o painel
// não guarda arquivo nenhum nem credencial — quem clica abre no SharePoint com a própria conta. TODOS veem e
// abrem (é o "visualizar o contrato"); só gestores cadastram.
// ===========================================================================
const PC_DOC_TIPOS=[['contrato','📄','Contrato'],['aditivo','📝','Aditivo'],['proposta','📑','Proposta'],['outro','📎','Outro']];
function pcDocs(c){ if(!Array.isArray(c.docs)) c.docs=[]; return c.docs; }
function pcDocTipo(d){ return PC_DOC_TIPOS.find(t=>t[0]===(d&&d.tipo))||PC_DOC_TIPOS[3]; }
// Só http(s): o link colado do SharePoint/OneDrive abre em nova aba; qualquer outro esquema (javascript:, data:…) é descartado.
function pcUrl(u){ const s=String(u||'').trim(); return /^https?:\/\/[^\s<>"']+$/i.test(s)?s.slice(0,900):''; }
function pcUrlCurta(u){ try{ const x=new URL(u); const p=decodeURIComponent(x.pathname).split('/').filter(Boolean).pop()||x.hostname;
  return p.length>44?p.slice(0,42)+'…':p; }catch(e){ const s=String(u||''); return s.length>44?s.slice(0,42)+'…':s; } }

// ===========================================================================
// 👥 EQUIPE E ALOCAÇÃO DO CONTRATO (pedido de 2026-09-14) — o PLANEJAMENTO do contrato
// Cada RECURSO (uma pessoa do time ou um nome livre) tem uma LISTA de regras `{de, ate, modo, v}`: é a lista
// que permite "2h por dia entre 15/05 e 25/05 e 4h por dia depois" — dois trechos da MESMA pessoa — e vários
// consultores no mesmo contrato. As horas de cada trecho saem dos DIAS ÚTEIS (feriados descontados) e são
// somadas por PERÍODO DE FATURAMENTO do contrato → horas e valor previstos de cada nota.
// Modos: % do dia (da meta diária da pessoa) · h por dia útil · h por mês · h no total (os dois últimos
// rateados pelos dias úteis). Tudo em cfg.parcerias[].equipe (config compartilhada); gestores editam.
// ===========================================================================
const PC_MODOS={ pct:['% do dia','%','percentual da meta diária da pessoa — 50% de 8h = 4h por dia útil'],
  dia:['h por dia útil','h/dia','horas em cada dia útil do trecho'],
  mes:['h por mês','h/mês','horas por mês, rateadas pelos dias úteis do trecho'],
  total:['h no total','h no total','horas no trecho inteiro, rateadas pelos dias úteis'] };
const PC_MODO_IDS=['pct','dia','mes','total'];
function pcModo(r){ return PC_MODO_IDS.includes(r&&r.modo)?r.modo:'dia'; }
function pcEquipe(c){ if(!Array.isArray(c.equipe)) c.equipe=[]; return c.equipe; }
function pcRegrasR(p){ return (p&&Array.isArray(p.regras))?p.regras:[]; }   // leitor: não cria p.regras
function pcRegras(p){ if(!p||!Array.isArray(p.regras)) { if(p) p.regras=[]; } return (p&&p.regras)||[]; }
function pcNovoRec(nome, a){ return { id:pcId('rc'), nome:String(nome||'').slice(0,80), a:a||'', obs:'', regras:[] }; }
// Trecho novo: começa hoje (ou no início do contrato, se ele ainda não começou) e vai até o fim do contrato
// (ou 3 meses adiante, quando o contrato não tem prazo).
function pcNovaRegra(c){ const h=hojeSP(); const de=(pcData(c.inicio)&&c.inicio>h)?c.inicio:h;
  let ate=pcData(c.fim)?c.fim:pcUltimoDia(pcYmSoma(de.slice(0,7),2)); if(ate<de) ate=de;
  const fr=(pcFrentes(c).find(f=>pcFrTipo(f)==='aloc')||{}).id||'';   // 🗂 com projetos, o trecho novo já nasce no 1º projeto de alocação
  return { id:pcId('rg'), de, ate, modo:'dia', v:4, fr }; }
// Meta diária da pessoa (🎯 Metas & ausências); um nome livre (sem accountId) usa a meta global.
function pcHDia(a){ const h=(typeof metaSegDe==='function')?metaSegDe(a)/3600:0; return h>0?h:8; }
function pcNomeRec(p){ if(p&&p.a&&typeof pessoasUnidas==='function'){ const u=pessoasUnidas()[p.a]; if(u&&u.nome) return u.nome; } return (p&&p.nome)||'(sem nome)'; }
function pcDiasUteisPorMes(de, ate){ const out={}; if(!pcData(de)||!pcData(ate)||ate<de) return out; let d=de, g=0;
  while(d<=ate&&g++<800){ if(ehUtil(d)&&!ehFeriado(d)){ const m=d.slice(0,7); out[m]=(out[m]||0)+1; } d=proxDia(d); } return out; }
// Horas de UM trecho dentro de [ini, fim] — a interseção do trecho com o recorte, pelos dias úteis.
function pcHorasRegra(r, a, ini, fim){
  if(!r||!pcData(r.de)||!pcData(r.ate)||r.ate<r.de) return 0;
  const de=r.de>ini?r.de:ini, ate=r.ate<fim?r.ate:fim;
  if(!pcData(de)||!pcData(ate)||ate<de) return 0;
  const v=Math.max(0,Number(r.v)||0); if(!v) return 0;
  const modo=pcModo(r); const n=pcDiasUteis(de,ate); if(!n) return 0;
  if(modo==='dia') return n*v;
  if(modo==='pct') return n*pcHDia(a)*v/100;
  if(modo==='mes'){ const reg=pcDiasUteisPorMes(r.de,r.ate); const rec=pcDiasUteisPorMes(de,ate); let h=0;
    Object.keys(rec).forEach(m=>{ const tot=reg[m]||0; if(tot>0) h+=v*rec[m]/tot; }); return h; }
  const tot=pcDiasUteis(r.de,r.ate); return tot?v*n/tot:0;   // total no trecho, rateado pelos dias úteis
}
function pcHorasRec(p, ini, fim){ return pcRegras(p).reduce((s,r)=>s+pcHorasRegra(r,p&&p.a,ini,fim),0); }
// Janela coberta pela equipe, recortada pela validade do contrato (e o que ficou fora dela).
function pcEqRange(c){
  let de='', ate=''; const fora=[];
  pcEquipe(c).forEach(p=>pcRegras(p).forEach(r=>{
    if(!pcData(r.de)||!pcData(r.ate)||r.ate<r.de) return;
    const tr=`${pcNomeRec(p)} · ${dataBR(r.de)} → ${dataBR(r.ate)}`;
    if(pcData(c.inicio)&&r.ate<c.inicio){ fora.push(`${tr} termina antes do início do contrato`); return; }
    if(pcData(c.fim)&&r.de>c.fim){ fora.push(`${tr} começa depois do fim do contrato`); return; }
    const a=(pcData(c.inicio)&&r.de<c.inicio)?c.inicio:r.de;
    const b=(pcData(c.fim)&&r.ate>c.fim)?c.fim:r.ate;
    if(!de||a<de) de=a; if(!ate||b>ate) ate=b;
  }));
  return { de, ate, fora };
}
// ---- ✎ AJUSTE MANUAL DA PREVISÃO (pedido do usuário, 2026-09-18) ----
// A previsão de cada período nasce do cálculo (trechos × dias úteis × valor-hora), mas nem todo mês fecha
// pela conta: um mês negociado, um valor fechado, uma redução combinada com o parceiro. Por isso cada
// período aceita um número DIGITADO para as HORAS e/ou para o VALOR, guardado em `c.prev[ym] = {h, v}`
// (do mesmo jeito que `c.ajustes[ym]` já ajusta as datas do calendário mês a mês).
// Campo vazio = de volta ao automático, e o valor calculado nunca é apagado: ele continua à vista, ao lado
// do que foi digitado, para a diferença ficar sempre explícita.
function pcPrev(c){ if(!c.prev||typeof c.prev!=='object') c.prev={}; return c.prev; }
function pcPrevDe(c, ym){ const m=pcPrev(c)[ym]; return (m&&typeof m==='object')?m:null; }
// '' / texto inválido / negativo => null (= automático). Aceita vírgula decimal.
function pcPrevNum(x){ const s=String(x==null?'':x).trim().replace(',','.'); if(!s) return null;
  const n=Number(s); return (isFinite(n)&&n>=0)?Math.round(n*100)/100:null; }
function pcPrevSet(c, ym, campo, val){
  const p=pcPrev(c); const m=p[ym]||{}; const n=pcPrevNum(val);
  if(n==null) delete m[campo]; else m[campo]=n;
  if(Object.keys(m).length) p[ym]=m; else delete p[ym];
  return n;
}
// Ajustes guardados para meses que a alocação atual não cobre mais (trecho encurtado, validade mudada).
// Não são apagados sozinhos — se o período voltar, o ajuste volta com ele —, mas ficam avisados na tela.
function pcPrevOrfaos(c, periodos){
  const vistos=new Set((periodos||[]).map(P=>P.ym));
  return Object.keys(pcPrev(c)).filter(ym=>!vistos.has(ym)).sort();
}

// ===========================================================================
// 🗂 PROJETOS DO CONTRATO — as "FRENTES" (pedido do usuário, 2026-10-05: "eu tenho um contrato e eles me alocam
// em um projeto; eu faturo por hora, independente se eu gastei horas lá ou não — posso passar tarefas internamente
// ou usar um acelerador; quero projetar essas alocações por projeto e ter previsibilidade do meu fluxo de caixa…
// Hi-Mix e Sumitomo eu faturo mensalmente… Axia é atendimento de AMS").
// Um contrato (a Cast) tem VÁRIOS projetos do parceiro (Sumitomo, Hi-Mix, AMS Axia…): cada um é uma FRENTE em
// `c.frentes = [{ id, nome, tipo, proj, ref, casar, vh, ac, acNome, estMes, de, obs }]`:
//   • tipo 'aloc' (⏱ alocação): o parceiro paga as horas ALOCADAS — a previsão sai dos trechos da equipe que
//     apontam para a frente (`regra.fr`), nunca do esforço real da equipe no Jira;
//   • tipo 'ams' (🛠️ AMS sob demanda): paga as horas atendidas no mês — a previsão é a estimativa `estMes`
//     (h por mês, a partir de `de`/da 1ª apuração/de hoje) ou os trechos, e o real vem da apuração.
// 📥 APURAÇÃO = as horas APROVADAS no sistema do parceiro, por período de faturamento e frente — a base da nota:
// `c.apur['AAAA-MM'][frenteId] = { h, fonte:'planilha'|'manual'|'timesheet', parcial, ate, em, por, arq }`.
// A regra de cada célula (período × frente) mora numa função só, pcFrPeriodo: apuração fechada > apuração parcial
// + o previsto do resto do período > previsto. Contrato SEM frentes segue exatamente como antes (um item por
// período, ✎ ajuste manual em `c.prev`). Leitores não criam objetos; quem grava é o handler, com salvaCfg().
// ===========================================================================
const PC_FR_TIPOS={ aloc:['⏱','Alocação','o parceiro aloca a pessoa no projeto e paga as horas ALOCADAS — mesmo que a equipe repasse tarefas ou use um acelerador'],
  ams:['🛠️','AMS sob demanda','atendimento de chamados: o parceiro paga as horas atendidas no mês; a previsão usa a estimativa mensal'] };
const PC_SEM_FR='_';          // trechos sem projeto, num contrato que tem projetos
const PC_HORIZ_MESES=12;      // contrato sem fim: a estimativa AMS vai até 12 meses à frente
function pcFrentes(c){ return (c&&Array.isArray(c.frentes))?c.frentes.filter(f=>f&&f.id):[]; }
function pcFrentesW(c){ if(!Array.isArray(c.frentes)) c.frentes=[]; return c.frentes; }
function pcTemFrentes(c){ return pcFrentes(c).length>0; }
function pcFrente(c, id){ return pcFrentes(c).find(f=>f.id===id)||null; }
function pcFrTipo(f){ return PC_FR_TIPOS[f&&f.tipo]?f.tipo:'aloc'; }
function pcFrNome(f){ return (f&&String(f.nome||'').trim())||(f&&f.id===PC_SEM_FR?'Sem projeto':'(projeto sem nome)'); }
function pcFrCurto(f){ const n=pcFrNome(f).split(/\s+[—–-]\s+/)[0]; return n.length>18?n.slice(0,17)+'…':n; }
function pcFrVh(c, f){ const v=Number(f&&f.vh)||0; return v>0?v:Math.max(0,Number(c&&c.valorHora)||0); }
function pcNovaFrente(nome, tipo){ return { id:pcId('fr'), nome:String(nome||'').slice(0,90), tipo:PC_FR_TIPOS[tipo]?tipo:'aloc', proj:'', ref:'', casar:'', vh:0, ac:0, acNome:'', estMes:0, de:'', obs:'' }; }
// A frente de um trecho ('_' quando não aponta para nenhuma — ou para uma que foi apagada).
function pcRegraFr(c, r){ const f=r&&r.fr; return (f&&pcFrente(c,f))?f:PC_SEM_FR; }
// ---- 📥 apuração (leitores não criam) ----
function pcApur(c){ return (c&&c.apur&&typeof c.apur==='object')?c.apur:{}; }
function pcApurDe(c, ym, fid){ const m=pcApur(c)[ym]; const x=m&&m[fid]; return (x&&typeof x==='object'&&isFinite(Number(x.h))&&Number(x.h)>=0)?x:null; }
function pcApurSet(c, ym, fid, x){ if(!c.apur||typeof c.apur!=='object') c.apur={}; const m=c.apur[ym]||{};
  if(x) m[fid]=x; else delete m[fid]; if(Object.keys(m).length) c.apur[ym]=m; else delete c.apur[ym]; }
// Frentes efetivas: as cadastradas + "Sem projeto" quando sobrou trecho (ou apuração) sem frente.
function pcFrentesEf(c){ const fs=pcFrentes(c).slice(); if(!fs.length) return fs;
  const sobra=pcEquipe(c).some(p=>pcRegras(p).some(r=>pcRegraFr(c,r)===PC_SEM_FR&&Number(r.v)>0));
  const apSem=Object.keys(pcApur(c)).some(ym=>pcApurDe(c,ym,PC_SEM_FR));
  if(sobra||apSem) fs.push({ id:PC_SEM_FR, nome:'Sem projeto', tipo:'aloc' });
  return fs; }
// Período de faturamento (ym) a que uma data pertence — o fechamento de cada mês respeita os ajustes do 📅 calendário.
function pcYmDaData(c, d){ let ym=d.slice(0,7); if(d>pcFechamento(c,ym)) ym=pcYmSoma(ym,1); else if(d<pcPeriodo(c,ym).ini) ym=pcYmSoma(ym,-1); return ym; }
// Janela da estimativa AMS: de `de` (ou do início da 1ª apuração, ou do período atual) até o fim do contrato
// (ou 12 meses à frente) — a estimativa não inventa horas no passado em que a frente nem existia.
function pcFrJanelaAms(c, f){ const h=hojeSP();
  let de=pcData(f.de)?f.de:''; if(!de){ const yms=Object.keys(pcApur(c)).filter(ym=>pcApurDe(c,ym,f.id)).sort(); de=yms.length?pcPeriodo(c,yms[0]).ini:pcPeriodo(c,pcYmDaData(c,h)).ini; }
  let ate=pcData(c.fim)?c.fim:pcUltimoDia(pcYmSoma(h.slice(0,7),PC_HORIZ_MESES-1));
  if(pcData(c.inicio)&&de<c.inicio) de=c.inicio; return { de, ate }; }
// Início do período de faturamento de hoje — a data que o AMS cadastrado à mão grava em `f.de` (sem ela a janela da
// estimativa andaria com o calendário e cada mês fechado sumiria da previsão, das notas e da ordem).
function pcInicioPeriodoAtual(c){ return pcPeriodo(c,pcYmDaData(c,hojeSP())).ini; }
// PREVISTO AUTOMÁTICO da frente em [ini, fim]: os trechos que apontam para ela; sem trecho, uma frente AMS usa a
// estimativa mensal (h por mês, rateada pelos dias úteis de cada mês civil — como o modo "h por mês" dos trechos).
function pcFrPrevistoAuto(c, f, ini, fim){ if(!f||!pcData(ini)||!pcData(fim)||fim<ini) return 0;
  let h=0, tem=false;
  pcEquipeR(c).forEach(p=>pcRegrasR(p).forEach(r=>{ if(pcRegraFr(c,r)!==f.id) return; tem=true; h+=pcHorasRegra(r,p.a,ini,fim); }));   // leitores: não criam equipe/regras (o 🛡 Painel do AMS só lê)
  const est=Math.max(0,Number(f.estMes)||0);
  if(!tem&&est>0&&pcFrTipo(f)==='ams'){ const J=pcFrJanelaAms(c,f); const a=ini>J.de?ini:J.de, b=fim<J.ate?fim:J.ate;
    if(pcData(a)&&pcData(b)&&b>=a){ const rec=pcDiasUteisPorMes(a,b);
      Object.keys(rec).forEach(m=>{ const tot=pcDiasUteis(m+'-01',pcUltimoDia(m)); if(tot>0) h+=est*rec[m]/tot; }); } }
  return Math.round(h*100)/100; }
// ---- 📆 PREVISÃO DIÁRIA por projeto e ciclo (pedido de 2026-10-05: "para cada projeto, dentro de cada ciclo de faturamento,
// informar manualmente a quantidade de horas prevista para cada dia; o total do projeto no ciclo é a soma dessas previsões
// diárias; distinta do apontamento das horas efetivamente trabalhadas") ----
// `c.diario[frenteId][AAAA-MM-DD] = h` (0 também é um valor digitado). Dia sem valor = o automático dos trechos (ou da
// estimativa AMS). Leitores não criam o objeto; quem grava é pcDiaSet/pcDiaPreenche/pcDiaLimpa + salvaCfg() no handler.
function pcDiario(c){ return (c&&c.diario&&typeof c.diario==='object')?c.diario:{}; }
function pcDiaMan(c, fid, dia){ const D=pcDiario(c)[fid]; const v=D&&D[dia]; return (v!=null&&isFinite(Number(v))&&Number(v)>=0)?Math.round(Number(v)*100)/100:null; }
function pcDiaSet(c, fid, dia, val){ if(!c.diario||typeof c.diario!=='object') c.diario={}; const D=c.diario[fid]||{}; const n=pcPrevNum(val);
  if(n==null) delete D[dia]; else D[dia]=n; if(Object.keys(D).length) c.diario[fid]=D; else delete c.diario[fid]; return n; }
// Os dias digitados de uma frente dentro de [ini, fim] (ordenados).
function pcDiasMan(c, fid, ini, fim){ const D=pcDiario(c)[fid]||{}; return Object.keys(D).filter(d=>pcData(d)&&d>=ini&&d<=fim&&pcDiaMan(c,fid,d)!=null).sort(); }
function pcDiaLimpa(c, fid, ini, fim){ const ds=pcDiasMan(c,fid,ini,fim); ds.forEach(d=>pcDiaSet(c,fid,d,'')); return ds.length; }
// Preenche os DIAS ÚTEIS de [ini, fim] com v horas (sobrescreve o que estava digitado nesses dias; fins de semana e
// feriados ficam como estão).
function pcDiaPreenche(c, fid, ini, fim, v){ const n=pcPrevNum(v); if(n==null) return 0; let d=ini, g=0, k=0;
  while(d<=fim&&g++<400){ if(ehUtil(d)&&!ehFeriado(d)){ pcDiaSet(c,fid,d,n); k++; } d=proxDia(d); } return k; }
// Automático de UM dia (os trechos/estimativa naquele dia) e o efetivo (digitado, se houver).
function pcFrDiaAuto(c, f, dia){ return pcFrPrevistoAuto(c,f,dia,dia); }
function pcFrDia(c, f, dia){ const m=pcDiaMan(c,f.id,dia); return m!=null?m:pcFrDiaAuto(c,f,dia); }
// PREVISTO da frente em [ini, fim] = automático + Σ (digitado − automático) dos dias digitados dentro do recorte.
// É a única porta de entrada da previsão: a grade por período, o modal ✔ apurar, a ordem no Odoo, as 🧾 próximas
// notas, o 💰 caixa e a 💹 Rentabilidade passam por aqui.
function pcFrPrevisto(c, f, ini, fim){ if(!f||!pcData(ini)||!pcData(fim)||fim<ini) return 0;
  let h=pcFrPrevistoAuto(c,f,ini,fim);
  pcDiasMan(c,f.id,ini,fim).forEach(d=>{ h+=pcDiaMan(c,f.id,d)-pcFrDiaAuto(c,f,d); });
  h+=pcAlocDeltaExc(c,f.id,ini,fim);   // 🗓 + Σ (exceção do dia por pessoa − automático dela): sem exceção soma 0 e o resultado é bit a bit o de antes
  return Math.round(h*100)/100; }
// UMA célula período × frente: o que vai para a nota (h, v) e de onde veio (fonte: apur · parcial · prev).
function pcFrPeriodo(c, f, P){ const ini=P.iniPlano||P.ini, fim=P.fimPlano||P.fim; const prev=pcFrPrevisto(c,f,ini,fim); const ap=pcApurDe(c,P.ym,f.id); const vh=pcFrVh(c,f);
  let h=prev, fonte='prev', resto=prev;
  if(ap&&!ap.parcial){ h=Number(ap.h)||0; fonte='apur'; resto=0; }
  else if(ap){ // parcial: o arquivo cobriu [desde, ate] do período — o que fica antes e depois continua previsto
    const desde=pcData(ap.desde)&&ap.desde>ini?ap.desde:'', ate=pcData(ap.ate)&&ap.ate<fim?ap.ate:'';
    resto=(desde?pcFrPrevisto(c,f,ini,pcMaisDias(desde,-1)):0)+(ate?pcFrPrevisto(c,f,proxDia(ate),fim):0);
    h=(Number(ap.h)||0)+resto; fonte='parcial'; }
  h=Math.round(h*100)/100; return { h, prev, ap, fonte, resto:Math.round(resto*100)/100, vh, v:Math.round(h*vh*100)/100, ...(ap&&ap.pre?{ pre:true }:{}) }; }   // `pre` só existe quando a apuração é a pré do Jira (aditivo: sem pré o objeto é o de antes, bit a bit)
// O planejamento de um contrato COM projetos: cada período × frente pela regra acima; as colunas por pessoa
// continuam sendo o que os trechos dizem (base do 👥). `semApur` = período já fechado com previsão e sem apuração.
function pcPlanejamentoFrentes(c){
  const eq=pcEquipe(c); const vh=Math.max(0,Number(c.valorHora)||0); const R=pcEqRange(c); const frs=pcFrentesEf(c); const hoje=hojeSP();
  const r2=(n)=>Math.round(n*100)/100;
  let de=R.de, ate=R.ate; const amplia=(a,b)=>{ if(!pcData(a)||!pcData(b)||b<a) return; if(!de||a<de) de=a; if(!ate||b>ate) ate=b; };
  Object.keys(pcApur(c)).forEach(ym=>{ if(!/^\d{4}-\d{2}$/.test(ym)) return; if(!frs.some(f=>pcApurDe(c,ym,f.id))) return; const P=pcPeriodo(c,ym); amplia(P.ini,P.fim); });   // a apuração traz o período inteiro
  frs.forEach(f=>{ if(pcFrTipo(f)==='ams'&&Number(f.estMes)>0){ const J=pcFrJanelaAms(c,f); amplia(J.de,J.ate); } });
  frs.forEach(f=>{ const ds=pcDiasMan(c,f.id,'0000-01-01','9999-12-31'); if(ds.length) amplia(ds[0],ds[ds.length-1]); });   // 📆 dia digitado fora da alocação também é previsão
  frs.forEach(f=>{ const r=pcAlocDiasRange(c,f.id); if(r) amplia(r.de,r.ate); });   // 🗓 exceção por pessoa fora do trecho também é previsão
  if(de&&pcData(c.inicio)&&de<c.inicio) de=c.inicio; if(ate&&pcData(c.fim)&&ate>c.fim) ate=c.fim;
  const porRec={}; eq.forEach(p=>{ porRec[p.id]=0; });
  const totFr={}; frs.forEach(f=>{ totFr[f.id]={ h:0, v:0, prev:0, apur:0, nApur:0 }; });
  const base={ eq, vh, porRec, frentes:frs, totFr, nMan:0, orfaos:[], legado:Object.keys(pcPrev(c)).sort(), fora:R.fora };
  if(!de||!ate||ate<de) return { ...base, periodos:[], totalH:0, totalV:0, totalHAuto:0, totalVAuto:0, nApur:0, nSemApur:0, de, ate };
  const periodos=pcPeriodos(c,de,ate).map(P=>{
    const porPessoa={}; eq.forEach(p=>{ const h=r2(pcHorasRec(p,P.iniPlano,P.fimPlano)); if(h>0){ porPessoa[p.id]=h; porRec[p.id]+=h; } });
    const porFr={}; let horas=0, valor=0, hAuto=0, vAuto=0, nAp=0, nPr=0, semApur=false;
    frs.forEach(f=>{ const x=pcFrPeriodo(c,f,P); porFr[f.id]=x; horas+=x.h; valor+=x.v; hAuto+=x.prev; vAuto+=x.prev*x.vh;
      const T=totFr[f.id]; T.h+=x.h; T.v+=x.v; T.prev+=x.prev; if(x.ap){ T.apur+=Number(x.ap.h)||0; T.nApur++; nAp++; if(x.ap.pre){ nPr++; T.pre=(T.pre||0)+(Number(x.ap.h)||0); T.nPre=(T.nPre||0)+1; } }
      if(P.fim<hoje&&x.resto>0) semApur=true; });   // fechou e ainda há parte do período só na previsão
    return { ...P, du:pcDiasUteis(P.iniPlano,P.fimPlano), porPessoa, porFr, horasAuto:r2(hAuto), valorAuto:r2(vAuto), horas:r2(horas), valor:r2(valor), manH:false, manV:false, nApur:nAp, ...(nPr?{ nPre:nPr, ...(P.fim<hoje?{ soPre:true }:{}) }:{}), semApur };
  });
  Object.keys(porRec).forEach(k=>{ porRec[k]=r2(porRec[k]); }); Object.values(totFr).forEach(T=>{ T.h=r2(T.h); T.v=r2(T.v); T.prev=r2(T.prev); T.apur=r2(T.apur); if(T.pre!=null) T.pre=r2(T.pre); });
  const soma=(fn)=>r2(periodos.reduce((s,P)=>s+fn(P),0));
  return { ...base, periodos, totalH:soma(P=>P.horas), totalV:soma(P=>P.valor), totalHAuto:soma(P=>P.horasAuto), totalVAuto:soma(P=>P.valorAuto),
    nApur:periodos.reduce((s,P)=>s+P.nApur,0), ...(periodos.some(P=>P.nPre)?{ nPre:periodos.reduce((s,P)=>s+(P.nPre||0),0) }:{}), nSemApur:periodos.filter(P=>P.semApur).length, de, ate };
}
// Horas efetivas de uma frente por MÊS CIVIL (para a 💹 Rentabilidade): cada período é rateado pelos dias úteis
// que caem em cada mês.
function pcFrHorasPorMes(c, fid, plan){ const P=plan||pcPlanejamento(c); const out={};
  P.periodos.forEach(x=>{ const cel=x.porFr&&x.porFr[fid]; if(!cel||!(cel.h>0||cel.ap)) return;   // apuração de 0h também é um número do contrato
    const du=pcDiasUteisPorMes(x.iniPlano,x.fimPlano); const tot=Object.values(du).reduce((s,n)=>s+n,0);
    if(!tot){ const m=x.fimPlano.slice(0,7); out[m]=(out[m]||0)+cel.h; return; }
    if(!(cel.h>0)){ Object.keys(du).forEach(m=>{ if(out[m]==null) out[m]=0; }); return; }
    Object.keys(du).forEach(m=>{ out[m]=(out[m]||0)+cel.h*du[m]/tot; }); });
  Object.keys(out).forEach(m=>{ out[m]=Math.round(out[m]*10)/10; }); return out; }
// A frente (de qualquer contrato) ligada a um projeto do Jira — a 💹 Rentabilidade usa para achar "de onde vêm as horas".
function pcFrenteDoProjeto(key, contratoId){ const k=String(key||'').trim().toUpperCase(); if(!k) return null;
  const lista=contratoId?[pcDe(contratoId)].filter(Boolean):pcLista();
  for(const c of lista){ const f=pcFrentes(c).find(x=>String(x.proj||'').toUpperCase()===k); if(f) return { c, f }; } return null; }

// ===========================================================================
// 🤝 MODELO: parceiro · conta bancária · previsto por PESSOA e dia (2026-11-29 — Parceiros → Contrato → Projeto → Timesheet)
// Só dados e contas (nada de DOM). Regra do módulo: LEITORES nunca criam objeto/lista na cfg; quem grava é um setter + salvaCfg()
// no handler (uma vez por ação). A grade (previsto × realizado) mora em 16h-parcerias-modelo.js e passa por aqui.
//   cfg.parceiros[]  = {id, cod:'PA-001', nome, doc, contato, email, obs, criadoEm, criadoPor}
//   cfg.contasBanco[] = {id, apelido, banco, ag, cc, pix, titular, uso:'receber'|'pagar'|'ambos'}   (contas DA Dexterity)
//   c.parceiroId, c.contaId, c.semFim — c.consultoria / c.conta seguem gravados como ESPELHO do nome/apelido
//   rec.dias[frenteId][AAAA-MM-DD] = h — exceção do dia para UMA pessoa num projeto (0 vale; ausente = automático do trecho)
// ===========================================================================
const PC_CONTA_USOS=['receber','pagar','ambos'];
const pcNomeNorm=(s)=>String(s==null?'':s).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
// FNV-1a 32 bits, síncrono, em 8 hex — só para ids determinísticos (nada de segurança).
function pcHash8(s){ let h=0x811c9dc5; const t=String(s); for(let i=0;i<t.length;i++){ h^=t.charCodeAt(i); h=Math.imul(h,0x01000193)>>>0; } return h.toString(16).padStart(8,'0'); }
function pcListaR(){ return Array.isArray(cfg.parcerias)?cfg.parcerias.filter(c=>c&&typeof c==='object'&&c.id):[]; }
function pcParceiros(){ return Array.isArray(cfg.parceiros)?cfg.parceiros.filter(p=>p&&typeof p==='object'&&p.id):[]; }
function pcContasBanco(){ return Array.isArray(cfg.contasBanco)?cfg.contasBanco.filter(p=>p&&typeof p==='object'&&p.id):[]; }
// O parceiro do contrato: por id; sem id (ou id que não existe mais), pelo nome normalizado. Não cria nada.
function pcParceiroDe(c){ if(!c) return null; const L=pcParceiros(); if(c.parceiroId){ const p=L.find(x=>x.id===c.parceiroId); if(p) return p; }
  const n=pcNomeNorm(c.consultoria); return n?(L.find(x=>pcNomeNorm(x.nome)===n)||null):null; }
function pcContaDe(c){ if(!c) return null; const L=pcContasBanco(); if(c.contaId){ const p=L.find(x=>x.id===c.contaId); if(p) return p; }
  const n=pcNomeNorm(c.conta); return n?(L.find(x=>pcNomeNorm(x.apelido)===n)||null):null; }
function pcCodNum(cod){ const m=/^PA-(\d+)$/.exec(String(cod||'')); return m?Number(m[1]):0; }
function pcProxCodParceiro(){ let mx=Math.max(0,Math.round(Number(cfg.paSeq)||0)); pcParceiros().forEach(p=>{ mx=Math.max(mx,pcCodNum(p.cod)); }); cfg.paSeq=mx+1; return 'PA-'+String(mx+1).padStart(3,'0'); }
function pcTxt(x,n){ return String(x==null?'':x).trim().slice(0,n); }
// Cria (sem id) ou atualiza (com id) um parceiro. Devolve o registro, ou null se faltar o nome. Renomear regrava o ESPELHO c.consultoria
// dos contratos dele. NÃO chama salvaCfg().
function pcParceiroSalva(d){ d=d||{}; const nome=pcTxt(d.nome,120); if(!nome) return null;
  if(!Array.isArray(cfg.parceiros)) cfg.parceiros=[];
  let p=d.id?cfg.parceiros.find(x=>x&&x.id===d.id):null; const q=pcQuem();
  if(!p){ p={ id:d.id||pcId('pa'), cod:pcProxCodParceiro(), nome:'', doc:'', contato:'', email:'', obs:'', criadoEm:hojeSP(), criadoPor:q.nome }; cfg.parceiros.push(p); }
  p.nome=nome; ['doc','contato','email'].forEach(k=>{ if(d[k]!==undefined) p[k]=pcTxt(d[k],120); }); if(d.obs!==undefined) p.obs=pcTxt(d.obs,600);
  pcListaR().forEach(c=>{ if(c.parceiroId===p.id) c.consultoria=nome; });
  return p; }
// Recusa (ok:false) enquanto há contrato ligado ao parceiro (por id ou pelo nome).
function pcParceiroRemove(id){ const L=pcParceiros(); if(!L.some(p=>p.id===id)) return { ok:false, motivo:'não existe', n:0 };
  const usados=pcListaR().filter(c=>{ const p=pcParceiroDe(c); return p&&p.id===id; });
  if(usados.length) return { ok:false, motivo:`${usados.length} contrato(s) usam este parceiro`, n:usados.length };
  cfg.parceiros=cfg.parceiros.filter(p=>!(p&&p.id===id)); return { ok:true, n:0 }; }
function pcContaSalva(d){ d=d||{}; const apelido=pcTxt(d.apelido,80); if(!apelido) return null;
  if(!Array.isArray(cfg.contasBanco)) cfg.contasBanco=[];
  let p=d.id?cfg.contasBanco.find(x=>x&&x.id===d.id):null;
  if(!p){ p={ id:d.id||pcId('cb'), apelido:'', banco:'', ag:'', cc:'', pix:'', titular:'', uso:'receber' }; cfg.contasBanco.push(p); }
  p.apelido=apelido; ['banco','ag','cc','pix','titular'].forEach(k=>{ if(d[k]!==undefined) p[k]=pcTxt(d[k],120); });
  if(d.uso!==undefined) p.uso=PC_CONTA_USOS.includes(d.uso)?d.uso:'receber';
  pcListaR().forEach(c=>{ if(c.contaId===p.id) c.conta=apelido; });
  return p; }
function pcContaRemove(id){ if(!pcContasBanco().some(p=>p.id===id)) return { ok:false, motivo:'não existe', n:0 };
  const usados=pcListaR().filter(c=>{ const p=pcContaDe(c); return p&&p.id===id; });
  if(usados.length) return { ok:false, motivo:`${usados.length} contrato(s) usam esta conta`, n:usados.length };
  cfg.contasBanco=cfg.contasBanco.filter(p=>!(p&&p.id===id)); return { ok:true, n:0 }; }
// Migração do que já existe (consultoria → parceiro; conta em texto → conta cadastrada). DETERMINÍSTICA — duas sessões chegam aos
// MESMOS ids (pa_<hash8(nome normalizado)>, cb_<hash8(texto normalizado)>) e a mescla da config não duplica; "Cast" e "cast " = 1 parceiro.
// Idempotente. Devolve true se mudou algo; NÃO chama salvaCfg() — quem chama grava.
function pcMigraEntidades(){ const cts=pcListaR(); let mudou=false;
  const grupo=(getTxt)=>{ const m={}; cts.forEach(c=>{ const raw=pcTxt(getTxt(c),120), n=pcNomeNorm(raw); if(!n) return; (m[n]=m[n]||[]).push(raw); }); return m; };
  const gp=grupo(c=>c.consultoria), gc=grupo(c=>c.conta);
  const menor=(arr)=>arr.slice().sort()[0];
  const novos=[];   // parceiros criados agora (o código sai em ordem de nome normalizado)
  Object.keys(gp).sort().forEach(n=>{ if(pcParceiros().some(p=>pcNomeNorm(p.nome)===n)) return;
    if(!Array.isArray(cfg.parceiros)) cfg.parceiros=[];
    const p={ id:'pa_'+pcHash8(n), cod:'', nome:menor(gp[n]), doc:'', contato:'', email:'', obs:'', criadoEm:'', criadoPor:'migração' };
    cfg.parceiros.push(p); novos.push(p); mudou=true; });
  novos.forEach(p=>{ p.cod=pcProxCodParceiro(); });
  pcParceiros().forEach(p=>{ if(!p.cod){ p.cod=pcProxCodParceiro(); mudou=true; } });
  Object.keys(gc).sort().forEach(n=>{ if(pcContasBanco().some(p=>pcNomeNorm(p.apelido)===n)) return;
    if(!Array.isArray(cfg.contasBanco)) cfg.contasBanco=[];
    cfg.contasBanco.push({ id:'cb_'+pcHash8(n), apelido:menor(gc[n]), banco:'', ag:'', cc:'', pix:'', titular:'', uso:'receber' }); mudou=true; });
  cts.forEach(c=>{ const p=pcParceiroDe(c); if(p&&c.parceiroId!==p.id){ c.parceiroId=p.id; mudou=true; }
    const b=pcContaDe(c); if(b&&c.contaId!==b.id){ c.contaId=b.id; mudou=true; } });
  return mudou; }

// ---- 🗓 previsto por PESSOA e dia ----
// O id da pessoa na grade: o accountId do Jira, ou rc:<id do recurso> para nome livre (sem conta Jira).
function pcPid(rec){ return (rec&&rec.a)?String(rec.a):('rc:'+(rec&&rec.id)); }
function pcEquipeR(c){ return (c&&Array.isArray(c.equipe))?c.equipe.filter(p=>p&&typeof p==='object'):[]; }
const pcFidDe=(f)=>(f&&typeof f==='object')?f.id:String(f==null?'':f);
// Automático do dia de UMA pessoa num projeto: Σ dos trechos dela com fr=f (bruto, sem arredondar). Com `c`, trecho sem projeto
// válido conta como PC_SEM_FR (a mesma regra do pcFrPrevistoAuto).
function pcAlocDiaAuto(rec, f, d, c){ if(!rec||!Array.isArray(rec.regras)||!pcData(d)) return 0; const fid=pcFidDe(f); let h=0;
  rec.regras.forEach(r=>{ if(!r) return; const fr=c?pcRegraFr(c,r):(r.fr||''); if(fr===fid) h+=pcHorasRegra(r,rec.a,d,d); }); return h; }
function pcAlocExc(rec, f, d){ const D=rec&&rec.dias&&typeof rec.dias==='object'?rec.dias[pcFidDe(f)]:null; const v=D&&D[d];
  return (v!=null&&isFinite(Number(v))&&Number(v)>=0)?Math.round(Number(v)*100)/100:null; }
// Efetivo: a exceção digitada, senão o automático.
function pcAlocDia(rec, f, d, c){ const m=pcAlocExc(rec,f,d); return m!=null?m:pcAlocDiaAuto(rec,f,d,c); }
// Grava (h) ou apaga (null / vazio / inválido) a exceção. Valor IGUAL ao automático apaga a exceção. Devolve o valor guardado ou null.
function pcAlocDiaSet(c, rec, f, d, h){ if(!rec||!pcData(d)) return null; const fid=pcFidDe(f); const n=pcPrevNum(h);
  const auto=Math.round(pcAlocDiaAuto(rec,fid,d,c)*100)/100; const apaga=(n==null)||Math.abs(n-auto)<0.005;
  if(apaga){ const D=rec.dias&&rec.dias[fid]; if(D){ delete D[d]; if(!Object.keys(D).length) delete rec.dias[fid]; if(!Object.keys(rec.dias).length) delete rec.dias; } return null; }
  if(!rec.dias||typeof rec.dias!=='object') rec.dias={}; if(!rec.dias[fid]||typeof rec.dias[fid]!=='object') rec.dias[fid]={}; rec.dias[fid][d]=n; return n; }
// Lote: de..ate com h (null apaga). `soUteis` (padrão true) pula fim de semana e feriado. Devolve quantos dias foram tocados.
function pcAlocLote(c, rec, f, de, ate, h, opc){ if(!rec||!pcData(de)||!pcData(ate)||ate<de) return 0; const so=!(opc&&opc.soUteis===false); let d=de, g=0, k=0;
  while(d<=ate&&g++<400){ if(!so||(ehUtil(d)&&!ehFeriado(d))){ pcAlocDiaSet(c,rec,f,d,h); k++; } d=proxDia(d); } return k; }
// Σ (exceção − automático) das pessoas, nos dias com exceção dentro de [ini, fim] — a parcela NOVA do pcFrPrevisto.
function pcAlocDeltaExc(c, fid, ini, fim){ let h=0; pcEquipeR(c).forEach(rec=>{ const D=rec.dias&&rec.dias[fid]; if(!D||typeof D!=='object') return;
  Object.keys(D).forEach(d=>{ if(!pcData(d)||d<ini||d>fim) return; const m=pcAlocExc(rec,fid,d); if(m!=null) h+=m-pcAlocDiaAuto(rec,fid,d,c); }); }); return h; }
// Primeiro e último dia com exceção por pessoa no projeto (null se não há) — o planejamento amplia o intervalo por eles.
function pcAlocDiasRange(c, fid){ let de='', ate=''; pcEquipeR(c).forEach(rec=>{ const D=rec.dias&&rec.dias[fid]; if(!D||typeof D!=='object') return;
  Object.keys(D).forEach(d=>{ if(!pcData(d)||pcAlocExc(rec,fid,d)==null) return; if(!de||d<de) de=d; if(!ate||d>ate) ate=d; }); }); return de?{ de, ate }:null; }
// ＋ Alocar profissional DENTRO do projeto: acha (por accountId, ou por nome normalizado se for nome livre) ou cria o recurso e cria o
// trecho {fr, de, ate, modo:'dia', v}. v:0 = alocado sem carga fixa. Devolve {rec, regra, novo}. NÃO chama salvaCfg().
function pcAlocaNoProjeto(c, quem, fid, o){ o=o||{}; const eq=pcEquipe(c); const a=String((quem&&quem.a)||''), nome=String((quem&&quem.nome)||'').trim();
  let rec=a?eq.find(p=>p&&p.a===a):eq.find(p=>p&&!p.a&&pcNomeNorm(p.nome)===pcNomeNorm(nome)); let novo=false;
  if(!rec){ rec=pcNovoRec(nome,a); eq.push(rec); novo=true; }
  const base=pcNovaRegra(c); const de=pcData(o.de)?o.de:base.de, ate=pcData(o.ate)?o.ate:base.ate;
  const v=(o.h==null||o.h==='')?0:Math.max(0,Number(o.h)||0);
  const regra={ id:pcId('rg'), de, ate:ate<de?de:ate, modo:'dia', v, fr:fid||'' }; pcRegras(rec).push(regra); return { rec, regra, novo }; }
// As alocações da pessoa: {c, f, rec} por contrato COM projetos × projeto em que ela tem trecho (ou exceção de dia). Leitor.
function pcMinhasAlocacoes(accountId){ const a=String(accountId||''); const out=[]; if(!a) return out;
  pcListaR().forEach(c=>{ const frs=pcFrentes(c); if(!frs.length) return;
    pcEquipeR(c).forEach(rec=>{ if(rec.a!==a) return; const ids=new Set();
      (Array.isArray(rec.regras)?rec.regras:[]).forEach(r=>{ if(r) ids.add(pcRegraFr(c,r)); });
      Object.keys(rec.dias&&typeof rec.dias==='object'?rec.dias:{}).forEach(k=>ids.add(k));
      ids.forEach(fid=>{ const f=pcFrente(c,fid)||(fid===PC_SEM_FR?{ id:PC_SEM_FR, nome:'Sem projeto', tipo:'aloc' }:null); if(f) out.push({ c, f, rec }); }); }); });
  return out; }

// O planejamento: horas de cada recurso em cada período de faturamento + o valor previsto da nota.
// Com projetos (frentes), cada período é a soma das frentes (pcPlanejamentoFrentes); sem, a conta de sempre.
function pcPlanejamento(c){ return pcTemFrentes(c)?pcPlanejamentoFrentes(c):pcPlanejamentoSimples(c); }
// Cada período leva o valor CALCULADO (horasAuto/valorAuto) e o EFETIVO (horas/valor) — iguais, a não ser
// que haja ajuste manual; manH/manV dizem qual dos dois foi digitado.
function pcPlanejamentoSimples(c){
  const eq=pcEquipe(c); const vh=Math.max(0,Number(c.valorHora)||0); const R=pcEqRange(c);
  const porRec={}; eq.forEach(p=>{ porRec[p.id]=0; });
  if(!R.de||!R.ate||R.ate<R.de) return { periodos:[], eq, vh, porRec, totalH:0, totalV:0, totalHAuto:0, totalVAuto:0,
    nMan:0, orfaos:pcPrevOrfaos(c,[]), de:R.de, ate:R.ate, fora:R.fora };
  const periodos=pcPeriodos(c,R.de,R.ate).map(P=>{
    const porPessoa={}; let horas=0;
    eq.forEach(p=>{ const h=Math.round(pcHorasRec(p,P.iniPlano,P.fimPlano)*100)/100;
      if(h>0){ porPessoa[p.id]=h; horas+=h; porRec[p.id]+=h; } });
    horas=Math.round(horas*100)/100;
    const m=pcPrevDe(c,P.ym); const hMan=(m&&m.h!=null)?m.h:null, vMan=(m&&m.v!=null)?m.v:null;
    const hEf=hMan!=null?hMan:horas;                      // horas digitadas mandam nas calculadas…
    const vEf=vMan!=null?vMan:Math.round(hEf*vh*100)/100;  // …e o valor acompanha, a menos que também tenha sido digitado
    return { ...P, du:pcDiasUteis(P.iniPlano,P.fimPlano), porPessoa,
      horasAuto:horas, valorAuto:Math.round(horas*vh*100)/100, horas:hEf, valor:vEf, manH:hMan!=null, manV:vMan!=null };
  });
  const soma=(f)=>Math.round(periodos.reduce((s,P)=>s+f(P),0)*100)/100;
  Object.keys(porRec).forEach(k=>{ porRec[k]=Math.round(porRec[k]*100)/100; });
  return { periodos, eq, vh, porRec,
    totalH:soma(P=>P.horas), totalV:soma(P=>P.valor), totalHAuto:soma(P=>P.horasAuto), totalVAuto:soma(P=>P.valorAuto),
    nMan:periodos.filter(P=>P.manH||P.manV).length, orfaos:pcPrevOrfaos(c,periodos),
    de:R.de, ate:R.ate, fora:R.fora };
}
function pcRegraRot(r){ const v=Number(r&&r.v)||0; const m=pcModo(r); const q=m==='pct'?`${v}% do dia`:m==='dia'?`${v}h/dia útil`:m==='mes'?`${v}h/mês`:`${v}h no total`;
  return `${q} · ${pcData(r.de)?dataBR(r.de):'—'} → ${pcData(r.ate)?dataBR(r.ate):'—'}`; }

// ---- tela ----
// 🤝 (2026-11-29) A tela agora conta a história na ordem do trabalho: PARCEIRO → CONTRATO → PROJETOS → PROFISSIONAIS.
// Contratos primeiro (agrupados por parceiro); o contrato novo/editado é um formulário em 3 passos — ① parceiro e vigência,
// ② faturamento e pagamento, ③ projetos e equipe (no cartão do contrato, depois do 1º salvar). Parceiro e conta bancária
// são CADASTROS (cfg.parceiros / cfg.contasBanco): o contrato escolhe um deles e o cadastro novo só nasce no SALVAR do
// contrato (como o ciclo do cliente em 16), na mesma salvaCfg().
const PC_PEND_ROT={ parceiro:'parceiro', fim:'fim da vigência', conta:'conta bancária' };
// Campos obrigatórios que ainda faltam (contrato antigo abre e salva o resto; a tela só avisa — não bloqueia o que já funciona).
function pcPendencias(c){ const out=[]; if(!c) return out;
  if(!String(c.consultoria||'').trim()&&!pcParceiroDe(c)) out.push(PC_PEND_ROT.parceiro);
  if(!pcData(c.fim)&&!c.semFim) out.push(PC_PEND_ROT.fim);
  if(!pcContaDe(c)&&!String(c.conta||'').trim()) out.push(PC_PEND_ROT.conta);
  return out; }
function pcPendHTML(c){ const p=pcPendencias(c); return p.length?`<span class="pc-pend" data-tip="Cadastro incompleto — abra ✏️ editar e preencha">⚠ complete: ${esc(p.join(', '))}</span>`:''; }
// Rascunho de contrato NOVO: fechamento, nota e prazo nascem vazios — são obrigatórios e a pessoa decide (nada de 25/30 escondido).
function pcNovoRasc(){ const c=pcNovo(); c.fatFecha=''; c.fatDia=''; c.prazoReceb=''; return c; }
function pcContaRot(b){ if(!b) return ''; const x=[b.banco, b.ag?'ag '+b.ag:'', b.cc?'cc '+b.cc:''].filter(Boolean).join(' '); return [b.apelido, x].filter(Boolean).join(' · '); }
function pcGrupos(ordenada){ const g=new Map();
  ordenada.forEach(c=>{ let p=null; try{ p=pcParceiroDe(c); }catch(e){} const nome=(p&&p.nome)||String(c.consultoria||'').trim()||'(sem parceiro)'; const k=p?p.id:'n:'+pcNomeNorm(nome);
    if(!g.has(k)) g.set(k,{ k, nome, p, itens:[] }); g.get(k).itens.push(c); });
  return [...g.values()].sort((a,b)=>a.nome.localeCompare(b.nome,'pt')); }
// 📋 A lista dos contratos, agrupada por PARCEIRO: situação, projetos, profissionais, o que falta preencher e as ações
// (🗂 abrir projetos e equipe · 🗓 abrir a grade · 👁 · ✏️ · ⧉ · 🗑).
function pcListaHTML(ordenada, gestor){
  const grupos=pcGrupos(ordenada); const frio=(n,s)=>`${n} ${n===1?s[0]:s[1]}`;
  const linha=(c)=>{ const id=escA(c.id||'');
    const acoes=`${gestor&&id?`<button class="btn rt-step primario" data-ipj-abre data-ipj-pc="${id}" data-tip="Inclui um projeto do Jira neste contrato: escolhe o projeto, o tipo (alocação ou AMS) e, se quiser, já aloca um profissional">＋ Incluir projeto</button>`:''}<button class="btn rt-step" data-pc-abre="${id}" data-tip="Abre o cartão do contrato já em ③ Projetos e equipe">🗂 Projetos e equipe</button><button class="btn rt-step" data-pc-grade="${id}" data-tip="Abre a 🗓 grade do contrato: previsto × realizado, dia a dia, profissional a profissional">🗓 Abrir a grade</button><button class="btn rt-step" data-ctv="pc|${id}" data-tip="Ver todos os dados deste contrato">👁</button>${gestor&&id?`<button class="btn rt-step" data-pc-edit="${id}" data-tip="Editar o contrato">✏️</button><button class="btn rt-step" data-pc-dup="${id}" data-tip="Abre um contrato novo já preenchido com a configuração deste">⧉</button><button class="btn rt-step" data-pc-del="${id}" data-tip="Remover o contrato">🗑</button>`:''}`;
    try{ const M=PC_MODAL[pcModal(c)]; const s=pcStatus(c); const vh=Number(c.valorHora)||0; const frs=pcFrentes(c); const eq=pcEquipeR(c);
      const vig=`${c.inicio?dataBR(c.inicio):'—'} → ${c.fim?dataBR(c.fim):(c.semFim?'prazo indeterminado':'—')}`;
      return `<tr data-ct-linha="${id}" data-pc-linha="${id}"><td><span class="badge ct-cod">${esc(pcCod(c))}</span> <b>${M[0]} ${esc(M[1])}</b></td>
        <td><span class="badge pc-st-${s.k}">${esc(s.rot)}</span> <span class="muted small">${esc(vig)}</span></td>
        <td class="num">${vh?fmtBRL(vh):'—'}</td>
        <td data-pc-l-proj>${frs.length?`<b>${frs.length}</b> <span class="muted small">${esc(frs.slice(0,3).map(f=>pcFrCurto(f)).join(', '))}${frs.length>3?'…':''}</span>`:'<span class="muted small">nenhum</span>'}</td>
        <td data-pc-l-prof>${eq.length?`<b>${eq.length}</b>`:'<span class="muted small">ninguém</span>'}</td>
        <td>${pcPendHTML(c)}</td><td class="ct-l-acoes pc-l-acoes">${acoes}</td></tr>`; }
    catch(e){ try{ console.error('[parcerias] linha', c&&c.id, e); }catch(_){}
      return `<tr data-ct-linha="${id}" class="ct-l-falha"><td><span class="badge ct-cod">${esc(String(c.cod||'—'))}</span></td><td colspan="5"><b>${esc(String(c.consultoria||'(sem nome)'))}</b> <span class="rp-neg small">⚠ dado inesperado: ${esc(String(e&&e.message||e))}</span></td><td class="ct-l-acoes pc-l-acoes">${acoes}</td></tr>`; } };
  const corpo=grupos.map(G=>`<tr class="pc-l-grp"><td colspan="7"><span class="pc-l-pa">🏢 <b>${esc(G.nome)}</b>${G.p&&G.p.cod?` <span class="badge ct-cod">${esc(G.p.cod)}</span>`:''} <span class="muted small">${frio(G.itens.length,['contrato','contratos'])}</span></span>${gestor&&G.p?` <button class="btn rt-step" data-pc-novo-parc="${escA(G.p.id)}" data-tip="Cadastra outro contrato deste parceiro">＋ contrato deste parceiro</button>`:''}</td></tr>${G.itens.map(linha).join('')}`).join('');
  return `<div class="card full pc-lista"><h2>📋 Contratos <span>${ordenada.length} contrato(s) · ${frio(grupos.length,['parceiro','parceiros'])}</span></h2>
    ${ordenada.length?`<div class="scroll-x"><table class="mp-tab-mini ct-l-tab pc-l-tab"><thead><tr><th>Contrato</th><th>Situação</th><th class="num">Valor-hora</th><th>Projetos</th><th>Profissionais</th><th>Cadastro</th><th></th></tr></thead><tbody>${corpo}</tbody></table></div>`
      :`<div class="estado">Nenhum contrato de parceria ainda.${gestor?' Clique em <b>＋ Novo contrato</b> para cadastrar o primeiro.':''}</div>`}</div>`;
}
// 🏢 Parceiros e contas bancárias (cadastros): ＋ novo · ✏️ · 🗑 (recusa se há contrato). A ficha de edição abre na própria tabela.
const PC_CONTA_USO_ROT={ receber:'recebimento', pagar:'pagamento', ambos:'recebimento e pagamento' };
function pcEntidadesHTML(gestor){
  const st=estado.parcerias||{}; const E=st.ent||null; const aberto=!!st.entAberto||!!E;
  const PA=pcParceiros().slice().sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt')); const CB=pcContasBanco().slice().sort((a,b)=>String(a.apelido).localeCompare(String(b.apelido),'pt'));
  const nPa=(p)=>pcListaR().filter(c=>{ const x=pcParceiroDe(c); return x&&x.id===p.id; }).length; const nCb=(b)=>pcListaR().filter(c=>{ const x=pcContaDe(c); return x&&x.id===b.id; }).length;
  const campo=(id,rot,val,o)=>{ o=o||{}; return `<div class="campo"><label for="${id}">${rot}${o.req?' <span class="pc-req" title="obrigatório">*</span>':''}</label><input type="${o.tipo||'text'}" id="${id}" value="${escA(val==null?'':String(val))}" ${o.ph?`placeholder="${escA(o.ph)}"`:''} ${o.req?'aria-required="true"':''} style="min-width:${o.w||150}px"></div>`; };
  const EC=(E&&E.campos)||{}; const gv=(id,fb)=>Object.prototype.hasOwnProperty.call(EC,id)?EC[id]:fb;
  let ficha='';
  if(gestor&&E&&E.tipo==='pa'){ const p=PA.find(x=>x.id===E.id)||{};
    ficha=`<div class="pc-ent-ficha" data-pc-ent-ficha="pa"><div class="mp-h3">${E.id?'✏️ Editar parceiro':'＋ Novo parceiro'}</div><div class="pc-f-grid">
      ${campo('pc-e-nome','Nome do parceiro',gv('pc-e-nome',p.nome||''),{req:1,w:220,ph:'ex.: Cast Consultoria'})}${campo('pc-e-doc','CNPJ / documento',gv('pc-e-doc',p.doc||''))}${campo('pc-e-contato','Contato',gv('pc-e-contato',p.contato||''))}${campo('pc-e-email','E-mail',gv('pc-e-email',p.email||''),{tipo:'email'})}</div>
      <div class="campo"><label for="pc-e-obs">Observações</label><input type="text" id="pc-e-obs" value="${escA(gv('pc-e-obs',p.obs||''))}" placeholder="opcional"></div>
      <div class="pc-ent-btns"><button class="btn primario" id="pc-e-salvar">${E.id?'Salvar parceiro':'Cadastrar parceiro'}</button><button class="btn" id="pc-e-cancelar">Cancelar</button></div><div class="ap-fb" id="pc-e-fb" hidden></div></div>`; }
  if(gestor&&E&&E.tipo==='cb'){ const b=CB.find(x=>x.id===E.id)||{}; const uso=gv('pc-e-uso',b.uso||'receber');
    ficha=`<div class="pc-ent-ficha" data-pc-ent-ficha="cb"><div class="mp-h3">${E.id?'✏️ Editar conta bancária':'＋ Nova conta bancária'} <span class="mp-dim">contas DA Dexterity</span></div><div class="pc-f-grid">
      ${campo('pc-e-apelido','Apelido da conta',gv('pc-e-apelido',b.apelido||''),{req:1,w:200,ph:'ex.: Itaú PJ'})}${campo('pc-e-banco','Banco',gv('pc-e-banco',b.banco||''))}${campo('pc-e-ag','Agência',gv('pc-e-ag',b.ag||''),{w:90})}${campo('pc-e-cc','Conta',gv('pc-e-cc',b.cc||''),{w:120})}${campo('pc-e-pix','Chave Pix',gv('pc-e-pix',b.pix||''))}${campo('pc-e-titular','Titular',gv('pc-e-titular',b.titular||''))}
      <div class="campo"><label for="pc-e-uso">Uso</label><select id="pc-e-uso">${PC_CONTA_USOS.map(u=>`<option value="${u}" ${uso===u?'selected':''}>${esc(PC_CONTA_USO_ROT[u])}</option>`).join('')}</select></div></div>
      <div class="pc-ent-btns"><button class="btn primario" id="pc-e-salvar">${E.id?'Salvar conta':'Cadastrar conta'}</button><button class="btn" id="pc-e-cancelar">Cancelar</button></div><div class="ap-fb" id="pc-e-fb" hidden></div></div>`; }
  const tPa=`<div class="pc-ent-col"><div class="mp-h3">🏢 Parceiros <span class="mp-dim">${PA.length}</span>${gestor?` <button class="btn rt-step" data-pc-pa-novo="1">＋ Novo parceiro</button>`:''}</div>
    ${PA.length?`<div class="scroll-x"><table class="mp-tab-mini pc-ent-tab" data-pc-ent-tab="pa"><thead><tr><th>ID</th><th>Parceiro</th><th>Documento</th><th>Contato</th><th class="num">Contratos</th><th></th></tr></thead><tbody>${PA.map(p=>`<tr data-pc-pa="${escA(p.id)}"><td><span class="badge ct-cod">${esc(p.cod||'—')}</span></td><td><b>${esc(p.nome)}</b></td><td>${esc(p.doc||'—')}</td><td class="small">${esc([p.contato,p.email].filter(Boolean).join(' · ')||'—')}</td><td class="num">${nPa(p)}</td><td class="pc-ent-acoes">${gestor?`<button class="btn rt-step" data-pc-pa-edit="${escA(p.id)}" data-tip="Editar (renomear atualiza o nome nos contratos)">✏️</button><button class="btn rt-step" data-pc-pa-del="${escA(p.id)}" data-tip="Excluir (só sem contratos)">🗑</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="estado">Nenhum parceiro cadastrado — ele nasce no primeiro contrato (ou em ＋ Novo parceiro).</div>'}</div>`;
  const tCb=`<div class="pc-ent-col"><div class="mp-h3">🏦 Contas bancárias <span class="mp-dim">${CB.length}</span>${gestor?` <button class="btn rt-step" data-pc-cb-novo="1">＋ Nova conta</button>`:''}</div>
    ${CB.length?`<div class="scroll-x"><table class="mp-tab-mini pc-ent-tab" data-pc-ent-tab="cb"><thead><tr><th>Conta</th><th>Banco · ag · cc</th><th>Pix</th><th>Uso</th><th class="num">Contratos</th><th></th></tr></thead><tbody>${CB.map(b=>`<tr data-pc-cb="${escA(b.id)}"><td><b>${esc(b.apelido)}</b>${b.titular?`<div class="muted small">${esc(b.titular)}</div>`:''}</td><td class="small">${esc([b.banco,b.ag?'ag '+b.ag:'',b.cc?'cc '+b.cc:''].filter(Boolean).join(' · ')||'— (completar)')}</td><td class="small">${esc(b.pix||'—')}</td><td class="small">${esc(PC_CONTA_USO_ROT[b.uso]||'recebimento')}</td><td class="num">${nCb(b)}</td><td class="pc-ent-acoes">${gestor?`<button class="btn rt-step" data-pc-cb-edit="${escA(b.id)}" data-tip="Editar (renomear atualiza a conta nos contratos)">✏️</button><button class="btn rt-step" data-pc-cb-del="${escA(b.id)}" data-tip="Excluir (só sem contratos)">🗑</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="estado">Nenhuma conta cadastrada — ela nasce no primeiro contrato (ou em ＋ Nova conta).</div>'}</div>`;
  return `<details class="card full pc-ent" data-pc-det="ent" ${aberto?'open':''}><summary><h2>🏢 Parceiros e contas bancárias <span>${PA.length} parceiro(s) · ${CB.length} conta(s)</span></h2></summary>
    <div class="muted small">Quem contrata a Dexterity e em que conta a Dexterity recebe. O contrato <b>escolhe</b> um parceiro e uma conta daqui (ou cadastra na hora); renomear atualiza todos os contratos.</div>
    <div class="pc-ent-grid">${tPa}${tCb}</div>${ficha}</details>`;
}
// 🧾 Próximas notas e 💰 Fluxo de caixa descem para gavetas recolhidas, com o resumo à vista.
function pcGavetaHTML(id, titulo, resumo, html){ if(!html) return ''; const st=estado.parcerias||{}; const aberto=!!(st.det&&st.det[id]);
  return `<details class="card full pc-det" data-pc-det="${id}" ${aberto?'open':''}><summary><b>${titulo}</b> <span class="muted small">${resumo}</span></summary>${html}</details>`; }
function renderParcerias(){
  const cont=document.getElementById('conteudo'); const st=estado.parcerias=estado.parcerias||{}; const gestor=pcPodeEditar();
  // 📋 (2026-11-02) registro que não é contrato (null, texto…) fica fora — antes um só derrubava a tela inteira.
  const listaTodos=pcLista(); const lista=listaTodos.filter(ctItemValido); const nInval=listaTodos.length-lista.length;
  // contratos antigos ganham o ID e o parceiro/conta CADASTRADOS (migração determinística) — uma gravação só
  if(gestor&&cfgShared){ let mudou=false; try{ mudou=pcMigraEntidades(); }catch(e){ try{ console.error('[parcerias] migração', e); }catch(_){} } if(ctGaranteCodigos(lista,'PC','pcSeq')) mudou=true; if(mudou) salvaCfg(); }
  const edit=st.editId?pcDe(st.editId):null; if(st.editId&&!edit) st.editId=null;
  const hoje=hojeSP();
  const intro=`<div class="card full pc-intro"><h2>🤝 Contratos de parceria <span>parceiro → contrato → projetos → profissionais alocados</span></h2>
    <div class="muted small">Quem contrata a Dexterity, o que foi combinado e quem trabalha em cada projeto. ${gestor?'':(PC_SO_GESTORES?'<b>Somente gestores editam</b>; você está vendo em modo leitura.':'🔐 <b>Para editar, identifique-se</b> em ⏱ Apontar (e-mail + token do Jira). <button class="btn" data-goto="apontar">⏱ Apontar</button>')}</div>
    <details class="pc-saiba"><summary>saiba mais</summary><div class="muted small">Cada contrato guarda o <b>parceiro</b> (cadastro), a <b>modalidade</b> (horas abertas, atendimento AMS ou demanda com horas fechadas), a <b>vigência</b> (início e fim), o <b>valor da hora</b>, o <b>fechamento mensal</b> e o <b>dia da nota</b> (ajustáveis mês a mês no 📅), o <b>prazo de pagamento</b> e a <b>conta bancária</b> em que a Dexterity recebe. Dentro do contrato ficam os <b>🗂 projetos</b> — <b>⏱ alocação</b> (faturada pelas horas alocadas, mesmo que a equipe repasse tarefas ou use um acelerador) e <b>🛠️ AMS sob demanda</b> (faturada pelas horas atendidas) — e, dentro de cada projeto, os <b>👥 profissionais alocados</b>. O dia a dia (previsto × realizado) fica na <b>🗓 grade</b>. No fechamento, <b>📥 importe a planilha de apontamentos aprovados</b> do parceiro: ela vira a <b>✔ apuração</b> que vai para a nota e para o Odoo. O <b>💰 fluxo de caixa</b> mostra quando cada nota entra no caixa e a 💹 Rentabilidade usa o contrato como base do plano.</div></details>
    <div class="pc-intro-btns">${gestor&&!st.novo&&!edit?'<button class="btn primario" data-pc-novo="1">＋ Novo contrato</button>':''}<button class="btn" data-goto="rentab">💹 Rentabilidade</button><button class="btn" data-goto="admin">⚙️ Contratos (Admin)</button></div></div>`;
  // O formulário nasce do RASCUNHO (st.rasc): no contrato novo ele já existe; na edição é a cópia do contrato.
  // O rascunho acompanha o que a pessoa digita (pcGuardaRasc → rasc._form, um mapa id → valor), então um render() vindo de fora —
  // o catálogo de projetos que chega, um conflito da config compartilhada, a troca de tema — ou sair da tela e voltar não apaga nada.
  if(gestor&&(st.novo||edit)&&!st.rasc) st.rasc=edit?JSON.parse(JSON.stringify(edit)):pcNovoRasc();
  const chaveForm=gestor&&(st.novo||edit)?(edit?edit.id:'novo'):'';
  const form=chaveForm?pcFormHTML(st.rasc, !edit, chaveForm):'';
  const ordem={avencer:0,vigente:1,futuro:2,encerrado:3};
  // Cada cartão é montado à parte: um contrato com dado inesperado vira um cartão simples COM O MOTIVO (ctCardFalhaHTML,
  // 16), em vez de sumir com a lista inteira — e a 📋 lista do topo mostra todos, com 👁 ver / ✏️ editar / 🗑 remover.
  const stK=(c)=>{ try{ return ordem[pcStatus(c).k]; }catch(e){ return 9; } };
  const ordenada=lista.slice().sort((a,b)=>(stK(a)-stK(b))||String(a.consultoria||'').localeCompare(String(b.consultoria||''),'pt'));
  const cards=ordenada.map(c=>{ try{ return pcCardHTML(c, gestor, (st.aba&&st.aba.id===c.id)?st.aba.qual:'', hoje); }catch(e){ return ctCardFalhaHTML(c, e, 'pc', gestor); } }).join('');
  const bloco=(nome, fn)=>{ try{ return fn(); }catch(e){ try{ console.error('[parcerias] '+nome, e); }catch(_){} return `<div class="aviso">⚠ Não consegui montar <b>${esc(nome)}</b> (<code>${esc(String(e&&e.message||e))}</code>). O resto da tela segue normal.</div>`; } };
  const tabela=bloco('📋 Contratos', ()=>pcListaHTML(ordenada, gestor));
  const aVencer=lista.filter(c=>{ try{ return pcStatus(c).k==='avencer'; }catch(e){ return false; } });
  const aviso=aVencer.length?`<div class="aviso">⏰ <b>${aVencer.length} contrato(s) dentro do período de aviso</b>: ${aVencer.map(c=>{ const s=pcStatus(c); return `<b>${esc(c.consultoria||'')}</b> vence em ${dataBR(c.fim)} (aviso prévio ${s.avisoPassou?'<span class="rp-neg">deveria ter sido dado até':'até'} ${dataBR(s.avisoAte)}${s.avisoPassou?'</span>':''})`; }).join(' · ')}.</div>`:'';
  const notas=(typeof pcProximasNotasHTML==='function')?bloco('🧾 Próximas notas', ()=>{ const h=pcProximasNotasHTML(lista, hoje); if(!h) return ''; let r='';
    try{ const n=(typeof pcNotasPendentes==='function')?pcNotasPendentes(hoje,31,45):[]; const at=n.filter(x=>x.atrasada).length; r=n.length?`${n.length} nota(s)${at?` · <b class="rp-neg">${at} atrasada(s)</b>`:''}`:'nada pendente'; }catch(e){ r=''; }
    return pcGavetaHTML('notas','🧾 Próximas notas',r,h); }):'';
  const caixa=(typeof pcCaixaHTML==='function')?bloco('💰 Fluxo de caixa', ()=>pcGavetaHTML('caixa','💰 Fluxo de caixa','recebimentos previstos mês a mês',pcCaixaHTML(lista, hoje))):'';   // 💰 16f
  const ent=bloco('🏢 Parceiros e contas', ()=>pcEntidadesHTML(gestor));
  // O formulário já aberto é REAPROVEITADO (mesmo nó, com o que está digitado e o cursor onde estava) quando o
  // redesenho é do mesmo contrato — só o resto da tela é reconstruído.
  const formVelho=cont.querySelector('.pc-form'); const ativo=document.activeElement; const foco=ctFocoGuarda(/^pc-(e|al)-/);
  const arvore=el(`<div class="pc-tela">${intro}${form}${ctInvalidosHTML(nInval,'pc',gestor)}${tabela}${aviso}
    <div class="card full pc-cartoes"><h2>Contratos cadastrados <span>${lista.length}</span></h2>
      ${lista.length?`<div class="ad-grid pc-grid">${cards}</div>`:`<div class="estado">Nenhum contrato de parceria ainda.${gestor?' Clique em <b>＋ Novo contrato</b> para cadastrar o primeiro.':''}</div>`}</div>${ent}${notas}${caixa}</div>`);
  const reusa=!!(formVelho&&chaveForm&&formVelho.getAttribute('data-pc-form')===chaveForm);
  if(reusa){ const novo=arvore.querySelector('.pc-form'); if(novo) novo.replaceWith(formVelho); }
  cont.replaceChildren(arvore);
  if(reusa&&ativo&&formVelho.contains(ativo)){ try{ ativo.focus({preventScroll:true}); }catch(e){} }
  ctFocoRestaura(foco);
  pcPreview();
  if(typeof pcOdooAoAbrir==='function') try{ pcOdooAoAbrir(lista); }catch(e){}   // 16c: lê o Odoo dos contratos com ordem (a cada 10 min)
  // 🦴 vindo da espinha do projeto: o contrato da consultoria em destaque e à vista
  if(st.destaque){ const card=cont.querySelector(`[data-pc-card="${st.destaque}"]`); if(card) setTimeout(()=>{ try{ card.scrollIntoView({behavior:'smooth',block:'start'}); }catch(e){} },60); }
  ['pc-f-inicio','pc-f-fim'].forEach(id=>{ const d=document.getElementById(id); if(d&&!d.hasAttribute('data-picker')){ d.setAttribute('data-picker','1'); d.addEventListener('click',()=>{ try{ if(d.showPicker) d.showPicker(); }catch(e){} }); } });
}
// O rascunho do formulário acompanha cada tecla: `rasc._form` = mapa id → valor de TODO campo do formulário (contrato, parceiro novo,
// conta nova). É dele que o formulário renasce em qualquer redesenho (campo novo no formulário = nada a registrar, o mapa pega o id).
function pcGuardaRasc(){ const st=estado.parcerias; if(!st||!(st.novo||st.editId)) return;
  if(!st.rasc) st.rasc=st.editId?JSON.parse(JSON.stringify(pcDe(st.editId)||pcNovoRasc())):pcNovoRasc();
  const F=st.rasc._form=st.rasc._form||{};
  document.querySelectorAll('.pc-form [id^="pc-f-"]').forEach(e=>{ if(!/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) return; if(e.type==='button') return; F[e.id]=e.type==='checkbox'?(e.checked?'1':''):String(e.value); }); }
function pcOptsParceiros(sel){ const L=pcParceiros().slice().sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt'));
  return `<option value="">— escolha o parceiro —</option>${L.map(p=>`<option value="${escA(p.id)}" ${p.id===sel?'selected':''}>${esc(p.nome)}${p.cod?' · '+esc(p.cod):''}</option>`).join('')}<option value="__novo" ${sel==='__novo'?'selected':''}>＋ Novo parceiro…</option>`; }
function pcOptsContas(sel){ const L=pcContasBanco().filter(b=>b.uso!=='pagar'||b.id===sel).sort((a,b)=>String(a.apelido).localeCompare(String(b.apelido),'pt'));
  return `<option value="">— escolha a conta —</option>${L.map(b=>`<option value="${escA(b.id)}" ${b.id===sel?'selected':''}>${esc(pcContaRot(b))}</option>`).join('')}<option value="__nova" ${sel==='__nova'?'selected':''}>＋ Nova conta…</option>`; }
function pcFormHTML(c, novo, chave){
  const F=c._form||{}; const gv=(id,fb)=>Object.prototype.hasOwnProperty.call(F,id)?F[id]:fb; const nz=(x)=>x==null?'':String(x);
  const dupDe=novo&&c._dupDe; const pa=pcParceiroDe(c); const cb=pcContaDe(c);
  const parcSel=gv('pc-f-parceiro', pa?pa.id:''); const contaSel=gv('pc-f-conta-id', cb?cb.id:''); const semFim=gv('pc-f-semfim', c.semFim?'1':'')==='1';
  const req=' <span class="pc-req" title="obrigatório">*</span>'; const pend=novo?[]:pcPendencias(c);
  const campo=(id,rot,html,o)=>{ o=o||{}; return `<div class="campo${o.cls?' '+o.cls:''}"><label for="${id}">${rot}${o.req?req:''}</label>${html}${o.dica?`<div class="muted small" ${o.dicaId?`id="${o.dicaId}"`:''}>${o.dica}</div>`:''}</div>`; };
  const inp=(id,tipo,val,extra)=>`<input type="${tipo}" id="${id}" value="${escA(nz(gv(id,val)))}" ${extra||''}>`;
  return `<div class="card full pc-form" data-pc-form="${escA(chave||(novo?'novo':c.id))}"><h2>${dupDe?`⧉ Novo contrato — cópia de ${esc(dupDe.cod||'')} ${esc(dupDe.nome||'')}`:(novo?'＋ Novo contrato de parceria':`✏️ Editar contrato <span class="badge ct-cod" data-tip="ID do contrato">${esc(pcCod(c))}</span>`)}${dupDe?'':` <span>${esc(c.consultoria||'')}</span>`}</h2>
    ${dupDe?'<div class="aviso">⧉ Cópia pronta para ajustar: confira o parceiro e as datas e clique em <b>Cadastrar contrato</b>. Vieram a modalidade, os valores, o faturamento, a conta, os documentos, a equipe e o rateio; a ordem de venda no Odoo, as horas extras, a previsão digitada e o histórico ficam só no original.</div>':''}
    ${pend.length?`<div class="aviso" data-pc-f-pend>⚠ Este contrato é antigo e ainda não tem: <b>${esc(pend.join(', '))}</b>. Dá para salvar o resto agora; complete quando puder.</div>`:''}
    <div class="muted small pc-f-leg"><span class="pc-req">*</span> obrigatório</div>
    <section class="pc-passo" data-pc-passo="1"><h3><span class="pc-n">1</span> Parceiro e vigência</h3><div class="pc-f-grid">
      ${campo('pc-f-parceiro','Parceiro',`<select id="pc-f-parceiro" aria-required="true">${pcOptsParceiros(parcSel)}</select>`,{req:1,dica:'Quem contrata a Dexterity. Escolha um já cadastrado ou crie na hora.'})}
      <div class="pc-f-sub" id="pc-f-np" ${parcSel==='__novo'?'':'hidden'}><div class="muted small">O parceiro só é cadastrado quando você <b>salvar o contrato</b>.</div><div class="pc-f-grid">
        ${campo('pc-f-np-nome','Nome do parceiro',inp('pc-f-np-nome','text','','placeholder="ex.: Cast Consultoria" aria-required="true"'),{req:1})}
        ${campo('pc-f-np-doc','CNPJ / documento',inp('pc-f-np-doc','text',''))}
        ${campo('pc-f-np-contato','Contato',inp('pc-f-np-contato','text',''))}
        ${campo('pc-f-np-email','E-mail',inp('pc-f-np-email','email',''))}</div></div>
      ${campo('pc-f-inicio','Início da vigência',inp('pc-f-inicio','date',c.inicio||'','aria-required="true"'),{req:1})}
      ${campo('pc-f-fim','Fim da vigência',`${inp('pc-f-fim','date',c.fim||'',`aria-required="true" ${semFim?'disabled':''}`)}<label class="pc-f-semfim"><input type="checkbox" id="pc-f-semfim" ${semFim?'checked':''}> prazo indeterminado</label>`,{req:1})}
      ${campo('pc-f-modal','Modalidade de contratação',`<select id="pc-f-modal">${Object.entries(PC_MODAL).map(([k,t])=>`<option value="${k}" ${gv('pc-f-modal',pcModal(c))===k?'selected':''}>${t[0]} ${t[1]}</option>`).join('')}</select>`,{dica:esc(PC_MODAL[pcModal(c)][2]),dicaId:'pc-f-modal-dica'})}
      ${campo('pc-f-vh','Valor da hora negociada (R$)',inp('pc-f-vh','number',c.valorHora||'','min="0" step="0.01" placeholder="ex.: 220" style="width:120px"'))}
      ${campo('pc-f-aviso','Período de aviso (dias)',inp('pc-f-aviso','number',c.avisoDias!=null?c.avisoDias:30,'min="0" step="1" style="width:90px" data-tip="Dias de aviso prévio para encerrar ou renovar; a tela avisa quando o contrato entra nesse período"'))}
    </div></section>
    <section class="pc-passo" data-pc-passo="2"><h3><span class="pc-n">2</span> Faturamento e pagamento</h3><div class="pc-f-grid">
      ${campo('pc-f-fecha','Fechamento mensal (dia do mês)',inp('pc-f-fecha','number',nz(c.fatFecha)||(novo?'':31),'min="1" max="31" step="1" placeholder="ex.: 25" style="width:100px" aria-required="true" data-tip="Até que dia vai o ciclo de faturamento (ex.: 25 = de 26 do mês anterior a 25 deste; 31 = mês civil). É o padrão: cada ciclo pode ter início e fim próprios no 📅 do contrato"'),{req:1,dica:'25 = do dia 26 ao 25 · 31 = mês civil'})}
      ${campo('pc-f-nota','Dia da nota (faturamento)',inp('pc-f-nota','number',c.fatDia||'','min="1" max="31" step="1" placeholder="= fechamento" style="width:110px" data-tip="Dia em que a nota é emitida: no próprio mês se for igual/depois do fechamento, senão no mês seguinte"'))}
      ${campo('pc-f-prazo','Prazo de pagamento (dias após a nota)',inp('pc-f-prazo','number',(c.prazoReceb!=null&&c.prazoReceb!=='')?c.prazoReceb:(novo?'':30),'min="0" max="365" step="1" placeholder="ex.: 30" style="width:100px" aria-required="true" data-tip="Dias corridos depois da nota até o parceiro pagar. É o que o 💰 fluxo de caixa usa; quando a fatura já existe no Odoo, vale o vencimento dela"'),{req:1})}
      ${campo('pc-f-conta-id','Conta bancária de recebimento',`<select id="pc-f-conta-id" aria-required="true">${pcOptsContas(contaSel)}</select>`,{req:1,dica:'A conta DA Dexterity em que este contrato recebe.'})}
      <div class="pc-f-sub" id="pc-f-nc" ${contaSel==='__nova'?'':'hidden'}><div class="muted small">A conta só é cadastrada quando você <b>salvar o contrato</b>.</div><div class="pc-f-grid">
        ${campo('pc-f-nc-apelido','Apelido da conta',inp('pc-f-nc-apelido','text','','placeholder="ex.: Itaú PJ" aria-required="true"'),{req:1})}
        ${campo('pc-f-nc-banco','Banco',inp('pc-f-nc-banco','text',''))}
        ${campo('pc-f-nc-ag','Agência',inp('pc-f-nc-ag','text','','style="width:90px"'))}
        ${campo('pc-f-nc-cc','Conta',inp('pc-f-nc-cc','text','','style="width:120px"'))}
        ${campo('pc-f-nc-pix','Chave Pix',inp('pc-f-nc-pix','text',''))}
        ${campo('pc-f-nc-titular','Titular',inp('pc-f-nc-titular','text',''))}</div></div>
      ${campo('pc-f-ret','Retenção na fonte (%)',inp('pc-f-ret','number',c.retPct||'','min="0" max="60" step="0.01" placeholder="0" style="width:90px" data-tip="Impostos que o parceiro retém ao pagar (IR, PIS/COFINS/CSLL, ISS…). Opcional: o 💰 fluxo de caixa mostra o líquido quando informado"'))}
    </div>
    <div class="aviso pc-prev" id="pc-f-prev"></div></section>
    <details class="pc-f-mais" ${(c.contato||c.obs||c.pasta||F['pc-f-contato']||F['pc-f-obs']||F['pc-f-pasta'])?'open':''}><summary>Outros dados (contato, observações, pasta no SharePoint)</summary>
      <div class="campo"><label for="pc-f-contato">Contato na consultoria</label>${inp('pc-f-contato','text',c.contato||'','placeholder="nome / e-mail"')}</div>
      <div class="campo"><label for="pc-f-obs">Observações</label>${inp('pc-f-obs','text',c.obs||'','placeholder="opcional (ex.: reajuste anual pelo IPCA, NF até o dia 28)"')}</div>
      <div class="campo"><label for="pc-f-pasta">📂 Pasta do contrato (SharePoint)</label>
        <span style="display:flex;gap:6px;align-items:center">${inp('pc-f-pasta','url',c.pasta||'','placeholder="https://dexterity.sharepoint.com/..." style="min-width:280px" data-tip="Cole o link da pasta onde o contrato está guardado. O painel guarda só o endereço — o arquivo continua lá e abre com a sua conta."')}<button class="btn rt-step" id="pc-f-abrir-pasta" type="button" data-tip="Testar o link numa aba nova">abrir ↗</button></span>
        <div class="muted small">Depois de salvar, os arquivos (contrato, aditivos, proposta) entram em <b>📄 Documentos</b>, no cartão do contrato.</div></div></details>
    <section class="pc-passo pc-passo3" data-pc-passo="3"><h3><span class="pc-n">3</span> Projetos e equipe</h3>
      <div class="muted small">${novo?'Depois de <b>cadastrar o contrato</b>, ele abre no próprio cartão em <b>③ Projetos e equipe</b>: inclua o projeto do Jira e aloque os profissionais dentro dele.':'Os projetos do contrato ficam no <b>cartão</b>, logo abaixo (🗂 Projetos e equipe) — e dá para incluir mais um agora.'}</div>
      ${novo?'':(()=>{ let frs=[]; try{ frs=pcFrentes(c); }catch(e){} return `<div class="pc-f-projs" data-pc-f-projs>${frs.length?frs.map(f=>`<span class="pc-fr-chip pc-fr-${pcFrTipo(f)}">${PC_FR_TIPOS[pcFrTipo(f)][0]} ${esc(pcFrCurto(f))}${f.proj?' · '+esc(f.proj):''}</span>`).join(' '):'<span class="muted small">nenhum projeto ainda</span>'} <button type="button" class="btn rt-step" data-ipj-abre data-ipj-pc="${escA(c.id)}">＋ Incluir projeto agora</button></div>`; })()}</section>
    <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"><button class="btn primario" id="pc-f-salvar" data-pc-id="${escA(c.id)}">${novo?'Cadastrar contrato':'Salvar alterações'}</button><button class="btn" id="pc-f-cancelar">Cancelar</button></div>
    <div class="ap-fb" id="pc-f-fb" hidden role="alert"></div></div>`;
}
// Exemplo vivo do calendário com o que está digitado no formulário.
function pcPreview(){
  const box=document.getElementById('pc-f-prev'); if(!box) return; const v=(id)=>{ const e=document.getElementById(id); return e?String(e.value).trim():''; };
  const c={ fatFecha:Number(v('pc-f-fecha'))||31, fatDia:Number(v('pc-f-nota'))||0, ajustes:{} }; const ym=hojeSP().slice(0,7); const P=pcPeriodo(c,ym), Q=pcPeriodo(c,pcYmSoma(ym,1));
  const fim=v('pc-f-fim'); const aviso=Number(v('pc-f-aviso'))||0; const avisoAte=pcData(fim)?voltaDias(fim,aviso):'';
  const prazo=v('pc-f-prazo')!==''?Math.max(0,Math.round(Number(v('pc-f-prazo'))||0)):null;
  box.innerHTML=`📅 <b>Como fica:</b> período de ${esc(labelMesAbbr(P.ym))} = ${dataBR(P.ini)} → ${dataBR(P.fim)}, nota em <b>${dataBR(P.nota)}</b>${prazo!=null?`, pagamento em <b>${dataBR(pcMaisDias(P.nota,prazo))}</b>`:''}; ${esc(labelMesAbbr(Q.ym))} = ${dataBR(Q.ini)} → ${dataBR(Q.fim)}, nota em <b>${dataBR(Q.nota)}</b>.${avisoAte?` ⏰ Com fim em ${dataBR(fim)} e ${aviso} dia(s) de aviso, o aviso prévio vai até <b>${dataBR(avisoAte)}</b>.`:''} <span class="muted small">Datas de um mês específico se ajustam depois, no 📅 calendário do contrato.</span>`;
  const md=document.getElementById('pc-f-modal'), dica=document.getElementById('pc-f-modal-dica'); if(md&&dica) dica.textContent=PC_MODAL[PC_MODAL[md.value]?md.value:'horas'][2];
}
function pcCardHTML(c, gestor, aba, hoje){
  const s=pcStatus(c); const M=PC_MODAL[pcModal(c)]; const vh=Number(c.valorHora)||0; const planos=pcPlanosDe(c.id);
  const ym=hoje.slice(0,7); const atual=pcPeriodo(c, pcFechamento(c,ym)<hoje?pcYmSoma(ym,1):ym);
  const dl=(l,v)=>`<div class="ams-dl"><div class="dt">${l}</div><div class="dd">${v}</div></div>`;
  const hist=Array.isArray(c.hist)?c.hist.slice().reverse():[];
  const dest=(estado.parcerias&&estado.parcerias.destaque)===c.id;
  const docs=pcDocs(c).filter(d=>pcUrl(d.url)); const pasta=pcUrl(c.pasta); const plan=pcPlanejamento(c); const frs=pcFrentes(c);
  return `<div class="ad-card pc-card pc-${s.k}${aba?' pc-aberto':''}${dest?' pc-dest':''}" data-pc-card="${escA(c.id)}">
    <div class="ad-top"><span class="badge ct-cod" data-tip="ID do contrato — use para citar e procurar">${esc(pcCod(c))}</span> <strong>${esc(c.consultoria||'(sem nome)')}</strong> <span class="badge rp-tipo" data-tip="${escA(M[2])}">${M[0]} ${M[1]}</span> <span class="badge pc-st-${s.k}">${esc(s.rot)}</span> ${pcPendHTML(c)}<span class="spacer"></span>
      ${gestor?`<button class="btn" data-pc-edit="${escA(c.id)}">editar</button><button class="btn" data-pc-dup="${escA(c.id)}" data-tip="Abre um contrato novo já preenchido com a configuração deste">⧉ duplicar</button><button class="btn" data-pc-del="${escA(c.id)}">remover</button>`:''}</div>
    <div class="ams-dgrid">
      ${dl('Validade', `${c.inicio?dataBR(c.inicio):'—'} → ${c.fim?dataBR(c.fim):(c.semFim?'prazo indeterminado':'sem fim')}`)}
      ${dl('Aviso prévio', c.fim?`${Number(c.avisoDias)||0} dia(s) · até ${dataBR(s.avisoAte)}${s.k==='avencer'?(s.avisoPassou?' <span class="rp-neg">(passou)</span>':' <span class="rp-neg">(agora)</span>'):''}`:`${Number(c.avisoDias)||0} dia(s)`)}
      ${dl('Valor-hora', vh?fmtBRL(vh):'—')}
      ${dl('Fechamento (padrão)', `dia ${c.fatFecha||31}${(c.fatFecha||31)>=31?' (mês civil)':''}`)}
      ${dl('Nota', c.fatDia?`dia ${c.fatDia}`:'no fechamento')}
      ${dl('Recebimento', `${pcPrazo(c)} dia(s) após a nota`)}
      ${dl('Período atual', `${dataBR(atual.ini)} → ${dataBR(atual.fim)} · nota ${dataBR(atual.nota)}${atual.ajustado?' ✎':''}`)}
      ${dl('Conta de recebimento', (pcContaDe(c)||c.conta)?esc(pcContaDe(c)?pcContaRot(pcContaDe(c)):c.conta):'—')}
      ${dl('Contato', c.contato?esc(c.contato):'—')}
    </div>
    <div class="pc-docs-l">${pasta?`<a class="btn rt-step pc-doc" href="${escA(pasta)}" target="_blank" rel="noopener noreferrer" data-tip="${escA('Abrir a pasta do contrato no SharePoint — '+pcUrlCurta(pasta))}">📂 Pasta do contrato</a>`:''}${
      docs.slice(0,4).map(d=>{ const T=pcDocTipo(d); return `<a class="btn rt-step pc-doc" href="${escA(pcUrl(d.url))}" target="_blank" rel="noopener noreferrer" data-tip="${escA(T[2]+' — '+pcUrlCurta(d.url))}">${T[1]} ${esc(d.nome||T[2])}</a>`; }).join('')}${
      docs.length>4?`<span class="muted small">+${docs.length-4} em 📄 Documentos</span>`:''}${
      !pasta&&!docs.length?`<span class="muted small">📂 Nenhum documento cadastrado${gestor?' — informe a <b>pasta do contrato</b> em ✏️ editar e os arquivos em 📄 Documentos':''}.</span>`:''}</div>
    <div class="ams-dprojs muted small">👥 Equipe: ${plan.eq.length?`<b>${plan.eq.length}</b> recurso(s)`:'ninguém alocado ainda'}${plan.periodos.length?` · <b>${fmtHd(plan.totalH)}</b> ${frs.length?'previstas/apuradas':'previstas'}${plan.vh||frs.length?` · <b>${fmtBRL(plan.totalV)}</b>`:''}${plan.de?` · ${dataBR(plan.de)} → ${dataBR(plan.ate)}`:''}`:''}</div>
    <div class="ams-dprojs muted small pc-fr-l">🗂 Projetos: ${frs.length?frs.map(f=>`<span class="pc-fr-chip pc-fr-${pcFrTipo(f)}" data-tip="${escA(`${PC_FR_TIPOS[pcFrTipo(f)][1]}${f.ref?' · '+f.ref:''}${f.proj?' · Jira '+f.proj:''}`)}">${PC_FR_TIPOS[pcFrTipo(f)][0]} ${esc(pcFrCurto(f))}</span>${f.proj?` ${projChipsFicha([f.proj])}`:''}`).join(' '):`<span class="muted">nenhum — ${gestor?'use <b>＋ Incluir projeto</b> (ou <b>📥 importe os apontamentos</b> do parceiro)':'o contrato fatura como um bloco só'}</span>`}${gestor?` <button type="button" class="btn rt-step" data-ipj-abre data-ipj-pc="${escA(c.id)}">＋ Incluir projeto</button>`:''}${plan.nSemApur?` · <span class="rp-neg">⚠ ${plan.nSemApur} período(s) fechado(s) sem apuração</span>`:''}</div>
    <div class="ams-dprojs muted small">💹 Planos na Rentabilidade: ${planos.length?planos.map(p=>`<span class="lnk" data-pc-plano="${escA(p.id)}">${esc(p.nome||p.projeto||p.id)}</span>${p.projeto?` ${projChipsFicha([p.projeto])}`:''}`).join(', '):'nenhum ainda'}${Object.keys(c.ajustes||{}).length?` · 📅 ${Object.keys(c.ajustes).length} ciclo(s) com datas próprias`:''}${(()=>{ const n=pcFrentes(c).reduce((s,f)=>s+Object.keys(pcDiario(c)[f.id]||{}).length,0); return n?` · ✎ ${n} dia(s) de ajuste antigo por projeto (veja na 🗓 grade)`:''; })()}</div>
    ${typeof pcOdooResumo==='function'?`<div class="ams-dprojs muted small pc-odoo-l">${pcOdooResumo(c, plan)}</div>`:''}
    ${c.obs?`<div class="ams-dobs muted small"><strong>Obs.:</strong> ${esc(c.obs)}</div>`:''}
    <div class="ad-cons pc-gav">
      <button class="btn rt-step${aba==='proj'?' on':''}" data-pc-proj="${escA(c.id)}">🗂 ${aba==='proj'?'Fechar projetos e equipe':`Projetos e equipe${frs.length?` (${frs.length})`:''}`}</button>
      <button class="btn rt-step" data-pc-grade="${escA(c.id)}" data-tip="Previsto × realizado, dia a dia, profissional a profissional">🗓 Abrir a grade</button>
      <button class="btn rt-step${aba==='equipe'?' on':''}" data-pc-eq="${escA(c.id)}">👥 ${aba==='equipe'?'Fechar equipe':`Equipe por pessoa${plan.eq.length?` (${plan.eq.length})`:''}`}</button>
      <button class="btn rt-step${aba==='fat'?' on':''}" data-pc-fat="${escA(c.id)}">🧾 ${aba==='fat'?'Fechar faturamentos':`Faturamentos${(typeof pcOdoo==='function'&&pcOdoo(c))?' · '+esc(pcOdoo(c).name||'Odoo'):''}`}</button>
      <button class="btn rt-step${aba==='cal'?' on':''}" data-pc-cal="${escA(c.id)}">📅 ${aba==='cal'?'Fechar ciclos':'Ciclos de faturamento'}</button>
      <button class="btn rt-step${aba==='docs'?' on':''}" data-pc-docs="${escA(c.id)}">📄 ${aba==='docs'?'Fechar documentos':`Documentos${docs.length?` (${docs.length})`:''}`}</button>
      ${gestor&&typeof pcImpAbre==='function'?`<button class="btn rt-step pc-imp-btn" data-pc-imp="${escA(c.id)}" data-tip="Leia a planilha de apontamentos aprovados do parceiro (Excel ou colada): ela cria os projetos, lança as horas apuradas de cada período e sugere a alocação">📥 Importar apontamentos</button>`:''}
      <span class="muted small">${c.atualizadoEm?`atualizado ${dataBR(c.atualizadoEm)}${c.atualizadoPor?' por '+esc(c.atualizadoPor):''}`:''}</span></div>
    ${aba==='proj'?pcFrentesHTML(c, gestor, plan, hoje):aba==='cal'?pcCalendarioHTML(c, gestor, hoje):aba==='equipe'?pcEquipeHTML(c, gestor, plan):aba==='docs'?pcDocsHTML(c, gestor):(aba==='fat'&&typeof pcFaturamentosHTML==='function')?pcFaturamentosHTML(c, gestor, plan, hoje):''}
    ${hist.length?`<details class="rm-det"><summary>🕓 Histórico (${hist.length})</summary><table class="mp-tab-mini rp-hist"><tbody>${hist.slice(0,8).map(h=>`<tr><td class="muted small">${esc(pcQuando(h.em))}</td><td>${esc(h.por||'')}</td><td class="small">${esc(h.d||'')}</td></tr>`).join('')}</tbody></table></details>`:''}
  </div>`;
}
// 📅 Ciclos de faturamento: do 1º ciclo do contrato a 12 meses à frente, cada um com INÍCIO e FIM digitáveis (e a nota).
// Os ciclos são contíguos — o início de um é o dia seguinte ao fim do anterior —, por isso mudar o início grava o fim
// do ciclo anterior (pcCicloAjusta). Nada obriga o ciclo ao mês civil: "25/08 → 25/09", "20/10 → 21/11".
function pcCalendarioHTML(c, gestor, hoje){
  const rows=pcCiclosLista(c,hoje).map(ym=>{ const P=pcPeriodo(c,ym); const fora=(pcData(c.fim)&&P.ini>c.fim)||(pcData(c.inicio)&&P.fim<c.inicio); const atual=P.ini<=hoje&&hoje<=P.fim; const nMan=pcFrentes(c).reduce((s,f)=>s+pcDiasMan(c,f.id,P.ini,P.fim).length,0);
    return `<tr class="${atual?'rm-destaque':''} ${fora?'pc-fora':''}" data-pc-ciclo="${P.ym}"><td><b>${esc(labelMesAbbr(P.ym))}</b>${P.ajustado?' <span class="muted small" data-tip="datas próprias neste ciclo">✎</span>':''}</td>
      <td>${gestor?`<input type="date" data-pc-aj="${escA(c.id)}|${P.ym}|ini" value="${escA(P.ini)}" aria-label="Início do ciclo ${escA(labelMesAbbr(P.ym))}" data-tip="O 1º dia do ciclo — gravar aqui muda o fim do ciclo anterior (os ciclos são contíguos)">`:dataBR(P.ini)}</td>
      <td>${gestor?`<input type="date" data-pc-aj="${escA(c.id)}|${P.ym}|fecha" value="${escA(P.fim)}" aria-label="Fim do ciclo ${escA(labelMesAbbr(P.ym))}" data-tip="O último dia do ciclo (o fechamento) — o ciclo seguinte começa no dia seguinte">`:dataBR(P.fim)}</td>
      <td>${gestor?`<input type="date" data-pc-aj="${escA(c.id)}|${P.ym}|nota" value="${escA(P.nota)}" aria-label="Nota do ciclo ${escA(labelMesAbbr(P.ym))}">`:dataBR(P.nota)}</td>
      <td class="num">${pcDiasUteis(P.ini,P.fim)}</td><td class="num">${pcDias(P.ini,P.fim)+1}</td>
      <td>${fora?'<span class="muted small">fora da validade</span> ':''}${gestor&&P.ajustado?`<button class="btn rt-step" data-pc-aj-rm="${escA(c.id)}|${P.ym}" data-tip="Volta às datas padrão do contrato neste ciclo (fecha dia ${c.fatFecha||31})">↺ padrão</button> `:''}${pcTemFrentes(c)?`<button class="btn rt-step" data-pc-grade="${escA(c.id)}||${P.ym}" data-tip="Abre a 🗓 grade deste ciclo">🗓${nMan?` <span class="muted small">${nMan} dia(s) ✎</span>`:''}</button>`:''}</td></tr>`; });
  return `<div class="pc-cal"><div class="mp-h3">📅 Ciclos de faturamento <span class="mp-dim">início · fim (fechamento) · dia da nota · dias úteis (feriados descontados) · dias corridos</span></div>
    <div class="scroll-x"><table class="mp-tab-mini pc-cal-tab"><thead><tr><th>Ciclo</th><th>Início</th><th>Fim</th><th>Nota</th><th class="num">Dias úteis</th><th class="num">Dias</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <div class="muted small">${gestor?`O padrão vem do cadastro (fecha dia <b>${c.fatFecha||31}</b>${c.fatDia?`, nota dia <b>${c.fatDia}</b>`:''}); digite o <b>início</b> ou o <b>fim</b> de um ciclo para ele ter as suas próprias datas — ex.: 25/08 → 25/09, ou 20/10 → 21/11 —, sem se prender ao mês civil. Os ciclos são <b>contíguos</b>: mudar o início de um muda o fim do anterior, e o seguinte começa no dia seguinte ao fim. ↺ padrão desfaz.`:'Datas ajustáveis por quem está identificado.'}</div></div>`;
}
// 📄 Documentos do contrato: tipo, nome e o link (SharePoint). Todos veem e abrem; gestores cadastram.
function pcDocsHTML(c, gestor){
  const docs=pcDocs(c); const pasta=pcUrl(c.pasta);
  const rows=docs.map(d=>{ const T=pcDocTipo(d); const u=pcUrl(d.url);
    return `<tr>
      <td>${gestor?`<select data-pc-doc="${escA(c.id)}|${escA(d.id)}|tipo">${PC_DOC_TIPOS.map(t=>`<option value="${t[0]}" ${d.tipo===t[0]?'selected':''}>${t[1]} ${t[2]}</option>`).join('')}</select>`:`${T[1]} ${esc(T[2])}`}</td>
      <td>${gestor?`<input type="text" data-pc-doc="${escA(c.id)}|${escA(d.id)}|nome" value="${escA(d.nome||'')}" placeholder="nome do arquivo" style="min-width:170px">`:esc(d.nome||T[2])}</td>
      <td>${gestor?`<input type="url" data-pc-doc="${escA(c.id)}|${escA(d.id)}|url" value="${escA(d.url||'')}" placeholder="https://…sharepoint.com/…" style="min-width:230px">`:`<span class="muted small">${esc(pcUrlCurta(d.url||''))}</span>`}</td>
      <td>${u?`<a class="btn rt-step" href="${escA(u)}" target="_blank" rel="noopener noreferrer" data-tip="Abre no SharePoint, com a sua conta">abrir ↗</a>`:'<span class="muted small">sem link válido</span>'}</td>
      <td>${gestor?`<button class="btn rt-step" data-pc-doc-rm="${escA(c.id)}|${escA(d.id)}" data-tip="Tira o documento da lista (o arquivo continua no SharePoint)">🗑</button>`:''}</td></tr>`; }).join('');
  return `<div class="pc-cal"><div class="mp-h3">📄 Documentos do contrato <span class="mp-dim">contrato, aditivos e proposta — o painel guarda só o link; o arquivo continua no SharePoint</span></div>
    <div class="muted small" style="margin-bottom:8px">📂 Pasta: ${pasta?`<a href="${escA(pasta)}" target="_blank" rel="noopener noreferrer">${esc(pcUrlCurta(pasta))} ↗</a>`:`<b>não informada</b>${gestor?' — clique em <b>editar</b> e cole o link da pasta no SharePoint':''}`}</div>
    ${docs.length?`<div class="scroll-x"><table class="mp-tab-mini pc-doc-tab"><thead><tr><th>Tipo</th><th>Nome</th><th>Link</th><th></th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
      :`<div class="estado">Nenhum documento cadastrado ainda.${gestor?' Clique em <b>＋ Documento</b> e cole o link do arquivo no SharePoint (Abrir → ⋯ → Copiar link).':''}</div>`}
    ${gestor?`<div style="margin-top:8px"><button class="btn" data-pc-doc-add="${escA(c.id)}">＋ Documento</button></div>`:''}
    <div class="muted small" style="margin-top:6px">Quem abre usa a <b>própria conta do SharePoint</b> — quem não tem acesso à pasta continua sem ver o arquivo. O painel nunca guarda o documento nem credencial.</div></div>`;
}
// 💰 Data prevista do recebimento de um período: dia da nota + prazo do contrato (dias corridos).
function pcMaisDias(s, n){ const [y,m,d]=String(s).split('-').map(Number); return new Date(Date.UTC(y,m-1,d+n)).toISOString().slice(0,10); }
function pcRecebeEm(c, P){ return pcData(P&&P.nota)?pcMaisDias(P.nota,pcPrazo(c)):''; }
const PC_FONTE_ROT={ apur:['✔','apurado — horas aprovadas no parceiro'], parcial:['◐','apurado em parte + previsto do resto do período'], prev:['','previsto pela alocação/estimativa'], timesheet:['🗓','apurado pelo timesheet — realizado lançado na grade'], pre:['◇','pré-apuração pelo Jira — aguardando a apuração oficial'] };
function pcPessoasOpts(){ const pessoas=(typeof pessoasUnidas==='function')?pessoasUnidas():{}; const ocultos=new Set((cfg.ocultos||[]).map(o=>o&&o.a).filter(Boolean));
  return Object.entries(pessoas).filter(([a,p])=>!ocultos.has(a)&&!(typeof RE_EXCLUIR!=='undefined'&&RE_EXCLUIR.test((p&&p.nome)||''))).sort((x,y)=>((x[1]&&x[1].nome)||'').localeCompare((y[1]&&y[1].nome)||'','pt')); }
// Os profissionais de UM projeto = as pessoas com trecho (ou exceção de dia) nele. Leitor: não cria nada.
function pcRecsDoProjeto(c, fid){ return pcEquipeR(c).filter(rec=>(Array.isArray(rec.regras)&&rec.regras.some(r=>r&&pcRegraFr(c,r)===fid))||(rec.dias&&typeof rec.dias==='object'&&rec.dias[fid]&&Object.keys(rec.dias[fid]).length)); }
// Horas previstas de uma pessoa num projeto, dentro da vigência: trechos + (exceção do dia − automático do dia).
function pcAlTotal(c, rec, fid){ const ci=pcData(c.inicio)?c.inicio:'0000-01-01', cf=pcData(c.fim)?c.fim:'9999-12-31'; let h=0;
  (rec.regras||[]).forEach(r=>{ if(r&&pcRegraFr(c,r)===fid) h+=pcHorasRegra(r,rec.a,ci,cf); });
  const D=rec.dias&&rec.dias[fid]; if(D&&typeof D==='object') Object.keys(D).forEach(d=>{ if(!pcData(d)||d<ci||d>cf) return; const m=pcAlocExc(rec,fid,d); if(m!=null) h+=m-pcAlocDiaAuto(rec,fid,d,c); });
  return Math.round(h*100)/100; }
// 🗓 abre a grade (vista parctime, tela 16i): contrato, projeto e ciclo opcionais. Passa pelo MESMO estado que o link de fora
// (`?v=parctime&ptc=…&ptf=…&ptd=…` → ptgSt(): cid · fid · ym) e a URL é regravada pelo vaiPara. `ptgAbre`, se existir, tem a palavra final.
function pcAbreGrade(cid, fid, ym){
  if(typeof ptgAbre==='function'){ ptgAbre(cid, fid||'', ym||''); return; }
  if(typeof ptgSt==='function'){ const pt=ptgSt(); pt.cid=cid; pt.fid=fid||'todos'; pt.ym=ym||''; pt.eu=false; }
  else { const q=new URLSearchParams(); q.set('v','parctime'); q.set('ptc',cid); if(fid) q.set('ptf',fid); if(ym) q.set('ptd',ym); try{ history.pushState(null,'','?'+q.toString()); }catch(e){} }
  if(typeof vaiPara==='function') vaiPara('parctime'); }
// 🗂 ③ Projetos e equipe — o cartão de cada projeto traz, DENTRO dele, quem está alocado (pessoa · de · até · h/dia · total).
function pcProjCardHTML(c, f, P, gestor, hoje, opts){
  const st=estado.parcerias||{}; const tipo=pcFrTipo(f); const k=`${escA(c.id)}|${escA(f.id)}`; const T=(P.totFr||{})[f.id]||{ h:0, v:0, apur:0, nApur:0 };
  const cat=(typeof pcCat==='function')?pcCat():null; const anals=(cat&&cat.analiticas)||[]; const vhC=Math.max(0,Number(c.valorHora)||0);
  const prox=P.periodos.filter(x=>x.fimPlano>=hoje).slice(0,3); const ultAp=Object.keys(pcApur(c)).filter(ym=>{ const a=pcApurDe(c,ym,f.id); return a&&!a.pre; }).sort().pop(); const ultPre=Object.keys(pcApur(c)).filter(ym=>{ const a=pcApurDe(c,ym,f.id); return a&&a.pre; }).sort().pop(); const nOf=(T.nApur||0)-(T.nPre||0), hOf=Math.round(((T.apur||0)-(T.pre||0))*100)/100;
  const recs=pcRecsDoProjeto(c,f.id); const nDiaAnt=Object.keys(pcDiario(c)[f.id]||{}).filter(d=>pcDiaMan(c,f.id,d)!=null).length;
  const fld=(rot, html, tip)=>`<div class="campo"${tip?` data-tip="${escA(tip)}"`:''}><label>${rot}</label>${html}</div>`;
  const txt=(campo, val, ph, w)=>gestor?`<input type="text" data-pc-fr="${k}|${campo}" value="${escA(val==null?'':String(val))}" placeholder="${escA(ph||'')}" style="${w||''}">`:esc(val==null||val===''?'—':String(val));
  const acSel=gestor?(anals.length?`<select data-pc-fr="${k}|ac"><option value="">= rateio padrão do contrato</option>${anals.map(a=>`<option value="${a.id}" ${Number(f.ac)===a.id?'selected':''}>${esc(a.nome)}${a.codigo?' ('+esc(a.codigo)+')':''}</option>`).join('')}${f.ac&&!anals.some(a=>a.id===Number(f.ac))?`<option value="${escA(String(f.ac))}" selected>${esc(f.acNome||('#'+f.ac))}</option>`:''}</select>`
      :`<span class="small">${f.ac?esc(f.acNome||('#'+f.ac)):'= rateio padrão'}</span> <button class="btn rt-step" data-pc-cat="${escA(c.id)}" data-tip="Ler os objetos de resultado (contas analíticas) do Odoo">📥 Odoo</button>`)
    :esc(f.ac?(f.acNome||('#'+f.ac)):'rateio padrão do contrato');
  // 👥 profissionais alocados — pessoa · de · até · h/dia · total previsto
  const linhas=recs.map(rec=>{ const trs=(rec.regras||[]).filter(r=>r&&pcRegraFr(c,r)===f.id); const de=trs.map(r=>r.de).filter(pcData).sort()[0]||''; const ate=trs.map(r=>r.ate).filter(pcData).sort().pop()||'';
    const simples=trs.length===1&&pcModo(trs[0])==='dia'; const kx=rec.id+'|'+f.id; const exp=!!(st.trExp&&st.trExp[kx]); const tot=pcAlTotal(c,rec,f.id);
    const pid=escA(rec.id); const r0=trs[0];
    const celDe=simples?(gestor?`<input type="date" data-pc-rg="${pid}|${escA(r0.id)}|de" value="${escA(r0.de||'')}" aria-label="De — ${escA(pcNomeRec(rec))}">`:dataBR(r0.de)):(de?dataBR(de):'—');
    const celAte=simples?(gestor?`<input type="date" data-pc-rg="${pid}|${escA(r0.id)}|ate" value="${escA(r0.ate||'')}" aria-label="Até — ${escA(pcNomeRec(rec))}">`:dataBR(r0.ate)):(ate?dataBR(ate):'—');
    const celH=simples?(gestor?`<input type="number" min="0" step="0.5" data-pc-rg="${pid}|${escA(r0.id)}|v" value="${escA(String(r0.v==null?'':r0.v))}" aria-label="Horas por dia — ${escA(pcNomeRec(rec))}" style="width:84px">`:`${esc(String(Number(r0.v)||0))}h/dia`):`<span class="muted small">${trs.length?`${trs.length} trecho(s) · ${esc(pcRegraRot(trs[0]).split(' · ')[0])}${trs.length>1?'…':''}`:'só ajustes de dia'}</span>`;
    const sub=exp?`<tr class="pc-al-exp"><td colspan="6"><div class="muted small">Trechos de ${esc(pcNomeRec(rec))} neste projeto — um por dedicação (2h/dia até 25/05 e 4h/dia depois são <b>dois</b>); aceita também % do dia, h por mês e h no total.</div>
        <div class="scroll-x"><table class="mp-tab-mini pc-eq-tab pc-tr-tab"><thead><tr><th>De</th><th>Até</th><th>Dedicação</th><th class="num">Dias úteis</th><th class="num">Horas</th><th></th></tr></thead><tbody>${trs.map(r=>{ const ci=pcData(c.inicio)?c.inicio:'0000-01-01', cf=pcData(c.fim)?c.fim:'9999-12-31'; const h=Math.round(pcHorasRegra(r,rec.a,ci,cf)*100)/100; const du=pcDiasUteis(r.de>ci?r.de:ci, r.ate<cf?r.ate:cf);
          return `<tr><td>${gestor?`<input type="date" data-pc-rg="${pid}|${escA(r.id)}|de" value="${escA(r.de||'')}">`:dataBR(r.de)}</td><td>${gestor?`<input type="date" data-pc-rg="${pid}|${escA(r.id)}|ate" value="${escA(r.ate||'')}">`:dataBR(r.ate)}</td>
            <td>${gestor?`<span class="pc-rg-ded"><input type="number" min="0" step="0.5" data-pc-rg="${pid}|${escA(r.id)}|v" value="${escA(String(r.v==null?'':r.v))}" style="width:84px"><select data-pc-rg="${pid}|${escA(r.id)}|modo">${Object.entries(PC_MODOS).map(([mk,M])=>`<option value="${mk}" ${pcModo(r)===mk?'selected':''} title="${escA(M[2])}">${M[0]}</option>`).join('')}</select></span>`:esc(pcRegraRot(r).split(' · ')[0])}</td>
            <td class="num">${du}</td><td class="num"><b>${fmtHd(h)}</b></td><td>${gestor?`<button class="btn rt-step" data-pc-rg-rm="${pid}|${escA(r.id)}" data-tip="Remover este trecho">🗑</button>`:''}</td></tr>`; }).join('')}</tbody></table></div>
        ${gestor?`<button class="btn rt-step" data-pc-rg-addfr="${escA(c.id)}|${pid}|${escA(f.id)}">＋ trecho</button>`:''}</td></tr>`:'';
    return `<tr data-pc-al="${pid}"><td><b>${esc(pcNomeRec(rec))}</b> ${rec.a?'<span class="badge" data-tip="Pessoa do time">👤</span>':'<span class="badge" data-tip="Nome livre — sem conta no Jira">✎</span>'}</td><td>${celDe}</td><td>${celAte}</td><td>${celH}</td><td class="num"><b>${fmtHd(tot)}</b></td>
      <td class="pc-al-acoes"><button class="btn rt-step" data-pc-tr-exp="${pid}|${escA(f.id)}" aria-expanded="${exp?'true':'false'}" data-tip="Trechos avançados: vários períodos, % do dia, h por mês, h no total">✎ trechos</button>${gestor?`<button class="btn rt-step" data-pc-al-rm="${escA(c.id)}|${pid}|${escA(f.id)}" data-tip="Tirar esta pessoa do projeto">🗑</button>`:''}</td></tr>${sub}`; }).join('');
  const AF=st.alocForm&&st.alocForm.cid===c.id&&st.alocForm.fid===f.id?st.alocForm:null; const AC=(AF&&AF.campos)||{}; const gA=(id,fb)=>Object.prototype.hasOwnProperty.call(AC,id)?AC[id]:fb;
  const alDe=pcData(c.inicio)?c.inicio:hoje; const alAte=pcData(c.fim)?c.fim:pcUltimoDia(pcYmSoma(alDe.slice(0,7),2));
  const form=(gestor&&AF)?`<div class="pc-al-form" data-pc-al-form="${escA(f.id)}"><div class="mp-h3">＋ Alocar profissional em ${esc(pcFrNome(f))}</div><div class="pc-f-grid">
      <div class="campo"><label for="pc-al-a">Pessoa do time</label><select id="pc-al-a"><option value="">— ou digite um nome ao lado —</option>${pcPessoasOpts().map(([a,p])=>`<option value="${escA(a)}" ${gA('pc-al-a','')===a?'selected':''}>${esc((p&&p.nome)||a)}</option>`).join('')}</select></div>
      <div class="campo"><label for="pc-al-nome">Nome livre (a contratar)</label><input type="text" id="pc-al-nome" value="${escA(gA('pc-al-nome',''))}" placeholder="ex.: Consultor SAP MM" style="min-width:190px"></div>
      <div class="campo"><label for="pc-al-de">De</label><input type="date" id="pc-al-de" value="${escA(gA('pc-al-de',alDe))}"></div>
      <div class="campo"><label for="pc-al-ate">Até</label><input type="date" id="pc-al-ate" value="${escA(gA('pc-al-ate',alAte))}"></div>
      <div class="campo"><label for="pc-al-h">Horas por dia útil</label><input type="number" id="pc-al-h" min="0" step="0.5" value="${escA(String(gA('pc-al-h','4')))}" style="width:90px" data-tip="Vazio ou 0 = alocado sem carga fixa (ajuste os dias na 🗓 grade)"></div></div>
      <div class="muted small">Por padrão, a vigência do contrato. Trechos avançados (vários períodos, % do dia…) ficam no ✎ da linha depois de alocar.</div>
      <div class="pc-ent-btns"><button class="btn primario" data-pc-al-ok="${k}" id="pc-al-ok">Alocar</button><button class="btn" data-pc-al-cancela="1" id="pc-al-cancela">Cancelar</button></div><div class="ap-fb" id="pc-al-fb" hidden role="alert"></div></div>`:'';
  const dadosAberto=(st.frDados&&st.frDados[f.id]!=null)?st.frDados[f.id]:(tipo==='ams');
  return `<div class="pc-fr pc-fr-${tipo}" data-pc-fr-box="${escA(f.id)}">
    <div class="pc-eq-h">${gestor?`<input type="text" class="pc-fr-nome" data-pc-fr="${k}|nome" value="${escA(f.nome||'')}" placeholder="nome do projeto (ex.: Sumitomo — S/4HANA)" aria-label="Nome do projeto">`:`<b>${esc(pcFrNome(f))}</b>`}
      ${gestor?`<select data-pc-fr="${k}|tipo" aria-label="Como o parceiro paga">${Object.entries(PC_FR_TIPOS).map(([t,Tp])=>`<option value="${t}" ${tipo===t?'selected':''}>${Tp[0]} ${Tp[1]}</option>`).join('')}</select>`:`<span class="badge" data-tip="${escA(PC_FR_TIPOS[tipo][2])}">${PC_FR_TIPOS[tipo][0]} ${PC_FR_TIPOS[tipo][1]}</span>`}
      ${f.proj?`${projChipsFicha([f.proj])}${gestor?`<button class="btn rt-step" data-pc-fr-jira="${k}" data-tip="Trocar o projeto do Jira deste projeto">trocar</button>`:''}`:(gestor?`<button class="btn rt-step pc-fr-vinc" data-pc-fr-jira="${k}" data-tip="Escolha o projeto do Jira onde a equipe aponta o esforço">🔗 Vincular ao projeto do Jira</button>`:'<span class="muted small">sem projeto do Jira</span>')}
      <span class="spacer"></span><button class="btn rt-step" data-pc-grade="${k}" data-tip="Abre a 🗓 grade deste projeto: previsto × realizado, dia a dia, pessoa a pessoa">🗓 Abrir a grade deste projeto</button>${gestor?`<button class="btn rt-step" data-pc-fr-rm="${k}" data-tip="Tirar o projeto do contrato">🗑</button>`:''}</div>
    <div class="muted small">${esc(PC_FR_TIPOS[tipo][2])}.</div>
    <div class="pc-al" data-pc-al-box="${escA(f.id)}"><div class="mp-h3">👥 Profissionais alocados <span class="mp-dim">${recs.length?`${recs.length} no projeto`:'ninguém ainda'}</span>${gestor?` <button class="btn rt-step primario" data-pc-al-novo="${k}">＋ Alocar profissional</button>`:''}</div>
      ${recs.length?`<div class="scroll-x"><table class="mp-tab-mini pc-al-tab"><thead><tr><th>Pessoa</th><th>De</th><th>Até</th><th>h/dia</th><th class="num">Total previsto</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>`:`<div class="muted small">Nenhum profissional alocado neste projeto.${gestor?' Clique em <b>＋ Alocar profissional</b>.':''}</div>`}${form}</div>
    ${nDiaAnt?`<div class="muted small pc-fr-ant">✎ Há <b>${nDiaAnt} dia(s)</b> de ajuste antigo do projeto (previsão digitada sem profissional) — veja e zere na 🗓 grade.</div>`:''}
    <details class="rm-det pc-fr-dados" data-pc-fr-dados="${escA(f.id)}" ${dadosAberto?'open':''}><summary>⚙️ Dados do projeto <span class="muted small">— código no parceiro, planilha, valor-hora${tipo==='ams'?', estimativa':''}, objeto de resultado</span></summary>
      <div class="pl-grid pc-fr-grid">
        ${fld('Código no parceiro', txt('ref', f.ref, 'ex.: PTC-29028', 'width:130px'), 'Código do projeto no sistema do parceiro (PTC, classe de valor…) — vai na descrição do item da nota')}
        ${fld('Reconhecer na planilha', txt('casar', f.casar, 'ex.: PTC-29028; SUMITOMO', 'min-width:170px'), 'Trechos de texto (separados por ;) que identificam as linhas deste projeto na planilha de apontamentos do parceiro — o 📥 importador usa')}
        ${fld('Valor-hora (R$)', gestor?`<input type="number" min="0" step="0.01" data-pc-fr="${k}|vh" value="${escA(f.vh?String(f.vh):'')}" placeholder="${escA(vhC?String(vhC):'do contrato')}" style="width:110px">`:(f.vh?fmtBRL(f.vh):`do contrato${vhC?' ('+fmtBRL(vhC)+')':''}`), 'Vazio = o valor-hora do contrato')}
        ${tipo==='ams'?fld('Desde', gestor?`<input type="date" data-pc-fr="${k}|de" value="${escA(f.de||'')}">`:(f.de?dataBR(f.de):'—'), 'A partir de quando a estimativa vale (o início do atendimento). Os períodos fechados depois disso sem apuração ficam com ⚠'):''}
        ${tipo==='ams'?fld('Reconhecer no Jira', txt('jiraTermos', (f.jira&&f.jira.termos)||'', 'ex.: Cast > Axia; INC0', 'min-width:190px'), 'Trechos de texto (separados por ;) que identificam os chamados DESTE cliente pelo título no projeto do Jira — a 🛠️ pré-apuração usa. O que não casar fica em "sem regra" para você incluir ou ignorar.'):''}
        ${tipo==='ams'?fld('Estimativa (h/mês)', gestor?`<input type="number" min="0" step="0.5" data-pc-fr="${k}|estMes" value="${escA(f.estMes?String(f.estMes):'')}" placeholder="ex.: 30" style="width:90px">`:fmtHd(Number(f.estMes)||0), 'Quanto deve vir de chamado por mês — a previsão dos períodos ainda não apurados (o 📥 importador sugere pela média)'):''}
        ${fld('🎯 Objeto de resultado', acSel, 'Conta analítica do Odoo que recebe 100% do item deste projeto; vazio = o rateio padrão do contrato (🧾 Faturamentos)')}
      </div></details>
    ${tipo==='ams'&&typeof ppaLinhaCartaoHTML==='function'?ppaLinhaCartaoHTML(c,f):''}
    ${tipo==='ams'&&typeof renderAmsPainel==='function'?'<div class="muted small pc-ams-l"><button type="button" class="btn rt-step" data-goto="amspainel">🛡 Painel do AMS</button></div>':''}
    <div class="muted small pc-fr-res">No contrato: <b>${fmtHd(T.h)}</b> · <b>${fmtBRL(T.v)}</b>${nOf>0?` · ✔ apurado em ${nOf} período(s) (${fmtHd(hOf)})${ultAp?`, o último em ${esc(labelMesAbbr(ultAp))}`:''}`:(T.nPre?'':' · nada apurado ainda')}${T.nPre?` · ◇ pré-apuração em ${T.nPre} período(s) (${fmtHd(T.pre)})${ultPre?`, a última em ${esc(labelMesAbbr(ultPre))}`:''}`:''}${prox.length?` · próximos: ${prox.map(x=>{ const cel=x.porFr&&x.porFr[f.id]; return `${esc(labelMesAbbr(x.ym))} ${fmtHd(cel?cel.h:0)}`; }).join(' · ')}`:''}</div></div>`;
}
// 🗂 ③ Projetos e equipe: os projetos do contrato (cada um com os seus profissionais dentro) + a grade período × projeto.
function pcFrentesHTML(c, gestor, plan, hoje){
  const P=plan||pcPlanejamento(c); const frs=pcFrentes(c);
  const semFr=(P.frentes||[]).some(f=>f.id===PC_SEM_FR);
  const legado=(P.legado||[]).length?`<div class="aviso">✎ Há ajuste manual antigo do <b>total</b> em ${P.legado.map(ym=>`<b>${esc(labelMesAbbr(ym))}</b>`).join(' · ')}. Com projetos, quem manda em cada período é a <b>apuração por projeto</b> (✔ apurar, abaixo) — o ajuste antigo não entra na conta.${gestor?` <button class="btn rt-step" data-pc-prev-legado="${escA(c.id)}">🗑 descartar</button>`:''}</div>`:'';
  const add=gestor?`<div class="pc-fr-acoes"><button class="btn primario" data-ipj-abre data-ipj-pc="${escA(c.id)}" data-tip="Escolhe o projeto do Jira (com busca e a categoria), o tipo — alocação ou AMS sob demanda — e cria o projeto do contrato já vinculado">＋ Incluir projeto</button><button class="btn" data-pc-fr-add="${escA(c.id)}|aloc" data-tip="Projeto do parceiro sem projeto no Jira (vincule depois)">＋ Projeto sem vínculo</button>${typeof pcImpAbre==='function'?`<button class="btn" data-pc-imp="${escA(c.id)}">📥 Importar apontamentos do parceiro</button>`:''}<button class="btn" data-pc-grade="${escA(c.id)}">🗓 Abrir a grade do contrato</button></div>`:`<div class="pc-fr-acoes"><button class="btn" data-pc-grade="${escA(c.id)}">🗓 Abrir a grade do contrato</button></div>`;
  // trechos que ficaram sem projeto (contrato com projetos): a pessoa escolhe a qual projeto cada um pertence
  const soltos=[]; if(frs.length) pcEquipeR(c).forEach(rec=>(rec.regras||[]).forEach(r=>{ if(r&&pcRegraFr(c,r)===PC_SEM_FR&&Number(r.v)>0) soltos.push({ rec, r }); }));
  const semBox=soltos.length?`<div class="aviso pc-sem-box">⚠ Há trecho(s) de profissionais <b>sem projeto</b> — escolha o projeto de cada um:<div class="pc-sem-l">${soltos.map(({rec,r})=>`<div><b>${esc(pcNomeRec(rec))}</b> <span class="muted small">${esc(pcRegraRot(r))}</span> ${gestor?`<select data-pc-rg="${escA(rec.id)}|${escA(r.id)}|fr" aria-label="Projeto do trecho de ${escA(pcNomeRec(rec))}" class="pc-sem-fr"><option value="">— sem projeto —</option>${frs.map(x=>`<option value="${escA(x.id)}">${PC_FR_TIPOS[pcFrTipo(x)][0]} ${esc(pcFrNome(x))}</option>`).join('')}</select>`:''}</div>`).join('')}</div></div>`:'';
  return `<div class="pc-cal pc-frs" data-pc-frs="${escA(c.id)}"><div class="mp-h3"><span class="pc-n">3</span> Projetos e equipe <span class="mp-dim">cada projeto do contrato, com os profissionais alocados dentro dele</span></div>
    <div class="muted small" style="margin-bottom:8px">Projeto com <b>⏱ alocação</b>: o parceiro paga as horas <b>alocadas</b> — mesmo que a equipe repasse tarefas ou use um acelerador; o esforço real fica no Jira. <b>🛠️ AMS sob demanda</b>: paga as horas atendidas no mês. A <b>✔ apuração</b> (horas aprovadas no parceiro) substitui a previsão e é ela que vai para a nota e para o Odoo. O dia a dia (previsto × realizado) está na <b>🗓 grade</b>.</div>
    ${add}${legado}${semFr&&!soltos.length?`<div class="aviso">⚠ Há trecho(s) da equipe <b>sem projeto</b> — eles aparecem como "Sem projeto".</div>`:''}${semBox}
    ${frs.length?frs.map(f=>pcProjCardHTML(c,f,P,gestor,hoje)).join(''):`<div class="estado">Nenhum projeto neste contrato — ele fatura como um bloco só (👥 Equipe por pessoa).${gestor?' Clique em <b>＋ Incluir projeto</b> para criar o primeiro projeto e alocar os profissionais dentro dele — ou <b>📥 importe a planilha de apontamentos</b> do parceiro, que cria tudo de uma vez.':''}</div>`}
    ${frs.length?pcGradeFrentesHTML(c, gestor, P, hoje):''}</div>`;
}
// A grade período × projeto: horas efetivas de cada projeto (✔ apurado · ◐ parcial · previsto), total, valor, nota
// e recebimento previsto — e o ✔ apurar do período.
function pcGradeFrentesHTML(c, gestor, P, hoje){
  const frs=P.frentes||[]; if(!P.periodos.length) return `<div class="estado" style="margin-top:10px">Ainda não há previsão: aloque a equipe nos projetos de alocação (👥), informe a estimativa dos de AMS ou 📥 importe os apontamentos.</div>`;
  const cel=(x,f)=>{ const z=x.porFr&&x.porFr[f.id]; if(!z||!(z.h>0||z.ap)) return '<span class="muted">—</span>'; const F=z.pre?PC_FONTE_ROT.pre:(PC_FONTE_ROT[z.fonte]||PC_FONTE_ROT.prev);
    const tip=`${F[1]}${z.pre&&z.ap&&z.ap.n?' ('+z.ap.n+' chamado'+(z.ap.n>1?'s':'')+')':''} · previsto ${fmtHd(z.prev)}${z.ap?` · ${z.pre?'pré-apurado':'apurado'} ${fmtHd(Number(z.ap.h)||0)}${z.ap.parcial&&z.ap.ate?' até '+dataBR(z.ap.ate):''}${z.ap.fonte==='jira'?' (Jira)':z.ap.fonte==='planilha'?' (planilha'+(z.ap.arq?' '+z.ap.arq:'')+')':z.ap.fonte==='manual'?' (digitado)':z.ap.fonte==='timesheet'?' (timesheet)':''}${z.ap.por?' por '+z.ap.por:''}`:''} · ${fmtBRL(z.v)}`;
    return `<span class="pc-fr-cel pc-fc-${z.pre?'pre':z.fonte}" data-tip="${escA(tip)}">${F[0]?F[0]+' ':''}${fmtHd(z.h)}</span>`; };
  const temPre=typeof ppaAbre==='function'&&frs.some(f=>pcFrTipo(f)==='ams'&&f.proj);
  const rows=P.periodos.map(x=>{ const atual=x.ini<=hoje&&hoje<=x.fim; const rec=pcRecebeEm(c,x);
    return `<tr class="${atual?'rm-destaque':''}${x.semApur?' pc-sem-apur':''}"><td><b>${esc(labelMesAbbr(x.ym))}</b>${x.semApur?' <span class="rp-neg" data-tip="O período já fechou e ainda há projeto sem apuração — importe a planilha de apontamentos aprovados ou digite em ✔ apurar">⚠</span>':''}</td>
      <td class="small">${dataBR(x.iniPlano)} → ${dataBR(x.fimPlano)}</td>${frs.map(f=>`<td class="num">${cel(x,f)}</td>`).join('')}
      <td class="num"><b>${fmtHd(x.horas)}</b></td><td class="num">${fmtBRL(x.valor)}</td><td class="muted small">${dataBR(x.nota)}</td><td class="muted small">${rec?dataBR(rec):'—'}</td>
      <td class="pc-fr-acs">${temPre?`<button class="btn rt-step" data-pc-pre="${escA(c.id)}||${escA(x.ym)}" data-tip="Pré-apurar o AMS deste ciclo pelos chamados do Jira (◇) — enquanto a planilha do parceiro não chega">🛠️</button> `:''}${gestor?`<button class="btn rt-step" data-pc-apur="${escA(c.id)}|${escA(x.ym)}" data-tip="Lançar ou corrigir as horas aprovadas de cada projeto neste período">✔ apurar</button> `:''}<button class="btn rt-step" data-pc-grade="${escA(c.id)}||${escA(x.ym)}" data-tip="Abre a 🗓 grade deste ciclo (previsto × realizado, dia a dia, pessoa a pessoa)">🗓</button></td></tr>`; }).join('');
  const T=P.totFr||{}; const nSoPre=P.periodos.filter(x=>x.soPre).length;
  return `<div class="mp-h3" style="margin-top:14px">🧾 Previsão e apuração por ciclo <span class="mp-dim">✔ apurado · ◐ apurado em parte + previsto do resto · ${(temPre||P.nPre)?'◇ pré-apuração pelo Jira · ':''}sem marca = previsto · ⚠ ciclo fechado sem apuração · 🗓 grade (previsto × realizado dia a dia)</span></div>
    <div class="scroll-x"><table class="mp-tab-mini pc-fr-tab"><thead><tr><th>Ciclo</th><th>Período</th>${frs.map(f=>`<th class="num" data-tip="${escA(pcFrNome(f)+(f.ref?' · '+f.ref:''))}">${PC_FR_TIPOS[pcFrTipo(f)][0]} ${esc(pcFrCurto(f))}</th>`).join('')}<th class="num">Horas</th><th class="num">Valor</th><th>Nota</th><th data-tip="Nota + ${pcPrazo(c)} dia(s) (prazo de recebimento do contrato)">Recebimento</th><th></th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td colspan="2"><b>Total</b></td>${frs.map(f=>`<td class="num"><b>${fmtHd((T[f.id]||{}).h||0)}</b></td>`).join('')}<td class="num"><b>${fmtHd(P.totalH)}</b></td><td class="num"><b>${fmtBRL(P.totalV)}</b></td><td colspan="3"></td></tr></tfoot></table></div>
    ${nSoPre?`<div class="aviso pc-so-pre" style="margin-top:6px">◇ <b>${nSoPre} ciclo${nSoPre>1?'s':''} fechado${nSoPre>1?'s':''} só com pré-apuração</b> pelo Jira — falta a apuração oficial (planilha do parceiro ou ✔ apurar).</div>`:''}
    ${P.nSemApur?`<div class="aviso" style="margin-top:6px">⚠ <b>${P.nSemApur} período(s) já fechado(s) sem apuração</b> de algum projeto: a nota sairia pela previsão. ${gestor?'Importe a planilha de apontamentos aprovados do parceiro (📥) ou digite em ✔ apurar.':''}</div>`:''}`;
}
// ---- 🗓 (2026-11-29) a grade diária por projeto saiu desta tela: o dia a dia (previsto × realizado, pessoa a pessoa) mora na vista 🗓 parctime.
// Ficam só os auxiliares de rótulo de dia (a grade e outros módulos reusam).
const PC_DIA_SEM=['dom','seg','ter','qua','qui','sex','sáb'];
function pcDiaRot(dia){ const d=new Date(dia+'T12:00:00Z'); return `${PC_DIA_SEM[d.getUTCDay()]} ${dia.slice(8,10)}/${dia.slice(5,7)}`; }
function pcDiaYm(c, hoje){ const st=estado.parcerias||{}; const ym=(st.diaYm||{})[c.id]; return /^\d{4}-\d{2}$/.test(ym||'')?ym:pcYmDaData(c,hoje); }
// Modal ✔ apurar: as horas aprovadas de cada projeto num período (vazio = volta à previsão).
function pcAbreApurar(c, ym){ const st=estado.parcerias=estado.parcerias||{}; st.apModal={ id:c.id, ym }; const P=pcPlanejamento(c); const x=P.periodos.find(q=>q.ym===ym)||{ ...pcPeriodo(c,ym), porFr:{} };
  const per=pcPeriodo(c,ym); const frs=(P.frentes&&P.frentes.length)?P.frentes:pcFrentesEf(c);
  abreModal(`<h3>✔ Apurar ${esc(labelMesAbbr(ym))} — ${esc(c.consultoria||'')}</h3>
    <div class="muted small">Período ${dataBR(per.ini)} → ${dataBR(per.fim)} · nota ${dataBR(per.nota)}. Digite as horas <b>aprovadas no sistema do parceiro</b> para cada projeto — é o que vai para a nota e para o Odoo. Vazio = a previsão (o número cinza). Só os campos que você mexer são gravados; a apuração parcial da planilha continua valendo até você digitar o total.</div>
    <div class="scroll-x"><table class="mp-tab-mini pc-ap-tab"><thead><tr><th>Projeto</th><th class="num">Previsto</th><th>Apurado (h)</th><th>Origem</th></tr></thead><tbody>${frs.map(f=>{ const z=(x.porFr||{})[f.id]||pcFrPeriodo(c,f,x); const ap=pcApurDe(c,ym,f.id);
      return `<tr><td>${PC_FR_TIPOS[pcFrTipo(f)][0]} ${esc(pcFrNome(f))}${f.ref?` <span class="muted small">${esc(f.ref)}</span>`:''}</td><td class="num">${fmtHd(z.prev)}</td>
        <td><input type="number" min="0" step="0.25" data-pc-apm="${escA(f.id)}" value="${ap&&!ap.parcial&&!ap.pre?escA(String(Math.round((Number(ap.h)||0)*100)/100)):''}" data-ini="${ap&&!ap.parcial&&!ap.pre?escA(String(Math.round((Number(ap.h)||0)*100)/100)):''}" placeholder="${escA(String(Math.round((ap&&ap.pre?(Number(ap.h)||0):z.h)*100)/100))}" style="width:96px" aria-label="Horas apuradas de ${escA(pcFrNome(f))}"></td>
        <td class="muted small">${ap?`${ap.pre?'🛠️ pré-apuração pelo Jira'+(ap.n?' ('+ap.n+' chamado'+(ap.n>1?'s':'')+')':'')+' — digite para trocar pela oficial':ap.fonte==='planilha'?'📥 planilha'+(ap.arq?' '+esc(ap.arq):''):ap.fonte==='timesheet'?'🗓 timesheet':'✎ digitado'}${ap.parcial?` · parcial${ap.desde?' desde '+dataBR(ap.desde):''}${ap.ate?' até '+dataBR(ap.ate):''} (${fmtHd(Number(ap.h)||0)})`:''}${ap.por?' · '+esc(ap.por):''}${ap.em?' · '+dataBR(ap.em):''} <button class="btn rt-step" type="button" data-pc-apm-limpa="${escA(f.id)}" data-tip="Apaga a apuração deste projeto no período — volta à previsão">↺ previsão</button>`:'—'}</td></tr>`; }).join('')}</tbody></table></div>
    <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"><button class="btn primario" data-pc-apm-ok="1">Salvar apuração</button><button class="btn" data-pc-apm-fechar="1">Cancelar</button></div>`); }
// 👥 Equipe e alocação: os recursos do contrato, cada um com os seus trechos, e as horas por período de faturamento.
function pcEquipeHTML(c, gestor, plan){
  const P=plan||pcPlanejamento(c); const eq=P.eq; const vh=P.vh;
  const pessoas=(typeof pessoasUnidas==='function')?pessoasUnidas():{};
  const ocultos=new Set((cfg.ocultos||[]).map(o=>o&&o.a).filter(Boolean));
  const opts=Object.entries(pessoas).filter(([a,p])=>!ocultos.has(a)&&!(typeof RE_EXCLUIR!=='undefined'&&RE_EXCLUIR.test((p&&p.nome)||'')))
    .sort((x,y)=>((x[1]&&x[1].nome)||'').localeCompare((y[1]&&y[1].nome)||'','pt'));
  const add=gestor?`<div class="ap-filtros pc-eq-add">
    <div class="campo"><label>Pessoa do time</label><select id="pc-eq-a"><option value="">— ou digite um nome ao lado —</option>${opts.map(([a,p])=>`<option value="${escA(a)}">${esc((p&&p.nome)||a)}</option>`).join('')}</select></div>
    <div class="campo"><label>Nome do recurso</label><input type="text" id="pc-eq-nome" placeholder="ex.: Consultor SAP MM (a contratar)" style="min-width:210px"></div>
    <div class="campo"><label>&nbsp;</label><button class="btn primario" data-pc-eq-add="${escA(c.id)}">＋ Adicionar recurso</button></div></div>`:'';
  const ci=pcData(c.inicio)?c.inicio:'0000-01-01', cf=pcData(c.fim)?c.fim:'9999-12-31';   // o trecho conta só dentro da validade
  const frs=pcFrentes(c); const comFr=frs.length>0;
  // 🗂 com projetos, cada trecho diz a que projeto pertence (é isso que vira a previsão de cada projeto)
  const celFr=(p,r)=>{ if(!comFr) return ''; const fid=pcRegraFr(c,r); const f=fid===PC_SEM_FR?null:pcFrente(c,fid);
    return `<td>${gestor?`<select data-pc-rg="${escA(p.id)}|${escA(r.id)}|fr" aria-label="Projeto do trecho"${f?'':' class="pc-sem-fr"'}><option value="">— sem projeto —</option>${frs.map(x=>`<option value="${escA(x.id)}" ${x.id===fid?'selected':''}>${PC_FR_TIPOS[pcFrTipo(x)][0]} ${esc(pcFrNome(x))}</option>`).join('')}</select>`
      :(f?`${PC_FR_TIPOS[pcFrTipo(f)][0]} ${esc(pcFrNome(f))}`:'<span class="muted">sem projeto</span>')}</td>`; };
  const caixas=eq.map(p=>{
    const rs=pcRegras(p);
    const linhas=rs.map(r=>{ const h=Math.round(pcHorasRegra(r,p.a,ci,cf)*100)/100;
      const du=pcDiasUteis(r.de>ci?r.de:ci, r.ate<cf?r.ate:cf);
      return `<tr>${celFr(p,r)}
        <td>${gestor?`<input type="date" data-pc-rg="${escA(p.id)}|${escA(r.id)}|de" value="${escA(r.de||'')}">`:dataBR(r.de)}</td>
        <td>${gestor?`<input type="date" data-pc-rg="${escA(p.id)}|${escA(r.id)}|ate" value="${escA(r.ate||'')}">`:dataBR(r.ate)}</td>
        <td>${gestor?`<span class="pc-rg-ded"><input type="number" min="0" step="0.5" data-pc-rg="${escA(p.id)}|${escA(r.id)}|v" value="${escA(String(r.v==null?'':r.v))}" style="width:84px">
          <select data-pc-rg="${escA(p.id)}|${escA(r.id)}|modo">${Object.entries(PC_MODOS).map(([k,M])=>`<option value="${k}" ${pcModo(r)===k?'selected':''} title="${escA(M[2])}">${M[0]}</option>`).join('')}</select></span>`
          :esc(pcRegraRot(r).split(' · ')[0])}</td>
        <td class="num">${du}</td>
        <td class="num"><b>${fmtHd(h)}</b>${vh?` <span class="muted small">${fmtBRL(h*vh)}</span>`:''}</td>
        <td>${gestor?`<button class="btn rt-step" data-pc-rg-rm="${escA(p.id)}|${escA(r.id)}" data-tip="Remover este trecho">🗑</button>`:''}</td></tr>`; }).join('');
    const tot=P.porRec[p.id]||0;
    return `<div class="pc-eq-p" data-pc-rec="${escA(p.id)}">
      <div class="pc-eq-h"><b>${esc(pcNomeRec(p))}</b>${p.a?` <span class="badge" data-tip="Pessoa do time — a meta diária dela (${pcHDia(p.a)}h) é a base do % do dia">👤 do time</span>`:' <span class="badge" data-tip="Nome livre: usa a meta diária global no % do dia">✎ nome livre</span>'}
        <span class="muted small">${rs.length} trecho(s) · <b>${fmtHd(tot)}</b> no contrato${vh?` · ${fmtBRL(tot*vh)}`:''}</span>
        <span class="spacer"></span>${gestor?`<button class="btn rt-step" data-pc-rec-rm="${escA(c.id)}|${escA(p.id)}" data-tip="Tirar o recurso do contrato">🗑 remover</button>`:''}</div>
      ${rs.length?`<div class="scroll-x"><table class="mp-tab-mini pc-eq-tab${comFr?' pc-com-fr':''}"><thead><tr>${comFr?'<th>Projeto</th>':''}<th>De</th><th>Até</th><th>Dedicação</th><th class="num">Dias úteis</th><th class="num">Horas</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>`
        :`<div class="muted small">Sem trechos — ${gestor?'clique em <b>＋ trecho</b> para alocar (ex.: 2h por dia útil de 15/05 a 25/05).':'nada alocado ainda.'}</div>`}
      ${gestor?`<div style="margin-top:6px"><button class="btn rt-step" data-pc-rg-add="${escA(c.id)}|${escA(p.id)}">＋ trecho</button> <span class="muted small">um trecho por dedicação: 2h/dia até 25/05 e 4h/dia depois são <b>dois</b> trechos.</span></div>`:''}</div>`;
  }).join('');
  const hoje=hojeSP();
  const curto=(n)=>{ const w=String(n||'').trim().split(/\s+/); let s=w[0]||''; if(w[1]&&(s+' '+w[1]).length<=16) s+=' '+w[1]; return s; };
  // 🧾 A grade da previsão. As colunas Horas e Valor são EDITÁVEIS para gestores: o campo vazio mostra o
  // cálculo como placeholder (= automático) e, quando alguém digita, o calculado continua logo abaixo
  // ("calc. 168h") para a diferença ficar à vista. O ↺ devolve a linha ao automático.
  const nu=(v)=>String(Math.round((Number(v)||0)*100)/100);
  const edita=gestor&&!comFr;   // 🗂 com projetos, quem ajusta o período é a apuração por projeto (🗂 Projetos › ✔ apurar)
  const celH=(x)=>edita
    ? `<input type="number" min="0" step="0.5" class="pc-prev-i${x.manH?' pc-man':''}" data-pc-prev="${escA(c.id)}|${escA(x.ym)}|h"
         value="${x.manH?escA(nu(x.horas)):''}" placeholder="${escA(fmtHd(x.horasAuto))}" aria-label="Horas previstas em ${escA(labelMesAbbr(x.ym))}"
         data-tip="${x.manH?'Horas digitadas — apague para voltar ao cálculo':'Horas calculadas pelos trechos: digite para substituir'}">
       ${x.manH?`<span class="pc-prev-calc">calc. ${fmtHd(x.horasAuto)}</span>`:''}`
    : `<b>${fmtHd(x.horas)}</b>${x.manH?` <span class="pc-man-selo" data-tip="Ajustado à mão — o cálculo dava ${escA(fmtHd(x.horasAuto))}">✎</span>`:''}`;
  const celV=(x)=>edita
    ? `<input type="number" min="0" step="0.01" class="pc-prev-i pc-prev-v${x.manV?' pc-man':''}" data-pc-prev="${escA(c.id)}|${escA(x.ym)}|v"
         value="${x.manV?escA(nu(x.valor)):''}" placeholder="${escA(fmtBRL(x.valorAuto))}" aria-label="Valor previsto em ${escA(labelMesAbbr(x.ym))}"
         data-tip="${x.manV?'Valor digitado — apague para voltar ao cálculo':'Valor calculado (horas × valor-hora): digite para fechar um valor'}">
       ${x.manV?`<span class="pc-prev-calc">calc. ${fmtBRL(x.valorAuto)}</span>`:''}`
    : `${fmtBRL(x.valor)}${x.manV?` <span class="pc-man-selo" data-tip="Ajustado à mão — o cálculo dava ${escA(fmtBRL(x.valorAuto))}">✎</span>`:''}`;
  const mostraV=vh>0||comFr;
  const grade=P.periodos.length?`<div class="scroll-x"><table class="mp-tab-mini pc-eq-grade"><thead><tr><th>Mês</th><th>Período</th><th class="num">Dias úteis</th>${
      eq.map(p=>`<th class="num" data-tip="${escA(pcNomeRec(p))}">${esc(curto(pcNomeRec(p)))}</th>`).join('')}<th class="num">Horas</th>${mostraV?'<th class="num">Valor</th>':''}<th>Nota</th>${gestor?'<th></th>':''}</tr></thead>
    <tbody>${P.periodos.map(x=>`<tr class="${x.ini<=hoje&&hoje<=x.fim?'rm-destaque':''}${(x.manH||x.manV)?' pc-prev-man':''}"><td><b>${esc(labelMesAbbr(x.ym))}</b>${x.ajustado?' <span class="muted small" data-tip="datas ajustadas neste mês">✎</span>':''}</td>
      <td>${dataBR(x.iniPlano)} → ${dataBR(x.fimPlano)}${x.recortado?' <span class="muted small" data-tip="Período recortado pela alocação/validade">✂</span>':''}</td><td class="num">${x.du}</td>
      ${eq.map(p=>`<td class="num">${x.porPessoa[p.id]?fmtHd(x.porPessoa[p.id]):'<span class="muted">—</span>'}</td>`).join('')}
      <td class="num pc-prev-c">${celH(x)}</td>${mostraV?`<td class="num pc-prev-c">${celV(x)}</td>`:''}<td class="muted small">${dataBR(x.nota)}</td>${
      gestor?`<td>${(x.manH||x.manV)?`<button class="btn rt-step" data-pc-prev-rm="${escA(c.id)}|${escA(x.ym)}" data-tip="Voltar este período ao cálculo automático">↺</button>`:''}</td>`:''}</tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="3"><b>Total</b></td>${eq.map(p=>`<td class="num"><b>${fmtHd(P.porRec[p.id]||0)}</b></td>`).join('')}<td class="num"><b>${fmtHd(P.totalH)}</b>${
      P.totalH!==P.totalHAuto?`<span class="pc-prev-calc">calc. ${fmtHd(P.totalHAuto)}</span>`:''}</td>${mostraV?`<td class="num"><b>${fmtBRL(P.totalV)}</b>${
      P.totalV!==P.totalVAuto?`<span class="pc-prev-calc">calc. ${fmtBRL(P.totalVAuto)}</span>`:''}</td>`:''}<td></td>${gestor?'<td></td>':''}</tr></tfoot></table></div>
    ${P.nMan?`<div class="muted small" style="margin-top:6px">✎ <b>${P.nMan} período(s) ajustado(s) à mão</b> — o número digitado vale, e o calculado fica ao lado. As colunas de cada pessoa continuam mostrando o que os <b>trechos</b> dizem, por isso elas podem não somar o total ajustado.</div>`:''}
    ${P.orfaos&&P.orfaos.length?`<div class="aviso" style="margin-top:6px">✎ Há ajuste manual guardado para ${P.orfaos.map(ym=>`<b>${esc(labelMesAbbr(ym))}</b>`).join(' · ')}, fora do que a alocação cobre hoje. Ele volta a valer se o período voltar.${
      gestor?` <button class="btn rt-step" data-pc-prev-limpar="${escA(c.id)}">🗑 descartar</button>`:''}</div>`:''}
    ${comFr?`<div class="muted small" style="margin-top:6px">🗂 Este contrato tem <b>projetos</b>: o total de cada período é a soma dos projetos, com a <b>✔ apuração</b> (horas aprovadas no parceiro) no lugar da previsão quando ela existe — veja e ajuste por projeto em <b>🗂 Projetos</b>. As colunas por pessoa mostram o que os trechos dizem.</div>`:`<div class="muted small" style="margin-top:6px">As horas de cada período saem dos <b>dias úteis</b> do trecho dentro dele (feriados descontados) e o valor usa o valor-hora do contrato${vh?` (${fmtBRL(vh)})`:' — ainda não informado'}. O período e o dia da nota são os do 📅 calendário de faturamento.${
      gestor?' Nem todo mês fecha pela conta: <b>digite por cima</b> nas colunas Horas e Valor quando o mês for negociado; apague o campo para voltar ao cálculo.':''}</div>`}`
    :`<div class="estado">Nenhuma alocação ainda${eq.length?' — cadastre os trechos de cada recurso acima':''}. O planejamento aparece aqui por <b>período de faturamento</b> assim que houver um trecho com datas.</div>`;
  return `<div class="pc-cal pc-eq"><div class="mp-h3">👥 Equipe e alocação <span class="mp-dim">quem vai trabalhar no contrato, quanto e quando — e quanto isso vira em cada nota</span></div>
    ${P.fora&&P.fora.length?`<div class="aviso">⚠ Fora da validade do contrato (não entram no planejamento): ${P.fora.map(esc).join(' · ')}.</div>`:''}
    ${add}${caixas}${eq.length?'':`<div class="estado">Nenhum recurso no contrato ainda.${gestor?' Escolha alguém do time (ou digite o nome de um recurso a contratar) e clique em <b>＋ Adicionar recurso</b>.':''}</div>`}
    <div class="mp-h3" style="margin-top:14px">🧾 Previsão por período de faturamento</div>${grade}</div>`;
}
// Lê o formulário do contrato para `c` e DIZ o que falta: devolve { erro:{msg,id}|null, parceiro, conta }. Nada é criado aqui — o parceiro
// e a conta NOVOS só nascem em pcAplicaEntidades, depois de todas as validações, na mesma salvaCfg() do contrato.
// `antes` = o contrato como estava (edição): campo obrigatório que o contrato antigo nunca teve não bloqueia o salvar (a tela só avisa).
function pcLeForm(c, antes, novo){
  const el=(id)=>document.getElementById(id); const v=(id)=>{ const e=el(id); return e?String(e.value).trim():''; };
  const R={ erro:null, parceiro:null, conta:null }; const falha=(msg,id)=>{ R.erro={ msg, id }; return R; }; const A=antes||{};
  // ① parceiro e vigência
  const ps=v('pc-f-parceiro');
  if(!ps) return falha('Escolha o parceiro — ou cadastre um novo em "＋ Novo parceiro…".','pc-f-parceiro');
  if(ps==='__novo'){ const nome=pcTxt(v('pc-f-np-nome'),120); if(!nome) return falha('Informe o nome do novo parceiro.','pc-f-np-nome');
    const ja=pcParceiros().find(p=>pcNomeNorm(p.nome)===pcNomeNorm(nome));
    R.parceiro=ja?{ id:ja.id, nome:ja.nome }:{ novo:true, nome, doc:v('pc-f-np-doc'), contato:v('pc-f-np-contato'), email:v('pc-f-np-email') }; }
  else { const pa=pcParceiros().find(p=>p.id===ps); if(!pa) return falha('Esse parceiro não existe mais — escolha outro.','pc-f-parceiro'); R.parceiro={ id:pa.id, nome:pa.nome }; }
  c.modalidade=PC_MODAL[v('pc-f-modal')]?v('pc-f-modal'):'horas'; c.inicio=v('pc-f-inicio');
  if(!pcData(c.inicio)) return falha('Informe o início da vigência.','pc-f-inicio');
  const sf=!!(el('pc-f-semfim')&&el('pc-f-semfim').checked); c.semFim=sf; c.fim=sf?'':v('pc-f-fim');
  if(!sf){ const antigoSemFim=!novo&&!pcData(A.fim)&&!A.semFim;
    if(!c.fim&&!antigoSemFim) return falha('Informe o fim da vigência — ou marque "prazo indeterminado".','pc-f-fim');
    if(c.fim&&!pcData(c.fim)) return falha('Data de fim inválida.','pc-f-fim');
    if(c.fim&&c.fim<c.inicio) return falha('O fim da vigência precisa ser depois do início.','pc-f-fim'); }
  c.valorHora=Math.max(0,Number(v('pc-f-vh'))||0); c.avisoDias=Math.max(0,Math.round(Number(v('pc-f-aviso'))||0));
  // ② faturamento e pagamento
  const fe=v('pc-f-fecha'); const fn=Math.round(Number(fe));
  if(fe===''||!isFinite(fn)||fn<1||fn>31) return falha('Informe o fechamento mensal: o dia do mês em que o período fecha (1 a 31; 31 = mês civil).','pc-f-fecha');
  c.fatFecha=fn; const nt=v('pc-f-nota'); const nn=nt===''?0:Math.round(Number(nt));
  if(!isFinite(nn)||nn<0||nn>31) return falha('O dia da nota vai de 1 a 31 (vazio = no fechamento).','pc-f-nota'); c.fatDia=nn;
  const pz=v('pc-f-prazo'); const pn=Math.round(Number(pz));
  if(pz===''||!isFinite(pn)||pn<0||pn>365) return falha('Informe o prazo de pagamento: dias corridos depois da nota (0 a 365).','pc-f-prazo'); c.prazoReceb=pn;
  const cs=v('pc-f-conta-id'); const antigoSemConta=!novo&&!pcContaDe(A)&&!String(A.conta||'').trim();
  if(!cs){ if(!antigoSemConta) return falha('Escolha a conta bancária de recebimento — ou cadastre uma em "＋ Nova conta…".','pc-f-conta-id'); }
  else if(cs==='__nova'){ const ap=pcTxt(v('pc-f-nc-apelido'),80); if(!ap) return falha('Dê um apelido à nova conta (ex.: Itaú PJ).','pc-f-nc-apelido');
    const ja=pcContasBanco().find(b=>pcNomeNorm(b.apelido)===pcNomeNorm(ap));
    R.conta=ja?{ id:ja.id, apelido:ja.apelido }:{ novo:true, apelido:ap, banco:v('pc-f-nc-banco'), ag:v('pc-f-nc-ag'), cc:v('pc-f-nc-cc'), pix:v('pc-f-nc-pix'), titular:v('pc-f-nc-titular'), uso:'receber' }; }
  else { const b=pcContasBanco().find(x=>x.id===cs); if(!b) return falha('Essa conta não existe mais — escolha outra.','pc-f-conta-id'); R.conta={ id:b.id, apelido:b.apelido }; }
  c.retPct=Math.max(0,Math.min(60,Math.round((Number(v('pc-f-ret').replace(',','.'))||0)*100)/100));
  c.contato=v('pc-f-contato').slice(0,120); c.obs=v('pc-f-obs').slice(0,300);
  const pasta=v('pc-f-pasta'); if(pasta&&!pcUrl(pasta)) return falha('A pasta do contrato precisa ser um endereço http(s) — copie o link da pasta no SharePoint.','pc-f-pasta');
  c.pasta=pcUrl(pasta); if(!c.ajustes||typeof c.ajustes!=='object') c.ajustes={};
  return R;
}
// Depois de TODAS as validações: cria o parceiro/conta novos (id determinístico pelo nome — duas sessões que cadastram o mesmo nome ao
// mesmo tempo chegam ao MESMO id e a mescla da config não duplica) e liga o contrato a eles (c.consultoria/c.conta seguem como espelho).
function pcAplicaEntidades(c, R){ const info=[];
  if(R.parceiro){ let p=null;
    if(R.parceiro.novo){ p=pcParceiroSalva({ id:'pa_'+pcHash8(pcNomeNorm(R.parceiro.nome)), nome:R.parceiro.nome, doc:R.parceiro.doc, contato:R.parceiro.contato, email:R.parceiro.email }); if(p) info.push(`parceiro novo ${p.cod} ${p.nome}`); }
    else p=pcParceiros().find(x=>x.id===R.parceiro.id);
    if(p){ c.parceiroId=p.id; c.consultoria=p.nome; } }
  if(R.conta){ let b=null;
    if(R.conta.novo){ b=pcContaSalva({ id:'cb_'+pcHash8(pcNomeNorm(R.conta.apelido)), apelido:R.conta.apelido, banco:R.conta.banco, ag:R.conta.ag, cc:R.conta.cc, pix:R.conta.pix, titular:R.conta.titular, uso:R.conta.uso }); if(b) info.push(`conta nova ${b.apelido}`); }
    else b=pcContasBanco().find(x=>x.id===R.conta.id);
    if(b){ c.contaId=b.id; c.conta=b.apelido; } }
  return info; }
// A mensagem do campo no #pc-f-fb + o campo marcado (aria-invalid) e com o foco — dentro do <details> fechado, ele abre.
function pcFormErro(e){ const fb=document.getElementById('pc-f-fb'); document.querySelectorAll('.pc-form .pc-f-err').forEach(x=>{ x.classList.remove('pc-f-err'); x.removeAttribute('aria-invalid'); });
  if(fb){ fb.hidden=false; fb.className='ap-fb err'; fb.textContent=e.msg; }
  const f=document.getElementById(e.id); if(!f) return; f.classList.add('pc-f-err'); f.setAttribute('aria-invalid','true');
  const d=f.closest('details'); if(d) d.open=true; try{ f.focus({preventScroll:true}); f.scrollIntoView({block:'center',behavior:'smooth'}); }catch(x){} }

// Abre uma gaveta do cartão (uma por vez). 'proj' (③ Projetos e equipe) lê o catálogo de projetos e, para quem edita, o do Odoo.
function pcAbreGaveta(st, id, qual, alterna){
  if(qual==='proj'){ if(typeof garanteProjetos==='function') garanteProjetos().then(()=>{ if(estado.vista==='parcerias') renderParcerias(); }).catch(()=>{}); if(pcPodeEditar()&&typeof pcCat==='function'&&!pcCat()&&typeof pcCatCarrega==='function') pcCatCarrega(false); }
  st.aba=(alterna&&st.aba&&st.aba.id===id&&st.aba.qual===qual)?null:{ id, qual }; }
// O que está digitado nas fichas de parceiro/conta e no formulário de alocação fica em estado (volta depois de qualquer redesenho).
function pcEspelha(t){ if(!t||!t.id) return; const st=estado.parcerias; if(!st) return;
  if(/^pc-e-/.test(t.id)&&st.ent){ st.ent.campos=st.ent.campos||{}; st.ent.campos[t.id]=String(t.value); }
  else if(/^pc-al-/.test(t.id)&&st.alocForm){ st.alocForm.campos=st.alocForm.campos||{}; st.alocForm.campos[t.id]=String(t.value); } }
// ＋ Alocar → valida, aloca (recurso + trecho com fr) e fecha o formulário.
function pcAlocaOk(st, kk){ const [id,fid]=String(kk).split('|'); const c=pcDe(id); const f=c&&pcFrente(c,fid); if(!f) return;
  const v=(i)=>{ const e=document.getElementById(i); return e?String(e.value).trim():''; };
  const fb=(m,campo)=>{ const b=document.getElementById('pc-al-fb'); if(b){ b.hidden=false; b.className='ap-fb err'; b.textContent=m; } const x=document.getElementById(campo); if(x) try{ x.focus(); }catch(e){} };
  const a=v('pc-al-a'), nome=v('pc-al-nome'); const pessoas=(typeof pessoasUnidas==='function')?pessoasUnidas():{};
  if(!a&&!nome) return fb('Escolha a pessoa do time — ou digite o nome do recurso.','pc-al-a');
  const de=v('pc-al-de'), ate=v('pc-al-ate'); if(!pcData(de)) return fb('Informe o início da alocação.','pc-al-de'); if(!pcData(ate)||ate<de) return fb('O fim da alocação precisa ser depois do início.','pc-al-ate');
  const hRaw=v('pc-al-h').replace(',','.'); const h=hRaw===''?0:Number(hRaw); if(!isFinite(h)||h<0||h>24) return fb('Horas por dia: um número de 0 a 24.','pc-al-h');
  const quem={ a, nome:a?(((pessoas[a]||{}).nome)||a):nome };
  const ja=pcEquipeR(c).find(p=>a?p.a===a:(!p.a&&pcNomeNorm(p.nome)===pcNomeNorm(nome)));
  if(ja&&(ja.regras||[]).some(r=>r&&pcRegraFr(c,r)===fid)) return fb(`${quem.nome} já está alocado(a) neste projeto — ajuste as datas e as horas na linha dele(a).`,'pc-al-a');
  const x=pcAlocaNoProjeto(c,quem,fid,{ de, ate, h }); pcLog(c,'equipe',`${quem.nome} alocado(a) em ${pcFrNome(f)} · ${pcRegraRot(x.regra)}`);
  st.alocForm=null; salvaCfg(); toast(`${quem.nome} alocado(a) em ${pcFrNome(f)}.`,'ok'); renderParcerias(); }
// Ficha de parceiro/conta (🏢): valida, grava pelos setters do modelo (renomear regrava o espelho dos contratos) e UMA salvaCfg().
function pcEntSalva(st){ const E=st.ent; if(!E) return; const v=(id)=>{ const e=document.getElementById(id); return e?String(e.value).trim():''; };
  const fb=(m,id)=>{ const b=document.getElementById('pc-e-fb'); if(b){ b.hidden=false; b.className='ap-fb err'; b.textContent=m; } const x=document.getElementById(id); if(x) try{ x.focus(); }catch(e){} };
  if(E.tipo==='pa'){ const nome=pcTxt(v('pc-e-nome'),120); if(!nome) return fb('Informe o nome do parceiro.','pc-e-nome');
    const dup=pcParceiros().find(p=>p.id!==E.id&&pcNomeNorm(p.nome)===pcNomeNorm(nome)); if(dup) return fb(`Já existe o parceiro "${dup.nome}" (${dup.cod}).`,'pc-e-nome');
    const novo=!E.id; const p=pcParceiroSalva({ id:E.id||('pa_'+pcHash8(pcNomeNorm(nome))), nome, doc:v('pc-e-doc'), contato:v('pc-e-contato'), email:v('pc-e-email'), obs:v('pc-e-obs') });
    st.ent=null; salvaCfg(); toast(novo?`Parceiro ${p.cod} cadastrado.`:'Parceiro atualizado.','ok'); renderParcerias(); return; }
  const ap=pcTxt(v('pc-e-apelido'),80); if(!ap) return fb('Dê um apelido à conta.','pc-e-apelido');
  const dup=pcContasBanco().find(b=>b.id!==E.id&&pcNomeNorm(b.apelido)===pcNomeNorm(ap)); if(dup) return fb(`Já existe a conta "${dup.apelido}".`,'pc-e-apelido');
  const novo=!E.id; pcContaSalva({ id:E.id||('cb_'+pcHash8(pcNomeNorm(ap))), apelido:ap, banco:v('pc-e-banco'), ag:v('pc-e-ag'), cc:v('pc-e-cc'), pix:v('pc-e-pix'), titular:v('pc-e-titular'), uso:v('pc-e-uso') });
  st.ent=null; salvaCfg(); toast(novo?'Conta cadastrada.':'Conta atualizada.','ok'); renderParcerias(); }

// ---- listeners delegados desta tela ----
document.getElementById('conteudo').addEventListener('click',(e)=>{
  if(estado.vista!=='parcerias') return; const st=estado.parcerias=estado.parcerias||{}; const gestor=pcPodeEditar();
  const pl=e.target.closest&&e.target.closest('[data-pc-plano]'); if(pl){ estado.rentab.sel=pl.getAttribute('data-pc-plano'); estado.rentab.edit=false; vaiPara('rentab'); return; }
  const t=e.target.closest&&e.target.closest('button'); if(!t) return;
  // 🗂 gavetas do cartão (uma por vez): 👥 equipe · 🧾 faturamentos (16c) · 📅 calendário · 📄 documentos
  const gav=['data-pc-proj','data-pc-eq','data-pc-fat','data-pc-cal','data-pc-docs'].find(k=>t.hasAttribute(k));
  if(gav){ const id=t.getAttribute(gav); const qual=gav==='data-pc-proj'?'proj':gav==='data-pc-eq'?'equipe':gav==='data-pc-fat'?'fat':gav==='data-pc-cal'?'cal':'docs';
    pcAbreGaveta(st,id,qual,true); renderParcerias(); return; }
  // 🗓 abrir a grade (contrato · projeto · ciclo) e 🗂 abrir o cartão do contrato já em ③ Projetos e equipe — todo mundo
  if(t.hasAttribute('data-pc-grade')){ const [cid,fid,ym]=t.getAttribute('data-pc-grade').split('|'); if(cid) pcAbreGrade(cid,fid||'',ym||''); return; }
  // 🛠️ ver a pré-apuração é de todo mundo; o próprio modal pede a identidade ao gravar (ppaPedeIdentidade)
  if(t.hasAttribute('data-pc-pre')){ const [cid,fid,ym]=t.getAttribute('data-pc-pre').split('|'); if(cid&&typeof ppaAbre==='function') ppaAbre(cid,fid||'',ym||''); return; }
  if(t.hasAttribute('data-pc-abre')){ const id=t.getAttribute('data-pc-abre'); pcAbreGaveta(st,id,'proj',false); st.destaque=id; renderParcerias(); return; }
  if(t.hasAttribute('data-pc-tr-exp')){ const k=t.getAttribute('data-pc-tr-exp'); st.trExp=st.trExp||{}; st.trExp[k]=!st.trExp[k]; renderParcerias(); return; }
  if(!gestor) return;
  // 🔗 vincular / trocar o projeto do Jira (o seletor de projetos do app, com busca)
  if(t.hasAttribute('data-pc-fr-vinc')){ const id=t.getAttribute('data-pc-fr-vinc'); const c0=pcDe(id); if(!c0) return;
    abreEscolheProjeto({ titulo:'🔗 Vincular projeto do Jira', sub:'ao contrato '+pcCod(c0), aoEscolher:(key)=>{ const c=pcDe(id); if(!c) return;
      const dup=pcFrentes(c).find(x=>x.proj===key); if(dup){ toast(`${key} já é o projeto “${pcFrNome(dup)}” deste contrato.`,'warn'); return; }
      const cat=(typeof tkbProjetos==='function')?tkbProjetos().find(p=>p.k===key):null; const f=pcNovaFrente(cat?cat.nome:key,'aloc'); f.proj=key; pcFrentesW(c).push(f);
      pcLog(c,'projeto',`projeto do Jira vinculado: ${key}${cat?' · '+cat.nome:''}`); salvaCfg(); st.aba={ id:c.id, qual:'proj' }; st.destaque=c.id; renderParcerias();
      setTimeout(()=>{ const b=document.querySelector(`[data-pc-fr-box="${f.id}"]`); if(b) try{ b.scrollIntoView({block:'center',behavior:'smooth'}); }catch(e){} },90); } }); return; }
  if(t.hasAttribute('data-pc-fr-jira')){ const [id,fid]=t.getAttribute('data-pc-fr-jira').split('|'); const c0=pcDe(id); const f0=c0&&pcFrente(c0,fid); if(!f0) return;
    abreEscolheProjeto({ titulo:'🔗 Projeto do Jira de '+pcFrNome(f0), sub:'contrato '+pcCod(c0), aoEscolher:(key)=>{ const c=pcDe(id); const f=c&&pcFrente(c,fid); if(!f) return;
      const dup=pcFrentes(c).find(x=>x.proj===key&&x.id!==fid); if(dup){ toast(`${key} já é o projeto “${pcFrNome(dup)}” deste contrato.`,'warn'); return; }
      const cat=(typeof tkbProjetos==='function')?tkbProjetos().find(p=>p.k===key):null; f.proj=key; if(!String(f.nome||'').trim()) f.nome=String(cat?cat.nome:key).slice(0,90);
      pcLog(c,'projeto',`${pcFrNome(f)}: projeto do Jira → ${key}`); salvaCfg(); renderParcerias(); } }); return; }
  // 👥 ＋ Alocar profissional DENTRO do projeto (o recurso e o trecho {fr} nascem juntos — pcAlocaNoProjeto)
  if(t.hasAttribute('data-pc-al-novo')){ const [id,fid]=t.getAttribute('data-pc-al-novo').split('|'); st.alocForm={ cid:id, fid, campos:{} }; st.aba={ id, qual:'proj' }; renderParcerias(); setTimeout(()=>{ const x=document.getElementById('pc-al-a'); if(x) try{ x.focus({preventScroll:true}); }catch(e){} },30); return; }
  if(t.hasAttribute('data-pc-al-cancela')){ st.alocForm=null; renderParcerias(); return; }
  if(t.hasAttribute('data-pc-al-ok')){ pcAlocaOk(st, t.getAttribute('data-pc-al-ok')); return; }
  if(t.hasAttribute('data-pc-al-rm')){ const [id,pid,fid]=t.getAttribute('data-pc-al-rm').split('|'); const c=pcDe(id); const f=c&&pcFrente(c,fid); const p=c&&pcEquipe(c).find(x=>x.id===pid); if(!p||!f) return;
    if(!confirm(`Tirar ${pcNomeRec(p)} do projeto "${pcFrNome(f)}"? Os trechos dele(a) neste projeto serão apagados.`)) return;
    p.regras=pcRegras(p).filter(r=>pcRegraFr(c,r)!==fid); if(p.dias&&p.dias[fid]){ delete p.dias[fid]; if(!Object.keys(p.dias).length) delete p.dias; }
    if(!pcRegras(p).length&&!(p.dias&&Object.keys(p.dias).length)) c.equipe=pcEquipe(c).filter(x=>x.id!==pid);
    pcLog(c,'equipe',`${pcNomeRec(p)} saiu do projeto ${pcFrNome(f)}`); salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-rg-addfr')){ const [id,pid,fid]=t.getAttribute('data-pc-rg-addfr').split('|'); const c=pcDe(id); const p=c&&pcEquipe(c).find(x=>x.id===pid); if(!p) return;
    const r=pcNovaRegra(c); r.fr=fid; const trs=pcRegras(p).filter(x=>pcRegraFr(c,x)===fid); const ult=trs[trs.length-1];
    if(ult&&pcData(ult.ate)){ r.de=proxDia(ult.ate); if(r.ate<r.de) r.ate=pcData(c.fim)?c.fim:pcUltimoDia(pcYmSoma(r.de.slice(0,7),2)); } if(r.ate<r.de) r.ate=r.de;
    pcRegras(p).push(r); pcLog(c,'equipe',`${pcNomeRec(p)} · trecho novo ${pcRegraRot(r)}`); salvaCfg(); st.trExp=st.trExp||{}; st.trExp[pid+'|'+fid]=true; renderParcerias(); return; }
  // 🏢 parceiros e contas bancárias (cadastros)
  if(t.hasAttribute('data-pc-pa-novo')||t.hasAttribute('data-pc-pa-edit')){ st.ent={ tipo:'pa', id:t.getAttribute('data-pc-pa-edit')||'', campos:{} }; st.entAberto=true; renderParcerias(); setTimeout(()=>{ const x=document.getElementById('pc-e-nome'); if(x) try{ x.focus({preventScroll:true}); }catch(e){} },30); return; }
  if(t.hasAttribute('data-pc-cb-novo')||t.hasAttribute('data-pc-cb-edit')){ st.ent={ tipo:'cb', id:t.getAttribute('data-pc-cb-edit')||'', campos:{} }; st.entAberto=true; renderParcerias(); setTimeout(()=>{ const x=document.getElementById('pc-e-apelido'); if(x) try{ x.focus({preventScroll:true}); }catch(e){} },30); return; }
  if(t.id==='pc-e-cancelar'){ st.ent=null; renderParcerias(); return; }
  if(t.id==='pc-e-salvar'){ pcEntSalva(st); return; }
  if(t.hasAttribute('data-pc-pa-del')){ const id=t.getAttribute('data-pc-pa-del'); const p=pcParceiros().find(x=>x.id===id); if(!p) return;
    const usos=pcListaR().filter(c=>{ const x=pcParceiroDe(c); return x&&x.id===id; }).length;
    if(usos){ const r=pcParceiroRemove(id); toast(`Não dá para excluir "${p.nome}": ${r.motivo}. Mude ou remova esses contratos primeiro.`,'warn'); return; }
    if(!confirm(`Excluir o parceiro "${p.nome}"?`)) return; const r=pcParceiroRemove(id); if(!r.ok){ toast(r.motivo,'warn'); return; } salvaCfg(); toast('Parceiro excluído.','ok'); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-cb-del')){ const id=t.getAttribute('data-pc-cb-del'); const b=pcContasBanco().find(x=>x.id===id); if(!b) return;
    const usos=pcListaR().filter(c=>{ const x=pcContaDe(c); return x&&x.id===id; }).length;
    if(usos){ const r=pcContaRemove(id); toast(`Não dá para excluir "${b.apelido}": ${r.motivo}. Mude ou remova esses contratos primeiro.`,'warn'); return; }
    if(!confirm(`Excluir a conta "${b.apelido}"?`)) return; const r=pcContaRemove(id); if(!r.ok){ toast(r.motivo,'warn'); return; } salvaCfg(); toast('Conta excluída.','ok'); renderParcerias(); return; }
  // 🗂 projetos do contrato (frentes)
  if(t.hasAttribute('data-pc-fr-add')){ const [id,tipo]=t.getAttribute('data-pc-fr-add').split('|'); const c=pcDe(id); if(!c) return;
    const f=pcNovaFrente('', tipo); if(tipo==='ams'){ f.nome='Atendimento AMS'; f.de=pcInicioPeriodoAtual(c); } pcFrentesW(c).push(f); pcLog(c,'projeto',`projeto novo (${PC_FR_TIPOS[f.tipo][1]})`); salvaCfg();
    st.aba={ id:c.id, qual:'proj' }; renderParcerias(); const inp=document.querySelector(`[data-pc-fr="${c.id}|${f.id}|nome"]`); if(inp){ try{ inp.focus(); inp.select(); }catch(e2){} } return; }
  if(t.hasAttribute('data-pc-fr-rm')){ const [id,fid]=t.getAttribute('data-pc-fr-rm').split('|'); const c=pcDe(id); if(!c) return; const f=pcFrente(c,fid); if(!f) return;
    const nTr=pcEquipe(c).reduce((s,p)=>s+pcRegras(p).filter(r=>r.fr===fid).length,0); const nAp=Object.keys(pcApur(c)).filter(ym=>pcApurDe(c,ym,fid)).length;
    if(!confirm(`Tirar o projeto "${pcFrNome(f)}" do contrato?${nTr?` ${nTr} trecho(s) da equipe ficam sem projeto.`:''}${nAp?` As apurações de ${nAp} período(s) deste projeto serão apagadas.`:''}`)) return;
    c.frentes=pcFrentes(c).filter(x=>x.id!==fid); pcEquipe(c).forEach(p=>pcRegras(p).forEach(r=>{ if(r.fr===fid) r.fr=''; }));
    Object.keys(pcApur(c)).forEach(ym=>{ if(pcApurDe(c,ym,fid)) pcApurSet(c,ym,fid,null); });
    pcLog(c,'projeto',`projeto removido: ${pcFrNome(f)}`); salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-apur')){ const [id,ym]=t.getAttribute('data-pc-apur').split('|'); const c=pcDe(id); if(c) pcAbreApurar(c,ym); return; }
  if(t.hasAttribute('data-pc-imp')){ const c=pcDe(t.getAttribute('data-pc-imp')); if(c&&typeof pcImpAbre==='function') pcImpAbre(c); return; }
  if(t.hasAttribute('data-pc-prev-legado')){ const c=pcDe(t.getAttribute('data-pc-prev-legado')); if(!c) return; const yms=Object.keys(pcPrev(c)); if(!yms.length) return;
    if(!confirm(`Descartar o ajuste manual antigo do total de ${yms.map(labelMesAbbr).join(', ')}? Com projetos, quem vale é a apuração por projeto.`)) return;
    c.prev={}; pcLog(c,'previsão',`ajuste manual antigo descartado: ${yms.map(labelMesAbbr).join(', ')}`); salvaCfg(); renderParcerias(); return; }
  // 📄 documentos do contrato
  if(t.hasAttribute('data-pc-doc-add')){ const c=pcDe(t.getAttribute('data-pc-doc-add')); if(!c) return;
    pcDocs(c).push({ id:pcId('dc'), tipo:pcDocs(c).length?'aditivo':'contrato', nome:'', url:'' }); salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-doc-rm')){ const [id,did]=t.getAttribute('data-pc-doc-rm').split('|'); const c=pcDe(id); if(!c) return;
    const d=pcDocs(c).find(x=>x.id===did); c.docs=pcDocs(c).filter(x=>x.id!==did);
    pcLog(c,'doc',`documento removido${d&&d.nome?': '+d.nome:''}`); salvaCfg(); renderParcerias(); return; }
  // 👥 equipe e alocação
  if(t.hasAttribute('data-pc-eq-add')){ const c=pcDe(t.getAttribute('data-pc-eq-add')); if(!c) return;
    const sel=document.getElementById('pc-eq-a'); const inp=document.getElementById('pc-eq-nome');
    const a=(sel&&sel.value)||''; const nome=String((inp&&inp.value)||'').trim()||(a?(((typeof pessoasUnidas==='function'?pessoasUnidas():{})[a]||{}).nome||a):'');
    if(!nome){ toast('Escolha alguém do time ou digite o nome do recurso.','warn'); return; }
    if(a&&pcEquipe(c).some(x=>x.a===a)){ toast('Esta pessoa já está na equipe do contrato.','warn'); return; }
    const rec=pcNovoRec(nome,a); rec.regras=[pcNovaRegra(c)];
    pcEquipe(c).push(rec); pcLog(c,'equipe',`${nome} entrou na equipe · ${pcRegraRot(rec.regras[0])}`); salvaCfg();
    st.aba={ id:c.id, qual:'equipe' }; renderParcerias(); return; }
  if(t.hasAttribute('data-pc-rec-rm')){ const [id,pid]=t.getAttribute('data-pc-rec-rm').split('|'); const c=pcDe(id); if(!c) return;
    const p=pcEquipe(c).find(x=>x.id===pid); if(!p) return;
    if(!confirm(`Tirar ${pcNomeRec(p)} da equipe do contrato "${c.consultoria}"? Os trechos de alocação dele serão apagados.`)) return;
    c.equipe=pcEquipe(c).filter(x=>x.id!==pid); pcLog(c,'equipe',`${pcNomeRec(p)} saiu da equipe`); salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-rg-add')){ const [id,pid]=t.getAttribute('data-pc-rg-add').split('|'); const c=pcDe(id); if(!c) return;
    const p=pcEquipe(c).find(x=>x.id===pid); if(!p) return;
    const r=pcNovaRegra(c); const ult=pcRegras(p)[pcRegras(p).length-1];
    if(ult&&pcData(ult.ate)){ r.de=proxDia(ult.ate); if(r.ate<r.de) r.ate=pcData(c.fim)?c.fim:pcUltimoDia(pcYmSoma(r.de.slice(0,7),2)); }   // o trecho novo começa no dia seguinte ao anterior
    pcRegras(p).push(r); pcLog(c,'equipe',`${pcNomeRec(p)} · trecho novo ${pcRegraRot(r)}`); salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-rg-rm')){ const [pid,rid]=t.getAttribute('data-pc-rg-rm').split('|');
    const c=pcLista().find(x=>pcEquipe(x).some(p=>p.id===pid)); if(!c) return;
    const p=pcEquipe(c).find(x=>x.id===pid); if(!p) return; const r=pcRegras(p).find(x=>x.id===rid);
    p.regras=pcRegras(p).filter(x=>x.id!==rid); pcLog(c,'equipe',`${pcNomeRec(p)} · trecho removido${r?' ('+pcRegraRot(r)+')':''}`); salvaCfg(); renderParcerias(); return; }
  if(t.id==='pc-f-abrir-pasta'){ const u=pcUrl((document.getElementById('pc-f-pasta')||{}).value); if(u) window.open(u,'_blank','noopener'); else toast('Cole primeiro o link da pasta (http:// ou https://).','warn'); return; }
  // O formulário nasce acima da lista: rola até ELE (subir para o topo deixava o formulário abaixo da dobra — parecia
  // que o "editar" não fazia nada).
  const vaiProForm=()=>{ const f=document.querySelector('.pc-form'); if(f) try{ f.scrollIntoView({behavior:'smooth',block:'start'}); }catch(e){} };
  if(t.hasAttribute('data-pc-novo')){ st.novo=true; st.editId=null; st.rasc=pcNovoRasc(); st.destaque=''; renderParcerias(); vaiProForm(); return; }
  if(t.hasAttribute('data-pc-novo-parc')){ st.novo=true; st.editId=null; st.destaque=''; st.rasc=pcNovoRasc(); st.rasc._form={ 'pc-f-parceiro':t.getAttribute('data-pc-novo-parc') }; renderParcerias(); vaiProForm(); return; }
  if(t.hasAttribute('data-pc-edit')){ st.editId=t.getAttribute('data-pc-edit'); st.novo=false; st.rasc=null; st.destaque=''; renderParcerias(); vaiProForm(); return; }
  if(t.hasAttribute('data-pc-dup')){ const c=pcDe(t.getAttribute('data-pc-dup')); if(!c) return;
    st.novo=true; st.editId=null; st.destaque=''; st.rasc=pcCopia(c); renderParcerias(); vaiProForm();
    try{ const i=document.getElementById('pc-f-parceiro'); if(i) i.focus({preventScroll:true}); }catch(x){} return; }
  if(t.id==='pc-f-cancelar'){ st.novo=false; st.editId=null; st.rasc=null; renderParcerias(); return; }
  if(t.id==='pc-f-salvar'){
    if(st.editId){ const c=pcDe(st.editId); if(!c) return; const antes=JSON.parse(JSON.stringify(c)); const R=pcLeForm(c,antes,false);
      if(R.erro){ Object.keys(c).forEach(k=>{ delete c[k]; }); Object.assign(c,antes); pcFormErro(R.erro); return; }
      const info=pcAplicaEntidades(c,R); const dif=pcDiff(antes,c); pcLog(c,'editou',(dif.length?dif.join('; '):'salvo sem mudanças')+(info.length?' · '+info.join(' · '):'')); st.editId=null; st.rasc=null; salvaCfg(); toast('Contrato atualizado.','ok'); renderParcerias(); return; }
    const c=st.rasc||pcNovoRasc(); const R=pcLeForm(c,null,true); if(R.erro){ pcFormErro(R.erro); return; }
    const dup=c._dupDe; delete c._dupDe; delete c._form; if(dup) c.copiaDe=dup.cod||dup.id;
    const info=pcAplicaEntidades(c,R);
    c.cod=ctProxCod(pcLista(),'PC','pcSeq'); c.criadoEm=hojeSP(); c.criadoPor=pcQuem().nome;
    pcLog(c,'criou',`${dup?`duplicado de ${dup.cod||dup.nome} · `:''}${PC_MODAL[pcModal(c)][1]} · ${dataBR(c.inicio)} → ${c.fim?dataBR(c.fim):'prazo indeterminado'} · ${fmtBRL(c.valorHora)}/h · fecha dia ${c.fatFecha}${info.length?' · '+info.join(' · '):''}`);
    pcLista().push(c); st.novo=false; st.rasc=null; st.aba={ id:c.id, qual:'proj' }; st.destaque=c.id; salvaCfg();
    toast(`Contrato ${c.cod} cadastrado. Agora vincule os projetos e aloque os profissionais (③ Projetos e equipe).`,'ok'); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-del')){ const c=pcDe(t.getAttribute('data-pc-del')); if(!c) return;
    if(typeof pcRemoveContrato==='function'){ pcRemoveContrato(c); return; }   // 16c: cancela a ordem no Odoo antes
    const n=pcPlanosDe(c.id).length; if(!confirm(`Remover o contrato "${c.consultoria}"?${n?` ${n} plano(s) da Rentabilidade apontam para ele e perderão o vínculo.`:''}`)) return;
    pcPlanosDe(c.id).forEach(p=>{ p.contrato=''; }); cfg.parcerias=pcLista().filter(x=>x.id!==c.id); if(st.aba&&st.aba.id===c.id) st.aba=null; salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-aj-rm')){ const [id,ym]=t.getAttribute('data-pc-aj-rm').split('|'); const c=pcDe(id); if(!c||!c.ajustes) return; delete c.ajustes[ym]; pcLog(c,'ajuste',`${labelMesAbbr(ym)}: datas de volta ao padrão`); salvaCfg(); renderParcerias(); return; }
  // ✎ previsão: ↺ devolve um período ao cálculo · 🗑 descarta os ajustes órfãos (meses que a alocação não cobre mais)
  if(t.hasAttribute('data-pc-prev-rm')){ const [id,ym]=t.getAttribute('data-pc-prev-rm').split('|'); const c=pcDe(id); if(!c) return;
    if(!pcPrevDe(c,ym)) return; delete pcPrev(c)[ym];
    pcLog(c,'previsão',`${labelMesAbbr(ym)}: de volta ao cálculo automático`); salvaCfg(); renderParcerias(); return; }
  if(t.hasAttribute('data-pc-prev-limpar')){ const c=pcDe(t.getAttribute('data-pc-prev-limpar')); if(!c) return;
    const orf=pcPrevOrfaos(c,pcPlanejamento(c).periodos); if(!orf.length) return;
    if(!confirm(`Descartar o ajuste manual de ${orf.map(labelMesAbbr).join(', ')}? Esses meses estão fora do que a alocação cobre hoje.`)) return;
    orf.forEach(ym=>{ delete pcPrev(c)[ym]; });
    pcLog(c,'previsão',`ajuste manual descartado: ${orf.map(labelMesAbbr).join(', ')}`); salvaCfg(); renderParcerias(); return; }
});
document.getElementById('conteudo').addEventListener('change',(e)=>{
  if(estado.vista!=='parcerias') return; const t=e.target; if(!t||!t.hasAttribute) return;
  // 📅 ciclo: início (= fim do anterior + 1), fim (fechamento) ou nota — os ciclos são contíguos; o que não cabe é recusado
  if(t.hasAttribute('data-pc-aj')){ if(!pcPodeEditar()) return; const [id,ym,campo]=t.getAttribute('data-pc-aj').split('|'); const c=pcDe(id); if(!c||!/^(ini|fecha|nota)$/.test(campo)) return;
    const val=String(t.value||''); if(!pcData(val)){ renderParcerias(); return; }
    const antes=JSON.stringify(c.ajustes||{}); const erro=pcCicloAjusta(c,ym,campo,val);
    if(erro){ toast(erro,'warn'); renderParcerias(); return; } if(JSON.stringify(c.ajustes||{})===antes){ renderParcerias(); return; }
    pcLog(c,'ciclo',`${labelMesAbbr(ym)}: ${campo==='ini'?`início → ${dataBR(val)} (fim de ${labelMesAbbr(pcYmSoma(ym,-1))} → ${dataBR(pcMaisDias(val,-1))})`:campo==='fecha'?'fim → '+dataBR(val):'nota → '+dataBR(val)}`); salvaCfg(); renderParcerias(); return; }
  // 📄 documento: tipo, nome e link (só http(s) — um endereço inválido é recusado e o campo volta ao que estava)
  if(t.hasAttribute('data-pc-doc')){ if(!pcPodeEditar()) return; const [id,did,campo]=t.getAttribute('data-pc-doc').split('|'); const c=pcDe(id); if(!c) return;
    const d=pcDocs(c).find(x=>x.id===did); if(!d) return; const val=String(t.value||'').trim();
    if(campo==='url'){ const u=pcUrl(val); if(val&&!u){ toast('O link precisa começar com http:// ou https:// — copie o link do arquivo no SharePoint.','warn'); renderParcerias(); return; } d.url=u; }
    else if(campo==='nome') d.nome=val.slice(0,120);
    else d.tipo=PC_DOC_TIPOS.some(x=>x[0]===val)?val:'outro';
    pcLog(c,'doc',`${pcDocTipo(d)[2]}${d.nome?' "'+d.nome+'"':''}: ${campo} atualizado`); salvaCfg(); renderParcerias(); return; }
  // ✎ previsão do período digitada à mão: horas e/ou valor (vazio = volta ao cálculo automático)
  if(t.hasAttribute('data-pc-prev')){ if(!pcPodeEditar()) return; const [id,ym,campo]=t.getAttribute('data-pc-prev').split('|');
    const c=pcDe(id); if(!c||(campo!=='h'&&campo!=='v')) return;
    const bruto=String(t.value||'').trim();
    if(bruto&&pcPrevNum(bruto)==null){ toast('Digite um número igual ou maior que zero — ou deixe em branco para voltar ao cálculo.','warn'); renderParcerias(); return; }
    const antes=pcPrevDe(c,ym)||{}; const tinha=antes[campo];
    const n=pcPrevSet(c,ym,campo,bruto);
    if(n===tinha||(n==null&&tinha==null)){ renderParcerias(); return; }
    const rot=campo==='h'?'horas':'valor';
    pcLog(c,'previsão',`${labelMesAbbr(ym)}: ${rot} ${n==null?'de volta ao cálculo':'→ '+(campo==='h'?fmtHd(n):fmtBRL(n))}`);
    salvaCfg(); renderParcerias(); return; }
  // 👥 trecho de alocação: datas, modo e dedicação (salva na hora; as horas do período são recalculadas)
  if(t.hasAttribute('data-pc-rg')){ if(!pcPodeEditar()) return; const [pid,rid,campo]=t.getAttribute('data-pc-rg').split('|');
    const c=pcLista().find(x=>pcEquipe(x).some(p=>p.id===pid)); if(!c) return;
    const p=pcEquipe(c).find(x=>x.id===pid); const r=pcRegras(p).find(x=>x.id===rid); if(!r) return;
    const val=String(t.value||'').trim();
    if(campo==='de'||campo==='ate'){ if(!pcData(val)){ renderParcerias(); return; } r[campo]=val; if(pcData(r.de)&&pcData(r.ate)&&r.ate<r.de){ const x=r.de; r.de=r.ate; r.ate=x; } }
    else if(campo==='modo') r.modo=PC_MODO_IDS.includes(val)?val:'dia';
    else if(campo==='fr') r.fr=pcFrente(c,val)?val:'';
    else r.v=Math.max(0,Number(val)||0);
    pcLog(c,'equipe',`${pcNomeRec(p)} · ${pcRegraRot(r)}${campo==='fr'?' → projeto '+(r.fr?pcFrNome(pcFrente(c,r.fr)):'nenhum'):''}`); salvaCfg();
    if(campo!=='fr'&&t.closest&&t.closest('.pc-fr')&&typeof pcAdiaRender==='function') pcAdiaRender(); else renderParcerias(); return; }
  // 🗂 campos do projeto (frente)
  if(t.hasAttribute('data-pc-fr')){ if(!pcPodeEditar()) return; const [id,fid,campo]=t.getAttribute('data-pc-fr').split('|'); const c=pcDe(id); if(!c) return;
    const f=pcFrente(c,fid); if(!f) return; const val=String(t.value||'').trim(); const antes=JSON.stringify(f);
    if(campo==='nome') f.nome=val.slice(0,90);
    else if(campo==='tipo'){ f.tipo=PC_FR_TIPOS[val]?val:'aloc'; if(f.tipo==='ams'&&!pcData(f.de)) f.de=pcInicioPeriodoAtual(c); }
    else if(campo==='de'){ if(val&&!pcData(val)){ renderParcerias(); return; } f.de=val; }
    else if(campo==='proj') f.proj=val.toUpperCase().replace(/[^A-Z0-9_]/g,'').slice(0,20);
    else if(campo==='ref') f.ref=val.slice(0,60);
    else if(campo==='casar') f.casar=val.slice(0,240);
    else if(campo==='jiraTermos'){ if(pcFrTipo(f)!=='ams'||typeof pcPreTermosSet!=='function') return; pcPreTermosSet(f,val); }
    else if(campo==='vh') f.vh=Math.max(0,Math.round((Number(val.replace(',','.'))||0)*100)/100);
    else if(campo==='estMes'){ f.estMes=Math.max(0,Math.round((Number(val.replace(',','.'))||0)*10)/10); if(f.estMes>0&&!pcData(f.de)) f.de=pcInicioPeriodoAtual(c); }
    else if(campo==='ac'){ f.ac=Number(val)||0; const a=((typeof pcCat==='function'&&pcCat()||{}).analiticas||[]).find(y=>y.id===f.ac); f.acNome=a?a.nome:(f.ac?f.acNome||'':''); }
    else return;
    if(JSON.stringify(f)===antes){ return; }
    pcLog(c,'projeto',`${pcFrNome(f)}: ${campo} → ${campo==='tipo'?PC_FR_TIPOS[f.tipo][1]:campo==='ac'?(f.acNome||'rateio padrão'):campo==='vh'?(f.vh?fmtBRL(f.vh):'do contrato'):campo==='estMes'?fmtHd(f.estMes)+'/mês':campo==='de'?(f.de?dataBR(f.de):'—'):campo==='jiraTermos'?((f.jira&&f.jira.termos)||'—'):(f[campo]||'—')}`);
    salvaCfg();
    // texto digitado: o redesenho espera o foco sair do cartão do projeto (o Tab de um campo ao outro não perde nada)
    if((campo==='tipo'||campo==='ac')||typeof pcAdiaRender!=='function') renderParcerias(); else pcAdiaRender(); return; }
  // formulário do contrato: o parceiro/conta NOVOS abrem seus campos (nada é criado antes do salvar); prazo indeterminado trava o fim
  if(t.id==='pc-f-parceiro'){ const b=document.getElementById('pc-f-np'); if(b) b.hidden=t.value!=='__novo'; }
  if(t.id==='pc-f-conta-id'){ const b=document.getElementById('pc-f-nc'); if(b) b.hidden=t.value!=='__nova'; }
  if(t.id==='pc-f-semfim'){ const f=document.getElementById('pc-f-fim'); if(f){ f.disabled=t.checked; if(t.checked){ f.classList.remove('pc-f-err'); f.removeAttribute('aria-invalid'); } } }
  if(/^pc-f-/.test(t.id||'')){ if(t.classList) t.classList.remove('pc-f-err'); if(t.removeAttribute) t.removeAttribute('aria-invalid'); pcGuardaRasc(); pcPreview(); }
  pcEspelha(t);
});
document.getElementById('conteudo').addEventListener('input',(e)=>{ if(estado.vista!=='parcerias') return; const t=e.target; if(!t||!t.id) return;
  if(/^pc-f-/.test(t.id)){ if(t.classList&&t.classList.contains('pc-f-err')){ t.classList.remove('pc-f-err'); t.removeAttribute('aria-invalid'); } pcGuardaRasc(); if(/^pc-f-(fecha|nota|fim|aviso|prazo)$/.test(t.id)) pcPreview(); return; }
  pcEspelha(t); });
// gavetas (<details>) abertas/fechadas: o <details> se abre sozinho; o listener só anota (o redesenho não fecha de novo).
document.getElementById('conteudo').addEventListener('toggle',(e)=>{ const d=e.target; if(estado.vista!=='parcerias'||!d||!d.hasAttribute) return; const st=estado.parcerias=estado.parcerias||{};
  if(d.hasAttribute('data-pc-det')){ const id=d.getAttribute('data-pc-det'); if(id==='ent') st.entAberto=d.open; else { st.det=st.det||{}; st.det[id]=d.open; } }
  else if(d.hasAttribute('data-pc-fr-dados')){ st.frDados=st.frDados||{}; st.frDados[d.getAttribute('data-pc-fr-dados')]=d.open; } }, true);
// Modal ✔ apurar período: grava a apuração de cada projeto (vazio = de volta à previsão).
document.getElementById('modal-body').addEventListener('click',(e)=>{
  if(estado.vista!=='parcerias') return; const st=estado.parcerias||{}; const m=st.apModal; if(!m) return; const t=e.target.closest&&e.target.closest('button'); if(!t) return;
  if(t.hasAttribute('data-pc-apm-fechar')){ st.apModal=null; fechaModal(); return; }
  if(t.hasAttribute('data-pc-apm-limpa')){ const inp=document.querySelector(`#modal-body [data-pc-apm="${t.getAttribute('data-pc-apm-limpa')}"]`);
    if(inp){ inp.value=''; inp.setAttribute('data-limpar','1'); inp.placeholder='volta à previsão'; } t.disabled=true; t.textContent='↺ volta à previsão ao salvar'; return; }
  if(!t.hasAttribute('data-pc-apm-ok')) return; const c=pcDe(m.id); if(!c||!pcPodeEditar()) return;
  const quem=pcQuem().nome; const mud=[]; let ruim='';
  document.querySelectorAll('#modal-body [data-pc-apm]').forEach(inp=>{ const fid=inp.getAttribute('data-pc-apm'); const f=fid===PC_SEM_FR?{ id:PC_SEM_FR, nome:'Sem projeto' }:pcFrente(c,fid); if(!f) return;
    const bruto=String(inp.value||'').trim().replace(',','.'); const ant=pcApurDe(c,m.ym,fid);
    if(inp.getAttribute('data-limpar')==='1'&&!bruto){ if(ant){ pcApurSet(c,m.ym,fid,null); mud.push(`${pcFrNome(f)} de volta à previsão`); } return; }
    if(bruto===String(inp.getAttribute('data-ini')||'').replace(',','.')) return;   // só grava o que a pessoa mexeu (o parcial da planilha fica como está)
    if(!bruto){ if(ant){ pcApurSet(c,m.ym,fid,null); mud.push(`${pcFrNome(f)} de volta à previsão`); } return; }
    const n=Number(bruto); if(!isFinite(n)||n<0){ ruim=pcFrNome(f); return; } const h=Math.round(n*100)/100;
    if(ant&&!ant.parcial&&!ant.pre&&Math.abs((Number(ant.h)||0)-h)<0.005) return;   // a pré-apuração NÃO entra na guarda: digitar o mesmo número a troca pela oficial
    pcApurSet(c,m.ym,fid,{ h, fonte:'manual', em:hojeSP(), por:quem }); mud.push(`${pcFrNome(f)} ${fmtHd(h)}`); });
  if(ruim){ toast(`Horas inválidas em "${ruim}" — digite um número igual ou maior que zero (ou deixe vazio).`,'warn'); return; }
  st.apModal=null; fechaModal();
  if(mud.length){ pcLog(c,'apuração',`${labelMesAbbr(m.ym)}: ${mud.join(' · ')}`); salvaCfg(); toast(`Apuração de ${labelMesAbbr(m.ym)} salva.`,'ok'); }
  renderParcerias(); });
