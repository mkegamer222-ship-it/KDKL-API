/* Documentação: renderiza endpoints, busca (Ctrl+K), exemplos executáveis. */
(() => {
  'use strict';

  const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
  const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];
  const kdkl = window.kdkl;

  const estado = {
    categorias: [],
    endpoints: [],
    versao: '1.0.0',
    filtro: '',
    indicePaleta: 0,
    itensPaleta: [],
    meta: null,
  };

  const ESTATICOS = [
    { id: 'base', titulo: 'Base URL', categoria: 'inicio' },
    { id: 'autenticacao', titulo: 'Autenticação', categoria: 'inicio' },
    { id: 'limites', titulo: 'Limites e cache', categoria: 'inicio' },
    { id: 'reproducao-guia', titulo: 'Iframe obrigatório', categoria: 'inicio' },
    { id: 'erros', titulo: 'Erros', categoria: 'inicio' },
  ];

  // ------------------------------------------------------------- util
  function substituir(texto) {
    if (texto === undefined || texto === null) return '';
    return String(texto)
      .replaceAll('{{BASE}}', kdkl.apiBase)
      .replaceAll('{{CHAVE}}', 'sua_chave')
      .replaceAll('{{ADMIN}}', 'seu_token_admin');
  }

  function escapar(texto) {
    return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function rotaDestacada(rota) {
    return escapar(rota).replace(/\{([^}]+)\}/g, '<b>{$1}</b>');
  }

  function copiarHtml(rotuloClasse = '') {
    return `<button class="copiar ${rotuloClasse}" data-copiar="proximo" aria-label="Copiar código">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" /></svg>
      <span>copiar</span>
    </button>`;
  }

  // ------------------------------------------------------------ índice
  function montarNav() {
    const nav = $('#doc-nav');
    if (!nav) return;
    const grupos = [];

    grupos.push(`<div class="doc-nav__grupo"><span>Primeiros passos</span>${ESTATICOS.map(
      (item) => `<a href="#${item.id}" data-nav="${item.id}">${item.titulo}</a>`,
    ).join('')}</div>`);

    for (const categoria of estado.categorias) {
      if (categoria.id === 'inicio') continue;
      const itens = estado.endpoints.filter((ep) => ep.categoria === categoria.id);
      if (!itens.length) continue;
      grupos.push(`<div class="doc-nav__grupo"><span>${categoria.nome}</span>${itens
        .map(
          (ep) =>
            `<a href="#ep-${ep.id}" data-nav="ep-${ep.id}" data-metodo="${ep.metodo}"><i class="ponto-metodo"></i>${ep.titulo}</a>`,
        )
        .join('')}</div>`);
    }
    nav.innerHTML = grupos.join('');
  }

  // ------------------------------------------------------- cartão endpoint
  function tabelaParametros(ep) {
    const params = ep.parametros || [];
    if (!params.length) return '';
    return `
      <div class="doc-endpoint__bloco">
        <span class="doc-endpoint__rotulo">Parâmetros</span>
        <div class="cartao" style="padding: 8px 8px 0; border-radius: 12px">
          <table class="tabela">
            <thead><tr><th>Nome</th><th>Local</th><th>Tipo</th><th>Descrição</th></tr></thead>
            <tbody>
              ${params
                .map(
                  (p) => `<tr>
                    <td><code>${escapar(p.nome)}</code>${p.obrigatorio ? ' <span style="color: var(--pink); font-size: .7rem">obrigatório</span>' : ''}</td>
                    <td>${p.local === 'path' ? 'path' : 'query'}</td>
                    <td><code>${escapar(p.tipo || 'string')}</code></td>
                    <td>${escapar(p.descricao || '')}${p.valores ? `<br /><span class="suave" style="font-size: .78rem">valores: ${p.valores.map((v) => `<code>${escapar(v)}</code>`).join(' ')}</span>` : ''}${p.padrao !== undefined ? ` · padrão <code>${escapar(p.padrao)}</code>` : ''}</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function tabelaCorpo(ep) {
    if (!ep.corpo?.length) return '';
    return `
      <div class="doc-endpoint__bloco">
        <span class="doc-endpoint__rotulo">Corpo (JSON)</span>
        <div class="cartao" style="padding: 8px 8px 0; border-radius: 12px">
          <table class="tabela">
            <thead><tr><th>Campo</th><th>Tipo</th><th>Descrição</th></tr></thead>
            <tbody>
              ${ep.corpo
                .map(
                  (c) => `<tr>
                    <td><code>${escapar(c.nome)}</code>${c.obrigatorio ? ' <span style="color: var(--pink); font-size: .7rem">obrigatório</span>' : ''}</td>
                    <td><code>${escapar(c.tipo || 'string')}</code></td>
                    <td>${escapar(c.descricao || '')}</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function abasCodigo(ep) {
    const exemplos = ep.exemplos || {};
    const linguagens = [
      ['curl', 'cURL', exemplos.curl],
      ['js', 'Node.js', exemplos.js],
      ['python', 'Python', exemplos.python],
    ].filter(([, , codigo]) => Boolean(codigo));

    if (!linguagens.length) return '';

    return `
      <div class="doc-endpoint__bloco">
        <span class="doc-endpoint__rotulo">Requisição</span>
        <div class="abas" data-abas>
          <div class="abas__topo">
            ${linguagens
              .map(
                ([chave, rotulo], indice) =>
                  `<button class="abas__botao" data-aba="${chave}" aria-selected="${indice === 0}">${rotulo}</button>`,
              )
              .join('')}
          </div>
          ${linguagens
            .map(
              ([chave, , codigo], indice) =>
                `<div class="abas__painel" data-painel="${chave}" ${indice === 0 ? '' : 'hidden'}>
                  ${copiarHtml('abas__copiar')}
                  <pre><code>${kdkl.realcar(substituir(codigo), chave)}</code></pre>
                </div>`,
            )
            .join('')}
        </div>
      </div>`;
  }

  function respostas(ep) {
    if (!ep.respostas?.length) return '';
    return `
      <div class="doc-endpoint__bloco">
        <span class="doc-endpoint__rotulo">Respostas</span>
        <div class="respostas">
          ${ep.respostas
            .map((resposta, indice) => {
              const erro = Number(resposta.status) >= 400;
              return `<div class="resposta" data-aberto="${indice === 0 && !erro ? '1' : '0'}" data-resposta>
                <button class="resposta__cabeca" type="button" aria-expanded="${indice === 0 && !erro}">
                  <span class="resposta__status" data-erro="${erro ? '1' : '0'}">${resposta.status}</span>
                  <span>${escapar(resposta.descricao)}</span>
                  <svg class="resposta__seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6" /></svg>
                </button>
                <div class="resposta__corpo">
                  ${
                    resposta.exemplo
                      ? `<pre><code>${kdkl.realcar(JSON.stringify(substituirObjeto(resposta.exemplo), null, 2), 'json')}</code></pre>`
                      : '<pre><code>// sem corpo</code></pre>'
                  }
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </div>`;
  }

  function substituirObjeto(valor) {
    if (typeof valor === 'string') return substituir(valor);
    if (Array.isArray(valor)) return valor.map(substituirObjeto);
    if (valor && typeof valor === 'object') {
      return Object.fromEntries(Object.entries(valor).map(([chave, v]) => [chave, substituirObjeto(v)]));
    }
    return valor;
  }

  function blocoTentar(ep) {
    const temPath = ep.rota.includes('{');
    const temCorpo = Boolean(ep.corpo?.length);
    if (ep.metodo !== 'GET' || temPath || temCorpo) return '';
    return `<div class="tentar" data-tentar="${ep.id}">
      <button class="btn btn--pequeno" type="button" data-executar="${ep.rota}">
        <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.29-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14Z" /></svg>
        Executar nesta instância
      </button>
      <div class="tentar__saida" hidden></div>
    </div>`;
  }

  function cartaoEndpoint(ep) {
    const escopos = (ep.escopos || []).map((e) => `<span class="doc-endpoint__escopo">${e}</span>`).join('');
    return `<article class="doc-endpoint" id="ep-${ep.id}" data-endpoint="${ep.id}">
      <header class="doc-endpoint__topo">
        <span class="etiqueta etiqueta--${ep.metodo.toLowerCase()}">${ep.metodo}</span>
        <code class="doc-endpoint__rota">${rotaDestacada(ep.rota)}</code>
        ${escopos}
        <a class="doc-endpoint__ancora" href="#ep-${ep.id}" aria-label="Link direto para ${escapar(ep.titulo)}">#</a>
      </header>
      <div class="doc-endpoint__corpo">
        <p class="doc-endpoint__resumo">${escapar(ep.resumo)}</p>
        ${tabelaParametros(ep)}
        ${tabelaCorpo(ep)}
        ${abasCodigo(ep)}
        ${respostas(ep)}
        ${ep.notas?.length ? `<div class="notas"><strong>Observações</strong><ul>${ep.notas.map((n) => `<li>${escapar(n)}</li>`).join('')}</ul></div>` : ''}
        ${blocoTentar(ep)}
      </div>
    </article>`;
  }

  function renderizarEndpoints() {
    for (const categoria of estado.categorias) {
      if (categoria.id === 'inicio') continue;
      const alvo = $(`[data-endpoints="${categoria.id}"]`);
      const contagem = $(`[data-contagem="${categoria.id}"]`);
      const itens = estado.endpoints.filter((ep) => ep.categoria === categoria.id);
      if (contagem) contagem.textContent = `${itens.length}`;
      if (!alvo) continue;
      alvo.innerHTML = itens.map(cartaoEndpoint).join('');
    }
  }

  // ----------------------------------------------------------- respostas
  document.addEventListener('click', (evento) => {
    const cabeca = evento.target.closest('.resposta__cabeca');
    if (!cabeca) return;
    const caixa = cabeca.closest('[data-resposta]');
    const aberto = caixa.dataset.aberto === '1';
    caixa.dataset.aberto = aberto ? '0' : '1';
    cabeca.setAttribute('aria-expanded', String(!aberto));
  });

  // --------------------------------------------------------------- tentar
  document.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-executar]');
    if (!botao) return;
    const caixa = botao.closest('.tentar');
    const saida = $('.tentar__saida', caixa);
    const caminho = botao.dataset.executar;
    saida.hidden = false;
    saida.innerHTML = `<div class="linha"><span>executando ${escapar(caminho)}…</span></div>`;

    const inicio = performance.now();
    try {
      const resposta = await fetch(kdkl.apiUrl(caminho), { headers: { Accept: 'application/json' } });
      const duracao = Math.round(performance.now() - inicio);
      const texto = await resposta.text();
      let corpo = texto;
      try {
        corpo = JSON.stringify(JSON.parse(texto), null, 2);
      } catch {
        /* mantém texto puro */
      }
      saida.innerHTML = `
        <div class="linha">
          <span class="${resposta.ok ? 'pill-ok' : 'pill-erro'}">${resposta.status} ${resposta.statusText}</span>
          <span>${duracao} ms</span>
          <span style="margin-inline-start: auto">${escapar(caminho)}</span>
        </div>
        <pre><code>${kdkl.realcar(corpo, 'json')}</code></pre>`;
    } catch (falha) {
      saida.innerHTML = `
        <div class="linha"><span class="pill-erro">falhou</span><span>${escapar(falha.message)}</span></div>`;
    }
  });

  // --------------------------------------------------------------- paleta
  function itensPesquisa() {
    const estaticos = ESTATICOS.map((item) => ({
      id: item.id,
      titulo: item.titulo,
      rota: 'Guia · Primeiros passos',
      metodo: null,
      categoria: 'inicio',
    }));
    const endpoints = estado.endpoints.map((ep) => ({
      id: `ep-${ep.id}`,
      titulo: ep.titulo,
      rota: ep.rota,
      metodo: ep.metodo,
      categoria: ep.categoria,
      busca: `${ep.titulo} ${ep.rota} ${ep.resumo}`.toLowerCase(),
    }));
    return [...estaticos, ...endpoints];
  }

  function abrirPaleta(abrir = true) {
    const paleta = $('#paleta');
    if (!paleta) return;
    paleta.classList.toggle('aberta', abrir);
    if (abrir) {
      const campo = $('#paleta-campo');
      campo.value = '';
      renderizarPaleta('');
      setTimeout(() => campo.focus(), 60);
    }
  }

  function renderizarPaleta(termo) {
    const normalizado = termo.trim().toLowerCase();
    const itens = itensPesquisa().filter((item) => {
      if (!normalizado) return true;
      const alvo = `${item.titulo} ${item.rota} ${item.busca || ''}`.toLowerCase();
      return normalizado.split(/\s+/).every((pedaco) => alvo.includes(pedaco));
    });
    estado.itensPaleta = itens;
    estado.indicePaleta = 0;
    const lista = $('#paleta-resultados');
    if (!itens.length) {
      lista.innerHTML = '<div class="paleta__vazio">Nada encontrado. Tente outro termo.</div>';
      return;
    }
    lista.innerHTML = itens
      .map(
        (item, indice) => `<button class="paleta__item ${indice === 0 ? 'ativo' : ''}" data-paleta="${item.id}">
          ${
            item.metodo
              ? `<span class="etiqueta etiqueta--${item.metodo.toLowerCase()}" style="font-size: .62rem">${item.metodo}</span>`
              : '<span class="etiqueta" style="font-size: .62rem">guia</span>'
          }
          <span>${escapar(item.titulo)}</span>
          <small>${escapar(item.rota)}</small>
        </button>`,
      )
      .join('');
  }

  function navegarPaleta(passo) {
    const itens = $$('#paleta-resultados .paleta__item');
    if (!itens.length) return;
    estado.indicePaleta = (estado.indicePaleta + passo + itens.length) % itens.length;
    itens.forEach((item, indice) => item.classList.toggle('ativo', indice === estado.indicePaleta));
    itens[estado.indicePaleta].scrollIntoView({ block: 'nearest' });
  }

  function escolherPaleta() {
    const itens = $$('#paleta-resultados .paleta__item');
    const alvo = itens[estado.indicePaleta] || itens[0];
    if (!alvo) return;
    abrirPaleta(false);
    location.hash = `#${alvo.dataset.paleta}`;
    document.getElementById(alvo.dataset.paleta)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function prepararPaleta() {
    $('#abrir-busca')?.addEventListener('click', () => abrirPaleta(true));
    $('#paleta')?.addEventListener('click', (evento) => {
      if (evento.target.id === 'paleta') abrirPaleta(false);
      const item = evento.target.closest('[data-paleta]');
      if (item) {
        abrirPaleta(false);
        location.hash = `#${item.dataset.paleta}`;
        document.getElementById(item.dataset.paleta)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    $('#paleta-campo')?.addEventListener('input', (evento) => renderizarPaleta(evento.target.value));
    $('#paleta-campo')?.addEventListener('keydown', (evento) => {
      if (evento.key === 'ArrowDown') {
        evento.preventDefault();
        navegarPaleta(1);
      }
      if (evento.key === 'ArrowUp') {
        evento.preventDefault();
        navegarPaleta(-1);
      }
      if (evento.key === 'Enter') {
        evento.preventDefault();
        escolherPaleta();
      }
      if (evento.key === 'Escape') abrirPaleta(false);
    });

    document.addEventListener('keydown', (evento) => {
      const alvo = evento.target;
      const digitando = alvo.matches('input, textarea, select');
      if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'k') {
        evento.preventDefault();
        abrirPaleta(!$('#paleta').classList.contains('aberta'));
      }
      if (evento.key === 'Escape' && $('#paleta')?.classList.contains('aberta')) abrirPaleta(false);
      if (!digitando && evento.key === '/' && !$('#paleta')?.classList.contains('aberta')) {
        evento.preventDefault();
        abrirPaleta(true);
      }
    });
  }

  // ----------------------------------------------------- navegação ativa
  function observarSecoes() {
    const alvos = [...$$('.doc-secao'), ...$$('.doc-endpoint')];
    if (!alvos.length || !('IntersectionObserver' in window)) return;
    const links = new Map($$('#doc-nav a').map((link) => [link.dataset.nav, link]));
    const observador = new IntersectionObserver(
      (entradas) => {
        const visiveis = entradas.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (!visiveis.length) return;
        const id = visiveis[0].target.id;
        links.forEach((link) => link.classList.remove('ativo'));
        const link = links.get(id);
        if (link) {
          link.classList.add('ativo');
          // Centraliza o item ativo na lateral, sem mexer na página.
          const nav = $('#doc-nav');
          const caixa = link.getBoundingClientRect();
          const navCaixa = nav.getBoundingClientRect();
          if (caixa.top < navCaixa.top || caixa.bottom > navCaixa.bottom) {
            nav.scrollTop += caixa.top - navCaixa.top - navCaixa.height / 2 + caixa.height / 2;
          }
        }
      },
      { rootMargin: '-15% 0px -70% 0px', threshold: 0 },
    );
    alvos.forEach((alvo) => observador.observe(alvo));
  }

  // --------------------------------------------------------------- meta
  async function carregarMeta() {
    try {
      const resposta = await fetch(kdkl.apiUrl('/v1/meta'), { headers: { Accept: 'application/json' } });
      if (!resposta.ok) return;
      const meta = await resposta.json();
      estado.meta = meta;
      estado.versao = meta.versao;
      const seloVersao = $('#selo-versao');
      if (seloVersao) seloVersao.textContent = `v${meta.versao}`;
      const rodape = $('#rodape-versao');
      if (rodape) rodape.textContent = `v${meta.versao}`;
      const modo = $('#selo-modo');
      if (modo) modo.textContent = meta.autenticacao?.modoAberto ? 'modo aberto (sem chave)' : 'chave de API obrigatória';
      const ttl = $('#infra-ttl');
      if (ttl) ttl.textContent = `${Math.round((meta.embed?.ttlSegundos || 0) / 60)} min`;
      const titulos = $('#infra-titulos');
      if (titulos) titulos.textContent = String(meta.totais?.titulos ?? '—');
    } catch {
      /* segue com os valores estáticos */
    }
  }

  function prepararBase() {
    const base = $('#base-url');
    if (base) base.textContent = `${kdkl.apiBase}/v1`;
    const exemplo = $('#exemplo-base');
    if (exemplo) exemplo.textContent = kdkl.apiBase;
    const infra = $('#infra-endpoints');
    if (infra) infra.textContent = String(estado.endpoints.length);
  }

  async function prepararPlayer() {
    const iframe = $('#player-doc');
    if (!iframe) return;
    try {
      const origem = encodeURIComponent(location.origin);
      const resposta = await fetch(kdkl.apiUrl(`/v1/tocar/big-buck-bunny?origem=${origem}`), { headers: { Accept: 'application/json' } });
      if (!resposta.ok) return;
      const dados = await resposta.json();
      iframe.src = dados.sessao.embed;
      const link = $('#abrir-bloqueado');
      if (link) link.href = dados.sessao.embed;
    } catch {
      /* demo opcional */
    }
  }

  // --------------------------------------------------------------- init
  async function carregarDocumentacao() {
    let documentos = null;
    try {
      const resposta = await fetch('/assets/data/endpoints.json', { headers: { Accept: 'application/json' } });
      if (resposta.ok) documentos = await resposta.json();
    } catch {
      /* tenta a API */
    }
    if (!documentos) {
      try {
        const resposta = await fetch(kdkl.apiUrl('/v1/meta/endpoints'), { headers: { Accept: 'application/json' } });
        if (resposta.ok) documentos = await resposta.json();
      } catch {
        /* sem dados */
      }
    }
    if (!documentos) {
      $('#doc-nav').innerHTML = '<div class="doc-nav__grupo"><span>Erro</span><a href="/">Não foi possível carregar os endpoints.</a></div>';
      return;
    }

    estado.categorias = documentos.categorias || [];
    estado.endpoints = documentos.endpoints || [];
    montarNav();
    renderizarEndpoints();
    prepararBase();
    observarSecoes();
    if (location.hash) {
      setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' }), 120);
    }
  }

  function inicializar() {
    prepararPaleta();
    carregarDocumentacao();
    carregarMeta();
    prepararPlayer();
    const ano = $('#ano');
    if (ano) ano.textContent = String(new Date().getFullYear());
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicializar);
  else inicializar();
})();
