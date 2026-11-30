'use strict';

/** Erro de domínio com status HTTP, código estável e detalhes opcionais. */
class ApiError extends Error {
  constructor(status, codigo, mensagem, detalhes) {
    super(mensagem);
    this.name = 'ApiError';
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }

  paraJSON() {
    const corpo = {
      erro: {
        codigo: this.codigo,
        mensagem: this.message,
        status: this.status,
      },
    };
    if (this.detalhes !== undefined) corpo.erro.detalhes = this.detalhes;
    return corpo;
  }
}

const erro = (status, codigo, mensagem, detalhes) => new ApiError(status, codigo, mensagem, detalhes);

module.exports = {
  ApiError,
  erro,
  naoEncontrado: (mensagem = 'Recurso não encontrado.', detalhes) =>
    erro(404, 'nao_encontrado', mensagem, detalhes),
  invalido: (mensagem = 'Parâmetros inválidos.', detalhes) =>
    erro(400, 'requisicao_invalida', mensagem, detalhes),
  naoAutorizado: (mensagem = 'Chave de API ausente ou inválida.', detalhes) =>
    erro(401, 'nao_autorizado', mensagem, detalhes),
  proibido: (mensagem = 'Acesso negado para esta credencial.', detalhes) =>
    erro(403, 'proibido', mensagem, detalhes),
  limiteExcedido: (mensagem = 'Limite de requisições excedido.', detalhes) =>
    erro(429, 'limite_excedido', mensagem, detalhes),
  indisponivel: (mensagem = 'Serviço temporariamente indisponível.', detalhes) =>
    erro(503, 'indisponivel', mensagem, detalhes),
};
