// ⏳ RESUMO SEMANAL DO MEU TEMPO (R103, 2026-12-06): as contas puras da mensagem "Sua semana" que o Teams manda no último dia útil da semana.
// PURO (sem rede, sem Date.now): quem lê o /api/tempo e envia é api/_lib/lembretes.js (lembResumoRoda).
//
// `mtpQualidade` é o PORTE LITERAL de `mtpQualidade` do public/js/09b-meu-tempo.js (a nota 0–100 de "qualidade dos registros" do ⏳ Meu tempo). O gate
// scripts/check-meutempo-paridade.mjs carrega os dois e compara o JSON em vários conjuntos: mexeu num lado, mexa no outro. Sem R$ e sem faturável de propósito
// (a regra de faturável por categoria não é portada aqui).
//
// R329: a TENDÊNCIA das 4 últimas semanas (`mtpTendencia`, fonte única da mensagem e da tela) e o parágrafo opcional escrito por IA. A IA só REDIGE:
// `mtpIaFatos` monta o que ela recebe (o que a mensagem já mostra, MENOS o nome — nunca e-mail, accountId, nome de projeto/cliente, chave ou título de
// ticket, comentário nem data; campo novo ali é decisão de privacidade) e `mtpIaValida` descarta o texto que cite um número fora desses fatos.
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
export const mtpFmtH = fmtH;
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

const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const LIM_PCT = 3;        // pontos de % da meta para dizer que as horas mudaram
const LIM_SEG = 3600;     // sem o %, 1 hora
const LIM_NOTA = 3;       // pontos da nota
/** Uma marca guardada → { sem, tem, s, ms, pct, nota }. Marca antiga (só h e nota) vale: s = h × 3600, sem %. Dado faltando = null, nunca 0. */
function semanaDe(sem, m) {
  const x = m && typeof m === 'object' ? m : {};
  const s = num(x.s) !== null && x.s >= 0 ? x.s : (num(x.h) !== null && x.h >= 0 ? Math.round(x.h * 3600) : null);
  return { sem, tem: s !== null, s, ms: num(x.ms), pct: num(x.pct), nota: num(x.nota) };
}
const sentido = (d, lim) => (d >= lim ? 'sobe' : d <= -lim ? 'cai' : 'igual');
const dirHoras = (a, b) => {
  if (!a.tem || !b.tem) return '';
  return a.pct !== null && b.pct !== null ? sentido(b.pct - a.pct, LIM_PCT) : sentido(b.s - a.s, LIM_SEG);
};
const dirNota = (a, b) => (a.nota === null || b.nota === null ? '' : sentido(b.nota - a.nota, LIM_NOTA));
function direcao(semanas, dirDe) {
  const passos = [1, 2, 3].map((i) => dirDe(semanas[i - 1], semanas[i]));
  const dir = passos[2]; let seguidas = 0;
  if (dir) for (let i = 2; i >= 0 && passos[i] === dir; i -= 1) seguidas += 1;
  return { dir, seguidas };
}
/**
 * As 4 semanas que terminam em `seg` (segunda) de UMA pessoa. atual = {s, ms, pct, nota} da conta de agora, ou null (usa marcas[seg]);
 * marcas = { '<segunda>': marca da lbdia_ }. → { semanas:[4 × {sem, tem, s, ms, pct, nota}], n, horas:{dir, seguidas}, nota:{dir, seguidas} }
 * dir compara com a semana IMEDIATAMENTE anterior ('' sem dado nela); seguidas = quantas passagens seguidas na mesma direção (1 a 3).
 */
