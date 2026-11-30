'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kdkl-lib-'));
process.env.EMBED_TTL = '60';

const tokens = require('../src/lib/tokens');
const origens = require('../src/lib/origins');
const playback = require('../src/lib/playback');
const catalog = require('../src/lib/catalog');
const library = require('../src/lib/library');

test('token: cria, valida e detecta adulteração', () => {
  const { token, payload } = tokens.criarToken({ tituloId: '550', origem: 'https://site.com' });
  assert.equal(payload.t, '550');
  assert.match(token, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

  const verificado = tokens.verificarToken(token);
  assert.equal(verificado.ok, true);
  assert.equal(verificado.payload.t, '550');

  const partes = token.split('.');
  const adulterado = `v1.${Buffer.from(JSON.stringify({ t: 'outro', exp: 9_999_999_999 })).toString('base64url')}.${partes[2]}`;
  assert.equal(tokens.verificarToken(adulterado).ok, false);
  assert.equal(tokens.verificarToken(adulterado).codigo, 'token_invalido');
});

test('token: expiração é respeitada', () => {
  const { token } = tokens.criarToken({ tituloId: '550' });
  const futuro = Math.floor(Date.now() / 1000) + 3600;
  const verificado = tokens.verificarToken(token, { agora: futuro });
  assert.equal(verificado.ok, false);
  assert.equal(verificado.codigo, 'token_expirado');
});

test('tokens diferentes para a mesma entrada (nonce)', () => {
  const a = tokens.criarToken({ tituloId: '550' }).token;
  const b = tokens.criarToken({ tituloId: '550' }).token;
  assert.notEqual(a, b);
});

test('origens: normaliza, aceita curinga e recusa caminho', () => {
  assert.equal(origens.normalizar('https://Site.com/'), 'https://site.com');
  assert.equal(origens.normalizar('site.com'), 'https://site.com');
  assert.throws(() => origens.normalizar('https://site.com/player'));
  assert.throws(() => origens.normalizar('ftp://site.com'));

  const registro = origens.adicionar('https://*.exemplo.com', 'Subdomínios');
  assert.equal(registro.origem, 'https://*.exemplo.com');
  assert.equal(origens.permitida('https://app.exemplo.com'), true);
  assert.equal(origens.permitida('https://exemplo.com'), true);
  assert.equal(origens.permitida('http://app.exemplo.com'), false);
  assert.equal(origens.permitida('https://outro.com'), false);

  assert.equal(origens.remover('https://*.exemplo.com'), true);
  assert.equal(origens.permitida('https://app.exemplo.com'), false);
});

test('origem: permite o próprio host (demo) e bloqueia sem allowlist', () => {
  assert.equal(origens.permitida('http://localhost:3000', 'http://localhost:3000'), true);
  assert.equal(origens.permitida('https://terceiro.com', 'http://localhost:3000'), false);
});

test('playback: ordena por qualidade, depois áudio, depois legenda', () => {
  const fontes = [
    { id: 'a', qualidade: 480, audio: 'legendado', legendas: [] },
    { id: 'b', qualidade: 1080, audio: 'dublado', legendas: [{ idioma: 'pt-BR' }] },
    { id: 'c', qualidade: 1080, audio: 'legendado', legendas: [] },
    { id: 'd', qualidade: 1080, audio: 'dublado', legendas: [] },
  ];

  const ordenadas = playback.ordenarFontes(fontes, { qualidade: [1080, 720, 480], audio: ['dublado', 'legendado'], legendas: 'pt-BR' });
  assert.deepEqual(ordenadas.map((f) => f.id), ['b', 'd', 'c', 'a']);

  const invertidas = playback.ordenarFontes(fontes, { qualidade: [480, 1080], audio: ['legendado', 'dublado'], legendas: 'en' });
  assert.equal(invertidas[0].qualidade, 480);
});

test('playback: servidores saem neutros e ranqueados', () => {
  const titulo = catalog.buscarPorId('550');
  const lista = playback.servidores(titulo.fontes, { qualidade: [1080, 720], audio: ['original'] });
  assert.equal(lista.length, titulo.fontes.length);
  assert.equal(lista[0].recomendado, true);
  assert.equal(lista[0].nome, 'Servidor Principal');
  assert.ok(lista.every((s) => !s.url));
});

test('catálogo: busca com acentos e ordenação', () => {
  const resultado = catalog.listar({ consulta: 'luta' });
  assert.ok(resultado.itens.length >= 1);
  assert.equal(resultado.itens[0].id, '550');

  const semAcento = catalog.listar({ consulta: 'ficcao' });
  assert.ok(semAcento.itens.some((item) => item.id === '66732'));

  const series = catalog.listar({ tipo: 'serie' });
  assert.equal(series.itens.length, 1);
  assert.equal(series.itens[0].id, '66732');

  const paginado = catalog.listar({ limite: 1, pagina: 2 });
  assert.equal(paginado.itens.length, 1);
  assert.equal(paginado.paginacao.pagina, 2);
});

test('catálogo: identificação de temporada e episódio', () => {
  const serie = catalog.buscarPorId('66732');
  const t1 = catalog.temporada(serie, 1);
  assert.equal(catalog.idTemporada(serie, t1), '66732-t1');
  assert.equal(catalog.idEpisodio(serie, t1, t1.episodios[0]), '66732-t1e1');

  const ficha = catalog.fichaEpisodio(serie, t1, t1.episodios[1]);
  assert.equal(ficha.id, '66732-t1e2');
  assert.equal(ficha.url, '/v1/titulos/66732/temporadas/1/episodios/2');
  assert.equal(ficha.urlTocar, '/v1/tocar/66732?temporada=1&episodio=2');

  const achado = catalog.buscarEpisodioPorId('66732-t1e2');
  assert.equal(achado.titulo.id, '66732');
  assert.equal(achado.episodio.numero, 2);
  assert.equal(catalog.buscarEpisodioPorId('99999-t9e9'), null);

  // tmdbId vindo do catálogo tem prioridade sobre o derivado
  const ep = { ...t1.episodios[0], tmdbId: 1209669 };
  assert.equal(catalog.idEpisodio(serie, t1, ep), '66732-t1e1');
  const comIdProprio = { ...ep, episodioId: '1209669' };
  assert.equal(catalog.idEpisodio(serie, t1, comIdProprio), '1209669');
  assert.equal(catalog.buscarEpisodioPorId('1209669'), null); // não está no catálogo real
});

test('catálogo: classifica a mídia entre própria e demonstração', () => {
  const titulo = catalog.buscarPorId('550');
  assert.equal(catalog.midiaDe(titulo), 'demonstracao');
  assert.equal(catalog.resumo(titulo).midia, 'demonstracao');

  const propria = {
    ...titulo,
    fontes: [{ id: 'a', url: 'https://cdn.seusite.com/filmes/550/master.m3u8' }],
  };
  assert.equal(catalog.midiaDe(propria), 'propria');

  const mista = {
    ...titulo,
    fontes: [
      { id: 'a', url: 'https://cdn.seusite.com/filmes/550/master.m3u8' },
      { id: 'b', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
    ],
  };
  assert.equal(catalog.midiaDe(mista), 'mista');

  assert.equal(catalog.midiaDe({ ...titulo, fontes: [] }), 'indisponivel');
  assert.equal(catalog.midiaDe({ ...titulo, fontes: [{ id: 'x', url: ' ' }] }), 'propria');
});

test('catálogo: episódios e próximo episódio', () => {
  const serie = catalog.buscarPorId('66732');
  const ep = catalog.episodio(serie, 1, 2);
  assert.equal(ep.titulo, 'Chapter Two: The Weirdo on Maple Street');

  const proximo = catalog.proximoEpisodio(serie, 1, 8);
  assert.equal(proximo.temporada, 2);
  assert.equal(proximo.episodio.numero, 1);

  const mesmoTemporada = catalog.proximoEpisodio(serie, 1, 1);
  assert.equal(mesmoTemporada.temporada, 1);
  assert.equal(mesmoTemporada.episodio.numero, 2);

  assert.equal(catalog.proximoEpisodio(serie, 2, 9), null);
});

test('biblioteca: progresso calcula percentual e conclusão', () => {
  const registro = library.salvarProgresso('teste:1', { tituloId: '550', posicao: 500, duracao: 1000 });
  assert.equal(registro.percentual, 50);
  assert.equal(registro.concluido, false);

  const final = library.salvarProgresso('teste:1', { tituloId: '550', posicao: 950, duracao: 1000 });
  assert.equal(final.concluido, true);

  const continuar = library.continuar('teste:1');
  assert.equal(continuar.length, 0);
});

test('biblioteca: preferências validadas e isoladas por credencial', () => {
  const salvas = library.salvarPreferencias('teste:a', { qualidade: [720, 1080], audio: ['legendado'], legendas: 'en' });
  assert.deepEqual(salvas.qualidade, [720, 1080]);
  assert.equal(library.obterPreferencias('teste:b').legendas, 'pt-BR');
  assert.throws(() => library.salvarPreferencias('teste:a', { qualidade: [9999] }));
  assert.throws(() => library.salvarPreferencias('teste:a', { velocidade: 4 }));
  assert.deepEqual(library.redefinirPreferencias('teste:a').qualidade, [1080, 720, 480]);
});

test('biblioteca: favoritos alternam e removem', () => {
  const criado = library.adicionarFavorito('teste:c', '550');
  assert.equal(criado.tituloId, '550');
  assert.equal(library.favoritos('teste:c').length, 1);

  const removido = library.alternarFavorito('teste:c', '550');
  assert.equal(removido.favorito, false);
  assert.equal(library.favoritos('teste:c').length, 0);
});
