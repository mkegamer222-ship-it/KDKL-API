'use strict';

/**
 * Persistência simples em JSON, com escrita atômica e debounce.
 *
 * O volume de dados é pequeno (progresso, favoritos, preferências, origens),
 * então um único arquivo `data/db.json` mantém tudo consistente e fácil de
 * inspecionar ou versionar manualmente.
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');

const ARQUIVO = path.join(config.pastaDados, 'db.json');

const ESTADO_INICIAL = () => ({
  meta: { criadoEm: new Date().toISOString(), versao: 1 },
  progresso: {},
  favoritos: {},
  preferencias: {},
  origens: [],
  contadores: { requisicoes: 0, embeds: 0, reproducoes: 0 },
});

let estado = ESTADO_INICIAL();
let timer = null;
let gravandoAgora = false;

function carregar() {
  try {
    const texto = fs.readFileSync(ARQUIVO, 'utf8');
    const lido = JSON.parse(texto);
    estado = { ...ESTADO_INICIAL(), ...lido };
    estado.meta = { ...ESTADO_INICIAL().meta, ...(lido.meta || {}) };
  } catch (falha) {
    if (falha.code !== 'ENOENT') {
      console.warn('[store] não foi possível ler data/db.json, iniciando vazio:', falha.message);
    }
    estado = ESTADO_INICIAL();
    salvarAgora();
  }
  return estado;
}

function salvarAgora() {
  if (gravandoAgora) return;
  gravandoAgora = true;
  const temporario = `${ARQUIVO}.tmp`;
  try {
    fs.writeFileSync(temporario, JSON.stringify(estado));
    fs.renameSync(temporario, ARQUIVO);
  } catch (falha) {
    console.error('[store] falha ao gravar:', falha.message);
  } finally {
    gravandoAgora = false;
  }
}

function agendar() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    salvarAgora();
  }, 250);
  timer.unref?.();
}

function dados() {
  return estado;
}

/** Executa uma mutação e agenda a gravação. */
function alterar(fn) {
  const resultado = fn(estado);
  agendar();
  return resultado;
}

process.on('SIGINT', () => {
  salvarAgora();
  process.exit(0);
});
process.on('SIGTERM', () => {
  salvarAgora();
  process.exit(0);
});
process.on('beforeExit', salvarAgora);

carregar();

module.exports = { dados, alterar, salvarAgora, ARQUIVO };
