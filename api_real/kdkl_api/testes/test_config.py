"""Testes da compatibilidade dos prefixos de ambiente."""

from __future__ import annotations

import os
import unittest
from unittest.mock import patch

from kdkl_api.config import Configuracao
from kdkl_api.erros import ErroConfiguracao


class TestConfiguracao(unittest.TestCase):
    def test_prefixo_kdkl_tem_prioridade_e_legado_continua_aceito(self) -> None:
        with patch.dict(os.environ, {"API_UNIFICADA_PORTA": "8788"}, clear=True):
            self.assertEqual(Configuracao.de_ambiente().porta, 8788)

        with patch.dict(
            os.environ,
            {"API_UNIFICADA_PORTA": "8788", "KDKL_PORTA": "8789"},
            clear=True,
        ):
            self.assertEqual(Configuracao.de_ambiente().porta, 8789)

    def test_validar_rejeita_provedor_desconhecido(self) -> None:
        with self.assertRaises(ErroConfiguracao):
            Configuracao(preferencia=("alfa",)).validar()

    def test_validar_rejeita_timeout_negativo(self) -> None:
        with self.assertRaises(ErroConfiguracao):
            Configuracao(timeout_rede=-1).validar()


if __name__ == "__main__":
    unittest.main()
