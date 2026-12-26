// ⏰ LEMBRETES INDIVIDUAIS por mensagem direta do Teams + Web Push (R210, 2026-12-06): "você ainda não planejou o dia" (T3), o resumo
// semanal do ⏳ Meu tempo (R103, T4) e, no fim do dia, "você tem 3h de 8h" (R004, 2026-12-26). Esta lib é a PEÇA COMUM: a tabela de tipos, as preferências
// por pessoa, o dedupe e a rodada de envio. Lembrete novo (fechar a semana, bom-dia…) = uma linha em LEMB_TIPOS + uma fase no api/teams.js.
//
// FORMATO v1
//   TIME (na cfg, chave de PAPEL em CHAVES_PAPEL do api/config.js — só gestor/admin mudam; o LEITOR `lembCfg` NÃO cria nada):
//     cfg.lembretes = { plano:{ativo:bool, hora:'HH:MM'}, fim:{ativo:bool, hora:'HH:MM', limiarH:6|'meta'|…}, resumo:{ativo:bool, hora:'HH:MM', ia?:bool}, por, em }
//                                                                                                                       ausente = tudo DESLIGADO
//       fim.limiarH = avisar abaixo de quantas horas ('meta' = a meta do dia); fora da lista LEMB_LIMIARES = 6. Nunca passa da meta do dia da pessoa
//       resumo.ia:true = o time ligou o parágrafo escrito por IA (R329); ausente = desligado
//   PESSOA (linha `lemb_<accountId>` em jirainsight_config — NUNCA na cfg; só a própria pessoa grava, pela rota ?lemb=1):
//     { v:1, plano:{ on:bool, hora:'HH:MM'|'' }, fim:{ on:bool, hora:'HH:MM'|'', limiarH:<da lista>|'' }, resumo:{ on:bool, ia?:false }, em }
//                                                                                               ausente (ou '') = on:true, a hora e o limite do time
//       resumo.ia:false = sem o parágrafo, e NADA da pessoa vai à IA; ausente = aceita o que o time ligou
//   ESTADO DO DIA (linha `lbdia_<AAAA-MM-DD>` — só o servidor grava; 60 linhas, poda das mais antigas):
//     { v:1, dia, plano:{ [accountId]:{ em, n, ok:true|false|null } }, fim?:{ [accountId]:{ em, n, ok, s, ms, al } }, fimLido?:{ [accountId]:{ em, s } },
//       resumo?:{ sem:'<segunda>', p:{ [accountId]:{ em, n, ok, h?, nota?, s?, ms?, pct?, ia?, iaf? } } } }
//       s/ms/pct = segundos apontados, meta em segundos e % (a tendência das semanas seguintes lê daqui) · ia = o parágrafo aprovado que a mensagem levou
//       iaf = a impressão digital dos FATOS a partir dos quais ele foi escrito: o reenvio só o reusa se os fatos de agora derem a mesma (sem iaf = não reusa)
//       fim: s = segundos apontados na hora da leitura · ms = meta do dia · al = o alvo usado (o menor entre o limite e a meta), os três em segundos
//       fimLido = quem foi lido HOJE já acima do limite, com as horas lidas (s): não é aviso, não conta como enviado e só serve para não reler o Clockwork à toa
//       n = quantas vezes ESTE pedido reivindicou o envio · ok:null = reivindicado e sem resultado (em andamento, ou o Teams não respondeu e pode ter
//           entregado): não se repete nem conta como enviado · ok:false = com certeza não chegou (tenta de novo enquanto n < 2)
// REGRA DE OURO: a marca vem ANTES do envio (como a trava das reuniões). Dois tiques ao mesmo tempo (cron + disparo manual) disputam a mesma linha
// por escrita condicional ao `updated_at`; quem perde sai com a lista vazia. O pior caso é um lembrete PERDIDO (a função morreu entre marcar e enviar),
// nunca um lembrete em dobro.
// HORAS DO DIA (R004): lidas DIRETO do Clockwork na hora do envio (sem cache), só quando há alguém na janela; se alguém apontou pelo app há menos de 90 s, espera o
// Clockwork alcançar. Leitura que falha, ou vem vazia para o time todo, = ninguém é marcado nem avisado: falha nunca vira "0h". Convite pendente não conta como hora; a mensagem só o mostra.
// IA DO RESUMO (R329): a onda de chamadas roda ANTES da marca, só redige números já calculados (mtpIaFatos → mtpIaValida) e usa só o tempo que sobra depois de
// reservar o envio de todos. Ela nunca atrasa além do teto, nunca impede e nunca repete um envio: sem chave, erro, demora ou texto reprovado = resumo sem parágrafo.
//
// Rotas (api/config.js › lembRota, sem função nova): GET ?lemb=1 · POST ?lemb=1 {acao:'prefs', prefs} · POST {acao:'testar', qual[, ia]} · POST {acao:'hist'}. O miolo mora em `lembAtende`.
// Cron (api/teams.js › faseLembretes) e manual (?tipo=lembretes&qual=plano|fim|resumo[&dry=1][&confirmar=1]) chamam `lembPlanoRoda`, `lembFimRoda` e `lembResumoRoda`.
// Só CONTAGENS na resposta (nenhum nome). Texto de push: sem link, e-mail nem R$.
import { createHash } from 'node:crypto';
import { discPublico, discPlanoPessoa, discEhUtil, discHoraSP, leLinhasDia } from './disciplina.js';
import { foraVigencia, segundaDe, diaFotoSemana, uteisSemana } from './semanal.js';
import { addDias } from './rentab.js';
import {
  mtpResumoSemana, mtpResumoMsg, mtpTendencia, mtpFmtH, mtpIaFatos, mtpIaValida, mtpIaPrompt, MTP_IA_SISTEMA, MTP_IA_SCHEMA, MTP_EXEMPLO,
} from './meuTempo.js';
import { chamaClaude } from './ia.js';
import { jiraUsuariosAtivos, worklogsEnriquecidos, clockworkRaw, CLOCKWORK_TETO } from './util.js';
import { marcasLe, MARCA_FOLGA } from './marcas.js';
import { emParalelo } from './rede.js';
import { notificaPessoas } from './notifica.js';
import { convitesPendentesDe } from '../apontar.js';
import { pushConfigurado } from './push.js';

