// ⏰ LEMBRETES INDIVIDUAIS por mensagem direta do Teams + Web Push (R210, 2026-12-06): "você ainda não planejou o dia" (T3) e, depois, o resumo
// semanal do ⏳ Meu tempo (R103, T4). Esta lib é a PEÇA COMUM: a tabela de tipos, as preferências por pessoa, o dedupe e a rodada de envio.
// Lembrete novo (fim do dia, fechar a semana, bom-dia…) = uma linha em LEMB_TIPOS + uma fase no api/teams.js.
//
// FORMATO v1
//   TIME (na cfg, chave de PAPEL em CHAVES_PAPEL do api/config.js — só gestor/admin mudam; o LEITOR `lembCfg` NÃO cria nada):
//     cfg.lembretes = { plano:{ativo:bool, hora:'HH:MM'}, resumo:{ativo:bool, hora:'HH:MM'}, por, em }        ausente = tudo DESLIGADO
//   PESSOA (linha `lemb_<accountId>` em jirainsight_config — NUNCA na cfg; só a própria pessoa grava, pela rota ?lemb=1):
//     { v:1, plano:{ on:bool, hora:'HH:MM'|'' }, resumo:{ on:bool }, em }            ausente = on:true e a hora do time
//   ESTADO DO DIA (linha `lbdia_<AAAA-MM-DD>` — só o servidor grava; 60 linhas, poda das mais antigas):
//     { v:1, dia, plano:{ [accountId]:{ em, n, ok:true|false|null } },
//       resumo?:{ sem:'<segunda>', p:{ [accountId]:{ em, n, ok, h?, nota? } } } }
//       n = quantas vezes ESTE pedido reivindicou o envio · ok:null = reivindicado e ainda sem resultado · ok:false = falhou (tenta de novo enquanto n < 2)
// REGRA DE OURO: a marca vem ANTES do envio (como a trava das reuniões). Dois tiques ao mesmo tempo (cron + disparo manual) disputam a mesma linha
// por escrita condicional ao `updated_at`; quem perde sai com a lista vazia. O pior caso é um lembrete PERDIDO (a função morreu entre marcar e enviar),
// nunca um lembrete em dobro.
//
// Rotas (api/config.js › lembRota, sem função nova): GET ?lemb=1 · POST ?lemb=1 {acao:'prefs', prefs} · POST {acao:'testar', qual}. O miolo mora em `lembAtende`.
// Cron (api/teams.js › faseLembretes) e manual (?tipo=lembretes&qual=plano|resumo[&dry=1][&confirmar=1]) chamam `lembPlanoRoda`.
// Só CONTAGENS na resposta (nenhum nome). Texto de push: sem link, e-mail nem R$.
import { discPublico, discPlanoPessoa, discEhUtil, leLinhasDia } from './disciplina.js';
import { foraVigencia, segundaDe, diaFotoSemana, uteisSemana } from './semanal.js';
import { addDias } from './rentab.js';
import { mtpResumoSemana, mtpResumoMsg } from './meuTempo.js';
import { jiraUsuariosAtivos, worklogsEnriquecidos } from './util.js';
import { notificaPessoas } from './notifica.js';
import { pushConfigurado } from './push.js';

export const LEMB_DEPS = {
  usuarios: (...a) => jiraUsuariosAtivos(...a),
  linhasDia: (...a) => leLinhasDia(...a),
  notifica: (...a) => notificaPessoas(...a),
  tempo: (...a) => worklogsEnriquecidos(...a),
  canais: () => ({ teams: !!process.env.TEAMS_DM_WEBHOOK_URL, push: pushConfigurado() }),
  fetch: (...a) => globalThis.fetch(...a),
};
const TABELA = 'jirainsight_config';

const horasDe = (ini, fim) => { const out = []; for (let m = ini; m <= fim; m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return out; };
/** A tabela ÚNICA dos lembretes. `horaPessoa` = a pessoa pode mudar a própria hora; `horas` = as opções (do time e da pessoa). */
export const LEMB_TIPOS = {
  plano: { rot: '🌅 Planejar o dia', horaPadrao: '09:30', horas: horasDe(7 * 60, 12 * 60), horaPessoa: true, push: 'lembretes' },
  resumo: { rot: '⏳ Resumo da semana', horaPadrao: '16:30', horas: horasDe(14 * 60, 18 * 60), horaPessoa: false, push: 'lembretes' },
};
export const LEMB_JANELA_MIN = 150;        // o lembrete só sai até 2h30 depois da hora da pessoa
export const LEMB_TENTATIVAS = 2;          // 1ª tentativa + 1 repetição quando o Teams falha
export const LEMB_ORCAMENTO_MS = 20000;    // o tique já gastou mais que isto: fica para o próximo
export const LEMB_DIAS_MAX = 60;           // linhas lbdia_ guardadas
const RE_HORA = /^\d{2}:\d{2}$/;
const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const RE_ACC = /^[A-Za-z0-9:_.-]{1,80}$/;
const RE_PREF = /^lemb_([A-Za-z0-9:_.-]{1,80})$/;
const RE_LBDIA = /^lbdia_(\d{4}-\d{2}-\d{2})$/;
export const lembRowId = (dia) => `lbdia_${dia}`;
export const lembPrefsId = (a) => `lemb_${a}`;
export const lembIdValida = (a) => RE_ACC.test(String(a || ''));
const minutos = (hhmm) => { const m = RE_HORA.exec(String(hhmm || '')); return m ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) : NaN; };
const emMs = (s) => { const t = Date.parse(String(s || '')); return Number.isFinite(t) ? t : 0; };
const objeto = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

