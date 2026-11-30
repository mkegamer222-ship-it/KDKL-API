'use strict';

/**
 * Montagem da reprodução.
 *
 * Regra central: a API pública nunca devolve endereços de mídia. Ela devolve
 * um embed assinado (`/embed/<token>`) e um resumo dos servidores. As URLs
 * reais só são entregues ao documento do player, que roda na mesma origem da
 * API e, obrigatoriamente, dentro de um iframe.
 */

const catalog = require('./catalog');
const tokens = require('./tokens');
const { invalido, naoEncontrado } = require('./errors');

const AUDIOS = ['dublado', 'nacional', 'legendado', 'original'];
const NOMES_SERVIDOR = ['Servidor Principal', 'Servidor 1', 'Servidor 2', 'Servidor 3', 'Servidor 4', 'Servidor 5', 'Servidor 6'];

function normalizarAudio(audio) {
  const texto = String(audio || '').toLowerCase().trim();
  return AUDIOS.includes(texto) ? texto : 'original';
}

/**
 * Ordena as fontes conforme as preferências (qualidade → áudio → legendas).
 * A ordem é prioridade, não filtro absoluto: uma fonte fora da lista ainda
 * entra, só que depois das preferidas.
 */
function ordenarFontes(fontes, preferencias = {}) {
  const qualidadePreferida = Array.isArray(preferencias.qualidade) && preferencias.qualidade.length
    ? preferencias.qualidade.map(Number)
    : [1080, 720, 480];
  const audioPreferido = Array.isArray(preferencias.audio) && preferencias.audio.length
    ? preferencias.audio.map(normalizarAudio)
    : ['dublado', 'nacional', 'legendado', 'original'];
  const legendaPreferida = String(preferencias.legendas || 'pt-BR').toLowerCase();

  const pesoQualidade = (fonte) => {
    const indice = qualidadePreferida.indexOf(Number(fonte.qualidade));
    return indice === -1 ? qualidadePreferida.length + 1 : indice;
  };
  const pesoAudio = (fonte) => {
    const indice = audioPreferido.indexOf(normalizarAudio(fonte.audio));
    return indice === -1 ? audioPreferido.length + 1 : indice;
  };
  const pesoLegenda = (fonte) =>
    (fonte.legendas || []).some((l) => String(l.idioma).toLowerCase() === legendaPreferida) ? 0 : 1;

  return [...fontes]
    .map((fonte, indice) => ({ fonte, indice }))
    .sort((a, b) => {
      const q = pesoQualidade(a.fonte) - pesoQualidade(b.fonte);
      if (q !== 0) return q;
      const au = pesoAudio(a.fonte) - pesoAudio(b.fonte);
      if (au !== 0) return au;
      const l = pesoLegenda(a.fonte) - pesoLegenda(b.fonte);
      if (l !== 0) return l;
      return a.indice - b.indice;
    })
    .map((item) => item.fonte);
}

/** Lista neutra de servidores, sem URLs. */
function servidores(fontes, preferencias) {
  const ordenadas = ordenarFontes(fontes, preferencias);
  return ordenadas.map((fonte, indice) => ({
    id: fonte.id,
    nome: NOMES_SERVIDOR[indice] || `Servidor ${indice}`,
    rotulo: fonte.rotulo || null,
    qualidade: Number(fonte.qualidade) || null,
    audio: normalizarAudio(fonte.audio),
    tipo: fonte.tipo || 'mp4',
    legendas: (fonte.legendas || []).map((l) => ({ idioma: l.idioma, rotulo: l.rotulo })),
    recomendado: indice === 0,
  }));
}

function resolverAlvo(titulo, { temporada = null, episodio = null } = {}) {
  if (titulo.tipo !== 'serie') return { episodio: null, fontes: titulo.fontes || [] };

  const { episodio: ep, fontes } = catalog.fontesBrutas(titulo, temporada, episodio);
  if (!ep) throw naoEncontrado('Temporada ou episódio não encontrado.', { tituloId: titulo.id });
  return { episodio: ep, fontes };
}

function extrairUrlFonte(fonte, base) {
  const legendaUrl = (l) => (l.url?.startsWith('/') ? `${base}${l.url}` : l.url);
  return {
    id: fonte.id,
    rotulo: fonte.rotulo || null,
    qualidade: Number(fonte.qualidade) || null,
    audio: normalizarAudio(fonte.audio),
    tipo: fonte.tipo || 'mp4',
    url: fonte.url,
    legendas: (fonte.legendas || []).map((l) => ({
      idioma: l.idioma,
      rotulo: l.rotulo || l.idioma,
      url: legendaUrl(l),
    })),
  };
}

