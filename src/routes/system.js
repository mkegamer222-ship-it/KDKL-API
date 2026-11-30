'use strict';

const fs = require('node:fs');
const express = require('express');
const config = require('../config');
const catalog = require('../lib/catalog');
const metrics = require('../lib/metrics');
const origens = require('../lib/origins');
const store = require('../lib/store');
const { jsonCacheavel, rota, basePublica } = require('../lib/http');

const router = express.Router();

router.get(
  '/saude',
  rota((req, res) => {
    let armazenamento = 'ok';
    try {
      fs.accessSync(config.pastaDados, fs.constants.W_OK);
    } catch {
      armazenamento = 'sem_escrita';
    }

    const titulos = catalog.todos();
    const fontes = titulos.reduce((total, titulo) => {
      if (titulo.tipo === 'serie') {
        return total + (titulo.temporadas || []).reduce(
          (soma, t) => soma + t.episodios.reduce((s, e) => s + (e.fontes?.length || 0), 0),
          0,
        );
      }
      return total + (titulo.fontes?.length || 0);
    }, 0);

    const saudavel = armazenamento === 'ok';

    jsonCacheavel(
      req,
      res,
      {
        status: saudavel ? 'ok' : 'degradado',
        marca: config.marca,
        versao: config.versao,
        base: basePublica(req),
        uptimeSegundos: metrics.uptimeSegundos(),
        agora: new Date().toISOString(),
        verificacoes: {
          armazenamento,
          catalogo: titulos.length ? 'ok' : 'vazio',
          origensAutorizadas: origens.listar().length,
          modoAberto: config.modoAberto,
          iframeObrigatorio: config.iframeObrigatorio,
        },
        catalogo: {
          titulos: titulos.length,
          fontes,
          generos: catalog.generos().length,
        },
        uso: metrics.resumo(),
      },
      { sMaxAge: 30, swr: 120 },
    );
  }),
);

router.get(
  '/estatisticas',
  rota((req, res) => {
    const titulos = catalog.todos();
    const dados = store.dados();
    const progresso = Object.values(dados.progresso);

    const porTitulo = new Map();
    for (const item of progresso) porTitulo.set(item.tituloId, (porTitulo.get(item.tituloId) || 0) + 1);
    const maisAssistidos = [...porTitulo.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tituloId, sessoes]) => {
        const titulo = catalog.buscarPorId(tituloId);
        return { tituloId, titulo: titulo?.titulo ?? tituloId, sessoes };
      });

    jsonCacheavel(
      req,
      res,
      {
        catalogo: {
          titulos: titulos.length,
          generos: catalog.generos(),
          anoMin: Math.min(...titulos.map((t) => t.ano)),
          anoMax: Math.max(...titulos.map((t) => t.ano)),
          midia: titulos.reduce(
            (acc, t) => {
              acc[catalog.midiaDe(t)] = (acc[catalog.midiaDe(t)] || 0) + 1;
              return acc;
            },
            { propria: 0, mista: 0, demonstracao: 0, indisponivel: 0 },
          ),
        },
        biblioteca: {
          favoritos: Object.keys(dados.favoritos).length,
          progressos: progresso.length,
          concluidos: progresso.filter((p) => p.concluido).length,
          maisAssistidos,
        },
        plataforma: {
          embeds: metrics.estado.embeds,
          sessoes: metrics.estado.sessoes,
          requisicoes: metrics.estado.requisicoes,
        },
        origens: origens.listar().length,
      },
      { sMaxAge: 60, swr: 300 },
    );
  }),
);

module.exports = router;
