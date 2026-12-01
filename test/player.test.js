'use strict';

/**
 * Testes do player fora do navegador.
 *
 * O script do player é carregado num contexto `vm` com um DOM de mentira e um
 * hls.js de mentira, para provar o que interessa aqui: quando o 1080p não
 * carrega, o player marca a fonte, avisa o servidor e continua em 720p — sem
 * ficar preso no carregamento e sem intervenção do usuário.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { setImmediate: cedeur } = require('node:timers');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kdkl-player-'));

const CODIGO_PLAYER = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'player.js'), 'utf8');

// ---------------------------------------------------------------- relógio falso
/** Relógio manual: só anda quando o teste manda. */
function criarRelogio() {
  let agora = 0;
  let proximoId = 1;
  const agendados = new Map();

  return {
    setTimeout(fn, ms = 0, ...args) {
      const id = proximoId;
      proximoId += 1;
      agendados.set(id, { fn, quando: agora + Number(ms || 0), args });
      return id;
    },
    clearTimeout(id) {
      agendados.delete(id);
    },
    /** Avança o relógio executando o que venceu, na ordem. */
    avancar(ms) {
      const alvo = agora + ms;
      for (;;) {
        const pendentes = [...agendados.entries()].filter(([, item]) => item.quando <= alvo);
        if (!pendentes.length) break;
        pendentes.sort((a, b) => a[1].quando - b[1].quando);
        const [id, item] = pendentes[0];
        agendados.delete(id);
        agora = item.quando;
        item.fn(...item.args);
      }
      agora = alvo;
    },
    get agora() {
      return agora;
    },
    get pendentes() {
      return agendados.size;
    },
  };
}

// ------------------------------------------------------------------ DOM falso
function criarElemento(seletor, extras = {}) {
  const ouvintes = new Map();
  const elemento = {
    seletor,
    textContent: '',
    innerHTML: '',
    title: '',
    hidden: false,
    value: '',
    dataset: {},
    style: {},
    children: [],
    classList: {
      nomes: new Set(),
      add(nome) {
        this.nomes.add(nome);
      },
      remove(nome) {
        this.nomes.delete(nome);
      },
      toggle(nome, ligado) {
        if (ligado === undefined) ligado = !this.nomes.has(nome);
        if (ligado) this.nomes.add(nome);
        else this.nomes.delete(nome);
        return ligado;
      },
      contains(nome) {
        return this.nomes.has(nome);
      },
    },
    addEventListener(tipo, fn) {
      if (!ouvintes.has(tipo)) ouvintes.set(tipo, []);
      ouvintes.get(tipo).push(fn);
    },
    removeEventListener(tipo, fn) {
      const lista = ouvintes.get(tipo) || [];
      const i = lista.indexOf(fn);
      if (i >= 0) lista.splice(i, 1);
    },
    /** Dispara um evento do jeito que o navegador faria. */
    emitir(tipo, evento = {}) {
      const base = {
        type: tipo,
        target: elemento,
        currentTarget: elemento,
        preventDefault() {},
        stopPropagation() {},
        ...evento,
      };
      for (const fn of [...(ouvintes.get(tipo) || [])]) fn(base);
      return base;
    },
    temOuvinte(tipo) {
      return (ouvintes.get(tipo) || []).length > 0;
    },
    setAttribute(chave, valor) {
      elemento.atributos[chave] = String(valor);
    },
    getAttribute(chave) {
      return elemento.atributos[chave] ?? null;
    },
    removeAttribute(chave) {
      delete elemento.atributos[chave];
    },
    atributos: {},
    appendChild(filho) {
      elemento.children.push(filho);
      return filho;
    },
    querySelectorAll() {
      return [];
    },
    closest() {
      return null;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 320, height: 18 };
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    load() {
      elemento.readyState = 0;
    },
    play() {
      elemento.paused = false;
      elemento.emitir('play');
      return Promise.resolve();
    },
    pause() {
      elemento.paused = true;
      elemento.emitir('pause');
    },
    canPlayType() {
      return '';
    },
    requestPictureInPicture() {
      return Promise.resolve();
    },
    // propriedades de mídia
    paused: true,
    currentTime: 0,
    duration: Number.NaN,
    volume: 1,
    muted: false,
    readyState: 0,
    ended: false,
    playbackRate: 1,
    buffered: { length: 0 },
    textTracks: [],
    error: null,
    src: '',
    ...extras,
  };
  return elemento;
}

