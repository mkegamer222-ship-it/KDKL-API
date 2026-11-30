/* ==========================================================================
   KDKL API — comportamento compartilhado entre as páginas
   ========================================================================== */

(() => {
  'use strict';

  const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
  const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];

  // ------------------------------------------------------------- tema
  function aplicarTema(tema) {
    document.documentElement.dataset.tema = tema;
    try {
      localStorage.setItem('kdkl-tema', tema);
    } catch {
      /* modo privado */
    }
    $$('[data-tema-botao]').forEach((botao) => {
      botao.setAttribute('aria-label', tema === 'claro' ? 'Ativar tema escuro' : 'Ativar tema claro');
    });
  }

  $$('[data-tema-botao]').forEach((botao) => {
    botao.addEventListener('click', () => {
      const atual = document.documentElement.dataset.tema === 'claro' ? 'claro' : 'escuro';
      aplicarTema(atual === 'claro' ? 'escuro' : 'claro');
    });
  });

  // --------------------------------------------------------- topo fixo
  const topo = $('.topo');
  if (topo) {
    const aoRolar = () => topo.classList.toggle('rolou', window.scrollY > 8);
    aoRolar();
    window.addEventListener('scroll', aoRolar, { passive: true });
  }

  // ------------------------------------------------------ menu mobile
  const painel = $('#painel-mobile');
  const botaoMenu = $('#botao-menu');
  if (painel && botaoMenu) {
    botaoMenu.addEventListener('click', () => {
      const aberto = painel.classList.toggle('aberto');
      botaoMenu.setAttribute('aria-expanded', String(aberto));
    });
    $$('a', painel).forEach((link) =>
      link.addEventListener('click', () => {
        painel.classList.remove('aberto');
        botaoMenu.setAttribute('aria-expanded', 'false');
      }),
    );
  }

  // --------------------------------------------------------- revelação
  const revelaveis = $$('[data-revelar]');
  if (revelaveis.length) {
    if (!('IntersectionObserver' in window)) {
      revelaveis.forEach((el) => el.classList.add('visivel'));
    } else {
      const observador = new IntersectionObserver(
        (entradas) => {
          for (const entrada of entradas) {
            if (entrada.isIntersecting) {
              entrada.target.classList.add('visivel');
              observador.unobserve(entrada.target);
            }
          }
        },
        { rootMargin: '-8% 0px -12% 0px', threshold: 0.05 },
      );
      revelaveis.forEach((el) => observador.observe(el));
    }
  }

  // ------------------------------------------------------------ toasts
  let caixaToasts = $('.toasts');
  function toast(mensagem, tipo = 'ok') {
    if (!caixaToasts) {
      caixaToasts = document.createElement('div');
      caixaToasts.className = 'toasts';
      document.body.appendChild(caixaToasts);
    }
    const item = document.createElement('div');
    item.className = `toast${tipo === 'erro' ? ' toast--erro' : ''}`;
    item.textContent = mensagem;
    caixaToasts.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transform = 'translateY(6px)';
      item.style.transition = 'all .3s';
      setTimeout(() => item.remove(), 320);
    }, 2600);
  }

  // --------------------------------------------------- realce de sintaxe
  function escaparHtml(texto) {
    return String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function realcarJson(texto) {
    return escaparHtml(texto).replace(
      /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g,
      (bruto, texto_, doisPontos, booleano) => {
        if (texto_) {
          return doisPontos
            ? `<span class="tok-chave">${texto_}</span>${doisPontos}`
            : `<span class="tok-texto">${texto_}</span>`;
        }
        if (booleano) return `<span class="tok-bool">${booleano}</span>`;
        return `<span class="tok-num">${bruto}</span>`;
      },
    );
  }

  function realcarJs(texto) {
    const escapado = escaparHtml(texto);
    return escapado
      .replace(/(\/\/[^\n]*)/g, '<span class="tok-com">$1</span>')
      .replace(/(&#39;[^&\n]*?&#39;|'[^'\n]*'|"[^"\n]*")/g, '<span class="tok-texto">$1</span>')
      .replace(
        /\b(const|let|var|await|async|function|return|if|else|new|try|catch|throw|import|from|export|of|for|true|false|null|undefined)\b/g,
        '<span class="tok-chave">$1</span>',
      )
      .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  }

  function realcarCurl(texto) {
    return escaparHtml(texto)
      .replace(/(https?:\/\/[^\s'"<]+)/g, '<span class="tok-url">$1</span>')
      .replace(/(^|\s)(-{1,2}[a-zA-Z][\w-]*)/g, '$1<span class="tok-chave">$2</span>')
      .replace(/('[^'\n]*')/g, '<span class="tok-texto">$1</span>');
  }

  function realcarPython(texto) {
    const escapado = escaparHtml(texto);
    return escapado
      .replace(/(#[^\n]*)/g, '<span class="tok-com">$1</span>')
      .replace(/("[^"\n]*"|'[^'\n]*')/g, '<span class="tok-texto">$1</span>')
      .replace(
        /\b(import|from|with|as|def|return|for|in|if|else|print|json|urllib|request|Request|True|False|None|method|headers|data)\b/g,
        '<span class="tok-chave">$1</span>',
      )
      .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  }

  function realcar(texto, linguagem) {
    if (/json/i.test(linguagem)) return realcarJson(texto);
    if (/python|py/i.test(linguagem)) return realcarPython(texto);
    if (/curl|bash|sh/i.test(linguagem)) return realcarCurl(texto);
    return realcarJs(texto);
  }

  // -------------------------------------------------------------- copiar
  async function copiar(texto, botao) {
    try {
      await navigator.clipboard.writeText(texto);
      if (botao) {
        botao.dataset.copiado = '1';
        const rotulo = $('span', botao);
        const anterior = rotulo?.textContent;
        if (rotulo) rotulo.textContent = 'copiado';
        setTimeout(() => {
          botao.dataset.copiado = '0';
          if (rotulo && anterior) rotulo.textContent = anterior;
        }, 1600);
      }
    } catch {
      toast('Não foi possível copiar', 'erro');
    }
  }

  document.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-copiar]');
    if (!botao) return;
    const painel = botao.closest('[data-painel]');
    const alvo =
      botao.dataset.copiar === 'proximo'
        ? painel?.querySelector('pre') || botao.closest('.codigo, .abas')?.querySelector('pre')
        : null;
    const texto = alvo ? alvo.textContent : botao.dataset.copiar;
    copiar(texto, botao);
  });

  // --------------------------------------------------------------- abas
  document.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-aba]');
    if (!botao) return;
    const grupo = botao.closest('[data-abas]');
    if (!grupo) return;
    const alvo = botao.dataset.aba;
    $$('[data-aba]', grupo).forEach((b) => b.setAttribute('aria-selected', String(b === botao)));
    $$('[data-painel]', grupo).forEach((p) => {
      p.hidden = p.dataset.painel !== alvo;
    });
  });

  // ------------------------------------------------------------- exposto
  /**
   * Base da API: por padrão a própria origem. Para hospedar o site estático em
   * um CDN e a API em outro host, defina <meta name="kdkl-api"> na página.
   */
  const baseApi = (document.querySelector('meta[name="kdkl-api"]')?.content || '')
    .trim()
    .replace(/\/+$/, '') || location.origin;

  window.kdkl = {
    toast,
    copiar,
    realcar,
    realcarJson,
    escaparHtml,
    apiBase: baseApi,
    apiUrl: (caminho) => `${baseApi}${caminho}`,
    base: () => baseApi,
  };
})();
