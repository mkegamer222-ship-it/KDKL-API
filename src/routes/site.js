'use strict';

const path = require('node:path');
const express = require('express');
const config = require('../config');
const { rota, basePublica, jsonCacheavel } = require('../lib/http');
const { construirOpenAPI } = require('../docs/openapi');

const router = express.Router();

const PAGINAS = {
  '/': 'index.html',
  '/doc': 'doc.html',
  '/docs': 'doc.html',
  '/status': 'status.html',
  '/demo': 'demo.html',
};

const CABECALHOS_PAGINA = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self' https:",
    "frame-src 'self' https:",
    "media-src 'self' https: blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Cache-Control': 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400',
};

/** Cache de estáticos pensado para CDN: imutável quando a URL é versionada. */
function cacheEstatico(req, res, next) {
  if (req.query.v) {
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
  } else {
    res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800');
  }
  res.set('X-Content-Type-Options', 'nosniff');
  next();
}

router.use(
  '/assets',
  cacheEstatico,
  express.static(path.join(config.pastaPublica, 'assets'), {
    etag: true,
    lastModified: true,
    cacheControl: false,
    maxAge: 0,
    dotfiles: 'ignore',
  }),
);

router.get(
  '/openapi.json',
  rota((req, res) => {
    jsonCacheavel(req, res, construirOpenAPI(basePublica(req)), { sMaxAge: 3600, swr: 86_400 });
  }),
);

for (const [rota_, arquivo] of Object.entries(PAGINAS)) {
  router.get(
    rota_,
    rota((req, res) => {
      res.set(CABECALHOS_PAGINA);
      res.sendFile(path.join(config.pastaPublica, arquivo), { etag: true, lastModified: true });
    }),
  );
}

router.get(
  '/favicon.ico',
  rota((req, res) => {
    res.set('Cache-Control', 'public, max-age=604800');
    res.type('image/svg+xml').sendFile(path.join(config.pastaPublica, 'assets', 'art', 'marca.svg'));
  }),
);

// Catálogo e player não fazem sentido para buscadores; as páginas de docs, sim.
router.get(
  '/robots.txt',
  rota((req, res) => {
    res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    res.type('text/plain').send(
      ['User-agent: *', 'Disallow: /embed/', 'Disallow: /v1/', 'Allow: /$', 'Allow: /doc', 'Allow: /demo', 'Allow: /status', ''].join('\n'),
    );
  }),
);

module.exports = router;
