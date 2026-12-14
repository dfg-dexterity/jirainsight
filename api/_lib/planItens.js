// 📋 Itens do planejamento semanal (📋 Meu Planejamento) — fonte ÚNICA do teto de atividades por semana e da leitura dos itens.
//
// Teto: PLAN_MAX_ITENS atividades por plano (uma pessoa, uma semana). Era 80 até 2026-12-14 — GitHub #273: quem rateia o tempo em
// muitas atividades pequenas passava de 80 e o plano não salvava. O painel repete o número em MP_MAX_ITENS (public/js/04) para avisar
// ANTES de acrescentar; mexeu aqui, mexa lá.
//
// Leitura em páginas: o PostgREST do Supabase corta TODA resposta no "Max rows" do projeto (padrão 1000), sem erro e sem aviso. Ler
// os itens de vários planos de uma vez (📊 Planejamento do time, ⏱ Horas do 📋 Status report, foto de sexta, KPIs do time) perdia
// atividades em silêncio quando o time somava mais que isso no recorte. Cada página pede a contagem exata (`Prefer: count=exact`, que
// volta no Content-Range "0-999/1234") e o laço para quando leu o total; sem o cabeçalho, para na primeira página vazia. A ordem
// (plano · data · ordem · id) é estável, então o offset não pula nem repete item entre páginas.
//   • Os ids vão em grupos de PLAN_IDS_POR_PEDIDO (a URL do `in.(…)` não cresce sem limite num relatório de muitas semanas).
//   • 416 depois da 1ª página = alguém salvou um plano no meio da leitura (o offset passou do novo total): a leitura do grupo recomeça
//     UMA vez; de novo, lança. Página que falha lança — nunca devolve uma lista pela metade como se fosse inteira.
export const PLAN_MAX_ITENS = 300;
export const PLAN_PAGINA = 1000;
export const PLAN_IDS_POR_PEDIDO = 100;
const PLAN_PAGINAS_MAX = 200;   // teto de segurança do laço (200 mil itens por grupo)

/** Total de "0-999/1234" → 1234; "*\/0" → 0; sem o total → null. */
export function planTotalDoRange(cr) {
  const m = /\/(\d+)\s*$/.exec(String(cr || ''));
  return m ? Number(m[1]) : null;
}

async function leGrupo(f, { base, headers, tabela, ids, select }) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const out = [];
    let total = null; let recomeca = false;
    for (let pag = 0; pag < PLAN_PAGINAS_MAX; pag++) {
      const url = `${base}/rest/v1/${tabela}?planejamento_id=in.(${ids.map(encodeURIComponent).join(',')})&select=${select}`
        + `&order=planejamento_id.asc,data.asc,ordem.asc,id.asc&limit=${PLAN_PAGINA}&offset=${out.length}`;
      const r = await f(url, { headers: { ...(headers || {}), Prefer: 'count=exact' } });
      if (r.status === 416 && pag > 0 && tentativa === 0) { recomeca = true; break; }
      if (!r.ok) throw new Error(`Supabase ${r.status} (itens do planejamento): ${String(await r.text()).slice(0, 200)}`);
      const pg = await r.json();
      if (total == null) total = planTotalDoRange(r.headers && typeof r.headers.get === 'function' ? r.headers.get('content-range') : '');
      if (!Array.isArray(pg) || !pg.length) break;
      out.push(...pg);
      if (total != null && out.length >= total) break;
    }
    if (!recomeca) return out;
  }
  return [];   // inalcançável: a 2ª tentativa nunca recomeça (lança ou devolve)
}

/**
 * Itens de um ou mais planos, TODOS (paginado). `select` = colunas do PostgREST. Lança com a mensagem do Supabase se uma página falhar.
 */
export async function planItensLe({ base, headers, ids, select, tabela = 'jirainsight_plan_itens', fetchFn }) {
  const lista = [...new Set((ids || []).map((x) => String(x || '')).filter(Boolean))];
  if (!lista.length) return [];
  const f = fetchFn || fetch;
  const out = [];
  for (let i = 0; i < lista.length; i += PLAN_IDS_POR_PEDIDO) {
    out.push(...await leGrupo(f, { base, headers, tabela, ids: lista.slice(i, i + PLAN_IDS_POR_PEDIDO), select }));
  }
  return out;
}
