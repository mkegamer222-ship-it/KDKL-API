'use strict';

/**
 * Lista de origens autorizadas a embutir o player.
 *
 * Aceita origens exatas (`https://site.com`) e curingas de subdomínio
 * (`https://*.site.com`). A própria origem da API é sempre permitida quando
 * `ALLOW_SELF_ORIGIN` estiver ativo — é o que faz a demo e a documentação
 * funcionarem sem cadastro.
 */

const config = require('../config');
const store = require('./store');
const { invalido } = require('./errors');
const { origemDe } = require('./http');

function normalizar(origem) {
  const texto = String(origem ?? '').trim().toLowerCase();
  if (!texto) throw invalido('Informe a origem.', { campo: 'origem' });

  if (texto === '*' ) {
    if (!config.qualquerOrigem) {
      throw invalido('Curinga total bloqueado. Ative ALLOW_ANY_ORIGIN para permitir.', { campo: 'origem' });
    }
    return '*';
  }

  const comEsquema = texto.includes('://') ? texto : `https://${texto}`;
  let url;
  try {
    url = new URL(comEsquema);
  } catch {
    throw invalido('Origem inválida. Use o formato https://exemplo.com.', { campo: 'origem' });
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw invalido('A origem precisa usar http ou https.', { campo: 'origem' });
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw invalido('Envie apenas a origem, sem caminho, query ou fragmento.', { campo: 'origem' });
  }
  if (url.hostname.startsWith('*.')) {
    const dominio = url.hostname.slice(2);
    if (!dominio.includes('.')) throw invalido('Curinga inválido.', { campo: 'origem' });
    return `${url.protocol}//*.${dominio}${url.port ? `:${url.port}` : ''}`;
  }
  return url.origin;
}

function listar() {
  return store.dados().origens.map((item) => ({ ...item }));
}

function adicionar(origem, rotulo = null) {
  const normalizada = normalizar(origem);
  return store.alterar((estado) => {
    const existente = estado.origens.find((item) => item.origem === normalizada);
    if (existente) {
      if (rotulo) existente.rotulo = String(rotulo).slice(0, 80);
      return { ...existente, jaExistia: true };
    }
    const registro = {
      origem: normalizada,
      rotulo: rotulo ? String(rotulo).slice(0, 80) : null,
      criadoEm: new Date().toISOString(),
    };
    estado.origens.push(registro);
    return { ...registro, jaExistia: false };
  });
}

function remover(origem) {
  const alvo = String(origem ?? '').trim().toLowerCase();
  return store.alterar((estado) => {
    const antes = estado.origens.length;
    estado.origens = estado.origens.filter((item) => item.origem !== alvo);
    return estado.origens.length !== antes;
  });
}

function correspondePadrao(padrao, origem) {
  if (padrao === '*') return true;
  if (padrao === origem) return true;
  const [protocolo, host] = padrao.split('://');
  if (!host || !host.startsWith('*.')) return false;
  const dominio = host.slice(2);
  try {
    const alvo = new URL(origem);
    return alvo.protocol === `${protocolo}:` && (alvo.hostname === dominio || alvo.hostname.endsWith(`.${dominio}`));
  } catch {
    return false;
  }
}

/** A origem está autorizada a embutir o player? */
function permitida(origem, origemPropria = null) {
  if (!origem) return false;
  if (config.qualquerOrigem) return true;
  if (config.permitirProprioHost && origemPropria && origem === origemPropria) return true;
  return listar().some((item) => correspondePadrao(item.origem, origem));
}

/** Valor de `frame-ancestors` para o CSP do player. */
function frameAncestors(origemPropria = null) {
  if (config.qualquerOrigem) return '*';
  const fontes = new Set(["'self'"]);
  if (origemPropria) {
    try {
      fontes.add(new URL(origemPropria).origin);
    } catch {
      /* ignora origem inválida */
    }
  }
  for (const item of listar()) fontes.add(item.origem);
  return [...fontes].join(' ');
}

function origemDeReferencia(req) {
  return origemDe(req.get('referer') || '');
}

module.exports = {
  normalizar,
  listar,
  adicionar,
  remover,
  permitida,
  frameAncestors,
  origemDeReferencia,
  correspondePadrao,
};
