'use strict';

const express = require('express');
const config = require('../config');
const catalog = require('../lib/catalog');
const { jsonCacheavel, rota, basePublica } = require('../lib/http');
const { exigir } = require('../lib/auth');
const { naoEncontrado, invalido } = require('../lib/errors');
const endpoints = require('../docs/endpoints');
const { construirOpenAPI } = require('../docs/openapi');

const router = express.Router();

const TIPOS = new Set(['filme', 'serie', 'filmes', 'series']);

function validarTipo(tipo) {
  if (tipo === undefined || tipo === null || tipo === '') return null;
  const valor = String(tipo).toLowerCase();
  if (!TIPOS.has(valor)) {
    return { erro: 'Tipo inválido. Use filme, serie, filmes ou series.' };
  }
  return valor;
}

router.get(
  '/meta',
  rota((req, res) => {
    const base = basePublica(req);
    jsonCacheavel(
      req,
      res,
      {
        marca: config.marca,
        versao: config.versao,
        base,
        ambiente: config.ambiente,
        catalogo: catalog.metadados(),
        totais: {
          titulos: catalog.todos().length,
          filmes: catalog.todos().filter((t) => t.tipo === 'filme').length,
          series: catalog.todos().filter((t) => t.tipo === 'serie').length,
          generos: catalog.generos().length,
        },
        embed: {
          iframeObrigatorio: true,
          ttlSegundos: config.ttlEmbed,
          caminho: '/embed/{token}',
        },
        autenticacao: {
          modoAberto: config.modoAberto,
          cabecalho: 'X-API-Key', // API SIMPLIFICADA: sem necessidade de token, mas mantido para compatibilidade
          escopos: config.escoposConhecidos,
        },
        documentacao: {
          pagina: '/doc',
          openapi: '/openapi.json',
          endpoints: '/v1/meta/endpoints',
        },
      },
      { sMaxAge: 300, swr: 3600 },
    );
  }),
);

router.get(
  '/meta/endpoints',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    jsonCacheavel(
      req,
      res,
      {
        marca: config.marca,
        versao: config.versao,
        atualizadoEm: endpoints.atualizadoEm,
        categorias: endpoints.categorias,
        endpoints: endpoints.lista,
      },
      { sMaxAge: 3600, swr: 86_400 },
    );
  }),
);

router.get(
  '/catalogo',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const tipo = validarTipo(req.query.tipo);
    if (tipo?.erro) return res.status(400).json({ erro: { codigo: 'requisicao_invalida', mensagem: tipo.erro, status: 400 } });

    const dados = catalog.listar({
      tipo,
      genero: req.query.genero || null,
      ano: req.query.ano || null,
      destaque: req.query.destaque === '1' || req.query.destaque === 'true' ? true : null,
      ordenar: req.query.ordenar || 'relevancia',
      pagina: req.query.pagina,
      limite: req.query.limite,
    });

    jsonCacheavel(req, res, {
      ...dados,
      meta: catalog.metadados(),
    });
  }),
);

router.get(
  '/busca',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const termo = String(req.query.q || '').trim();
    if (!termo || termo.length < 2) {
      return res.status(400).json({
        erro: {
          codigo: 'requisicao_invalida',
          mensagem: 'Informe "q" com pelo menos 2 caracteres.',
          status: 400,
        },
      });
    }

    const tipo = validarTipo(req.query.tipo);
    if (tipo?.erro) return res.status(400).json({ erro: { codigo: 'requisicao_invalida', mensagem: tipo.erro, status: 400 } });

    const dados = catalog.listar({
      consulta: termo,
      tipo,
      genero: req.query.genero || null,
      ordenar: req.query.ordenar || 'relevancia',
      pagina: req.query.pagina,
      limite: req.query.limite,
    });

    jsonCacheavel(req, res, {
      ...dados,
      meta: catalog.metadados(),
      consulta: termo,
    });
  }),
);

router.get(
  '/generos',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    jsonCacheavel(req, res, { itens: catalog.generos() });
  }),
);

router.get(
  '/destaques',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    jsonCacheavel(req, res, { itens: catalog.destaques() });
  }),
);

router.get(
  '/titulos/:id',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });

    const detalhe = catalog.detalhe(titulo);

    if (req.query.temporada && req.query.episodio) {
      const t = catalog.temporada(titulo, req.query.temporada);
      const ep = t ? catalog.episodio(titulo, req.query.temporada, req.episodio) : null;
      if (!ep) throw naoEncontrado('Episódio não encontrado.');
      detalhe.episodioSelecionado = catalog.fichaEpisodio(titulo, t, ep);
    }

    jsonCacheavel(req, res, detalhe);
  }),
);

/**
 * Temporadas e episódios têm identificação própria:
 * temporada `66732-t1`, episódio `66732-t1e1`.
 */
router.get(
  '/titulos/:id/temporadas',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });
    if (titulo.tipo !== 'serie') throw invalido('Este título não é uma série.', { id: titulo.id, tipo: titulo.tipo });

    jsonCacheavel(req, res, {
      serie: catalog.resumo(titulo),
      totalTemporadas: titulo.temporadas.length,
      totalEpisodios: titulo.temporadas.reduce((soma, t) => soma + t.episodios.length, 0),
      itens: titulo.temporadas.map((t) => catalog.identificacaoTemporada(titulo, t)),
    });
  }),
);

router.get(
  '/titulos/:id/temporadas/:temporada',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });
    if (titulo.tipo !== 'serie') throw invalido('Este título não é uma série.', { id: titulo.id, tipo: titulo.tipo });

    const t = catalog.temporada(titulo, req.params.temporada);
    if (!t) throw naoEncontrado('Temporada não encontrada.', { id: titulo.id, temporada: req.params.temporada });

    jsonCacheavel(req, res, {
      serie: catalog.resumo(titulo),
      temporada: catalog.fichaTemporada(titulo, t),
    });
  }),
);

router.get(
  '/titulos/:id/temporadas/:temporada/episodios/:episodio',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });
    if (titulo.tipo !== 'serie') throw invalido('Este título não é uma série.', { id: titulo.id, tipo: titulo.tipo });

    const t = catalog.temporada(titulo, req.params.temporada);
    const ep = t ? catalog.episodio(titulo, req.params.temporada, req.params.episodio) : null;
    if (!ep) throw naoEncontrado('Episódio não encontrado.', { temporada: req.params.temporada, episodio: req.params.episodio });

    jsonCacheavel(req, res, {
      serie: catalog.resumo(titulo),
      episodio: catalog.fichaEpisodio(titulo, t, ep),
    });
  }),
);

/** Ficha do episódio pelo identificador dele (`66732-t1e1`). */
router.get(
  '/episodios/:episodioId',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const achado = catalog.buscarEpisodioPorId(req.params.episodioId);
    if (!achado) throw naoEncontrado('Episódio não encontrado.', { episodioId: req.params.episodioId });

    jsonCacheavel(req, res, {
      serie: catalog.resumo(achado.titulo),
      episodio: catalog.fichaEpisodio(achado.titulo, achado.temporada, achado.episodio),
    });
  }),
);

router.get(
  '/titulos/:id/relacionados',
  // API SIMPLIFICADA: sem necessidade de token
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });
    jsonCacheavel(req, res, { itens: catalog.relacionados(titulo, Number(req.query.limite) || 6) });
  }),
);

router.get(
  '/openapi.json',
  rota((req, res) => {
    jsonCacheavel(req, res, construirOpenAPI(basePublica(req)), { sMaxAge: 3600, swr: 86_400 });
  }),
);

module.exports = router;