'use strict';

/**
 * Configuração central da API.
 *
 * Tudo é resolvido uma única vez na subida do processo. Nenhuma URL pública é
 * fixada em código: a base é sempre derivada da requisição (host + protocolo,
 * respeitando proxies) — veja `src/lib/http.js`.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });

const pkg = require(path.join(ROOT, 'package.json'));

/** Lê um segredo persistente em `data/` ou gera um na primeira execução. */
function secretFile(name, bytes = 32) {
  const file = path.join(DATA_DIR, name);
  try {
    const atual = fs.readFileSync(file, 'utf8').trim();
    if (atual) return atual;
  } catch {
    /* primeira execução */
  }
  const novo = crypto.randomBytes(bytes).toString('base64url');
  fs.writeFileSync(file, `${novo}\n`, { mode: 0o600 });
  return novo;
}

function inteiro(valor, padrao) {
  const n = Number.parseInt(valor ?? '', 10);
  return Number.isFinite(n) ? n : padrao;
}

function booleano(valor, padrao) {
  if (valor === undefined || valor === '') return padrao;
  return ['1', 'true', 'sim', 'yes', 'on'].includes(String(valor).trim().toLowerCase());
}

function lista(valor) {
  return String(valor ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Formato aceito em `API_KEYS`:
 *   "chave-alpha:read,play,library;chave-beta:*"
 * O `id` de cada chave é um hash curto — a chave em si nunca é persistida.
 */
function lerChaves() {
  const chaves = new Map();
  for (const entrada of String(process.env.API_KEYS ?? '').split(';')) {
    const trecho = entrada.trim();
    if (!trecho) continue;
    const [segredo, escopos = '*'] = trecho.split(':');
    if (!segredo) continue;
    const lista_escopos = escopos === '*' ? ['*'] : lista(escopos);
    chaves.set(segredo.trim(), {
      id: crypto.createHash('sha256').update(segredo.trim()).digest('hex').slice(0, 12),
      nome: `chave-${chaves.size + 1}`,
      escopos: lista_escopos,
    });
  }
  return chaves;
}

const config = {
  marca: process.env.BRAND_NAME || 'KDKL API',
  versao: pkg.version,
  ambiente: process.env.NODE_ENV || 'development',

  porta: inteiro(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',

  /** Quando definido, sobrepõe a base derivada do host da requisição. */
  urlPublica: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  confiarNoProxy: booleano(process.env.TRUST_PROXY, true),

  raiz: ROOT,
  pastaPublica: path.join(ROOT, 'public'),
  pastaDados: DATA_DIR,

  /** Assinatura dos embeds (HMAC-SHA256). */
  segredoSessao: secretFile('.segredo-sessao'),
  /** Token administrativo (cabeçalho `X-Admin-Token`). */
  tokenAdmin: process.env.ADMIN_TOKEN || secretFile('.token-admin', 24),

  /** Tempo de vida de um embed, em segundos. */
  ttlEmbed: inteiro(process.env.EMBED_TTL, 1800),
  /** Exige que o player seja carregado dentro de um iframe. */
  iframeObrigatorio: booleano(process.env.EMBED_STRICT, true),
  /** Aceita qualquer origem externa (use apenas em desenvolvimento). */
  qualquerOrigem: booleano(process.env.ALLOW_ANY_ORIGIN, false),
  /** Permite o próprio host da API como origem de embed (necessário para a demo). */
  permitirProprioHost: booleano(process.env.ALLOW_SELF_ORIGIN, true),
  permitirSemCabecalhos: booleano(process.env.EMBED_ALLOW_HEADERLESS, false),

  chaves: lerChaves(),
  escoposConhecidos: ['read', 'play', 'library', 'admin'],

  limite: {
    geral: inteiro(process.env.RL_GERAL, 240),
    reproducao: inteiro(process.env.RL_REPRODUCAO, 90),
    janela: inteiro(process.env.RL_JANELA, 60_000),
  },

  cache: {
    catalogo: inteiro(process.env.CACHE_CATALOGO, 60),
    estatico: inteiro(process.env.CACHE_ESTATICO, 86_400),
  },

  maxHistorico: inteiro(process.env.MAX_HISTORICO, 400),
  maxPagina: 60,
};

config.modoAberto = config.chaves.size === 0;

module.exports = config;