// ----------------------------------------------------------------- hls.js falso
const EVENTOS_HLS = {
  MANIFEST_PARSED: 'hlsManifestParsed',
  LEVEL_SWITCHED: 'hlsLevelSwitched',
  ERROR: 'hlsError',
  FRAG_LOADED: 'hlsFragLoaded',
};

const TIPOS_ERRO_HLS = {
  NETWORK_ERROR: 'networkError',
  MEDIA_ERROR: 'mediaError',
  OTHER_ERROR: 'otherError',
};

/**
 * Cria a classe Hls de mentira. `comportamento` decide o que ela emite depois
 * de `attachMedia` (sempre assíncrono, como a biblioteca real).
 */
function criarHlsFake(instancias, comportamento = {}) {
  class HlsFake {
    constructor(config) {
      this.config = config;
      this.levels = (comportamento.niveis || []).map((n) => ({ ...n }));
      this.ouvintes = new Map();
      this.currentLevel = -1;
      this.destruida = false;
      this.url = null;
      this.video = null;
      this.chamadasStartLoad = 0;
      this.chamadasRecover = 0;
      this.niveisRemovidos = [];
      instancias.push(this);
    }

    static isSupported() {
      return comportamento.suportado !== false;
    }

    on(evento, fn) {
      if (!this.ouvintes.has(evento)) this.ouvintes.set(evento, []);
      this.ouvintes.get(evento).push(fn);
    }

    off(evento, fn) {
      const lista = this.ouvintes.get(evento) || [];
      const i = lista.indexOf(fn);
      if (i >= 0) lista.splice(i, 1);
    }

    emitir(evento, dados) {
      for (const fn of [...(this.ouvintes.get(evento) || [])]) fn(evento, dados);
    }

    loadSource(url) {
      this.url = url;
    }

    attachMedia(video) {
      this.video = video;
      // hls.js nunca responde em sincronia: o player registra os ouvintes depois.
      queueMicrotask(() => {
        if (this.destruida) return;
        if (comportamento.silencioso) return; // nunca responde: reproduz o "carregando para sempre"
        if (comportamento.erro) {
          this.emitir(EVENTOS_HLS.ERROR, { fatal: true, type: TIPOS_ERRO_HLS.NETWORK_ERROR, ...comportamento.erro });
          return;
        }
        this.emitir(EVENTOS_HLS.MANIFEST_PARSED, { levels: this.levels });
      });
    }

    startLoad() {
      this.chamadasStartLoad += 1;
    }

    recoverMediaError() {
      this.chamadasRecover += 1;
    }

    removeLevel(indice) {
      this.niveisRemovidos.push(indice);
      this.levels = this.levels.filter((_, i) => i !== indice);
      this.emitir('hlsLevelsUpdated', { levels: this.levels });
    }

    destroy() {
      this.destruida = true;
      this.ouvintes.clear();
    }

    get autoLevelEnabled() {
      return this.currentLevel === -1;
    }
  }

  HlsFake.Events = EVENTOS_HLS;
  HlsFake.ErrorTypes = TIPOS_ERRO_HLS;
  return HlsFake;
}

// ------------------------------------------------------------------- ambiente
/**
 * Monta o player num contexto isolado.
 * @param {object} opcoes
 * @param {object} opcoes.sessao      resposta de GET /v1/sessoes/{token}
 * @param {object} opcoes.hls         comportamento do hls.js falso
 * @param {object} opcoes.respostaFalha resposta de POST /v1/sessoes/{token}/falha
 */
