"""Teste ponta a ponta do servidor HTTP com provedores falsos."""

from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request

from ..servidor import ServidorAPI
from .test_fusao import BaseFusao


class TestServidor(BaseFusao):
    def setUp(self):
        super().setUp()
        self.config.host = "127.0.0.1"
        self.config.porta = 0
        self.api = ServidorAPI(self.registro)
        self.servidor = self.api.criar()
        self.thread = threading.Thread(target=self.servidor.serve_forever, daemon=True)
        self.thread.start()
        host, porta = self.servidor.server_address[:2]
        self.url = f"http://{host}:{porta}"
        self.addCleanup(self._encerrar)

    def _encerrar(self):
        self.servidor.shutdown()
        self.servidor.server_close()
        self.thread.join(timeout=2)

    def _get(self, caminho: str, cabecalhos: dict | None = None):
        requisicao = urllib.request.Request(self.url + caminho, headers=cabecalhos or {})
        try:
            with urllib.request.urlopen(requisicao, timeout=5) as resposta:
                return resposta.status, json.loads(resposta.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def _post(self, caminho: str, dados: dict):
        corpo = json.dumps(dados).encode("utf-8")
        requisicao = urllib.request.Request(
            self.url + caminho, data=corpo,
            headers={"Content-Type": "application/json"}, method="POST",
        )
        try:
            with urllib.request.urlopen(requisicao, timeout=5) as resposta:
                return resposta.status, json.loads(resposta.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def _delete(self, caminho: str):
        requisicao = urllib.request.Request(self.url + caminho, method="DELETE")
        try:
            with urllib.request.urlopen(requisicao, timeout=5) as resposta:
                return resposta.status, json.loads(resposta.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def test_preferencias(self):
        status, dados = self._get("/v1/preferencias")
        self.assertEqual(status, 200)
        self.assertEqual(dados["qualidade"][0], 2160)
        status, dados = self._post("/v1/preferencias", {
            "qualidade": [720, 1080], "audio": ["legendado", "dublado"],
        })
        self.assertEqual(status, 200)
        self.assertEqual(dados["qualidade"], [720, 1080])
        status, dados = self._post("/v1/preferencias/redefinir", {})
        self.assertEqual(status, 200)
        self.assertEqual(dados["qualidade"][0], 2160)

    def test_favoritos(self):
        status, dados = self._post("/v1/favoritos", {
            "tmdb_id": 603, "tipo": "movie", "titulo": "Matrix",
            "ano": 1999, "provedores": ["alfa"],
        })
        self.assertEqual(status, 201)
        chave = dados["chave"]
        status, dados = self._get("/v1/favoritos?tipo=movie")
        self.assertEqual(status, 200)
        self.assertEqual(dados["resumo"]["total"], 1)
        status, dados = self._delete("/v1/favoritos/" + chave)
        self.assertEqual(status, 200)
        self.assertEqual(dados["removido"]["chave"], chave)

    def test_comparar(self):
        status, dados = self._get("/v1/comparar?tmdb_id=603&tipo=movie&verificar=0")
        self.assertEqual(status, 200)
        self.assertEqual(dados["total_fontes"], 2)
        self.assertIn("preferencias", dados)

    def test_backup_inclui_preferencias_e_favoritos(self):
        self._post("/v1/favoritos", {"tmdb_id": 603, "tipo": "movie", "titulo": "Matrix"})
        status, dados = self._get("/v1/backup")
        self.assertEqual(status, 200)
        self.assertIn("preferencias", dados)
        self.assertEqual(dados["favoritos"]["itens"]["tmdb:movie:603"]["chave"], "tmdb:movie:603")

    def test_raiz_lista_rotas(self):
        status, dados = self._get("/")
        self.assertEqual(status, 200)
        self.assertEqual(dados["servico"], "kdkl-api")
        caminhos = {rota["caminho"] for rota in dados["rotas"]}
        self.assertIn("/v1/busca?q=termo", caminhos)

    def test_saude(self):
        status, dados = self._get("/v1/saude")
        self.assertEqual(status, 200)
        self.assertTrue(dados["ok"])
        self.assertEqual(len(dados["provedores"]), 3)

    def test_busca(self):
        status, dados = self._get("/v1/busca?q=matrix&tmdb=0")
        self.assertEqual(status, 200)
        self.assertEqual(dados["total"], 1)
        self.assertEqual(sorted(dados["resultados"][0]["fontes"]), ["alfa", "beta", "gama"])

    def test_titulo(self):
        status, dados = self._get("/v1/titulo/tmdb/movie/603?tmdb=0")
        self.assertEqual(status, 200)
        self.assertEqual(dados["titulo"], "Matrix")

    def test_tocar(self):
        status, dados = self._get("/v1/tocar?tmdb_id=603&tipo=movie&verificar=0&audio=dublado")
        self.assertEqual(status, 200)
        self.assertIn("recomendada", dados)
        self.assertIn("servidores", dados)
        self.assertGreaterEqual(len(dados["faixas"]), 2)
        self.assertEqual(dados["servidores"][0]["nome"], "Servidor Principal")
        self.assertTrue(dados["servidor_principal"]["principal"])
        self.assertEqual(dados["audio_solicitado"], "dublado")

    def test_progresso_e_historico(self):
        status, dados = self._post("/v1/progresso", {
            "tmdb_id": 603, "tipo": "movie", "posicao": 900, "duracao": 8160,
            "provedor": "alfa", "ref": {"id": "a1"}, "titulo": "Matrix", "ano": 1999,
            "enviar": True,
        })
        self.assertEqual(status, 201)
        chave = dados["historico"]["chave"]
        self.assertTrue(dados["envio"]["ok"])
        status, dados = self._get("/v1/continuar")
        self.assertEqual(status, 200)
        self.assertEqual(dados["itens"][0]["chave"], chave)

        requisicao = urllib.request.Request(
            self.url + "/v1/historico/" + chave, method="DELETE",
        )
        with urllib.request.urlopen(requisicao, timeout=5) as resposta:
            self.assertEqual(resposta.status, 200)

    def test_vinculo_manual_e_identidade(self):
        status, dados = self._post("/v1/vinculos", {
            "tmdb_id": 603, "tipo": "movie", "provedor": "gama",
            "ref": {"id": "g1"}, "confianca": 0.9, "fonte": "teste-http",
        })
        self.assertEqual(status, 201)
        self.assertIn("gama", dados["provedores"])
        status, dados = self._get("/v1/identidade/movie/603")
        self.assertEqual(status, 200)
        self.assertTrue(dados["consistente"])

    def test_rota_inexistente(self):
        status, dados = self._get("/v1/nao-existe")
        self.assertEqual(status, 404)
        self.assertEqual(dados["erro"], "rota")

    def test_chave_de_api(self):
        self.config.api_chave = "segredo"
        status, _ = self._get("/v1/provedores")
        self.assertEqual(status, 401)
        status, dados = self._get("/v1/provedores", {"X-API-Key": "segredo"})
        self.assertEqual(status, 200)
        self.assertEqual(len(dados["provedores"]), 3)

    def test_progresso_rejeita_numeros_e_booleanos_invalidos(self):
        base = {"tmdb_id": 603, "tipo": "movie", "provedor": "alfa", "ref": {"id": "a1"}}
        for extra in (
            {"posicao": -1},
            {"posicao": "nan"},
            {"duracao": -5},
            {"concluido": "talvez"},
            {"tmdb_id": True},
        ):
            with self.subTest(extra=extra):
                status, dados = self._post("/v1/progresso", {**base, **extra})
                self.assertEqual(status, 400, dados)

    def test_tocar_rejeita_verificar_e_limite_invalidos(self):
        status, dados = self._get("/v1/tocar?tmdb_id=603&tipo=movie&verificar=talvez")
        self.assertEqual(status, 400, dados)
        status, dados = self._get("/v1/tocar?tmdb_id=603&tipo=movie&limite=0")
        self.assertEqual(status, 400, dados)

    def test_sonda_bloqueia_destino_privado(self):
        url = urllib.parse.quote("http://127.0.0.1/", safe="")
        status, dados = self._get("/v1/sonda?url=" + url)
        self.assertEqual(status, 400, dados)
        self.assertIn("privado", dados["mensagem"])

    def test_json_invalido(self):
        requisicao = urllib.request.Request(
            self.url + "/v1/progresso", data=b"{nao-e-json}",
            headers={"Content-Type": "application/json"}, method="POST",
        )
        try:
            urllib.request.urlopen(requisicao, timeout=5)
        except urllib.error.HTTPError as exc:
            self.assertEqual(exc.code, 400)
        else:
            self.fail("esperava 400")