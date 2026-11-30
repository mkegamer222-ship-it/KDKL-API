/* Landing: explorer de endpoints, demo embutida e números da instância. */
(() => {
  'use strict';

  const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
  const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];
  const ICONES = {
    catalogo: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
    reproducao: '<path d="M8 5.5v13l10-6.5-10-6.5Z"/>',
    biblioteca: '<path d="M6 4h12v16l-6-4-6 4V4Z"/>',
    sistema: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"/>',
    admin: '<path d="M12 3.5 5 6.5v5c0 4.4 3 7.4 7 9 4-1.6 7-4.6 7-9v-5l-7-3Z"/>',
  };

  const estado = { categorias: [], endpoints: [], aba: 'catalogo' };

  // ------------------------------------------------------------- dados
  async function carregarDados() {
    const [docs, meta] = await Promise.all([
      fetch('/assets/data/endpoints.json', { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(window.kdkl.apiUrl('/v1/meta'), { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    if (docs) {
      estado.categorias = docs.categorias || [];
      estado.endpoints = docs.endpoints || [];
      montarExplorador();
      const contagem = $('#meta-endpoints');
      if (contagem) contagem.textContent = `${estado.endpoints.length} endpoints`;
      $('#num-endpoints').textContent = String(estado.endpoints.length);
    }

    if (meta) {
      $('#num-titulos').textContent = String(meta.totais?.titulos ?? '—');
      $('#num-ttl').textContent = meta.embed?.ttlSegundos
        ? `${Math.round(meta.embed.ttlSegundos / 60)} min`
        : '—';
      $('#meta-modo').textContent = meta.embed?.iframeObrigatorio ? 'iframe obrigatório' : 'iframe opcional';
      $('#rodape-versao').textContent = `v${meta.versao}`;
      if (meta.autenticacao?.modoAberto) {
        $('#rodape-status').textContent = 'API operacional';
      }
    }
  }

  // --------------------------------------------------------- explorador
  function montarExplorador() {
    const abas = $('#explorador-abas');
    const lista = $('#explorador-lista');
    if (!abas || !lista) return;

    const categoriasVisiveis = estado.categorias.filter((c) => c.id !== 'inicio');
    abas.innerHTML = categoriasVisiveis
      .map(
        (categoria) => `<button class="aba" role="tab" data-categoria="${categoria.id}" aria-selected="${categoria.id === estado.aba}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONES[categoria.id] || ICONES.catalogo}</svg>
          ${categoria.nome}
        </button>`,
      )
      .join('');

    abas.addEventListener('click', (evento) => {
      const botao = evento.target.closest('[data-categoria]');
      if (!botao) return;
      estado.aba = botao.dataset.categoria;
      $$('[data-categoria]', abas).forEach((b) => b.setAttribute('aria-selected', String(b === botao)));
      renderizarLista();
    });

    renderizarLista();
  }

  function renderizarLista() {
    const lista = $('#explorador-lista');
    if (!lista) return;
    const itens = estado.endpoints.filter((ep) => ep.categoria === estado.aba);
    lista.innerHTML = itens
      .map(
        (ep) => `<a class="endpoint-linha" href="/doc#ep-${ep.id}">
          <span class="etiqueta etiqueta--${ep.metodo.toLowerCase()}">${ep.metodo}</span>
          <span>
            <span class="endpoint-linha__rota">${destacarRota(ep.rota)}</span>
            <span class="endpoint-linha__resumo" style="display: block">${ep.titulo}</span>
          </span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </a>`,
      )
      .join('');
    const total = itens.length;
    $('#explorador-contagem').textContent = `${total} ${total === 1 ? 'endpoint' : 'endpoints'} em ${estado.categorias.find((c) => c.id === estado.aba)?.nome || ''}`;
  }

  function destacarRota(rota) {
    return String(rota).replace(/\{([^}]+)\}/g, '<b>{$1}</b>');
  }

  // -------------------------------------------------------------- embed
  async function criarEmbed(tituloId, iframe, elementoUrl) {
    if (!iframe) return;
    try {
      const origem = encodeURIComponent(location.origin);
      const resposta = await fetch(window.kdkl.apiUrl(`/v1/tocar/${encodeURIComponent(tituloId)}?origem=${origem}`), {
        headers: { Accept: 'application/json' },
      });
      if (!resposta.ok) throw new Error('embed recusado');
      const dados = await resposta.json();
      iframe.src = dados.sessao.embed;
      if (elementoUrl) {
        const caminho = dados.sessao.embed.replace(window.kdkl.apiBase, '');
        elementoUrl.innerHTML = `${caminho.slice(0, 26)}… <span style="color: var(--muted)">·</span> ${dados.titulo.titulo}`;
      }
    } catch {
      if (elementoUrl) elementoUrl.textContent = 'embed indisponível';
    }
  }

  function prepararDemo() {
    const iframe = $('#player-demo');
    const url = $('#demo-url');
    if (!iframe) return;

    const botoes = $$('#demo-titulos [data-titulo]');
    botoes.forEach((botao) => {
      botao.addEventListener('click', () => {
        botoes.forEach((b) => b.setAttribute('aria-pressed', String(b === botao)));
        criarEmbed(botao.dataset.titulo, iframe, url);
      });
    });

    // Só carrega o player quando a seção chega perto da tela (economiza dados).
    if ('IntersectionObserver' in window) {
      const observador = new IntersectionObserver(
        (entradas) => {
          if (entradas.some((e) => e.isIntersecting)) {
            const ativo = botoes.find((b) => b.getAttribute('aria-pressed') === 'true') || botoes[0];
            criarEmbed(ativo?.dataset.titulo || 'big-buck-bunny', iframe, url);
            observador.disconnect();
          }
        },
        { rootMargin: '260px' },
      );
      const alvo = iframe.closest('.demo__palco') || iframe;
      observador.observe(alvo);
    } else {
      criarEmbed('big-buck-bunny', iframe, url);
    }
  }

  function prepararHero() {
    const iframe = $('#player-hero');
    if (!iframe) return;
    // A hero carrega imediatamente: é a primeira impressão.
    criarEmbed('big-buck-bunny', iframe, $('#moldura-url'));
  }

  function inicializar() {
    const ano = $('#ano');
    if (ano) ano.textContent = String(new Date().getFullYear());
    prepararHero();
    prepararDemo();
    carregarDados();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicializar);
  else inicializar();
})();
