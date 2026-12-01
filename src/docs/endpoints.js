'use strict';

/**
 * Registro único de endpoints.
 *
 * Daqui saem três coisas: a página /doc, o JSON /v1/meta/endpoints e a
 * especificação /openapi.json. Ao adicionar uma rota, registre-a aqui — a
 * documentação passa a listá-la automaticamente, sem duplicação.
 */

const atualizadoEm = '2026-11-30';

const categorias = [
  {
    id: 'inicio',
    nome: 'Primeiros passos',
    icone: 'sparkles',
    descricao: 'Visão geral, autenticação, limites e o fluxo completo de reprodução.',
  },
  {
    id: 'catalogo',
    nome: 'Catálogo',
    icone: 'grid',
    descricao: 'Navegação, busca, fichas e metadados — sem expor endereços de mídia.',
  },
  {
    id: 'reproducao',
    nome: 'Reprodução',
    icone: 'play',
    descricao: 'Emissão de embeds assinados e a API consumida pelo player.',
  },
  {
    id: 'biblioteca',
    nome: 'Biblioteca',
    icone: 'bookmark',
    descricao: 'Favoritos, progresso, histórico e preferências por credencial.',
  },
  {
    id: 'sistema',
    nome: 'Sistema',
    icone: 'activity',
    descricao: 'Saúde, estatísticas e especificação OpenAPI.',
  },
  {
    id: 'admin',
    nome: 'Administração',
    icone: 'shield',
    descricao: 'Origens autorizadas a embutir o player.',
  },
];

/** Gera os três exemplos de código a partir de uma única definição. */
function gerarExemplos({ metodo = 'GET', caminho, query, corpo, headers = {} }) {
  const url = `${'{{BASE}}'}${caminho}${query ? `?${new URLSearchParams(query).toString()}` : ''}`;
  const headersFinal = { ...headers };

  const partesCurl = [`curl -sS -X ${metodo} '${url}'`];
  for (const [chave, valor] of Object.entries(headersFinal)) partesCurl.push(`  -H '${chave}: ${valor}'`);
  if (corpo) partesCurl.push(`  -H 'Content-Type: application/json'`, `  -d '${JSON.stringify(corpo)}'`);

  const initJs = { method: metodo, headers: { ...headersFinal } };
  if (corpo) {
    initJs.headers['Content-Type'] = 'application/json';
    initJs.body = 'JSON.stringify(corpo)';
  }
  const js = [
    `const resposta = await fetch('${url}', {`,
    ...Object.entries(initJs).map(([k, v], i, arr) => {
      if (k === 'headers') {
        const linhas = Object.entries(v).map(([hk, hv]) => `    '${hk}': '${hv}',`);
        return [`  ${k}: {`, ...linhas, '  },'].join('\n');
      }
      const bruto = k === 'body' ? v : JSON.stringify(v);
      return `  ${k}: ${bruto}${i < arr.length - 1 ? ',' : ''}`;
    }),
    '});',
    '',
    'const dados = await resposta.json();',
    'console.log(dados);',
  ].join('\n');

  const pyHeaders = Object.entries(headersFinal)
    .map(([k, v]) => `    "${k}": "${v}",`)
    .join('\n');
  const py = [
    'import json, urllib.request',
    '',
    `req = urllib.request.Request(`,
    `    "${url}",`,
    `    method="${metodo}",`,
    `    headers={`,
    ...(pyHeaders ? [pyHeaders] : []),
    ...(corpo ? ['        "Content-Type": "application/json",'] : []),
    '    },',
    ...(corpo ? [`    data=json.dumps(${JSON.stringify(corpo)}).encode(),`] : []),
    ')',
    '',
    'with urllib.request.urlopen(req) as resposta:',
    '    print(json.dumps(json.load(resposta), indent=2, ensure_ascii=False))',
  ].join('\n');

  return {
    curl: partesCurl.join(' \\\n'),
    js,
    python: py,
  };
}

function ep(def) {
  const exemplos = def.exemplos ?? gerarExemplos(def.exemplo ?? {});
  return {
    ...def,
    exemplos,
  };
}