function montarPlayer({ sessao, hls = {}, respostaFalha = null } = {}) {
  const relogio = criarRelogio();
  const elementos = new Map();
  const requisicoes = [];
  const instanciasHls = [];

  const obter = (seletor) => {
    if (!elementos.has(seletor)) elementos.set(seletor, criarElemento(seletor));
    return elementos.get(seletor);
  };

  const video = obter('#video');
  const toastEl = obter('#toast');

  const documento = {
    title: '',
    hidden: false,
    pictureInPictureEnabled: false,
    pictureInPictureElement: null,
    fullscreenElement: null,
    documentElement: obter('html'),
    body: obter('body'),
    querySelector: obter,
    createElement: (tag) => criarElemento(tag),
    addEventListener() {},
    removeEventListener() {},
  };

  const fetchStub = async (url, opcoes = {}) => {
    const endereco = String(url);
    const corpo = opcoes.body ? JSON.parse(opcoes.body) : null;
    requisicoes.push({ url: endereco, metodo: opcoes.method || 'GET', corpo });
    if (endereco.endsWith('/falha')) {
      return {
        ok: true,
        status: 200,
        json: async () => respostaFalha || { registrado: true, qualidade: { aviso: null } },
      };
    }
    return { ok: true, status: 200, json: async () => sessao };
  };

  const HlsFake = criarHlsFake(instanciasHls, hls);

  const globais = {
    document: documento,
    navigator: {},
    location: { pathname: '/embed/v1.token.teste', origin: 'https://api.teste', href: 'https://api.teste/embed/v1.token.teste' },
    fetch: fetchStub,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (fn, ms, ...args) => relogio.setTimeout(fn, ms, ...args),
    clearTimeout: (id) => relogio.clearTimeout(id),
    URL,
    Blob: class Blob {},
    Hls: HlsFake,
    // `window` é o próprio global do contexto (veja o runInContext abaixo).
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (fn) => relogio.setTimeout(fn, 16),
    cancelAnimationFrame: (id) => relogio.clearTimeout(id),
  };

  const contexto = vm.createContext(globais);
  vm.runInContext('window = globalThis; window.self = globalThis; window.top = { outro: true };', contexto);
  vm.runInContext(CODIGO_PLAYER, contexto, { filename: 'player.js' });

  return {
    video,
    toastEl,
    elementos,
    obter,
    requisicoes,
    instanciasHls,
    relogio,
    /** Deixa as promessas e os disparos assíncronos do hls.js assentarem. */
    async assentar(ciclos = 6) {
      for (let i = 0; i < ciclos; i += 1) await new Promise((resolver) => cedeur(resolver));
    },
  };
}

const TOKEN = 'v1.token.teste';

function sessaoCom({ fontes, servidorInicial = null, aviso = null, titulo = {} } = {}) {
  return {
    sessao: { expiraEm: '2099-01-01T00:00:00.000Z', servidorInicial },
    titulo: {
      id: '550',
      tmdbId: 550,
      titulo: 'Clube da Luta',
      tipo: 'filme',
      ano: 1999,
      cartaz: '/assets/art/550-poster.svg',
      fundo: '/assets/art/550-backdrop.svg',
      midia: 'demonstracao',
      ...titulo,
    },
    episodio: null,
    // clona: o player anota as fontes que recebe (qualidadeVerificada/rebaixada)
    fontes: (fontes || []).map((f) => ({ ...f, legendas: [...(f.legendas || [])] })),
    qualidade: { qualidadeAnunciada: 1080, qualidadeRecomendada: 720, rebaixamento: Boolean(aviso), aviso },
    preferencias: { qualidade: [1080, 720, 480], legendas: 'pt-BR', autoplay: true, velocidade: 1 },
    progresso: null,
    favorito: false,
    proximoEpisodio: null,
  };
}

