# KDKL API

API de catálogo e reprodução com **player próprio**, **embeds assinados** e **iframe obrigatório**.
Roda em Node.js puro (Express) e entrega, de uma só vez: site institucional, documentação gerada do
código, especificação OpenAPI, painel de status e um player completo — sem nenhuma dependência de
serviço de terceiros para o front-end.

> **Reprodução só por embed.** As respostas públicas nunca contêm endereços de mídia. Quem embute
> recebe um token HMAC de vida curta (`/embed/<token>`); apenas o documento do player, servido na
> origem da API, recebe as URLs reais — e somente depois de passar por quatro verificações.

---

## Sumário

1. [O que está pronto](#1-o-que-está-pronto)
2. [Requisitos e instalação](#2-requisitos-e-instalação)
3. [Como funciona a reprodução](#3-como-funciona-a-reprodução)
4. [Endpoints](#4-endpoints)
5. [Catálogo](#5-catálogo)
6. [Autenticação e escopos](#6-autenticação-e-escopos)
7. [Biblioteca por credencial](#7-biblioteca-por-credencial)
8. [Cache, ETag e transferência de origem](#8-cache-etag-e-transferência-de-origem)
9. [Deploy](#9-deploy)
10. [Configuração](#10-configuração)
11. [Estrutura do projeto](#11-estrutura-do-projeto)
12. [Testes](#12-testes)
13. [Segurança](#13-segurança)
14. [Conteúdo de demonstração](#14-conteúdo-de-demonstração)
15. [Solução de problemas](#15-solução-de-problemas)
16. [API original (`origem/`)](#16-api-original-origem)

---

## 1. O que está pronto

**API**

- Catálogo paginado com filtros, ordenação e busca com pontuação (título, sinopse, gêneros, direção,
  estúdio, ano), tolerante a acentos.
- Fichas completas, com temporadas e episódios para séries.
- Emissão de reprodução por título/episódio, com servidores ranqueados por preferência
  (qualidade → áudio → legenda) e sem expor URLs de mídia.
- Tokens de embed assinados com HMAC-SHA256, validade configurável, vínculo com a origem e com a
  credencial que os emitiu.
- Biblioteca por credencial: favoritos, histórico, "continuar assistindo" e preferências.
- Progresso gravado pelo próprio player, autenticado apenas pelo token.
- Administração de origens autorizadas a embutir.
- Saúde, estatísticas, índice de endpoints e OpenAPI 3.1.
- Erros padronizados, limites de requisição com cabeçalhos `RateLimit-*`, ETag e cache de borda.

**Site**

- Landing com demo real embutida, explorador de endpoints alimentado pelo próprio registro da API.
- Documentação com busca `Ctrl K`, abas de código (cURL, Node.js, Python), respostas expansíveis e
  botão "executar nesta instância" para leituras `GET`.
- Painel de status com leitura única (sem polling).
- Tema claro/escuro com preferência do sistema, tipografia variável auto-hospedada, animações
  discretas e foco visível.

**Player** (documento servido por `/embed/<token>`)

- HLS (via hls.js local) e MP4, com seleção de qualidade e failover automático entre servidores.
- **Verificação de qualidade**: se o 1080p de um conteúdo não carrega, o player rebaixa sozinho para
  720p (troca de fonte ou derruba só o nível quebrado do HLS) e avisa o servidor.
- Legendas, velocidade, volume, PiP, tela cheia, retomada da posição, próximo episódio com contagem.
- Atalhos de teclado, gestos no mobile, Media Session e Screen Wake Lock.
- Salvamento de progresso a cada 12 s, ao pausar, ao trocar de aba e ao fechar (sendBeacon).

---

## 2. Requisitos e instalação

Node.js **20 ou superior**.

```bash
npm install     # instala e já roda o build (fontes, artes, endpoints.json, hls.js)
npm start       # sobe em http://localhost:3000
npm run dev     # com recarga automática
npm test        # testes de unidade e de integração
```

Na primeira execução, a API cria a pasta `data/` com `db.json` (favoritos, progresso, origens,
preferências) e os segredos locais. O token administrativo é impresso no terminal e salvo em
`data/.token-admin` — use-o no cabeçalho `X-Admin-Token`.

Páginas disponíveis:

| Endereço | Conteúdo |
| --- | --- |
| `/` | landing com demo embutida |
| `/doc` | documentação completa (só endpoints desta instância) |
| `/demo` | player em tela cheia com troca de títulos |
| `/status` | saúde, uptime e uso |
| `/openapi.json` | especificação OpenAPI 3.1 |
| `/embed/<token>` | player (bloqueado fora de iframe) |

---

## 3. Como funciona a reprodução

```text
navegador do visitante                seu servidor                    API KDKL
        │                                   │                              │
        │  abre a página                    │                              │
        ├──────────────────────────────────▶│  GET /v1/tocar/{id}          │
        │                                   ├─────────────────────────────▶│
        │                                   │◀──── sessao.iframe + token ──┤
        │◀──── HTML com <iframe src=…> ─────┤                              │
        │                                                                  │
        │  GET /embed/<token>  (Sec-Fetch-Dest: iframe, Referer: seu site) │
        ├─────────────────────────────────────────────────────────────────▶│
        │◀──────────── documento do player (mesma origem da API) ──────────┤
        │                                                                  │
        │  GET /v1/sessoes/<token>   ← só aqui as URLs de mídia aparecem   │
        ├─────────────────────────────────────────────────────────────────▶│
        │◀──────────── fontes, legendas, progresso, favorito ──────────────┤
```

Quatro verificações independentes protegem o player:

1. **Contexto de navegação** — o documento do player só é servido com `Sec-Fetch-Dest: iframe`.
   Abrir o endereço na barra do navegador retorna `403 iframe_obrigatorio`. Para a leitura da sessão
   (`GET /v1/sessoes/<token>`) também vale o `fetch` feito **de dentro do player**
   (`Sec-Fetch-Dest: empty` + `Sec-Fetch-Site: same-origin`); chamadas de outro site, de um cliente
   HTTP sem cabeçalhos `Sec-Fetch-*` ou de uma aba comum são recusadas.
2. **Origem** — o `Referer` precisa estar na lista de origens autorizadas (a própria origem da API é
   aceita para a demo). Sem `Referer`, a resposta é `403 origem_ausente`.
3. **Assinatura** — token `v1.<payload>.<hmac>`; qualquer edição invalida a assinatura.
4. **Validade** — token expirado responde `410 token_expirado`.

Além disso, o documento do player envia `Content-Security-Policy: frame-ancestors …` apenas com as
origens cadastradas, e o JavaScript confere `window.top === window.self` como defesa extra.

### Verificação de qualidade e rebaixamento para 720p

Em conteúdos específicos o 1080p não carrega: o arquivo saiu do ar, o CDN recusa a origem, o
manifesto HLS existe mas a variante 1080p está quebrada, ou o manifesto só entrega 720p de teto.
O caminho é verificado em duas pontas.

**No servidor** (`src/lib/disponibilidade.js`), antes de recomendar:

1. cada fonte é sondada em paralelo (HEAD/`Range` para arquivo, GET para HLS) com tempo limite curto,
   orçamento total e cache por URL;
2. para HLS, o manifesto é lido: o teto real (`alturaMaxima`) é comparado com a qualidade anunciada
   e a variante da qualidade anunciada é testada de fato;
3. se ela não responde, procura-se a maior variante que responde — `qualidadeVerificada` vira 720 e
   a fonte continua utilizável, só que rebaixada;
4. fontes comprovadamente fora do ar (`404`, `410`, `5xx`, manifesto inválido) vão para o fim da fila;
5. `reproducao.qualidade` resume tudo: `qualidadeAnunciada`, `qualidadeRecomendada`, `rebaixamento`
   e um `aviso` pronto para exibir.

Quando a sondagem não consegue concluir (rede do servidor não alcança o CDN, estouro de tempo,
`403` de hotlink), o estado fica `desconhecida` e **a fonte não é condenada** — a decisão passa para
o player. Conteúdo nunca some por causa de uma sondagem inconclusiva.

**No player**, que é quem vê a falha acontecer:

- a sessão já abre na primeira fonte utilizável (`sessao.servidorInicial`), pulando as indisponíveis;
- vigília de carregamento (15 s) e de buffer travado (25 s): passou disso, a fonte é marcada como
  indisponível e a reprodução segue na qualidade seguinte, no ponto em que estava;
- erros fatais do HLS e do elemento `video` entram no mesmo failover, com uma nova tentativa de rede
  antes de trocar;
- falhas repetidas num único nível do HLS derrubam **só aquele nível** (`removeLevel`) e o ABR
  continua no degrau de baixo — sem trocar de servidor;
- se o manifesto entrega menos do que a fonte anunciava, o chip mostra o teto real e o aviso aparece;
- cada falha é relatada em `POST /v1/sessoes/{token}/falha`, que marca a fonte por
  `DISPONIBILIDADE_CACHE_FALHA` segundos: quem vier depois já começa em 720p.

Para pular a sondagem numa chamada: `GET /v1/tocar/{id}?verificar=0`.

Para autorizar um site:

```bash
curl -X POST http://localhost:3000/v1/admin/origens \
  -H "X-Admin-Token: $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"origem":"https://seu-site.com","rotulo":"Site principal"}'
```

Curingas de subdomínio são aceitos: `https://*.seu-site.com`.

Remover uma origem bloqueia na hora **novos** embeds dela; os tokens já emitidos continuam válidos
até expirarem (a origem vai assinada dentro do token, por isso o player não precisa consultar a lista
a cada play). Para revogar tudo de imediato, troque o segredo da sessão (`DATA_DIR/.segredo-sessao`)
e reinicie.

---

## 4. Endpoints

Tudo sob `/v1`, com a mesma base derivada do host da requisição.

| Método | Rota | Para que serve |
| --- | --- | --- |
| GET | `/v1/meta` | versão, totais, regras de embed |
| GET | `/v1/catalogo` | lista paginada com filtros |
| GET | `/v1/busca?q=` | busca com relevância |
| GET | `/v1/titulos/{id}` | ficha completa (com temporadas e episódios) |
| GET | `/v1/titulos/{id}/temporadas` | temporadas com identificação |
| GET | `/v1/titulos/{id}/temporadas/{temporada}` | temporada e seus episódios |
| GET | `/v1/titulos/{id}/temporadas/{temporada}/episodios/{episodio}` | um episódio |
| GET | `/v1/episodios/{episodioId}` | episódio pela identificação |
| GET | `/v1/titulos/{id}/relacionados` | sugestões |
| GET | `/v1/generos` | gêneros e contagens |
| GET | `/v1/destaques` | vitrine editorial |
| GET | `/v1/tocar/{id}` | **emite o embed assinado** |
| GET | `/v1/sessoes/{token}` | dados da sessão (uso interno do player) |
| POST | `/v1/sessoes/{token}/progresso` | progresso autenticado pelo token |
| POST | `/v1/sessoes/{token}/favorito` | alterna favorito pelo token |
| POST | `/v1/sessoes/{token}/falha` | **relata fonte que não carregou** e rebaixa a recomendação |
| GET | `/v1/favoritos` | lista de favoritos |
| POST | `/v1/favoritos` | adiciona favorito |
| DELETE | `/v1/favoritos/{tituloId}` | remove favorito |
| GET | `/v1/continuar` | retomada com percentual e restante |
| GET | `/v1/historico` | histórico completo |
| POST | `/v1/progresso` | progresso pela sua integração |
| DELETE | `/v1/historico/{tituloId}` | apaga progresso |
| GET/PUT | `/v1/preferencias` | prioridade de qualidade, áudio e legenda |
| POST | `/v1/preferencias/redefinir` | volta ao padrão |
| GET | `/v1/saude` | saúde da instância |
| GET | `/v1/estatisticas` | números do catálogo e da biblioteca |
| GET | `/v1/meta/endpoints` | índice da documentação em JSON |
| GET | `/openapi.json` | OpenAPI 3.1 |
| GET/POST/DELETE | `/v1/admin/origens` | origens que podem embutir |

A lista canônica fica em [`src/docs/endpoints.js`](src/docs/endpoints.js): é dela que saem a página
`/doc`, o JSON de índice e o OpenAPI. Adicionar uma rota é adicionar um objeto — a documentação se
atualiza sozinha.

---

## 5. Catálogo

Fonte única: [`src/data/catalog.json`](src/data/catalog.json). Nada no código depende de provedores
externos.

**A chave é o TMDB id.** O `id` do título é o identificador numérico do TMDB escrito como texto
(`"550"`, `"66732"`), e `tmdbId` repete o número para quem prefere tipagem forte. Toda rota que
recebe `{id}` (`/v1/titulos/{id}`, `/v1/tocar/{id}`, `/v1/titulos/{id}/relacionados`) aceita esse
valor; a busca textual também encontra pelo número (`/v1/busca?q=550`). Formato resumido:

```json
{
  "id": "550",
  "tmdbId": 550,
  "tipo": "filme",
  "titulo": "Clube da Luta",
  "tituloOriginal": "Fight Club",
  "ano": 1999,
  "duracao": 139,
  "sinopse": "…",
  "generos": ["Drama", "Suspense"],
  "nota": 8.4,
  "destaque": true,
  "avisoMidia": "Metadados do TMDB · mídia de demonstração (Creative Commons)",
  "cartaz": "/assets/art/550-poster.svg",
  "fundo": "/assets/art/550-fundo.svg",
  "fontes": [
    {
      "id": "fonte-1",
      "rotulo": "Principal",
      "qualidade": 1080,
      "audio": "dublado",
      "tipo": "hls",
      "url": "https://seu-cdn/master.m3u8",
      "legendas": [{ "idioma": "pt-BR", "rotulo": "Português", "url": "/assets/legendas/filme.vtt" }]
    }
  ]
}
```

Para séries, troque `fontes` por `temporadas[]`, cada uma com `episodios[]`, e cada episódio com as
suas próprias `fontes`. As artes dos títulos são geradas por `scripts/build.js` a partir de uma paleta
determinística e recebem o nome do id (`550-poster.svg`) — se você fornecer um `cartaz`/`fundo`
próprio, basta colocá-lo em `public/assets/art/`.

`avisoMidia` é opcional e aparece na interface e no player: use-o para declarar a origem dos
metadados e da mídia quando ela não é a obra original (ver §14).

Cada resumo também traz `midia`, calculado a partir das URLs das fontes:

| `midia` | Significado |
| --- | --- |
| `propria` | todas as fontes são suas (CDN/licença) — nada de demonstração |
| `demonstracao` | todas as fontes são clipes de demonstração |
| `mista` | parte das fontes é de demonstração |
| `indisponivel` | o título não tem fonte nenhuma |

O site e o player usam esse campo para mostrar o selo **DEMO** — quando você troca as fontes
por conteúdo real, o selo desaparece sozinho. `/v1/estatisticas` traz a contagem por categoria.

### Identificação de conteúdo, temporada e episódio

Todo nível tem identificação própria e estável:

| Nível | Campo | Exemplo | Como é formado |
| --- | --- | --- | --- |
| Conteúdo | `id` / `tmdbId` | `550` | TMDB id do título |
| Temporada | `id` | `66732-t1` | `{tmdbId}-t{número}` |
| Episódio | `id` | `66732-t1e1` | `{tmdbId}-t{temporada}e{número}` |

- As rotas aceitam esses valores: `/v1/titulos/66732/temporadas/1`,
  `/v1/titulos/66732/temporadas/1/episodios/1`, `/v1/episodios/66732-t1e1`.
- Quer usar o id que o TMDB dá para a temporada ou para o episódio? Informe `temporadaId`
  (ou `tmdbId` no objeto da temporada) e `episodioId` (ou `tmdbId` no episódio): o campo passa a
  ser a identificação canônica e o derivado deixa de ser usado.
- `resumo()`/`detalhe()`, as sessões de reprodução e o player expõem essa identificação — o player
  mostra `TMDB 66732`, `T1E1` e o id de cada episódio na lista.

Áudios aceitos: `dublado`, `nacional`, `legendado`, `original`. Tipos de fonte: `mp4` e `hls`.

---

## 6. Autenticação e escopos

| Escopo | Libera |
| --- | --- |
| `read` | catálogo, busca, fichas, gêneros, destaques |
| `play` | `/v1/tocar/*` (emissão de embed) |
| `library` | favoritos, progresso, histórico, preferências |
| `admin` | rotas `/v1/admin/*` (usa `X-Admin-Token`, não a chave pública) |

```bash
API_KEYS="chave-site:read,play,library;chave-interna:*" npm start
```

Sem `API_KEYS`, a instância roda em **modo aberto**: útil para desenvolvimento e para as demos das
páginas `/`, `/demo` e `/doc` (elas emitem o embed pelo navegador). Em produção com chaves, gere o
embed no seu backend — a demo do site deixa de funcionar, e isso é o comportamento esperado.

A credencial identifica a biblioteca. Sem chave, o agrupamento usa o cabeçalho `X-Sessao` (ou o IP).

---

## 7. Biblioteca por credencial

Cada chave tem favoritos, histórico e preferências isolados. O player grava progresso usando o
token da sessão, então ele não precisa conhecer a sua chave de API:

```http
POST /v1/sessoes/v1.eyJ0Ijoic2ludGVsIi…/progresso
Content-Type: application/json

{ "posicao": 214.6, "duracao": 888 }
```

Acima de 92% o título é marcado como concluído e sai de `/v1/continuar`. O histórico é podado
automaticamente (`MAX_HISTORICO`, padrão 400 registros).

---

## 8. Cache, ETag e transferência de origem

A interface foi desenhada para gerar o mínimo de tráfego de origem:

- **HTML e assets estáticos** com `Cache-Control` público e `stale-while-revalidate`; assets com
  `?v=` são servidos como `immutable` por um ano.
- **Leituras da API** com `ETag` + 304 sem corpo. O cliente que revalida não baixa nada de novo.
- **Docs em JSON estático** (`/assets/data/endpoints.json`), gerado no build — a página de
  documentação não invoca a API para renderizar a referência.
- **Fontes e hls.js auto-hospedados**: nenhuma requisição a CDNs de terceiros.
- **Artefatos de build versionados** (`public/assets/{art,data,vendor}`): o deploy em modo
  `builds` só empacota `api/index.js` + `public/**` e não roda etapa de build, então cartazes,
  `endpoints.json` e `hls.min.js` precisam estar no repositório. Rode `npm run build` antes de
  commitar mudanças no catálogo ou no CSS.
- **Zero polling**: o painel de status carrega uma vez e atualiza por botão; o player grava progresso
  a cada 12 s, não em loop.
- **Compressão** (gzip/brotli) em todas as respostas acima de 1 KB.

### Sobre "Fast Origin Transfer" na Vercel

Fast Origin Transfer é o tráfego entre a função (origem) e a borda. Para não gerá-lo:

1. **Sirva o site como estático.** O conteúdo de `public/` não precisa de função: HTML, CSS, JS,
   artes, fontes e o `endpoints.json` são arquivos prontos. Na Vercel, um projeto estático apontando
   para `public/` é servido direto pelo CDN, sem invocar função.
2. **Mantenha a API num host Node** (VPS, Render, Railway, Fly, Cloud Run) e conecte o site estático
   a ela por `<meta name="kdkl-api" content="https://api.seu-dominio.com">`. Todos os `fetch` do
   front-end já respeitam essa meta.
3. Se a API for serverless, o cache de borda configurado (`s-maxage` + `stale-while-revalidate`) e o
   `ETag`/304 evitam rebaixar o mesmo JSON para a origem a cada visita.
4. Cadastre a origem do site estático em `POST /v1/admin/origens` — o iframe do player vive no
   domínio da API e precisa dessa autorização.

---

## 9. Deploy

**Opção A — um processo só (mais simples).** `npm start` atrás de um proxy com HTTPS. A base pública
é detectada automaticamente (`X-Forwarded-Host` / `X-Forwarded-Proto`); use `PUBLIC_URL` se o proxy
reescrever o host. Configure `DATA_DIR` num volume persistente e defina `API_KEYS` e `ADMIN_TOKEN`.

**Opção B — site estático + API separada.** Hospede `public/` num CDN (Vercel, Netlify, Cloudflare
Pages) e a API em Node. Preencha `<meta name="kdkl-api">` nas páginas e libere a origem do site na
lista de embeds.

**Opção C — Vercel (serverless).** O repositório já vem pronto: `vercel.json` + `api/index.js`
exportam o app Express como função e `includeFiles: "public/**"` leva o site inteiro no bundle
(o catálogo é empacotado pelo próprio `require`, sem depender de disco).
Basta importar o repositório na Vercel — o comando de build (`npm run build`) gera fontes, artes,
`hls.js` e `endpoints.json` antes do empacotamento.

| Item | Valor |
| --- | --- |
| Build Command | `npm run build` (detectado) |
| Output Directory | vazio (quem responde é a função) |
| `EMBED_SECRET` | **recomendado**: segredo fixo para todos os embeds |
| `ADMIN_TOKEN` | token de `/v1/admin/*` |
| `NODE_ENV` | `production` |

O que muda em serverless:

- O disco é somente leitura. `data/` passa a viver em `/tmp/kdkl-api` automaticamente — favoritos,
  progresso e a lista de origens são **por instância** e somem no cold start. Para persistir, use um
  banco (ou rode na Opção A).
- Sem `EMBED_SECRET`, o segredo de assinatura é derivado do `VERCEL_PROJECT_ID` para que o token
  continue válido entre instâncias. Defina `EMBED_SECRET` em produção.
- Os assets são servidos pela função, mas com `s-maxage`/`immutable` — a CDN da Vercel guarda a
  resposta e a origem só é chamada no primeiro acesso de cada POP. Para transferência de origem
  perto de zero, prefira a Opção B e deixe a API à parte.

Checklist de produção:

- [ ] `NODE_ENV=production`, `API_KEYS` definido, `ADMIN_TOKEN` forte
- [ ] `ALLOW_ANY_ORIGIN=false` e somente as origens necessárias cadastradas
- [ ] HTTPS no proxy e `PUBLIC_URL` correto
- [ ] `DATA_DIR` em disco persistente (ou backup de `db.json`) — em Vercel, só `/tmp`
- [ ] `EMBED_SECRET` fixo quando houver mais de uma instância
- [ ] Catálogo próprio no lugar do catálogo de demonstração

---

## 10. Configuração

Todas as variáveis estão documentadas em [`.env.example`](.env.example). As principais:

| Variável | Padrão | Função |
| --- | --- | --- |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | escuta do servidor |
| `PUBLIC_URL` | — | força a base pública das URLs |
| `API_KEYS` | vazio (aberto) | chaves e escopos |
| `ADMIN_TOKEN` | gerado | token de `/v1/admin/*` |
| `EMBED_TTL` | `1800` | validade do embed (s) |
| `EMBED_STRICT` | `true` | exige iframe |
| `EMBED_ALLOW_HEADERLESS` | `false` | aceita requisições sem `Sec-Fetch-*` (só depuração) |
| `EMBED_PLAYGROUND` | `false` | relaxa o contexto de iframe em host local (só depuração) |
| `ALLOW_ANY_ORIGIN` | `false` | libera qualquer origem (dev) |
| `RL_GERAL` / `RL_REPRODUCAO` | `240` / `90` | limite por minuto |
| `CACHE_CATALOGO` | `60` | `s-maxage` das leituras |
| `VERIFICAR_DISPONIBILIDADE` | `true` | sonda as fontes antes de recomendar qualidade |
| `DISPONIBILIDADE_PROFUNDA` | `true` | abre o manifesto e testa a variante anunciada |
| `DISPONIBILIDADE_TIMEOUT` | `4000` | tempo limite de cada sondagem (ms) |
| `DISPONIBILIDADE_ORCAMENTO` | `6000` | orçamento total da verificação (ms) |
| `DISPONIBILIDADE_CONCORRENCIA` | `4` | fontes sondadas em paralelo |
| `DISPONIBILIDADE_CACHE` | `300` | TTL do resultado positivo (s) |
| `DISPONIBILIDADE_CACHE_FALHA` | `90` | TTL de fonte indisponível / relatada (s) |
| `MAX_HISTORICO` | `400` | retenção de progresso |
| `BRAND_NAME` | `KDKL API` | nome exibido pela API |

---

## 11. Estrutura do projeto

```text
.
├── server.js                  # entrada: sobe o servidor
├── api/index.js               # entrada serverless (Vercel): exporta o app
├── vercel.json                # função + includeFiles + rotas
├── origem/                    # API original (Python) versionada como referência
│   ├── kdkl-api/              # cópia sem alterações (não entra no runtime)
│   ├── LEIA-ME.md             # proveniência, atualização e por que não roda aqui
│   └── VERSAO.json            # versão, sha256 e data da importação
├── src/
│   ├── app.js                 # middlewares, CORS, rotas, erros
│   ├── config.js              # env, segredos, limites
│   ├── data/catalog.json      # catálogo (fonte única)
│   ├── docs/
│   │   ├── endpoints.js       # registro que gera doc, índice e OpenAPI
│   │   └── openapi.js         # conversor OpenAPI 3.1
│   ├── lib/
│   │   ├── auth.js            # chaves, escopos, admin
│   │   ├── catalog.js         # busca, filtros, paginação
│   │   ├── disponibilidade.js # sondagem das fontes e teto real de qualidade
│   │   ├── embedguard.js      # regras de iframe/origem/CSP
│   │   ├── playback.js        # ranking de fontes, sessão, embed
│   │   ├── library.js         # favoritos, progresso, preferências
│   │   ├── origins.js         # allowlist com curingas
│   │   ├── tokens.js          # HMAC dos embeds
│   │   └── …                  # store, cache, http, ratelimit
│   └── routes/                # catálogo, reprodução, biblioteca, sistema, admin, embed, site
├── public/
│   ├── index.html · doc.html · status.html · demo.html · 404.html
│   ├── player/index.html       # documento do player
│   └── assets/
│       ├── css/                # base, site, doc, player
│       ├── js/                 # ui, landing, doc, status, demo, player
│       ├── legendas/           # legendas de demonstração
│       └── (vendor/, art/, data/) — gerados por scripts/build.js
├── scripts/
│   ├── build.js                # fontes, artes, hls.js, endpoints.json
│   └── origem.js               # importa/atualiza a API original em origem/
└── test/                       # node:test (unidade + integração)
```

---

## 12. Testes

```bash
npm test
```

Cobrem: assinatura/expiração de tokens, normalização de origens, ordenação de fontes, busca,
sanitização de `/v1/tocar` (nenhuma URL de mídia), bloqueio de embed fora de iframe, sessão do
player, progresso e favoritos via token, ETag/304, limites e rotas administrativas.

`test/disponibilidade.test.js` sobe um CDN de mentira que reproduz o caso real — manifesto com a
variante 1080p em `404` e a 720p no ar — e confere o rebaixamento de ponta a ponta: leitura do
manifesto, qualidade verificada, ordem das fontes, resumo com aviso, `?verificar=0` e o relato de
falha do player. Sondagens inconclusivas (`403`, rede fora, tempo estourado) também são testadas,
para garantir que nunca condenam uma fonte.

---

## 13. Segurança

- Chaves e token administrativo são comparados com `timingSafeEqual`.
- O payload do token é público por design — a assinatura é o que vale. Não coloque segredo nele.
- Toda resposta de embed é `private, no-store`.
- CSP, `Referrer-Policy`, `X-Content-Type-Options` e `Permissions-Policy` em todas as páginas.
- `frame-ancestors` do player é restrito à allowlist; as páginas do site não podem ser embutidas.
- Corpo de requisição limitado a 128 KB; query strings são validadas por rota.
- A allowlist aceita apenas origem (sem caminho, query ou fragmento) e normaliza o esquema.

---

## 14. Conteúdo de demonstração

O catálogo de demonstração é identificado pelo **TMDB id**: `550` (Clube da Luta, filme) e `66732`
(Stranger Things, série) são os dois exemplos que a landing, o `/demo` e a documentação usam.

Há uma distinção importante: **o TMDB fornece metadados, não arquivos de vídeo**. Por isso os campos
de ficha (título, ano, sinopse, gêneros, nota) são uma referência ao TMDB preenchida à mão, enquanto
as `fontes` de reprodução apontam para curtas abertos da Blender Foundation (licença Creative
Commons) e streams públicos de teste — só para que o player funcione de ponta a ponta. Cada título
carrega `avisoMidia` justamente para deixar isso explícito na interface.

**Antes de publicar**, substitua `src/data/catalog.json` pelo seu conteúdo — próprio, licenciado ou
de domínio público, mantendo os `id`/`tmdbId` dos títulos que você tem direito de servir — e ajuste
as origens autorizadas.

### Como tocar o conteúdo real

1. Suba o arquivo (ou a playlist HLS) no seu CDN.
2. Troque as `fontes` do título — e, no caso de série, as `fontes` de cada episódio — pela sua URL:

   ```json
   "fontes": [
     { "id": "550-hls", "rotulo": "Principal", "qualidade": 1080, "audio": "original",
       "tipo": "hls", "url": "https://cdn.seusite.com/filmes/550/master.m3u8", "legendas": [] }
   ]
   ```

3. Remova `avisoMidia` do título e rode `npm run build`.
4. Confira: `GET /v1/titulos/550` passa a devolver `"midia": "propria"`, o selo **DEMO** desaparece
   do player e `/v1/estatisticas` deixa de contar o título como demonstração.

O player não muda: ele só recebe as URLs pela sessão assinada. As fontes antigas de demonstração
(Google Storage e mux.dev) são reconhecidas pelo host e é isso que liga o selo. O projeto não integra, não extrai e não
contorna proteção de nenhum serviço de terceiros: ele apenas serve o catálogo que você cadastrar.

---

## 15. Solução de problemas

**Na Vercel aparece `500 FUNCTION_INVOCATION_FAILED`.** A função lançou uma exceção. A entrada
`api/index.js` agora devolve o motivo real em JSON (com `codigo: inicializacao_falhou`) e registra o
stack em *View Logs*. Em serverless o disco do projeto é somente leitura: `data/` fica em
`/tmp/kdkl-api` e o `package.json`/catálogo entram no bundle por `require` estático.

**Na Vercel o deploy conclui, mas as páginas dão 404.** A Vercel só sobe a API se encontrarem a
função `api/index.js` e o `vercel.json` (ambos versionados aqui). Sem eles, o projeto vira site
estático de `public/` e rotas como `/doc`, `/v1/*` e `/embed/<token>` deixam de existir. Confira
também se o *Output Directory* está vazio nas configurações do projeto.

**O player mostra "só funciona em iframe".**
Esperado ao abrir `/embed/<token>` direto. Use o iframe devolvido em `sessao.iframe`.

**"Origem não autorizada".**
Cadastre o domínio com `POST /v1/admin/origens`. Em desenvolvimento, você pode usar
`ALLOW_ANY_ORIGIN=true`.

**A demo do site pede chave de API.**
Com `API_KEYS` definido, a emissão de embed exige o escopo `play`. Gere o embed no seu backend e
entregue apenas o `sessao.iframe` para a página.

**Token expirado (410).**
Gere um novo embed: cada carregamento de página deve pedir um token novo (`EMBED_TTL`).

**Vídeo não carrega.**
A fonte pode exigir CORS ou estar fora do ar. O player troca de servidor automaticamente; o console
mostra o motivo do HLS.

**O 1080p de alguns títulos fica carregando para sempre.**
Já era: a verificação de disponibilidade sonda a fonte antes de recomendar e o player rebaixa para
720p sozinho (veja [Verificação de qualidade](#verificação-de-qualidade-e-rebaixamento-para-720p)).
Para investigar um título:

```bash
curl -s "$BASE/v1/tocar/550?origem=https://seu-site.com" | jq '.reproducao.qualidade, .reproducao.servidores[] | {id, qualidade, qualidadeVerificada, disponivel, verificacao}'
```

`verificacao.motivo` diz o que aconteceu (`http_404`, `variante_indisponivel`, `teto_menor`,
`manifesto_invalido`, `tempo_excedido`, `rede_inacessivel`, `orcamento_excedido`). Se o seu servidor
não tem saída para o CDN, tudo volta como `desconhecida` — nesse caso quem resolve é o player, e vale
aumentar `DISPONIBILIDADE_TIMEOUT`. Para desligar a sondagem: `VERIFICAR_DISPONIBILIDADE=false`.

**Porta em uso.**
`PORT=3001 npm start`.

---

## 16. API original (`origem/`)

A API original do projeto (Python, quatro provedores, fusão por TMDB) fica versionada em
[`origem/kdkl-api/`](origem/kdkl-api/) — cópia **sem alterações** — com o manifesto em
[`origem/VERSAO.json`](origem/VERSAO.json) e as instruções em
[`origem/LEIA-ME.md`](origem/LEIA-ME.md).

Atualizar é um comando:

```bash
npm run origem:importar                        # KDKL-API*.zip mais novo em google_drive/
npm run origem:importar -- caminho/do.zip      # zip específico
```

O script valida a estrutura, substitui `origem/kdkl-api/` por inteiro e regrava o manifesto com
versão, sha256 e data.

**Essa pasta não roda junto com o servidor.** O código Node em `src/` não importa nada dela, ela não
entra no bundle do Vercel e não participa dos testes. É referência de contrato e histórico.

Ela também **não é usada para reprodução**: os adaptadores em `fornecedores/` são clientes reversos
de aplicativos de terceiros (o próprio código cita os APKs de origem). Ligá-los à API pública
significaria servir filmes e séries sem licença, contra os termos desses serviços e o direito
autoral. Por isso o playback daqui trabalha apenas com mídia de demonstração aberta ou com arquivos
que você hospeda e tem direito de servir — ver §14.