const lista = [
  // ------------------------------------------------------------- catálogo
  ep({
    id: 'catalogo',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/catalogo',
    titulo: 'Listar o catálogo',
    resumo: 'Página inicial, listas filtradas e vitrines ordenadas.',
    escopos: ['read'],
    parametros: [
      { nome: 'tipo', tipo: 'string', descricao: 'Filtra por tipo de conteúdo.', valores: ['filme', 'serie'] },
      { nome: 'genero', tipo: 'string', descricao: 'Gênero exato (veja /v1/generos).' },
      { nome: 'ano', tipo: 'integer', descricao: 'Ano de lançamento exato.' },
      { nome: 'destaque', tipo: 'boolean', descricao: 'Somente títulos marcados como destaque.' },
      { nome: 'ordenar', tipo: 'string', descricao: 'Ordenação da lista.', valores: ['relevancia', 'titulo', 'ano', 'ano-desc', 'nota'], padrao: 'relevancia' },
      { nome: 'pagina', tipo: 'integer', descricao: 'Página a partir de 1.', padrao: 1 },
      { nome: 'limite', tipo: 'integer', descricao: 'Itens por página (máximo 60).', padrao: 20 },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/catalogo', query: { tipo: 'filme', ordenar: 'nota', limite: 12 }, headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Lista paginada com resumo de cada título.',
        exemplo: {
          itens: [
            {
              id: '550',
              tmdbId: 550,
              tipo: 'filme',
              titulo: 'Clube da Luta',
              ano: 1999,
              generos: ['Drama', 'Suspense'],
              duracao: 139,
              nota: 8.4,
              cartaz: '/assets/art/550-poster.svg',
              url: '/v1/titulos/550',
            },
          ],
          paginacao: { pagina: 1, limite: 12, total: 2, paginas: 1, proxima: null, anterior: null },
          meta: { nome: 'Catálogo de demonstração' },
        },
      },
      { status: 400, descricao: 'Tipo inválido.' },
    ],
    notas: [
      'Cada item sai com id, tmdbId e url — o id é o TMDB id do título.',
      'Respostas são cacheadas em CDN por 60 s e revalidadas por ETag.',
    ],
  }),

  ep({
    id: 'busca',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/busca',
    titulo: 'Buscar títulos',
    resumo: 'Busca textual com pontuação por relevância, tolerante a acentos.',
    escopos: ['read'],
    parametros: [
      { nome: 'q', tipo: 'string', obrigatorio: true, descricao: 'Termo com pelo menos 2 caracteres.' },
      { nome: 'tipo', tipo: 'string', descricao: 'Restringe a filmes ou séries.', valores: ['filme', 'serie'] },
      { nome: 'genero', tipo: 'string', descricao: 'Restringe por gênero.' },
      { nome: 'pagina', tipo: 'integer', descricao: 'Página a partir de 1.', padrao: 1 },
      { nome: 'limite', tipo: 'integer', descricao: 'Itens por página (máximo 60).', padrao: 20 },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/busca', query: { q: 'dragao', limite: 5 }, headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Resultados ordenados por relevância, cada um com a nota obtida.',
        exemplo: {
          consulta: 'luta',
          itens: [
            { id: '550', titulo: 'Clube da Luta', ano: 1999, relevancia: 12.4, url: '/v1/titulos/550' },
          ],
          paginacao: { pagina: 1, limite: 5, total: 1, paginas: 1, proxima: null, anterior: null },
        },
      },
    ],
    notas: [
      'Também aceita o TMDB id: /v1/busca?q=550 devolve o título com essa identificação.',
      'A pontuação considera título, título original, gêneros, direção, estúdio e sinopse.',
      'Consultas com menos de 2 caracteres retornam 400 — evita varredura do catálogo inteiro.',
    ],
  }),

  ep({
    id: 'titulo',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/titulos/{id}',
    titulo: 'Detalhes de um título',
    resumo: 'Ficha completa, com temporadas e episódios quando for série.',
    escopos: ['read'],
    parametros: [
      { nome: 'id', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'TMDB id do título (ex.: 550 = filme, 66732 = série).' },
      { nome: 'temporada', tipo: 'integer', descricao: 'Seleciona um episódio específico da ficha.' },
      { nome: 'episodio', tipo: 'integer', descricao: 'Usado junto com temporada.' },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/titulos/550', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Ficha do título.',
        exemplo: {
          id: '550',
          tmdbId: 550,
          tipo: 'filme',
          titulo: 'Clube da Luta',
          tituloOriginal: 'Fight Club',
          ano: 1999,
          duracao: 139,
          sinopse: 'Um funcionário insone e um vendedor de sabonetes criam um clube de luta que foge do controle.',
          generos: ['Drama', 'Suspense'],
          estudio: '20th Century Fox',
          direcao: 'David Fincher',
          classificacao: '16',
          nota: 8.4,
          cartaz: '/assets/art/550-poster.svg',
          fundo: '/assets/art/550-fundo.svg',
          avisoMidia: 'Metadados do TMDB · mídia de demonstração (Creative Commons)',
          midia: 'demonstracao',
          temporadas: [],
        },
      },
      { status: 404, descricao: 'Título inexistente.' },
    ],
    notas: [
      '`midia` classifica as fontes: propria, demonstracao, mista ou indisponivel.',
      'Ao trocar as fontes de demonstração pelas suas, `midia` vira "propria" e o selo DEMO sai do player.',
    ],
  }),

  ep({
    id: 'relacionados',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/titulos/{id}/relacionados',
    titulo: 'Títulos relacionados',
    resumo: 'Sugestões por gênero em comum e proximidade de nota.',
    escopos: ['read'],
    parametros: [
      { nome: 'id', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Identificador do título.' },
      { nome: 'limite', tipo: 'integer', descricao: 'Quantidade de sugestões (1 a 20).', padrao: 6 },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/titulos/550/relacionados', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Lista de títulos relacionados.', exemplo: { itens: [{ id: '66732', titulo: 'Stranger Things', ano: 2016 }] } }],
  }),

  ep({
    id: 'temporadas',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/titulos/{id}/temporadas',
    titulo: 'Temporadas da série',
    resumo: 'Lista as temporadas, cada uma com a identificação dela.',
    escopos: ['read'],
    parametros: [
      { nome: 'id', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'TMDB id da série (ex.: 66732).' },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/titulos/66732/temporadas', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Temporadas com id, numeração e contagem de episódios.',
        exemplo: {
          serie: { id: '66732', tmdbId: 66732, tipo: 'serie', titulo: 'Stranger Things', ano: 2016 },
          totalTemporadas: 2,
          totalEpisodios: 17,
          itens: [
            { id: '66732-t1', numero: 1, tmdbId: null, totalEpisodios: 8, url: '/v1/titulos/66732/temporadas/1' },
            { id: '66732-t2', numero: 2, tmdbId: null, totalEpisodios: 9, url: '/v1/titulos/66732/temporadas/2' },
          ],
        },
      },
      { status: 400, descricao: 'O título não é uma série.' },
      { status: 404, descricao: 'Título inexistente.' },
    ],
    notas: [
      'A identificação da temporada é derivada do TMDB id da série + numeração: 66732-t1.',
      'Se o seu catálogo trouxer temporadaId (ou tmdbId na temporada), ele é usado no lugar do id derivado.',
    ],
  }),

  ep({
    id: 'temporada',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/titulos/{id}/temporadas/{temporada}',
    titulo: 'Uma temporada',
    resumo: 'Dados da temporada e a lista de episódios, cada episódio com a identificação dele.',
    escopos: ['read'],
    parametros: [
      { nome: 'id', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'TMDB id da série.' },
      { nome: 'temporada', tipo: 'integer', local: 'path', obrigatorio: true, descricao: 'Número da temporada.' },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/titulos/66732/temporadas/1', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Temporada com os episódios.',
        exemplo: {
          serie: { id: '66732', tmdbId: 66732, tipo: 'serie', titulo: 'Stranger Things', ano: 2016 },
          temporada: {
            id: '66732-t1',
            numero: 1,
            tmdbId: null,
            totalEpisodios: 8,
            titulo: 'Temporada 1',
            url: '/v1/titulos/66732/temporadas/1',
            episodios: [
              {
                id: '66732-t1e1',
                temporada: 1,
                numero: 1,
                tmdbId: null,
                titulo: 'Chapter One: The Vanishing of Will Byers',
                sinopse: 'Na noite de 6 de novembro de 1983, um menino some no caminho de casa.',
                duracao: 47,
                cartaz: '/assets/art/66732-poster.svg',
                url: '/v1/titulos/66732/temporadas/1/episodios/1',
                urlTocar: '/v1/tocar/66732?temporada=1&episodio=1',
              },
            ],
          },
        },
      },
      { status: 400, descricao: 'O título não é uma série.' },
      { status: 404, descricao: 'Série ou temporada inexistente.' },
    ],
    notas: ['O id do episódio segue o mesmo esquema: 66732-t1e1 (série-temporada-episódio).'],
  }),

  ep({
    id: 'episodio',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/titulos/{id}/temporadas/{temporada}/episodios/{episodio}',
    titulo: 'Um episódio',
    resumo: 'Ficha do episódio com a identificação e o atalho para gerar o embed.',
    escopos: ['read'],
    parametros: [
      { nome: 'id', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'TMDB id da série.' },
      { nome: 'temporada', tipo: 'integer', local: 'path', obrigatorio: true, descricao: 'Número da temporada.' },
      { nome: 'episodio', tipo: 'integer', local: 'path', obrigatorio: true, descricao: 'Número do episódio.' },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/titulos/66732/temporadas/1/episodios/1', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Episódio com url da ficha e urlTocar para o embed.',
        exemplo: {
          serie: { id: '66732', tmdbId: 66732, tipo: 'serie', titulo: 'Stranger Things', ano: 2016 },
          episodio: {
            id: '66732-t1e1',
            temporada: 1,
            numero: 1,
            tmdbId: null,
            titulo: 'Chapter One: The Vanishing of Will Byers',
            sinopse: 'Na noite de 6 de novembro de 1983, um menino some no caminho de casa.',
            duracao: 47,
            cartaz: '/assets/art/66732-poster.svg',
            url: '/v1/titulos/66732/temporadas/1/episodios/1',
            urlTocar: '/v1/tocar/66732?temporada=1&episodio=1',
          },
        },
      },
      { status: 400, descricao: 'O título não é uma série.' },
      { status: 404, descricao: 'Série, temporada ou episódio inexistente.' },
    ],
  }),

  ep({
    id: 'episodio-por-id',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/episodios/{episodioId}',
    titulo: 'Episódio pela identificação',
    resumo: 'Resolve a ficha a partir do id do episódio, sem precisar da série e da numeração.',
    escopos: ['read'],
    parametros: [
      {
        nome: 'episodioId',
        tipo: 'string',
        local: 'path',
        obrigatorio: true,
        descricao: 'Identificação do episódio (ex.: 66732-t1e1 ou o tmdbId do episódio, quando informado no catálogo).',
      },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/episodios/66732-t1e1', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Mesma ficha de /v1/titulos/{id}/temporadas/{temporada}/episodios/{episodio}.',
        exemplo: {
          serie: { id: '66732', tmdbId: 66732, tipo: 'serie', titulo: 'Stranger Things', ano: 2016 },
          episodio: {
            id: '66732-t1e1',
            temporada: 1,
            numero: 1,
            tmdbId: null,
            titulo: 'Chapter One: The Vanishing of Will Byers',
            url: '/v1/titulos/66732/temporadas/1/episodios/1',
            urlTocar: '/v1/tocar/66732?temporada=1&episodio=1',
          },
        },
      },
      { status: 404, descricao: 'Episódio não encontrado.' },
    ],
  }),

  ep({
    id: 'generos',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/generos',
    titulo: 'Listar gêneros',
    resumo: 'Todos os gêneros com a quantidade de títulos de cada um.',
    escopos: ['read'],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/generos', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Gêneros ordenados por quantidade.', exemplo: { itens: [{ nome: 'Drama', quantidade: 2 }, { nome: 'Ficção científica', quantidade: 1 }] } }],
  }),

  ep({
    id: 'destaques',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/destaques',
    titulo: 'Destaques da semana',
    resumo: 'Seleção editorial para a vitrine principal do seu site.',
    escopos: ['read'],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/destaques', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Títulos marcados como destaque.', exemplo: { itens: [{ id: '550', titulo: 'Clube da Luta', ano: 1999, nota: 8.4 }] } }],
  }),

  ep({
    id: 'meta',
    categoria: 'catalogo',
    metodo: 'GET',
    rota: '/v1/meta',
    titulo: 'Metadados da API',
    resumo: 'Versão, totais do catálogo, regras de embed e caminhos de documentação.',
    escopos: [],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/meta' },
    respostas: [
      {
        status: 200,
        descricao: 'Informações de identificação e capacidades.',
        exemplo: {
          marca: 'KDKL API',
          versao: '1.0.0',
          base: '{{BASE}}',
          totais: { titulos: 2, filmes: 1, series: 1, generos: 4 },
          embed: { iframeObrigatorio: true, ttlSegundos: 1800, caminho: '/embed/{token}' },
          autenticacao: { modoAberto: true, cabecalho: 'X-API-Key', escopos: ['read', 'play', 'library', 'admin'] },
        },
      },
    ],
    notas: ['Útil para descobrir dinamicamente se a instância exige chave de API.'],
  }),

  // ------------------------------------------------------------ reprodução
  ep({
    id: 'tocar',
    categoria: 'reproducao',
    metodo: 'GET',
    rota: '/v1/tocar/{id}',
    titulo: 'Gerar embed de reprodução',
    resumo: 'Cria uma sessão assinada e devolve o iframe pronto para incorporar.',
    escopos: ['play'],
    parametros: [
      { nome: 'id', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Identificador do título.' },
      { nome: 'temporada', tipo: 'integer', descricao: 'Obrigatório para séries.' },
      { nome: 'episodio', tipo: 'integer', descricao: 'Obrigatório para séries.' },
      { nome: 'qualidade', tipo: 'integer', descricao: 'Sugere a qualidade inicial (a escolha final segue suas preferências).', valores: [2160, 1440, 1080, 720, 480] },
      { nome: 'servidor', tipo: 'string', descricao: 'Força um servidor específico pelo id retornado em reproducao.servidores.' },
      { nome: 'verificar', tipo: 'boolean', descricao: 'Sonda as fontes antes de recomendar. Com 0, devolve a ordem declarada no catálogo.', padrao: 1 },
      { nome: 'origem', tipo: 'string', descricao: 'Origem que vai embutir o player. Obrigatória quando a chamada não é feita pelo navegador.' },
    ],
    exemplo: {
      metodo: 'GET',
      caminho: '/v1/tocar/550',
      query: { origem: 'https://seusite.com' },
      headers: { 'X-API-Key': '{{CHAVE}}' },
    },
    respostas: [
      {
        status: 200,
        descricao: 'Pacote com o embed assinado. Nenhuma URL de mídia é exposta.',
        exemplo: {
          sessao: {
            token: 'v1.eyJ0IjoiNTUwIi…​.8sJk2',
            embed: '{{BASE}}/embed/v1.eyJ0IjoiNTUwIi…​.8sJk2',
            expiraEm: '2026-11-30T18:30:00.000Z',
            ttl: 1800,
            iframe: '<iframe src="{{BASE}}/embed/v1.…" width="1280" height="720" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>',
            proporcao: '16 / 9',
          },
          titulo: { id: '550', tmdbId: 550, titulo: 'Clube da Luta', ano: 1999 },
          episodio: null,
          reproducao: {
            servidores: [
              {
                id: '550-hls',
                nome: 'Servidor Principal',
                qualidade: 1080,
                qualidadeVerificada: 720,
                audio: 'original',
                tipo: 'hls',
                recomendado: true,
                disponivel: true,
                rebaixado: true,
                verificacao: {
                  estado: 'disponivel',
                  motivo: 'variante_indisponivel',
                  observacao: '1080p não respondeu (http_404); teto disponível: 720p.',
                  alturaMaxima: 1080,
                  latenciaMs: 212,
                },
              },
              { id: '550-mp4', nome: 'Servidor 1', qualidade: 720, qualidadeVerificada: 720, audio: 'original', tipo: 'mp4', recomendado: false, disponivel: true, rebaixado: false, verificacao: { estado: 'disponivel', motivo: 'ok', observacao: null, alturaMaxima: null, latenciaMs: 88 } },
            ],
            recomendado: '550-hls',
            legendas: [{ idioma: 'en', rotulo: 'English' }],
            duracao: 139,
            qualidade: {
              total: 2,
              disponiveis: 2,
              indisponiveis: 0,
              desconhecidas: 0,
              rebaixadas: 1,
              qualidadeAnunciada: 1080,
              qualidadeRecomendada: 720,
              qualidadeAlternativa: 720,
              rebaixamento: true,
              aviso: '1080p não confirmada para este conteúdo · reprodução em 720p.',
            },
            proximoEpisodio: null,
          },
          regras: { iframeObrigatorio: true, mensagem: 'Reproduza apenas dentro do iframe retornado em sessao.iframe.' },
        },
      },
      { status: 403, descricao: 'Origem não cadastrada na lista de permissão.' },
      { status: 404, descricao: 'Título, temporada ou episódio inexistente.' },
      { status: 429, descricao: 'Limite de emissões de embed excedido.' },
    ],
    notas: [
      'O embed expira em 30 minutos (configurável em EMBED_TTL). Gere um novo a cada carregamento de página.',
      'O token carrega a sua credencial, então progresso e favoritos continuam funcionando dentro do player.',
      'O endereço de mídia nunca chega à página que embute: só o player, na origem da API, recebe as URLs.',
      'Cada servidor sai verificado: `disponivel` diz se a fonte respondeu, `qualidadeVerificada` é a qualidade que ela realmente entrega e `reproducao.qualidade.aviso` explica o rebaixamento quando o 1080p não carrega.',
      'A verificação roda no servidor com tempo limite e cache (VERIFICAR_DISPONIBILIDADE). Quando ela não consegue concluir, o estado fica `desconhecida` e o player decide no navegador.',
    ],
  }),

  ep({
    id: 'sessao',
    categoria: 'reproducao',
    metodo: 'GET',
    rota: '/v1/sessoes/{token}',
    titulo: 'Dados da sessão do player',
    resumo: 'Consumido pelo player: fontes reais, legendas, progresso e favorito.',
    escopos: [],
    parametros: [
      { nome: 'token', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Token do embed devolvido por /v1/tocar.' },
      { nome: 'verificar', tipo: 'boolean', descricao: 'Repete a sondagem das fontes antes de entregar a lista.', padrao: 1 },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/sessoes/{token}' },
    respostas: [
      {
        status: 200,
        descricao: 'Sessão válida com as fontes já ordenadas por disponibilidade e preferência.',
        exemplo: {
          sessao: { expiraEm: '2026-11-30T18:30:00.000Z', servidorInicial: '550-mp4' },
          titulo: { id: '550', tmdbId: 550, titulo: 'Clube da Luta', ano: 1999 },
          episodio: null,
          fontes: [
            {
              id: '550-mp4',
              qualidade: 720,
              qualidadeVerificada: 720,
              audio: 'original',
              tipo: 'mp4',
              url: 'https://exemplo-de-cdn/video.mp4',
              disponivel: true,
              rebaixada: false,
              verificacao: { estado: 'disponivel', motivo: 'ok', observacao: null, alturaMaxima: null, latenciaMs: 88 },
              legendas: [{ idioma: 'en', rotulo: 'English', url: '{{BASE}}/assets/legendas/demo-en.vtt' }],
            },
          ],
          qualidade: { total: 1, disponiveis: 1, indisponiveis: 0, rebaixadas: 0, qualidadeAnunciada: 720, qualidadeRecomendada: 720, rebaixamento: false, aviso: null },
          preferencias: { qualidade: [1080, 720, 480], audio: ['dublado', 'nacional', 'legendado', 'original'], legendas: 'pt-BR', autoplay: true, velocidade: 1 },
          progresso: { posicao: 64, duracao: 139, percentual: 46, concluido: false },
          favorito: false,
          proximoEpisodio: null,
        },
      },
      { status: 403, descricao: 'Player fora de iframe, origem não autorizada ou sem referenciador.' },
      { status: 410, descricao: 'Token expirado.' },
    ],
    notas: [
      'Endpoint interno do player. Não deve ser chamado por aplicações externas.',
      'Se o documento não estiver dentro de um iframe, a resposta é 403 e nenhuma mídia é entregue.',
      'As fontes vêm na ordem de uso: as indisponíveis ficam por último e `sessao.servidorInicial` aponta para a primeira que responde.',
    ],
  }),

  ep({
    id: 'sessao-progresso',
    categoria: 'reproducao',
    metodo: 'POST',
    rota: '/v1/sessoes/{token}/progresso',
    titulo: 'Salvar progresso pelo player',
    resumo: 'Grava a posição atual usando o próprio token assinado, sem expor credenciais.',
    escopos: [],
    parametros: [
      { nome: 'token', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Token do embed.' },
    ],
    corpo: [
      { nome: 'posicao', tipo: 'number', obrigatorio: true, descricao: 'Posição atual em segundos.' },
      { nome: 'duracao', tipo: 'number', descricao: 'Duração total em segundos.' },
      { nome: 'concluido', tipo: 'boolean', descricao: 'Marca o título como concluído.' },
    ],
    exemplo: { metodo: 'POST', caminho: '/v1/sessoes/{token}/progresso', corpo: { posicao: 214.6, duracao: 139 } },
    respostas: [
      {
        status: 200,
        descricao: 'Progresso salvo.',
        exemplo: { progresso: { tituloId: '550', posicao: 214.6, duracao: 139, percentual: 24.2, concluido: false } },
      },
    ],
  }),

  ep({
    id: 'sessao-favorito',
    categoria: 'reproducao',
    metodo: 'POST',
    rota: '/v1/sessoes/{token}/favorito',
    titulo: 'Alternar favorito pelo player',
    resumo: 'Adiciona ou remove o título da lista usando o token da sessão.',
    escopos: [],
    parametros: [
      { nome: 'token', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Token do embed.' },
    ],
    exemplo: { metodo: 'POST', caminho: '/v1/sessoes/{token}/favorito' },
    respostas: [{ status: 200, descricao: 'Estado atual do favorito.', exemplo: { favorito: true, tituloId: '550' } }],
  }),

  ep({
    id: 'sessao-falha',
    categoria: 'reproducao',
    metodo: 'POST',
    rota: '/v1/sessoes/{token}/falha',
    titulo: 'Relatar fonte que não carregou',
    resumo: 'O player avisa que uma qualidade falhou; a API rebaixa a recomendação.',
    escopos: [],
    parametros: [
      { nome: 'token', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Token do embed.' },
    ],
    corpo: [
      { nome: 'servidor', tipo: 'string', obrigatorio: true, descricao: 'Id da fonte que falhou (fontes[].id da sessão).' },
      { nome: 'motivo', tipo: 'string', descricao: 'Motivo curto da falha (ex.: "manifesto fora do ar", "tempo_excedido").' },
      { nome: 'qualidade', tipo: 'integer', descricao: 'Qualidade que estava em reprodução quando falhou.' },
    ],
    exemplo: {
      metodo: 'POST',
      caminho: '/v1/sessoes/{token}/falha',
      corpo: { servidor: '550-hls', motivo: 'manifesto fora do ar', qualidade: 1080 },
    },
    respostas: [
      {
        status: 200,
        descricao: 'Fonte marcada como indisponível e nova recomendação calculada.',
        exemplo: {
          registrado: true,
          servidor: '550-hls',
          motivo: 'manifesto fora do ar',
          qualidadeAnterior: 1080,
          recomendado: '550-mp4',
          qualidade: { qualidadeAnunciada: 1080, qualidadeRecomendada: 720, rebaixamento: true, aviso: '1080p indisponível para este conteúdo · reprodução em 720p.' },
          validoPorSegundos: 90,
        },
      },
      { status: 400, descricao: 'Campo "servidor" ausente.' },
      { status: 403, descricao: 'Token inválido.' },
      { status: 404, descricao: 'A fonte não pertence a esta sessão.' },
    ],
    notas: [
      'Fecha o ciclo da verificação: quem falha primeiro poupa os espectadores seguintes, que já abrem no degrau disponível (720p quando o 1080p não carrega).',
      'A marcação vale por DISPONIBILIDADE_CACHE_FALHA segundos (padrão 90) e depois a fonte é sondada de novo.',
    ],
  }),

  // ------------------------------------------------------------ biblioteca
  ep({
    id: 'favoritos-listar',
    categoria: 'biblioteca',
    metodo: 'GET',
    rota: '/v1/favoritos',
    titulo: 'Listar favoritos',
    resumo: 'Minha lista do consumidor identificado pela chave (ou X-Sessao).',
    escopos: ['library'],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/favoritos', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Favoritos do mais recente ao mais antigo.',
        exemplo: {
          total: 1,
          itens: [{ tituloId: '550', titulo: 'Clube da Luta', tipo: 'filme', ano: 1999, cartaz: '/assets/art/550-poster.svg', criadoEm: '2026-11-30T12:00:00.000Z' }],
        },
      },
    ],
  }),

  ep({
    id: 'favoritos-adicionar',
    categoria: 'biblioteca',
    metodo: 'POST',
    rota: '/v1/favoritos',
    titulo: 'Adicionar favorito',
    resumo: 'Inclui um título na lista. Repetir a chamada não duplica o registro.',
    escopos: ['library'],
    parametros: [],
    corpo: [{ nome: 'tituloId', tipo: 'string', obrigatorio: true, descricao: 'Identificador do título.' }],
    exemplo: { metodo: 'POST', caminho: '/v1/favoritos', corpo: { tituloId: '550' }, headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      { status: 201, descricao: 'Favorito criado.', exemplo: { favorito: true, item: { tituloId: '550', criadoEm: '2026-11-30T12:00:00.000Z' } } },
      { status: 404, descricao: 'Título inexistente.' },
    ],
  }),

  ep({
    id: 'favoritos-remover',
    categoria: 'biblioteca',
    metodo: 'DELETE',
    rota: '/v1/favoritos/{tituloId}',
    titulo: 'Remover favorito',
    resumo: 'Remove um título da lista. A operação é idempotente na prática, mas retorna 404 se nada existir.',
    escopos: ['library'],
    parametros: [{ nome: 'tituloId', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Identificador do título.' }],
    exemplo: { metodo: 'DELETE', caminho: '/v1/favoritos/550', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Favorito removido.', exemplo: { favorito: false, tituloId: '550' } }],
  }),

  ep({
    id: 'continuar',
    categoria: 'biblioteca',
    metodo: 'GET',
    rota: '/v1/continuar',
    titulo: 'Continuar assistindo',
    resumo: 'Títulos com progresso em aberto, prontos para retomar.',
    escopos: ['library'],
    parametros: [{ nome: 'limite', tipo: 'integer', descricao: 'Quantidade de itens (1 a 100).', padrao: 12 }],
    exemplo: { metodo: 'GET', caminho: '/v1/continuar', query: { limite: 10 }, headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Lista retomável com percentual e segundos restantes.',
        exemplo: {
          total: 1,
          itens: [
            {
              tituloId: '550',
              titulo: 'Clube da Luta',
              posicao: 214.6,
              duracao: 139,
              percentual: 24.2,
              restante: 673,
              embed: '/v1/tocar/550',
            },
          ],
        },
      },
    ],
  }),

  ep({
    id: 'historico',
    categoria: 'biblioteca',
    metodo: 'GET',
    rota: '/v1/historico',
    titulo: 'Histórico completo',
    resumo: 'Tudo o que já foi assistido, concluído ou não.',
    escopos: ['library'],
    parametros: [
      { nome: 'limite', tipo: 'integer', descricao: 'Quantidade de itens (1 a 100).', padrao: 20 },
      { nome: 'tipo', tipo: 'string', descricao: 'Filtra por filme ou série.', valores: ['filme', 'serie'] },
    ],
    exemplo: { metodo: 'GET', caminho: '/v1/historico', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Histórico do mais recente ao mais antigo.', exemplo: { total: 2, itens: [{ tituloId: '550', percentual: 100, concluido: true }] } }],
  }),

  ep({
    id: 'progresso',
    categoria: 'biblioteca',
    metodo: 'POST',
    rota: '/v1/progresso',
    titulo: 'Salvar progresso',
    resumo: 'Grava a posição de reprodução pela sua própria integração (fora do player).',
    escopos: ['library'],
    parametros: [],
    corpo: [
      { nome: 'tituloId', tipo: 'string', obrigatorio: true, descricao: 'Identificador do título.' },
      { nome: 'temporada', tipo: 'integer', descricao: 'Obrigatório para séries.' },
      { nome: 'episodio', tipo: 'integer', descricao: 'Obrigatório para séries.' },
      { nome: 'posicao', tipo: 'number', obrigatorio: true, descricao: 'Posição em segundos.' },
      { nome: 'duracao', tipo: 'number', descricao: 'Duração total em segundos.' },
      { nome: 'concluido', tipo: 'boolean', descricao: 'Força o estado concluído.' },
    ],
    exemplo: {
      metodo: 'POST',
      caminho: '/v1/progresso',
      corpo: { tituloId: '66732', temporada: 1, episodio: 2, posicao: 300, duracao: 139 },
      headers: { 'X-API-Key': '{{CHAVE}}' },
    },
    respostas: [
      {
        status: 200,
        descricao: 'Progresso gravado, com percentual calculado.',
        exemplo: { progresso: { tituloId: '66732', temporada: 1, episodio: 2, posicao: 300, percentual: 33.8, concluido: false } },
      },
      { status: 400, descricao: 'Campos obrigatórios ausentes ou inválidos.' },
    ],
    notas: ['Acima de 92% o título é marcado como concluído automaticamente.'],
  }),

  ep({
    id: 'progresso-remover',
    categoria: 'biblioteca',
    metodo: 'DELETE',
    rota: '/v1/historico/{tituloId}',
    titulo: 'Remover do histórico',
    resumo: 'Apaga o progresso de um título, tirando-o de "continuar assistindo".',
    escopos: ['library'],
    parametros: [{ nome: 'tituloId', tipo: 'string', local: 'path', obrigatorio: true, descricao: 'Identificador do título.' }],
    exemplo: { metodo: 'DELETE', caminho: '/v1/historico/550', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Progresso removido.', exemplo: { removido: true, tituloId: '550' } }],
  }),

  ep({
    id: 'preferencias-obter',
    categoria: 'biblioteca',
    metodo: 'GET',
    rota: '/v1/preferencias',
    titulo: 'Consultar preferências',
    resumo: 'Prioridade de qualidade, áudio, idioma de legenda e comportamento do player.',
    escopos: ['library'],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/preferencias', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Preferências atuais (padrão quando nunca foram salvas).',
        exemplo: {
          preferencias: {
            qualidade: [1080, 720, 480],
            audio: ['dublado', 'nacional', 'legendado', 'original'],
            legendas: 'pt-BR',
            autoplay: true,
            velocidade: 1,
          },
        },
      },
    ],
  }),

  ep({
    id: 'preferencias-salvar',
    categoria: 'biblioteca',
    metodo: 'PUT',
    rota: '/v1/preferencias',
    titulo: 'Salvar preferências',
    resumo: 'Altera a ordem de prioridade usada para ordenar os servidores.',
    escopos: ['library'],
    parametros: [],
    corpo: [
      { nome: 'qualidade', tipo: 'array<integer>', descricao: 'Ordem de preferência.', valores: [2160, 1440, 1080, 720, 480, 360] },
      { nome: 'audio', tipo: 'array<string>', descricao: 'Ordem de preferência de áudio.', valores: ['dublado', 'nacional', 'legendado', 'original'] },
      { nome: 'legendas', tipo: 'string', descricao: 'Idioma preferido, ex.: pt-BR.', padrao: 'pt-BR' },
      { nome: 'autoplay', tipo: 'boolean', descricao: 'Inicia a reprodução automaticamente.', padrao: true },
      { nome: 'velocidade', tipo: 'number', descricao: 'Velocidade inicial (0.5 a 2).', padrao: 1 },
    ],
    exemplo: {
      metodo: 'PUT',
      caminho: '/v1/preferencias',
      corpo: { qualidade: [1080, 720], audio: ['legendado', 'original'], legendas: 'en' },
      headers: { 'X-API-Key': '{{CHAVE}}' },
    },
    respostas: [{ status: 200, descricao: 'Preferências atualizadas.', exemplo: { preferencias: { qualidade: [1080, 720], audio: ['legendado', 'original'], legendas: 'en' } } }],
  }),

  ep({
    id: 'preferencias-redefinir',
    categoria: 'biblioteca',
    metodo: 'POST',
    rota: '/v1/preferencias/redefinir',
    titulo: 'Redefinir preferências',
    resumo: 'Volta aos padrões de fábrica.',
    escopos: ['library'],
    parametros: [],
    exemplo: { metodo: 'POST', caminho: '/v1/preferencias/redefinir', headers: { 'X-API-Key': '{{CHAVE}}' } },
    respostas: [{ status: 200, descricao: 'Preferências restauradas.', exemplo: { preferencias: { qualidade: [1080, 720, 480] } } }],
  }),

  // -------------------------------------------------------------- sistema
  ep({
    id: 'saude',
    categoria: 'sistema',
    metodo: 'GET',
    rota: '/v1/saude',
    titulo: 'Saúde da instância',
    resumo: 'Status, versão, uptime, verificações internas e uso.',
    escopos: [],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/saude' },
    respostas: [
      {
        status: 200,
        descricao: 'Estado atual da API.',
        exemplo: {
          status: 'ok',
          marca: 'KDKL API',
          versao: '1.0.0',
          uptimeSegundos: 3812,
          verificacoes: { armazenamento: 'ok', catalogo: 'ok', origensAutorizadas: 0, modoAberto: true, iframeObrigatorio: true },
          catalogo: { titulos: 5, fontes: 9, generos: 9 },
        },
      },
    ],
  }),

  ep({
    id: 'estatisticas',
    categoria: 'sistema',
    metodo: 'GET',
    rota: '/v1/estatisticas',
    titulo: 'Estatísticas',
    resumo: 'Números do catálogo, da biblioteca e do uso da instância.',
    escopos: [],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/estatisticas' },
    respostas: [{ status: 200, descricao: 'Resumo agregado.', exemplo: { catalogo: { titulos: 5, generos: 9 }, biblioteca: { favoritos: 3, progressos: 7, concluidos: 2 }, plataforma: { embeds: 128, sessoes: 96 } } }],
  }),

  ep({
    id: 'meta-endpoints',
    categoria: 'sistema',
    metodo: 'GET',
    rota: '/v1/meta/endpoints',
    titulo: 'Índice de endpoints',
    resumo: 'A própria documentação em JSON — a mesma fonte usada por /doc.',
    escopos: [],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/meta/endpoints' },
    respostas: [{ status: 200, descricao: 'Categorias e endpoints documentados.', exemplo: { marca: 'KDKL API', versao: '1.0.0', categorias: [{ id: 'catalogo', nome: 'Catálogo' }], endpoints: [] } }],
  }),

  ep({
    id: 'openapi',
    categoria: 'sistema',
    metodo: 'GET',
    rota: '/openapi.json',
    titulo: 'Especificação OpenAPI 3.1',
    resumo: 'Importe no Postman, Insomnia, Bruno ou gere clientes automaticamente.',
    escopos: [],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/openapi.json' },
    respostas: [{ status: 200, descricao: 'Documento OpenAPI com todos os endpoints.', exemplo: { openapi: '3.1.0', info: { title: 'KDKL API', version: '1.0.0' }, paths: {} } }],
  }),

  // ---------------------------------------------------------- administração
  ep({
    id: 'origens-listar',
    categoria: 'admin',
    metodo: 'GET',
    rota: '/v1/admin/origens',
    titulo: 'Listar origens autorizadas',
    resumo: 'Domínios que podem embutir o player. Exige o token administrativo.',
    escopos: ['admin'],
    parametros: [],
    exemplo: { metodo: 'GET', caminho: '/v1/admin/origens', headers: { 'X-Admin-Token': '{{ADMIN}}' } },
    respostas: [
      {
        status: 200,
        descricao: 'Origens cadastradas e a política vigente.',
        exemplo: {
          total: 1,
          itens: [{ origem: 'https://seusite.com', rotulo: 'Site principal', criadoEm: '2026-11-30T12:00:00.000Z' }],
          politica: { qualquerOrigem: false, proprioHostPermitido: true, iframeObrigatorio: true },
        },
      },
      { status: 401, descricao: 'Token administrativo inválido.' },
    ],
    notas: ['O token aparece no log de inicialização do servidor ou em ADMIN_TOKEN.'],
  }),

  ep({
    id: 'origens-adicionar',
    categoria: 'admin',
    metodo: 'POST',
    rota: '/v1/admin/origens',
    titulo: 'Autorizar uma origem',
    resumo: 'Cadastra um domínio (ou curinga de subdomínio) para embutir o player.',
    escopos: ['admin'],
    parametros: [],
    corpo: [
      { nome: 'origem', tipo: 'string', obrigatorio: true, descricao: 'Origem completa ou curinga, ex.: https://*.seusite.com.' },
      { nome: 'rotulo', tipo: 'string', descricao: 'Nome amigável para identificação.' },
    ],
    exemplo: {
      metodo: 'POST',
      caminho: '/v1/admin/origens',
      corpo: { origem: 'https://seusite.com', rotulo: 'Site principal' },
      headers: { 'X-Admin-Token': '{{ADMIN}}' },
    },
    respostas: [
      { status: 201, descricao: 'Origem autorizada.', exemplo: { item: { origem: 'https://seusite.com', rotulo: 'Site principal', jaExistia: false } } },
      { status: 400, descricao: 'Origem malformada (caminho, query ou esquema inválido).' },
    ],
    notas: ['Curingas como https://*.seusite.com cobrem todos os subdomínios.'],
  }),

  ep({
    id: 'origens-remover',
    categoria: 'admin',
    metodo: 'DELETE',
    rota: '/v1/admin/origens',
    titulo: 'Remover uma origem',
    resumo: 'Revoga o direito de embutir o player.',
    escopos: ['admin'],
    parametros: [{ nome: 'origem', tipo: 'string', local: 'query', obrigatorio: true, descricao: 'Origem exatamente como foi cadastrada.' }],
    exemplo: {
      metodo: 'DELETE',
      caminho: '/v1/admin/origens',
      query: { origem: 'https://seusite.com' },
      headers: { 'X-Admin-Token': '{{ADMIN}}' },
    },
    respostas: [{ status: 200, descricao: 'Origem revogada.', exemplo: { removido: true, origem: 'https://seusite.com' } }],
  }),
];

module.exports = { atualizadoEm, categorias, lista };
