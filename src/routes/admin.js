'use strict';

const express = require('express');
const origens = require('../lib/origins');
const config = require('../config');
const { exigirAdmin } = require('../lib/auth');
const { jsonPrivado, rota } = require('../lib/http');
const { naoEncontrado, invalido } = require('../lib/errors');

const router = express.Router();

router.use(exigirAdmin);

router.get(
  '/origens',
  rota((req, res) => {
    jsonPrivado(req, res, {
      total: origens.listar().length,
      itens: origens.listar(),
      politica: {
        qualquerOrigem: config.qualquerOrigem,
        proprioHostPermitido: config.permitirProprioHost,
        iframeObrigatorio: config.iframeObrigatorio,
      },
    });
  }),
);

router.post(
  '/origens',
  rota((req, res) => {
    const origem = req.body?.origem;
    if (!origem) throw invalido('Informe "origem".', { campo: 'origem' });
    const registro = origens.adicionar(origem, req.body?.rotulo ?? null);
    jsonPrivado(req, res, { item: registro }, { status: registro.jaExistia ? 200 : 201 });
  }),
);

router.delete(
  '/origens',
  rota((req, res) => {
    const alvo = req.query.origem || req.body?.origem;
    if (!alvo) throw invalido('Informe "origem" na query string.', { campo: 'origem' });
    const removido = origens.remover(alvo);
    if (!removido) throw naoEncontrado('Origem não cadastrada.');
    jsonPrivado(req, res, { removido: true, origem: alvo });
  }),
);

module.exports = router;
