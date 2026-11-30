'use strict';

/** Limite de requisições em memória (janela fixa por consumidor). */

const config = require('../config');
const { limiteExcedido } = require('./errors');

function criarLimitador({ max = 120, janela = config.limite.janela, nome = 'geral' } = {}) {
  const baldes = new Map();

  const limpar = () => {
    const agora = Date.now();
    for (const [chave, balde] of baldes) {
      if (balde.expira <= agora) baldes.delete(chave);
    }
  };
  const faxina = setInterval(limpar, 60_000);
  faxina.unref();

  return function limitador(req, res, next) {
    let identidade = req.cliente?.id;
    if (!identidade) identidade = `ip:${req.ip || 'desconhecido'}`;
    const chave = `${nome}:${identidade}`;

    const agora = Date.now();
    let balde = baldes.get(chave);
    if (!balde || balde.expira <= agora) {
      balde = { contagem: 0, expira: agora + janela };
      baldes.set(chave, balde);
    }
    balde.contagem += 1;

    const restante = Math.max(0, max - balde.contagem);
    const resetSegundos = Math.ceil((balde.expira - agora) / 1000);
    res.set({
      'RateLimit-Limit': String(max),
      'RateLimit-Remaining': String(restante),
      'RateLimit-Reset': String(resetSegundos),
      'RateLimit-Policy': `${max};w=${Math.round(janela / 1000)}`,
    });

    if (balde.contagem > max) {
      res.set('Retry-After', String(resetSegundos));
      return next(limiteExcedido('Muitas requisições em pouco tempo. Aguarde e tente novamente.'));
    }
    next();
  };
}

module.exports = { criarLimitador };