export function mtpTendencia(seg, atual, marcas) {
  const M = marcas && typeof marcas === 'object' ? marcas : {};
  const semanas = [21, 14, 7, 0].map((n) => { const sem = addDias(seg, -n); return semanaDe(sem, n === 0 && atual ? atual : M[sem]); });
  return { semanas, n: semanas.filter((w) => w.tem).length, horas: direcao(semanas, dirHoras), nota: direcao(semanas, dirNota) };
}
/** A linha **Tendência:** da mensagem; '' sem ao menos uma semana anterior ou sem dado na atual. Buraco no meio = —. */
export function mtpTendLinha(t) {
  if (!t || !(t.n >= 2) || !t.semanas[3].tem) return '';
  const ws = t.semanas.slice(t.semanas.findIndex((w) => w.tem));
  const horas = ws.map((w) => (w.tem ? `${fmtH(w.s)}${w.pct !== null ? ` (${w.pct}%)` : ''}` : '—')).join(' → ');
  const notas = ws.filter((w) => w.nota !== null).length >= 2 ? ` · qualidade ${ws.map((w) => (w.nota !== null ? w.nota : '—')).join(' → ')}` : '';
  return `**Tendência:** ${horas}${notas}`;
}

/** O resumo está saindo DEPOIS (recuperação de segunda: `ate` é o domingo)? Então a semana do resumo é "a semana passada" de quem lê, e a de antes dela é a "anterior". */
const recuperada = (r) => r.ate > addDias(r.seg, 4);

/**
 * A mensagem do resumo. r = mtpResumoSemana(...), ant = nota da semana anterior (ou null). → { teams:{titulo,texto}, push:{titulo,corpo,url,tag} }
 * extra (opcional) = { tend: mtpTendencia(...), ia: parágrafo JÁ aprovado por mtpIaValida }. Sem ele a mensagem é a de sempre; semana sem apontamento o ignora.
 * Push: sem link, e-mail, R$ nem nome de projeto (tela bloqueada) — e nunca leva tendência nem parágrafo.
 */
export function mtpResumoMsg(r, nome, painel, ant, extra) {
  const depois = recuperada(r);
  const fim = depois ? addDias(r.seg, 4) : r.ate;   // na recuperação de segunda `ate` é o domingo: o título mostra seg a sex
  const titulo = `⏳ Sua semana — ${ddmm(r.seg)} a ${ddmm(fim)}`;
  const n = primeiroNome(nome);
  const rodape = '_Para desligar este resumo: ⚙️ Central de configurações › ⏰ Meus lembretes._';
  const link = `[Ver o ⏳ Meu tempo](${semBarra(painel)}/?v=meutempo)`;
  const meta = fmtH(r.metaSeg);
  if (!r.nApont) {
    const qual = depois ? 'na semana passada' : 'nesta semana';
    const t = `Nenhum apontamento ${qual} (meta: ${meta}).`;
    const tt = n ? `${n}, nenhum apontamento ${qual} (meta: ${meta}).` : t;   // depois da vírgula, minúscula
    return { teams: { titulo, texto: `${tt}\n\n${link}\n\n${rodape}` }, push: { titulo: '⏳ Sua semana', corpo: t, url: '/?v=meutempo', tag: `lemb-resumo-${r.seg}` } };
  }
  const linhas = [`${n ? `${n}, a sua semana${depois ? ' passada' : ''}:\n\n` : ''}**Horas:** ${fmtH(r.segundos)} de ${meta} (${r.pct}%) · ${r.diasCom} de ${r.diasUteis} dias com apontamento`];
  if (r.topProj.length) linhas.push(`**Onde foi o tempo:** ${r.topProj.map((p) => `${p.k} ${fmtH(p.seg)} (${p.pct}%)`).join(' · ')}`);
  linhas.push(`**Qualidade dos registros:** ${r.nota}/100${ant != null && ant !== '' && Number.isFinite(Number(ant)) ? ` (semana ${depois ? 'anterior' : 'passada'}: ${Math.round(Number(ant))})` : ''}`);
  const tendencia = extra && extra.tend ? mtpTendLinha(extra.tend) : '';
  if (tendencia) linhas.push(tendencia);
  if (r.recs.length) linhas.push(`**Para melhorar:** ${r.recs.join(' ')}`);
  const ia = extra && typeof extra.ia === 'string' ? extra.ia.trim() : '';
  if (ia) linhas.push(`✨ ${ia} _(texto escrito por IA a partir dos números acima)_`);
  linhas.push(link, ia ? '_Para desligar este resumo ou só o parágrafo de IA: ⚙️ Central de configurações › ⏰ Meus lembretes._' : rodape);
  return { teams: { titulo, texto: linhas.join('\n\n') },
    push: { titulo: '⏳ Sua semana', corpo: `${fmtH(r.segundos)} de ${meta} · qualidade dos registros ${r.nota}/100`, url: '/?v=meutempo', tag: `lemb-resumo-${r.seg}` } };
}

