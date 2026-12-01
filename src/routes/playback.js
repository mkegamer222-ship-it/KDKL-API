'use strict';

/**
 * Rotas de reprodução.
 *
 *   GET  /v1/tocar/:id                    → embed assinado + servidores (sem URLs de mídia)
 *   GET  /v1/sessoes/:token               → dados reais para o player (só dentro do iframe)
 *   POST /v1/sessoes/:token/progresso     → posição de reprodução
 *   POST /v1/sessoes/:token/favorito      → alterna "minha lista"
 *   POST /v1/sessoes/:token/falha         → player avisa que uma fonte não carregou
 *
 * O último endpoint é o que fecha o ciclo da verificação de qualidade: quando o
 * 1080p não carrega no navegador de alguém, a fonte é marcada como indisponível
 * e os próximos espectadores já começam no degrau seguinte (720p).
 */

const express = require('express');
const config = require('../config');
const catalog = require('../lib/catalog');
const library = require('../lib/library');
const playback = require('../lib/playback');
const origens = require('../lib/origins');
const guard = require('../lib/embedguard');
const metrics = require('../lib/metrics');
const disponibilidade = require('../lib/disponibilidade');
const { resolverCliente } = require('../lib/auth');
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

/** `?verificar=0|1` tem prioridade sobre a configuração global. */
function verificacaoDaSolicitacao(req) {
  const bruto = String(req.query.verificar ?? req.query.checar ?? '').trim().toLowerCase();
  if (!bruto) return null;
  if (['0', 'false', 'nao', 'não', 'no', 'off'].includes(bruto)) return false;
  return true;
}

/**
 * Analisa o contexto de embed do player.
 *
 * A rota que entrega as URLs de mídia é estrita: exige iframe, referenciador
 * autorizado e token válido. O modo playground (`EMBED_PLAYGROUND=1`) existe
 * só para depuração local e decide pelo Host da requisição — nunca pelo
 * `Referer`, que qualquer cliente consegue forjar.
 */
