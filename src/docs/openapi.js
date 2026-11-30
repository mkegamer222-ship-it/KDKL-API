'use strict';

/** Gera a especificação OpenAPI 3.1 a partir do registro de endpoints. */

const config = require('../config');
const endpoints = require('./endpoints');

const TIPOS_OPENAPI = {
  string: { type: 'string' },
  integer: { type: 'integer' },
  number: { type: 'number' },
  boolean: { type: 'boolean' },
  'array<string>': { type: 'array', items: { type: 'string' } },
  'array<integer>': { type: 'array', items: { type: 'integer' } },
};

function schemaDe(campo) {
  const base = TIPOS_OPENAPI[campo.tipo] || { type: 'string' };
  const schema = { ...base };
  if (campo.descricao) schema.description = campo.descricao;
  if (campo.padrao !== undefined && !Array.isArray(base)) schema.default = campo.padrao;
  if (campo.valores) schema.enum = campo.valores;
  return schema;
}

function construirOpenAPI(base) {
  const paths = {};
  const tags = endpoints.categorias.filter((c) => c.id !== 'inicio').map((c) => ({ name: c.nome, description: c.descricao }));

  for (const ep of endpoints.lista) {
    const parametros = (ep.parametros || []).map((p) => ({
      name: p.nome,
      in: p.local === 'path' ? 'path' : 'query',
      required: Boolean(p.obrigatorio) || p.local === 'path',
      description: p.descricao || '',
      schema: schemaDe(p),
    }));

    const operacao = {
      tags: [endpoints.categorias.find((c) => c.id === ep.categoria)?.nome || 'Geral'],
      summary: ep.titulo,
      description: [ep.resumo, ...(ep.notas || [])].filter(Boolean).join('\n\n'),
      operationId: ep.id,
      parameters: parametros,
      responses: {},
      security: ep.escopos?.length ? [{ ApiKeyAuth: [] }] : [],
    };

    if (ep.corpo?.length) {
      operacao.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: Object.fromEntries(ep.corpo.map((c) => [c.nome, schemaDe(c)])),
              required: ep.corpo.filter((c) => c.obrigatorio).map((c) => c.nome),
            },
            ...(ep.exemplo?.corpo ? { example: ep.exemplo.corpo } : {}),
          },
        },
      };
    }

    for (const resposta of ep.respostas || []) {
      operacao.responses[String(resposta.status)] = {
        description: resposta.descricao,
        ...(resposta.exemplo
          ? { content: { 'application/json': { example: resposta.exemplo } } }
          : {}),
      };
    }
    if (!operacao.responses['200'] && !operacao.responses['201']) {
      operacao.responses['200'] = { description: 'Sucesso.' };
    }

    paths[ep.rota] = paths[ep.rota] || {};
    paths[ep.rota][ep.metodo.toLowerCase()] = operacao;
  }

  return {
    openapi: '3.1.0',
    info: {
      title: config.marca,
      version: config.versao,
      description:
        'API de catálogo e reprodução com player próprio e embeds assinados. ' +
        'Reprodução disponível apenas dentro do iframe retornado por /v1/tocar.',
      contact: { url: `${base}/doc` },
      license: { name: 'Uso próprio' },
    },
    servers: [{ url: base, description: 'Esta instância' }],
    tags,
    paths,
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'Chave com os escopos read, play, library ou admin.',
        },
      },
    },
  };
}

module.exports = { construirOpenAPI };