// ------------------------------------------------------------------------------------------------ ✨ parágrafo de IA (R329)
export const MTP_IA_MIN = 60; export const MTP_IA_MAX = 480;
export const MTP_IA_SISTEMA = [
  'Você escreve UM parágrafo curto, em português do Brasil, para uma pessoa de um time de consultoria, sobre a semana de trabalho DELA.',
  'Quem lê é a própria pessoa: fale com ela ("você"). O texto vai no fim de uma mensagem que já mostra todos os números em lista; o seu papel é dizer,',
  'em linguagem corrente, o que esses números contam: como a semana ficou diante da meta, para onde foi o tempo, como as horas e a qualidade dos',
  'registros vêm andando nas últimas semanas e, se houver, a dica que mais ajuda.',
  'Regras:',
  '- Use SOMENTE os valores do JSON recebido, copiados exatamente como estão escritos (por exemplo "34h30", "86%", "71"). Não faça contas, não arredonde,',
  '  não converta, não escreva número por extenso e não cite datas.',
  '- Se um dado não veio, não fale dele.',
  '- Se "semana.quando" vier, o resumo está saindo depois: chame a semana desse jeito, nunca de "esta semana".',
  '- 2 a 3 frases, no máximo 400 caracteres, texto corrido: sem listas, sem markdown, sem links, sem emojis, sem aspas.',
  '- Tom de colega, factual e construtivo: sem elogio vazio e sem cobrança. Não compare com outras pessoas, não mencione gestor, ranking nem avaliação.',
  '- Não repita a lista inteira: escolha os dois ou três fatos que mais dizem sobre a semana.',
  '- Responda só com o parágrafo final, sem raciocínio, rascunho ou explicação.',
].join('\n');
export const MTP_IA_SCHEMA = { type: 'object', additionalProperties: false, required: ['texto'], properties: { texto: { type: 'string' } } };
export function mtpIaPrompt(fatos) { return `Números da semana (JSON):\n\n${JSON.stringify(fatos)}`; }

const RE_SIGLA = /^[A-Z][A-Z0-9]{1,11}$/;
const QUANDO = ['há três semanas', 'há duas semanas', 'semana passada', 'esta semana'];
const QUANDO_DEPOIS = ['três semanas antes', 'duas semanas antes', 'semana anterior', 'semana passada'];   // na recuperação de segunda
const DIR_ROT = { sobe: 'subindo', cai: 'caindo', igual: 'estável' };
const haQuanto = (d) => (d.seguidas === 3 ? 'três semanas seguidas' : d.seguidas === 2 ? 'duas semanas seguidas' : '');
/**
 * O que vai à IA, tudo TEXTO já formatado como na mensagem (a IA copia, não calcula). Lista fechada de campos: nada digitado por pessoa entra; a sigla do
 * projeto só passa no formato de chave do Jira. Recuperação de segunda: `semana.quando` diz de que semana se fala e a nota de antes vai em `semanaAnterior`. opc.siglas === false troca a sigla pela ordem. Sem histórico, tendencia = null; semana sem dado não entra.
 */