export const LEMB_DEPS = {
  usuarios: (...a) => jiraUsuariosAtivos(...a),
  linhasDia: (...a) => leLinhasDia(...a),
  notifica: (...a) => notificaPessoas(...a),
  tempo: (...a) => worklogsEnriquecidos(...a),
  cw: (...a) => clockworkRaw(...a),
  convites: (...a) => convitesPendentesDe(...a),
  marcas: () => marcasLe(),
  espera: (ms) => new Promise((ok) => { setTimeout(ok, ms); }),
  ia: (...a) => chamaClaude(...a),
  iaChave: () => String(process.env.ANTHROPIC_API_KEY || ''),
  canais: () => ({ teams: !!process.env.TEAMS_DM_WEBHOOK_URL, push: pushConfigurado() }),
  fetch: (...a) => globalThis.fetch(...a),
};
const TABELA = 'jirainsight_config';

const horasDe = (ini, fim) => { const out = []; for (let m = ini; m <= fim; m += 30) out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return out; };
export const LEMB_LIMIARES = ['meta', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];   // horas; 'meta' = a meta do dia inteira
export const LEMB_FIM_FOLGA_SEG = 300;                                   // quem está a menos de 5 min do limite não recebe
/** A tabela ÚNICA dos lembretes. `horaPessoa` = a pessoa pode mudar a própria hora; `horas` = as opções (do time e da pessoa); `ia` = aceita o parágrafo de IA;
 * `limiar` = tem limite em horas (do time e da pessoa). */
export const LEMB_TIPOS = {
  plano: { rot: '🌅 Planejar o dia', horaPadrao: '09:30', horas: horasDe(7 * 60, 12 * 60), horaPessoa: true, push: 'lembretes' },
  fim: { rot: '🌙 Horas do dia', horaPadrao: '17:30', horas: horasDe(15 * 60, 19 * 60), horaPessoa: true, push: 'lembretes', limiar: { padrao: 6, opcoes: LEMB_LIMIARES } },
  resumo: { rot: '⏳ Resumo da semana', horaPadrao: '16:30', horas: horasDe(14 * 60, 18 * 60), horaPessoa: false, push: 'lembretes', ia: true },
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
  Object.keys(LEMB_TIPOS).forEach((k) => { const t = LEMB_TIPOS[k]; out[k] = { rot: t.rot, horaPadrao: t.horaPadrao, horas: [...t.horas], horaPessoa: !!t.horaPessoa, ...(t.ia ? { ia: true } : {}),
    ...(t.limiar ? { limiar: { padrao: t.limiar.padrao, opcoes: [...t.limiar.opcoes] } } : {}) }; });
  return out;
}

/** Normaliza cfg.lembretes (LEITOR: nunca cria a chave). Tudo desligado quando ausente; hora fora da lista volta ao padrão do tipo. */
export function lembCfg(cfg) {
  const L = objeto(cfg && cfg.lembretes);
  const out = { por: String(L.por || ''), em: String(L.em || '') };
  Object.keys(LEMB_TIPOS).forEach((k) => {
    const x = objeto(L[k]); const t = LEMB_TIPOS[k];
    out[k] = { ativo: x.ativo === true, hora: t.horas.includes(x.hora) ? x.hora : t.horaPadrao };
    if (t.ia && x.ia === true) out[k].ia = true;
    if (t.limiar) out[k].limiarH = t.limiar.opcoes.includes(x.limiarH) ? x.limiarH : t.limiar.padrao;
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
    if (t.ia && x.ia === false) o.ia = false;
    if (t.limiar) o.limiarH = t.limiar.opcoes.includes(x.limiarH) ? x.limiarH : '';
    out[k] = o;
  });
  out.em = String(src.em || '');
  return out;
}

