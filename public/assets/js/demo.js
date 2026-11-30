/* Página de demonstração: emite um embed por título escolhido. */
(() => {
  'use strict';

  const $ = (seletor) => document.querySelector(seletor);
  const $$ = (seletor) => [...document.querySelectorAll(seletor)];

  const iframe = $('#player-demo');
  const url = $('#demo-url');
  const codigo = $('#demo-codigo');
  const abrirDireto = $('#abrir-direto');
  const botoes = $$('#demo-titulos [data-titulo]');
  const playgroundForm = $('#playground-form');
  const playgroundCarregar = $('#playground-carregar');
  const playgroundTipo = $('#playground-tipo');
  const playgroundId = $('#playground-id');
  const playgroundTemporada = $('#playground-temporada');
  const playgroundEpisodio = $('#playground-episodio');
  const playgroundResultado = $('#playground-resultado');
  const playgroundUrl = $('#playground-url');

  async function emitir(tituloId) {
    if (!iframe) return;
    if (codigo) codigo.textContent = 'gerando embed…';
    try {
      const origem = encodeURIComponent(location.origin);
      const resposta = await fetch(window.kdkl.apiUrl(`/v1/tocar/${encodeURIComponent(tituloId)}?origem=${origem}`), {
        headers: { Accept: 'application/json' },
      });
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados?.erro?.mensagem || 'falha ao gerar embed');

      iframe.src = dados.sessao.embed;
      if (url) {
        const caminho = dados.sessao.embed.replace(window.kdkl.apiBase, '');
        url.textContent = `${caminho.slice(0, 34)}… · ${dados.titulo.titulo}`;
      }
      if (codigo) {
        codigo.textContent = dados.sessao.iframe;
        codigo.dataset.copiado = '0';
      }
      if (abrirDireto) abrirDireto.href = dados.sessao.embed;
      if (playgroundResultado) playgroundResultado.style.display = 'none';
    } catch (falha) {
      if (codigo) codigo.textContent = `erro: ${falha.message}`;
      window.kdkl?.toast(falha.message, 'erro');
      if (playgroundResultado) playgroundResultado.style.display = 'none';
    }
  }

  // Playground
  function carregarPlayground() {
    if (!iframe) return;
    const tipo = playgroundTipo ? playgroundTipo.value : 'filme';
    const id = playgroundId ? playgroundId.value.trim() : '550';
    const temp = playgroundTemporada ? playgroundTemporada.value : '';
    const ep = playgroundEpisodio ? playgroundEpisodio.value : '';

    if (!id) {
      alert('Por favor, insira um ID.');
      return;
    }

    // Montagem da rota simplificada (baseada na API real sem token)
    // Rotas: /v1/tocar/{id}?tipo={tipo}&temp={temp}&ep={ep}&origem={origem}
    const params = new URLSearchParams();
    params.append('tipo', tipo);
    if (temp) params.append('temp', temp);
    if (ep) params.append('ep', ep);
    params.append('origem', encodeURIComponent(location.origin));

    const urlApi = window.kdkl.apiUrl(`/v1/tocar/${encodeURIComponent(id)}?${params.toString()}`);
    
    if (playgroundResultado) {
      playgroundResultado.style.display = 'block';
      playgroundUrl.textContent = 'carregando…';
    }

    fetch(urlApi, {
      headers: { Accept: 'application/json' },
    })
    .then((resposta) => resposta.json())
    .then((dados) => {
      if (!dados || !dados.sessao) throw new Error('Resposta inválida');
      iframe.src = dados.sessao.embed;
      if (url) {
        const caminho = dados.sessao.embed.replace(window.kdkl.apiBase, '');
        url.textContent = `${caminho.slice(0, 34)}… · ${dados.titulo?.titulo || 'Título'}`;
      }
      if (codigo) {
        codigo.textContent = dados.sessao.iframe;
        codigo.dataset.copiado = '0';
      }
      if (playgroundUrl) {
        playgroundUrl.textContent = dados.sessao.embed;
      }
      if (abrirDireto) abrirDireto.href = dados.sessao.embed;
    })
    .catch((falha) => {
      console.error('Erro no playground:', falha);
      if (codigo) codigo.textContent = `erro: ${falha.message}`;
      window.kdkl?.toast(falha.message, 'erro');
      if (playgroundUrl) playgroundUrl.textContent = `Erro: ${falha.message}`;
      if (playgroundResultado) playgroundResultado.style.display = 'block';
    });
  }

  function inicializar() {
    const ano = $('#ano');
    if (ano) ano.textContent = String(new Date().getFullYear());

    botoes.forEach((botao) => {
      botao.addEventListener('click', () => {
        botoes.forEach((b) => b.setAttribute('aria-pressed', String(b === botao)));
        emitir(botao.dataset.titulo);
      });
    });

    // Playground
    if (playgroundForm) {
      playgroundForm.addEventListener('submit', (e) => {
        e.preventDefault();
        carregarPlayground();
      });
    }
    if (playgroundCarregar) {
      playgroundCarregar.addEventListener('click', carregarPlayground);
    }

    emitir('550');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicializar);
  else inicializar();
})();
