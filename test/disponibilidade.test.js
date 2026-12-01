'use strict';

/**
 * Verificação de disponibilidade e rebaixamento de qualidade.
 *
 * Um CDN de mentira reproduz o cenário real que motivou isto: o título anuncia
 * 1080p, o manifesto existe, mas a variante 1080p está fora do ar — enquanto a
 * 720p responde. A API tem que perceber e recomendar 720p; o player tem que
 * trocar sozinho quando descobre isso só na hora de carregar.
 */

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kdkl-disp-'));
process.env.EMBED_TTL = '120';
process.env.DISPONIBILIDADE_TIMEOUT = '1200';
process.env.DISPONIBILIDADE_ORCAMENTO = '8000';

const disponibilidade = require('../src/lib/disponibilidade');
const playback = require('../src/lib/playback');
const catalog = require('../src/lib/catalog');
const config = require('../src/config');
const { criarApp } = require('../src/app');

// ------------------------------------------------------------------ CDN falso
const MESTRE_COM_1080_QUEBRADO = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=4800000,RESOLUTION=1920x1080,NAME="1080p"',
  '1080.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720,NAME="720p"',
  '720.m3u8',
  '',
].join('\n');

const MESTRE_SO_720 = ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720', '720.m3u8', ''].join('\n');

const MESTRE_TUDO_QUEBRADO = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=4800000,RESOLUTION=1920x1080',
  '1080.m3u8',
  '#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720',
  'inexistente.m3u8',
  '',
].join('\n');

const MIDIA_720 = ['#EXTM3U', '#EXT-X-TARGETDURATION:6', '#EXTINF:6.0,', 'seg.ts', '#EXT-X-ENDLIST', ''].join('\n');

function responderArquivo(req, res, total = 2048) {
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(total), 'Accept-Ranges': 'bytes' });
    res.end();
    return;
  }
  if (req.headers.range) {
    res.writeHead(206, {
      'Content-Type': 'video/mp4',
      'Content-Range': `bytes 0-1023/${total}`,
      'Content-Length': '1024',
    });
    res.end(Buffer.alloc(1024));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(total) });
  res.end(Buffer.alloc(total));
}

function criarCdn() {
  const rotas = {
    '/mestre.m3u8': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
      res.end(MESTRE_COM_1080_QUEBRADO);
    },
    '/teto720.m3u8': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
      res.end(MESTRE_SO_720);
    },
    '/tudoquebrado.m3u8': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
      res.end(MESTRE_TUDO_QUEBRADO);
    },
    '/1080.m3u8': (req, res) => res.writeHead(404).end('variante removida'),
    '/inexistente.m3u8': (req, res) => res.writeHead(404).end('não existe'),
    '/720.m3u8': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl' });
      res.end(MIDIA_720);
    },
    '/seg.ts': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Content-Length': '32' });
      res.end(Buffer.alloc(32));
    },
    '/ok.mp4': responderArquivo,
    '/fora.mp4': (req, res) => res.writeHead(404).end('fora do ar'),
    '/protegido.mp4': (req, res) => res.writeHead(403).end('hotlink bloqueado'),
    '/html.m3u8': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body>erro do proxy</body></html>');
    },
    '/lento.mp4': () => {
      /* nunca responde: força o estouro do tempo limite */
    },
  };

  return http.createServer((req, res) => {
    const caminho = req.url.split('?')[0];
    const rota = rotas[caminho];
    if (!rota) {
      res.writeHead(404).end();
      return;
    }
    rota(req, res);
  });
}

let cdn;
let cdnBase;
let servidor;
let base;
let titulo;
let fontesOriginais;

test.before(async () => {
  cdn = criarCdn();
  cdn.listen(0, '127.0.0.1');
  await once(cdn, 'listening');
  cdnBase = `http://127.0.0.1:${cdn.address().port}`;

  servidor = criarApp().listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  base = `http://127.0.0.1:${servidor.address().port}`;

  // Aponta o título de demonstração para o CDN falso.
  titulo = catalog.buscarPorId('550');
  fontesOriginais = titulo.fontes;
  titulo.fontes = [
    {
      id: '550-1080',
      rotulo: 'Principal',
      qualidade: 1080,
      audio: 'dublado',
      tipo: 'hls',
      url: `${cdnBase}/mestre.m3u8`,
      legendas: [{ idioma: 'pt-BR', rotulo: 'Português (BR)', url: '/assets/legendas/demo-ptbr.vtt' }],
    },
    {
      id: '550-1080-morto',
      rotulo: 'Cópia antiga',
      qualidade: 1080,
      audio: 'dublado',
      tipo: 'mp4',
      url: `${cdnBase}/fora.mp4`,
      legendas: [],
    },
    {
      id: '550-720',
      rotulo: 'Reserva',
      qualidade: 720,
      audio: 'dublado',
      tipo: 'mp4',
      url: `${cdnBase}/ok.mp4`,
      legendas: [],
    },
  ];
});

