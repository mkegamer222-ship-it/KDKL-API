'use strict';

/**
 * Ponto de entrada da API.
 *
 *   npm start        → sobe o servidor
 *   npm run dev      → sobe com recarga automática
 *
 * A base pública das URLs é sempre derivada do host da requisição; nenhuma
 * URL fixa é necessária para o site funcionar em localhost, preview ou
 * domínio próprio.
 */

// `.env` local, se existir (variáveis do ambiente sempre vencem).
require('./src/lib/env').carregarEnv();

const config = require('./src/config');
const { criarApp } = require('./src/app');

const app = criarApp();

// Só abre porta quando executado como programa (`node server.js`). Se o arquivo
// for apenas importado — por exemplo por um runtime serverless — exporta o app.
if (require.main === module) {
  iniciar();
} else {
  module.exports = app;
}

function iniciar() {
  const servidor = app.listen(config.porta, config.host, () => {
    const endereco = `http://localhost:${config.porta}`;
    const linhas = [
      '',
      `  ${config.marca} · v${config.versao}`,
      `  ${'─'.repeat(46)}`,
      `  API          ${endereco}/v1`,
      `  Documentação ${endereco}/doc`,
      `  Player       ${endereco}/embed/{token}`,
      `  OpenAPI      ${endereco}/openapi.json`,
      `  Status       ${endereco}/status`,
      `  ${'─'.repeat(46)}`,
      `  Modo         ${config.modoAberto ? 'aberto (sem chaves)' : `${config.chaves.size} chave(s)`}`,
      `  Iframe       ${config.iframeObrigatorio ? 'obrigatório' : 'livre'}`,
      `  Dados        ${config.pastaDados}`,
      `  Admin        ${config.tokenAdmin}`,
      '',
    ];
    console.log(linhas.join('\n'));
  });

  servidor.on('error', (falha) => {
    if (falha.code === 'EADDRINUSE') {
      console.error(`\n  A porta ${config.porta} já está em uso. Defina outra com PORT=3001 npm start.\n`);
      process.exit(1);
    }
    throw falha;
  });

  const encerrar = (sinal) => {
    console.log(`\n  ${sinal} recebido, encerrando…`);
    servidor.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGINT', () => encerrar('SIGINT'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));
}
