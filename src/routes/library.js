'use strict';

const express = require('express');
const library = require('../lib/library');
const { exigir } = require('../lib/auth');
const { jsonPrivado, rota } = require('../lib/http');
const { invalido, naoEncontrado } = require('../lib/errors');

const router = express.Router();

router.get(
  '/preferencias',
  exigir('library'),
  rota((req, res) => {
    jsonPrivado(req, res, { preferencias: library.obterPreferencias(req.cliente.id) });
  }),
);

router.put(
  '/preferencias',
  exigir('library'),
  rota((req, res) => {
    const preferencias = library.salvarPreferencias(req.cliente.id, req.body || {});
    jsonPrivado(req, res, { preferencias });
  }),
);

router.post(
  '/preferencias/redefinir',
  exigir('library'),
  rota((req, res) => {
    jsonPrivado(req, res, { preferencias: library.redefinirPreferencias(req.cliente.id) });
  }),
);

router.get(
  '/favoritos',
  exigir('library'),
  rota((req, res) => {
    const itens = library.favoritos(req.cliente.id);
    jsonPrivado(req, res, { total: itens.length, itens });
  }),
);

router.post(
  '/favoritos',
  exigir('library'),
  rota((req, res) => {
    const tituloId = req.body?.tituloId || req.body?.titulo_id || req.body?.id;
    if (!tituloId) throw invalido('Informe "tituloId".', { campo: 'tituloId' });
    const favorito = library.adicionarFavorito(req.cliente.id, tituloId);
    jsonPrivado(req, res, { favorito: true, item: favorito }, { status: 201 });
  }),
);

router.delete(
  '/favoritos/:tituloId',
  exigir('library'),
  rota((req, res) => {
    const removido = library.removerFavorito(req.cliente.id, req.params.tituloId);
    if (!removido) throw naoEncontrado('Este título não está nos favoritos.');
    jsonPrivado(req, res, { favorito: false, tituloId: req.params.tituloId });
  }),
);

router.post(
  '/progresso',
  exigir('library'),
  rota((req, res) => {
    const corpo = req.body || {};
    const tituloId = corpo.tituloId || corpo.titulo_id;
    if (!tituloId) throw invalido('Informe "tituloId".', { campo: 'tituloId' });
    if (corpo.posicao === undefined) throw invalido('Informe "posicao" em segundos.', { campo: 'posicao' });

    const registro = library.salvarProgresso(req.cliente.id, {
      tituloId,
      temporada: corpo.temporada ?? null,
      episodio: corpo.episodio ?? null,
      posicao: corpo.posicao,
      duracao: corpo.duracao ?? null,
      concluido: corpo.concluido,
    });
    jsonPrivado(req, res, { progresso: registro });
  }),
);

router.get(
  '/historico',
  exigir('library'),
  rota((req, res) => {
    const itens = library.historico(req.cliente.id, {
      limite: req.query.limite,
      tipo: req.query.tipo || null,
    });
    jsonPrivado(req, res, { total: itens.length, itens });
  }),
);

router.delete(
  '/historico/:tituloId',
  exigir('library'),
  rota((req, res) => {
    const removido = library.removerProgresso(req.cliente.id, req.params.tituloId);
    if (!removido) throw naoEncontrado('Nenhum progresso registrado para este título.');
    jsonPrivado(req, res, { removido: true, tituloId: req.params.tituloId });
  }),
);

router.get(
  '/continuar',
  exigir('library'),
  rota((req, res) => {
    const itens = library.continuar(req.cliente.id, { limite: req.query.limite });
    jsonPrivado(req, res, { total: itens.length, itens });
  }),
);

module.exports = router;
