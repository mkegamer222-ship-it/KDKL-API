'use strict';

/** Métricas leves em memória para o painel de status. */

const inicio = Date.now();

const estado = {
  requisicoes: 0,
  porRota: new Map(),
  erros: 0,
  embeds: 0,
  sessoes: 0,
  latenciaTotal: 0,
  latenciaAmostras: 0,
  ultimas: [],
};

function registrarRequisicao(req, res, duracaoMs) {
  estado.requisicoes += 1;
  estado.latenciaTotal += duracaoMs;
  estado.latenciaAmostras += 1;
  if (res.statusCode >= 500) estado.erros += 1;

  const rota = `${req.method} ${req.route?.path || req.path}`;
  const atual = estado.porRota.get(rota) || { rota, total: 0, media: 0 };
  atual.total += 1;
  atual.media = Math.round(((atual.media * (atual.total - 1) + duracaoMs) / atual.total) * 10) / 10;
  estado.porRota.set(rota, atual);
}

function registrarUltima(entrada) {
  estado.ultimas.unshift(entrada);
  if (estado.ultimas.length > 40) estado.ultimas.pop();
}

function resumo() {
  return {
    requisicoes: estado.requisicoes,
    erros: estado.erros,
    embeds: estado.embeds,
    sessoes: estado.sessoes,
    latenciaMediaMs: estado.latenciaAmostras
      ? Math.round((estado.latenciaTotal / estado.latenciaAmostras) * 10) / 10
      : 0,
    rotasMaisUsadas: [...estado.porRota.values()].sort((a, b) => b.total - a.total).slice(0, 8),
  };
}

function uptimeSegundos() {
  return Math.floor((Date.now() - inicio) / 1000);
}

module.exports = { estado, registrarRequisicao, registrarUltima, resumo, uptimeSegundos, inicio };
