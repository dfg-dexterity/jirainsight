// GET /api/tempo?janela=hoje|7d|30d|...   (ou ?desde=YYYY-MM-DD&ate=YYYY-MM-DD)
// Lê os apontamentos de horas do Clockwork (Pro) na janela, enriquece cada worklog
// com projeto/categoria/tipo via Jira e classifica faturável vs não-faturável.
// &proj=A,B (opcional): só as horas desses projetos — só os tickets deles são consultados no Jira; `meta.proj` diz o recorte.
// Erros: 504 { codigo:'prazo' } · 503 'limite' · 502 'rede' · 500 { erro } nos demais (api/_lib/rede.js › erroHttp).
import {
  rangeFor, normalizaJanela, worklogsEnriquecidos, recortaPorProjeto, chavesDeProjeto, json,
} from './_lib/util.js';
import { medeResposta, cacheLe, cacheOuCalcula, ctlDaRota } from './_lib/marcas.js';
import { erroHttp } from './_lib/rede.js';

const monta = (meta, enr) => ({
  meta,
  pessoas: enr.pessoas,
  projetos: enr.projetos,
  resumos: enr.resumos,
  infos: enr.infos,
  chamados: enr.chamados,   // 🧩 tipo/faturável/ticket pai por chave (apuração do AMS por ticket principal)
  worklogs: enr.worklogs,
});

export default async function handler(req, res) {
  // 🏷 marcas de mudança (api/_lib/marcas.js): o cache só vale se nasceu depois da última marca de `horas` + folga.
  const ctx = medeResposta(res, { tipo: 'horas' });
  try {
    // Intervalo: janela predefinida (padrão) OU intervalo livre desde/ate (usado pela
    // apuração de AMS, que precisa do trimestre vigente independentemente do período da tela).
    const RE_D = /^\d{4}-\d{2}-\d{2}$/;
    const desde = String((req.query && req.query.desde) || '');
    const ate = String((req.query && req.query.ate) || '');
    // ?comentarios=1 inclui o texto do comentário de cada apontamento (campo `c`) —
    // cache à parte, porque o payload fica maior.
    const comentarios = String((req.query && req.query.comentarios) || '') === '1';
    let r, ck;
    if (RE_D.test(desde) && RE_D.test(ate) && desde <= ate
        && (new Date(ate) - new Date(desde)) <= 400 * 86400000) {
      r = {
        janela: 'custom', startDate: desde, endDate: ate,
        startISO: `${desde}T00:00:00-03:00`, endISO: `${ate}T23:59:59-03:00`,
        geradoEm: new Date().toISOString(),
      };
      ck = `tempo:custom:${desde}:${ate}`;
    } else {
      const janela = normalizaJanela((req.query && req.query.janela) || '7d');
      r = rangeFor(janela);
      ck = `tempo:${janela}`;
    }
    if (comentarios) ck += ':c';
    // ?nocache=1 força a leitura fresca (o resultado novo ainda alimenta o cache).
    const nocache = !!(req.query && req.query.nocache === '1');
    let projetos;
    if (req.query && req.query.proj !== undefined) {
      // Pediu projeto e nenhuma chave vale → 400: sem isto o recorte sumiria e viria o time inteiro por engano.
      try { projetos = chavesDeProjeto(String(req.query.proj).split(',')).sort(); }
      catch (e) { return json(res, 400, { erro: 'proj: nenhuma chave válida (ex.: ACME,BETA).' }); }
      const ckCheia = ck;
      ck += `:p=${projetos.join(',')}`;
      const cached = await cacheLe(ctx, ck, nocache);
      if (cached) return json(res, 200, cached);
      // A leitura do time inteiro já está no cache: recorta dela, sem ir às origens.
      const cheia = await cacheLe(ctx, ckCheia, nocache);
      if (cheia) {
        const enr = recortaPorProjeto(cheia, projetos);
        return json(res, 200, monta({ ...cheia.meta, totalWorklogs: enr.worklogs.length, proj: projetos }, enr));
      }
    }
    const payload = await cacheOuCalcula(ctx, ck, nocache, async () => {
      const ctl = ctlDaRota(ctx, 'TEMPO_ORCAMENTO_MS', 270000);   // abaixo dos 300 s da função (vercel.json)
      const enr = await worklogsEnriquecidos(r.startDate, r.endDate, { comentarios, ctl, projetos });
      return monta({ ...r, totalWorklogs: enr.worklogs.length, comentarios, truncado: !!enr.truncado, ...(projetos ? { proj: projetos } : {}) }, enr);
    });
    return json(res, 200, payload);
  } catch (err) {
    const { status, corpo } = erroHttp(err);
    return json(res, status, corpo);
  }
}
