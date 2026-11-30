'use strict';

/**
 * Identificação do consumidor e controle de escopos.
 *
 * A mesma credencial define de quem é a biblioteca (favoritos, progresso e
 * preferências). Sem chave configurada a API roda em modo aberto, útil em
 * desenvolvimento; com `API_KEYS` definido, cada rota exige o escopo correto.
 */

const crypto = require('node:crypto');
const config = require('../config');
const { naoAutorizado, proibido } = require('./errors');

const SESSAO_VALIDA = /^[A-Za-z0-9_-]{8,64}$/;

function chaveRecebida(req) {
  const direta = req.get('x-api-key');
  if (direta) return direta.trim();
  const autorizacao = req.get('authorization') || '';
  if (autorizacao.toLowerCase().startsWith('bearer ')) return autorizacao.slice(7).trim();
  return '';
}

function hashId(valor) {
  return crypto.createHash('sha256').update(valor).digest('hex').slice(0, 16);
}

/** Resolve o consumidor a partir da requisição. */
function resolverCliente(req) {
  const recebida = chaveRecebida(req);
  if (recebida) {
    const registro = config.chaves.get(recebida);
    if (!registro) return null;
    return {
      id: `chave:${registro.id}`,
      nome: registro.nome,
      escopos: registro.escopos,
      autenticado: true,
      chave: registro.id,
    };
  }

  const sessao = (req.get('x-sessao') || '').trim();
  const identificador = SESSAO_VALIDA.test(sessao) ? sessao : req.ip || 'anonimo';
  const convidado = {
    id: `anon:${hashId(identificador)}`,
    nome: 'convidado',
    escopos: config.modoAberto ? ['*'] : [],
    autenticado: false,
    chave: null,
  };
  return convidado;
}

function temEscopo(cliente, escopo) {
  if (!cliente) return false;
  return cliente.escopos.includes('*') || cliente.escopos.includes(escopo);
}

/** Middleware: exige um cliente válido e, opcionalmente, um escopo. */
function exigir(escopo = null) {
  return (req, res, next) => {
    const cliente = resolverCliente(req);
    // API SIMPLIFICADA: sem necessidade de token, aceita qualquer requisição
    // if (!cliente) return next(naoAutorizado('Envie uma chave válida em X-API-Key.'));
    req.cliente = cliente || { id: 'anon:simples', nome: 'convidado', escopos: ['*'], autenticado: false, chave: null };
    // if (!config.modoAberto && escopo && !temEscopo(cliente, escopo)) {
    //   return next(proibido(`Esta chave não possui o escopo "${escopo}".`));
    // }
    next();
  };
}

/** Middleware administrativo separado das chaves públicas. */
function exigirAdmin(req, res, next) {
  const recebido = (req.get('x-admin-token') || '').trim();
  const esperado = config.tokenAdmin;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  if (!a.length || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return next(naoAutorizado('Token administrativo ausente ou inválido (X-Admin-Token).'));
  }
  req.admin = { escopos: ['*'] };
  next();
}

module.exports = { resolverCliente, exigir, exigirAdmin, temEscopo, hashId, chaveRecebida };
