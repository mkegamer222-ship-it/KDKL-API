'use strict';

/**
 * Biblioteca do consumidor: preferências, progresso, histórico e favoritos.
 * Tudo é isolado por credencial (`cliente.id`) — nunca compartilhado entre
 * chaves diferentes.
 */

const config = require('../config');
const catalog = require('./catalog');
const store = require('./store');
const { invalido, naoEncontrado } = require('./errors');
const { AUDIOS } = require('./playback');

const QUALIDADES_VALIDAS = [2160, 1440, 1080, 720, 480, 360];

const PREFERENCIAS_PADRAO = Object.freeze({
  qualidade: [1080, 720, 480],
  audio: ['dublado', 'nacional', 'legendado', 'original'],
  legendas: 'pt-BR',
  autoplay: true,
  velocidade: 1,
});

function chave(clienteId, tituloId) {
  return `${clienteId}|${tituloId}`;
}

function sanitizarPreferencias(entrada = {}, atual = null) {
  const base = { ...PREFERENCIAS_PADRAO, ...(atual || {}) };
  const resultado = { ...base };

  if (entrada.qualidade !== undefined) {
    if (!Array.isArray(entrada.qualidade) || !entrada.qualidade.length) {
      throw invalido('"qualidade" deve ser uma lista não vazia.', { campo: 'qualidade' });
    }
    const lista = [...new Set(entrada.qualidade.map(Number))];
    for (const q of lista) {
      if (!QUALIDADES_VALIDAS.includes(q)) {
        throw invalido(`Qualidade ${q} não suportada.`, { campo: 'qualidade', aceitas: QUALIDADES_VALIDAS });
      }
    }
    resultado.qualidade = lista;
  }

  if (entrada.audio !== undefined) {
    if (!Array.isArray(entrada.audio) || !entrada.audio.length) {
      throw invalido('"audio" deve ser uma lista não vazia.', { campo: 'audio' });
    }
    const lista = entrada.audio.map((a) => String(a).toLowerCase());
    for (const a of lista) {
      if (!AUDIOS.includes(a)) throw invalido(`Áudio "${a}" não suportado.`, { campo: 'audio', aceitos: AUDIOS });
    }
    resultado.audio = [...new Set(lista)];
  }

  if (entrada.legendas !== undefined) {
    const idioma = String(entrada.legendas || '').trim();
    if (!/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(idioma)) {
      throw invalido('"legendas" deve ser um idioma como pt-BR ou en.', { campo: 'legendas' });
    }
    resultado.legendas = idioma;
  }

  if (entrada.autoplay !== undefined) resultado.autoplay = Boolean(entrada.autoplay);

  if (entrada.velocidade !== undefined) {
    const v = Number(entrada.velocidade);
    if (!Number.isFinite(v) || v < 0.5 || v > 2) {
      throw invalido('"velocidade" deve ficar entre 0.5 e 2.', { campo: 'velocidade' });
    }
    resultado.velocidade = Math.round(v * 100) / 100;
  }

  return resultado;
}

function obterPreferencias(clienteId) {
  const salvas = store.dados().preferencias[clienteId];
  return { ...PREFERENCIAS_PADRAO, ...(salvas || {}) };
}

function salvarPreferencias(clienteId, entrada) {
  const atuais = obterPreferencias(clienteId);
  const novas = sanitizarPreferencias(entrada, atuais);
  store.alterar((estado) => {
    estado.preferencias[clienteId] = novas;
  });
  return novas;
}

function redefinirPreferencias(clienteId) {
  store.alterar((estado) => {
    delete estado.preferencias[clienteId];
  });
  return { ...PREFERENCIAS_PADRAO };
}

function limitarHistorico(estado) {
  const chaves = Object.keys(estado.progresso);
  if (chaves.length <= config.maxHistorico) return;
  chaves
    .sort((a, b) => Date.parse(estado.progresso[a].atualizadoEm) - Date.parse(estado.progresso[b].atualizadoEm))
    .slice(0, chaves.length - config.maxHistorico)
    .forEach((k) => delete estado.progresso[k]);
}

function entradaProgresso(clienteId, tituloId) {
  return store.dados().progresso[chave(clienteId, tituloId)] || null;
}

function obterProgresso(clienteId, tituloId) {
  return entradaProgresso(clienteId, tituloId);
}

/**
 * Grava a posição de reprodução.
 * @param {string} clienteId
 * @param {{tituloId:string, temporada?:number|null, episodio?:number|null, posicao:number, duracao?:number|null, concluido?:boolean}} dados
 */
