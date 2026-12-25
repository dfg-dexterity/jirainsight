// 📋 Decisão do gestor sobre o plano da semana — o que o DONO do plano vê no 📥 Inbox e o que o aviso do Teams leva (R074).
// Funções PURAS, sem rede (formato v1):
//   decisao = { chave:"<planoId>|<emISO>", id, semana:"AAAA-MM-DD", status:"aprovado"|"devolvido", em:"<ISO>", por:"Nome" (sem e-mail),
//               comentario:"" (≤800), versao }
//   linha `planav_<accountId>` em jirainsight_config (nunca a `default`): data = { v:1, vistos:{ "<chave>": "<ISO de quando viu>" } }
// Regras: devolvido = pendência (fica até reenviar, ser visto ou 21 dias); aprovado = informativo (7 dias); o "visto" mora no servidor,
// por pessoa. O Teams leva o comentário (até 300 caracteres) e o nome de quem decidiu; o push NUNCA leva o comentário.
//
// R307 — histórico e resposta (tabela jirainsight_plan_hist, a mesma dos envios e decisões; nada na `cfg`):
//   linha `resposta` = { id: planRespVaga(plano, decisão, n), planejamento_id, versao, acao:'resposta', status_anterior = status_novo = <status do plano>,
//                        executado_por:"Nome <e-mail>", executado_em, comentario:<texto 1–800>, snapshot:{ rid:<uuid v4 do NAVEGADOR> } }
//     O `rid` torna o envio idempotente. A resposta nunca altera o plano e pertence à última decisão anterior a ela.
//   evento (o que as rotas devolvem, nunca a linha crua) = { id, tipo ∈ PLAN_HIST_TIPOS | 'outro', versao, em, por:"Nome" (sem e-mail; '' = dono sem nome),
//                        lado:'gestor'|'dono', texto, de, para[, sintetico:true] } — `sintetico` = decisão sem linha no histórico (o registro falhou), montada da linha do plano
//     (planDecisoesDaLinha), que guarda a última aprovação e a última devolução. As leituras do gestor (planConversaDe, planRespostasRecentes) completam igual.
import crypto from 'node:crypto';

export const PLAN_AVISO = { APROV_DIAS: 7, DEV_DIAS: 21, MAX: 12, COMENT_TEAMS: 300, VISTOS_MAX: 40, VISTOS_DIAS: 60 };

const DIA_MS = 86400000;
export const RE_CHAVE_DECISAO = /^[0-9a-f-]{36}\|\d{4}-\d{2}-\d{2}T[0-9:.+\-Zz]{1,40}$/;

// "Ana Lima <ana@x>" → "Ana Lima"; vazio (ou só e-mail) → "gestor".
export function planNomeDe(s) {
  const t = String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || /^\S+@\S+$/.test(t)) return 'gestor';
  return t.slice(0, 80);
}

const ms = (iso) => { const t = Date.parse(String(iso || '')); return Number.isFinite(t) ? t : NaN; };

// rows = linhas cruas de jirainsight_plan_semana. Só aprovado|devolvido, com `em` do status ATUAL, fora os vistos e os velhos.
export function planDecisoesDe(rows, vistos, agoraMs) {
  const v = vistos && typeof vistos === 'object' ? vistos : {};
  const agora = Number.isFinite(agoraMs) ? agoraMs : Date.now();
  const out = [];
  for (const p of Array.isArray(rows) ? rows : []) {
    if (!p || (p.status !== 'aprovado' && p.status !== 'devolvido')) continue;
    const apr = p.status === 'aprovado';
    const em = String((apr ? p.aprovado_em : p.devolvido_em) || '');
    const t = ms(em);
    if (!em || !Number.isFinite(t)) continue;
    const dias = apr ? PLAN_AVISO.APROV_DIAS : PLAN_AVISO.DEV_DIAS;
    if (agora - t > dias * DIA_MS) continue;
    const chave = `${p.id}|${em}`;
    if (Object.prototype.hasOwnProperty.call(v, chave)) continue;
    out.push({
      chave, id: p.id, semana: String(p.semana_inicio || '').slice(0, 10), status: p.status, em,
      por: planNomeDe(apr ? p.aprovado_por : p.devolvido_por),
      comentario: String(p.comentario_gestor || '').slice(0, 800), versao: p.versao || 1,
    });
  }
  out.sort((a, b) => (a.status === b.status ? ms(b.em) - ms(a.em) : (a.status === 'devolvido' ? -1 : 1)));
  return out.slice(0, PLAN_AVISO.MAX);
}

