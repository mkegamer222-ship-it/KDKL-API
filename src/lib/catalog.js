'use strict';

/**
 * Acesso ao catálogo: índices, busca com pontuação, filtros e paginação.
 *
 * O arquivo `src/data/catalog.json` é a fonte de verdade. Para plugar conteúdo
 * próprio, basta manter o mesmo formato — nada aqui depende de terceiros.
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');

/**
 * `require` (em vez de `fs.readFileSync`) garante que o catálogo seja
 * empacotado junto da função serverless — não existe disco do projeto em
 * runtime na Vercel. O caminho alternativo cobre execuções exóticas.
 */
function lerCatalogo() {
  try {
    return require('../data/catalog.json');
  } catch {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'catalog.json'), 'utf8'));
  }
}

const CATALOGO = lerCatalogo();

let bruto;
let titulos;
let porId;

function carregar() {
  bruto = CATALOGO;
  titulos = bruto.titulos;
  porId = new Map();
  for (const t of titulos) {
    porId.set(String(t.id), t);
    if (t.tmdbId !== undefined) porId.set(String(t.tmdbId), t);
  }
  return bruto;
}

/** Remove acentos, pontuação e normaliza espaços. */
function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(texto) {
  return normalizar(texto).split(' ').filter((t) => t.length > 1);
}

/** Resumo público de um título (sem endereços de mídia). */
/** Hosts usados apenas pelos clipes de demonstração do catálogo de exemplo. */
const HOSTS_DEMONSTRACAO = new Set(['commondatastorage.googleapis.com', 'test-streams.mux.dev']);

function fonteDemonstracao(fonte) {
  try {
    return HOSTS_DEMONSTRACAO.has(new URL(String(fonte?.url || '')).host);
  } catch {
    return false;
  }
}

function fontesDoTitulo(titulo) {
  if (titulo.tipo !== 'serie') return titulo.fontes || [];
  return (titulo.temporadas || []).flatMap((t) => t.episodios.flatMap((ep) => ep.fontes || []));
}

/**
 * Classifica a mídia de um título a partir das URLs das fontes:
 * - `propria`: nenhuma fonte é de demonstração (o que você hospeda/licenciou);
 * - `demonstracao`: todas as fontes são clipes de demonstração;
 * - `mista`: parte das fontes é de demonstração;
 * - `indisponivel`: o título não tem fonte nenhuma.
 */
function midiaDe(titulo) {
  const fontes = fontesDoTitulo(titulo);
  if (!fontes.length) return 'indisponivel';
  const demo = fontes.filter(fonteDemonstracao).length;
  if (demo === 0) return 'propria';
  return demo === fontes.length ? 'demonstracao' : 'mista';
}

function resumo(titulo) {
  const base = {
    id: titulo.id,
    tmdbId: titulo.tmdbId ?? (Number.isFinite(Number(titulo.id)) ? Number(titulo.id) : null),
    tipo: titulo.tipo,
    titulo: titulo.titulo,
    tituloOriginal: titulo.tituloOriginal,
    ano: titulo.ano,
    sinopse: titulo.sinopse,
    generos: titulo.generos,
    pais: titulo.pais,
    estudio: titulo.estudio,
    classificacao: titulo.classificacao,
    nota: titulo.nota,
    duracao: titulo.duracao ?? null,
    duracaoMedia: titulo.duracaoMedia ?? null,
    destaque: Boolean(titulo.destaque),
    cartaz: titulo.cartaz,
    fundo: titulo.fundo,
    avisoMidia: titulo.avisoMidia ?? null,
    midia: midiaDe(titulo),
    url: `/v1/titulos/${titulo.id}`,
  };
  if (titulo.tipo === 'serie') {
    base.temporadas = (titulo.temporadas || []).length;
    base.episodios = (titulo.temporadas || []).reduce((total, t) => total + t.episodios.length, 0);
  }
  return base;
}

