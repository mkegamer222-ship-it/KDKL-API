'use strict';

/**
 * Montagem da reprodução.
 *
 * Regra central: a API pública nunca devolve endereços de mídia. Ela devolve
 * um embed assinado (`/embed/<token>`) e um resumo dos servidores. As URLs
 * reais só são entregues ao documento do player, que roda na mesma origem da
 * API e, obrigatoriamente, dentro de um iframe.
 *
 * Antes de recomendar, as fontes passam pela verificação de disponibilidade
 * (`src/lib/disponibilidade.js`): se o 1080p de um conteúdo específico está
 * fora do ar — ou o manifesto só entrega 720p — a recomendação já sai rebaixada
 * para a qualidade que responde.
 */

const catalog = require('./catalog');
const tokens = require('./tokens');
const origens = require('./origins');
const disponibilidade = require('./disponibilidade');
const { invalido, naoEncontrado, proibido } = require('./errors');

const AUDIOS = ['dublado', 'nacional', 'legendado', 'original'];
const NOMES_SERVIDOR = ['Servidor Principal', 'Servidor 1', 'Servidor 2', 'Servidor 3', 'Servidor 4', 'Servidor 5', 'Servidor 6'];

function normalizarAudio(audio) {
  const texto = String(audio || '').toLowerCase().trim();
  return AUDIOS.includes(texto) ? texto : 'original';
}

/** Qualidade que vale para ordenar: a verificada, quando existe. */
function qualidadeEfetiva(fonte) {
  return Number(fonte?.qualidadeVerificada || fonte?.qualidade) || null;
}

/**
 * Ordena as fontes conforme as preferências (disponibilidade → qualidade →
 * áudio → legendas). A ordem é prioridade, não filtro absoluto: uma fonte fora
 * da lista ainda entra, só que depois das preferidas. Fontes que a verificação
 * apontou como indisponíveis vão para o fim — assim o player começa direto na
 * qualidade que responde.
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
    const indice = qualidadePreferida.indexOf(qualidadeEfetiva(fonte));
    return indice === -1 ? qualidadePreferida.length + 1 : indice;
  };
  const pesoAudio = (fonte) => {
    const indice = audioPreferido.indexOf(normalizarAudio(fonte.audio));
    return indice === -1 ? audioPreferido.length + 1 : indice;
  };
  const pesoLegenda = (fonte) =>
    (fonte.legendas || []).some((l) => String(l.idioma).toLowerCase() === legendaPreferida) ? 0 : 1;
  const pesoDisponibilidade = (fonte) => (fonte.disponivel === false ? 1 : 0);

  return [...fontes]
    .map((fonte, indice) => ({ fonte, indice }))
    .sort((a, b) => {
      const d = pesoDisponibilidade(a.fonte) - pesoDisponibilidade(b.fonte);
      if (d !== 0) return d;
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

/** Item público da lista de servidores — nunca contém endereço de mídia. */
function descreverServidor(fonte, indice) {
  return {
    id: fonte.id,
    nome: NOMES_SERVIDOR[indice] || `Servidor ${indice}`,
    rotulo: fonte.rotulo || null,
    qualidade: Number(fonte.qualidade) || null,
    qualidadeVerificada: qualidadeEfetiva(fonte),
    audio: normalizarAudio(fonte.audio),
    tipo: fonte.tipo || 'mp4',
    legendas: (fonte.legendas || []).map((l) => ({ idioma: l.idioma, rotulo: l.rotulo })),
    recomendado: indice === 0,
    disponivel: fonte.disponivel !== false,
    rebaixado: Boolean(fonte.rebaixada),
    verificacao: fonte.verificacao
      ? {
          estado: fonte.verificacao.estado,
          motivo: fonte.verificacao.motivo,
          observacao: fonte.verificacao.observacao ?? null,
          alturaMaxima: fonte.verificacao.alturaMaxima ?? null,
          latenciaMs: fonte.verificacao.latenciaMs ?? null,
        }
      : null,
  };
}

/** Lista neutra de servidores, sem URLs. */
function servidores(fontes, preferencias) {
  return ordenarFontes(fontes, preferencias).map(descreverServidor);
}

function resolverAlvo(titulo, { temporada = null, episodio = null } = {}) {
  if (titulo.tipo !== 'serie') return { episodio: null, fontes: titulo.fontes || [] };

  const { episodio: ep, fontes } = catalog.fontesBrutas(titulo, temporada, episodio);
  if (!ep) throw naoEncontrado('Temporada ou episódio não encontrado.', { tituloId: titulo.id });
  return { episodio: ep, fontes };
}

/**
 * Sonda as fontes e devolve a lista anotada (disponibilidade + qualidade real).
 * `ativo` aceita `true`/`false`/`null` — `null` usa a configuração global.
 * Nunca lança: se a verificação falhar por completo, as fontes seguem sem anotação.
 */