const FONTE_1080_HLS = {
  id: 'f-1080',
  rotulo: 'Principal',
  qualidade: 1080,
  qualidadeVerificada: 1080,
  audio: 'dublado',
  tipo: 'hls',
  url: 'https://cdn.teste/filme/master.m3u8',
  disponivel: true,
  rebaixada: false,
  legendas: [],
};

const FONTE_720_MP4 = {
  id: 'f-720',
  rotulo: 'Reserva',
  qualidade: 720,
  qualidadeVerificada: 720,
  audio: 'dublado',
  tipo: 'mp4',
  url: 'https://cdn.teste/filme/720.mp4',
  disponivel: true,
  rebaixada: false,
  legendas: [],
};

// --------------------------------------------------------------------- testes

test('player: HLS 1080p fora do ar troca sozinho para o 720p', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({
      fontes: [FONTE_1080_HLS, FONTE_720_MP4],
      servidorInicial: 'f-1080',
      aviso: '1080p indisponível para este conteúdo · reprodução em 720p.',
    }),
    hls: { erro: { details: 'manifestLoadError', response: { code: 404 } } },
  });

  await player.assentar();

  // Primeira tentativa de rede (startLoad) e, na segunda, o failover.
  assert.equal(player.instanciasHls.length, 1);
  assert.equal(player.instanciasHls[0].chamadasStartLoad, 1);
  assert.equal(player.instanciasHls[0].url, FONTE_1080_HLS.url);

  // Dispara o segundo erro fatal: agora não tem mais tentativa de rede.
  player.instanciasHls[0].emitir(EVENTOS_HLS.ERROR, {
    fatal: true,
    type: TIPOS_ERRO_HLS.NETWORK_ERROR,
    details: 'manifestLoadError',
  });
  await player.assentar();

  assert.equal(player.video.src, FONTE_720_MP4.url, 'deve continuar no MP4 720p');
  assert.match(player.toastEl.textContent, /1080p indisponível · trocando para 720p/);

  // O servidor foi avisado para rebaixar a recomendação dos próximos.
  const relato = player.requisicoes.find((r) => r.url.endsWith('/falha'));
  assert.ok(relato, 'deve relatar a falha');
  assert.equal(relato.metodo, 'POST');
  assert.equal(relato.corpo.servidor, 'f-1080');
  assert.equal(relato.corpo.motivo, 'manifesto fora do ar');
  assert.equal(relato.corpo.qualidade, 1080);
});

test('player: fonte já condenada pela API nem é tentada', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({
      fontes: [
        { ...FONTE_1080_HLS, disponivel: false, verificacao: { estado: 'indisponivel', motivo: 'http_404' } },
        FONTE_720_MP4,
      ],
      servidorInicial: 'f-1080',
      aviso: '1080p indisponível para este conteúdo · reprodução em 720p.',
    }),
    hls: {},
  });

  await player.assentar();

  assert.equal(player.instanciasHls.length, 0, 'não deve nem abrir o HLS morto');
  assert.equal(player.video.src, FONTE_720_MP4.url);
  assert.match(player.toastEl.textContent, /1080p indisponível para este conteúdo/);
  assert.equal(player.requisicoes.filter((r) => r.url.endsWith('/falha')).length, 0);
});

test('player: fonte que nunca dá sinal de vida cai no tempo limite e rebaixa', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS, FONTE_720_MP4], servidorInicial: 'f-1080' }),
    hls: { silencioso: true }, // manifesto nunca chega: o spinner ficaria preso
  });

  await player.assentar();
  assert.equal(player.video.src, '', 'ainda preso no HLS');

  player.relogio.avancar(14_999);
  await player.assentar();
  assert.equal(player.video.src, '', 'antes do limite, ainda insistindo');

  player.relogio.avancar(1); // 15 s
  await player.assentar();

  assert.equal(player.video.src, FONTE_720_MP4.url);
  assert.match(player.toastEl.textContent, /1080p indisponível · trocando para 720p/);
  const relato = player.requisicoes.find((r) => r.url.endsWith('/falha'));
  assert.equal(relato?.corpo.servidor, 'f-1080');
  assert.equal(relato?.corpo.motivo, 'não respondeu a tempo');
});

