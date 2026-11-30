'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kdkl-api-'));
process.env.EMBED_TTL = '120';

const { criarApp } = require('../src/app');
const config = require('../src/config');

let servidor;
let base;

test.before(async () => {
  servidor = criarApp().listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  base = `http://127.0.0.1:${servidor.address().port}`;
});

test.after(() => servidor?.close());

const json = async (resposta) => ({ status: resposta.status, corpo: await resposta.json() });

async function criarEmbed(tituloId = '550') {
  const resposta = await fetch(`${base}/v1/tocar/${tituloId}?origem=${encodeURIComponent(base)}`);
  return { resposta, dados: await resposta.json() };
}

test('meta: identifica a instância e a base pública', async () => {
  const { status, corpo } = await json(await fetch(`${base}/v1/meta`));
  assert.equal(status, 200);
  assert.equal(corpo.marca, config.marca);
  assert.equal(corpo.base, base);
  assert.equal(corpo.embed.iframeObrigatorio, true);
  assert.ok(corpo.totais.titulos >= 2);
  assert.equal(corpo.totais.titulos, 2);
});

test('catálogo e busca respondem com paginação', async () => {
  const lista = await json(await fetch(`${base}/v1/catalogo?limite=2`));
  assert.equal(lista.status, 200);
  assert.equal(lista.corpo.itens.length, 2);
  assert.equal(lista.corpo.paginacao.pagina, 1);

  const serie = await json(await fetch(`${base}/v1/catalogo?tipo=serie`));
  assert.equal(serie.corpo.itens[0].id, '66732');

  const busca = await json(await fetch(`${base}/v1/busca?q=550`));
  assert.equal(busca.status, 200);
  assert.equal(busca.corpo.itens[0].id, '550');

  const curta = await json(await fetch(`${base}/v1/busca?q=a`));
  assert.equal(curta.status, 400);
});

test('temporadas e episódios têm identificação própria', async () => {
  const temporadas = await json(await fetch(`${base}/v1/titulos/66732/temporadas`));
  assert.equal(temporadas.status, 200);
  assert.equal(temporadas.corpo.totalTemporadas, 2);
  assert.equal(temporadas.corpo.totalEpisodios, 17);
  assert.deepEqual(temporadas.corpo.itens.map((t) => t.id), ['66732-t1', '66732-t2']);
  assert.equal(temporadas.corpo.itens[0].totalEpisodios, 8);

  const temporada = await json(await fetch(`${base}/v1/titulos/66732/temporadas/2`));
  assert.equal(temporada.status, 200);
  assert.equal(temporada.corpo.temporada.id, '66732-t2');
  assert.equal(temporada.corpo.temporada.episodios[0].id, '66732-t2e1');

  const episodio = await json(await fetch(`${base}/v1/titulos/66732/temporadas/2/episodios/3`));
  assert.equal(episodio.status, 200);
  assert.equal(episodio.corpo.episodio.id, '66732-t2e3');
  assert.equal(episodio.corpo.episodio.urlTocar, '/v1/tocar/66732?temporada=2&episodio=3');

  const porId = await json(await fetch(`${base}/v1/episodios/66732-t2e3`));
  assert.equal(porId.status, 200);
  assert.equal(porId.corpo.episodio.numero, 3);
  assert.equal(porId.corpo.serie.tmdbId, 66732);

  const filme = await fetch(`${base}/v1/titulos/550/temporadas`);
  assert.equal(filme.status, 400);

  const detalhe = await json(await fetch(`${base}/v1/titulos/550`));
  assert.equal(detalhe.corpo.midia, 'demonstracao');
});

test('título inexistente retorna 404 padronizado', async () => {
  const resposta = await fetch(`${base}/v1/titulos/nao-existe`);
  assert.equal(resposta.status, 404);
  const corpo = await resposta.json();
  assert.equal(corpo.erro.codigo, 'nao_encontrado');
});

