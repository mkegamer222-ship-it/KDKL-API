# KDKL API — Real (Python) + Node.js (Frontend)

A API real (Python) foi adicionada dentro da pasta `api_real/` para facilitar updates.
O servidor Python roda a API real com provedores integrados (CarnavalFlicks, PipocaTube, ZappTV, FenixFlix) e agora está **sem necessidade de token** (API simplificada, fácil de usar).

## Organização da Pasta `api_real/`

- `api_real/kdkl_api/` — Código fonte Python da API real (organizado para updates).
- `api_real/venv/` — Ambiente virtual Python (com dependências: requests, cryptography, protobuf).
- `api_real/dados/` — Pasta de dados (cache, histórico, preferências).
- `api_real/iniciar_api.ps1` / `requirements.txt` — Arquivos de suporte.
- `api_real/README.md` — Documentação da API real.

## Como Rodar (Simples, sem token)

1. Ative o ambiente virtual:
   ```bash
   source api_real/venv/bin/activate
   ```

2. Inicie o servidor:
   ```bash
   python3 -m kdkl_api servir --host 0.0.0.0 --porta 8080 --dados ./dados --sincronizar
   ```

3. Acesse a API:
   - Documentação/Índice: `http://localhost:8080/`
   - Saúde dos provedores: `http://localhost:8080/v1/saude`
   - Busca federada: `http://localhost:8080/v1/busca?q=termo`
   - Estatísticas: `http://localhost:8080/v1/estatisticas`
   - Títulos, reprodução, favoritos, histórico, etc.

## Atualizações

Para atualizar a API real, basta substituir o conteúdo da pasta `api_real/kdkl_api/` e reinstalar as dependências (se houver mudanças em `requirements.txt`). O servidor Node.js (frontend/proxy) pode continuar rodando em paralelo.

## Alterações para Simplicidade (Sem Token)

- Removida a necessidade de `KDKL_CHAVE` ou `X-API-Key` / `Bearer` no servidor HTTP.
- O endpoint `/` agora informa "autenticacao: nenhuma (API simplificada)".
- O cliente TMDB agora é opcional (não gera erro se não configurado, apenas segue sem enriquecimento).
- O servidor aceita requisições de qualquer origem (CORS já configurado como `*`).

## Processo Rodando

O processo da API real está rodando em `http://{port}-{sandboxId}.e2b.app` (porta 8080).
Você pode testar diretamente no navegador ou via curl.

---

**Nota**: A pasta `api_real/` foi criada a partir do arquivo ZIP fornecido no Google Drive (`KDKL-API-v2.0.0.zip`).
