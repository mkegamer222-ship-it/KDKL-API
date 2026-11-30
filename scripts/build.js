'use strict';

/**
 * Etapa de build (idempotente e rápida).
 *
 * 1. Copia as fontes variáveis e o hls.js do node_modules para /public.
 * 2. Gera as artes dos títulos (SVG) a partir de uma paleta determinística.
 * 3. Gera o JSON estático de endpoints usado pela documentação.
 *
 * Assim o site é 100% estático no que pode ser estático: menos requisições
 * para a origem, cache de CDN mais agressivo e nada de CDN externa.
 */

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.resolve(__dirname, '..');
const PUBLICO = path.join(RAIZ, 'public');
const BUILD = path.join(PUBLICO, 'assets', 'vendor');
const ARTES = path.join(PUBLICO, 'assets', 'art');
const DADOS = path.join(PUBLICO, 'assets', 'data');

const catalogo = require('../src/data/catalog.json');
const docs = require('../src/docs/endpoints');

function garantir(pasta) {
  fs.mkdirSync(pasta, { recursive: true });
}

function copiar(origem, destino) {
  if (!fs.existsSync(origem)) {
    console.warn(`[build] não encontrado: ${path.relative(RAIZ, origem)}`);
    return false;
  }
  garantir(path.dirname(destino));
  fs.copyFileSync(origem, destino);
  return true;
}

function kb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

// ------------------------------------------------------------------ fontes
function fontes() {
  const destino = path.join(BUILD, 'fonts');
  const pares = [
    ['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter.woff2'],
    ['@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', 'mono.woff2'],
  ];
  let total = 0;
  for (const [origem, arquivo] of pares) {
    const de = path.join(RAIZ, 'node_modules', origem);
    const para = path.join(destino, arquivo);
    if (copiar(de, para)) total += fs.statSync(para).size;
  }
  console.log(`[build] fontes: ${kb(total)} (auto-hospedadas)`);
}

// ------------------------------------------------------------------ player
function player() {
  const de = path.join(RAIZ, 'node_modules', 'hls.js', 'dist', 'hls.min.js');
  const para = path.join(BUILD, 'vendor', 'hls.min.js');
  if (copiar(de, para)) console.log(`[build] hls.js: ${kb(fs.statSync(para).size)}`);
}

// ------------------------------------------------------------------- artes
const PALETAS = [
  ['#6d4bff', '#ff5c93', '#22d3ee'],
  ['#ff7849', '#ff2f87', '#7c5cff'],
  ['#2ee6c5', '#2b7fff', '#8b5cf6'],
  ['#f4b942', '#ff5f6d', '#7b2ff7'],
  ['#00b8a9', '#f6416c', '#ffde7a'],
  ['#4f46e5', '#06b6d4', '#f472b6'],
];

function paleta(indice) {
  return PALETAS[indice % PALETAS.length];
}

