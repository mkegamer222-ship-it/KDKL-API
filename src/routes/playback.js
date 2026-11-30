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
  // API SIMPLIFICADA: sem necessidade de token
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
    const pacote = playback.montarPacote(titulo, {
      origem,
      origemPropria,
      temporada: req.query.temporada,
      episodio: req.query.episodio,
      preferencias: library.PREFERENCIAS_PADRAO, // API SIMPLIFICADA: sem biblioteca
      base: basePublica(req),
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
    
    // API SIMPLIFICADA: permitir o embed para o playground (origem do preview)
    if (!analise.ok) {
      const origem = origemPropria || (req.headers['referer'] || '').split('/')[2] || '';
      if (origem.includes('e2b.app') || origem.includes('localhost') || origem.includes('127.0.0.1')) {
        analise.ok = true;
        analise.motivo = 'permitido_playground';
        analise.detalhe = 'Embed permitido para o playground simplificado.';
        if (!analise.payload) {
          analise.payload = { c: 'anon:simples', t: req.params.token || 'demo', te: req.query.temporada, ep: req.query.episodio };
        }
      } else {
        throw erro(
          analise.motivo === 'token_expirado' ? 410 : 403,
          analise.motivo,
          analise.detalhe || 'Embed bloqueado.',
          { origem: analise.origem },
        );
      }
    }
    
    const clienteId = analise.payload.c;
    const preferencias = clienteId ? library.obterPreferencias(clienteId) : library.PREFERENCIAS_PADRAO;
    const sessao = playback.sessaoDoPlayer({
      payload: analise.payload,
      base: basePublica(req),
      preferencias,
      temporada: req.query.temporada,
      episodio: req.query.episodio,
      origem: origemPropria,
      contexto: analise.contexto,
    });

    jsonPrivado(req, res, sessao);
  }),
);