function salvarProgresso(clienteId, dados) {
  const titulo = catalog.buscarPorId(dados.tituloId);
  if (!titulo) throw naoEncontrado('Título não encontrado.', { tituloId: dados.tituloId });

  const posicao = Number(dados.posicao);
  const duracao = Number(dados.duracao) || null;
  if (!Number.isFinite(posicao) || posicao < 0) {
    throw invalido('"posicao" deve ser um número maior ou igual a zero.', { campo: 'posicao' });
  }
  if (duracao !== null && (!Number.isFinite(duracao) || duracao <= 0)) {
    throw invalido('"duracao" deve ser maior que zero.', { campo: 'duracao' });
  }

  let temporada = dados.temporada === undefined || dados.temporada === null ? null : Number(dados.temporada);
  let episodio = dados.episodio === undefined || dados.episodio === null ? null : Number(dados.episodio);
  if (titulo.tipo === 'serie') {
    if (temporada === null || episodio === null) {
      throw invalido('Para séries informe temporada e episódio.', { campos: ['temporada', 'episodio'] });
    }
    if (!catalog.episodio(titulo, temporada, episodio)) {
      throw naoEncontrado('Episódio não encontrado.', { temporada, episodio });
    }
  } else {
    temporada = null;
    episodio = null;
  }

  const percentual = duracao ? Math.min(100, Math.round((posicao / duracao) * 1000) / 10) : null;
  const concluido = dados.concluido === true || (percentual !== null && percentual >= 92);

  const registro = {
    tituloId: titulo.id,
    tipo: titulo.tipo,
    titulo: titulo.titulo,
    cartaz: titulo.cartaz,
    temporada,
    episodio,
    posicao: Math.round(posicao * 10) / 10,
    duracao,
    percentual,
    concluido,
    atualizadoEm: new Date().toISOString(),
  };

  store.alterar((estado) => {
    estado.progresso[chave(clienteId, titulo.id)] = registro;
    limitarHistorico(estado);
  });

  return registro;
}

function removerProgresso(clienteId, tituloId) {
  const alvo = catalog.buscarPorId(tituloId);
  const id = alvo ? alvo.id : String(tituloId);
  return store.alterar((estado) => {
    const k = chave(clienteId, id);
    if (!estado.progresso[k]) return false;
    delete estado.progresso[k];
    return true;
  });
}

function historico(clienteId, { limite = 20, tipo = null } = {}) {
  const prefixo = `${clienteId}|`;
  const itens = Object.entries(store.dados().progresso)
    .filter(([k]) => k.startsWith(prefixo))
    .map(([, valor]) => valor)
    .filter((item) => !tipo || item.tipo === tipo)
    .sort((a, b) => Date.parse(b.atualizadoEm) - Date.parse(a.atualizadoEm))
    .slice(0, Math.min(Math.max(Number(limite) || 20, 1), 100));

  return itens.map((item) => ({
    ...item,
    restante: item.duracao ? Math.max(0, Math.round(item.duracao - item.posicao)) : null,
    embed: `/v1/tocar/${item.tituloId}${item.temporada ? `?temporada=${item.temporada}&episodio=${item.episodio}` : ''}`,
  }));
}

function continuar(clienteId, { limite = 12 } = {}) {
  return historico(clienteId, { limite }).filter((item) => !item.concluido);
}

function favoritos(clienteId) {
  const prefixo = `${clienteId}|`;
  return Object.entries(store.dados().favoritos)
    .filter(([k]) => k.startsWith(prefixo))
    .map(([, valor]) => valor)
    .sort((a, b) => Date.parse(b.criadoEm) - Date.parse(a.criadoEm))
    .map((item) => {
      const titulo = catalog.buscarPorId(item.tituloId);
      return {
        ...item,
        ...(titulo ? { titulo: titulo.titulo, ano: titulo.ano, cartaz: titulo.cartaz, tipo: titulo.tipo, nota: titulo.nota } : {}),
      };
    });
}

function adicionarFavorito(clienteId, tituloId) {
  const titulo = catalog.buscarPorId(tituloId);
  if (!titulo) throw naoEncontrado('Título não encontrado.', { tituloId });
  const registro = {
    tituloId: titulo.id,
    titulo: titulo.titulo,
    tipo: titulo.tipo,
    ano: titulo.ano,
    cartaz: titulo.cartaz,
    nota: titulo.nota,
    criadoEm: new Date().toISOString(),
  };
  return store.alterar((estado) => {
    const k = chave(clienteId, titulo.id);
    const existente = estado.favoritos[k];
    estado.favoritos[k] = { ...registro, criadoEm: existente?.criadoEm || registro.criadoEm };
    return { ...estado.favoritos[k], jaExistia: Boolean(existente) };
  });
}

function removerFavorito(clienteId, tituloId) {
  const titulo = catalog.buscarPorId(tituloId);
  const id = titulo ? titulo.id : String(tituloId);
  return store.alterar((estado) => {
    const k = chave(clienteId, id);
    if (!estado.favoritos[k]) return false;
    delete estado.favoritos[k];
    return true;
  });
}

function alternarFavorito(clienteId, tituloId) {
  const titulo = catalog.buscarPorId(tituloId);
  if (!titulo) throw naoEncontrado('Título não encontrado.', { tituloId });
  const k = chave(clienteId, titulo.id);
  if (store.dados().favoritos[k]) {
    removerFavorito(clienteId, titulo.id);
    return { favorito: false, tituloId: titulo.id };
  }
  adicionarFavorito(clienteId, titulo.id);
  return { favorito: true, tituloId: titulo.id };
}

/** O título está na lista desta credencial? */
function temFavorito(clienteId, tituloId) {
  const alvo = catalog.buscarPorId(tituloId);
  const id = alvo ? alvo.id : String(tituloId);
  return Boolean(store.dados().favoritos[chave(clienteId, id)]);
}

module.exports = {
  PREFERENCIAS_PADRAO,
  QUALIDADES_VALIDAS,
  obterPreferencias,
  salvarPreferencias,
  redefinirPreferencias,
  sanitizarPreferencias,
  obterProgresso,
  salvarProgresso,
  removerProgresso,
  historico,
  continuar,
  favoritos,
  adicionarFavorito,
  removerFavorito,
  alternarFavorito,
  temFavorito,
};
