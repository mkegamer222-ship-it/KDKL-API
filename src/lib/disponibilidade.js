'use strict';

/**
 * Verificação de disponibilidade das fontes de mídia — e do teto real de qualidade.
 *
 * O problema que este módulo resolve: nem toda fonte entrega a qualidade que
 * anuncia. Em conteúdos específicos o 1080p simplesmente não carrega — o
 * arquivo saiu do ar (404), o CDN recusou (403/410), o manifesto HLS existe mas
 * a variante 1080p está quebrada, ou o manifesto só tem 720p de teto. Sem
 * verificação, o player fica preso no carregamento justamente nesses casos.
 *
 * Como funciona:
 *   1. cada fonte é sondada em paralelo, com tempo limite curto e cache;
 *   2. o resultado diz se ela está `disponivel`, `indisponivel` ou `desconhecida`
 *      (a sondagem não conseguiu concluir — rede bloqueada, estouro de tempo);
 *   3. para HLS também é medido o teto real (`alturaMaxima`) e testada a
 *      variante da qualidade anunciada; quando ela não responde, procuramos a
 *      maior variante que ainda responde e gravamos isso em `qualidadeVerificada`;
 *   4. as fontes indisponíveis vão para o fim da fila e o resumo explica o
 *      rebaixamento ("1080p indisponível · usando 720p").
 *
 * Importante: a sondagem do servidor é uma *pista*, não um veredito absoluto.
 * Quando o estado fica `desconhecida` a fonte continua na ordem normal — nunca
 * escondemos conteúdo por causa de uma rede que não alcança o CDN. Quem dá a
 * palavra final é o player, que verifica de novo no navegador e troca para a
 * próxima qualidade na primeira falha (veja `public/assets/js/player.js`).
 */

const config = require('../config');
const { TTLCache } = require('./cache');

const cache = new TTLCache({ ttl: 60_000, max: 2_000 });

const ESTADOS = Object.freeze({
  DISPONIVEL: 'disponivel',
  INDISPONIVEL: 'indisponivel',
  DESCONHECIDA: 'desconhecida',
});

/** Erros definitivos de conteúdo: não adianta insistir agora. */
const STATUS_FATAIS = new Set([404, 410, 451]);
/**
 * Bloqueios que costumam valer só para a sondagem do servidor (hotlink,
 * assinatura, limite por IP). Não condenam a fonte: viram `desconhecida`.
 */
const STATUS_PROTEGIDOS = new Set([401, 403, 407, 429]);

const LIMITE_MANIFESTO = 512 * 1024;
const USER_AGENT = 'KDKL-API/1.0 (+verificacao-de-disponibilidade)';
/** Máximo de variantes testadas quando a anunciada falha. */
const MAX_ALTERNATIVAS = 2;

// ---------------------------------------------------------------- utilidades

function numero(valor) {
  const n = Number.parseInt(valor ?? '', 10);
  return Number.isFinite(n) ? n : null;
}

function agoraIso() {
  return new Date().toISOString();
}

function chaveDe(fonte) {
  return String(fonte?.url || '').trim();
}