test('ETag: segunda leitura devolve 304 sem corpo', async () => {
  const primeira = await fetch(`${base}/v1/catalogo`);
  const etag = primeira.headers.get('etag');
  assert.ok(etag);
  assert.match(primeira.headers.get('cache-control'), /s-maxage/);

  const segunda = await fetch(`${base}/v1/catalogo`, { headers: { 'If-None-Match': etag } });
  assert.equal(segunda.status, 304);
  assert.equal((await segunda.text()).length, 0);
});

test('tocar: devolve embed e nunca expõe URL de mídia', async () => {
  const { resposta, dados } = await criarEmbed();
  assert.equal(resposta.status, 200);
  assert.match(dados.sessao.embed, /\/embed\/v1\./);
  assert.ok(dados.sessao.iframe.includes('allowfullscreen'));
  assert.ok(dados.reproducao.servidores.length >= 1);
  assert.equal(dados.reproducao.servidores[0].recomendado, true);

  const texto = JSON.stringify(dados);
  assert.ok(!texto.includes('commondatastorage'), 'não deve haver URL do CDN');
  assert.ok(!texto.includes('.m3u8'), 'não deve haver playlist');
  assert.ok(!texto.includes('.mp4'), 'não deve haver arquivo de mídia');
});

test('tocar: série redireciona para o primeiro episódio', async () => {
  const resposta = await fetch(`${base}/v1/tocar/66732`, { redirect: 'manual' });
  assert.equal(resposta.status, 302);
  assert.match(resposta.headers.get('location'), /temporada=1&episodio=1/);
});

test('tocar: origem não autorizada retorna 403', async () => {
  const resposta = await fetch(`${base}/v1/tocar/550?origem=${encodeURIComponent('https://invasor.example')}`);
  assert.equal(resposta.status, 403);
  const corpo = await resposta.json();
  assert.equal(corpo.erro.codigo, 'proibido');
});

test('embed: bloqueado fora de iframe e liberado dentro', async () => {
  const { dados } = await criarEmbed();
  const caminho = dados.sessao.embed.replace(base, '');

  const direto = await fetch(`${base}${caminho}`, {
    headers: { 'Sec-Fetch-Dest': 'document', Referer: `${base}/doc` },
  });
  assert.equal(direto.status, 403);
  const html = await direto.text();
  assert.match(html, /iframe/i);

  const embutido = await fetch(`${base}${caminho}`, {
    headers: { 'Sec-Fetch-Dest': 'iframe', Referer: `${base}/doc` },
  });
  assert.equal(embutido.status, 200);
  const csp = embutido.headers.get('content-security-policy');
  assert.match(csp, /frame-ancestors/);
  assert.match(await embutido.text(), /player/i);
});

test('embed: token adulterado é recusado', async () => {
  const { dados } = await criarEmbed();
  const token = dados.sessao.token;
  const invalido = token.slice(0, -3) + 'abc';
  const resposta = await fetch(`${base}/embed/${invalido}`, {
    headers: { 'Sec-Fetch-Dest': 'iframe', Referer: `${base}/doc` },
  });
  assert.equal(resposta.status, 403);
});

