// GET /api/tempo?janela=hoje|7d|30d|...   (ou ?desde=YYYY-MM-DD&ate=YYYY-MM-DD)
// Lê os apontamentos de horas do Clockwork (Pro) na janela, enriquece cada worklog
// com projeto/categoria/tipo via Jira e classifica faturável vs não-faturável.
import {
  rangeFor, normalizaJanela, worklogsEnriquecidos, json,
} from './_lib/util.js';
import { medeResposta, cacheLe, cacheGrava } from './_lib/marcas.js';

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
    const cached = await cacheLe(ctx, ck, !!(req.query && req.query.nocache === '1'));
    if (cached) return json(res, 200, cached);

    const enr = await worklogsEnriquecidos(r.startDate, r.endDate, { comentarios });
    const payload = {
      meta: { ...r, totalWorklogs: enr.worklogs.length, comentarios, truncado: !!enr.truncado },
      pessoas: enr.pessoas,
      projetos: enr.projetos,
      resumos: enr.resumos,
      infos: enr.infos,
      chamados: enr.chamados,   // 🧩 tipo/faturável/ticket pai por chave (apuração do AMS por ticket principal)
      worklogs: enr.worklogs,
    };
    return json(res, 200, await cacheGrava(ctx, ck, payload));
  } catch (err) {
    return json(res, 500, { erro: String(err && err.message ? err.message : err) });
  }
}
