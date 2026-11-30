'use strict';

/**
 * Regras que obrigam o uso do player dentro de um iframe.
 *
 * São verificações independentes: token assinado, contexto de navegação
 * (`Sec-Fetch-Dest`), referenciador autorizado e CSP `frame-ancestors`.
 * Se qualquer uma falhar, o player não recebe nenhum endereço de mídia.
 */

const config = require('../config');
const origens = require('./origins');
const { verificarToken } = require('./tokens');

/**
 * @returns {{ok: boolean, motivo?: string, detalhe?: string, payload?: object, origem?: string}}
 */
function analisar(req, { origemPropria = null, exigirToken = true, contexto = true } = {}) {
  const destino = (req.get('sec-fetch-dest') || '').toLowerCase();
  const referer = req.get('referer') || '';
  const origemRef = origens.origemDeReferencia(req);

  let payload = null;
  if (exigirToken) {
    const token = req.params?.token || req.query?.sessao || '';
    const verificado = verificarToken(token);
    if (!verificado.ok) {
      return { ok: false, motivo: verificado.codigo, detalhe: verificado.mensagem, origem: origemRef };
    }
    payload = verificado.payload;
  }

  // 1) O documento precisa ter sido carregado como iframe. O próprio player,
  //    já dentro do iframe, chama a API com `dest: empty` + `site: same-origin`.
  //    Qualquer outro contexto (navegação direta, fetch de outro site) falha.
  const sitio = (req.get('sec-fetch-site') || '').toLowerCase();
  const emIframe = destino === 'iframe';
  const chamadaDoPlayer =
    destino === 'empty' && (sitio === 'same-origin' || sitio === 'same-site');
  const semCabecalhos = !destino && config.permitirSemCabecalhos;

  if (contexto && config.iframeObrigatorio && !emIframe && !chamadaDoPlayer && !semCabecalhos) {
    const detalhe = !destino
      ? 'Este player só funciona embutido em um <iframe>: a requisição não trouxe o contexto de navegação esperado.'
      : `Este player só funciona embutido em um <iframe> (contexto atual: ${destino}).`;
    return { ok: false, motivo: 'iframe_obrigatorio', detalhe, origem: origemRef, payload };
  }

  // 2) A origem que embute precisa estar autorizada.
  if (origemRef) {
    const autorizada =
      origens.permitida(origemRef, origemPropria) ||
      (payload?.o && payload.o === origemRef);
    if (!autorizada) {
      return {
        ok: false,
        motivo: 'origem_nao_autorizada',
        detalhe: `A origem ${origemRef} não está autorizada a embutir este player.`,
        origem: origemRef,
        payload,
      };
    }
  } else if (!config.qualquerOrigem) {
    // Sem referenciador não há como validar quem embute → bloqueia.
    return {
      ok: false,
      motivo: 'origem_ausente',
      detalhe:
        'A página que embute precisa enviar o cabeçalho Referer. Evite rel="noreferrer" ou a política "no-referrer".',
      origem: null,
      payload,
    };
  }

  return { ok: true, payload, origem: origemRef };
}

/** Cabeçalhos de segurança do documento do player (e das páginas estáticas). */
function headersPlayer(res, { origemPropria = null } = {}) {
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https:",
    "worker-src 'self' blob:",
    `frame-ancestors ${origens.frameAncestors(origemPropria)}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  res.set({
    'Content-Security-Policy': csp,
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'fullscreen=(self), picture-in-picture=(self), autoplay=(self)',
    'Cache-Control': 'private, no-store',
  });
}

module.exports = { analisar, headersPlayer };
