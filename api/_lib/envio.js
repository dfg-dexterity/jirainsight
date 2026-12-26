// 📮 "Chegou, não chegou ou não dá para saber?" — a leitura ÚNICA do resultado de um POST ao Teams (canal ou mensagem direta), R004 (2026-12-26).
//
// REGRA: nenhuma mensagem se repete. Só se tenta de novo o que COM CERTEZA não chegou:
//   · HTTP de erro (a origem respondeu "não") e falha antes de o pedido sair (endereço não resolve, conexão recusada) = falhou;
//   · sem resposta — prazo estourado, conexão que caiu no meio, HTTP 408/504 (o caminho desistiu de esperar) = PODE TER CHEGADO: conta como feito e não se repete.
// Na dúvida, melhor perder um aviso do que mandar em dobro.
const NAO_SAIU = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'ERR_INVALID_URL',
  'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID']);

/** O `fetch` lançou: o pedido pode ter chegado mesmo assim? */
export function semRespostaErro(e) {
  const codigo = String((e && ((e.cause && e.cause.code) || e.code)) || '');
  return !NAO_SAIU.has(codigo);
}
/** A resposta é um "desisti de esperar" do caminho (o pedido pode ter sido entregue)? */
export const semRespostaStatus = (status) => status === 408 || status === 504;