test('sessão do player: exige iframe e entrega fontes com URL', async () => {
  const { dados } = await criarEmbed();

  const semIframe = await fetch(`${base}/v1/sessoes/${dados.sessao.token}`, {
    headers: { 'Sec-Fetch-Dest': 'document', Referer: `${base}/doc` },
  });
  assert.equal(semIframe.status, 403);

  const ok = await fetch(`${base}/v1/sessoes/${dados.sessao.token}`, {
    headers: { 'Sec-Fetch-Dest': 'iframe', Referer: `${base}/doc` },
  });
  assert.equal(ok.status, 200);
  const sessao = await ok.json();
  assert.ok(sessao.fontes.length >= 1);
  if (sessao.episodio) assert.match(sessao.episodio.id, /^\d+-t\d+e\d+$/);
  assert.match(sessao.fontes[0].url, /^https:\/\//);
  assert.equal(sessao.titulo.id, '550');
});

test('sessão do player: falha fechado sem contexto de navegação', async () => {
  const { dados } = await criarEmbed();

  // curl / bibliotecas HTTP: sem Sec-Fetch-* → bloqueado.
  const semCabecalhos = await fetch(`${base}/v1/sessoes/${dados.sessao.token}`, {
    headers: { Referer: `${base}/doc` },
  });
  assert.equal(semCabecalhos.status, 403);

  // fetch feito por outro site → bloqueado.
  const outroSite = await fetch(`${base}/v1/sessoes/${dados.sessao.token}`, {
    headers: {
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Site': 'cross-site',
      Referer: `${base}/doc`,
    },
  });
  assert.equal(outroSite.status, 403);

  // fetch do próprio player (mesma origem do iframe) → liberado.
  const doPlayer = await fetch(`${base}/v1/sessoes/${dados.sessao.token}`, {
    headers: {
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Site': 'same-origin',
      Referer: `${base}/embed/${dados.sessao.token}`,
    },
  });
  assert.equal(doPlayer.status, 200);
  const sessao = await doPlayer.json();
  assert.ok(sessao.fontes.length >= 1);
});

test('player: todas as referências locais de assets respondem 200', async () => {
  const { dados } = await criarEmbed();
  const caminho = dados.sessao.embed.replace(base, '');

  const pagina = await fetch(`${base}${caminho}`, {
    headers: { 'Sec-Fetch-Dest': 'iframe', Referer: `${base}/doc` },
  });
  assert.equal(pagina.status, 200);
  const html = await pagina.text();

  const referencias = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(referencias.length >= 3, 'o player deve referenciar css, js e hls.js');

  for (const referencia of new Set(referencias)) {
    const resposta = await fetch(`${base}${referencia.split('?')[0]}`);
    assert.equal(resposta.status, 200, `asset ausente: ${referencia}`);
  }
});

test('entrada serverless responde com e sem o prefixo /api', async () => {
  const http = require('node:http');
  const handler = require('../api/index');

  const servidor = http.createServer(handler);
  await new Promise((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  const { port } = servidor.address();

  try {
    const raiz = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(raiz.status, 200);

    const documento = await fetch(`http://127.0.0.1:${port}/api/doc`);
    assert.equal(documento.status, 200);

    const meta = await fetch(`http://127.0.0.1:${port}/api/v1/meta`);
    assert.equal(meta.status, 200);
    const corpo = await meta.json();
    assert.equal(corpo.marca, config.marca);

    const comArquivo = await fetch(`http://127.0.0.1:${port}/api/index.js/v1/meta`);
    assert.equal(comArquivo.status, 200);
  } finally {
    await new Promise((resolver) => servidor.close(resolver));
  }
});

test('progresso e favorito via token, com retomada em /v1/continuar', async () => {
  const cabecalhos = {
    'Content-Type': 'application/json',
    Referer: `${base}/doc`,
  };
  const { dados } = await criarEmbed('550');

  const progresso = await fetch(`${base}/v1/sessoes/${dados.sessao.token}/progresso`, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({ posicao: 120, duracao: 139 }),
  });
  assert.equal(progresso.status, 200);
  const { progresso: registro } = await progresso.json();
  assert.equal(registro.tituloId, '550');
  assert.ok(registro.percentual > 10);

  const favorito = await fetch(`${base}/v1/sessoes/${dados.sessao.token}/favorito`, {
    method: 'POST',
    headers: cabecalhos,
  });
  assert.equal(favorito.status, 200);
  assert.equal((await favorito.json()).favorito, true);

  const continuar = await json(await fetch(`${base}/v1/continuar`));
  assert.ok(continuar.corpo.itens.some((item) => item.tituloId === '550'));

  const favoritos = await json(await fetch(`${base}/v1/favoritos`));
  assert.ok(favoritos.corpo.itens.some((item) => item.tituloId === '550'));
});

test('biblioteca: preferências rejeitam valores inválidos', async () => {
  const ruim = await fetch(`${base}/v1/preferencias`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qualidade: [123] }),
  });
  assert.equal(ruim.status, 400);

  const bom = await fetch(`${base}/v1/preferencias`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qualidade: [720], audio: ['original'], legendas: 'pt-BR' }),
  });
  assert.equal(bom.status, 200);
  const { preferencias } = await bom.json();
  assert.deepEqual(preferencias.qualidade, [720]);
});