export function mtpIaFatos(r, tend, ant, opc) {
  const semSigla = !!opc && opc.siglas === false;
  const antes = ant !== null && ant !== '' && Number.isFinite(Number(ant)) ? Math.round(Number(ant)) : null;   // undefined → NaN → null
  const dif = antes !== null && typeof r.nota === 'number' ? r.nota - antes : null;
  const mudou = dif === null ? '' : dif === 0 ? 'ficou igual' : `${dif > 0 ? 'subiu' : 'caiu'} ${Math.abs(dif)} ${Math.abs(dif) === 1 ? 'ponto' : 'pontos'}`;
  const depois = recuperada(r); const quando = depois ? QUANDO_DEPOIS : QUANDO;
  const temHist = !!tend && tend.n >= 2 && tend.semanas[3].tem;
  return {
    semana: { ...(depois ? { quando: 'semana passada' } : {}), horas: fmtH(r.segundos), meta: fmtH(r.metaSeg), percentualDaMeta: `${r.pct}%`, diasComApontamento: String(r.diasCom), diasUteis: String(r.diasUteis) },
    projetos: r.topProj.map((p, i) => ({
      ...(semSigla ? { ordem: ['principal', 'segundo', 'terceiro'][i] || '' } : RE_SIGLA.test(p.k) ? { sigla: p.k } : {}),
      horas: fmtH(p.seg), percentual: `${p.pct}%`,
    })),
    qualidade: { nota: r.nota === null ? '' : String(r.nota), [depois ? 'semanaAnterior' : 'semanaPassada']: antes === null ? '' : String(antes), mudou, avisos: [...r.problemas], dicas: [...r.recs] },
    tendencia: !temHist ? null : {
      semanas: tend.semanas.map((w, i) => (w.tem ? {
        quando: quando[i], horas: fmtH(w.s), ...(w.pct !== null ? { percentualDaMeta: `${w.pct}%` } : {}), ...(w.nota !== null ? { nota: String(w.nota) } : {}),
      } : null)).filter(Boolean),
      horas: DIR_ROT[tend.horas.dir] || '', horasHa: haQuanto(tend.horas), nota: DIR_ROT[tend.nota.dir] || '', notaHa: haQuanto(tend.nota),
    },
  };
}

