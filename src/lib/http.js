'use strict';

/**
 * Utilitários HTTP: base pública derivada da requisição, respostas JSON com
 * ETag e cabeçalhos de cache pensados para CDN (pouca transferência de origem).
 */

const crypto = require('node:crypto');
const config = require('../config');

/** Host confiável: `x-forwarded-host` → `host`, sem espaços e sem barra. */
function hostDaRequisicao(req) {
  const bruto = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return bruto.replace(/\/+$/, '');
}

function protocoloDaRequisicao(req) {
  const encaminhado = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (encaminhado === 'http' || encaminhado === 'https') return encaminhado;
  if (req.protocol === 'http' || req.protocol === 'https') return req.protocol;
  return 'http';
}

/**
 * Base pública da API, identificada naturalmente pela requisição.
 * `PUBLIC_URL` existe apenas para casos em que o proxy reescreve o host.
 */
function basePublica(req) {
  if (config.urlPublica) return config.urlPublica;
  return `${protocoloDaRequisicao(req)}://${hostDaRequisicao(req)}`;
}

/** Origem (protocolo + host) da requisição. */
function origemDaRequisicao(req) {
  const base = basePublica(req);
  try {
    return new URL(base).origin;
  } catch {
    return base;
  }
}

function ipDoCliente(req) {
  const encaminhado = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return encaminhado || req.socket?.remoteAddress || 'desconhecido';
}

function origemDe(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** ETag fraco determinístico a partir do corpo serializado. */
function etagDe(corpo) {
  return `W/"${crypto.createHash('sha1').update(corpo).digest('base64url').slice(0, 27)}"`;
}

/**
 * Resposta JSON pública, cacheável na borda e revalidável por ETag.
 * `sMaxAge` é o tempo em segundos no CDN; `swr` mantém o dado servível
 * enquanto a origem revalida em segundo plano.
 */
function jsonCacheavel(req, res, dados, { status = 200, sMaxAge = config.cache.catalogo, swr = 600, maxAge = 0 } = {}) {
  const corpo = Buffer.from(JSON.stringify(dados));
  const etag = etagDe(corpo);

  res.set({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(corpo.length),
    ETag: etag,
    Vary: 'Accept-Encoding, Origin',
    'Cache-Control': `public, max-age=${maxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
  });

  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }
  res.status(status).end(corpo);
}

/** Resposta JSON privada (dados por credencial, sem cache de borda). */
function jsonPrivado(req, res, dados, { status = 200 } = {}) {
  const corpo = Buffer.from(JSON.stringify(dados));
  res.set({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(corpo.length),
    'Cache-Control': 'private, no-store',
    Vary: 'Accept-Encoding',
  });
  res.status(status).end(corpo);
}

/** Envolve um handler async e encaminha erros ao middleware central. */
function rota(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

module.exports = {
  basePublica,
  origemDaRequisicao,
  origemDe,
  hostDaRequisicao,
  ipDoCliente,
  etagDe,
  jsonCacheavel,
  jsonPrivado,
  rota,
};