test.after(async () => {
  titulo.fontes = fontesOriginais;
  cdn?.closeAllConnections?.();
  await new Promise((resolver) => cdn?.close(resolver));
  await new Promise((resolver) => servidor?.close(resolver));
});

const fonte = (id, qualidade, url, extra = {}) => ({
  id,
  rotulo: id,
  qualidade,
  audio: 'dublado',
  tipo: /\.m3u8/.test(url) ? 'hls' : 'mp4',
  url,
  legendas: [],
  ...extra,
});

async function verificar(fontes, opcoes) {
  const resultados = await disponibilidade.verificarFontes(fontes, opcoes);
  return disponibilidade.anotarFontes(fontes, resultados);
}

// --------------------------------------------------------------------- unidade

test('manifesto HLS: separa variantes, resoluções e segmentos', () => {
  const mestre = disponibilidade.analisarManifesto(MESTRE_COM_1080_QUEBRADO, `${cdnBase}/mestre.m3u8`);
  assert.equal(mestre.valido, true);
  assert.equal(mestre.mestre, true);
  assert.deepEqual(
    mestre.variantes.map((v) => v.altura),
    [1080, 720],
  );
  assert.equal(mestre.variantes[0].url, `${cdnBase}/1080.m3u8`);
  assert.equal(mestre.variantes[1].bitrate, 2400000);

  const midia = disponibilidade.analisarManifesto(MIDIA_720, `${cdnBase}/720.m3u8`);
  assert.equal(midia.mestre, false);
  assert.deepEqual(midia.segmentos, [`${cdnBase}/seg.ts`]);

  assert.equal(disponibilidade.analisarManifesto('<html>erro</html>', cdnBase).valido, false);
});

test('HLS: variante 1080p fora do ar rebaixa a fonte para 720p', async () => {
  const resultado = await disponibilidade.sondarFonte(fonte('a', 1080, `${cdnBase}/mestre.m3u8`));
  assert.equal(resultado.estado, 'disponivel');
  assert.equal(resultado.motivo, 'variante_indisponivel');
  assert.equal(resultado.alturaMaxima, 1080);
  assert.equal(resultado.qualidadeVerificada, 720);
  assert.match(resultado.observacao, /1080p não respondeu/);
});

test('HLS: manifesto com teto menor que o anunciado já sai rebaixado', async () => {
  const resultado = await disponibilidade.sondarFonte(fonte('b', 1080, `${cdnBase}/teto720.m3u8`));
  assert.equal(resultado.estado, 'disponivel');
  assert.equal(resultado.motivo, 'teto_menor');
  assert.equal(resultado.qualidadeVerificada, 720);
  assert.equal(resultado.alturaMaxima, 720);
});

test('HLS: nenhuma variante responde → fonte indisponível', async () => {
  const resultado = await disponibilidade.sondarFonte(fonte('c', 1080, `${cdnBase}/tudoquebrado.m3u8`));
  assert.equal(resultado.estado, 'indisponivel');
  assert.equal(resultado.motivo, 'variante_indisponivel');
});

test('HLS: resposta que não é manifesto é recusada', async () => {
  const resultado = await disponibilidade.sondarFonte(fonte('d', 1080, `${cdnBase}/html.m3u8`));
  assert.equal(resultado.estado, 'indisponivel');
  assert.equal(resultado.motivo, 'manifesto_invalido');
});

test('arquivo direto: 404 condena, HEAD/206 libera', async () => {
  const morto = await disponibilidade.sondarFonte(fonte('e', 1080, `${cdnBase}/fora.mp4`));
  assert.equal(morto.estado, 'indisponivel');
  assert.equal(morto.motivo, 'http_404');
  assert.equal(morto.statusHttp, 404);

  const vivo = await disponibilidade.sondarFonte(fonte('f', 720, `${cdnBase}/ok.mp4`));
  assert.equal(vivo.estado, 'disponivel');
  assert.equal(vivo.motivo, 'ok');
  assert.equal(vivo.tamanhoBytes, 2048);
});

