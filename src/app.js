'use strict';

const path = require('node:path');
const express = require('express');
const compression = require('compression');

const config = require('./config');
const metrics = require('./lib/metrics');
const { criarLimitador } = require('./lib/ratelimit');
const { ApiError } = require('./lib/errors');

const catalogRoutes = require('./routes/catalog');
const playbackRoutes = require('./routes/playback');
const libraryRoutes = require('./routes/library');
const systemRoutes = require('./routes/system');
const adminRoutes = require('./routes/admin');
const embedRoutes = require('./routes/embed');
const siteRoutes = require('./routes/site');

function criarApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.confiarNoProxy);
  app.set('etag', 'weak');

  // ---------------------------------------------------------------- básico
  app.use((req, res, next) => {
    const inicio = process.hrtime.bigint();
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    res.on('finish', () => {
      const duracao = Number(process.hrtime.bigint() - inicio) / 1e6;
      metrics.registrarRequisicao(req, res, duracao);
      if (config.modoAberto && process.env.LOG_QUIETO !== '1' && duracao > 1500) {
        console.log(`[lento] ${req.method} ${req.originalUrl} ${duracao.toFixed(0)}ms`);
      }
    });
    next();
  });

  app.use(compression({ threshold: 1024 }));

  // CORS: reflete a origem e libera cabeçalhos usados pela API.
  app.use((req, res, next) => {
    const origem = req.get('origin');
    res.set('Vary', 'Origin, Accept-Encoding');
    res.set('Access-Control-Allow-Origin', origem || '*');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-API-Key, X-Sessao, X-Admin-Token',
    );
    res.set('Access-Control-Expose-Headers', 'RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, ETag');
    res.set('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.use(express.json({ limit: '128kb', strict: false }));

  // -------------------------------------------------------------- api /v1
  const limiteGeral = criarLimitador({ max: config.limite.geral, nome: 'geral' });
  const limiteReproducao = criarLimitador({ max: config.limite.reproducao, nome: 'play' });

  app.use('/v1/admin', adminRoutes);
  app.use('/v1/tocar', limiteReproducao);
  app.use('/v1', limiteGeral, catalogRoutes, playbackRoutes, libraryRoutes, systemRoutes);

  // ------------------------------------------------------------ player
  app.use('/embed', embedRoutes);

  // -------------------------------------------------------------- site
  app.use('/', siteRoutes);

  // ------------------------------------------------------------ 404 / 500
  app.use((req, res, next) => {
    if (req.accepts(['html', 'json']) === 'json' || req.path.startsWith('/v1')) {
      return res.status(404).json({
        erro: { codigo: 'nao_encontrado', mensagem: `Rota ${req.method} ${req.path} não existe.`, status: 404 },
      });
    }
    res.status(404).sendFile(path.join(config.pastaPublica, '404.html'));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((falha, req, res, next) => {
    if (falha instanceof ApiError) {
      return res.status(falha.status).json(falha.paraJSON());
    }
    if (falha?.type === 'entity.parse.failed') {
      return res.status(400).json({
        erro: { codigo: 'json_invalido', mensagem: 'O corpo da requisição não é um JSON válido.', status: 400 },
      });
    }
    if (falha?.type === 'entity.too.large') {
      return res.status(413).json({
        erro: { codigo: 'corpo_grande', mensagem: 'Corpo maior que 128 KB.', status: 413 },
      });
    }
    console.error('[erro]', falha);
    if (req.path.startsWith('/v1') || req.accepts(['html', 'json']) === 'json') {
      return res.status(500).json({
        erro: { codigo: 'erro_interno', mensagem: 'Erro interno inesperado.', status: 500 },
      });
    }
    res.status(500).type('html').send('<h1>500</h1><p>Erro interno inesperado.</p>');
  });

  return app;
}

module.exports = { criarApp };
