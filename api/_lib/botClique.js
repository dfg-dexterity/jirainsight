// 🖱 Botões do bot do Teams que respondem no próprio chat (R334) — o que é puro: as chaves, o botão, o token e quem clicou.
//
// DUAS CHAVES, as duas necessárias (faltou uma → o cartão sai com os links de sempre, api/_lib/botLink.js):
//   TEAMS_BOT_SUBMIT=1 (variável de ambiente)  +  "botoes":"chat" dentro de `bot`, mandado pelo fluxo ("sei devolver cliques").
//   Também é preciso `usuario.email` válido no pedido e um segredo de link. As variáveis são lidas a cada chamada.
//
// FORMATO v1
//   botão    { type:'Action.Submit', id:'hub-criar'|'hub-cancelar'|'hub-desistir', title, data:{ hubtok:<token com via:'chat'> } }
//            a resposta do pedido ganha `aguarda:true` quando o cartão tem um botão destes (o fluxo espera o clique).
//   pedido   POST /api/teams, Authorization: Bearer <TEAMS_BOT_SECRET, senão CRON_SECRET> (sem segredo configurado: 401)
//            { botclique:{ usuario:{ email, email2?, nome? }, dados:<data do botão ou o corpo inteiro do gatilho>, diag?:1 } }   (ou `tok` no lugar de `dados`)
//            `usuario` é o que o fluxo copia do campo da PLATAFORMA que diz quem respondeu: a ÚNICA fonte de identidade. Nunca se lê
//            identidade de dentro de `dados` (quem mexe no cliente escreve o que quiser ali).
//   resposta 200, no-store: { ok, estado, tipo?:'pv'|'cv', substitui, texto, key?, url?, diag?, type:'message', attachments:[<cartão>] }
//            substitui:true = troque o cartão original por este · false = não mexa no cartão (se quiser, publique `texto`).
//            Nunca traz e-mail, accountId, token nem segredo.
//
//   estado          ok     substitui  quando
//   feito           true   true       criou agora · já tinha sido criado · pedido de horas já lançado
//   feito           true   false      já confirmado, ainda criando (sem key)
//   cancelado       true   true       prévia cancelada · pedido de horas recusado
//   erro            false  true       o Jira recusou a criação · reivindicado há mais de 90 s e sem ticket (não sei se criou: conferir no Jira)
//   expirado        true   true       a prévia ou o pedido não existe mais
//   vencido         true   true       pv: o botão tem mais de 30 min e não há ticket deste pedido
//   vencido         true   false      cv: o botão tem mais de 30 min e o pedido CONTINUA no 📥 Inbox (é por lá que se confirma ou recusa)
//                                     botão vencido cujo pedido já se resolveu mostra o que houve (feito, cancelado, erro, expirado) e nada muda
//   outro           false  false      quem clicou não é quem pediu
//   sem-identidade  false  false      o fluxo não disse quem clicou
//   invalido        false  false      token ausente, adulterado ou de link
//   indisponivel    false  false      banco, Jira (quem clicou no pedido de horas) ou credenciais do bot fora
//   desligado       false  false      sem TEAMS_BOT_SUBMIT=1
//   diag            true   false      diag:1 — só nomes de caminhos de `dados`, nada muda
//
//   ordem das checagens: desligado → diag → sem token → assinatura e via:'chat' → identidade → DONO → vencido (só olha) → a ação DO TOKEN.
//   Só POST (405 nos demais); corpo que não é um objeto JSON = 400 antes de qualquer rota.
//   Nada muda antes da última, e quem não é o dono nunca troca o cartão de ninguém.
import { botLinkChave } from './botLink.js';

const TOK_MAX = 2000;
const RE_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const emailLimpo = (e) => {
  const t = typeof e === 'string' ? e.trim().toLowerCase() : '';
  return t.length <= 200 && RE_EMAIL.test(t) ? t : '';
};
const ehObj = (o) => !!o && typeof o === 'object';
const ehTok = (t) => typeof t === 'string' && !!t && t.length <= TOK_MAX;