test('sondagem inconclusiva não condena a fonte (403, rede fora, tempo esgotado)', async () => {
  const protegido = await disponibilidade.sondarFonte(fonte('g', 1080, `${cdnBase}/protegido.mp4`));
  assert.equal(protegido.estado, 'desconhecida');
  assert.equal(protegido.motivo, 'http_403_protegido');

  const semRede = await disponibilidade.sondarFonte(fonte('h', 1080, 'http://127.0.0.1:9/nada.mp4'));
  assert.equal(semRede.estado, 'desconhecida');
  assert.equal(semRede.motivo, 'rede_inacessivel');

  const lento = await disponibilidade.sondarFonte(fonte('i', 1080, `${cdnBase}/lento.mp4`));
  assert.equal(lento.estado, 'desconhecida');
  assert.equal(lento.motivo, 'tempo_excedido');

  // Estado "desconhecida" continua contando como disponível.
  const anotadas = disponibilidade.anotarFontes(
    [fonte('g', 1080, `${cdnBase}/protegido.mp4`)],
    new Map([[`${cdnBase}/protegido.mp4`, protegido]]),
  );
  assert.equal(anotadas[0].disponivel, true);
});

test('verificação em lote: cache, ordem e fontes repetidas', async () => {
  const fontes = [
    fonte('a', 1080, `${cdnBase}/mestre.m3u8`),
    fonte('b', 1080, `${cdnBase}/fora.mp4`),
    fonte('c', 720, `${cdnBase}/ok.mp4`),
  ];

  const primeira = await verificar(fontes);
  assert.deepEqual(
    primeira.map((f) => f.disponivel),
    [true, false, true],
  );
  assert.equal(primeira[0].qualidadeVerificada, 720);
  assert.equal(primeira[0].rebaixada, true);

  const segunda = await verificar(fontes);
  assert.equal(segunda[1].verificacao.deCache, true);

  const desligada = await verificar(fontes, { ativo: false });
  assert.ok(desligada.every((f) => f.verificacao.estado === 'desconhecida'));
  assert.equal(desligada[1].disponivel, true);

  // Fontes indisponíveis vão para o fim; as demais mantêm a ordem de preferência.
  const ordenadas = disponibilidade.ordenarPorDisponibilidade(primeira);
  assert.deepEqual(
    ordenadas.map((f) => f.id),
    ['a', 'c', 'b'],
  );
});

test('ordenação da reprodução usa a qualidade verificada e a disponibilidade', async () => {
  const anotadas = await verificar(titulo.fontes);
  const preferencias = { qualidade: [1080, 720, 480], audio: ['dublado'], legendas: 'pt-BR' };
  const ordenadas = playback.ordenarFontes(anotadas, preferencias);

  // O 1080p morto sai da frente; o HLS rebaixado (com legenda) lidera em 720p.
  assert.equal(ordenadas[0].id, '550-1080');
  assert.equal(ordenadas[0].qualidadeVerificada, 720);
  assert.equal(ordenadas[ordenadas.length - 1].id, '550-1080-morto');

  const resumo = disponibilidade.resumir(ordenadas);
  assert.equal(resumo.qualidadeAnunciada, 1080);
  assert.equal(resumo.qualidadeRecomendada, 720);
  assert.equal(resumo.rebaixamento, true);
  assert.equal(resumo.indisponiveis, 1);
  assert.match(resumo.aviso, /1080p indisponível/);
  assert.match(resumo.aviso, /720p/);
});

test('relato do player marca a fonte como indisponível por tempo limitado', async () => {
  const url = `${cdnBase}/ok.mp4`;
  disponibilidade.esquecer(url);

  const antes = await verificar([fonte('x', 720, url)]);
  assert.equal(antes[0].disponivel, true);

  const marcado = disponibilidade.marcarIndisponivel(url, 'falha_no_player');
  assert.equal(marcado.estado, 'indisponivel');

  const depois = await verificar([fonte('x', 720, url)]);
  assert.equal(depois[0].disponivel, false);
  assert.equal(depois[0].verificacao.motivo, 'falha_no_player');
  assert.equal(depois[0].verificacao.deCache, true);

  disponibilidade.esquecer(url);
  const liberada = await verificar([fonte('x', 720, url)]);
  assert.equal(liberada[0].disponivel, true);
});

// ------------------------------------------------------------------ integração

async function emitirEmbed() {
  const resposta = await fetch(`${base}/v1/tocar/550?origem=${encodeURIComponent(base)}`);
  return { resposta, dados: await resposta.json() };
}

