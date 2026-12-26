// Supabase falso em memória (PostgREST mínimo, só a tabela de linhas {id,data,updated_at}) para os testes de servidor.
// Fábrica: criaSbFalso({ base, projecao }) → { fetch, rows (Map id → {id,data,updated_at}), chamadas, falhar, hook }.
//   projecao:false  → ignora `select=n:data->n,…` (devolve só as colunas simples), para testar a queda do acoesConta.
//   falhar:(metodo, caminho)=>bool → responde 500.
//   hook:(metodo, caminho)=>Promise|void → roda ANTES de responder (simula outra gravação no meio).
// Entende: id=eq. · id=like. (`*` curinga; `_` TAMBÉM é curinga, como no Postgres) · id=in.(…) · id=gte./lte./lt./gt. · updated_at=eq./is.null ·
// select (colunas, `x:data->y`, `x:data->>y`, data) · order=id.asc|desc · limit · POST (on_conflict + resolution=ignore-duplicates) · PATCH · DELETE ·
// Prefer: return=representation · resolution=merge-duplicates (upsert; acrescentado na T3).
export function criaSbFalso({ base = 'https://sb.falso', projecao = true } = {}) {
  const rows = new Map();
  const chamadas = [];
  const est = { rows, chamadas, projecao, falhar: null, hook: null, base };
  const resp = (status, corpo) => ({ ok: status >= 200 && status < 300, status, json: async () => corpo, text: async () => JSON.stringify(corpo) });
  // `\_` = underscore LITERAL (como o LIKE do Postgres com a barra invertida de escape); `_` solto = curinga de 1 caractere; `*`/`%` = qualquer coisa.
  const likeRe = (pad) => new RegExp('^' + [...decodeURIComponent(pad)].reduce((acc, ch, i, a) => {
    if (ch === '\\' && a[i + 1] === '_') return acc + '\u0000';
    const lit = acc.endsWith('\u0000') && ch === '_';
    if (lit) return acc.slice(0, -1) + '_';
    if (ch === '*' || ch === '%') return acc + '.*';
    if (ch === '_') return acc + '.';
    return acc + ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }, '') + '$');
  const filtra = (params) => {
    let lista = [...rows.values()];
    for (const [k, v] of params) {
      if (k === 'id') {
        if (v.startsWith('eq.')) lista = lista.filter((r) => r.id === decodeURIComponent(v.slice(3)));
        else if (v.startsWith('like.')) { const re = likeRe(v.slice(5)); lista = lista.filter((r) => re.test(r.id)); }
        else if (v.startsWith('in.(')) { const ids = v.slice(4, -1).split(',').map((x) => decodeURIComponent(x).replace(/^"|"$/g, '')); lista = lista.filter((r) => ids.includes(r.id)); }
        else if (v.startsWith('gte.')) lista = lista.filter((r) => r.id >= decodeURIComponent(v.slice(4)));
        else if (v.startsWith('lte.')) lista = lista.filter((r) => r.id <= decodeURIComponent(v.slice(4)));
        else if (v.startsWith('lt.')) lista = lista.filter((r) => r.id < decodeURIComponent(v.slice(3)));
        else if (v.startsWith('gt.')) lista = lista.filter((r) => r.id > decodeURIComponent(v.slice(3)));
      } else if (k === 'updated_at') {
        if (v === 'is.null') lista = lista.filter((r) => r.updated_at == null);
        else if (v.startsWith('eq.')) lista = lista.filter((r) => r.updated_at === decodeURIComponent(v.slice(3)));
      }
    }
    return lista;
  };
  const projeta = (r, select) => {
    if (!select) return r;
    const out = {};
    select.split(',').forEach((col) => {
      const m = /^(\w+):data->>?(\w+)$/.exec(col);
      if (m) { if (est.projecao) out[m[1]] = r.data == null ? null : r.data[m[2]]; return; }
      if (col === '*') Object.assign(out, r); else if (col in r) out[col] = r[col];
    });
    return out;
  };
  est.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (!String(url).startsWith(base)) return resp(404, {});
    const metodo = (opts.method || 'GET').toUpperCase();
    const caminho = u.pathname.replace('/rest/v1/', '') + u.search;
    chamadas.push({ metodo, caminho, corpo: opts.body ? JSON.parse(opts.body) : null });
    await new Promise((r) => setImmediate(r));
    if (est.hook) await est.hook(metodo, caminho);
    if (est.falhar && est.falhar(metodo, caminho)) return resp(500, { message: 'falha simulada' });
    const params = [...u.searchParams.entries()];
    const prefer = String((opts.headers && (opts.headers.Prefer || opts.headers.prefer)) || '');
    const quer = prefer.includes('return=representation');
    if (metodo === 'GET') {
      let lista = filtra(params);
      const ord = params.find(([k]) => k === 'order');
      if (ord) lista.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) * (ord[1].endsWith('desc') ? -1 : 1));
      const lim = Number((params.find(([k]) => k === 'limit') || [])[1]);
      const off = Number((params.find(([k]) => k === 'offset') || [])[1]) || 0;
      if (off > 0) lista = lista.slice(off);
      if (lim > 0) lista = lista.slice(0, lim);
      const sel = (params.find(([k]) => k === 'select') || [])[1];
      return resp(200, lista.map((r) => projeta(JSON.parse(JSON.stringify(r)), sel)));
    }
    if (metodo === 'POST') {
      const corpo = JSON.parse(opts.body || '[]');
      const ignora = prefer.includes('ignore-duplicates');
      const saida = [];
      for (const r of corpo) {
        if (rows.has(r.id)) {
          if (ignora) continue;
          if (prefer.includes('merge-duplicates')) { const ex = rows.get(r.id); ex.data = JSON.parse(JSON.stringify(r.data)); if ('updated_at' in r) ex.updated_at = r.updated_at == null ? null : r.updated_at; saida.push(ex); continue; }
          return resp(409, { message: 'duplicate' });
        }
        const nova = { id: r.id, data: JSON.parse(JSON.stringify(r.data)), updated_at: r.updated_at == null ? null : r.updated_at };
        rows.set(r.id, nova); saida.push(nova);
      }
      return resp(201, quer ? saida : []);
    }
    if (metodo === 'PATCH') {
      const corpo = JSON.parse(opts.body || '{}');
      const alvo = filtra(params);
      alvo.forEach((r) => { if ('data' in corpo) r.data = JSON.parse(JSON.stringify(corpo.data)); if ('updated_at' in corpo) r.updated_at = corpo.updated_at; });
      return resp(200, quer ? alvo.map((r) => JSON.parse(JSON.stringify(r))) : []);
    }
    if (metodo === 'DELETE') {
      const alvo = filtra(params);
      const copia = alvo.map((r) => JSON.parse(JSON.stringify(r)));
      alvo.forEach((r) => rows.delete(r.id));
      return quer ? resp(200, copia) : resp(204, []);   // Prefer: return=representation devolve as linhas apagadas (como o PostgREST)
    }
    return resp(405, {});
  };
  est.poe = (id, data, updated_at = new Date().toISOString()) => rows.set(id, { id, data, updated_at });
  return est;
}