/** Confere o corpo de um `prefs` ANTES de gravar → '' (ok) ou a mensagem do 400. Chave de tipo desconhecida é ignorada. */
export function lembPrefsErro(prefs) {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return 'Envie {prefs:{plano:{on,hora},fim:{on,hora,limiarH},resumo:{on}}}.';
  for (const k of Object.keys(LEMB_TIPOS)) {
    if (prefs[k] === undefined) continue;
    const x = prefs[k]; const t = LEMB_TIPOS[k];
    if (!x || typeof x !== 'object' || Array.isArray(x)) return `prefs.${k} precisa ser um objeto.`;
    if (x.on !== undefined && typeof x.on !== 'boolean') return `prefs.${k}.on precisa ser verdadeiro ou falso.`;
    if (x.ia !== undefined) {
      if (!t.ia) return `O lembrete "${k}" não tem parágrafo de IA.`;
      if (typeof x.ia !== 'boolean') return `prefs.${k}.ia precisa ser verdadeiro ou falso.`;
    }
    if (x.limiarH !== undefined) {
      if (!t.limiar) return `O lembrete "${k}" não tem limite de horas.`;
      if (x.limiarH !== '' && !t.limiar.opcoes.includes(x.limiarH)) return `Limite inválido para "${k}" — use a meta ou de 1 a 10 horas (ou vazio para o do time).`;
    }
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

/**
 * Quem PODE receber o lembrete das horas AGORA, sem olhar as horas: o mesmo público do de planejar (dia útil, o time ligou, ativa, sem ocultar, sem ausência,
 * meta > 0, dentro da vigência, não desligou, na janela da hora dela, sem marca do dia) e que ainda não foi lido hoje acima do alvo (`fimLido`; quem subiu o próprio
 * limite depois disso volta). Serve para decidir se vale ler o Clockwork.
 * → [{ accountId, nome, email, metaSeg, alvoSeg }], alvoSeg = o limite dela › do time › 6h, nunca acima da meta do dia.
 */
export function lembFimCandidatos({ cfg, pessoas, prefs, estadoDia, hoje, agora }) {
  const L = lembCfg(cfg);
  if (!L.fim.ativo || !discEhUtil(hoje, cfg)) return [];
  const ag = minutos(agora); if (!Number.isFinite(ag)) return [];
  const marcas = objeto(objeto(estadoDia).fim);
  return discPublico(cfg, pessoas, hoje).filter((p) => {
    if (lembForaVigencia(cfg, p.a, hoje)) return false;
    const pf = lembPrefsLimpa(objeto(prefs)[p.a]);
    if (pf.fim.on === false) return false;
    const h = minutos(lembHoraDe(pf, L, 'fim'));
    return h <= ag && ag < h + LEMB_JANELA_MIN && marcavel(marcas[p.a]);
  }).map((p) => {
    const proprio = lembPrefsLimpa(objeto(prefs)[p.a]).fim.limiarH;
    const lim = proprio === '' ? L.fim.limiarH : proprio;
    return { accountId: p.a, nome: p.nome, email: String(((pessoas || {})[p.a] || {}).email || '').toLowerCase(),
      metaSeg: p.metaSeg, alvoSeg: lim === 'meta' ? p.metaSeg : Math.min(lim * 3600, p.metaSeg) };
  }).filter((p) => { const x = objeto(objeto(estadoDia).fimLido)[p.accountId]; return !x || abaixoDoAlvo(Number(x.s) || 0, p.alvoSeg); });
}
const abaixoDoAlvo = (seg, alvoSeg) => seg + LEMB_FIM_FOLGA_SEG < alvoSeg;
/** Os candidatos que estão abaixo do alvo (com 5 min de tolerância). `porPessoa` = { accountId: segundos de hoje }, de uma leitura que DEU CERTO. */
export function lembFimAlvos({ porPessoa, ...o }) {
  return lembFimCandidatos(o).map((p) => ({ ...p, seg: Number(objeto(porPessoa)[p.accountId]) || 0 })).filter((p) => abaixoDoAlvo(p.seg, p.alvoSeg));
}

const atualDe = (r) => ({ s: r.segundos, ms: r.metaSeg, pct: r.pct, nota: r.nota });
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
/** O tempo do exemplo do bot: `falta` de meia em meia hora, até 4h, no formato que o bot entende (30m, 1h30, 2h). Menos de 30 min = '' (não vale um exemplo). */
function exemploTempo(falta) {
  const meias = Math.min(8, Math.floor(falta / 1800));
  if (meias < 1) return '';
  return meias === 1 ? '30m' : `${Math.floor(meias / 2)}h${meias % 2 ? '30' : ''}`;
}
/**
 * A mensagem do lembrete das horas do dia. p = { nome, seg, metaSeg, convites?:{n, seg} (pendentes de hoje; ausente = não consegui ler ou não há), exemploK (o último
 * ticket dela, ou '') }; lidoAs = 'HH:MM' da leitura das horas. Push sem chave de ticket, link, e-mail nem R$. → { teams:{titulo,texto}, push:{titulo,corpo,url,tag} }
 */
export function lembFimMsg(p, painel, dia, lidoAs) {
  const x = objeto(p); const nome = primeiroNome(x.nome); const raiz = semBarra(painel);
  const seg = Number(x.seg) || 0; const meta = mtpFmtH(x.metaSeg); const falta = Math.max(0, (Number(x.metaSeg) || 0) - seg);
  const nConv = Number(objeto(x.convites).n) || 0;
  const linhas = [`Oi${nome ? `, ${nome}` : ''}! Pelo que li às ${lidoAs}, você ${seg > 0
    ? `apontou **${mtpFmtH(seg)}** de **${meta}** hoje — faltam **${mtpFmtH(falta)}** para a meta do dia.`
    : `ainda não apontou nada hoje (meta do dia: **${meta}**).`}`];
  if (nConv) linhas.push(`📥 Você tem **${nConv} apontamento(s) esperando a sua confirmação** (${mtpFmtH(x.convites.seg)} de hoje): [confirmar no Inbox](${raiz}/?v=inbox)`);
  linhas.push(`[⏱ Apontar agora](${raiz}/?v=apontar)`);
  const exemplo = exemploTempo(falta - (nConv ? Number(x.convites.seg) || 0 : 0));   // o que já espera confirmação não se aponta de novo
  if (exemplo) linhas.push(`💬 Ou peça ao bot do Teams: \`aponte ${exemplo} no ${x.exemploK || 'ABC-123'}\`${x.exemploK ? '' : ' (troque pela chave do seu ticket)'} — ele deixa pronto e você confirma com 1 toque.`);
  linhas.push('_Se você acabou de apontar, desconsidere. Para mudar a hora, o limite ou desligar: ⚙️ Central de configurações › ⏰ Meus lembretes._');
  return {
    teams: { titulo: seg > 0 ? `🌙 Suas horas de hoje: ${mtpFmtH(seg)} de ${meta}` : '🌙 Você ainda não apontou hoje', texto: linhas.join('\n\n') },
    push: { titulo: '🌙 Suas horas de hoje', corpo: seg > 0 ? `Você tem ${mtpFmtH(seg)} de ${meta} hoje.` : 'Você ainda não apontou hoje.', url: nConv ? '/?v=inbox' : '/?v=apontar', tag: `lemb-fim-${dia || 'hoje'}` },
  };
}
/** Quem faz o exemplo de cada tipo (o "testar" da tela). O resumo semanal (R103) se registra aqui: LEMB_MSGS.resumo = (p, painel) → { teams, push }. */
export const LEMB_MSGS = {
  plano: (p, painel) => lembPlanoMsg({ nome: p && p.nome, usou: false }, painel, 'teste'),
  fim: (p, painel) => lembFimMsg({ nome: p && p.nome, seg: 3 * 3600, metaSeg: 8 * 3600, convites: { n: 1, seg: 3600 }, exemploK: 'ABC-123' }, painel, 'teste', '17:30'),
  // Exemplo do resumo semanal (o "testar" da tela): uma semana inventada, só para a pessoa ver o formato. opc.ia = com o parágrafo FIXO (nunca chama a IA).
  resumo: (p, painel, opc) => {
    const { r, ant, marcas, ia } = MTP_EXEMPLO;
    return mtpResumoMsg(r, p && p.nome, painel, ant, { tend: mtpTendencia(r.seg, atualDe(r), marcas), ia: opc && opc.ia ? ia : '' });
  },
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
// A linha é dividida por todos os lembretes do dia: quem marca um tipo leva junto TUDO o que os outros gravaram — inclusive chave que esta versão não conhece
// (um deploy mais novo pode estar gravando ao mesmo tempo). Perder a marca de outro tipo = lembrete em dobro.
function clonaDia(data, dia) {
  const d = objeto(data);
  const out = { v: 1, dia, plano: { ...objeto(d.plano) } };
  if (d.resumo && typeof d.resumo === 'object') out.resumo = { sem: String(d.resumo.sem || ''), p: { ...objeto(d.resumo.p) } };
  Object.keys(d).forEach((k) => { if (!(k in out) && k !== 'resumo') out[k] = d[k]; });
  return out;
}
/** O mapa de marcas de `tipo` dentro do estado do dia (cria o que falta; zera o do resumo quando a semana é outra). */
function marcasDe(d, tipo, sem) {
  if (tipo !== 'resumo') { d[tipo] = objeto(d[tipo]); return d[tipo]; }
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
 * marcou no meio fica de fora. `extra` = { dados:{ [accountId]: campos que vão na marca } } e, só no resumo, sem:'<segunda>'. Lança se o banco falha; conflito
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

/** Grava o resultado (ok:true|false; null = sem resposta, fica como está) de quem foi reivindicado. `resultados` = { accountId: boolean|null }; `opc.sem` só no resumo. → true se gravou. Nunca lança. */
export async function lembConfirma(ctx, dia, tipo, resultados, opc) {
  try {
    const id = lembRowId(dia);
    for (let t = 0; t < 3; t += 1) {
      const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(id)}&select=id,data,updated_at`), 'ler os lembretes do dia');
      const atual = rows[0]; if (!atual) return false;
      const d = clonaDia(atual.data, dia);
      const marcas = marcasDe(d, tipo, objeto(opc).sem);
      Object.keys(objeto(resultados)).forEach((a) => { if (marcas[a] && resultados[a] !== null) marcas[a] = { ...marcas[a], ok: resultados[a] === true }; });
      if ((await escreve(ctx, id, atual, d)) === true) return true;
    }
  } catch (e) { /* a marca fica com ok:null — o pior caso é um lembrete que não repete */ }
  return false;
}

/** Anota em `fimLido` quem foi lido acima do limite ({ accountId: segundos }). Nunca lança: sem a anotação, o próximo tique só relê. */
async function lembAnotaLidos(ctx, dia, segs) {
  const ids = Object.keys(segs).filter(lembIdValida); if (!ids.length) return;
  try {
    const id = lembRowId(dia); const em = new Date().toISOString();
    for (let t = 0; t < 3; t += 1) {
      const rows = await rowsDe(await sbf(ctx, `${TABELA}?id=eq.${enc(id)}&select=id,data,updated_at`), 'ler os lembretes do dia');
      const atual = rows[0] || null; const d = atual ? clonaDia(atual.data, dia) : diaVazio(dia);
      d.fimLido = { ...objeto(d.fimLido) }; ids.forEach((a) => { d.fimLido[a] = { em, s: segs[a] }; });
      if ((await escreve(ctx, id, atual, d)) === true) return;
    }
  } catch (e) { /* melhor esforço */ }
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
    return { feito: true, ...(await lembEnviaDia({ sb, hoje, tipo: 'plano', alvos, canais, msgDe: (p) => lembPlanoMsg(p, painel, hoje) })) };
  } catch (e) {
    return { feito: false, erro: String(e && e.message ? e.message : e).slice(0, 200) };
  }
}

/**
 * MARCA → envia SÓ a quem este pedido marcou → confirma o resultado. O miolo dos lembretes de uma mensagem por pessoa e dia (planejar, horas do dia).
 * msgDe(p) → { teams, push } · dadosDe(p) → o que mais vai na marca. → { alvos, enviados, falhas, semResposta?, jaMarcados? }. Lança se o banco falha ANTES da marca.
 */
async function lembEnviaDia({ sb, hoje, tipo, alvos, canais, msgDe, dadosDe }) {
  const dados = {}; if (dadosDe) alvos.forEach((p) => { dados[p.accountId] = dadosDe(p); });
  const aceitosIds = new Set(await lembReivindica(sb, hoje, tipo, alvos.map((a) => a.accountId), { dados }));
  const aceitos = alvos.filter((a) => aceitosIds.has(a.accountId));
  if (!aceitos.length) return { alvos: alvos.length, enviados: 0, falhas: 0, jaMarcados: alvos.length };
  const msgs = new Map(aceitos.map((p) => [p.accountId, msgDe(p)]));
  let r;
  try { r = await LEMB_DEPS.notifica(aceitos.map((p) => ({ ...p })), (p) => msgs.get(p.accountId).teams, { tipo: LEMB_TIPOS[tipo].push, push: (p) => msgs.get(p.accountId).push, sb }); }
  catch (e) { r = { teams: { falhasIds: aceitos.map((p) => p.accountId) }, push: null }; }
  const t = r ? r.teams : null;
  const falhou = new Set((t && t.falhasIds) || []);
  const resultados = {};
  aceitos.forEach((p) => { resultados[p.accountId] = lembResultado(p, t, r && r.push, canais, falhou); });
  await lembConfirma(sb, hoje, tipo, resultados);
  await lembPoda(sb, hoje);
  const conta = (v) => Object.values(resultados).filter((x) => x === v).length;
  return { alvos: alvos.length, enviados: conta(true), falhas: conta(false), ...(conta(null) ? { semResposta: conta(null) } : {}), ...(aceitos.length < alvos.length ? { jaMarcados: alvos.length - aceitos.length } : {}) };
}

/** Chegou (true), com certeza não chegou (false) ou não dá para saber (null: o Teams não respondeu e pode ter entregado — api/_lib/envio.js). */
function lembResultado(p, t, push, canais, falhou) {
  if (lembEntregue(p, t, push, canais, falhou)) return true;
  return t && Array.isArray(t.semRespostaIds) && t.semRespostaIds.includes(p.accountId) ? null : false;
}
/** Entregue = o Teams chegou à pessoa OU o push chegou a pelo menos uma inscrição dela. Push sem a lista `okIds` (resposta antiga) = o palpite de sempre: canal ligado. */
function lembEntregue(p, t, push, canais, falhou) {
  const teams = t !== null && t !== undefined && !falhou.has(p.accountId) && RE_EMAIL.test(p.email || '');
  const real = !!push && typeof push === 'object' && (Array.isArray(push.okIds) || 'semInscricao' in push);   // a resposta do pushEnviaPara (sem okIds = ninguém recebeu)
  const pushOk = real ? (push.okIds || []).includes(p.accountId) : ((t === null || t === undefined) ? !!canais.push : false);
  return !!(teams || pushOk);
}

// ------------------------------------------------------------------------------------------------ horas do dia (R004)
const RE_TICKET = /^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/;   // o que o bot entende como chave
/**
 * As horas de HOJE por pessoa e o ticket do apontamento mais recente de cada uma (7 dias), direto do Clockwork. LANÇA quando a leitura falha, não é uma lista, pode
 * estar cortada ou vem VAZIA (o time inteiro sem nenhum apontamento em 7 dias é defeito da leitura, não "0h"): quem chama não pode confundir "não li" com "0h". O texto do erro não leva nada do que a origem respondeu.
 */
async function lembFimLeHoras(hoje) {
  let brutos;
  try { brutos = await LEMB_DEPS.cw(addDias(hoje, -6), hoje); }
  catch (e) { throw new Error(`não consegui ler as horas no Clockwork (${String((e && (e.codigo || e.status)) || (/^Clockwork (\d{3})/.exec(String(e && e.message)) || [])[1] || 'falha')}) — ninguém foi avisado`); }
  if (!Array.isArray(brutos) || brutos.length >= CLOCKWORK_TETO) throw new Error('leitura incompleta das horas no Clockwork — ninguém foi avisado');
  if (!brutos.length) throw new Error('o Clockwork não devolveu nenhum apontamento do time em 7 dias (leitura suspeita) — ninguém foi avisado');
  const porPessoa = {}; const ultimo = {};
  brutos.forEach((w) => {
    const a = w && w.author && w.author.accountId; if (!a) return;
    const quando = String(w.started || '');
    if (quando.slice(0, 10) === hoje) porPessoa[a] = (porPessoa[a] || 0) + (Number(w.timeSpentSeconds) || 0);
    const k = String((w.issue && (w.issue.key || w.issue.issueKey)) || w.issueKey || '').toUpperCase();
    if (RE_TICKET.test(k) && (!ultimo[a] || emMs(quando) > ultimo[a].t)) ultimo[a] = { t: emMs(quando), k };
  });
  return { porPessoa, exemploK: (a) => (ultimo[a] ? ultimo[a].k : '') };
}
/**
 * A rodada do lembrete das horas do dia. Os parâmetros são os do lembrete de planejar. → só CONTAGENS { feito, alvos, enviados, falhas, leu, esperouMs?, jaMarcados?,
 * semResposta?, semCanal?, motivo?, erro?, previa? } — nenhum nome. Ninguém para avisar (fora da janela, já marcado ou já lido acima do limite) = nem espera nem lê.
 * `esperouMs` = quanto parou esperando o Clockwork: quem chama desconta do orçamento das outras fases. Nunca lança.
 */
export async function lembFimRoda({ cfg, hoje, agora, sb, dry = false, t0 = Date.now(), painel } = {}) {
  let esperouMs = 0;
  try {
    if (!lembCfg(cfg).fim.ativo) return { feito: false, motivo: 'desligado para o time (⚙️ Central › ⏰ Lembretes do time)' };
    if (!discEhUtil(hoje, cfg)) return { feito: false, motivo: `${hoje} não é dia útil` };
    if (!sb || !sb.base) return { feito: false, motivo: 'Supabase não configurado (as marcas do dia moram nele)' };
    if (Date.now() - t0 > LEMB_ORCAMENTO_MS) return { feito: false, motivo: 'adiado para o próximo tique (orçamento de tempo)' };
    const [pessoas, prefs, estadoDia] = await Promise.all([LEMB_DEPS.usuarios(), lembLePrefs(sb), lembLeDia(sb, hoje)]);
    const quem = { cfg, pessoas, prefs, estadoDia, hoje, agora };
    const candidatos = lembFimCandidatos(quem);
    const previa = dry ? { dry: true, previa: LEMB_MSGS.fim({ nome: 'Pessoa Exemplo' }, painel).teams } : {};
    if (!candidatos.length) return { feito: true, ...previa, alvos: 0, enviados: 0, falhas: 0, leu: false };
    const canais = LEMB_DEPS.canais();
    if (!dry && !canais.teams && !canais.push) return { feito: false, semCanal: true, candidatos: candidatos.length, alvos: 0, enviados: 0, falhas: 0, leu: false, motivo: 'nenhum canal configurado (TEAMS_DM_WEBHOOK_URL e VAPID) — ninguém foi marcado' };
    // Alguém acabou de apontar pelo app: o Clockwork pode ainda não mostrar. (A prévia não espera.)
    if (!dry) {
      const m = objeto(await LEMB_DEPS.marcas());
      const falta = m.ok && m.horas ? MARCA_FOLGA.horas - (Date.now() - m.horas) : 0;
      if (falta > 0) { esperouMs = Math.min(falta, MARCA_FOLGA.horas); await LEMB_DEPS.espera(esperouMs); }
    }
    const horas = await lembFimLeHoras(hoje);
    const lidoAs = discHoraSP(new Date().toISOString());
    const alvos = lembFimAlvos({ ...quem, porPessoa: horas.porPessoa });
    if (!dry) {
      const abaixo = new Set(alvos.map((p) => p.accountId));
      await lembAnotaLidos(sb, hoje, Object.fromEntries(candidatos.filter((p) => !abaixo.has(p.accountId)).map((p) => [p.accountId, horas.porPessoa[p.accountId] || 0])));
    }
    const base = { feito: true, leu: true, ...(esperouMs ? { esperouMs } : {}) };
    if (dry || !alvos.length) return { ...base, ...previa, alvos: alvos.length, enviados: 0, falhas: 0 };
    await emParalelo(alvos, 4, async (p) => {
      p.exemploK = horas.exemploK(p.accountId);
      try {
        const hojeC = (await LEMB_DEPS.convites(p.accountId)).filter((c) => c && c.inicio === hoje);
        p.convites = { n: hojeC.length, seg: hojeC.reduce((s, c) => s + (Number(c.segundos) || 0), 0) };
      } catch (e) { /* sem os convites a mensagem só não os cita */ }
    });
    return { ...base, ...(await lembEnviaDia({ sb, hoje, tipo: 'fim', alvos, canais, msgDe: (p) => lembFimMsg(p, painel, hoje, lidoAs), dadosDe: (p) => ({ s: p.seg, ms: p.metaSeg, al: p.alvoSeg }) })) };
  } catch (e) {
    return { feito: false, ...(esperouMs ? { esperouMs } : {}), erro: String(e && e.message ? e.message : e).replace(/^([^:]{0,40}\b\d{3}): [\s\S]*$/, '$1').slice(0, 200) };   // sem o corpo que a origem respondeu
  }
}

// ------------------------------------------------------------------------------------------------ resumo semanal (R103, T4)
const LEMB_RESUMO_LOTE = 5;            // pessoas por grupo (marca → envio → confirma)
const LEMB_RESUMO_ORC_MS = 45000;      // depois disto não pega grupo novo: os não marcados ficam para o próximo tique
const LEMB_RESUMO_LINHAS = 30;         // as últimas lbdia_ lidas: com o lembrete de planejar há uma por dia útil, e a tendência olha 3 semanas para trás
/** O orçamento da IA (mutável: os testes encurtam). GRUPO_EST_MS = o tempo reservado para cada grupo de envio antes de a IA usar o que
 * sobra: o pior caso real (o Teams para em 4,5 s + as quatro idas ao banco da marca e da confirmação). FOLGA_MS = o que a onda pode passar do teto. */
export const LEMB_IA = { PAR: 8, CHAMADA_MS: 8000, ONDA_MS: 12000, MIN_MS: 3000, GRUPO_EST_MS: 5500, FOLGA_MS: 250, FALHAS_SEGUIDAS: 3 };
/** A impressão digital dos fatos enviados à IA. */
const fatosImpressao = (fatos) => createHash('sha256').update(JSON.stringify(fatos)).digest('hex').slice(0, 16);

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
/** As marcas por semana e pessoa: { '<segunda>': { accountId: marca } } — na mesma semana, a linha mais nova vence. `rs` = lembResumosRecentes. */
function marcasPorSemana(rs) {
  const out = {};
  rs.slice().reverse().forEach((r) => { out[r.sem] = Object.assign(out[r.sem] || {}, r.p); });
  return out;
}
/** { '<segunda>': marca } de UMA pessoa. */
function marcasDaPessoa(porSem, a) {
  const out = {};
  Object.keys(porSem).forEach((sem) => { if (Object.hasOwn(porSem[sem], a)) out[sem] = porSem[sem][a]; });
  return out;
}

/** Ordem estável dentro da semana e diferente entre semanas: com pouco tempo, não são sempre as mesmas pessoas que ficam sem parágrafo. */
function ordemIa(sem, a) { let h = 2166136261; for (const c of `${sem}|${a}`) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; }

/**
 * A onda de IA: preenche `ia` dos itens com o parágrafo APROVADO. Termina em no máximo `teto` + FOLGA_MS, mesmo com a IA pendurada; resposta que chega depois é
 * ignorada. Três falhas seguidas que não sejam de prazo param de abrir chamadas. Nunca lança; nunca registra texto de pedido, resposta ou erro.
 */
async function lembResumoIaOnda({ itens, sem, chave, teto, conta }) {
  const fila = itens.slice().sort((x, y) => ordemIa(sem, x.p.accountId) - ordemIa(sem, y.p.accountId));
  const fim = Date.now() + teto; let i = 0; let seguidas = 0; let fechada = false; let respondidas = 0;
  const aberto = () => !fechada && i < fila.length && seguidas < LEMB_IA.FALHAS_SEGUIDAS && Date.now() < fim;
  const trabalha = async () => {
    while (aberto()) {
      const item = fila[i]; i += 1; conta.tentadas += 1;
      try {
        const out = await LEMB_DEPS.ia(chave, null, { system: MTP_IA_SISTEMA, schema: MTP_IA_SCHEMA, prompt: mtpIaPrompt(item.fatos) },
          { timeoutMs: Math.max(1, Math.min(LEMB_IA.CHAMADA_MS, fim - Date.now())) });
        if (fechada) return;
        respondidas += 1; seguidas = 0;
        const v = mtpIaValida(out && out.texto, item.fatos);
        if (v.ok) { item.ia = v.texto; conta.ok += 1; } else { conta.recusadas += 1; conta.motivos[v.motivo] = (conta.motivos[v.motivo] || 0) + 1; }
      } catch (e) {
        if (fechada) return;
        respondidas += 1; conta.falhas += 1;
        if (!/^(TimeoutError|AbortError)$/.test(String(e && e.name))) seguidas += 1;
      }
    }
  };
  let timer;
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(LEMB_IA.PAR, fila.length) }, trabalha)),
    new Promise((ok) => { timer = setTimeout(ok, teto + LEMB_IA.FOLGA_MS); }),
  ]);
  clearTimeout(timer);
  fechada = true;
  const semChamada = fila.length - i;
  conta.semTempo += conta.tentadas - respondidas;
  if (seguidas >= LEMB_IA.FALHAS_SEGUIDAS) conta.puladas += semChamada; else conta.semTempo += semChamada;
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
 * A rodada do resumo semanal. → só CONTAGENS { feito, alvos, enviados, falhas, restam, semMeta, motivo?, erro?, previa?, sem?, ia? } — nenhum nome.
 *   ia (só com o parágrafo ligado pelo time) = { chave, tentadas, ok, reusadas, recusadas, falhas, semTempo, puladas (disjuntor), motivos, comParagrafo }: não muda
 *   `falhas` (que é de ENVIO), `restam` nem o cursor.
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
    const iaLigada = L.resumo.ia === true; const iaChave = iaLigada ? LEMB_DEPS.iaChave() : '';
    const [pessoas, prefs] = await Promise.all([LEMB_DEPS.usuarios(), lembLePrefs(sb)]);
    const marcadas = {};   // o que qualquer dia já gravou desta semana (a recuperação de segunda enxerga as marcas de sexta)
    recentes.filter((r) => r.sem === sem).reverse().forEach((r) => Object.assign(marcadas, r.p));
    const publico = discPublico(cfg, pessoas, hoje).filter((p) => !lembForaVigencia(cfg, p.a, hoje)
      && lembPrefsLimpa(objeto(prefs)[p.a]).resumo.on !== false && marcavel(marcadas[p.a]));
    if (dry) return { feito: true, dry: true, sem, alvos: publico.length, enviados: 0, falhas: 0, restam: 0, previa: LEMB_MSGS.resumo({ nome: 'Pessoa Exemplo' }, painel, { ia: iaLigada && !!iaChave }).teams,
      ...(iaLigada ? { ia: { chave: !!iaChave } } : {}) };
    if (!publico.length) return { feito: true, sem, alvos: 0, enviados: 0, falhas: 0, restam: 0, semMeta: 0 };
    const canais = LEMB_DEPS.canais();
    if (!canais.teams && !canais.push) return { feito: false, sem, semCanal: true, alvos: publico.length, enviados: 0, falhas: 0, restam: publico.length, motivo: 'nenhum canal configurado (TEAMS_DM_WEBHOOK_URL e VAPID) — ninguém foi marcado' };
    const tempo = await LEMB_DEPS.tempo(sem, ate, { comentarios: true });
    const wls = (tempo && Array.isArray(tempo.worklogs)) ? tempo.worklogs : [];
    const porPessoa = {}; wls.forEach((w) => { if (w && w.a) (porPessoa[w.a] = porPessoa[w.a] || []).push(w); });
    const porSem = marcasPorSemana(recentes);
    const daAnterior = objeto(porSem[addDias(sem, -7)]);   // só a semana IMEDIATAMENTE anterior: resumo mais velho não é "semana passada"
    const fila = []; let semMeta = 0;
    publico.forEach((p) => {
      const r = mtpResumoSemana({ a: p.a, worklogs: porPessoa[p.a] || [], projetos: (tempo && tempo.projetos) || {}, resumos: (tempo && tempo.resumos) || {}, cfg, seg: sem, ate });
      if (r.metaSeg <= 0) { semMeta += 1; return; }
      const ant = objeto(Object.hasOwn(daAnterior, p.a) ? daAnterior[p.a] : null).nota;
      fila.push({ p: { accountId: p.a, nome: p.nome, email: String(((pessoas || {})[p.a] || {}).email || '').toLowerCase() }, r, ant,
        tend: mtpTendencia(sem, atualDe(r), marcasDaPessoa(porSem, p.a)), ia: '' });
    });
    const conta = { chave: !!iaChave, tentadas: 0, ok: 0, reusadas: 0, recusadas: 0, falhas: 0, semTempo: 0, puladas: 0, motivos: {}, comParagrafo: 0 };
    if (iaChave) {
      try {
        const pedir = [];
        fila.forEach((f) => {
          const a = f.p.accountId;
          if (!f.r.nApont || lembPrefsLimpa(objeto(prefs)[a]).resumo.ia === false) return;
          f.fatos = mtpIaFatos(f.r, f.tend, f.ant);
          f.iaf = fatosImpressao(f.fatos);
          const antes = objeto(marcadas[a]);   // reenvio: o parágrafo da 1ª tentativa só vale se foi escrito a partir dos MESMOS fatos
          const guardado = antes.iaf === f.iaf ? mtpIaValida(antes.ia, f.fatos) : { ok: false };
          if (guardado.ok) { f.ia = guardado.texto; conta.reusadas += 1; } else pedir.push(f);
        });
        const sobra = LEMB_RESUMO_ORC_MS - (Date.now() - t0) - Math.ceil(fila.length / LEMB_RESUMO_LOTE) * LEMB_IA.GRUPO_EST_MS - LEMB_IA.FOLGA_MS;   // o envio de TODOS é reservado primeiro
        const teto = Math.min(LEMB_IA.ONDA_MS, sobra);
        if (pedir.length && teto < LEMB_IA.MIN_MS) conta.semTempo += pedir.length;
        else if (pedir.length) await lembResumoIaOnda({ itens: pedir, sem, chave: iaChave, teto, conta });
      } catch (e) { /* a IA nunca impede o envio: quem ficou sem parágrafo recebe só os números */ }
    }
    fila.forEach((f) => { f.msg = mtpResumoMsg(f.r, f.p.nome, painel, f.ant, { tend: f.tend, ia: f.ia }); });
    let enviados = 0; let falhas = 0; let semResposta = 0; let i = 0;
    while (i < fila.length && Date.now() - t0 < LEMB_RESUMO_ORC_MS) {
      const grupo = fila.slice(i, i + LEMB_RESUMO_LOTE); i += LEMB_RESUMO_LOTE;
      const dados = {}; grupo.forEach((f) => { dados[f.p.accountId] = { h: Math.round(f.r.segundos / 360) / 10, nota: f.r.nota, s: f.r.segundos, ms: f.r.metaSeg, pct: f.r.pct, ...(f.ia ? { ia: f.ia, iaf: f.iaf } : {}) }; });
      const ids = new Set(await lembReivindica(sb, hoje, 'resumo', grupo.map((f) => f.p.accountId), { sem, dados, previas: marcadas }));
      const aceitos = grupo.filter((f) => ids.has(f.p.accountId));
      if (!aceitos.length) continue;
      conta.comParagrafo += aceitos.filter((f) => f.ia).length;
      const msgs = new Map(aceitos.map((f) => [f.p.accountId, f.msg]));
      let rn;
      try { rn = await LEMB_DEPS.notifica(aceitos.map((f) => ({ ...f.p })), (p) => msgs.get(p.accountId).teams, { tipo: 'lembretes', push: (p) => msgs.get(p.accountId).push, sb }); }
      catch (e) { rn = { teams: { falhasIds: aceitos.map((f) => f.p.accountId) }, push: null }; }
      const t = rn ? rn.teams : null; const falhou = new Set((t && t.falhasIds) || []);
      const resultados = {};
      aceitos.forEach((f) => { resultados[f.p.accountId] = lembResultado(f.p, t, rn && rn.push, canais, falhou); });
      await lembConfirma(sb, hoje, 'resumo', resultados, { sem });
      Object.values(resultados).forEach((x) => { if (x === true) enviados += 1; else if (x === false) falhas += 1; else semResposta += 1; });
    }
    await lembPoda(sb, hoje);
    return { feito: true, sem, alvos: fila.length, enviados, falhas, restam: Math.max(0, fila.length - i), semMeta, ...(semResposta ? { semResposta } : {}), ...(iaLigada ? { ia: conta } : {}) };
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
 * GET → { ok, prefs, time:{plano:{ativo,hora}, fim:{ativo,hora,limiarH}, resumo:{ativo,hora}}, tipos, canais:{teams,push}, ia:{chave:bool} }
 * POST {acao:'prefs', prefs}  → { ok, prefs }            (só a PRÓPRIA linha; hora fora da lista = 400)
 * POST {acao:'testar', qual}  → { ok, teams, push }      (o exemplo vai só para quem pede; ignora estado e preferências; 1 por minuto; {ia:true} = com o parágrafo fixo de exemplo)
 * POST {acao:'hist'}          → { ok, sem, semanas:[{sem, rot, tem, horas, meta, pct, nota} × 4], ia, entregue, enviadoEm }   (só as marcas de quem pede, como foram
 *                                enviadas; nunca recebeu = sem:'' e semanas:[]; horas/meta '' e pct/nota null = sem dado)
 */
export async function lembAtende({ metodo, corpo, quem, ctx, cfg, painel }) {
  try {
    if (!quem || !lembIdValida(quem.accountId)) return { status: 401, corpo: { ok: false, erro: 'Sem accountId no Jira.' } };
    const canais = LEMB_DEPS.canais();
    if (metodo === 'GET') {
      const L = lembCfg(cfg);
      const prefs = await lembLePrefsDe(ctx, quem.accountId);
      return { status: 200, corpo: { ok: true, prefs, time: Object.fromEntries(Object.keys(LEMB_TIPOS).map((k) => [k, L[k]])), tipos: lembTiposPublico(), canais, ia: { chave: !!LEMB_DEPS.iaChave() } } };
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
      if (!LEMB_TIPOS[qual]) return { status: 400, corpo: { ok: false, erro: 'Use qual: plano, fim ou resumo.' } };
      if (typeof LEMB_MSGS[qual] !== 'function') return { status: 400, corpo: { ok: false, erro: 'Este lembrete ainda não tem mensagem de exemplo.' } };
      if (!canais.teams && !canais.push) return { status: 200, corpo: { ok: false, teams: null, push: null, erro: 'Nenhum canal configurado no servidor (faltam o fluxo de mensagem direta do Teams e as chaves de notificação).' } };
      const ult = _teste.get(quem.accountId) || 0;
      if (Date.now() - ult < 60000) return { status: 429, corpo: { ok: false, erro: 'Um teste por minuto — aguarde um instante.' } };
      _teste.set(quem.accountId, Date.now());
      if (_teste.size > 500) for (const k of _teste.keys()) { _teste.delete(k); if (_teste.size <= 250) break; }
      const m = LEMB_MSGS[qual]({ nome: quem.nome }, painel, { ia: b.ia === true });
      const exemplo = { ...m.teams, titulo: `🧪 Exemplo — ${m.teams.titulo}` };
      const r = await LEMB_DEPS.notifica([{ accountId: quem.accountId, nome: quem.nome, email: String(quem.email || '').toLowerCase() }], () => exemplo,
        { tipo: 'teste', push: () => ({ ...m.push, titulo: `🧪 ${m.push.titulo}`, tag: 'lemb-teste' }), sb: ctx });
      const teamsOk = !!(r && r.teams && r.teams.enviados > 0); const pushOk = !!(r && r.push && r.push.enviados > 0);
      return { status: 200, corpo: { ok: teamsOk || pushOk, teams: r && r.teams ? { enviados: r.teams.enviados || 0 } : null, push: r && r.push ? { enviados: r.push.enviados || 0 } : null,
        ...((teamsOk || pushOk) ? {} : { erro: 'O exemplo não chegou — confira o seu e-mail no Jira e as notificações do aparelho.' }) } };
    }
    if (acao === 'hist') {
      const minhas = marcasDaPessoa(marcasPorSemana(await lembResumosRecentes(ctx)), quem.accountId);
      const sem = Object.keys(minhas).sort().at(-1) || '';
      if (!sem) return { status: 200, corpo: { ok: true, sem: '', semanas: [], ia: '', entregue: false, enviadoEm: '' } };
      const m = objeto(minhas[sem]);
      const semanas = mtpTendencia(sem, null, minhas).semanas.map((w) => ({ sem: w.sem, rot: `${w.sem.slice(8, 10)}/${w.sem.slice(5, 7)}`, tem: w.tem,
        horas: w.tem ? mtpFmtH(w.s) : '', meta: w.ms !== null ? mtpFmtH(w.ms) : '', pct: w.pct, nota: w.nota }));
      return { status: 200, corpo: { ok: true, sem, semanas, ia: typeof m.ia === 'string' ? m.ia : '', entregue: m.ok === true, enviadoEm: String(m.em || '') } };
    }
    return { status: 400, corpo: { ok: false, erro: 'Ação desconhecida — use prefs, testar ou hist.' } };
  } catch (e) {
    return { status: 502, corpo: { ok: false, erro: `Não consegui acessar o banco: ${String(e && e.message ? e.message : e).slice(0, 200)}` } };
  }
}