function sessaoDoPlayerAutorizada(req) {
  const origemPropria = origemDaRequisicao(req);
  const analise = guard.analisar(req, { origemPropria, contexto: true });

  if (!analise.ok) {
    const host = origemPropria.replace(/^https?:\/\//, '');
    const ehPlayground =
      config.playgroundLivre &&
      ['localhost', '127.0.0.1', '[::1]', 'e2b.app'].some((alvo) => host.startsWith(alvo) || host.endsWith(`.${alvo}`) || host.includes(`.${alvo}`));

    if (!ehPlayground) {
      throw erro(
        analise.motivo === 'token_expirado' ? 410 : 403,
        analise.motivo,
        analise.detalhe || 'Embed bloqueado.',
        { origem: analise.origem },
      );
    }
    if (!analise.payload) {
      throw erro(403, analise.motivo, 'Token de embed inválido.', { origem: analise.origem });
    }
    analise.ok = true;
    analise.motivo = 'permitido_playground';
    analise.detalhe = 'Verificação de contexto relaxada (EMBED_PLAYGROUND).';
  }

  return contextoDaSessao(req, analise.payload);
}

/**
 * Rotas de escrita do player (progresso, favorito, relato de falha): o token
 * assinado já identifica a sessão e o dono, então o contexto de iframe não é
 * exigido — elas não devolvem nenhum endereço de mídia.
 */
function sessaoDoToken(req) {
  const analise = guard.analisar(req, { origemPropria: origemDaRequisicao(req), contexto: false });
  if (!analise.ok) {
    throw erro(
      analise.motivo === 'token_expirado' ? 410 : 403,
      analise.motivo,
      analise.detalhe || 'Sessão inválida.',
      { origem: analise.origem },
    );
  }
  return contextoDaSessao(req, analise.payload);
}

function contextoDaSessao(req, payload) {
  // O token carrega a credencial que o emitiu; sem ela, vale o consumidor
  // anônimo desta requisição — é o que mantém progresso e favoritos coerentes.
  const clienteId = payload?.c || resolverCliente(req).id;
  return { payload, clienteId };
}

router.get(
  '/tocar/:id',
  // API SIMPLIFICADA: sem necessidade de token
  rota(async (req, res) => {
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

    const pacote = await playback.montarPacote(titulo, {
      origem: origemDaSolicitacao(req),
      origemPropria: origemDaRequisicao(req),
      temporada: req.query.temporada,
      episodio: req.query.episodio,
      qualidade: req.query.qualidade,
      servidor: req.query.servidor || null,
      verificar: verificacaoDaSolicitacao(req),
      preferencias: library.PREFERENCIAS_PADRAO, // API SIMPLIFICADA: sem biblioteca
      base: basePublica(req),
      clienteId: resolverCliente(req).id,
    });

    metrics.estado.embeds += 1;
    jsonPrivado(req, res, pacote);
  }),
);

router.get(
  '/sessoes/:token',
  rota(async (req, res) => {
    const { payload, clienteId } = sessaoDoPlayerAutorizada(req);
    const preferencias = clienteId ? library.obterPreferencias(clienteId) : library.PREFERENCIAS_PADRAO;

    const sessao = await playback.sessaoDoPlayer({
      payload,
      base: basePublica(req),
      preferencias,
      temporada: req.query.temporada,
      episodio: req.query.episodio,
      verificar: verificacaoDaSolicitacao(req),
    });

    sessao.progresso = clienteId ? library.obterProgresso(clienteId, sessao.titulo.id) : null;
    sessao.favorito = clienteId ? library.temFavorito(clienteId, sessao.titulo.id) : false;

    jsonPrivado(req, res, sessao);
  }),
);

router.post(
  '/sessoes/:token/progresso',
  rota((req, res) => {
    const { payload, clienteId } = sessaoDoToken(req);
    const corpo = req.body || {};
    const progresso = library.salvarProgresso(clienteId, {
      tituloId: payload.t,
      temporada: corpo.temporada ?? payload.te ?? null,
      episodio: corpo.episodio ?? payload.ep ?? null,
      posicao: corpo.posicao,
      duracao: corpo.duracao,
      concluido: corpo.concluido,
    });
    jsonPrivado(req, res, { progresso });
  }),
);

router.post(
  '/sessoes/:token/favorito',
  rota((req, res) => {
    const { payload, clienteId } = sessaoDoToken(req);
    const resultado = library.alternarFavorito(clienteId, payload.t);
    jsonPrivado(req, res, resultado);
  }),
);

/**
 * Relato de falha do player: marca a fonte como indisponível por um período
 * curto e devolve a qualidade que passa a ser recomendada (ex.: 720p quando o
 * 1080p não carregou).
 */
router.post(
  '/sessoes/:token/falha',
  rota(async (req, res) => {
    const { payload } = sessaoDoToken(req);
    const corpo = req.body || {};
    const servidor = String(corpo.servidor || corpo.id || '').trim();
    if (!servidor) throw invalido('Informe o "servidor" (id da fonte que falhou).', { campo: 'servidor' });

    const fonte = playback.fontePorId({
      payload,
      temporada: req.query.temporada,
      episodio: req.query.episodio,
      servidor,
    });
    if (!fonte) throw naoEncontrado('Esta fonte não pertence à sessão informada.', { servidor });

    const motivo = String(corpo.motivo || 'relato_player').slice(0, 64);
    disponibilidade.marcarIndisponivel(fonte.url, motivo);

    // Recalcula a recomendação com a fonte já marcada, para o player saber em
    // qual qualidade os próximos espectadores vão começar.
    const { fontes } = playback.resolverAlvo(catalog.buscarPorId(payload.t), {
      temporada: req.query.temporada ?? payload.te,
      episodio: req.query.episodio ?? payload.ep,
    });
    const anotadas = await playback.verificarFontes(fontes);
    const ordenadas = playback.ordenarFontes(anotadas, library.PREFERENCIAS_PADRAO);
    const resumo = disponibilidade.resumir(ordenadas);

    jsonPrivado(req, res, {
      registrado: true,
      servidor,
      motivo,
      qualidadeAnterior: Number(fonte.qualidade) || null,
      recomendado: ordenadas.find((f) => f.disponivel !== false)?.id ?? ordenadas[0]?.id ?? null,
      qualidade: resumo,
      validoPorSegundos: config.disponibilidade.cacheFalhaSegundos,
    });
  }),
);

module.exports = router;
