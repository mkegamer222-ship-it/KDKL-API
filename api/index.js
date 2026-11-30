'use strict';

/**
 * Entrada serverless (Vercel).
 *
 * Exporta o app Express já montado, sem abrir porta. Todas as rotas — páginas,
 * API e player — são servidas por esta mesma função; os arquivos de
 * `public/` são incluídos no bundle via `vercel.json` (`includeFiles`).
 *
 * Para rodar como servidor tradicional, use `npm start` (server.js).
 */

const { criarApp } = require('../src/app');

const app = criarApp();

if (process.env.VERCEL && !process.env.EMBED_SECRET) {
  console.warn(
    '[kdkl-api] EMBED_SECRET não definido: usando segredo derivado do projeto. ' +
      'Defina EMBED_SECRET nas variáveis de ambiente para produção.',
  );
}

module.exports = app;
