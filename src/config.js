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
const os = require('node:os');
const path = require('node:path');

/**
 * Raiz do projeto. `__dirname` funciona no servidor tradicional; em ambientes
 * que empacotam o código (Vercel) ele pode deslocar, então testamos candidatos
 * até achar a pasta que realmente contém o site.
 */
function acharRaiz() {
  const candidatos = [path.resolve(__dirname, '..'), process.cwd()];
  return (
    candidatos.find((base) => fs.existsSync(path.join(base, 'public', 'index.html'))) ||
    candidatos[0]
  );
}

const ROOT = acharRaiz();

/** Plataformas cujo disco raiz é somente leitura (Vercel, Lambda etc.). */
const EM_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY,
);

/**
 * Onde ficam os dados de execução. Em serverless só existe `/tmp` gravável:
 * o banco é efêmero por instância, o que é aceitável para demo e biblioteca
 * local. Use `DATA_DIR` para apontar a um volume persistente.
 */
function resolverPastaDados() {
  if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR);
  return EM_SERVERLESS ? path.join(os.tmpdir(), 'kdkl-api') : path.join(ROOT, 'data');
}

let DATA_DIR = resolverPastaDados();
try {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
} catch {
  DATA_DIR = path.join(os.tmpdir(), 'kdkl-api');
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// `require` com caminho literal: o empacotador da Vercel (NFT) não rastreia
// caminhos montados com `path.join`, e o `package.json` ficaria fora do bundle.
let pkg = { version: '0.0.0' };
try {
  pkg = require('../package.json');
} catch {
  /* bundle sem package.json: segue com a versão neutra */
}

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

/**
 * Segredo estável entre instâncias serverless quando `EMBED_SECRET` não foi
 * configurado (padrão recomendado em produção). Derivado do identificador do
 * projeto para que o player continue válido em qualquer instância.
 */
function segredoDerivado() {
  if (!process.env.VERCEL) return null;
  const base = [process.env.VERCEL_PROJECT_ID, process.env.VERCEL_TEAM_ID, 'kdkl-api/embed']
    .filter(Boolean)
    .join(':');
  if (!base) return null;
  return crypto.createHash('sha256').update(base).digest('base64url');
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
  serverless: EM_SERVERLESS,
  dadosPersistentes: !EM_SERVERLESS || Boolean(process.env.DATA_DIR),

  /** Assinatura dos embeds (HMAC-SHA256). */
  segredoSessao:
    process.env.EMBED_SECRET || (EM_SERVERLESS ? segredoDerivado() : null) || secretFile('.segredo-sessao'),
  segredoDeAmbiente: Boolean(process.env.EMBED_SECRET),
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
  /**
   * Relaxa a verificação de contexto do player em host local/prévia.
   * Só para depuração: em produção o embed exige iframe de verdade.
   */
  playgroundLivre: booleano(process.env.EMBED_PLAYGROUND, false),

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

  /**
   * Verificação de disponibilidade das fontes de mídia.
   *
   * Uma fonte anunciada como 1080p pode estar fora do ar ou entregar um
   * manifesto cujo teto real é 720p. Quando isso acontece, a verificação
   * rebaixa a qualidade recomendada antes de o player começar a carregar —
   * e o player repete a checagem no navegador, que é quem dá a palavra final.
   */
  disponibilidade: {
    ativo: booleano(process.env.VERIFICAR_DISPONIBILIDADE, true),
    /** Sondagem profunda: abre o manifesto HLS e testa a variante anunciada. */
    profunda: booleano(process.env.DISPONIBILIDADE_PROFUNDA, true),
    /** Tempo limite de cada requisição de sondagem, em ms. */
    timeoutMs: inteiro(process.env.DISPONIBILIDADE_TIMEOUT, 4000),
    /**
     * Orçamento total da verificação, em ms. Estourou, o resto da lista segue
     * sem verificação (`desconhecida`) — a resposta nunca fica refém do CDN.
     */
    orcamentoMs: inteiro(process.env.DISPONIBILIDADE_ORCAMENTO, 6000),
    /** Quantas fontes são sondadas ao mesmo tempo. */
    concorrencia: inteiro(process.env.DISPONIBILIDADE_CONCORRENCIA, 4),
    /** TTL do resultado positivo, em segundos. */
    cacheSegundos: inteiro(process.env.DISPONIBILIDADE_CACHE, 300),
    /** TTL do resultado negativo (indisponível), em segundos. */
    cacheFalhaSegundos: inteiro(process.env.DISPONIBILIDADE_CACHE_FALHA, 90),
    /** TTL de quando a sondagem não concluiu nada (rede bloqueada/estouro). */
    cacheDesconhecidaSegundos: inteiro(process.env.DISPONIBILIDADE_CACHE_DESCONHECIDA, 30),
  },

  maxHistorico: inteiro(process.env.MAX_HISTORICO, 400),
  maxPagina: 60,
};

config.modoAberto = config.chaves.size === 0;

module.exports = config;