// União do que já estava visto com as chaves novas: valida o formato, poda por idade (60 dias) e pelo teto (40 mais recentes).
export function planVistosMescla(atual, chaves, agoraISO) {
  const agora = ms(agoraISO); const base = Number.isFinite(agora) ? agora : Date.now();
  const agoraIso = new Date(base).toISOString();
  const todos = {};
  const junta = (k, quando) => {
    if (typeof k !== 'string' || !RE_CHAVE_DECISAO.test(k)) return;
    const t = ms(quando);
    todos[k] = Number.isFinite(t) ? new Date(t).toISOString() : agoraIso;
  };
  if (atual && typeof atual === 'object') Object.keys(atual).forEach((k) => junta(k, atual[k]));
  (Array.isArray(chaves) ? chaves : []).forEach((k) => { if (!todos[k]) junta(k, agoraIso); });
  const lista = Object.keys(todos)
    .filter((k) => base - ms(todos[k]) <= PLAN_AVISO.VISTOS_DIAS * DIA_MS)
    .sort((a, b) => ms(todos[b]) - ms(todos[a]))
    .slice(0, PLAN_AVISO.VISTOS_MAX);
  const out = {}; lista.forEach((k) => { out[k] = todos[k]; });
  return out;
}

const corta = (s, n) => { const t = String(s || '').replace(/\s*\n\s*\n+\s*/g, '\n').trim(); return t.length > n ? `${t.slice(0, n).trimEnd()}…` : t; };

// Mensagem do Teams para o dono do plano. `por` já vem sem e-mail (planNomeDe).
export function planTextoTeams({ ok, dd, por, comentario, url }) {
  const nome = planNomeDe(por);
  const c = corta(comentario, PLAN_AVISO.COMENT_TEAMS);
  const rodape = `\n\n[Abrir o plano](${url})`;
  if (ok) {
    return {
      titulo: '✅ Plano da semana aprovado',
      texto: `Seu plano da semana ${dd} foi aprovado por **${nome}**.${c ? `\n\n**Comentário:** "${c}"` : ''}${rodape}`,
    };
  }
  return {
    titulo: '↩ Plano da semana devolvido',
    texto: `Seu plano da semana ${dd} foi devolvido por **${nome}**.\n\n**Motivo:** "${c}"${rodape}`,
  };
}

// ---- 🕓 Histórico do plano e 💬 resposta ao gestor (R307) ----
export const PLAN_HIST = { PLANOS: 26, EVENTOS: 800, RESP_MAX: 800, RESP_POR_DECISAO: 5, RESP_DIAS: 14, RESP_LISTA: 30, RESP_TEAMS: 300, FOLGA_MS: 2000, AVISA: true };
export const RE_RID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const PLAN_HIST_TIPOS = ['enviado', 'reenviado', 'envio_retirado', 'reaberto', 'aprovado', 'devolvido', 'resposta'];

