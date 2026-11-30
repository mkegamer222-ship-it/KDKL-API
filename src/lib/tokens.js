'use strict';

/**
 * Tokens de embed assinados com HMAC-SHA256.
 *
 * Formato: `v1.<payload em base64url>.<assinatura em base64url>`
 * O payload é público (não há segredo nele) — a assinatura garante que só a
 * API consegue emitir um embed, e o `exp` limita a validade.
 */

const crypto = require('node:crypto');
const config = require('../config');

const VERSAO = 'v1';

function assinar(payloadB64) {
  return crypto
    .createHmac('sha256', config.segredoSessao)
    .update(`${VERSAO}.${payloadB64}`)
    .digest('base64url');
}

/** Cria um token para um título/consumidor. */
function criarToken({ tituloId, temporada = null, episodio = null, origem = null, clienteId = null, servidor = null }) {
  const agora = Math.floor(Date.now() / 1000);
  const payload = {
    t: tituloId,
    te: temporada,
    ep: episodio,
    o: origem,
    c: clienteId,
    s: servidor,
    n: crypto.randomBytes(6).toString('base64url'),
    iat: agora,
    exp: agora + config.ttlEmbed,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { token: `${VERSAO}.${payloadB64}.${assinar(payloadB64)}`, payload };
}

/** Valida formato, assinatura e validade. Lança erro com código específico. */
function verificarToken(token, { agora = Math.floor(Date.now() / 1000) } = {}) {
  if (typeof token !== 'string' || token.length > 4096) {
    return { ok: false, codigo: 'token_invalido', mensagem: 'Token de embed inválido.' };
  }
  const partes = token.split('.');
  if (partes.length !== 3 || partes[0] !== VERSAO) {
    return { ok: false, codigo: 'token_invalido', mensagem: 'Token de embed inválido.' };
  }
  const [, payloadB64, assinatura] = partes;
  const esperada = assinar(payloadB64);
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, codigo: 'token_invalido', mensagem: 'Assinatura do embed não confere.' };
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, codigo: 'token_invalido', mensagem: 'Payload do embed ilegível.' };
  }
  if (!payload || typeof payload.t !== 'string') {
    return { ok: false, codigo: 'token_invalido', mensagem: 'Payload do embed incompleto.' };
  }
  if (!Number.isFinite(payload.exp) || payload.exp < agora) {
    return { ok: false, codigo: 'token_expirado', mensagem: 'Este embed expirou. Solicite um novo em /v1/tocar.' };
  }
  return { ok: true, payload };
}

module.exports = { criarToken, verificarToken };
