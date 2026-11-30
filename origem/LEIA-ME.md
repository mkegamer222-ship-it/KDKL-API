# `origem/` — API original (referência)

Cópia **não modificada** da API original do projeto KDKL (Python), guardada aqui para consulta e
para facilitar futuras atualizações.

| | |
| --- | --- |
| Versão | `2.0.0` (ver [`VERSAO.json`](VERSAO.json)) |
| Origem | `google_drive/KDKL-API-v2.0.0.zip` (Google Drive) |
| Conteúdo | `kdkl_api/` (núcleo), `fornecedores/` (clientes dos 4 provedores), `nodejs/` (cliente oficial), `APIs utilizadas/` (zips originais) |
| Tamanho | ~2,3 MB, 102 arquivos |

## Atualizar

```bash
npm run origem:importar                        # pega o KDKL-API*.zip mais novo em google_drive/
npm run origem:importar -- caminho/do.zip      # ou um zip específico
```

O script valida que o zip tem `kdkl_api/`, substitui `origem/kdkl-api/` por inteiro e regrava
`origem/VERSAO.json` com versão, sha256, data e contagem de arquivos. Nada mais no projeto é
alterado — depois é só revisar o diff e commitar.

## Por que esta pasta não participa do runtime

O servidor Node (`src/`) **não importa nada daqui**: `origem/` não entra no bundle do Vercel nem no
`npm test`. É material de referência — contratos, nomes de campo, formato de resposta, regras de
fusão — para quando alguma decisão da API pública precisar ser conferida contra a implementação
original.

## Por que o playback não usa os provedores daqui

Os quatro adaptadores (`carnavalflicks`, `fenixflix`, `pipocatube`, `zapptv`) são **clientes
reversos de aplicativos de terceiros** — o próprio código documenta isso (por exemplo,
`fornecedores/pipocatube/pipocatube_api.py` foi feito a partir do APK `com.pipoca.tube`). Ligar isso
à API pública significaria distribuir obras audiovisuais sem licença, contra os termos desses
serviços e contra o direito autoral.

Por isso:

- o catálogo servido pela API usa apenas mídia de demonstração aberta (curtas Creative Commons) ou
  arquivos que **você** hospeda e tem direito de servir;
- cada título expõe `midia: "demonstracao" | "mista" | "propria"` para o site e o player avisarem
  quando a reprodução ainda é de demonstração;
- para tocar conteúdo real, troque as `fontes` do título em `src/data/catalog.json` pelo seu CDN
  (ver README §14).

Se você decidir rodar o projeto original por conta própria, a documentação dele está em
[`kdkl-api/README.md`](kdkl-api/README.md).