// ------------------------------------------------------------------------------------------------ puras
/** O que a tela precisa saber da tabela (sem funções). */
export function lembTiposPublico() {
  const out = {};
  Object.keys(LEMB_TIPOS).forEach((k) => { const t = LEMB_TIPOS[k]; out[k] = { rot: t.rot, horaPadrao: t.horaPadrao, horas: [...t.horas], horaPessoa: !!t.horaPessoa }; });
  return out;
}

/** Normaliza cfg.lembretes (LEITOR: nunca cria a chave). Tudo desligado quando ausente; hora fora da lista volta ao padrão do tipo. */
export function lembCfg(cfg) {
  const L = objeto(cfg && cfg.lembretes);
  const out = { por: String(L.por || ''), em: String(L.em || '') };
  Object.keys(LEMB_TIPOS).forEach((k) => {
    const x = objeto(L[k]); const t = LEMB_TIPOS[k];
    out[k] = { ativo: x.ativo === true, hora: t.horas.includes(x.hora) ? x.hora : t.horaPadrao };
  });
  return out;
}

/** Normaliza as preferências da pessoa (ausente = ligado e na hora do time). */
export function lembPrefsLimpa(p) {
  const src = objeto(p);
  const out = { v: 1 };
  Object.keys(LEMB_TIPOS).forEach((k) => {
    const x = objeto(src[k]); const t = LEMB_TIPOS[k];
    const o = { on: x.on !== false };
    if (t.horaPessoa) o.hora = t.horas.includes(x.hora) ? x.hora : '';
    out[k] = o;
  });
  out.em = String(src.em || '');
  return out;
}

/** Confere o corpo de um `prefs` ANTES de gravar → '' (ok) ou a mensagem do 400. Chave de tipo desconhecida é ignorada. */
export function lembPrefsErro(prefs) {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return 'Envie {prefs:{plano:{on,hora},resumo:{on}}}.';
  for (const k of Object.keys(LEMB_TIPOS)) {
    if (prefs[k] === undefined) continue;
    const x = prefs[k]; const t = LEMB_TIPOS[k];
    if (!x || typeof x !== 'object' || Array.isArray(x)) return `prefs.${k} precisa ser um objeto.`;
    if (x.on !== undefined && typeof x.on !== 'boolean') return `prefs.${k}.on precisa ser verdadeiro ou falso.`;
    if (x.hora !== undefined) {
      if (!t.horaPessoa) return `O lembrete "${k}" não tem hora própria — vale a hora do time.`;
      if (x.hora !== '' && !t.horas.includes(x.hora)) return `Hora inválida para "${k}" — use uma entre ${t.horas[0]} e ${t.horas[t.horas.length - 1]}, de 30 em 30 minutos (ou vazio para a hora do time).`;
    }
  }
  return '';
}
/** Junta o patch às preferências atuais, tipo a tipo (campo a campo). PURA. */
export function lembPrefsMescla(atual, patch) {
  const a = lembPrefsLimpa(atual); const p = objeto(patch);
  const m = { v: 1 };
  Object.keys(LEMB_TIPOS).forEach((k) => { m[k] = { ...a[k], ...(objeto(p[k])) }; });
  return lembPrefsLimpa(m);
}

/** A hora do lembrete `tipo` para a pessoa: a dela (se o tipo deixa), senão a do time, senão o padrão do tipo. `cfgL` = lembCfg(cfg). */
export function lembHoraDe(prefs, cfgL, tipo) {
  const t = LEMB_TIPOS[tipo]; if (!t) return '';
  const p = objeto(objeto(prefs)[tipo]);
  if (t.horaPessoa && t.horas.includes(p.hora)) return p.hora;
  const c = objeto(objeto(cfgL)[tipo]);
  return t.horas.includes(c.hora) ? c.hora : t.horaPadrao;
}

/** A pessoa está fora da vigência (cfg.vigencias[a] = {ini,fim}) no dia? */
export function lembForaVigencia(cfg, a, dia) { return foraVigencia(a, dia, cfg); }

/** Dá para marcar de novo? Sem marca, ou marca que FALHOU e ainda tem tentativa. */
const marcavel = (m) => !m || (m.ok === false && (Number(m.n) || 0) < LEMB_TENTATIVAS);

/**
 * Quem recebe o lembrete de planejar o dia AGORA. Tudo exigido: dia útil; o time ligou; pessoa no público do dia (ativa, sem ocultar, sem ausência, meta > 0)
 * e dentro da vigência; ela não desligou; hora própria (ou a do time) ≤ agora < hora + 150 min; ainda não planejou (`discPlanoPessoa`); sem marca do dia
 * (ou marca que falhou e n < 2). → [{ accountId, nome, email, usou }] (`usou` = já tem item na lista de hoje, mas não concluiu o 🌅 Planejar).
 */