export const botCliqueLigado = () => process.env.TEAMS_BOT_SUBMIT === '1';

/** O pedido do bot ({ texto, usuario, botoes }) recebe botões que respondem no chat? */
export function botCliqueModo(pedido) {
  return botCliqueLigado() && ehObj(pedido) && pedido.botoes === 'chat'
    && !!emailLimpo(pedido.usuario && pedido.usuario.email) && !!botLinkChave();
}

export const botCliqueAcao = (id, titulo, tok) => ({ type: 'Action.Submit', id, title: titulo, data: { hubtok: tok } });

// Onde está o `hubtok`: primeiro os lugares previstos, depois uma busca em largura (profundidade ≤ 5, ≤ 300 nós). O token é assinado: o
// lugar em que ele aparece não importa para a segurança.
const PREVISTOS = [[], ['data'], ['cardOutputs'], ['entity', 'cardOutputs']];
function achaTok(dados) {
  if (!ehObj(dados)) return { tok: '', caminho: '' };
  for (const c of PREVISTOS) {
    const o = c.reduce((x, k) => (ehObj(x) ? x[k] : null), dados);
    if (ehObj(o) && ehTok(o.hubtok)) return { tok: o.hubtok, caminho: [...c, 'hubtok'].join('.') };
  }
  const fila = [{ o: dados, c: [] }];
  for (let i = 0; i < fila.length && i < 300; i += 1) {
    const { o, c } = fila[i];
    if (ehTok(o.hubtok)) return { tok: o.hubtok, caminho: [...c.map(nomeSeguro), 'hubtok'].join('.') };
    if (c.length < 5) {
      for (const k of Object.keys(o)) {
        if (fila.length >= 300) break;
        if (ehObj(o[k])) fila.push({ o: o[k], c: [...c, k] });
      }
    }
  }
  return { tok: '', caminho: '' };
}

/** Acha o token nos dados do clique. → string | '' */
export function botCliqueTok(dados) { return achaTok(dados).tok; }

/** Quem clicou, SÓ a partir do objeto `usuario` do pedido. → { emails:[minúsculas, sem repetir, só o que parece e-mail], nome } */
export function botCliqueQuem(usuario) {
  const u = ehObj(usuario) ? usuario : {};
  return {
    emails: [...new Set([emailLimpo(u.email), emailLimpo(u.email2)].filter(Boolean))],
    nome: typeof u.nome === 'string' ? u.nome.trim().slice(0, 80) : '',
  };
}

// Um NOME de campo pode, em tese, ser um dado (mapa por e-mail, por conta, por token): nome com cara de identificador não sai — mais de 40
// caracteres, `@` ou `%40`, 4 algarismos ou mais, ou 12 ou mais dígitos hexadecimais seguidos (sem contar separadores).
function nomeSeguro(k) {
  const junto = k.replace(/[-_.:\s]/g, '');
  return k.length > 40 || /@|%40/.test(k) || (k.match(/\d/g) || []).length >= 4 || /[0-9a-f]{12}/i.test(junto) ? '(oculto)' : k;
}

/** Só NOMES de caminhos (≤ 60, profundidade ≤ 4, cada nome ≤ 40 caracteres) e onde o token foi achado. Nunca valores. */
export function botCliqueDiag(dados) {
  const chaves = [];
  const anda = (o, c) => {
    for (const k of Object.keys(o)) {
      if (chaves.length >= 60) return;
      const cam = [...c, nomeSeguro(k)];
      chaves.push(cam.join('.'));
      if (cam.length < 4 && ehObj(o[k])) anda(o[k], cam);
    }
  };
  if (ehObj(dados)) anda(dados, []);
  return { chaves, tok: achaTok(dados).caminho };
}
