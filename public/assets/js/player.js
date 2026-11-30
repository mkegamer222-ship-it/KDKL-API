/* ==========================================================================
   KDKL Player — vanilla JS, sem dependências além do hls.js
   ========================================================================== */

(() => {
  'use strict';

  const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
  const token = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
  const API = `/v1/sessoes/${encodeURIComponent(token)}`;

  const video = $('#video');
  const player = $('#player');
  const poster = $('#poster');
  const inicio = $('#inicio');
  const retomar = $('#retomar');
  const carregando = $('#carregando');
  const menu = $('#menu');
  const painelEpisodios = $('#painel-episodios');
  const proximoCard = $('#proximo');
  const erroCaixa = $('#erro');
  const toastEl = $('#toast');

  const S = {
    token,
    dados: null,
    fontes: [],
    indice: 0,
    hls: null,
    niveis: [],
    nivelAtual: -1,
    legendas: [],
    legendaAtiva: null,
    iniciado: false,
    interagiu: false,
    arrastando: false,
    ultimoEnvio: 0,
    favorito: false,
    autoplayProximo: true,
    velocidade: 1,
    proximoTempo: 0,
    proximoVisivel: false,
    timerProximo: null,
    timerControles: null,
    esconderTimer: null,
    wakeLock: null,
    episodioAtual: null,
    temporadaAberta: 1,
    mostrandoErro: false,
  };

  const ICONES = {
    play: '#i-play',
    pause: '#i-pause',
    volume: '#i-volume',
    volumeBaixo: '#i-volume-baixo',
    mudo: '#i-mudo',
    full: '#i-full',
    fullSair: '#i-full-sair',
    coracao: '#i-coracao',
    coracaoCheio: '#i-coracao-cheio',
  };

  // ------------------------------------------------------------- utilidades
  function fmt(segundos) {
    if (!Number.isFinite(segundos) || segundos < 0) return '0:00';
    const total = Math.floor(segundos);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  let toastTimer = null;
  function toast(mensagem, duracao = 2600) {
    toastEl.textContent = mensagem;
    toastEl.classList.add('visivel');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visivel'), duracao);
  }

  function usarIcone(id, simbolo) {
    const use = $(id);
    if (use) use.setAttribute('href', simbolo);
  }

  function carregandoOn(ativo) {
    carregando.classList.toggle('visivel', Boolean(ativo));
  }

  function mostrarErro(titulo, texto, { trocar = true } = {}) {
    $('#erro-titulo').textContent = titulo;
    $('#erro-texto').textContent = texto;
    $('#btn-trocar').hidden = !trocar || S.fontes.length < 2;
    erroCaixa.classList.add('visivel');
    S.mostrandoErro = true;
    carregandoOn(false);
    esconderControles(false);
    pararProximo();
  }

  function esconderErro() {
    erroCaixa.classList.remove('visivel');
    S.mostrandoErro = false;
  }

  // -------------------------------------------------------------- interface
  function atualizarBotaoPlay() {
    const pausado = video.paused;
    usarIcone('#icone-play', pausado ? ICONES.play : ICONES.pause);
    $('#btn-play').setAttribute('aria-label', pausado ? 'Reproduzir' : 'Pausar');
    $('#btn-grande').setAttribute('aria-label', pausado ? 'Reproduzir' : 'Pausar');
    inicio.hidden = !pausado || S.mostrandoErro;
    if (pausado && S.iniciado && video.currentTime > 0) {
      const restante = Math.max(0, (video.duration || 0) - video.currentTime);
      retomar.hidden = false;
      retomar.textContent = `Pausado em ${fmt(video.currentTime)} · faltam ${fmt(restante)}`;
    } else {
      retomar.hidden = true;
    }
  }

  function atualizarTempo() {
    const d = video.duration;
    const atual = video.currentTime;
    const pct = Number.isFinite(d) && d > 0 ? (atual / d) * 100 : 0;
    $('#atual').style.width = `${pct}%`;
    $('#pino').style.left = `${pct}%`;
    $('#tempo-atual').textContent = fmt(atual);
    $('#tempo-total').textContent = Number.isFinite(d) && d > 0 ? fmt(d) : '0:00';
    $('#progresso').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('#progresso').setAttribute('aria-valuetext', `${fmt(atual)} de ${fmt(d)}`);

    try {
      if (video.buffered.length && Number.isFinite(d) && d > 0) {
        const fim = video.buffered.end(video.buffered.length - 1);
        $('#buffer').style.width = `${Math.min(100, (fim / d) * 100)}%`;
      }
    } catch {
      /* buffer ainda vazio */
    }
  }

  function atualizarVolume() {
    const v = video.muted ? 0 : video.volume;
    $('#volume-nivel').style.width = `${v * 100}%`;
    $('#volume-trilho').setAttribute('aria-valuenow', String(Math.round(v * 100)));
    if (video.muted || v === 0) usarIcone('#icone-volume', ICONES.mudo);
    else if (v < 0.5) usarIcone('#icone-volume', ICONES.volumeBaixo);
    else usarIcone('#icone-volume', ICONES.volume);
    $('#btn-mudo').setAttribute('aria-label', video.muted ? 'Ativar som' : 'Silenciar');
  }

  function atualizarChips() {
    const fonte = S.fontes[S.indice];
    if (!fonte) return;
    $('#chip-servidor').textContent = `${fonte.qualidade ? `${fonte.qualidade}p` : 'Auto'}${fonte.rotulo ? ` · ${fonte.rotulo}` : ''}`;
    const chipQ = $('#chip-qualidade');
    if (S.niveis.length) {
      const nivel = S.nivelAtual >= 0 ? S.niveis[S.nivelAtual] : null;
      if (nivel) {
        chipQ.hidden = false;
        chipQ.textContent = `${nivel.height}p`;
      } else {
        chipQ.hidden = true;
      }
    } else {
      chipQ.hidden = true;
    }
  }

  // ---------------------------------------------------------- auto-hide
  function mostrarControles() {
    player.dataset.ativo = '1';
    clearTimeout(S.esconderTimer);
    if (!video.paused && !menu.classList.contains('aberto') && !painelEpisodios.classList.contains('aberto') && !S.mostrandoErro) {
      S.esconderTimer = setTimeout(() => {
        player.dataset.ativo = '0';
        menu.classList.remove('aberto');
      }, 2800);
    }
  }

  function esconderControles(agora = true) {
    if (agora) {
      clearTimeout(S.esconderTimer);
      player.dataset.ativo = '0';
    }
  }

  // ------------------------------------------------------------- mídia
  function limparFonte() {
    if (S.hls) {
      try {
        S.hls.destroy();
      } catch {
        /* ignore */
      }
      S.hls = null;
    }
    S.niveis = [];
    S.nivelAtual = -1;
    S.legendas = [];
    S.legendaAtiva = null;
    video.querySelectorAll('track').forEach((t) => t.remove());
    video.removeAttribute('src');
    video.load();
  }

  function aplicarLegendas(fonte, preferida) {
    S.legendas = (fonte.legendas || []).map((l) => ({ ...l }));
    for (const legenda of S.legendas) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = legenda.rotulo || legenda.idioma;
      track.srclang = legenda.idioma;
      track.src = legenda.url;
      video.appendChild(track);
    }
    const alvo = S.legendas.find((l) => l.idioma.toLowerCase() === String(preferida).toLowerCase());
    if (alvo) ativarLegenda(alvo.idioma);
    else desligarLegenda();
    atualizarBotaoLegenda();
  }

  function ativarLegenda(idioma) {
    const trilhas = video.textTracks;
    for (let i = 0; i < trilhas.length; i += 1) {
      const trilha = trilhas[i];
      const ligar = trilha.language === idioma;
      trilha.mode = ligar ? 'showing' : 'disabled';
      if (ligar) S.legendaAtiva = idioma;
    }
  }

  function desligarLegenda() {
    const trilhas = video.textTracks;
    for (let i = 0; i < trilhas.length; i += 1) trilhas[i].mode = 'disabled';
    S.legendaAtiva = null;
  }

  function atualizarBotaoLegenda() {
    $('#btn-legenda').setAttribute('aria-pressed', S.legendaAtiva ? 'true' : 'false');
  }

  function anexarFonte(indice, { manterTempo = null, tocar = true } = {}) {
    const fonte = S.fontes[indice];
    if (!fonte) {
      mostrarErro('Nenhum servidor disponível', 'Este título não possui fontes de reprodução agora.');
      return;
    }
    S.indice = indice;
    limparFonte();
    carregandoOn(true);
    esconderErro();

    aplicarLegendas(fonte, S.dados?.preferencias?.legendas || 'pt-BR');
    atualizarChips();
    $('#chip-servidor').textContent = `${fonte.qualidade ? `${fonte.qualidade}p` : 'Auto'}${fonte.rotulo ? ` · ${fonte.rotulo}` : ''}`;
    reconstruirMenu();

    const iniciarPlayback = () => {
      if (Number.isFinite(manterTempo) && manterTempo > 2) {
        try {
          video.currentTime = manterTempo;
        } catch {
          /* ainda sem metadata */
        }
      }
      carregandoOn(false);
      if (tocar) tentarTocar();
      atualizarBotaoPlay();
    };

    const ehHls = fonte.tipo === 'hls' || /\.m3u8(\?|$)/i.test(fonte.url);

    if (ehHls && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        capLevelToPlayerSize: true,
        maxBufferLength: 30,
        backBufferLength: 30,
      });
      S.hls = hls;
      hls.loadSource(fonte.url);
      hls.attachMedia(video);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        S.niveis = [...hls.levels].sort((a, b) => b.height - a.height);
        S.nivelAtual = -1;
        reconstruirMenu();
        atualizarChips();
        iniciarPlayback();
      });
      hls.on(window.Hls.Events.LEVEL_SWITCHED, (_evento, dados_) => {
        if (hls.autoLevelEnabled) {
          const nivel = hls.levels[dados_.level];
          S.nivelAtual = nivel ? S.niveis.findIndex((n) => n.height === nivel.height) : -1;
          atualizarChips();
        }
      });
      hls.on(window.Hls.Events.ERROR, (_evento, dados_) => {
        if (!dados_.fatal) return;
        console.warn('[player] erro HLS', dados_);
        if (dados_.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          try {
            hls.recoverMediaError();
            return;
          } catch {
            /* segue para o failover */
          }
        }
        tentarProximaFonte('O servidor adaptativo falhou.');
      });
    } else if (ehHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = fonte.url;
      video.addEventListener('loadedmetadata', iniciarPlayback, { once: true });
    } else {
      video.src = fonte.url;
      video.addEventListener('loadedmetadata', iniciarPlayback, { once: true });
    }
  }

  function tentarProximaFonte(motivo) {
    if (S.indice + 1 < S.fontes.length) {
      toast(motivo ? `${motivo} Trocando de servidor…` : 'Trocando de servidor…');
      anexarFonte(S.indice + 1, { manterTempo: video.currentTime, tocar: true });
      return;
    }
    mostrarErro('Não foi possível reproduzir', 'Todos os servidores falharam. Tente novamente em instantes.');
  }

  function tentarTocar() {
    const promessa = video.play();
    if (promessa && typeof promessa.catch === 'function') {
      promessa.catch((falha) => {
        if (falha?.name === 'NotAllowedError') {
          atualizarBotaoPlay();
          // Autoplay bloqueado sem interação: o botão central já explica.
          if (S.interagiu) toast('Toque para iniciar a reprodução');
        } else if (falha?.name !== 'AbortError') {
          console.warn('[player] play falhou', falha);
        }
      });
    }
  }

  // --------------------------------------------------------- progresso
  function salvarProgresso(forcar = false) {
    if (!S.dados || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const agora = Date.now();
    if (!forcar && agora - S.ultimoEnvio < 12_000) return;
    S.ultimoEnvio = agora;

    const corpo = {
      posicao: Math.max(0, Math.round(video.currentTime * 10) / 10),
      duracao: Math.round(video.duration * 10) / 10,
      temporada: S.episodioAtual?.temporada ?? null,
      episodio: S.episodioAtual?.numero ?? null,
    };
    try {
      fetch(`${API}/progresso`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* silencioso */
    }
  }

  function salvarAoFechar() {
    if (!S.dados || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const corpo = JSON.stringify({
      posicao: Math.round(video.currentTime * 10) / 10,
      duracao: Math.round(video.duration * 10) / 10,
      temporada: S.episodioAtual?.temporada ?? null,
      episodio: S.episodioAtual?.numero ?? null,
    });
    try {
      navigator.sendBeacon(
        `${API}/progresso`,
        new Blob([corpo], { type: 'application/json' }),
      );
    } catch {
      /* ignora */
    }
  }

  // ------------------------------------------------------------ favorito
  async function alternarFavorito() {
    try {
      const resposta = await fetch(`${API}/favorito`, { method: 'POST' });
      const dados = await resposta.json();
      S.favorito = Boolean(dados.favorito);
      atualizarFavorito();
      toast(S.favorito ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
    } catch {
      toast('Não foi possível atualizar os favoritos');
    }
  }

  function atualizarFavorito() {
    const botao = $('#btn-favorito');
    botao.setAttribute('aria-pressed', S.favorito ? 'true' : 'false');
    botao.setAttribute('aria-label', S.favorito ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    usarIcone('#btn-favorito use', S.favorito ? ICONES.coracaoCheio : ICONES.coracao);
  }

  // -------------------------------------------------------------- menu
  function reconstruirMenu() {
    const fonte = S.fontes[S.indice] || {};
    const idiomaPref = S.dados?.preferencias?.legendas || 'pt-BR';
    const partes = [];

    partes.push('<div class="menu__grupo"><div class="menu__titulo">Servidor</div>');
    S.fontes.forEach((f, i) => {
      const detalhe = [f.qualidade ? `${f.qualidade}p` : null, f.audio, f.rotulo].filter(Boolean).join(' · ');
      partes.push(
        `<button class="menu__linha" role="menuitemradio" data-acao="fonte" data-valor="${i}" aria-checked="${i === S.indice}">
          ${f.qualidade ? `${f.qualidade}p` : 'Auto'} ${f.tipo === 'hls' ? '· adaptativo' : ''}<small>${detalhe || '—'}</small>
        </button>`,
      );
    });
    partes.push('</div>');

    if (S.niveis.length) {
      partes.push('<div class="menu__separador"></div><div class="menu__grupo"><div class="menu__titulo">Qualidade</div>');
      partes.push(
        `<button class="menu__linha" role="menuitemradio" data-acao="nivel" data-valor="-1" aria-checked="${S.nivelAtual < 0}">Automática<small>auto</small></button>`,
      );
      S.niveis.forEach((nivel, i) => {
        partes.push(
          `<button class="menu__linha" role="menuitemradio" data-acao="nivel" data-valor="${i}" aria-checked="${S.nivelAtual === i}">${nivel.height}p<small>${Math.round((nivel.bitrate || 0) / 1000)} kbps</small></button>`,
        );
      });
      partes.push('</div>');
    }

    if (S.legendas.length) {
      partes.push('<div class="menu__separador"></div><div class="menu__grupo"><div class="menu__titulo">Legendas</div>');
      partes.push(
        `<button class="menu__linha" role="menuitemradio" data-acao="legenda" data-valor="" aria-checked="${!S.legendaAtiva}">Desligadas</button>`,
      );
      S.legendas.forEach((l) => {
        partes.push(
          `<button class="menu__linha" role="menuitemradio" data-acao="legenda" data-valor="${l.idioma}" aria-checked="${S.legendaAtiva === l.idioma}">${l.rotulo || l.idioma}${l.idioma.toLowerCase() === String(idiomaPref).toLowerCase() ? '<small>preferida</small>' : ''}</button>`,
        );
      });
      partes.push('</div>');
    }

    partes.push('<div class="menu__separador"></div><div class="menu__grupo"><div class="menu__titulo">Velocidade</div><div class="menu__segmentos">');
    for (const v of [0.75, 1, 1.25, 1.5, 2]) {
      partes.push(`<button class="menu__segmento" data-acao="velocidade" data-valor="${v}" aria-pressed="${S.velocidade === v}">${v === 1 ? 'Normal' : `${v}×`}</button>`);
    }
    partes.push('</div></div>');

    if (S.dados?.proximoEpisodio || S.dados?.titulo?.tipo === 'serie') {
      partes.push(
        `<div class="menu__separador"></div><div class="menu__grupo"><button class="menu__linha" role="menuitemcheckbox" data-acao="autoplay" aria-checked="${S.autoplayProximo}">Próximo episódio automático</button></div>`,
      );
    }

    menu.innerHTML = partes.join('');
  }

  function alternarMenu(forcar) {
    const abrir = forcar ?? !menu.classList.contains('aberto');
    menu.classList.toggle('aberto', abrir);
    $('#btn-config').setAttribute('aria-expanded', String(abrir));
    if (abrir) esconderControles(false);
  }

  menu.addEventListener('click', (evento) => {
    S.menuInteragiu = Date.now();
    const alvo = evento.target.closest('[data-acao]');
    if (!alvo) return;
    const acao = alvo.dataset.acao;
    const valor = alvo.dataset.valor;

    if (acao === 'fonte') {
      anexarFonte(Number(valor), { manterTempo: video.currentTime });
      toast(`Servidor: ${S.fontes[Number(valor)]?.rotulo || `${S.fontes[Number(valor)]?.qualidade || ''}p`}`);
    }
    if (acao === 'nivel') {
      const i = Number(valor);
      S.nivelAtual = i;
      if (S.hls) {
        if (i < 0) S.hls.currentLevel = -1;
        else {
          const alvoNivel = S.niveis[i];
          const indiceReal = S.hls.levels.findIndex((n) => n.height === alvoNivel.height && n.bitrate === alvoNivel.bitrate);
          if (indiceReal >= 0) S.hls.currentLevel = indiceReal;
        }
      }
      toast(i < 0 ? 'Qualidade automática' : `Qualidade ${S.niveis[i].height}p`);
    }
    if (acao === 'legenda') {
      if (!valor) desligarLegenda();
      else ativarLegenda(valor);
      atualizarBotaoLegenda();
    }
    if (acao === 'velocidade') {
      S.velocidade = Number(valor);
      video.playbackRate = S.velocidade;
      toast(`Velocidade ${S.velocidade}×`);
    }
    if (acao === 'autoplay') {
      S.autoplayProximo = !S.autoplayProximo;
      toast(S.autoplayProximo ? 'Próximo episódio automático' : 'Próximo episódio manual');
    }
    reconstruirMenu();
    atualizarChips();
  });

  // ----------------------------------------------------------- episódios
  function montarEpisodios() {
    const titulo = S.dados?.titulo;
    if (!titulo || titulo.tipo !== 'serie') {
      $('#btn-lista').hidden = true;
      return;
    }
    $('#btn-lista').hidden = false;
    const temporadas = titulo.temporadas || [];
    if (!temporadas.length) return;
    const atual = S.episodioAtual?.temporada ?? temporadas[0].numero;
    S.temporadaAberta = atual;

    $('#temporadas').innerHTML = temporadas
      .map(
        (t) =>
          `<button class="pilula" data-temporada="${t.numero}" aria-pressed="${t.numero === S.temporadaAberta}">Temporada ${t.numero}</button>`,
      )
      .join('');

    const temporada = temporadas.find((t) => t.numero === S.temporadaAberta) || temporadas[0];
    $('#lista-episodios').innerHTML = temporada.episodios
      .map((ep) => {
        const ativo = S.episodioAtual?.temporada === temporada.numero && S.episodioAtual?.numero === ep.numero;
        return `<button class="episodio" data-temporada="${temporada.numero}" data-episodio="${ep.numero}" aria-current="${ativo}">
          <span class="episodio__arte"><img src="${ep.cartaz || titulo.cartaz}" alt="" loading="lazy" /></span>
          <span class="episodio__texto">
            <span class="episodio__num">T${temporada.numero} · E${ep.numero}</span>
            <span class="episodio__nome">${ep.titulo}</span>
            <span class="episodio__meta">${ep.duracao ? `${Math.round(ep.duracao / 60)} min · ` : ''}${ep.id || ''}</span>
          </span>
        </button>`;
      })
      .join('');
  }

  $('#temporadas').addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-temporada]');
    if (!botao) return;
    S.temporadaAberta = Number(botao.dataset.temporada);
    montarEpisodios();
  });

  $('#lista-episodios').addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-episodio]');
    if (!botao) return;
    alternarEpisodios(false);
    trocarEpisodio(Number(botao.dataset.temporada), Number(botao.dataset.episodio));
  });

  function alternarEpisodios(forcar) {
    const abrir = forcar ?? !painelEpisodios.classList.contains('aberto');
    painelEpisodios.classList.toggle('aberto', abrir);
    if (abrir) esconderControles(false);
  }

  async function trocarEpisodio(temporada, episodio) {
    if (!S.dados) return;
    const estavaTocando = !video.paused;
    salvarProgresso(true);
    carregandoOn(true);
    pararProximo();
    try {
      const resposta = await fetch(`${API}?temporada=${temporada}&episodio=${episodio}`);
      if (!resposta.ok) throw new Error('sessão inválida');
      const dados = await resposta.json();
      aplicarSessao(dados, { iniciar: estavaTocando, retomar: false });
      toast(`T${temporada} · E${episodio}: ${dados.episodio?.titulo || ''}`);
    } catch {
      carregandoOn(false);
      mostrarErro('Não foi possível abrir o episódio', 'A sessão pode ter expirado. Recarregue a página do site para gerar um novo embed.');
    }
  }

  // ------------------------------------------------------ próximo episódio
  function montarProximo() {
    const proximo = S.dados?.proximoEpisodio;
    if (!proximo || S.dados?.titulo?.tipo !== 'serie') return;
    proximoCard.innerHTML = `
      <span class="proximo-ep__arte"><img src="${S.dados.titulo.cartaz}" alt="" /></span>
      <span class="proximo-ep__texto">
        <span class="proximo-ep__rotulo">Próximo episódio</span>
        <span class="proximo-ep__nome">T${proximo.temporada} · E${proximo.numero} — ${proximo.titulo}</span>
        <span class="proximo-ep__acoes">
          <button class="principal" data-proximo="1">Reproduzir agora</button>
          <button data-cancelar="1">Cancelar</button>
        </span>
      </span>
      <span class="proximo-ep__barra"><i></i></span>`;
  }

  function mostrarProximo() {
    if (!S.dados?.proximoEpisodio || S.proximoVisivel) return;
    montarProximo();
    proximoCard.classList.add('visivel');
    S.proximoVisivel = true;
    if (S.autoplayProximo) {
      clearTimeout(S.timerProximo);
      S.timerProximo = setTimeout(() => {
        if (S.proximoVisivel) irParaProximo();
      }, 8000);
    }
  }

  function pararProximo() {
    clearTimeout(S.timerProximo);
    S.timerProximo = null;
    S.proximoVisivel = false;
    proximoCard.classList.remove('visivel');
  }

  function irParaProximo() {
    const p = S.dados?.proximoEpisodio;
    if (!p) return;
    pararProximo();
    trocarEpisodio(p.temporada, p.numero);
  }

  proximoCard.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-proximo]')) irParaProximo();
    if (evento.target.closest('[data-cancelar]')) pararProximo();
  });

  // --------------------------------------------------------------- eventos
  function aplicarSessao(dados, { iniciar = false, retomar = true } = {}) {
    S.dados = dados;
    S.fontes = dados.fontes || [];
    S.episodioAtual = dados.episodio || null;
    S.favorito = Boolean(dados.favorito);
    S.autoplayProximo = dados.preferencias?.autoplay !== false;
    S.velocidade = Number(dados.preferencias?.velocidade) || 1;
    S.iniciado = false;

    const titulo = dados.titulo;
    document.title = `${titulo.titulo}${dados.episodio ? ` · T${dados.episodio.temporada} E${dados.episodio.numero}` : ''} · KDKL API`;

    $('#titulo').textContent = titulo.titulo;
    $('#sub').hidden = false;
    $('#chip-tipo').textContent = (titulo.tipo === 'serie' ? 'SÉRIE' : 'FILME') + (titulo.ano ? ` · ${titulo.ano}` : '');
    const chipTmdb = $('#chip-tmdb');
    if (titulo.tmdbId) {
      chipTmdb.textContent = `TMDB ${titulo.tmdbId}`;
      chipTmdb.hidden = false;
    } else {
      chipTmdb.hidden = true;
    }
    const chipEp = $('#chip-ep');
    if (dados.episodio) {
      chipEp.textContent = `T${dados.episodio.temporada}E${dados.episodio.numero}`;
      chipEp.title = dados.episodio.id ? `Identificação: ${dados.episodio.id}` : '';
      chipEp.hidden = false;
    } else {
      chipEp.hidden = true;
    }
    const chipMidia = $('#chip-midia');
    if (titulo.midia === 'demonstracao' || titulo.midia === 'mista') {
      chipMidia.textContent = titulo.midia === 'mista' ? 'MÍDIA MISTA' : 'DEMO';
      chipMidia.title = titulo.avisoMidia || 'A mídia deste título é de demonstração.';
      chipMidia.hidden = false;
    } else {
      chipMidia.hidden = true;
    }
    const aviso = $('#aviso-midia');
    aviso.textContent = titulo.avisoMidia || '';
    aviso.hidden = !titulo.avisoMidia;
    const sub = $('#sub');
    if (dados.episodio) {
      sub.title = `T${dados.episodio.temporada} E${dados.episodio.numero} · ${dados.episodio.titulo}`;
    } else {
      sub.title = titulo.sinopse || '';
    }

    poster.style.backgroundImage = `url('${dados.episodio?.cartaz || titulo.fundo || titulo.cartaz}')`;
    poster.style.opacity = '1';

    atualizarFavorito();
    montarEpisodios();
    montarProximo();
    pararProximo();

    const alvo = S.fontes.findIndex((f) => f.id === dados.sessao?.servidorInicial);
    const indice = alvo >= 0 ? alvo : 0;
    anexarFonte(indice, { tocar: false });

    // Retomada de progresso
    const progresso = dados.progresso;
    if (retomar && progresso && !progresso.concluido && progresso.posicao > 20) {
      video.addEventListener(
        'loadedmetadata',
        () => {
          try {
            video.currentTime = progresso.posicao;
            toast(`Retomando de ${fmt(progresso.posicao)}`);
          } catch {
            /* metadata ainda não pronta */
          }
        },
        { once: true },
      );
    }

    if (iniciar) {
      tentarTocar();
    } else {
      atualizarBotaoPlay();
    }
  }

  video.addEventListener('loadedmetadata', () => {
    atualizarTempo();
    atualizarBotaoPlay();
  });

  video.addEventListener('timeupdate', () => {
    if (S.arrastando) return;
    atualizarTempo();
    salvarProgresso(false);

    const d = video.duration;
    if (Number.isFinite(d) && d > 0 && d - video.currentTime <= 35) {
      mostrarProximo();
    }
  });

  video.addEventListener('progress', atualizarTempo);
  video.addEventListener('play', () => {
    S.iniciado = true;
    atualizarBotaoPlay();
    pedirWakeLock();
    mostrarControles();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
  });
  video.addEventListener('pause', () => {
    atualizarBotaoPlay();
    liberarWakeLock();
    mostrarControles();
    salvarProgresso(true);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
  });
  video.addEventListener('volumechange', atualizarVolume);
  video.addEventListener('waiting', () => carregandoOn(true));
  video.addEventListener('playing', () => carregandoOn(false));
  video.addEventListener('canplay', () => carregandoOn(false));
  video.addEventListener('seeking', () => carregandoOn(true));
  video.addEventListener('seeked', () => carregandoOn(false));
  video.addEventListener('error', () => {
    if (!S.dados) return;
    tentarProximaFonte('Falha ao carregar o vídeo.');
  });
  video.addEventListener('ended', () => {
    salvarProgresso(true);
    atualizarBotaoPlay();
    if (S.dados?.proximoEpisodio) mostrarProximo();
  });

  // ---------------------------------------------------- controles básicos
  $('#btn-play').addEventListener('click', () => (video.paused ? tentarTocar() : video.pause()));
  $('#btn-grande').addEventListener('click', () => tentarTocar());
  $('#btn-voltar').addEventListener('click', () => pular(-10));
  $('#btn-avancar').addEventListener('click', () => pular(10));

  function pular(segundos, lado = null) {
    const alvo = Math.min(Math.max(0, video.currentTime + segundos), video.duration || Infinity);
    video.currentTime = alvo;
    const faixa = $(lado === 'esquerda' ? '#pulo-esq' : '#pulo-dir');
    if (faixa) {
      faixa.classList.add('mostrar');
      setTimeout(() => faixa.classList.remove('mostrar'), 500);
    }
  }

  $('#btn-mudo').addEventListener('click', () => {
    video.muted = !video.muted;
    if (!video.muted && video.volume === 0) video.volume = 0.8;
    atualizarVolume();
  });

  $('#btn-full').addEventListener('click', alternarTelaCheia);
  $('#btn-config').addEventListener('click', () => alternarMenu());
  $('#btn-lista').addEventListener('click', () => alternarEpisodios());
  $('#btn-fechar-episodios').addEventListener('click', () => alternarEpisodios(false));
  $('#btn-favorito').addEventListener('click', alternarFavorito);

  $('#btn-legenda').addEventListener('click', () => {
    if (!S.legendas.length) {
      toast('Este título não tem legendas');
      return;
    }
    if (S.legendaAtiva) {
      desligarLegenda();
      toast('Legendas desligadas');
    } else {
      const pref = S.dados?.preferencias?.legendas;
      const alvo = S.legendas.find((l) => l.idioma.toLowerCase() === String(pref).toLowerCase()) || S.legendas[0];
      ativarLegenda(alvo.idioma);
      toast(`Legendas: ${alvo.rotulo || alvo.idioma}`);
    }
    atualizarBotaoLegenda();
    reconstruirMenu();
  });

  $('#btn-pip').addEventListener('click', async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      toast('Picture-in-picture indisponível');
    }
  });

  async function alternarTelaCheia() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await player.requestFullscreen();
      }
    } catch {
      toast('Tela cheia indisponível');
    }
  }

  document.addEventListener('fullscreenchange', () => {
    const cheio = Boolean(document.fullscreenElement);
    usarIcone('#icone-full', cheio ? ICONES.fullSair : ICONES.full);
    $('#btn-full').setAttribute('aria-label', cheio ? 'Sair da tela cheia' : 'Tela cheia');
  });

  if (document.pictureInPictureEnabled) $('#btn-pip').hidden = false;

  // --------------------------------------------------------- barra de tempo
  const progresso = $('#progresso');

  function tempoDoEvento(evento) {
    const caixa = progresso.getBoundingClientRect();
    const x = Math.min(Math.max(evento.clientX - caixa.left, 0), caixa.width);
    return (x / caixa.width) * (video.duration || 0);
  }

  function posicaoDica(evento) {
    const caixa = progresso.getBoundingClientRect();
    const x = Math.min(Math.max(evento.clientX - caixa.left, 0), caixa.width);
    const dica = $('#dica');
    dica.style.left = `${x}px`;
    dica.textContent = fmt((x / caixa.width) * (video.duration || 0));
  }

  progresso.addEventListener('pointermove', (evento) => {
    posicaoDica(evento);
    if (!S.arrastando) return;
    const t = tempoDoEvento(evento);
    const pct = video.duration ? (t / video.duration) * 100 : 0;
    $('#atual').style.width = `${pct}%`;
    $('#pino').style.left = `${pct}%`;
    $('#tempo-atual').textContent = fmt(t);
  });

  progresso.addEventListener('pointerdown', (evento) => {
    S.arrastando = true;
    progresso.dataset.arrastando = '1';
    progresso.setPointerCapture(evento.pointerId);
    const t = tempoDoEvento(evento);
    $('#tempo-atual').textContent = fmt(t);
    posicaoDica(evento);
  });

  progresso.addEventListener('pointerup', (evento) => {
    if (!S.arrastando) return;
    S.arrastando = false;
    progresso.dataset.arrastando = '0';
    try {
      video.currentTime = tempoDoEvento(evento);
    } catch {
      /* ignore */
    }
    atualizarTempo();
    salvarProgresso(true);
    mostrarControles();
  });

  progresso.addEventListener('pointercancel', () => {
    S.arrastando = false;
    progresso.dataset.arrastando = '0';
  });

  // volume arrastável
  const volumeTrilho = $('#volume-trilho');
  function ajustarVolume(evento) {
    const caixa = volumeTrilho.getBoundingClientRect();
    const x = Math.min(Math.max(evento.clientX - caixa.left, 0), caixa.width);
    video.volume = x / caixa.width;
    video.muted = false;
    atualizarVolume();
  }
  volumeTrilho.addEventListener('pointerdown', (evento) => {
    volumeTrilho.setPointerCapture(evento.pointerId);
    ajustarVolume(evento);
  });
  volumeTrilho.addEventListener('pointermove', (evento) => {
    if (evento.buttons === 1) ajustarVolume(evento);
  });

  // ------------------------------------------------------------- atalhos
  document.addEventListener('keydown', (evento) => {
    if (evento.target.matches('input, textarea, select')) return;
    S.interagiu = true;
    if (evento.metaKey || evento.ctrlKey || evento.altKey) return;

    const tecla = evento.key.toLowerCase();
    const mapa = {
      ' ': () => (video.paused ? tentarTocar() : video.pause()),
      k: () => (video.paused ? tentarTocar() : video.pause()),
      arrowright: () => pular(10, 'direita'),
      l: () => pular(10, 'direita'),
      arrowleft: () => pular(-10, 'esquerda'),
      j: () => pular(-10, 'esquerda'),
      arrowup: () => {
        video.volume = Math.min(1, video.volume + 0.05);
        video.muted = false;
        atualizarVolume();
        toast(`Volume ${Math.round(video.volume * 100)}%`, 900);
      },
      arrowdown: () => {
        video.volume = Math.max(0, video.volume - 0.05);
        atualizarVolume();
        toast(`Volume ${Math.round(video.volume * 100)}%`, 900);
      },
      m: () => {
        video.muted = !video.muted;
        atualizarVolume();
        toast(video.muted ? 'Mudo' : 'Som ativado', 900);
      },
      f: alternarTelaCheia,
      c: () => $('#btn-legenda').click(),
      p: () => $('#btn-pip').click(),
      escape: () => {
        if (menu.classList.contains('aberto')) alternarMenu(false);
        else if (painelEpisodios.classList.contains('aberto')) alternarEpisodios(false);
        else if (document.fullscreenElement) document.exitFullscreen();
      },
    };

    if (/^[0-9]$/.test(tecla) && Number.isFinite(video.duration)) {
      video.currentTime = (Number(tecla) / 10) * video.duration;
      mostrarControles();
      evento.preventDefault();
      return;
    }

    const acao = mapa[tecla];
    if (acao) {
      evento.preventDefault();
      acao();
      mostrarControles();
    }
  });

  // ------------------------------------------------------- atividade mouse
  let ultimaAtividade = 0;
  function atividade() {
    const agora = Date.now();
    if (agora - ultimaAtividade < 60) return;
    ultimaAtividade = agora;
    mostrarControles();
  }

  player.addEventListener('pointermove', atividade);
  player.addEventListener('pointerdown', (evento) => {
    S.interagiu = true;
    mostrarControles();
    if (evento.target.closest('button, .menu, .episodios, .progresso, .volume')) return;
    if (S.mostrandoErro) return;
    if (video.paused) tentarTocar();
    else video.pause();
  });

  player.addEventListener('pointerleave', () => {
    if (!video.paused) esconderControles();
  });

  document.addEventListener('click', (evento) => {
    // O menu é reconstruído a cada escolha; ignora o clique que o originou.
    if (Date.now() - (S.menuInteragiu || 0) < 250) return;
    if (!menu.contains(evento.target) && !evento.target.closest('#btn-config')) alternarMenu(false);
  });

  // duplo toque para pular no mobile
  let ultimoToque = 0;
  let ladoToque = null;
  player.addEventListener('pointerup', (evento) => {
    if (evento.pointerType !== 'touch') return;
    if (evento.target.closest('button, .menu, .episodios, .progresso, .volume')) return;
    const agora = Date.now();
    const caixa = player.getBoundingClientRect();
    const lado = evento.clientX < caixa.width / 2 ? 'esquerda' : 'direita';
    if (agora - ultimoToque < 320 && lado === ladoToque) {
      pular(lado === 'esquerda' ? -10 : 10, lado);
      ultimoToque = 0;
    } else {
      ultimoToque = agora;
      ladoToque = lado;
    }
  });

  // -------------------------------------------------------- wake lock
  async function pedirWakeLock() {
    try {
      if ('wakeLock' in navigator && !S.wakeLock) {
        S.wakeLock = await navigator.wakeLock.request('screen');
        S.wakeLock.addEventListener('release', () => {
          S.wakeLock = null;
        });
      }
    } catch {
      /* opcional */
    }
  }

  async function liberarWakeLock() {
    try {
      await S.wakeLock?.release();
    } catch {
      /* ignore */
    }
    S.wakeLock = null;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) salvarProgresso(true);
    else if (!video.paused) pedirWakeLock();
  });

  window.addEventListener('pagehide', salvarAoFechar);
  window.addEventListener('beforeunload', salvarAoFechar);

  // ------------------------------------------------------------- media session
  function configurarMediaSession(dados) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: dados.episodio ? `${dados.episodio.titulo}` : dados.titulo.titulo,
        artist: dados.episodio ? `${dados.titulo.titulo} · T${dados.episodio.temporada} E${dados.episodio.numero}` : 'KDKL API',
        album: 'KDKL API',
        artwork: [{ src: new URL(dados.titulo.cartaz, location.origin).href, sizes: '600x900', type: 'image/svg+xml' }],
      });
      navigator.mediaSession.setActionHandler('play', () => tentarTocar());
      navigator.mediaSession.setActionHandler('pause', () => video.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => pular(-10));
      navigator.mediaSession.setActionHandler('seekforward', () => pular(10));
    } catch {
      /* opcional */
    }
  }

  // ---------------------------------------------------------- mensagens
  $('#btn-tentar').addEventListener('click', () => {
    esconderErro();
    anexarFonte(S.indice, { manterTempo: video.currentTime || null });
  });

  $('#btn-trocar').addEventListener('click', () => {
    esconderErro();
    const proximoIndice = (S.indice + 1) % Math.max(1, S.fontes.length);
    anexarFonte(proximoIndice, { manterTempo: video.currentTime || null });
  });

  // ---------------------------------------------------------------- init
  async function iniciar() {
    if (window.top === window.self) {
      mostrarErro('Este player só funciona em iframe', 'Incorpore o endereço retornado por /v1/tocar no seu site.', { trocar: false });
      return;
    }

    carregandoOn(true);
    try {
      const resposta = await fetch(API, { headers: { Accept: 'application/json' } });
      const dados = await resposta.json();
      if (!resposta.ok) {
        carregandoOn(false);
        const motivo = dados?.erro?.codigo;
        if (motivo === 'token_expirado') {
          mostrarErro('Reprodução expirada', 'O link deste player venceu. Recarregue a página do site para gerar um novo embed.', { trocar: false });
        } else if (motivo?.startsWith('origem') || motivo === 'iframe_obrigatorio') {
          mostrarErro('Embed bloqueado', dados?.erro?.mensagem || 'A origem que embutiu o player não está autorizada.', { trocar: false });
        } else {
          mostrarErro('Não foi possível abrir a sessão', dados?.erro?.mensagem || 'Tente novamente em instantes.', { trocar: false });
        }
        return;
      }
      aplicarSessao(dados, { iniciar: true });
      configurarMediaSession(dados);
      atualizarVolume();
      reconstruirMenu();
      mostrarControles();
    } catch (falha) {
      carregandoOn(false);
      mostrarErro('Falha de conexão', 'Não foi possível falar com a API. Verifique sua rede e tente novamente.');
      console.warn('[player]', falha);
    }
  }

  iniciar();
})();