export function lembPlanoAlvos({ cfg, pessoas, linhasDia, prefs, estadoDia, hoje, agora }) {
  const L = lembCfg(cfg);
  if (!L.plano.ativo || !discEhUtil(hoje, cfg)) return [];
  const ag = minutos(agora); if (!Number.isFinite(ag)) return [];
  const marcas = objeto(objeto(estadoDia).plano);
  return discPublico(cfg, pessoas, hoje).filter((p) => {
    if (lembForaVigencia(cfg, p.a, hoje)) return false;
    const pf = lembPrefsLimpa(objeto(prefs)[p.a]);
    if (pf.plano.on === false) return false;
    const h = minutos(lembHoraDe(pf, L, 'plano'));
    if (!(h <= ag && ag < h + LEMB_JANELA_MIN)) return false;
    if (discPlanoPessoa(objeto(linhasDia)[p.a], hoje).plan === 1) return false;
    return marcavel(marcas[p.a]);
  }).map((p) => ({
    accountId: p.a, nome: p.nome, email: String(((pessoas || {})[p.a] || {}).email || '').toLowerCase(),
    usou: discPlanoPessoa(objeto(linhasDia)[p.a], hoje).usou === 1,
  }));
}

const primeiroNome = (n) => String(n || '').replace(/@.*$/, '').replace(/[*_\[\]`<>]/g, '').trim().split(/\s+/)[0] || '';
const semBarra = (u) => String(u || 'https://jirainsight.vercel.app').replace(/\/+$/, '');
/** A mensagem do lembrete de planejar. Push sem link, e-mail nem R$ (tela bloqueada). → { teams:{titulo,texto}, push:{titulo,corpo,url,tag} } */
export function lembPlanoMsg(p, painel, dia) {
  const nome = primeiroNome(p && p.nome);
  const corpo = (p && p.usou)
    ? 'Você começou a lista de hoje, mas ainda não concluiu o 🌅 Planejar o dia. Leva 2 minutos: escolha o que vai fazer e o foco do dia.'
    : 'Você ainda não planejou o dia de hoje no 📆 Hoje. Leva 2 minutos: escolha o que vai fazer e o foco do dia.';
  return {
    teams: {
      titulo: '🌅 Planeje o seu dia',
      texto: `Bom dia${nome ? `, ${nome}` : ''}! ${corpo}\n\n[Planejar agora](${semBarra(painel)}/?v=hoje)\n\n_Para mudar o horário ou desligar: ⚙️ Central de configurações › ⏰ Meus lembretes._`,
    },
    push: { titulo: '🌅 Planeje o seu dia', corpo: (p && p.usou) ? 'Você ainda não concluiu o planejamento de hoje.' : 'Você ainda não planejou o dia de hoje.', url: '/?v=hoje', tag: `lemb-plano-${dia || 'hoje'}` },
  };
}
/** Quem faz o exemplo de cada tipo (o "testar" da tela). O resumo semanal (R103) se registra aqui: LEMB_MSGS.resumo = (p, painel) → { teams, push }. */
export const LEMB_MSGS = {
  plano: (p, painel) => lembPlanoMsg({ nome: p && p.nome, usou: false }, painel, 'teste'),
  // Exemplo do resumo semanal (o "testar" da tela): uma semana inventada, só para a pessoa ver o formato.
  resumo: (p, painel) => mtpResumoMsg({ seg: '2026-12-01', ate: '2026-12-05', segundos: 124200, metaSeg: 144000, pct: 86, diasUteis: 5, diasCom: 5, nApont: 12,
    topProj: [{ k: 'ACME', nome: '', seg: 50400, pct: 41 }, { k: 'RDF', nome: '', seg: 32400, pct: 26 }, { k: 'COP', nome: '', seg: 21600, pct: 17 }],
    nota: 71, problemas: [], recs: ['Vincule os tickets aos épicos: é o que permite ver o tempo por frente de trabalho.'] }, p && p.nome, painel, 62),
};

// ------------------------------------------------------------------------------------------------ rede
async function sbf(ctx, caminho, opts) {
  return LEMB_DEPS.fetch(`${ctx.base}/rest/v1/${caminho}`, { ...(opts || {}), headers: { 'Content-Type': 'application/json', ...ctx.headers, ...((opts || {}).headers || {}) } });
}
async function rowsDe(r, onde) {
  if (!r.ok) throw new Error(`Supabase ${r.status} (${onde})`);
  const rows = await r.json();
  return Array.isArray(rows) ? rows : [];
}
const enc = encodeURIComponent;

/** Todas as preferências por pessoa: { accountId: prefsLimpa }. Pessoa sem linha não aparece (= padrão). Lança se o banco falha. */
export async function lembLePrefs(ctx) {
  const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=like.lemb_*&select=id,data&limit=1000`), 'ler preferências dos lembretes');
  const out = {};
  rows.forEach((r) => { const m = RE_PREF.exec(String((r && r.id) || '')); if (m) out[m[1]] = lembPrefsLimpa(r.data); });
  return out;
}
/** As preferências de UMA pessoa (padrão se não há linha). */
export async function lembLePrefsDe(ctx, a) {
  const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(lembPrefsId(a))}&select=data`), 'ler as preferências');
  return lembPrefsLimpa(rows[0] && rows[0].data);
}

const CONFLITO = Symbol('conflito');
async function escreve(ctx, id, atual, data) {
  const agora = new Date(Math.max(Date.now(), emMs(atual && atual.updated_at) + 1)).toISOString();
  let escrito;
  if (atual) {
    const filtro = atual.updated_at ? `&updated_at=eq.${enc(atual.updated_at)}` : '&updated_at=is.null';
    escrito = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(id)}${filtro}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ data, updated_at: agora }) }), 'gravar');
  } else {
    escrito = await rowsDe(await sbf(ctx, `${TABELA}?on_conflict=id`, { method: 'POST', headers: { Prefer: 'return=representation,resolution=ignore-duplicates' }, body: JSON.stringify([{ id, data, updated_at: agora }]) }), 'criar');
  }
  return escrito[0] ? true : CONFLITO;
}

/** Grava as preferências da PRÓPRIA pessoa (patch campo a campo sobre o que já está lá; escrita condicional, 3 tentativas). → prefs gravadas. Lança em erro do banco/conflito. */
export async function lembGravaPrefs(ctx, a, patch) {
  if (!lembIdValida(a)) throw new Error('accountId inválido.');
  const id = lembPrefsId(a);
  for (let t = 0; t < 3; t += 1) {
    const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(id)}&select=id,data,updated_at`), 'ler as preferências');
    const atual = rows[0] || null;
    const novo = { ...lembPrefsMescla(atual && atual.data, patch), em: new Date().toISOString() };
    if ((await escreve(ctx, id, atual, novo)) === true) return novo;
  }
  throw new Error('Não consegui gravar as preferências (conflito repetido).');
}