function ehHls(fonte) {
  return fonte?.tipo === 'hls' || /\.m3u8(\?|#|$)/i.test(String(fonte?.url || ''));
}

function ttlPara(estado) {
  if (estado === ESTADOS.DISPONIVEL) return config.disponibilidade.cacheSegundos * 1_000;
  if (estado === ESTADOS.INDISPONIVEL) return config.disponibilidade.cacheFalhaSegundos * 1_000;
  return config.disponibilidade.cacheDesconhecidaSegundos * 1_000;
}

function verificacao(estado, motivo, extra = {}) {
  return {
    estado,
    motivo,
    observacao: extra.observacao ?? null,
    statusHttp: extra.statusHttp ?? null,
    alturaMaxima: extra.alturaMaxima ?? null,
    qualidadeVerificada: extra.qualidadeVerificada ?? null,
    niveis: extra.niveis ?? null,
    tamanhoBytes: extra.tamanhoBytes ?? null,
    latenciaMs: extra.latenciaMs ?? null,
    verificadoEm: agoraIso(),
    deCache: Boolean(extra.deCache),
  };
}

/** Quando não se verifica nada, a fonte segue o fluxo normal. */
function semVerificacao(fonte, motivo = 'verificacao_desativada') {
  return verificacao(ESTADOS.DESCONHECIDA, motivo, {
    qualidadeVerificada: Number(fonte?.qualidade) || null,
  });
}

function classificarStatus(status) {
  if (status === 200 || status === 206) return ESTADOS.DISPONIVEL;
  if (STATUS_FATAIS.has(status)) return ESTADOS.INDISPONIVEL;
  if (status >= 500) return ESTADOS.INDISPONIVEL;
  if (STATUS_PROTEGIDOS.has(status)) return ESTADOS.DESCONHECIDA;
  return ESTADOS.DESCONHECIDA;
}

function motivoPorStatus(status) {
  if (status === 200 || status === 206) return 'ok';
  if (STATUS_PROTEGIDOS.has(status)) return `http_${status}_protegido`;
  return `http_${status}`;
}

function resolverUrl(referencia, base) {
  try {
    return new URL(referencia, base).href;
  } catch {
    return null;
  }
}

function tamanhoDaResposta(resposta) {
  const faixa = resposta.headers?.get?.('content-range');
  if (faixa) {
    const total = numero(String(faixa).split('/')[1]);
    if (total) return total;
  }
  return numero(resposta.headers?.get?.('content-length'));
}

async function requisitar(url, { metodo = 'GET', timeoutMs, headers = {} } = {}) {
  const inicio = Date.now();
  const resposta = await fetch(url, {
    method: metodo,
    redirect: 'follow',
    headers: { 'User-Agent': USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { resposta, latenciaMs: Date.now() - inicio };
}

function motivoDaFalha(falha) {
  const nome = falha?.name || '';
  if (nome === 'TimeoutError' || nome === 'AbortError') return 'tempo_excedido';
  return 'rede_inacessivel';
}

// ------------------------------------------------------------------ manifesto

/**
 * Lê um manifesto HLS e separa variantes (mestre) de segmentos (mídia).
 * Tolerante a lixo: qualquer linha que não entendemos é ignorada.
 */
function analisarManifesto(texto, urlBase) {
  if (!texto || !texto.includes('#EXTM3U')) return { valido: false, mestre: false, variantes: [], segmentos: [] };

  const linhas = texto.split(/\r?\n/);
  const variantes = [];
  const segmentos = [];

  for (let i = 0; i < linhas.length; i += 1) {
    const linha = linhas[i].trim();
    if (!linha) continue;

    if (linha.startsWith('#EXT-X-STREAM-INF')) {
      let uri = null;
      for (let j = i + 1; j < linhas.length; j += 1) {
        const candidata = linhas[j].trim();
        if (!candidata) continue;
        if (candidata.startsWith('#')) break;
        uri = candidata;
        break;
      }
      if (!uri) continue;
      variantes.push({
        url: resolverUrl(uri, urlBase),
        altura: numero(/RESOLUTION=\d+\s*[xX]\s*(\d+)/i.exec(linha)?.[1]),
        largura: numero(/RESOLUTION=(\d+)\s*[xX]\s*\d+/i.exec(linha)?.[1]),
        bitrate: numero(/BANDWIDTH=(\d+)/i.exec(linha)?.[1]),
        nome: /NAME="([^"]*)"/i.exec(linha)?.[1] ?? null,
      });
      continue;
    }

    if (!linha.startsWith('#')) segmentos.push(resolverUrl(linha, urlBase));
  }

  return {
    valido: true,
    mestre: variantes.length > 0,
    variantes: variantes.filter((v) => v.url),
    segmentos: segmentos.filter(Boolean),
  };
}

// ------------------------------------------------------------------- sondagens

/** Arquivo direto (MP4/WebM): HEAD e, se o CDN recusar, GET com Range. */
async function sondarArquivo(url, { timeoutMs }) {
  let resposta;
  let latenciaMs = 0;
  try {
    const primeira = await requisitar(url, { metodo: 'HEAD', timeoutMs });
    resposta = primeira.resposta;
    latenciaMs = primeira.latenciaMs;

    if ([400, 403, 405, 415, 501].includes(resposta.status)) {
      const segunda = await requisitar(url, {
        metodo: 'GET',
        timeoutMs,
        headers: { Range: 'bytes=0-1023' },
      });
      resposta = segunda.resposta;
      latenciaMs += segunda.latenciaMs;
      // Cancela o corpo não lido para não prender a conexão.
      resposta.body?.cancel?.().catch?.(() => {});
    }
  } catch (falha) {
    return verificacao(ESTADOS.DESCONHECIDA, motivoDaFalha(falha));
  }

  const estado = classificarStatus(resposta.status);
  return verificacao(estado, motivoPorStatus(resposta.status), {
    statusHttp: resposta.status,
    latenciaMs,
    tamanhoBytes: estado === ESTADOS.DISPONIVEL ? tamanhoDaResposta(resposta) : null,
  });
}

/** Testa uma variante/playlist filha de um manifesto mestre. */
async function sondarVariante(variante, { timeoutMs }) {
  try {
    const { resposta, latenciaMs } = await requisitar(variante.url, { metodo: 'GET', timeoutMs });
    const estado = classificarStatus(resposta.status);
    if (estado === ESTADOS.DISPONIVEL) {
      const texto = (await resposta.text()).slice(0, LIMITE_MANIFESTO);
      const filho = analisarManifesto(texto, variante.url);
      if (!filho.valido) {
        return { estado: ESTADOS.INDISPONIVEL, motivo: 'manifesto_invalido', latenciaMs };
      }
      return { estado, motivo: 'ok', latenciaMs };
    }
    resposta.body?.cancel?.().catch?.(() => {});
    return { estado, motivo: motivoPorStatus(resposta.status), latenciaMs };
  } catch (falha) {
    return { estado: ESTADOS.DESCONHECIDA, motivo: motivoDaFalha(falha), latenciaMs: null };
  }
}

/**
 * Procura, da maior para a menor, uma variante que responda — pulando a que
 * acabou de falhar. É isso que transforma "1080p fora do ar" em "use 720p".
 */
async function procurarVarianteDisponivel(variantes, { timeoutMs, ignorar }) {
  const candidatas = variantes
    .filter((v) => v !== ignorar && v.altura)
    .sort((a, b) => (b.altura || 0) - (a.altura || 0))
    .slice(0, MAX_ALTERNATIVAS);

  for (const candidata of candidatas) {
    const teste = await sondarVariante(candidata, { timeoutMs });
    if (teste.estado === ESTADOS.DISPONIVEL) return { variante: candidata, teste };
    if (teste.estado === ESTADOS.DESCONHECIDA) return { variante: candidata, teste, incerto: true };
  }
  return null;
}

/** HLS: abre o manifesto, mede o teto real e testa a variante anunciada. */
async function sondarHls(url, declarada, { timeoutMs, profunda }) {
  let resposta;
  let latenciaMs = 0;
  try {
    const resultado = await requisitar(url, { metodo: 'GET', timeoutMs });
    resposta = resultado.resposta;
    latenciaMs = resultado.latenciaMs;
  } catch (falha) {
    return verificacao(ESTADOS.DESCONHECIDA, motivoDaFalha(falha));
  }

  const estadoStatus = classificarStatus(resposta.status);
  if (estadoStatus !== ESTADOS.DISPONIVEL) {
    resposta.body?.cancel?.().catch?.(() => {});
    return verificacao(estadoStatus, motivoPorStatus(resposta.status), {
      statusHttp: resposta.status,
      latenciaMs,
      qualidadeVerificada: estadoStatus === ESTADOS.DESCONHECIDA ? declarada : null,
    });
  }

  let texto = '';
  try {
    texto = (await resposta.text()).slice(0, LIMITE_MANIFESTO);
  } catch {
    return verificacao(ESTADOS.DESCONHECIDA, 'corpo_ilegivel', { statusHttp: resposta.status, latenciaMs });
  }

  const manifesto = analisarManifesto(texto, url);
  if (!manifesto.valido) {
    return verificacao(ESTADOS.INDISPONIVEL, 'manifesto_invalido', {
      statusHttp: resposta.status,
      latenciaMs,
      observacao: 'A resposta não é um manifesto HLS (#EXTM3U ausente).',
    });
  }

  // Playlist de mídia direta: sem informação de resolução, mas dá para saber
  // se os segmentos estão no ar.
  if (!manifesto.mestre) {
    if (profunda && manifesto.segmentos.length) {
      const segmento = await sondarArquivo(manifesto.segmentos[0], { timeoutMs }).catch(() => null);
      if (segmento && segmento.estado === ESTADOS.INDISPONIVEL) {
        return verificacao(ESTADOS.INDISPONIVEL, 'segmento_indisponivel', {
          statusHttp: segmento.statusHttp,
          latenciaMs: latenciaMs + (segmento.latenciaMs || 0),
          observacao: 'O manifesto carrega, mas os segmentos de vídeo estão fora do ar.',
        });
      }
    }
    return verificacao(ESTADOS.DISPONIVEL, 'ok', {
      statusHttp: resposta.status,
      latenciaMs,
      qualidadeVerificada: declarada,
      alturaMaxima: declarada,
    });
  }

  const niveis = manifesto.variantes
    .filter((v) => v.altura)
    .map((v) => ({ altura: v.altura, bitrate: v.bitrate }))
    .sort((a, b) => b.altura - a.altura);
  const alturaMaxima = niveis.length ? niveis[0].altura : null;

  const base = { statusHttp: resposta.status, latenciaMs, niveis, alturaMaxima };

  if (!alturaMaxima) {
    return verificacao(ESTADOS.DISPONIVEL, 'ok', { ...base, qualidadeVerificada: declarada });
  }

  // O manifesto anuncia menos do que o catálogo promete: rebaixa na hora.
  if (declarada && alturaMaxima < declarada) {
    return verificacao(ESTADOS.DISPONIVEL, 'teto_menor', {
      ...base,
      qualidadeVerificada: alturaMaxima,
      observacao: `O manifesto entrega no máximo ${alturaMaxima}p; o título anunciava ${declarada}p.`,
    });
  }

  if (!profunda || !declarada) {
    return verificacao(ESTADOS.DISPONIVEL, 'ok', { ...base, qualidadeVerificada: declarada || alturaMaxima });
  }

  // Sondagem profunda: a variante da qualidade anunciada realmente responde?
  const alvo =
    manifesto.variantes.find((v) => v.altura === declarada) ||
    manifesto.variantes
      .filter((v) => v.altura && v.altura >= declarada)
      .sort((a, b) => a.altura - b.altura)[0] ||
    null;

  if (!alvo) {
    return verificacao(ESTADOS.DISPONIVEL, 'ok', { ...base, qualidadeVerificada: alturaMaxima });
  }

  const teste = await sondarVariante(alvo, { timeoutMs });
  base.latenciaMs = latenciaMs + (teste.latenciaMs || 0);

  if (teste.estado === ESTADOS.DISPONIVEL) {
    return verificacao(ESTADOS.DISPONIVEL, 'ok', { ...base, qualidadeVerificada: alvo.altura });
  }

  if (teste.estado === ESTADOS.DESCONHECIDA) {
    // Sem conclusão sobre a variante: mantém a qualidade anunciada e deixa o
    // player decidir.
    return verificacao(ESTADOS.DISPONIVEL, teste.motivo, {
      ...base,
      qualidadeVerificada: declarada,
      observacao: `Não foi possível confirmar a variante ${declarada}p (${teste.motivo}).`,
    });
  }

  // A variante anunciada está fora do ar: procura o teto que ainda responde.
  const alternativa = await procurarVarianteDisponivel(manifesto.variantes, { timeoutMs, ignorar: alvo });
  base.latenciaMs += alternativa?.teste?.latenciaMs || 0;

  if (alternativa && alternativa.teste.estado === ESTADOS.DISPONIVEL) {
    return verificacao(ESTADOS.DISPONIVEL, 'variante_indisponivel', {
      ...base,
      qualidadeVerificada: alternativa.variante.altura,
      observacao: `${declarada}p não respondeu (${teste.motivo}); teto disponível: ${alternativa.variante.altura}p.`,
    });
  }

  if (alternativa) {
    // A alternativa não deu certeza (rede bloqueada/estouro), mas o 1080p está
    // confirmado como fora do ar: recomendar o degrau seguinte ainda é melhor
    // do que insistir numa variante quebrada.
    return verificacao(ESTADOS.DISPONIVEL, 'variante_indisponivel', {
      ...base,
      qualidadeVerificada: alternativa.variante.altura,
      observacao: `${declarada}p não respondeu (${teste.motivo}); ${alternativa.variante.altura}p não pôde ser confirmada (${alternativa.teste.motivo}).`,
    });
  }

  return verificacao(ESTADOS.INDISPONIVEL, 'variante_indisponivel', {
    ...base,
    qualidadeVerificada: null,
    observacao: `${declarada}p não respondeu (${teste.motivo}) e nenhuma variante alternativa respondeu.`,
  });
}

/** Sonda uma fonte isoladamente. Nunca lança: sempre devolve uma verificação. */
async function sondarFonte(fonte, { timeoutMs = config.disponibilidade.timeoutMs, profunda = config.disponibilidade.profunda } = {}) {
  const url = chaveDe(fonte);
  if (!/^https?:\/\//i.test(url)) {
    return verificacao(ESTADOS.DESCONHECIDA, 'url_invalida', {
      qualidadeVerificada: Number(fonte?.qualidade) || null,
    });
  }
  const declarada = Number(fonte?.qualidade) || null;
  return ehHls(fonte) ? sondarHls(url, declarada, { timeoutMs, profunda }) : sondarArquivo(url, { timeoutMs });
}

// ------------------------------------------------------------- verificação em lote

/**
 * Verifica uma lista de fontes, com cache e concorrência limitada.
 * @returns {Promise<Map<string, object>>} mapa URL → verificação
 */
async function verificarFontes(fontes, { ativo = null, forcar = false, timeoutMs, profunda, orcamentoMs } = {}) {
  const lista = Array.isArray(fontes) ? fontes.filter((f) => chaveDe(f)) : [];
  const mapa = new Map();
  const ligado = ativo === null || ativo === undefined ? config.disponibilidade.ativo : Boolean(ativo);

  if (!lista.length) return mapa;
  if (!ligado) {
    for (const fonte of lista) mapa.set(chaveDe(fonte), semVerificacao(fonte));
    return mapa;
  }

  const fila = [...lista];
  const opcoes = {
    timeoutMs: timeoutMs ?? config.disponibilidade.timeoutMs,
    profunda: profunda ?? config.disponibilidade.profunda,
  };
  const trabalhadores = Math.max(1, Math.min(config.disponibilidade.concorrencia, fila.length));
  const prazo = Date.now() + (orcamentoMs ?? config.disponibilidade.orcamentoMs);

  const trabalhar = async () => {
    while (fila.length) {
      const fonte = fila.shift();
      const chave = chaveDe(fonte);
      if (mapa.has(chave)) continue;

      let resultado = null;
      if (!forcar) {
        const emCache = cache.obter(chave);
        if (emCache) resultado = { ...emCache, deCache: true };
      }
      if (!resultado) {
        // Estourou o orçamento: não sondamos mais nada e deixamos o player
        // decidir. Conteúdo nunca é escondido por lentidão da sondagem.
        if (Date.now() > prazo) {
          mapa.set(chave, semVerificacao(fonte, 'orcamento_excedido'));
          continue;
        }
        resultado = await sondarFonte(fonte, opcoes);
        cache.definir(chave, resultado, ttlPara(resultado.estado));
      }
      mapa.set(chave, resultado);
    }
  };

  await Promise.all(Array.from({ length: trabalhadores }, trabalhar));
  return mapa;
}

/**
 * Devolve as fontes anotadas com o resultado da verificação.
 * `disponivel` só é falso com evidência concreta — estado `desconhecida`
 * continua valendo como disponível.
 */
function anotarFontes(fontes, verificacoes) {
  return (fontes || []).map((fonte) => {
    const resultado = verificacoes?.get?.(chaveDe(fonte)) || semVerificacao(fonte);
    const declarada = Number(fonte.qualidade) || null;
    const verificada = Number(resultado.qualidadeVerificada) || null;
    return {
      ...fonte,
      disponivel: resultado.estado !== ESTADOS.INDISPONIVEL,
      qualidadeVerificada: verificada ?? declarada,
      rebaixada: Boolean(declarada && verificada && verificada < declarada),
      verificacao: {
        estado: resultado.estado,
        motivo: resultado.motivo,
        observacao: resultado.observacao ?? null,
        alturaMaxima: resultado.alturaMaxima ?? null,
        latenciaMs: resultado.latenciaMs ?? null,
        verificadoEm: resultado.verificadoEm ?? null,
        deCache: Boolean(resultado.deCache),
      },
    };
  });
}

/** Empurra as fontes indisponíveis para o fim, preservando a ordem das demais. */
function ordenarPorDisponibilidade(fontes) {
  return [...(fontes || [])]
    .map((fonte, indice) => ({ fonte, indice }))
    .sort((a, b) => {
      const disponivel = Number(b.fonte.disponivel !== false) - Number(a.fonte.disponivel !== false);
      if (disponivel !== 0) return disponivel;
      return a.indice - b.indice;
    })
    .map((item) => item.fonte);
}

/** Resumo legível da verificação — vai no corpo das respostas públicas. */
function resumir(fontesAnotadas) {
  const lista = fontesAnotadas || [];
  const disponiveis = lista.filter((f) => f.disponivel !== false);
  const primeira = disponiveis[0] || null;
  const anunciada = lista.reduce((maior, f) => Math.max(maior, Number(f.qualidade) || 0), 0) || null;
  const recomendada = primeira ? Number(primeira.qualidadeVerificada || primeira.qualidade) || null : null;
  const rebaixadas = lista.filter((f) => f.rebaixada);

  let aviso = null;
  if (recomendada && anunciada && recomendada < anunciada) {
    const motivo = lista.some((f) => f.disponivel === false) ? 'indisponível' : 'não confirmada';
    aviso = `${anunciada}p ${motivo} para este conteúdo · reprodução em ${recomendada}p.`;
  }

  return {
    total: lista.length,
    disponiveis: disponiveis.length,
    indisponiveis: lista.filter((f) => f.disponivel === false).length,
    desconhecidas: lista.filter((f) => f.verificacao?.estado === ESTADOS.DESCONHECIDA).length,
    rebaixadas: rebaixadas.length,
    qualidadeAnunciada: anunciada,
    qualidadeRecomendada: recomendada,
    qualidadeAlternativa: recomendada && anunciada && recomendada < anunciada ? recomendada : null,
    aviso,
    rebaixamento: Boolean(recomendada && anunciada && recomendada < anunciada),
  };
}

// ---------------------------------------------------- relatos vindos do player

/**
 * O player testou de verdade no navegador e falhou: registra a fonte como
 * indisponível por um período curto, para que os próximos espectadores já
 * comecem na qualidade seguinte (ex.: 720p em vez de 1080p).
 */
function marcarIndisponivel(url, motivo = 'relato_player', { ttlMs = null } = {}) {
  const chave = chaveDe({ url });
  if (!chave) return null;
  const resultado = verificacao(ESTADOS.INDISPONIVEL, motivo, { observacao: 'Relatado pelo player.' });
  cache.definir(chave, resultado, ttlMs ?? config.disponibilidade.cacheFalhaSegundos * 1_000);
  return resultado;
}

/** Esquece o resultado guardado para uma URL (ou tudo, sem argumento). */
function esquecer(url) {
  if (!url) return cache.limpar();
  cache.mapa.delete(chaveDe({ url }));
  return true;
}

/** Resultado em cache, se houver (útil para depuração e para o /v1/saude). */
function emCache(url) {
  return cache.obter(chaveDe({ url })) || null;
}

module.exports = {
  ESTADOS,
  analisarManifesto,
  sondarFonte,
  verificarFontes,
  anotarFontes,
  ordenarPorDisponibilidade,
  resumir,
  marcarIndisponivel,
  esquecer,
  emCache,
  chaveDe,
  ehHls,
  limparCache: () => cache.limpar(),
};
