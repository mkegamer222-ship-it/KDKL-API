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
    } catch (falha) {
      if (codigo) codigo.textContent = `erro: ${falha.message}`;
      window.kdkl?.toast(falha.message, 'erro');
    }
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

    emitir('big-buck-bunny');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inicializar);
  else inicializar();
})();