const diaVazio = (dia) => ({ v: 1, dia, plano: {} });
function clonaDia(data, dia) {
  const d = objeto(data);
  const out = { v: 1, dia, plano: { ...objeto(d.plano) } };
  if (d.resumo && typeof d.resumo === 'object') out.resumo = { sem: String(d.resumo.sem || ''), p: { ...objeto(d.resumo.p) } };
  return out;
}
/** O mapa de marcas de `tipo` dentro do estado do dia (cria/zera o do resumo quando a semana é outra). */
function marcasDe(d, tipo, sem) {
  if (tipo === 'plano') return d.plano;
  if (!d.resumo || d.resumo.sem !== sem) d.resumo = { sem, p: {} };
  return d.resumo.p;
}

/** O estado do dia `dia` (`lbdia_<dia>`) ou null. Lança se o banco falha (quem chama decide: o cartão do ranking ignora). */
export async function lembLeDia(ctx, dia) {
  const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(lembRowId(dia))}&select=data`), 'ler os lembretes do dia');
  const d = rows[0] && rows[0].data;
  return d && typeof d === 'object' ? d : null;
}

/**
 * REIVINDICA o envio: grava a marca {em, n+1, ok:null} de cada pessoa que AINDA pode receber e devolve SÓ os accountIds que ESTE pedido marcou.
 * Relê a linha e confere as regras de novo a cada tentativa (INSERT ignore-duplicates ou PATCH condicional ao `updated_at`; até 3): quem outro pedido
 * marcou no meio fica de fora. `extra` (só no resumo) = { sem:'<segunda>', dados:{ [accountId]:{h, nota} } }. Lança se o banco falha; conflito
 * repetido devolve [] (na dúvida, não envia).
 */
export async function lembReivindica(ctx, dia, tipo, accs, extra) {
  const lista = [...new Set((Array.isArray(accs) ? accs : []).map(String).filter(lembIdValida))];
  if (!lista.length || !LEMB_TIPOS[tipo]) return [];
  const ex = objeto(extra); const id = lembRowId(dia);
  for (let t = 0; t < 3; t += 1) {
    const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(id)}&select=id,data,updated_at`), 'ler os lembretes do dia');
    const atual = rows[0] || null;
    const d = atual ? clonaDia(atual.data, dia) : diaVazio(dia);
    const marcas = marcasDe(d, tipo, ex.sem);
    const prev = objeto(ex.previas);   // resumo: a marca da MESMA semana gravada noutro dia (a sexta) — o limite de tentativas vale para a semana inteira
    const base = (a) => marcas[a] || prev[a];
    const aceitos = lista.filter((a) => marcavel(base(a)));
    if (!aceitos.length) return [];
    const em = new Date().toISOString();
    aceitos.forEach((a) => { marcas[a] = { em, n: (Number((base(a) || {}).n) || 0) + 1, ok: null, ...objeto(objeto(ex.dados)[a]) }; });
    if ((await escreve(ctx, id, atual, d)) === true) return aceitos;
  }
  return [];
}