/**
 * Cria o pacote de reprodução devolvido por `GET /v1/tocar/:id`.
 * @param {object} ctx
 * @param {object} ctx.titulo
 * @param {object} ctx.preferencias
 * @param {string} ctx.base       Base pública derivada da requisição.
 * @param {string|null} ctx.origem
 * @param {string|null} ctx.clienteId
 * @param {number|null} ctx.temporada
 * @param {number|null} ctx.episodio
 * @param {string|null} ctx.servidor
 */
/** Bloco de episódio exposto ao cliente, com a identificação dele. */
function blocoEpisodio(titulo, ep) {
  if (!ep) return null;
  const t = catalog.temporada(titulo, ep.temporada);
  const ficha = t ? catalog.fichaEpisodio(titulo, t, ep) : null;
  return {
    id: ficha?.id ?? `${titulo.id}-t${ep.temporada}e${ep.numero}`,
    temporada: ep.temporada,
    numero: ep.numero,
    titulo: ep.titulo,
    sinopse: ep.sinopse,
    duracao: ep.duracao ?? null,
    cartaz: ep.cartaz ?? titulo.cartaz,
    url: ficha?.url ?? null,
    urlTocar: ficha?.urlTocar ?? null,
  };
}

/** Próximo episódio com a identificação dele. */
function blocoProximo(titulo, proximo) {
  if (!proximo) return null;
  const t = catalog.temporada(titulo, proximo.temporada);
  const ficha = t ? catalog.fichaEpisodio(titulo, t, proximo.episodio) : null;
  return {
    id: ficha?.id ?? `${titulo.id}-t${proximo.temporada}e${proximo.episodio.numero}`,
    temporada: proximo.temporada,
    numero: proximo.episodio.numero,
    titulo: proximo.episodio.titulo,
    urlTocar: ficha?.urlTocar ?? null,
  };
}

function criarReproducao({ titulo, preferencias, base, origem, clienteId, temporada, episodio, servidor = null }) {
  const { episodio: ep, fontes } = resolverAlvo(titulo, { temporada, episodio });
  if (!fontes.length) {
    throw naoEncontrado('Nenhuma fonte de reprodução cadastrada para este título.', { tituloId: titulo.id });
  }

  const lista = servidores(fontes, preferencias);
  const escolhido = servidor ? lista.find((item) => item.id === servidor) : null;
  const { token, payload } = tokens.criarToken({
    tituloId: titulo.id,
    temporada: ep?.temporada ?? null,
    episodio: ep?.numero ?? null,
    origem,
    clienteId,
    servidor: escolhido?.id ?? null,
  });

  const embedUrl = `${base}/embed/${token}`;
  const proximo = ep ? catalog.proximoEpisodio(titulo, ep.temporada, ep.numero) : null;

  return {
    sessao: {
      token,
      embed: embedUrl,
      expiraEm: new Date(payload.exp * 1000).toISOString(),
      ttl: payload.exp - payload.iat,
      iframe: `<iframe src="${embedUrl}" width="1280" height="720" style="border:0;border-radius:16px;overflow:hidden" allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`,
      proporcao: '16 / 9',
    },
    titulo: catalog.resumo(titulo),
    episodio: blocoEpisodio(titulo, ep),
    reproducao: {
      servidores: lista,
      recomendado: lista[0]?.id ?? null,
      legendas: lista.find((s) => s.recomendado)?.legendas ?? [],
      duracao: ep?.duracao ?? titulo.duracao ?? null,
      proximoEpisodio: blocoProximo(titulo, proximo),
    },
    regras: {
      iframeObrigatorio: true,
      origemSolicitada: origem,
      mensagem: 'Reproduza apenas dentro do iframe retornado em sessao.iframe.',
    },
  };
}

/** Dados entregues ao player (já validado o contexto de embed). */
function sessaoDoPlayer({ payload, base, preferencias, temporada = null, episodio = null }) {
  const titulo = catalog.buscarPorId(payload.t);
  if (!titulo) throw naoEncontrado('Título da sessão não existe mais.', { tituloId: payload.t });

  const { episodio: ep, fontes } = resolverAlvo(titulo, {
    temporada: temporada ?? payload.te,
    episodio: episodio ?? payload.ep,
  });
  if (!fontes.length) throw naoEncontrado('Nenhuma fonte disponível para esta sessão.');

  const ordenadas = ordenarFontes(fontes, preferencias);
  const proximo = ep ? catalog.proximoEpisodio(titulo, ep.temporada, ep.numero) : null;

  return {
    sessao: {
      expiraEm: new Date(payload.exp * 1000).toISOString(),
      servidorInicial: payload.s || null,
    },
    titulo: catalog.detalhe(titulo),
    episodio: blocoEpisodio(titulo, ep),
    fontes: ordenadas.map((fonte) => extrairUrlFonte(fonte, base)),
    preferencias,
    proximoEpisodio: blocoProximo(titulo, proximo),
  };
}

module.exports = {
  AUDIOS,
  normalizarAudio,
  ordenarFontes,
  servidores,
  resolverAlvo,
  criarReproducao,
  sessaoDoPlayer,
};
