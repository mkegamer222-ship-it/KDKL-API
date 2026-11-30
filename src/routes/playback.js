'use strict';

const express = require('express');
const config = require('../config');
const catalog = require('../lib/catalog');
const library = require('../lib/library');
const playback = require('../lib/playback');
const origens = require('../lib/origins');
const guard = require('../lib/embedguard');
const metrics = require('../lib/metrics');
const { exigir } = require('../lib/auth');
const { basePublica, jsonPrivado, origemDaRequisicao, rota } = require('../lib/http');
const { naoEncontrado, invalido, proibido, erro } = require('../lib/errors');

const router = express.Router();

/** Valida e normaliza a origem informada pelo consumidor. */
function origemDaSolicitacao(req) {
  const bruto = (req.get('origin') || req.query.origem || '').trim();
  if (!bruto) return null;
  try {
    return origens.normalizar(bruto);
  } catch {
    throw invalido('Origem inválida. Use o formato https://seusite.com.', { campo: 'origem' });
  }
}

router.get(
  '/tocar/:id',
  exigir('play'),
  rota((req, res) => {
    const titulo = catalog.buscarPorId(req.params.id);
    if (!titulo) throw naoEncontrado('Título não encontrado.', { id: req.params.id });

    if (titulo.tipo === 'serie' && (!req.query.temporada || !req.query.episodio)) {
      const primeira = titulo.temporadas?.[0]?.episodios?.[0];
      if (primeira) {
        return res.redirect(
          302,
          `${basePublica(req)}/v1/tocar/${titulo.id}?temporada=${titulo.temporadas[0].numero}&episodio=${primeira.numero}${
            req.query.origem ? `&origem=${encodeURIComponent(req.query.origem)}` : ''
          }`,
        );
      }
    }

    const origem = origemDaSolicitacao(req);
    const origemPropria = origemDaRequisicao(req);
    if (origem && !origens.permitida(origem, origemPropria)) {
      throw proibido(
        `A origem ${origem} não está autorizada a embutir o player. Cadastre-a em POST /v1/admin/origens.`,
        { origem, documentacao: '/doc#admin' },
      );
    }

    const preferencias = library.obterPreferencias(req.cliente.id);
    const pacote = playback.criarReproducao({
      titulo,
      preferencias,
      base: basePublica(req),
      origem,
      clienteId: req.cliente.id,
      temporada: req.query.temporada,
      episodio: req.query.episodio,
      servidor: req.query.servidor || null,
    });

    metrics.estado.embeds += 1;
    jsonPrivado(req, res, pacote);
  }),
);

router.get(
  '/sessoes/:token',
  rota((req, res) => {
    const origemPropria = origemDaRequisicao(req);
    const analise = guard.analisar(req, { origemPropria, contexto: true });
    if (!analise.ok) {
      throw erro(
        analise.motivo === 'token_expirado' ? 410 : 403,
        analise.motivo,
        analise.detalhe || 'Embed bloqueado.',
        { origem: analise.origem },
      );
    }

    const clienteId = analise.payload.c;
    const preferencias = clienteId ? library.obterPreferencias(clienteId) : library.PREFERENCIAS_PADRAO;
    const sessao = playback.sessaoDoPlayer({
      payload: analise.payload,
      base: basePublica(req),
      preferencias,
      temporada: req.query.temporada,
      episodio: req.query.episodio,
    });

    if (clienteId) {
      sessao.progresso = library.obterProgresso(clienteId, analise.payload.t);
      sessao.favorito = library
        .favoritos(clienteId)
        .some((item) => item.tituloId === analise.payload.t);
    }

    metrics.estado.sessoes += 1;
    jsonPrivado(req, res, sessao);
  }),
);

router.post(
  '/sessoes/:token/progresso',
  rota((req, res) => {
    const analise = guard.analisar(req, {
      origemPropria: origemDaRequisicao(req),
      contexto: false,
    });
    if (!analise.ok) throw erro(403, analise.motivo, analise.detalhe || 'Sessão inválida.');
    if (!analise.payload.c) throw proibido('Sessão sem biblioteca associada.');

    const registro = library.salvarProgresso(analise.payload.c, {
      tituloId: analise.payload.t,
      temporada: req.body?.temporada ?? analise.payload.te,
      episodio: req.body?.episodio ?? analise.payload.ep,
      posicao: req.body?.posicao,
      duracao: req.body?.duracao,
      concluido: req.body?.concluido,
    });
    jsonPrivado(req, res, { progresso: registro });
  }),
);

router.post(
  '/sessoes/:token/favorito',
  rota((req, res) => {
    const analise = guard.analisar(req, {
      origemPropria: origemDaRequisicao(req),
      contexto: false,
    });
    if (!analise.ok) throw erro(403, analise.motivo, analise.detalhe || 'Sessão inválida.');
    if (!analise.payload.c) throw proibido('Sessão sem biblioteca associada.');

    const resultado = library.alternarFavorito(analise.payload.c, analise.payload.t);
    jsonPrivado(req, res, resultado);
  }),
);

module.exports = router;
module.exports.origemDaSolicitacao = origemDaSolicitacao;
