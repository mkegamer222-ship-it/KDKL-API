'use strict';

/**
 * Entrada serverless (Vercel).
 *
 * Exporta o app Express já montado, sem abrir porta. Todas as rotas — páginas,
 * API e player — são servidas por esta mesma função; os arquivos de `public/`
 * entram no bundle via `vercel.json` (`includeFiles`).
 *
 * Duas defesas pensadas para serverless:
 *  - se a montagem falhar, a função responde JSON com o motivo real (em vez do
 *    500 genérico) e registra o stack nos logs;
 *  - a URL é normalizada para o caso de a plataforma entregar o caminho já
 *    reescrito (`/api`, `/api/index`).
 *
 * Para rodar como servidor tradicional, use `npm start` (server.js).
 */

const fs = require('node:fs');
const path = require('node:path');

// Nunca deixe o processo morrer por uma exceção solta: em serverless isso vira
// o 500 genérico da plataforma, sem nenhuma pista do motivo.
process.on('uncaughtException', (erro) => {
  console.error('[kdkl-api] exceção não tratada:', erro);
});
process.on('unhandledRejection', (erro) => {
  console.error('[kdkl-api] promise rejeitada sem tratamento:', erro);
});

let app = null;
let erroDeInicializacao = null;

function montar() {
  const { criarApp } = require('../src/app');
  return criarApp();
}

try {
  app = montar();
} catch (erro) {
  erroDeInicializacao = erro;
  console.error('[kdkl-api] falha ao montar o app:', erro);
}

// Diagnóstico de bundle: avisa no log se o site não veio junto da função.
try {
  const config = require('../src/config');
  const essenciais = ['index.html', 'doc.html', 'player/index.html', 'assets/css/base.css'];
  const ausentes = essenciais.filter(
    (arquivo) => !fs.existsSync(path.join(config.pastaPublica, arquivo)),
  );
  if (ausentes.length) {
    console.error('[kdkl-api] arquivos públicos ausentes no bundle:', ausentes.join(', '));
  }
} catch {
  /* a falha principal já foi registrada acima */
}

if (process.env.VERCEL && !process.env.EMBED_SECRET) {
  console.warn(
    '[kdkl-api] EMBED_SECRET não definido: usando segredo derivado do projeto. ' +
      'Defina EMBED_SECRET nas variáveis de ambiente para produção.',
  );
}

/** Remove o prefixo que a plataforma pode acrescentar ao reescrever a rota. */
const PREFIXOS = ['/api/index.js', '/api/index', '/api'];

function normalizarUrl(url) {
  if (!url || url === '/') return '/';
  for (const prefixo of PREFIXOS) {
    if (url === prefixo || url === `${prefixo}/`) return '/';
    if (url.startsWith(`${prefixo}/`)) return url.slice(prefixo.length) || '/';
  }
  return url;
}

function responderErro(res, erro) {
  res.statusCode = 500;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      erro: {
        codigo: 'inicializacao_falhou',
        status: 500,
        mensagem: erro?.message || 'Falha ao iniciar a API.',
        dica: 'Veja os logs da função na Vercel; o stack completo foi registrado lá.',
      },
    }),
  );
}

module.exports = function handler(req, res) {
  try {
    if (!app) {
      // Última tentativa: talvez o erro tenha sido transitório (ex.: /tmp).
      try {
        app = montar();
      } catch (erro) {
        erroDeInicializacao = erro;
        console.error('[kdkl-api] nova falha ao montar o app:', erro);
      }
    }

    if (!app) return responderErro(res, erroDeInicializacao);

    req.url = normalizarUrl(req.url);
    return app(req, res);
  } catch (erro) {
    console.error('[kdkl-api] falha ao atender a requisição:', erro);
    if (!res.headersSent) return responderErro(res, erro);
    return res.end();
  }
};