/** Detalhe completo, ainda sem URLs de reprodução. */
function detalhe(titulo) {
  const base = resumo(titulo);
  return {
    ...base,
    direcao: titulo.direcao ?? null,
    temporadas: (titulo.temporadas || []).map((t) => fichaTemporada(titulo, t)),
  };
}

function buscarPorId(id) {
  const chave = String(id ?? '').trim();
  if (!chave) return null;
  return porId.get(chave) || porId.get(chave.toLowerCase()) || null;
}

function todos() {
  return titulos;
}

function generos() {
  const contagem = new Map();
  for (const titulo of titulos) {
    for (const genero of titulo.generos) contagem.set(genero, (contagem.get(genero) || 0) + 1);
  }
  return [...contagem.entries()]
    .map(([nome, quantidade]) => ({ nome, quantidade }))
    .sort((a, b) => b.quantidade - a.quantidade || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Pontuação de relevância para uma consulta textual. */
function pontuar(titulo, termos, consultaNormalizada) {
  const campos = [
    { texto: normalizar(titulo.titulo), peso: 12 },
    { texto: normalizar(titulo.tituloOriginal), peso: 8 },
    { texto: normalizar(titulo.generos.join(' ')), peso: 4 },
    { texto: normalizar(titulo.direcao || ''), peso: 6 },
    { texto: normalizar(titulo.estudio || ''), peso: 3 },
    { texto: normalizar(titulo.sinopse), peso: 2 },
  ];

  let pontos = 0;
  for (const termo of termos) {
    for (const campo of campos) {
      if (!campo.texto) continue;
      if (campo.texto === termo) pontos += campo.peso * 2;
      else if (campo.texto.startsWith(termo)) pontos += campo.peso * 1.4;
      else if (campo.texto.includes(` ${termo}`)) pontos += campo.peso;
      else if (campo.texto.includes(termo)) pontos += campo.peso * 0.6;
    }
    if (String(titulo.ano) === termo) pontos += 10;
    const tmdb = titulo.tmdbId ?? titulo.id;
    if (String(tmdb) === termo) pontos += 60;
  }

  const tituloNormalizado = normalizar(titulo.titulo);
  if (consultaNormalizada && tituloNormalizado === consultaNormalizada) pontos += 40;
  else if (tituloNormalizado.startsWith(consultaNormalizada)) pontos += 18;
  else if (consultaNormalizada && tituloNormalizado.includes(consultaNormalizada)) pontos += 10;

  return Math.round(pontos * 100) / 100;
}

const ORDENACOES = {
  relevancia: null,
  titulo: (a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'),
  ano: (a, b) => (a.ano || 0) - (b.ano || 0),
  'ano-desc': (a, b) => (b.ano || 0) - (a.ano || 0),
  nota: (a, b) => (b.nota || 0) - (a.nota || 0),
};

function filtrar({ consulta = '', tipo = null, genero = null, ano = null, destaque = null } = {}) {
  const consultaNormalizada = normalizar(consulta);
  const termos = tokens(consulta);
  const tipoNormalizado = tipo ? (tipo === 'filmes' ? 'filme' : tipo === 'series' ? 'serie' : tipo) : null;

  const resultados = [];
  for (const titulo of titulos) {
    if (tipoNormalizado && titulo.tipo !== tipoNormalizado) continue;
    if (genero && !titulo.generos.some((g) => normalizar(g) === normalizar(genero))) continue;
    if (ano && Number(ano) !== titulo.ano) continue;
    if (destaque === true && !titulo.destaque) continue;

    if (!termos.length) {
      resultados.push({ titulo, relevancia: null });
      continue;
    }
    const relevancia = pontuar(titulo, termos, consultaNormalizada);
    if (relevancia >= 1.5) resultados.push({ titulo, relevancia });
  }
  return resultados;
}

function paginar(itens, { pagina = 1, limite = 20 } = {}) {
  const porPagina = Math.min(Math.max(Number(limite) || 20, 1), config.maxPagina);
  const totalPaginas = Math.max(1, Math.ceil(itens.length / porPagina));
  const paginaAtual = Math.min(Math.max(Number(pagina) || 1, 1), totalPaginas);
  const inicio = (paginaAtual - 1) * porPagina;
  return {
    itens: itens.slice(inicio, inicio + porPagina),
    paginacao: {
      pagina: paginaAtual,
      limite: porPagina,
      total: itens.length,
      paginas: totalPaginas,
      proxima: paginaAtual < totalPaginas ? paginaAtual + 1 : null,
      anterior: paginaAtual > 1 ? paginaAtual - 1 : null,
    },
  };
}

function listar({ consulta = '', tipo = null, genero = null, ano = null, destaque = null, ordenar = 'relevancia', pagina = 1, limite = 20 } = {}) {
  const filtrados = filtrar({ consulta, tipo, genero, ano, destaque });
  const comparador = ORDENACOES[ordenar] ?? null;

  if (comparador) {
    filtrados.sort((a, b) => comparador(a.titulo, b.titulo) || a.titulo.titulo.localeCompare(b.titulo.titulo, 'pt-BR'));
  } else {
    filtrados.sort((a, b) => (b.relevancia ?? 0) - (a.relevancia ?? 0) || (b.titulo.nota || 0) - (a.titulo.nota || 0));
  }

  const { itens, paginacao } = paginar(filtrados, { pagina, limite });
  return {
    itens: itens.map((item) => ({
      ...resumo(item.titulo),
      ...(item.relevancia !== null ? { relevancia: item.relevancia } : {}),
    })),
    paginacao,
  };
}

function destaques() {
  return titulos.filter((t) => t.destaque).map(resumo);
}

function relacionados(titulo, limite = 6) {
  const generosAlvo = new Set(titulo.generos);
  return titulos
    .filter((outro) => outro.id !== titulo.id)
    .map((outro) => {
      const comuns = outro.generos.filter((g) => generosAlvo.has(g)).length;
      return { outro, pontos: comuns * 2 + (outro.tipo === titulo.tipo ? 1 : 0) };
    })
    .filter((item) => item.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos || (b.outro.nota || 0) - (a.outro.nota || 0))
    .slice(0, limite)
    .map((item) => resumo(item.outro));
}

function temporada(titulo, numero) {
  return (titulo.temporadas || []).find((t) => t.numero === Number(numero)) || null;
}

function episodio(titulo, numeroTemporada, numeroEpisodio) {
  const t = temporada(titulo, numeroTemporada);
  if (!t) return null;
  return t.episodios.find((e) => e.numero === Number(numeroEpisodio)) || null;
}

/**
 * Identificadores canônicos de temporada e episódio.
 *
 * O título é identificado pelo TMDB id (`550`, `66732`). Temporadas e episódios não têm
 * id próprio quando o catálogo é montado à mão, então a identificação é derivada do
 * título + numeração: `66732-t1` (temporada 1) e `66732-t1e1` (episódio 1 da temporada 1).
 * Se você tiver o id do TMDB para a temporada/episódio, informe `temporadaId`/`episodioId`
 * (ou `tmdbId` no nível do objeto) e ele passa a ser usado — o derivado vira só um alias.
 */
function idTemporada(titulo, t) {
  return String(t?.temporadaId ?? t?.id ?? `${titulo.id}-t${t?.numero}`);
}

function idEpisodio(titulo, t, ep) {
  return String(ep?.episodioId ?? ep?.id ?? `${titulo.id}-t${t.numero}e${ep.numero}`);
}

function identificacaoTemporada(titulo, t) {
  return {
    id: idTemporada(titulo, t),
    numero: t.numero,
    tmdbId: t.tmdbId ?? null,
    totalEpisodios: t.episodios.length,
    url: `/v1/titulos/${titulo.id}/temporadas/${t.numero}`,
  };
}

function fichaEpisodio(titulo, t, ep) {
  return {
    id: idEpisodio(titulo, t, ep),
    temporada: t.numero,
    numero: ep.numero,
    tmdbId: ep.tmdbId ?? null,
    titulo: ep.titulo,
    sinopse: ep.sinopse,
    duracao: ep.duracao ?? null,
    cartaz: ep.cartaz ?? titulo.cartaz,
    url: `/v1/titulos/${titulo.id}/temporadas/${t.numero}/episodios/${ep.numero}`,
    urlTocar: `/v1/tocar/${titulo.id}?temporada=${t.numero}&episodio=${ep.numero}`,
  };
}

function fichaTemporada(titulo, t) {
  return {
    ...identificacaoTemporada(titulo, t),
    titulo: t.titulo,
    episodios: t.episodios.map((ep) => fichaEpisodio(titulo, t, ep)),
  };
}

/**
 * Resolve um episódio pelo identificador (canônico ou `tmdbId` do episódio).
 * Ex.: `66732-t1e1`. Devolve `{ titulo, temporada, episodio }` ou `null`.
 */
function buscarEpisodioPorId(identificador) {
  const chave = String(identificador ?? '').trim().toLowerCase();
  if (!chave) return null;
  for (const titulo of titulos) {
    for (const t of titulo.temporadas || []) {
      for (const ep of t.episodios) {
        if (idEpisodio(titulo, t, ep).toLowerCase() === chave) return { titulo, temporada: t, episodio: ep };
        if (ep.tmdbId !== undefined && String(ep.tmdbId).toLowerCase() === chave) {
          return { titulo, temporada: t, episodio: ep };
        }
      }
    }
  }
  return null;
}

/** Próximo episódio da série, na ordem de temporada/episódio. */
function proximoEpisodio(titulo, numeroTemporada, numeroEpisodio) {
  if (titulo.tipo !== 'serie') return null;
  const temporadas = titulo.temporadas || [];
  for (const t of temporadas) {
    if (t.numero !== Number(numeroTemporada)) continue;
    const ep = t.episodios.find((e) => e.numero === Number(numeroEpisodio));
    if (!ep) return null;
    const indice = t.episodios.indexOf(ep);
    if (indice + 1 < t.episodios.length) {
      return { temporada: t.numero, episodio: t.episodios[indice + 1] };
    }
    const proximaTemporada = temporadas.find((x) => x.numero === t.numero + 1);
    if (proximaTemporada?.episodios.length) {
      return { temporada: proximaTemporada.numero, episodio: proximaTemporada.episodios[0] };
    }
    return null;
  }
  return null;
}

/** Fontes de reprodução para um título ou episódio (com URLs — uso interno). */
function fontesBrutas(titulo, numeroTemporada = null, numeroEpisodio = null) {
  if (titulo.tipo === 'serie') {
    if (!numeroTemporada || !numeroEpisodio) {
      const primeira = (titulo.temporadas || [])[0];
      if (!primeira?.episodios?.length) return { episodio: null, fontes: [] };
      return { episodio: { temporada: primeira.numero, ...primeira.episodios[0] }, fontes: primeira.episodios[0].fontes || [] };
    }
    const ep = episodio(titulo, numeroTemporada, numeroEpisodio);
    if (!ep) return { episodio: null, fontes: [] };
    return { episodio: { temporada: Number(numeroTemporada), ...ep }, fontes: ep.fontes || [] };
  }
  return { episodio: null, fontes: titulo.fontes || [] };
}

function metadados() {
  return bruto.meta;
}

carregar();

module.exports = {
  normalizar,
  tokens,
  resumo,
  detalhe,
  buscarPorId,
  buscarEpisodioPorId,
  temporada,
  episodio,
  idTemporada,
  idEpisodio,
  identificacaoTemporada,
  fichaEpisodio,
  fichaTemporada,
  fonteDemonstracao,
  fontesDoTitulo,
  midiaDe,
  todos,
  generos,
  listar,
  destaques,
  relacionados,
  temporada,
  episodio,
  proximoEpisodio,
  fontesBrutas,
  metadados,
  paginar,
  recarregar: carregar,
};
