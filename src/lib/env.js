'use strict';

/**
 * Leitor mínimo de `.env` (sem dependências).
 * Variáveis já definidas no ambiente sempre têm prioridade.
 */

const fs = require('node:fs');
const path = require('node:path');

function carregarEnv(arquivo = path.resolve(__dirname, '..', '..', '.env')) {
  let conteudo;
  try {
    conteudo = fs.readFileSync(arquivo, 'utf8');
  } catch {
    return false;
  }

  for (const linha of conteudo.split(/\r?\n/)) {
    const texto = linha.trim();
    if (!texto || texto.startsWith('#')) continue;
    const separador = texto.indexOf('=');
    if (separador < 0) continue;
    const chave = texto.slice(0, separador).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(chave)) continue;
    if (process.env[chave] !== undefined) continue;

    let valor = texto.slice(separador + 1).trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    process.env[chave] = valor;
  }
  return true;
}

module.exports = { carregarEnv };