test('player: buffer travado no meio da reprodução também rebaixa', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS, FONTE_720_MP4], servidorInicial: 'f-1080' }),
    hls: { niveis: [{ height: 1080, bitrate: 4_800_000 }] },
  });

  await player.assentar();
  assert.equal(player.instanciasHls.length, 1, 'manifesto chegou');

  // Começou a tocar e travou: readyState baixo + evento waiting.
  player.video.paused = false;
  player.video.currentTime = 42;
  player.video.readyState = 2;
  player.video.emitir('waiting');

  player.relogio.avancar(24_999);
  await player.assentar();
  assert.equal(player.video.src, '', 'ainda na mesma fonte');

  player.relogio.avancar(1); // 25 s de buffer sem andar
  await player.assentar();

  assert.equal(player.video.src, FONTE_720_MP4.url);
  assert.equal(player.video.currentTime, 42, 'retoma do ponto em que estava');
  const relato = player.requisicoes.find((r) => r.url.endsWith('/falha'));
  assert.equal(relato?.corpo.motivo, 'carregamento travado');
});

test('player: erro do <video> em MP4 morto cai para a próxima fonte', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_720_MP4, { ...FONTE_1080_HLS, id: 'f-480', qualidade: 480, qualidadeVerificada: 480, tipo: 'mp4', url: 'https://cdn.teste/filme/480.mp4' }] }),
    hls: {},
  });

  await player.assentar();
  assert.equal(player.video.src, FONTE_720_MP4.url);

  player.video.error = { code: 4, message: 'HTTP 404' };
  player.video.emitir('error');
  await player.assentar();

  assert.equal(player.video.src, 'https://cdn.teste/filme/480.mp4');
  const relato = player.requisicoes.find((r) => r.url.endsWith('/falha'));
  assert.equal(relato.corpo.servidor, 'f-720');
  assert.equal(relato.corpo.motivo, 'fonte fora do ar ou formato não suportado');
});

test('player: manifesto com teto menor que o anunciado corrige o rótulo', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS], servidorInicial: 'f-1080' }),
    hls: { niveis: [{ height: 720, bitrate: 2_400_000 }, { height: 480, bitrate: 1_200_000 }] },
  });

  await player.assentar();

  assert.match(player.toastEl.textContent, /1080p indisponível nesta fonte · reproduzindo em 720p/);
  assert.match(player.obter('#chip-servidor').textContent, /^720p/);
  assert.match(player.obter('#chip-servidor').title, /1080p: teto real de 720p/);
});

test('player: nível HLS que insiste em falhar é derrubado sem trocar de servidor', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS, FONTE_720_MP4], servidorInicial: 'f-1080' }),
    hls: {
      niveis: [
        { height: 1080, bitrate: 4_800_000 },
        { height: 720, bitrate: 2_400_000 },
        { height: 480, bitrate: 1_200_000 },
      ],
    },
  });

  await player.assentar();
  const hls = player.instanciasHls[0];
  assert.equal(hls.levels.length, 3);

  for (let i = 0; i < 3; i += 1) {
    hls.emitir(EVENTOS_HLS.ERROR, {
      fatal: false,
      type: TIPOS_ERRO_HLS.NETWORK_ERROR,
      details: 'fragLoadError',
      level: 0,
    });
  }
  await player.assentar();

  assert.deepEqual(hls.niveisRemovidos, [0], 'deve derrubar só o nível 1080p');
  assert.equal(hls.levels.length, 2);
  assert.equal(player.video.src, '', 'continua na mesma fonte');
  assert.match(player.toastEl.textContent, /1080p instável · reduzindo para 720p/);
  assert.equal(player.requisicoes.filter((r) => r.url.endsWith('/falha')).length, 0);
});