test('tocar: recomenda 720p quando o 1080p não responde', async () => {
  const { resposta, dados } = await emitirEmbed();
  assert.equal(resposta.status, 200);

  const servidores = dados.reproducao.servidores;
  assert.deepEqual(
    servidores.map((s) => s.id),
    ['550-1080', '550-720', '550-1080-morto'],
  );

  const lider = servidores[0];
  assert.equal(lider.recomendado, true);
  assert.equal(lider.qualidade, 1080);
  assert.equal(lider.qualidadeVerificada, 720);
  assert.equal(lider.rebaixado, true);
  assert.equal(lider.verificacao.estado, 'disponivel');
  assert.equal(lider.verificacao.motivo, 'variante_indisponivel');

  const morto = servidores[2];
  assert.equal(morto.disponivel, false);
  assert.equal(morto.verificacao.motivo, 'http_404');

  assert.equal(dados.reproducao.qualidade.qualidadeRecomendada, 720);
  assert.equal(dados.reproducao.qualidade.rebaixamento, true);
  assert.match(dados.reproducao.qualidade.aviso, /1080p/);

  // Nenhuma URL de mídia pode vazar na resposta pública.
  const texto = JSON.stringify(dados);
  assert.ok(!texto.includes('.m3u8'), 'não deve haver playlist');
  assert.ok(!texto.includes('.mp4'), 'não deve haver arquivo de mídia');
  assert.ok(!texto.includes(cdnBase), 'não deve haver endereço do CDN');
});

test('tocar: ?verificar=0 pula a sondagem e mantém a ordem declarada', async () => {
  const resposta = await fetch(`${base}/v1/tocar/550?origem=${encodeURIComponent(base)}&verificar=0`);
  const dados = await resposta.json();
  assert.equal(resposta.status, 200);
  assert.equal(dados.reproducao.servidores[0].id, '550-1080');
  assert.equal(dados.reproducao.servidores[0].qualidadeVerificada, 1080);
  assert.equal(dados.reproducao.qualidade.rebaixamento, false);
  assert.ok(dados.reproducao.servidores.every((s) => s.disponivel === true));
});

test('sessão do player: fontes em ordem de uso e servidor inicial utilizável', async () => {
  const { dados } = await emitirEmbed();
  const sessao = await fetch(`${base}/v1/sessoes/${dados.sessao.token}`, {
    headers: { 'Sec-Fetch-Dest': 'iframe', Referer: `${base}/doc` },
  });
  assert.equal(sessao.status, 200);
  const corpo = await sessao.json();

  assert.deepEqual(
    corpo.fontes.map((f) => f.id),
    ['550-1080', '550-720', '550-1080-morto'],
  );
  assert.equal(corpo.fontes[0].url, `${cdnBase}/mestre.m3u8`);
  assert.equal(corpo.fontes[0].qualidadeVerificada, 720);
  assert.equal(corpo.fontes[0].rebaixada, true);
  assert.equal(corpo.fontes[2].disponivel, false);
  assert.equal(corpo.qualidade.qualidadeRecomendada, 720);
  assert.notEqual(corpo.sessao.servidorInicial, '550-1080-morto');
});

test('falha relatada pelo player derruba o servidor e devolve a nova recomendação', async () => {
  const { dados } = await emitirEmbed();
  const token = dados.sessao.token;

  const resposta = await fetch(`${base}/v1/sessoes/${token}/falha`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${base}/embed/${token}` },
    body: JSON.stringify({ servidor: '550-1080', motivo: 'manifesto fora do ar', qualidade: 1080 }),
  });
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();

  assert.equal(corpo.registrado, true);
  assert.equal(corpo.qualidadeAnterior, 1080);
  assert.equal(corpo.recomendado, '550-720');
  assert.equal(corpo.qualidade.qualidadeRecomendada, 720);
  assert.equal(corpo.validoPorSegundos, config.disponibilidade.cacheFalhaSegundos);

  // Daqui em diante o player já abre no 720p, sem tentar o 1080p.
  const sessao = await fetch(`${base}/v1/sessoes/${token}`, {
    headers: { 'Sec-Fetch-Dest': 'iframe', Referer: `${base}/doc` },
  });
  const corpo2 = await sessao.json();
  assert.equal(corpo2.sessao.servidorInicial, '550-720');
  assert.equal(corpo2.fontes[0].id, '550-720');
  assert.equal(corpo2.fontes.find((f) => f.id === '550-1080').disponivel, false);

  disponibilidade.esquecer(`${cdnBase}/mestre.m3u8`);
});

test('falha relatada: validação de sessão e de servidor', async () => {
  const semToken = await fetch(`${base}/v1/sessoes/v1.abc.def/falha`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${base}/doc` },
    body: JSON.stringify({ servidor: '550-720' }),
  });
  assert.equal(semToken.status, 403);

  const { dados } = await emitirEmbed();
  const semServidor = await fetch(`${base}/v1/sessoes/${dados.sessao.token}/falha`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${base}/doc` },
    body: JSON.stringify({}),
  });
  assert.equal(semServidor.status, 400);

  const estranho = await fetch(`${base}/v1/sessoes/${dados.sessao.token}/falha`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${base}/doc` },
    body: JSON.stringify({ servidor: 'nao-pertence-aqui' }),
  });
  assert.equal(estranho.status, 404);
});
