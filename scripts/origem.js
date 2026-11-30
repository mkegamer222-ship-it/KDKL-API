#!/usr/bin/env node
'use strict';

/**
 * Importa/atualiza a cópia de referência da API original (KDKL API em Python).
 *
 * Uso:
 *   npm run origem:importar                     # pega o zip mais novo em google_drive/
 *   npm run origem:importar -- caminho/do.zip   # importa um zip específico
 *
 * O conteúdo vai para `origem/kdkl-api/` (substituído por inteiro) e o resumo da
 * importação fica em `origem/VERSAO.json`. Nada aqui entra no bundle do servidor:
 * a pasta é referência para consulta e para futuras atualizações.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');
const DESTINO = path.join(RAIZ, 'origem', 'kdkl-api');
const VERSAO = path.join(RAIZ, 'origem', 'VERSAO.json');
const PASTA_PADRAO = path.join(RAIZ, 'google_drive');

function log(msg) {
  console.log(`[origem] ${msg}`);
}

function acharZipNovo() {
  if (!fs.existsSync(PASTA_PADRAO)) {
    throw new Error(`pasta não encontrada: ${PASTA_PADRAO}. Informe o zip: npm run origem:importar -- caminho/do.zip`);
  }
  const candidatos = fs
    .readdirSync(PASTA_PADRAO)
    .filter((nome) => /^KDKL-API.*\.zip$/i.test(nome))
    .map((nome) => {
      const caminho = path.join(PASTA_PADRAO, nome);
      return { nome, caminho, mtime: fs.statSync(caminho).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  if (!candidatos.length) {
    throw new Error(`nenhum KDKL-API*.zip em ${PASTA_PADRAO}`);
  }
  return candidatos[0];
}

function hashArquivo(caminho) {
  return crypto.createHash('sha256').update(fs.readFileSync(caminho)).digest('hex');
}

function versaoDe(nomeArquivo, raizExtraida) {
  const doNome = nomeArquivo.match(/v?(\d+\.\d+\.\d+)/i);
  if (doNome) return doNome[1];

  const readme = path.join(raizExtraida, 'README.md');
  if (fs.existsSync(readme)) {
    const texto = fs.readFileSync(readme, 'utf8');
    const doTexto = texto.match(/Vers[ãa]o\s+(\d+\.\d+\.\d+)/i);
    if (doTexto) return doTexto[1];
  }
  return 'desconhecida';
}

function contarArquivos(pasta) {
  let arquivos = 0;
  let bytes = 0;
  const pilha = [pasta];
  while (pilha.length) {
    const atual = pilha.pop();
    for (const entrada of fs.readdirSync(atual, { withFileTypes: true })) {
      const caminho = path.join(atual, entrada.name);
      if (entrada.isDirectory()) pilha.push(caminho);
      else {
        arquivos += 1;
        bytes += fs.statSync(caminho).size;
      }
    }
  }
  return { arquivos, bytes };
}

function principal() {
  const arg = process.argv[2];
  const escolhido = arg ? { nome: path.basename(arg), caminho: path.resolve(arg) } : acharZipNovo();

  if (!fs.existsSync(escolhido.caminho)) throw new Error(`zip não encontrado: ${escolhido.caminho}`);
  log(`zip: ${path.relative(RAIZ, escolhido.caminho)}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kdkl-origem-'));
  try {
    execFileSync('unzip', ['-q', escolhido.caminho, '-d', tmp], { stdio: 'inherit' });

    // Alguns zips têm uma pasta raiz única; normaliza para o conteúdo dela.
    const entradas = fs.readdirSync(tmp, { withFileTypes: true });
    const raizExtraida =
      entradas.length === 1 && entradas[0].isDirectory() ? path.join(tmp, entradas[0].name) : tmp;

    if (!fs.existsSync(path.join(raizExtraida, 'kdkl_api'))) {
      throw new Error('zip não parece ser a KDKL API original (falta a pasta kdkl_api/)');
    }

    const versao = versaoDe(escolhido.nome, raizExtraida);

    fs.rmSync(DESTINO, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
    fs.cpSync(raizExtraida, DESTINO, { recursive: true });

    const { arquivos, bytes } = contarArquivos(DESTINO);
    const registro = {
      versao,
      arquivo: escolhido.nome,
      sha256: hashArquivo(escolhido.caminho),
      importadoEm: new Date().toISOString(),
      pasta: 'origem/kdkl-api',
      arquivos,
      bytes,
      observacao:
        'Cópia de referência da API original (Python). Não é carregada pelo servidor Node e não participa do playback.',
    };
    fs.writeFileSync(VERSAO, `${JSON.stringify(registro, null, 2)}\n`);

    log(`versão ${versao} importada em origem/kdkl-api (${arquivos} arquivos, ${(bytes / 1024 / 1024).toFixed(2)} MB)`);
    log(`registro: origem/VERSAO.json (sha256 ${registro.sha256.slice(0, 12)}…)`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  principal();
} catch (erro) {
  console.error(`[origem] falhou: ${erro.message}`);
  process.exit(1);
}