function escapar(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function quebrar(texto, limite = 15) {
  const palavras = String(texto).split(/\s+/);
  const linhas = [];
  let atual = '';
  for (const palavra of palavras) {
    if (!atual) atual = palavra;
    else if (`${atual} ${palavra}`.length <= limite) atual += ` ${palavra}`;
    else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  return linhas.slice(0, 3);
}

/** Marca d'água geométrica: um "V" aberto formado por dois planos. */
function marca(cor = '#ffffff', opacidade = 1) {
  return `<g opacity="${opacidade}" fill="${cor}">
      <path d="M14 8 L27 34 L40 8 L34 8 L27 23 L20 8 Z" />
    </g>`;
}

function poster(titulo, indice) {
  const [c1, c2, c3] = paleta(indice);
  const linhas = quebrar(titulo.titulo, 14);
  const tamanho = linhas.length > 2 ? 50 : 58;
  const inicioY = 700 - (linhas.length - 1) * (tamanho + 8);
  const genero = (titulo.generos || []).slice(0, 2).join(' · ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900" role="img" aria-label="${escapar(titulo.titulo)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0a0812" />
      <stop offset="0.55" stop-color="#120b22" />
      <stop offset="1" stop-color="#07060d" />
    </linearGradient>
    <radialGradient id="a" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c1}" stop-opacity="0.95" />
      <stop offset="1" stop-color="${c1}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="b" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c2}" stop-opacity="0.85" />
      <stop offset="1" stop-color="${c2}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="c" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c3}" stop-opacity="0.6" />
      <stop offset="1" stop-color="${c3}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="sombra" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000" stop-opacity="0" />
      <stop offset="0.6" stop-color="#05040a" stop-opacity="0.55" />
      <stop offset="1" stop-color="#05040a" stop-opacity="0.96" />
    </linearGradient>
    <filter id="borrao"><feGaussianBlur stdDeviation="48" /></filter>
    <filter id="grao">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${indice + 3}" />
      <feColorMatrix type="saturate" values="0" />
      <feComponentTransfer><feFuncA type="linear" slope="0.055" /></feComponentTransfer>
    </filter>
  </defs>

  <rect width="600" height="900" fill="url(#bg)" />
  <g filter="url(#borrao)">
    <ellipse cx="150" cy="210" rx="230" ry="210" fill="url(#a)" />
    <ellipse cx="470" cy="330" rx="210" ry="200" fill="url(#b)" />
    <ellipse cx="300" cy="560" rx="260" ry="190" fill="url(#c)" />
  </g>

  <g stroke="#ffffff" stroke-opacity="0.05" stroke-width="1">
    ${Array.from({ length: 12 }, (_, i) => `<line x1="${-80 + i * 62}" y1="0" x2="${40 + i * 62}" y2="900" />`).join('\n    ')}
  </g>

  <g transform="translate(44, 48) scale(1.35)">
    ${marca('#ffffff', 0.92)}
    <text x="52" y="28" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="17" letter-spacing="4" fill="#ffffff" fill-opacity="0.72">VÉRTICE</text>
  </g>

  <rect width="600" height="900" fill="url(#sombra)" />
  <rect width="600" height="900" filter="url(#grao)" opacity="0.5" />

  <g font-family="Inter, ui-sans-serif, system-ui, -apple-system, sans-serif" fill="#ffffff">
    <text x="44" y="${inicioY - 44}" font-size="16" letter-spacing="3.4" fill-opacity="0.6">${escapar(genero.toUpperCase())}</text>
    ${linhas
      .map(
        (linha, i) =>
          `<text x="42" y="${inicioY + i * (tamanho + 6)}" font-size="${tamanho}" font-weight="700" letter-spacing="-1.8">${escapar(linha)}</text>`,
      )
      .join('\n    ')}
    <text x="44" y="${inicioY + linhas.length * (tamanho + 6) + 16}" font-size="20" fill-opacity="0.55">${titulo.ano}${titulo.tipo === 'serie' ? ' · Série' : ''}</text>
  </g>
</svg>`;
}

function fundo(titulo, indice) {
  const [c1, c2, c3] = paleta(indice);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" role="img" aria-label="Cena de ${escapar(titulo.titulo)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#07060d" />
      <stop offset="0.5" stop-color="#0e0a1c" />
      <stop offset="1" stop-color="#050409" />
    </linearGradient>
    <radialGradient id="a" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c1}" stop-opacity="0.9" />
      <stop offset="1" stop-color="${c1}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="b" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c2}" stop-opacity="0.8" />
      <stop offset="1" stop-color="${c2}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="c" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c3}" stop-opacity="0.65" />
      <stop offset="1" stop-color="${c3}" stop-opacity="0" />
    </radialGradient>
    <filter id="borrao"><feGaussianBlur stdDeviation="90" /></filter>
    <filter id="grao">
      <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="2" seed="${indice + 11}" />
      <feColorMatrix type="saturate" values="0" />
      <feComponentTransfer><feFuncA type="linear" slope="0.05" /></feComponentTransfer>
    </filter>
    <linearGradient id="vinheta" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#05040a" stop-opacity="0.65" />
      <stop offset="0.45" stop-color="#05040a" stop-opacity="0" />
      <stop offset="1" stop-color="#05040a" stop-opacity="0.9" />
    </linearGradient>
  </defs>

  <rect width="1600" height="900" fill="url(#bg)" />
  <g filter="url(#borrao)">
    <ellipse cx="360" cy="280" rx="520" ry="420" fill="url(#a)" />
    <ellipse cx="1250" cy="320" rx="480" ry="380" fill="url(#b)" />
    <ellipse cx="820" cy="760" rx="620" ry="320" fill="url(#c)" />
  </g>
  <g stroke="#ffffff" stroke-opacity="0.045" stroke-width="1">
    ${Array.from({ length: 18 }, (_, i) => `<line x1="${-200 + i * 110}" y1="0" x2="${140 + i * 110}" y2="900" />`).join('\n    ')}
  </g>
  <rect width="1600" height="900" fill="url(#vinheta)" />
  <rect width="1600" height="900" filter="url(#grao)" opacity="0.55" />
</svg>`;
}

function desenharArtes() {
  garantir(ARTES);
  const todos = [...catalogo.titulos];
  let indice = 0;
  for (const titulo of todos) {
    fs.writeFileSync(path.join(ARTES, `${titulo.id}-poster.svg`), poster(titulo, indice));
    fs.writeFileSync(path.join(ARTES, `${titulo.id}-fundo.svg`), fundo(titulo, indice));
    indice += 1;
  }
  console.log(`[build] artes: ${todos.length * 2} SVGs`);
}

function marcaSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b6bff" />
      <stop offset="0.55" stop-color="#6d4bff" />
      <stop offset="1" stop-color="#2ee6c5" />
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="16" fill="#0b0916" />
  <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="15.5" fill="none" stroke="#ffffff" stroke-opacity="0.14" />
  <path d="M18 18 L32 46 L46 18 L40 18 L32 34.5 L24 18 Z" fill="url(#g)" />
</svg>`;
}

// ------------------------------------------------------------------- dados
function dadosDocs() {
  garantir(DADOS);
  const conteudo = {
    marca: require('../src/config').marca,
    versao: require('../package.json').version,
    atualizadoEm: docs.atualizadoEm,
    categorias: docs.categorias,
    endpoints: docs.lista,
  };
  const destino = path.join(DADOS, 'endpoints.json');
  fs.writeFileSync(destino, JSON.stringify(conteudo));
  console.log(`[build] endpoints.json: ${kb(fs.statSync(destino).size)} (${docs.lista.length} endpoints)`);
}

function principal() {
  garantir(BUILD);
  fontes();
  player();
  desenharArtes();
  fs.writeFileSync(path.join(ARTES, 'marca.svg'), marcaSvg());
  dadosDocs();
  console.log('[build] concluído.');
}

principal();

module.exports = { principal };
