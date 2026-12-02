// 📋 Decisão do gestor sobre o plano da semana — o que o DONO do plano vê no 📥 Inbox e o que o aviso do Teams leva (R074).
// Funções PURAS, sem rede (formato v1):
//   decisao = { chave:"<planoId>|<emISO>", id, semana:"AAAA-MM-DD", status:"aprovado"|"devolvido", em:"<ISO>", por:"Nome" (sem e-mail),
//               comentario:"" (≤800), versao }
//   linha `planav_<accountId>` em jirainsight_config (nunca a `default`): data = { v:1, vistos:{ "<chave>": "<ISO de quando viu>" } }
// Regras: devolvido = pendência (fica até reenviar, ser visto ou 21 dias); aprovado = informativo (7 dias); o "visto" mora no servidor,
// por pessoa. O Teams leva o comentário (até 300 caracteres) e o nome de quem decidiu; o push NUNCA leva o comentário.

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