/** Grava o resultado (ok:true|false) de quem foi reivindicado. `resultados` = { accountId: boolean }; `opc.sem` só no resumo. → true se gravou. Nunca lança. */
export async function lembConfirma(ctx, dia, tipo, resultados, opc) {
  try {
    const id = lembRowId(dia);
    for (let t = 0; t < 3; t += 1) {
      const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(id)}&select=id,data,updated_at`), 'ler os lembretes do dia');
      const atual = rows[0]; if (!atual) return false;
      const d = clonaDia(atual.data, dia);
      const marcas = marcasDe(d, tipo, objeto(opc).sem);
      Object.keys(objeto(resultados)).forEach((a) => { if (marcas[a]) marcas[a] = { ...marcas[a], ok: resultados[a] === true }; });
      if ((await escreve(ctx, id, atual, d)) === true) return true;
    }
  } catch (e) { /* a marca fica com ok:null — o pior caso é um lembrete que não repete */ }
  return false;
}

let _podaDia = '';
/** Mantém só as LEMB_DIAS_MAX linhas lbdia_ mais novas. 1× por dia por instância; nunca lança. */
export async function lembPoda(ctx, hoje) {
  if (_podaDia === hoje) return { apagadas: 0, pulou: true };
  _podaDia = hoje;
  try {
    const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=like.lbdia_*&select=id&order=id.asc&limit=2000`), 'listar lembretes');
    const ids = rows.map((r) => String((r && r.id) || '')).filter((x) => RE_LBDIA.test(x)).sort();
    const velhas = ids.slice(0, Math.max(0, ids.length - LEMB_DIAS_MAX));
    if (!velhas.length) return { apagadas: 0 };
    const r = await sbf(ctx, `${TABELA}?id=in.(${velhas.map(enc).join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    return { apagadas: r.ok ? velhas.length : 0 };
  } catch (e) { return { apagadas: 0, erro: true }; }
}
export const lembPodaReinicia = () => { _podaDia = ''; };

/**
 * A rodada do lembrete de planejar o dia. → só CONTAGENS { feito, alvos, enviados, falhas, semCanal?, motivo?, erro?, previa? } — nenhum nome.
 *   cfg (a config compartilhada) · hoje 'AAAA-MM-DD' · agora 'HH:MM' (SP) · sb {base, headers} · dry (não marca nem envia; `previa` = a mensagem de exemplo)
 *   t0 (início do tique, para o orçamento) · painel (https://host)
 * Nunca lança.
 */
export async function lembPlanoRoda({ cfg, hoje, agora, sb, dry = false, t0 = Date.now(), painel } = {}) {
  try {
    const L = lembCfg(cfg);
    if (!L.plano.ativo) return { feito: false, motivo: 'desligado para o time (⚙️ Central › ⏰ Lembretes do time)' };
    if (!discEhUtil(hoje, cfg)) return { feito: false, motivo: `${hoje} não é dia útil` };
    if (!sb || !sb.base) return { feito: false, motivo: 'Supabase não configurado (as marcas do dia moram nele)' };
    if (Date.now() - t0 > LEMB_ORCAMENTO_MS) return { feito: false, motivo: 'adiado para o próximo tique (orçamento de tempo)' };
    const [pessoas, linhasDia, prefs, estadoDia] = await Promise.all([
      LEMB_DEPS.usuarios(), LEMB_DEPS.linhasDia(hoje, sb), lembLePrefs(sb), lembLeDia(sb, hoje),
    ]);
    const alvos = lembPlanoAlvos({ cfg, pessoas, linhasDia, prefs, estadoDia, hoje, agora });
    if (dry) return { feito: true, dry: true, alvos: alvos.length, enviados: 0, falhas: 0, previa: lembPlanoMsg({ nome: 'Pessoa Exemplo', usou: false }, painel, hoje).teams };
    if (!alvos.length) return { feito: true, alvos: 0, enviados: 0, falhas: 0 };
    const canais = LEMB_DEPS.canais();
    if (!canais.teams && !canais.push) return { feito: false, semCanal: true, alvos: alvos.length, enviados: 0, falhas: 0, motivo: 'nenhum canal configurado (TEAMS_DM_WEBHOOK_URL e VAPID) — ninguém foi marcado' };
    const aceitosIds = new Set(await lembReivindica(sb, hoje, 'plano', alvos.map((a) => a.accountId)));
    const aceitos = alvos.filter((a) => aceitosIds.has(a.accountId));
    if (!aceitos.length) return { feito: true, alvos: alvos.length, enviados: 0, falhas: 0, jaMarcados: alvos.length };
    const msgs = new Map(aceitos.map((p) => [p.accountId, lembPlanoMsg(p, painel, hoje)]));
    let r;
    try { r = await LEMB_DEPS.notifica(aceitos.map((p) => ({ ...p })), (p) => msgs.get(p.accountId).teams, { tipo: 'lembretes', push: (p) => msgs.get(p.accountId).push, sb }); }
    catch (e) { r = { teams: { falhasIds: aceitos.map((p) => p.accountId) }, push: null }; }
    const t = r ? r.teams : null;
    const falhou = new Set((t && t.falhasIds) || []);
    const resultados = {};
    aceitos.forEach((p) => { resultados[p.accountId] = lembEntregue(p, t, r && r.push, canais, falhou); });
    await lembConfirma(sb, hoje, 'plano', resultados);
    await lembPoda(sb, hoje);
    const enviados = Object.values(resultados).filter(Boolean).length;
    return { feito: true, alvos: alvos.length, enviados, falhas: aceitos.length - enviados, ...(aceitos.length < alvos.length ? { jaMarcados: alvos.length - aceitos.length } : {}) };
  } catch (e) {
    return { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) };
  }
}

/** Entregue = o Teams chegou à pessoa OU o push chegou a pelo menos uma inscrição dela. Push sem a lista `okIds` (resposta antiga) = o palpite de sempre: canal ligado. */
function lembEntregue(p, t, push, canais, falhou) {
  const teams = t !== null && t !== undefined && !falhou.has(p.accountId) && RE_EMAIL.test(p.email || '');
  const real = !!push && typeof push === 'object' && (Array.isArray(push.okIds) || 'semInscricao' in push);   // a resposta do pushEnviaPara (sem okIds = ninguém recebeu)
  const pushOk = real ? (push.okIds || []).includes(p.accountId) : ((t === null || t === undefined) ? !!canais.push : false);
  return !!(teams || pushOk);
}

// ------------------------------------------------------------------------------------------------ resumo semanal (R103, T4)
const LEMB_RESUMO_LOTE = 5;            // pessoas por grupo (marca → envio → confirma)
const LEMB_RESUMO_ORC_MS = 45000;      // depois disto não pega grupo novo: os não marcados ficam para o próximo tique
const LEMB_RESUMO_LINHAS = 12;         // as últimas lbdia_ lidas para achar a semana anterior e as marcas de outros dias

/**
 * Qual semana o resumo cobre AGORA? (PURA) → { sem:'<segunda>', ate:'AAAA-MM-DD' } | null.
 *   · último dia útil da semana (diaFotoSemana — quinta quando a sexta é feriado) e agora ≥ hora do time → a semana corrente, ate = hoje;
 *   · recuperação (só com `ultimo` não vazio): 1º dia útil da semana, agora < 12:00 e a semana anterior ainda não foi concluída (ultimo ≠ segunda anterior) → a semana anterior, ate = o domingo dela.
 * `ultimo` = a semana (segunda) do último resumo CONCLUÍDO (o cursor do cron); a semana igual a `ultimo` nunca volta.
 */
export function lembResumoJanela({ cfg, hoje, agora, ultimo }) {
  const seg = segundaDe(hoje); const ag = minutos(agora);
  if (!seg || !Number.isFinite(ag)) return null;
  const hora = minutos(lembCfg(cfg).resumo.hora);
  if (hoje === diaFotoSemana(seg, 5, cfg) && ag >= hora && ultimo !== seg) return { sem: seg, ate: hoje };
  const ant = addDias(seg, -7);
  const uteis = uteisSemana(seg, cfg, addDias(seg, 4));
  if (ultimo && uteis[0] === hoje && ag < 12 * 60 && ultimo !== ant && ultimo !== seg) {   // só recupera quem já teve um resumo: ligar numa segunda de manhã não manda a semana anterior na hora
    if (!diaFotoSemana(ant, 5, cfg)) return null;
    return { sem: ant, ate: addDias(ant, 6) };
  }
  return null;
}

/** As últimas `lbdia_` com resumo: [{ dia, sem, p }] da mais nova para a mais velha. Lança se o banco falha. */
async function lembResumosRecentes(ctx) {
  const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=like.lbdia_*&select=id,data&order=id.desc&limit=${LEMB_RESUMO_LINHAS}`), 'ler os resumos anteriores');
  const out = [];
  rows.forEach((r) => { const m = RE_LBDIA.exec(String((r && r.id) || '')); const rs = r && r.data && r.data.resumo;
    if (m && rs && typeof rs === 'object' && rs.sem) out.push({ dia: m[1], sem: String(rs.sem), p: objeto(rs.p) }); });
  return out;
}
/** O último resumo gravado de uma semana ANTERIOR a `antesDe` (padrão: qualquer): { dia, sem, p } ou null. A nota da semana passada vem de `p[a].nota`. */
export async function lembUltimoResumo(ctx, antesDe) {
  const lim = antesDe || '9999-99-99';
  const rs = (await lembResumosRecentes(ctx)).filter((r) => r.sem < lim).sort((a, b) => (a.sem < b.sem ? 1 : a.sem > b.sem ? -1 : (a.dia < b.dia ? 1 : -1)));
  if (!rs.length) return null;
  const sem = rs[0].sem; const p = {};
  rs.filter((r) => r.sem === sem).reverse().forEach((r) => Object.assign(p, r.p));
  return { dia: rs[0].dia, sem, p };
}

