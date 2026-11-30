'use strict';

const express = require('express');
const config = require('../config');
const catalog = require('../lib/catalog');
const { jsonCacheavel, rota, basePublica } = require('../lib/http');
const { exigir } = require('../lib/auth');
const { naoEncontrado } = require('../lib/errors');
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
          cabecalho: 'X-API-Key',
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
  exigir('read'),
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
  exigir('read'),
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
      consulta: termo,
      ...dados,
    });
  }),
);

router.get(
  '/generos',
  exigir('read'),
  rota((req, res) => {
    jsonCacheavel(req, res, { itens: catalog.generos() });
  }),
);

router.get(
  '/destaques',
  exigir('read'),
  rota((req, res) => {
    jsonCacheavel(req, res, { itens: catalog.destaques() });
  }),
);

router.get(
  '/titulos/:id',
  exigir('read'),
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });

    const detalhe = catalog.detalhe(titulo);

    if (req.query.temporada && req.query.episodio) {
      const ep = catalog.episodio(titulo, req.query.temporada, req.query.episodio);
      if (!ep) throw naoEncontrado('Episódio não encontrado.');
      detalhe.episodioSelecionado = {
        temporada: Number(req.query.temporada),
        numero: ep.numero,
        titulo: ep.titulo,
        sinopse: ep.sinopse,
        duracao: ep.duracao ?? null,
        cartaz: ep.cartaz ?? titulo.cartaz,
      };
    }

    jsonCacheavel(req, res, detalhe);
  }),
);

router.get(
  '/titulos/:id/relacionados',
  exigir('read'),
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
