'use strict';

const path = require('node:path');
const express = require('express');
const config = require('../config');
const guard = require('../lib/embedguard');
const metrics = require('../lib/metrics');
const { origemDaRequisicao, rota } = require('../lib/http');

const router = express.Router();

const MENSAGENS = {
  iframe_obrigatorio: {
    titulo: 'Este player só funciona dentro de um iframe',
    texto:
      'Abrir o endereço do embed diretamente na barra do navegador não é permitido. Incorpore o endereço retornado em <code>sessao.iframe</code> na sua página.',
    status: 403,
  },
  origem_nao_autorizada: {
    titulo: 'Origem não autorizada',
    texto:
      'O domínio que está tentando embutir o player não está na lista de origens permitidas. Cadastre-o pela API administrativa e tente novamente.',
    status: 403,
  },
  origem_ausente: {
    titulo: 'Referenciador ausente',
    texto:
      'A página que embute o player precisa enviar o cabeçalho <code>Referer</code>. Remova <code>rel="noreferrer"</code> e não use a política <code>no-referrer</code> no iframe.',
    status: 403,
  },
  token_expirado: {
    titulo: 'Embed expirado',
    texto:
      'Este link de reprodução expirou. Solicite um novo embed em <code>GET /v1/tocar/{id}</code> no seu servidor.',
    status: 410,
  },
  token_invalido: {
    titulo: 'Embed inválido',
    texto:
      'A assinatura do embed não confere. Os links precisam ser gerados pela API com a sua chave — não os edite manualmente.',
    status: 403,
  },
};

function paginaBloqueio({ titulo, texto, status, motivo }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${titulo} · ${config.marca}</title>
<meta name="robots" content="noindex" />
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
    background: radial-gradient(120% 120% at 15% 0%, #221a3a 0%, #0b0b12 55%, #08080d 100%);
    color: #f3f1ff; font: 16px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .cartao {
    width: min(560px, 100%); padding: 32px; border-radius: 22px;
    border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.045);
    box-shadow: 0 30px 80px -30px rgba(0,0,0,.9); backdrop-filter: blur(12px);
  }
  .selo {
    display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px;
    font-size: 12px; font-weight: 600; letter-spacing: .1em; text-transform: uppercase;
    color: #ffd9e6; background: rgba(255, 64, 129, .14); border: 1px solid rgba(255, 64, 129, .3);
  }
  h1 { font-size: clamp(22px, 4vw, 28px); margin: 18px 0 10px; letter-spacing: -.02em; }
  p { margin: 0 0 14px; color: #bdb8d6; }
  code { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: rgba(255,255,255,.07);
    padding: 2px 6px; border-radius: 6px; color: #e9e4ff; }
  .motivo { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #7f7a99; margin-top: 18px; }
  a { color: #a99bff; }
  pre {
    margin: 16px 0 0; padding: 14px 16px; border-radius: 14px; overflow: auto;
    background: rgba(6,6,12,.75); border: 1px solid rgba(255,255,255,.08);
    font: 12.5px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; color: #cfc9ee;
  }
</style>
</head>
<body>
  <div class="cartao">
    <span class="selo">embed protegido</span>
    <h1>${titulo}</h1>
    <p>${texto}</p>
    <pre>&lt;iframe
  src="${config.urlPublica || 'https://sua-api'}/embed/{token}"
  width="1280" height="720" style="border:0"
  allow="autoplay; fullscreen; picture-in-picture"
  allowfullscreen&gt;&lt;/iframe&gt;</pre>
    <p class="motivo">motivo: ${motivo} · status ${status}</p>
    <p style="margin-top:14px"><a href="/doc#reproducao">Ver documentação de reprodução</a></p>
  </div>
</body>
</html>`;
}

router.get(
  '/:token',
  rota((req, res) => {
    const origemPropria = origemDaRequisicao(req);
    const analise = guard.analisar(req, { origemPropria, contexto: true });

    if (!analise.ok) {
      const info = MENSAGENS[analise.motivo] || {
        titulo: 'Embed bloqueado',
        texto: 'Não foi possível validar esta reprodução.',
        status: 403,
      };
      res.status(info.status).type('html').set('Cache-Control', 'no-store').send(
        paginaBloqueio({ ...info, motivo: analise.motivo }),
      );
      return;
    }

    metrics.estado.sessoes += 1;
    guard.headersPlayer(res, { origemPropria });
    res.sendFile(path.join(config.pastaPublica, 'player', 'index.html'));
  }),
);

module.exports = router;