/**
 * A rodada do resumo semanal. → só CONTAGENS { feito, alvos, enviados, falhas, restam, semMeta, motivo?, erro?, previa?, sem? } — nenhum nome.
 *   ultimo (opcional) = a semana do último resumo concluído (o cursor do cron); sem ele, a semana do resumo mais recente gravado.
 * UMA leitura de horas por rodada (LEMB_DEPS.tempo). Marca ANTES de enviar, em grupos de 5; passou de 45 s não pega grupo novo (`restam` > 0 → o cursor não avança).
 * Nunca lança.
 */
export async function lembResumoRoda({ cfg, hoje, agora, sb, dry = false, t0 = Date.now(), painel, ultimo } = {}) {
  try {
    const L = lembCfg(cfg);
    if (!L.resumo.ativo) return { feito: false, motivo: 'desligado para o time (⚙️ Central › ⏰ Lembretes do time)' };
    if (!sb || !sb.base) return { feito: false, motivo: 'Supabase não configurado (as marcas do dia moram nele)' };
    if (Date.now() - t0 > LEMB_ORCAMENTO_MS) return { feito: false, motivo: 'adiado para o próximo tique (orçamento de tempo)' };
    const recentes = await lembResumosRecentes(sb);
    const ult = ultimo !== undefined ? String(ultimo || '') : String((recentes.slice().sort((a, b) => (a.sem < b.sem ? 1 : -1))[0] || {}).sem || '');
    const jan = lembResumoJanela({ cfg, hoje, agora, ultimo: ult });
    if (!jan) return { feito: false, motivo: 'fora da janela do resumo (último dia útil da semana, a partir da hora do time)' };
    const { sem, ate } = jan;
    const [pessoas, prefs] = await Promise.all([LEMB_DEPS.usuarios(), lembLePrefs(sb)]);
    const marcadas = {};   // o que qualquer dia já gravou desta semana (a recuperação de segunda enxerga as marcas de sexta)
    recentes.filter((r) => r.sem === sem).reverse().forEach((r) => Object.assign(marcadas, r.p));
    const publico = discPublico(cfg, pessoas, hoje).filter((p) => !lembForaVigencia(cfg, p.a, hoje)
      && lembPrefsLimpa(objeto(prefs)[p.a]).resumo.on !== false && marcavel(marcadas[p.a]));
    if (dry) return { feito: true, dry: true, sem, alvos: publico.length, enviados: 0, falhas: 0, restam: 0, previa: LEMB_MSGS.resumo({ nome: 'Pessoa Exemplo' }, painel).teams };
    if (!publico.length) return { feito: true, sem, alvos: 0, enviados: 0, falhas: 0, restam: 0, semMeta: 0 };
    const canais = LEMB_DEPS.canais();
    if (!canais.teams && !canais.push) return { feito: false, sem, semCanal: true, alvos: publico.length, enviados: 0, falhas: 0, restam: publico.length, motivo: 'nenhum canal configurado (TEAMS_DM_WEBHOOK_URL e VAPID) — ninguém foi marcado' };
    const tempo = await LEMB_DEPS.tempo(sem, ate, { comentarios: true });
    const wls = (tempo && Array.isArray(tempo.worklogs)) ? tempo.worklogs : [];
    const porPessoa = {}; wls.forEach((w) => { if (w && w.a) (porPessoa[w.a] = porPessoa[w.a] || []).push(w); });
    const anterior = (await lembUltimoResumo(sb, sem).catch(() => null)) || { p: {} };
    const fila = []; let semMeta = 0;
    publico.forEach((p) => {
      const r = mtpResumoSemana({ a: p.a, worklogs: porPessoa[p.a] || [], projetos: (tempo && tempo.projetos) || {}, resumos: (tempo && tempo.resumos) || {}, cfg, seg: sem, ate });
      if (r.metaSeg <= 0) { semMeta += 1; return; }
      const ant = (anterior.p[p.a] || {}).nota;
      fila.push({ p: { accountId: p.a, nome: p.nome, email: String(((pessoas || {})[p.a] || {}).email || '').toLowerCase() }, r, ant, msg: mtpResumoMsg(r, p.nome, painel, ant) });
    });
    let enviados = 0; let falhas = 0; let i = 0;
    while (i < fila.length && Date.now() - t0 < LEMB_RESUMO_ORC_MS) {
      const grupo = fila.slice(i, i + LEMB_RESUMO_LOTE); i += LEMB_RESUMO_LOTE;
      const dados = {}; grupo.forEach((f) => { dados[f.p.accountId] = { h: Math.round(f.r.segundos / 360) / 10, nota: f.r.nota }; });
      const ids = new Set(await lembReivindica(sb, hoje, 'resumo', grupo.map((f) => f.p.accountId), { sem, dados, previas: marcadas }));
      const aceitos = grupo.filter((f) => ids.has(f.p.accountId));
      if (!aceitos.length) continue;
      const msgs = new Map(aceitos.map((f) => [f.p.accountId, f.msg]));
      let rn;
      try { rn = await LEMB_DEPS.notifica(aceitos.map((f) => ({ ...f.p })), (p) => msgs.get(p.accountId).teams, { tipo: 'lembretes', push: (p) => msgs.get(p.accountId).push, sb }); }
      catch (e) { rn = { teams: { falhasIds: aceitos.map((f) => f.p.accountId) }, push: null }; }
      const t = rn ? rn.teams : null; const falhou = new Set((t && t.falhasIds) || []);
      const resultados = {};
      aceitos.forEach((f) => { resultados[f.p.accountId] = lembEntregue(f.p, t, rn && rn.push, canais, falhou); });
      await lembConfirma(sb, hoje, 'resumo', resultados, { sem });
      const ok = Object.values(resultados).filter(Boolean).length; enviados += ok; falhas += aceitos.length - ok;
    }
    await lembPoda(sb, hoje);
    return { feito: true, sem, alvos: fila.length, enviados, falhas, restam: Math.max(0, fila.length - i), semMeta };
  } catch (e) {
    return { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) };
  }
}

