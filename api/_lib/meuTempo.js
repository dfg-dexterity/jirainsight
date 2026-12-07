// ⏳ RESUMO SEMANAL DO MEU TEMPO (R103, 2026-12-06): as contas puras da mensagem "Sua semana" que o Teams manda no último dia útil da semana.
// PURO (sem rede, sem Date.now): quem lê o /api/tempo e envia é api/_lib/lembretes.js (lembResumoRoda).
//
// `mtpQualidade` é o PORTE LITERAL de `mtpQualidade` do public/js/09b-meu-tempo.js (a nota 0–100 de "qualidade dos registros" do ⏳ Meu tempo). O gate
// scripts/check-meutempo-paridade.mjs carrega os dois e compara o JSON em vários conjuntos: mexeu num lado, mexa no outro. Sem R$ e sem faturável de propósito
// (a regra de faturável por categoria não é portada aqui).
import { uteisSemana, metaSegDe } from './semanal.js';
import { addDias } from './rentab.js';

const MTP_RE_GENERICO=/^(reuni[aã]o|reunioes|ajustes?|diversos|trabalho|atividades?|dev|desenvolvimento|suporte|an[aá]lise|tarefas?|teste|ok|feito|apontamento|horas?|acompanhamento|gest[aã]o|projeto|continua[cç][aã]o|idem|\.+|-+)\.?$/i;

export function mtpQualidade(wl,resumos){
  wl=wl||[]; resumos=resumos||{};
  let seg=0,segSemEpico=0,nCom=0,chars=0,genericos=0; const porHora={}, horasDistintas=new Set(), porTicket={};
  wl.forEach(w=>{
    const s=Number(w.s)||0; const hh=(w.d||'').length>=13?+w.d.slice(11,13):NaN;
    seg+=s; if(!w.e) segSemEpico+=s;
    if(!isNaN(hh)){ porHora[hh]=(porHora[hh]||0)+s; horasDistintas.add(hh); }
    if(w.k) porTicket[w.k]=(porTicket[w.k]||0)+s;
    const c=String(w.c||'').trim();
    if(c.length>=3){ nCom++; chars+=c.length; if(MTP_RE_GENERICO.test(c)||c.length<8) genericos++; }
  });
  const nSem=wl.length-nCom;
  const horarioDisponivel=horasDistintas.size>=3&&!(Object.entries(porHora).some(([,v])=>v/seg>0.85));
  const oitoHoras=wl.filter(w=>Math.abs((Number(w.s)||0)-28800)<1).length; const maisDe8=wl.filter(w=>(Number(w.s)||0)>28800).length;
  const genericTickets=Object.entries(porTicket).filter(([k])=>{ const r=resumos[k]||''; return r.length<12||MTP_RE_GENERICO.test(r); }).reduce((s,[,v])=>s+v,0);
  const nW=wl.length||1; const pctCom=nCom/nW; const mediaChars=nCom?chars/nCom:0;
  const q={ problemas:[], recs:[] };
  const notaCom=Math.round(30*Math.min(1,pctCom/0.9)); if(pctCom<0.6){ q.problemas.push(`${Math.round((1-pctCom)*100)}% dos apontamentos não têm comentário (${nSem} de ${nW}).`); q.recs.push('Escreva uma frase em cada apontamento: o que foi feito e para quem — é o que permite ler o dia depois.'); }
  const notaRiq=Math.round(15*Math.min(1,mediaChars/45)); if(nCom&&mediaChars<25){ q.problemas.push(`Comentários curtos demais: média de ${Math.round(mediaChars)} caracteres.`); q.recs.push('Prefira "Ajuste da regra X do relatório Y após teste com o cliente" a "ajustes".'); }
  const notaGen=Math.round(10*(1-(nCom?genericos/nCom:0))); if(nCom&&genericos/nCom>0.25){ q.problemas.push(`${genericos} comentário(s) genérico(s) ("reunião", "ajustes", "diversos"…).`); q.recs.push('Diga qual reunião, com quem e o resultado; qual ajuste e em quê.'); }
  const pctEp=seg?1-segSemEpico/seg:0; const notaEp=Math.round(15*Math.min(1,pctEp/0.8)); if(seg&&pctEp<0.5){ q.problemas.push(`${Math.round((1-pctEp)*100)}% das horas estão em tickets sem épico.`); q.recs.push('Vincule os tickets aos épicos: é o que permite ver o tempo por frente de trabalho.'); }
  const pctGenT=seg?genericTickets/seg:0; const notaTk=Math.round(10*(1-Math.min(1,pctGenT/0.5))); if(pctGenT>0.2){ q.problemas.push(`${Math.round(pctGenT*100)}% das horas caem em tickets genéricos ou com título curto.`); q.recs.push('Abra tickets específicos (um por entrega/assunto) em vez de acumular horas em "Reunião"/"Diversos".'); }
  const pct8=oitoHoras/nW; const notaGr=Math.round(10*(1-Math.min(1,pct8/0.6)))-(maisDe8?2:0); if(pct8>0.3){ q.problemas.push(`${Math.round(pct8*100)}% dos apontamentos são blocos de 8h fechados — o dia inteiro num ticket só.`); q.recs.push('Quebre o dia em blocos por assunto (2–4 apontamentos): a análise por tipo e por hora passa a fazer sentido.'); }
  if(maisDe8) q.problemas.push(`${maisDe8} apontamento(s) com mais de 8h.`);
  const notaHr=horarioDisponivel?10:0; if(!horarioDisponivel) q.problemas.push('O horário de início não é registrado (todos os apontamentos caem na mesma hora) — a visão "hora do dia" fica sem valor.');
  if(!horarioDisponivel) q.recs.push('Aponte pelo Clockwork/Jira informando a hora de início, ou use o 📍 Meu dia para gerar os blocos com horário.');
  const nota=Math.max(0,Math.min(100,notaCom+notaRiq+notaGen+notaEp+notaTk+Math.max(0,notaGr)+notaHr));
  return { nota, problemas:q.problemas, recs:q.recs, partes:{ comentarios:notaCom, riqueza:notaRiq, especificidade:notaGen, epico:notaEp, tickets:notaTk, granularidade:Math.max(0,notaGr), horario:notaHr } };
}