test('player: fragmento que carrega zera a contagem de falhas do nível', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS], servidorInicial: 'f-1080' }),
    hls: { niveis: [{ height: 1080, bitrate: 4_800_000 }, { height: 720, bitrate: 2_400_000 }] },
  });

  await player.assentar();
  const hls = player.instanciasHls[0];

  const falha = { fatal: false, type: TIPOS_ERRO_HLS.NETWORK_ERROR, details: 'fragLoadError', level: 0 };
  hls.emitir(EVENTOS_HLS.ERROR, falha);
  hls.emitir(EVENTOS_HLS.ERROR, falha);
  hls.emitir(EVENTOS_HLS.FRAG_LOADED, { frag: { level: 0 } }); // recuperou
  hls.emitir(EVENTOS_HLS.ERROR, falha);
  hls.emitir(EVENTOS_HLS.ERROR, falha);
  await player.assentar();

  assert.deepEqual(hls.niveisRemovidos, [], 'duas falhas seguidas não bastam depois da recuperação');
});

test('player: sem nenhuma fonte utilizável, mostra o erro com as qualidades tentadas', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS, FONTE_720_MP4], servidorInicial: 'f-1080' }),
    hls: { erro: { details: 'manifestLoadError' } },
  });

  await player.assentar();
  // Esgota as duas fontes.
  player.instanciasHls[0].emitir(EVENTOS_HLS.ERROR, { fatal: true, type: TIPOS_ERRO_HLS.NETWORK_ERROR, details: 'manifestLoadError' });
  await player.assentar();
  player.video.error = { code: 4, message: 'HTTP 404' };
  player.video.emitir('error');
  await player.assentar();

  const erro = player.obter('#erro');
  assert.equal(erro.classList.contains('visivel'), true);
  assert.equal(player.obter('#erro-titulo').textContent, 'Não foi possível reproduzir');
  assert.match(player.obter('#erro-texto').textContent, /Nenhuma destas qualidades respondeu: 1080p, 720p/);
  assert.equal(player.requisicoes.filter((r) => r.url.endsWith('/falha')).length, 2);
});

test('player: escolha manual de servidor insiste na fonte marcada como falha', async () => {
  const player = montarPlayer({
    sessao: sessaoCom({ fontes: [FONTE_1080_HLS, FONTE_720_MP4], servidorInicial: 'f-1080' }),
    hls: { erro: { details: 'manifestLoadError' } },
  });

  await player.assentar();
  player.instanciasHls[0].emitir(EVENTOS_HLS.ERROR, { fatal: true, type: TIPOS_ERRO_HLS.NETWORK_ERROR, details: 'manifestLoadError' });
  await player.assentar();
  assert.equal(player.video.src, FONTE_720_MP4.url);

  // O usuário escolhe o 1080p de novo no menu: tenta outra vez, sem pular.
  const botao = { dataset: { acao: 'fonte', valor: '0' }, closest: () => botao };
  player.obter('#menu').emitir('click', { target: botao });
  await player.assentar();

  assert.equal(player.instanciasHls.length, 2, 'deve reabrir o HLS escolhido');
  assert.equal(player.instanciasHls[1].url, FONTE_1080_HLS.url);
});

test('player: sessão chega sem token de mídia e pede a lista no endereço certo', async () => {
  const player = montarPlayer({ sessao: sessaoCom({ fontes: [FONTE_720_MP4] }) });
  await player.assentar();

  assert.equal(player.requisicoes[0].url, `/v1/sessoes/${encodeURIComponent(TOKEN)}`);
  assert.equal(player.video.src, FONTE_720_MP4.url);
});