test('progresso pela API exige temporada em séries', async () => {
  const resposta = await fetch(`${base}/v1/progresso`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tituloId: '66732', posicao: 10, duracao: 100 }),
  });
  assert.equal(resposta.status, 400);
});

test('admin: exige token e gerencia origens', async () => {
  const semToken = await fetch(`${base}/v1/admin/origens`);
  assert.equal(semToken.status, 401);

  const cabecalhos = { 'X-Admin-Token': config.tokenAdmin, 'Content-Type': 'application/json' };
  const criado = await fetch(`${base}/v1/admin/origens`, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify({ origem: 'https://parceiro.example', rotulo: 'Parceiro' }),
  });
  assert.equal(criado.status, 201);

  const lista = await json(await fetch(`${base}/v1/admin/origens`, { headers: cabecalhos }));
  assert.ok(lista.corpo.itens.some((item) => item.origem === 'https://parceiro.example'));

  const porOrigem = await fetch(`${base}/v1/tocar/550?origem=${encodeURIComponent('https://parceiro.example')}`);
  assert.equal(porOrigem.status, 200);

  const removido = await fetch(`${base}/v1/admin/origens?origem=${encodeURIComponent('https://parceiro.example')}`, {
    method: 'DELETE',
    headers: cabecalhos,
  });
  assert.equal(removido.status, 200);
});

test('sistema: saúde, estatísticas e OpenAPI', async () => {
  const saude = await json(await fetch(`${base}/v1/saude`));
  assert.equal(saude.corpo.status, 'ok');
  assert.equal(saude.corpo.verificacoes.iframeObrigatorio, true);

  const estatisticas = await json(await fetch(`${base}/v1/estatisticas`));
  assert.ok(estatisticas.corpo.catalogo.titulos >= 2);
  assert.equal(estatisticas.corpo.catalogo.midia.demonstracao, 2);
  assert.equal(estatisticas.corpo.catalogo.midia.propria, 0);

  const openapi = await json(await fetch(`${base}/openapi.json`));
  assert.equal(openapi.corpo.openapi, '3.1.0');
  const operacoes = Object.values(openapi.corpo.paths).reduce((total, item) => total + Object.keys(item).length, 0);
  assert.ok(operacoes >= 28, `esperava 28 operações, veio ${operacoes}`);
  assert.ok(openapi.corpo.paths['/v1/tocar/{id}'].get);
  assert.ok(openapi.corpo.paths['/v1/favoritos'].get);
  assert.ok(openapi.corpo.paths['/v1/favoritos'].post);

  const indice = await json(await fetch(`${base}/v1/meta/endpoints`));
  assert.ok(indice.corpo.endpoints.length >= 25);
  // A documentação deve listar apenas rotas desta API.
  assert.ok(indice.corpo.endpoints.every((ep) => ep.rota.startsWith('/v1') || ep.rota === '/openapi.json'));
});

test('limites: cabeçalhos RateLimit presentes', async () => {
  const resposta = await fetch(`${base}/v1/meta`);
  assert.ok(resposta.headers.get('ratelimit-limit'));
  assert.ok(resposta.headers.get('ratelimit-remaining'));
});

test('páginas do site respondem e não são embutíveis', async () => {
  for (const caminho of ['/', '/doc', '/status', '/demo']) {
    const resposta = await fetch(`${base}${caminho}`);
    assert.equal(resposta.status, 200, caminho);
    assert.equal(resposta.headers.get('x-frame-options'), 'DENY');
    assert.match(resposta.headers.get('content-type'), /text\/html/);
  }

  const inexistente = await fetch(`${base}/rota-que-nao-existe`);
  assert.equal(inexistente.status, 404);
  assert.match(await inexistente.text(), /404/);
});

test('JSON inválido retorna 400 com código estável', async () => {
  const resposta = await fetch(`${base}/v1/preferencias`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: '{ isso não é json',
  });
  assert.equal(resposta.status, 400);
  const corpo = await resposta.json();
  assert.equal(corpo.erro.codigo, 'json_invalido');
});