async function verificarFontes(fontes, ativo = null) {
  try {
    const resultados = await disponibilidade.verificarFontes(fontes, { ativo });
    return disponibilidade.anotarFontes(fontes, resultados);
  } catch (falha) {
    console.warn('[disponibilidade] verificação ignorada:', falha?.message || falha);
    return [...fontes];
  }
}

/**
 * Preferências com a sugestão de qualidade da requisição (`?qualidade=720`).
 * A sugestão vira prioridade, sem descartar as demais.
 */
function comSugestaoDeQualidade(preferencias = {}, qualidade = null) {
  const sugerida = Number(qualidade);
  if (!Number.isFinite(sugerida) || sugerida <= 0) return preferencias;
  const atuais = Array.isArray(preferencias.qualidade) ? preferencias.qualidade.map(Number) : [1080, 720, 480];
  if (atuais[0] === sugerida) return preferencias;
  return { ...preferencias, qualidade: [sugerida, ...atuais.filter((q) => q !== sugerida)] };
}

function extrairUrlFonte(fonte, base) {
  const legendaUrl = (l) => (l.url?.startsWith('/') ? `${base}${l.url}` : l.url);
  return {
    id: fonte.id,
    rotulo: fonte.rotulo || null,
    qualidade: Number(fonte.qualidade) || null,
    qualidadeVerificada: qualidadeEfetiva(fonte),
    audio: normalizarAudio(fonte.audio),
    tipo: fonte.tipo || 'mp4',
    url: fonte.url,
    disponivel: fonte.disponivel !== false,
    rebaixada: Boolean(fonte.rebaixada),
    verificacao: fonte.verificacao
      ? {
          estado: fonte.verificacao.estado,
          motivo: fonte.verificacao.motivo,
          observacao: fonte.verificacao.observacao ?? null,
          alturaMaxima: fonte.verificacao.alturaMaxima ?? null,
          latenciaMs: fonte.verificacao.latenciaMs ?? null,
        }
      : null,
    legendas: (fonte.legendas || []).map((l) => ({
      idioma: l.idioma,
      rotulo: l.rotulo || l.idioma,
      url: legendaUrl(l),
    })),
  };
}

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
  const ficha = t ? catalog.fichaEpisodio(titulo, t, proximo) : null;
  return {
    id: ficha?.id ?? `${titulo.id}-t${proximo.temporada}e${proximo.episodio.numero}`,
    temporada: proximo.temporada,
    numero: proximo.episodio.numero,
    titulo: proximo.episodio.titulo,
    urlTocar: ficha?.urlTocar ?? null,
  };
}

/**
 * Escolhe o servidor inicial do player: o pedido pelo consumidor, desde que
 * disponível; senão o primeiro que a verificação liberou.
 */
function escolherServidorInicial(idPedido, ordenadas) {
  if (!ordenadas.length) return null;
  const pedido = idPedido ? ordenadas.find((f) => f.id === idPedido) : null;
  if (pedido && pedido.disponivel !== false) return pedido.id;
  const disponivel = ordenadas.find((f) => f.disponivel !== false);
  return (disponivel || ordenadas[0]).id;
}

/** Corpo comum do pacote devolvido por `/v1/tocar/:id`. */
function pacote({ titulo, ep, ordenadas, preferencias, base, origem, clienteId, servidor = null }) {
  const lista = ordenadas.map(descreverServidor);
  const escolhido = servidor ? lista.find((item) => item.id === servidor) : null;
  const { token, payload } = tokens.criarToken({
    tituloId: titulo.id,
    temporada: ep?.temporada ?? null,
    episodio: ep?.numero ?? null,
    origem,
    clienteId,
    // Pedido explícito é respeitado; sem pedido, vale a melhor fonte disponível.
    // (Se o escolhido estiver fora do ar, o player rebaixa sozinho ao abrir.)
    servidor: escolhido?.id ?? escolherServidorInicial(null, ordenadas),
  });

  const embedUrl = `${base}/embed/${token}`;
  const proximo = ep ? catalog.proximoEpisodio(titulo, ep.temporada, ep.numero) : null;
  const resumo = disponibilidade.resumir(ordenadas);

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
      recomendado: lista.find((item) => item.recomendado)?.id ?? lista[0]?.id ?? null,
      legendas: lista.find((s) => s.recomendado)?.legendas ?? [],
      duracao: ep?.duracao ?? titulo.duracao ?? null,
      qualidade: resumo,
      proximoEpisodio: blocoProximo(titulo, proximo),
    },
    regras: {
      iframeObrigatorio: true,
      origemSolicitada: origem,
      mensagem: 'Reproduza apenas dentro do iframe retornado em sessao.iframe.',
    },
  };
}