const textosDe = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(textosDe) : []);
// "40 horas" e "86 por cento" contam como 40h e 86%: a unidade também tem de ser a dos fatos.
const comUnidade = (t) => String(t).toLowerCase().replace(/(\d)\s*horas?(?!\p{L})/gu, '$1h').replace(/(\d)\s+h(?!\p{L})/gu, '$1h').replace(/(\d)\s*por\s?cento/g, '$1%');
const numerosDe = (t) => (comUnidade(t).match(/\d+h\d{2}(?!\d)|\d+h(?![a-zà-ÿ0-9])|\d+(?:[.,]\d+)?\s?%|\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(/\s/g, ''));
/** Os números que o parágrafo pode citar: os de todos os textos dos fatos, a escala 100 e a forma nua de "40h" e "86%". → Set */
export function mtpIaPermitidos(fatos) {
  const out = new Set(['100']);
  textosDe(fatos).flatMap(numerosDe).forEach((n) => { out.add(n); if (/^\d+h$|%$/.test(n)) out.add(n.slice(0, -1)); });
  return out;
}
const RE_IA_CHARS = /^[\p{L}0-9 .,;:!?()%\/\-–—'’"“”º°+…]+$/u;
const RE_IA_LINK = /https?:|www\.|\.com|\.br|[\p{L}0-9]\.[a-z]{2,}/iu;
const RE_IA_LISTA = /^(?:[-–—•]\s|\d+[.)]\s)/;
const palavra = (alt) => new RegExp(`(?<!\\p{L})(?:${alt})(?!\\p{L})`, 'giu');
const RE_IA_TOM = palavra('ranking|gestor|gestora|gestores|gestoras|gerentes?|chefes?|colegas?|reais');
// Texto que fala com o sistema ou pede uma ação à pessoa, em vez de contar a semana dela.
const RE_IA_ORDEM = palavra('ignore|ignorar|desconsidere|instruções|instrução|prompt|json|clique|acesse|senhas?|tokens?');
const RE_IA_ESTA = palavra('[nd]?esta semana');   // no resumo que sai depois, "esta semana" seria a semana errada
// Quantidade por extenso ("um/uma" fica de fora: é artigo). Só passa com a palavra seguinte igual à dos fatos ("duas semanas").
const RE_IA_EXTENSO = palavra('zero|dois|duas|três|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzent[oa]s|mil|metade|dobro|triplo|terços?|dúzias?|dezenas?|centenas?|meia\\s+hora');
function extensoFora(t, fatos) {
  const base = textosDe(fatos).map((f) => ` ${f.toLowerCase().replace(/[^\p{L}0-9]+/gu, ' ')} `);
  const x = comUnidade(t);   // "86 por cento" já virou 86%
  for (const m of x.matchAll(RE_IA_EXTENSO)) {
    const seg = /^[^\p{L}0-9]*([\p{L}0-9]+)/u.exec(x.slice(m.index + m[0].length));
    const par = ` ${m[0]}${seg ? ` ${seg[1]}` : ''} `;
    if (!base.some((b) => b.includes(par))) return true;
  }
  return false;
}
/**
 * Aprova o parágrafo da IA. → { ok, texto, motivo } com motivo '' | vazio | curto | longo | formato | tom | numero (o primeiro que falha).
 * Reprovado = o resumo sai sem parágrafo. NÃO pega afirmação qualitativa errada nem número dos fatos usado no lugar de outro.
 */
export function mtpIaValida(texto, fatos) {
  const nao = (motivo) => ({ ok: false, texto: '', motivo });
  if (typeof texto !== 'string') return nao('vazio');
  let t = texto.replace(/\s+/g, ' ').trim();
  if (/^["“].*["”]$/.test(t) && !/["“”]/.test(t.slice(1, -1))) t = t.slice(1, -1).trim();
  if (!t) return nao('vazio');
  if (t.length < MTP_IA_MIN) return nao('curto');
  if (t.length > MTP_IA_MAX) return nao('longo');
  if (!RE_IA_CHARS.test(t) || RE_IA_LINK.test(t) || RE_IA_LISTA.test(t)) return nao('formato');
  if (t.search(RE_IA_TOM) >= 0 || t.search(RE_IA_ORDEM) >= 0) return nao('tom');
  const pode = mtpIaPermitidos(fatos);
  if (((fatos || {}).semana || {}).quando && t.search(RE_IA_ESTA) >= 0) return nao('tom');
  if (numerosDe(t).some((n) => !pode.has(n)) || extensoFora(t, fatos)) return nao('numero');
  const F = fatos || {}; const Q = F.qualidade || {};
  const notas = new Set([Q.nota, Q.semanaPassada, Q.semanaAnterior, ...((F.tendencia || {}).semanas || []).map((w) => w.nota)].filter(Boolean));
  for (const m of t.matchAll(/(\d+)\s?\/\s?100(?!\d)/g)) if (!notas.has(m[1])) return nao('numero');   // "86/100" com o % da meta no lugar da nota
  return { ok: true, texto: t, motivo: '' };
}

/** A semana inventada do "🧪 Enviar um exemplo" (nunca chama a IA: o parágrafo é fixo e passa em mtpIaValida). */
export const MTP_EXEMPLO = {
  r: { seg: '2026-12-01', ate: '2026-12-05', segundos: 124200, metaSeg: 144000, pct: 86, diasUteis: 5, diasCom: 5, nApont: 12,
    topProj: [{ k: 'ACME', nome: '', seg: 50400, pct: 41 }, { k: 'RDF', nome: '', seg: 32400, pct: 26 }, { k: 'COP', nome: '', seg: 21600, pct: 17 }],
    nota: 71, problemas: [], recs: ['Vincule os tickets aos épicos: é o que permite ver o tempo por frente de trabalho.'] },
  ant: 62,
  marcas: {
    '2026-11-10': { s: 115200, ms: 144000, pct: 80, nota: 55 },
    '2026-11-17': { s: 129600, ms: 144000, pct: 90, nota: 62 },
    '2026-11-24': { s: 144000, ms: 144000, pct: 100, nota: 62 },
  },
  ia: 'Você fechou a semana com 34h30 de 40h (86%), com apontamento nos 5 dias, e 41% do tempo ficou no ACME. A qualidade dos registros subiu 9 pontos, de 62 para 71; vincular os tickets aos épicos é o passo que mais ajuda agora.',
};