// ------------------------------------------------------------------------------------------------ rota
const _teste = new Map();   // accountId -> instante do último "testar" (por instância; best-effort)
export const lembTesteReinicia = () => _teste.clear();
/**
 * O miolo da rota ?lemb=1 (a casca em api/config.js só confere a identidade e lê a cfg). → { status, corpo }.
 *   { metodo, corpo, quem:{accountId,nome,email}, ctx:{base,headers}, cfg (a config compartilhada, só para o GET), painel }
 * GET → { ok, prefs, time:{plano:{ativo,hora}, resumo:{ativo,hora}}, tipos, canais:{teams,push} }
 * POST {acao:'prefs', prefs}  → { ok, prefs }            (só a PRÓPRIA linha; hora fora da lista = 400)
 * POST {acao:'testar', qual}  → { ok, teams, push }      (o exemplo vai só para quem pede; ignora estado e preferências; 1 por minuto)
 */
export async function lembAtende({ metodo, corpo, quem, ctx, cfg, painel }) {
  try {
    if (!quem || !lembIdValida(quem.accountId)) return { status: 401, corpo: { ok: false, erro: 'Sem accountId no Jira.' } };
    const canais = LEMB_DEPS.canais();
    if (metodo === 'GET') {
      const L = lembCfg(cfg);
      const prefs = await lembLePrefsDe(ctx, quem.accountId);
      return { status: 200, corpo: { ok: true, prefs, time: { plano: L.plano, resumo: L.resumo }, tipos: lembTiposPublico(), canais } };
    }
    if (metodo !== 'POST') return { status: 405, corpo: { ok: false, erro: 'Use GET ou POST' } };
    const b = objeto(corpo); const acao = String(b.acao || '');
    if (acao === 'prefs') {
      const erro = lembPrefsErro(b.prefs);
      if (erro) return { status: 400, corpo: { ok: false, erro } };
      const prefs = await lembGravaPrefs(ctx, quem.accountId, b.prefs);
      return { status: 200, corpo: { ok: true, prefs } };
    }
    if (acao === 'testar') {
      const qual = String(b.qual || '');
      if (!LEMB_TIPOS[qual]) return { status: 400, corpo: { ok: false, erro: 'Use qual: plano ou resumo.' } };
      if (typeof LEMB_MSGS[qual] !== 'function') return { status: 400, corpo: { ok: false, erro: 'Este lembrete ainda não tem mensagem de exemplo.' } };
      if (!canais.teams && !canais.push) return { status: 200, corpo: { ok: false, teams: null, push: null, erro: 'Nenhum canal configurado no servidor (faltam o fluxo de mensagem direta do Teams e as chaves de notificação).' } };
      const ult = _teste.get(quem.accountId) || 0;
      if (Date.now() - ult < 60000) return { status: 429, corpo: { ok: false, erro: 'Um teste por minuto — aguarde um instante.' } };
      _teste.set(quem.accountId, Date.now());
      if (_teste.size > 500) for (const k of _teste.keys()) { _teste.delete(k); if (_teste.size <= 250) break; }
      const m = LEMB_MSGS[qual]({ nome: quem.nome }, painel);
      const exemplo = { ...m.teams, titulo: `🧪 Exemplo — ${m.teams.titulo}` };
      const r = await LEMB_DEPS.notifica([{ accountId: quem.accountId, nome: quem.nome, email: String(quem.email || '').toLowerCase() }], () => exemplo,
        { tipo: 'teste', push: () => ({ ...m.push, titulo: `🧪 ${m.push.titulo}`, tag: 'lemb-teste' }), sb: ctx });
      const teamsOk = !!(r && r.teams && r.teams.enviados > 0); const pushOk = !!(r && r.push && r.push.enviados > 0);
      return { status: 200, corpo: { ok: teamsOk || pushOk, teams: r && r.teams ? { enviados: r.teams.enviados || 0 } : null, push: r && r.push ? { enviados: r.push.enviados || 0 } : null,
        ...((teamsOk || pushOk) ? {} : { erro: 'O exemplo não chegou — confira o seu e-mail no Jira e as notificações do aparelho.' }) } };
    }
    return { status: 400, corpo: { ok: false, erro: 'Ação desconhecida — use prefs ou testar.' } };
  } catch (e) {
    return { status: 502, corpo: { ok: false, erro: `Não consegui acessar o banco: ${String(e && e.message ? e.message : e).slice(0, 200)}` } };
  }
}