const fmtH = (seg) => { const m = Math.round((Number(seg) || 0) / 60); const h = Math.floor(m / 60); const mm = m % 60; return mm ? `${h}h${String(mm).padStart(2, '0')}` : `${h}h`; };
const ddmm = (d) => `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}`;
const primeiroNome = (n) => String(n || '').replace(/@.*$/, '').replace(/[*_\[\]`<>]/g, '').trim().split(/\s+/)[0] || '';
const semBarra = (u) => String(u || 'https://jirainsight.vercel.app').replace(/\/+$/, '');

/**
 * A semana de UMA pessoa. worklogs = [{a,s,d,p,t,k,e,c}] (os da semana; os de outras pessoas e de fora de seg..ate são ignorados), projetos = { KEY:{nome} },
 * resumos = { KEY: título }, cfg = a config compartilhada, seg..ate = a janela (ate = o dia do envio, ou o domingo na recuperação de segunda).
 * metaSeg = Σ da meta do dia (metasPessoa/metaGlobalH) nos dias úteis da janela em que a pessoa NÃO está ausente nem fora da vigência; 0 → não recebe.
 */
export function mtpResumoSemana({ a, worklogs, projetos, resumos, cfg, seg, ate }) {
  const wl = (Array.isArray(worklogs) ? worklogs : []).filter((w) => w && w.a === a && String(w.d || '').slice(0, 10) >= seg && String(w.d || '').slice(0, 10) <= ate);
  const uteis = uteisSemana(seg, cfg, ate);
  const comMeta = uteis.filter((d) => metaSegDe(a, d, cfg) > 0);
  const metaSeg = comMeta.reduce((s, d) => s + metaSegDe(a, d, cfg), 0);
  const segundos = wl.reduce((s, w) => s + (Number(w.s) || 0), 0);
  const diasCom = new Set(wl.filter((w) => Number(w.s) > 0).map((w) => String(w.d).slice(0, 10))).size;
  const porProj = {}; wl.forEach((w) => { porProj[w.p] = (porProj[w.p] || 0) + (Number(w.s) || 0); });
  const topProj = Object.entries(porProj).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 3)
    .map(([k, v]) => ({ k, nome: String(((projetos || {})[k] || {}).nome || ''), seg: v, pct: segundos ? Math.round((v * 100) / segundos) : 0 }));
  const q = wl.length ? mtpQualidade(wl, resumos || {}) : null;
  return { seg, ate, segundos, metaSeg, pct: metaSeg ? Math.round((segundos * 100) / metaSeg) : 0, diasUteis: comMeta.length, diasCom, nApont: wl.length, topProj,
    nota: q ? q.nota : null, problemas: q ? q.problemas.slice(0, 2) : [], recs: q ? q.recs.slice(0, 2) : [] };
}

/**
 * A mensagem do resumo. r = mtpResumoSemana(...), ant = nota da semana anterior (ou null). → { teams:{titulo,texto}, push:{titulo,corpo,url,tag} }
 * Push: sem link, e-mail, R$ nem nome de projeto (tela bloqueada).
 */
export function mtpResumoMsg(r, nome, painel, ant) {
  const fim = r.ate > addDias(r.seg, 4) ? addDias(r.seg, 4) : r.ate;   // na recuperação de segunda `ate` é o domingo: o título mostra seg a sex
  const titulo = `⏳ Sua semana — ${ddmm(r.seg)} a ${ddmm(fim)}`;
  const n = primeiroNome(nome);
  const rodape = '_Para desligar este resumo: ⚙️ Central de configurações › ⏰ Meus lembretes._';
  const link = `[Ver o ⏳ Meu tempo](${semBarra(painel)}/?v=meutempo)`;
  const meta = fmtH(r.metaSeg);
  if (!r.nApont) {
    const t = `Nenhum apontamento nesta semana (meta: ${meta}).`;
    const tt = n ? `${n}, nenhum apontamento nesta semana (meta: ${meta}).` : t;   // depois da vírgula, minúscula
    return { teams: { titulo, texto: `${tt}\n\n${link}\n\n${rodape}` }, push: { titulo: '⏳ Sua semana', corpo: t, url: '/?v=meutempo', tag: `lemb-resumo-${r.seg}` } };
  }
  const linhas = [`${n ? `${n}, a sua semana:\n\n` : ''}**Horas:** ${fmtH(r.segundos)} de ${meta} (${r.pct}%) · ${r.diasCom} de ${r.diasUteis} dias com apontamento`];
  if (r.topProj.length) linhas.push(`**Onde foi o tempo:** ${r.topProj.map((p) => `${p.k} ${fmtH(p.seg)} (${p.pct}%)`).join(' · ')}`);
  linhas.push(`**Qualidade dos registros:** ${r.nota}/100${ant != null && ant !== '' && Number.isFinite(Number(ant)) ? ` (semana passada: ${Math.round(Number(ant))})` : ''}`);
  if (r.recs.length) linhas.push(`**Para melhorar:** ${r.recs.join(' ')}`);
  linhas.push(link, rodape);
  return { teams: { titulo, texto: linhas.join('\n\n') },
    push: { titulo: '⏳ Sua semana', corpo: `${fmtH(r.segundos)} de ${meta} · qualidade dos registros ${r.nota}/100`, url: '/?v=meutempo', tag: `lemb-resumo-${r.seg}` } };
}
