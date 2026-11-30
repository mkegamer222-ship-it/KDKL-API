'use strict';

/** Cache em memória com TTL e limite de entradas (LRU aproximado). */
class TTLCache {
  constructor({ ttl = 60_000, max = 500 } = {}) {
    this.ttl = ttl;
    this.max = max;
    this.mapa = new Map();
  }

  obter(chave) {
    const item = this.mapa.get(chave);
    if (!item) return undefined;
    if (item.expira < Date.now()) {
      this.mapa.delete(chave);
      return undefined;
    }
    // Mantém os itens mais usados no fim do Map.
    this.mapa.delete(chave);
    this.mapa.set(chave, item);
    return item.valor;
  }

  definir(chave, valor, ttl = this.ttl) {
    if (this.mapa.size >= this.max) {
      const maisAntigo = this.mapa.keys().next().value;
      if (maisAntigo !== undefined) this.mapa.delete(maisAntigo);
    }
    this.mapa.set(chave, { valor, expira: Date.now() + ttl });
    return valor;
  }

  async lembrar(chave, produtor, ttl = this.ttl) {
    const existente = this.obter(chave);
    if (existente !== undefined) return existente;
    const valor = await produtor();
    return this.definir(chave, valor, ttl);
  }

  limpar() {
    this.mapa.clear();
  }
}

module.exports = { TTLCache };