// Caracteres que não aparecem (largura zero, marcas de direção, BOM): sem tirá-los, um texto "vazio" passaria por resposta.
// O U+200D só fica quando junta dois emojis (👨‍💻): fora disso também é invisível.
const RE_INVISIVEL = /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})/gu;
// Texto da resposta: quebras normalizadas, sem caracteres de controle nem invisíveis, no máximo uma linha em branco seguida. NÃO corta (a rota recusa acima do teto).
export function planRespTexto(s) {
  return String(s == null ? '' : s).replace(RE_INVISIVEL, '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// Nome do DONO do plano: como planNomeDe, mas sem nome (conta que só tem e-mail) vira '' — "gestor" seria a pessoa errada.
export function planNomeDono(s) {
  const t = String(s == null ? '' : s).replace(/<[^>]*>/g, ' ').trim();
  return !t || /^\S+@\S+$/.test(t) ? '' : planNomeDe(t);
}
// Id da linha da N-ésima resposta (0..4) a UMA decisão: determinístico, no formato uuid v4. A chave primária da tabela é o que impede duas respostas
// ao mesmo tempo de passarem do teto (e o mesmo envio de entrar duas vezes): só um INSERT ganha a vaga, o outro recebe 409 e confere de novo.
export function planRespVaga(planoId, em, n) {
  const h = crypto.createHash('sha256').update(`plan-resp|${planoId}|${ms(em)}|${n}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) & 3]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
// "Gil Gestor <gil@x.com>" → { nome:'Gil Gestor', email:'gil@x.com' } (o e-mail só para achar o destinatário do aviso; nunca sai numa resposta).
export function planQuemDe(s) {
  const t = String(s == null ? '' : s); const m = /<([^<>\s]+@[^<>\s]+)>/.exec(t);
  return { nome: planNomeDe(t), email: m ? m[1].toLowerCase() : '' };
}
// A decisão ATUAL de uma linha de jirainsight_plan_semana, com a MESMA chave de planDecisoesDe.
export function planDecisaoAtual(p) {
  if (!p || (p.status !== 'aprovado' && p.status !== 'devolvido')) return null;
  const apr = p.status === 'aprovado'; const em = String((apr ? p.aprovado_em : p.devolvido_em) || '');
  if (!em || !Number.isFinite(ms(em))) return null;
  return { chave: `${p.id}|${em}`, status: p.status, em, por: planNomeDe(apr ? p.aprovado_por : p.devolvido_por), comentario: String(p.comentario_gestor || '').slice(0, 800) };
}
// As decisões guardadas na PRÓPRIA linha do plano (a última aprovação e a última devolução), no formato das linhas do histórico: é o que resta quando o
// registro falhou (`hist:false`). `comentario_gestor` é da mais nova das duas; o da outra não está mais em lugar nenhum (fica vazio).
export function planDecisoesDaLinha(p) {
  if (!p || !p.id) return [];
  const l = [['aprovado', p.aprovado_em, p.aprovado_por], ['devolvido', p.devolvido_em, p.devolvido_por]].filter(([, em]) => Number.isFinite(ms(em))).sort((a, b) => ms(a[1]) - ms(b[1]));
  // A versão: sair de "aprovado" (reabrir) soma 1, então uma aprovação que não é mais a situação atual é da versão anterior — e a devolução antes dela também.
  const v = Number(p.versao) || 1; const vApr = p.status === 'aprovado' ? v : Math.max(1, v - 1);
  return l.map(([acao, em, por], i) => ({ id: '', planejamento_id: p.id, versao: acao === 'aprovado' || (l[i + 1] || [])[0] === 'aprovado' ? vApr : v, acao, status_anterior: 'enviado', status_novo: acao,
    executado_por: por || '', executado_em: String(em), comentario: i === l.length - 1 ? String(p.comentario_gestor || '') : '' }));
}
// As que faltam em `rows` (linhas do histórico daquele plano).
function decisoesQueFaltam(p, rows) {
  return planDecisoesDaLinha(p).filter((d) => !rows.some((h) => h && h.acao === d.acao && Math.abs(ms(h.executado_em) - ms(d.executado_em)) <= PLAN_HIST.FOLGA_MS));
}
export function planEventoDe(h) {
  const tipo = PLAN_HIST_TIPOS.includes(h && h.acao) ? h.acao : 'outro';
  const gestor = tipo === 'aprovado' || tipo === 'devolvido';
  return { id: String((h && h.id) || ''), tipo, versao: Number(h && h.versao) || 1, em: String((h && h.executado_em) || ''), por: (gestor ? planNomeDe : planNomeDono)(h && h.executado_por),
    lado: gestor ? 'gestor' : 'dono', texto: String((h && h.comentario) || '').slice(0, 800),
    de: String((h && h.status_anterior) || ''), para: String((h && h.status_novo) || '') };
}
// planos = linhas de jirainsight_plan_semana; hist = linhas de jirainsight_plan_hist (qualquer ordem). Semanas da mais nova para a mais antiga; eventos em ordem de tempo.
export function planHistoricoDe(planos, hist, { meu } = {}) {
  const porPlano = {};
  (Array.isArray(hist) ? hist : []).forEach((h) => { if (h && h.planejamento_id) (porPlano[h.planejamento_id] = porPlano[h.planejamento_id] || []).push(h); });
  const asc = (a, b) => ms(a.em) - ms(b.em);
  return (Array.isArray(planos) ? planos : []).filter((p) => p && p.id).map((p) => {
    const linhas = porPlano[p.id] || [];
    const eventos = [...linhas.map(planEventoDe), ...decisoesQueFaltam(p, linhas).map((d) => ({ ...planEventoDe(d), sintetico: true }))].filter((e) => Number.isFinite(ms(e.em))).sort(asc);
    const decisao = planDecisaoAtual(p);
    const nResp = decisao ? eventos.filter((e) => e.tipo === 'resposta' && ms(e.em) >= ms(decisao.em) - PLAN_HIST.FOLGA_MS).length : 0;
    return { id: p.id, semana: String(p.semana_inicio || '').slice(0, 10), status: p.status, versao: Number(p.versao) || 1, total: Number(p.total_planejado) || 0,
      eventos, decisao, respostas: nResp, podeResponder: !!(meu && decisao && nResp < PLAN_HIST.RESP_POR_DECISAO) };
  }).sort((a, b) => (a.semana < b.semana ? 1 : a.semana > b.semana ? -1 : 0));
}
// decisoes = saída de planDecisoesDe; respRows = linhas `resposta` dos planos delas.
export function planDecisoesComRespostas(decisoes, respRows) {
  const porPlano = {};
  (Array.isArray(respRows) ? respRows : []).forEach((h) => { if (h && h.planejamento_id) (porPlano[h.planejamento_id] = porPlano[h.planejamento_id] || []).push(h); });
  return (Array.isArray(decisoes) ? decisoes : []).map((d) => {
    const t0 = ms(d.em);
    const rs = (porPlano[d.id] || []).filter((h) => ms(h.executado_em) >= t0 - PLAN_HIST.FOLGA_MS).sort((a, b) => ms(a.executado_em) - ms(b.executado_em));
    const ult = rs[rs.length - 1];
    return { ...d, respostas: rs.length, ultimaResposta: ult ? { em: String(ult.executado_em), texto: String(ult.comentario || '').slice(0, 200) } : null };
  });
}
// rows = linhas aprovado|devolvido|resposta de UM plano (`p` = a linha dele, para a decisão que não chegou ao histórico): a última decisão e o que foi respondido depois dela.
export function planConversaDe(rows, p) {
  const lidas = Array.isArray(rows) ? rows : [];
  const l = [...lidas, ...decisoesQueFaltam(p, lidas)].filter((h) => h && Number.isFinite(ms(h.executado_em))).sort((a, b) => ms(a.executado_em) - ms(b.executado_em));
  let iDec = -1; l.forEach((h, i) => { if (h.acao === 'aprovado' || h.acao === 'devolvido') iDec = i; });
  if (iDec < 0) return { decisao: null, respostas: [] };
  const d = l[iDec];
  return { decisao: { status: d.acao, em: String(d.executado_em), por: planNomeDe(d.executado_por), comentario: String(d.comentario || '').slice(0, 800), versao: Number(d.versao) || 1 },
    respostas: l.slice(iDec + 1).filter((h) => h.acao === 'resposta').map((h) => ({ em: String(h.executado_em), por: planNomeDono(h.executado_por), texto: String(h.comentario || '').slice(0, 800) })) };
}
// Respostas recentes para o gestor. `minha` = a decisão respondida foi de `meuEmail`; `vista` = a chave está em `vistos` (T4).
export function planRespostasRecentes(respRows, planos, decRows, { meuEmail, vistos, agoraMs } = {}) {
  const agora = Number.isFinite(agoraMs) ? agoraMs : Date.now(); const v = vistos && typeof vistos === 'object' ? vistos : {};
  const eu = String(meuEmail || '').trim().toLowerCase();
  const pl = {}; (Array.isArray(planos) ? planos : []).forEach((p) => { if (p && p.id) pl[p.id] = p; });
  const decs = {};
  (Array.isArray(decRows) ? decRows : []).forEach((h) => { if (h && h.planejamento_id && (h.acao === 'aprovado' || h.acao === 'devolvido')) (decs[h.planejamento_id] = decs[h.planejamento_id] || []).push(h); });
  Object.values(pl).forEach((p) => { decs[p.id] = [...(decs[p.id] || []), ...decisoesQueFaltam(p, decs[p.id] || [])]; });   // decisão cujo registro falhou: vem da linha do plano
  Object.values(decs).forEach((l) => l.sort((a, b) => ms(a.executado_em) - ms(b.executado_em)));
  const out = [];
  for (const h of Array.isArray(respRows) ? respRows : []) {
    const p = h && pl[h.planejamento_id]; const t = ms(h && h.executado_em);
    if (!p || !Number.isFinite(t) || agora - t > PLAN_HIST.RESP_DIAS * DIA_MS) continue;
    const dec = (decs[p.id] || []).filter((d) => ms(d.executado_em) <= t + PLAN_HIST.FOLGA_MS).pop() || null;
    const quem = dec ? planQuemDe(dec.executado_por) : { nome: 'gestor', email: '' };
    const chave = `${p.id}|${h.executado_em}`;
    out.push({ chave, id: p.id, accountId: String(p.account_id || ''), nome: planNomeDono(p.usuario_nome), semana: String(p.semana_inicio || '').slice(0, 10), statusPlano: String(p.status || ''),
      versao: Number(h.versao) || 1, em: String(h.executado_em), texto: String(h.comentario || '').slice(0, 800),
      decisao: dec ? { status: dec.acao, em: String(dec.executado_em), por: quem.nome } : null,
      minha: !!(eu && quem.email === eu), vista: Object.prototype.hasOwnProperty.call(v, chave) });
  }
  out.sort((a, b) => ms(b.em) - ms(a.em));
  return out.slice(0, PLAN_HIST.RESP_LISTA);
}
// Texto de fora na mensagem do Teams: link em markdown vira só o rótulo; o que sobrar ("](" de link dentro de link, "][" e "]:" de link por referência) é
// desmontado; "<" e ">" viram ‹ › (nem HTML nem <https://…>).
const semLink = (s) => String(s || '').replace(/</g, '‹').replace(/>/g, '›').replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1').replace(/\](?=[([:])/g, '] ');
// Mensagem do Teams para o gestor que decidiu. `de` pode vir com e-mail: planNomeDe tira.
export function planTextoResposta({ de, dd, status, texto, url }) {
  const nome = semLink(planNomeDono(de)) || 'A pessoa'; const sobre = status === 'aprovado' ? 'à aprovação' : 'à devolução';
  return { titulo: '💬 Resposta sobre um plano da semana',
    texto: `**${nome}** respondeu ${sobre} do plano da semana ${dd}:\n\n"${corta(semLink(texto), PLAN_HIST.RESP_TEAMS)}"\n\n[Abrir as aprovações](${url})` };
}