/**
 * Cria o pacote de reprodução sem verificação de disponibilidade.
 * Mantido para quem já chama a função diretamente; prefira `montarPacote`.
 */
function criarReproducao({ titulo, preferencias, base, origem, clienteId, temporada, episodio, servidor = null }) {
  const { episodio: ep, fontes } = resolverAlvo(titulo, { temporada, episodio });
  if (!fontes.length) {
    throw naoEncontrado('Nenhuma fonte de reprodução cadastrada para este título.', { tituloId: titulo.id });
  }
  return pacote({
    titulo,
    ep,
    ordenadas: ordenarFontes(fontes, preferencias),
    preferencias,
    base,
    origem,
    clienteId,
    servidor,
  });
}

/**
 * Pacote completo de `GET /v1/tocar/:id`: valida a origem que vai embutir,
 * verifica a disponibilidade das fontes e devolve o embed com a qualidade
 * recomendada já rebaixada quando o 1080p não responde.
 */
async function montarPacote(titulo, {
  origem = null,
  origemPropria = null,
  temporada = null,
  episodio = null,
  preferencias = {},
  base = '',
  clienteId = null,
  servidor = null,
  qualidade = null,
  verificar = null,
} = {}) {
  const origemDoEmbed = origem || origemPropria || null;
  if (origemDoEmbed && !origens.permitida(origemDoEmbed, origemPropria)) {
    throw proibido('A origem informada não está autorizada a embutir o player.', {
      origem: origemDoEmbed,
      detalhe: 'Cadastre a origem em POST /v1/admin/origens ou use uma origem já autorizada.',
    });
  }

  const { episodio: ep, fontes } = resolverAlvo(titulo, { temporada, episodio });
  if (!fontes.length) {
    throw naoEncontrado('Nenhuma fonte de reprodução cadastrada para este título.', { tituloId: titulo.id });
  }

  const preferenciasEfetivas = comSugestaoDeQualidade(preferencias, qualidade);
  const anotadas = await verificarFontes(fontes, verificar);
  const ordenadas = ordenarFontes(anotadas, preferenciasEfetivas);

  if (servidor && !ordenadas.some((f) => f.id === servidor)) {
    throw invalido('Servidor não encontrado para este título.', {
      campo: 'servidor',
      disponiveis: ordenadas.map((f) => f.id),
    });
  }

  return pacote({ titulo, ep, ordenadas, preferencias: preferenciasEfetivas, base, origem: origemDoEmbed, clienteId, servidor });
}

/** Dados entregues ao player (já validado o contexto de embed). */
async function sessaoDoPlayer({ payload, base, preferencias, temporada = null, episodio = null, verificar = null }) {
  const titulo = catalog.buscarPorId(payload.t);
  if (!titulo) throw naoEncontrado('Título da sessão não existe mais.', { tituloId: payload.t });

  const { episodio: ep, fontes } = resolverAlvo(titulo, {
    temporada: temporada ?? payload.te,
    episodio: episodio ?? payload.ep,
  });
  if (!fontes.length) throw naoEncontrado('Nenhuma fonte disponível para esta sessão.');

  const anotadas = await verificarFontes(fontes, verificar);
  const ordenadas = ordenarFontes(anotadas, preferencias);
  const proximo = ep ? catalog.proximoEpisodio(titulo, ep.temporada, ep.numero) : null;

  return {
    sessao: {
      expiraEm: new Date(payload.exp * 1000).toISOString(),
      servidorInicial: escolherServidorInicial(payload.s || null, ordenadas),
    },
    titulo: catalog.detalhe(titulo),
    episodio: blocoEpisodio(titulo, ep),
    fontes: ordenadas.map((fonte) => extrairUrlFonte(fonte, base)),
    qualidade: disponibilidade.resumir(ordenadas),
    preferencias,
    proximoEpisodio: blocoProximo(titulo, proximo),
  };
}

/**
 * Localiza a fonte bruta (com URL) de uma sessão — usado pelo relato de falha
 * do player, que precisa saber qual endereço marcar como indisponível.
 */
function fontePorId({ payload, temporada = null, episodio = null, servidor }) {
  const titulo = catalog.buscarPorId(payload.t);
  if (!titulo || !servidor) return null;
  try {
    const { fontes } = resolverAlvo(titulo, {
      temporada: temporada ?? payload.te,
      episodio: episodio ?? payload.ep,
    });
    return fontes.find((f) => f.id === servidor) || null;
  } catch {
    return null;
  }
}

module.exports = {
  AUDIOS,
  normalizarAudio,
  qualidadeEfetiva,
  ordenarFontes,
  servidores,
  resolverAlvo,
  verificarFontes,
  criarReproducao,
  montarPacote,
  sessaoDoPlayer,
  fontePorId,
  escolherServidorInicial,
};
