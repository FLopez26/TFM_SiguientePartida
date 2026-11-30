"""Pruebas de POST /recomendaciones/grupo (api/grupo.py), con el Gold y el modelo de prueba de
test_api.py: un item-kNN de la librería servido con ml/modelo_mlflow.py.

    python -m pytest tests/test_grupo.py -q
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from api import bd, modelo
from api.grupo import combinar, puntos_persona
from api.main import crear_app
# Los fixtures de test_api.py (pytest los usa por su nombre al importarlos aquí)
from test_api import (AJUSTES, cliente, cumple_jugadores, motor_sqlite,  # noqa: F401
                      recomendador, ruta_gold)


def grupo(cliente, colecciones, modo="comprar", **resto) -> dict:
    personas = [{"coleccion": [{"bgg_id": b} for b in col]} for col in colecciones]
    r = cliente.post("/recomendaciones/grupo", json={"modo": modo, "personas": personas, **resto})
    assert r.status_code == 200, r.text
    return r.json()


def ids(respuesta: dict) -> list[int]:
    return [x["juego"]["bgg_id"] for x in respuesta["recomendaciones"]]


# --------------------------------------------------------------------------- cálculo
def test_puntos_por_posicion_con_los_suyos_arriba():
    puntos = puntos_persona({10: 5.0, 11: 3.0, 12: 0.0}, suyos={13}, candidatos=[10, 11, 12, 13])
    assert puntos == pytest.approx({13: 1.0, 10: 2 / 3, 11: 1 / 3})   # el 12 no le encaja: 0


def test_cada_persona_cuenta_igual_aunque_tenga_mas_juegos():
    # A reparte entre tres juegos; B solo conoce el 3. El 3 gana aunque para A sea el último
    a = {1: 1.0, 2: 2 / 3, 3: 1 / 3}
    b = {3: 1.0}
    assert [j for j, _ in combinar([a, b], [1, 2, 3], {})] == [3, 1, 2]


def test_los_empates_se_deshacen_por_popularidad():
    orden = combinar([{}, {}], [1, 2, 3], popularidad={1: 0.1, 2: 0.3, 3: 0.2})
    assert [j for j, _ in orden] == [2, 3, 1]


def test_un_juego_propio_se_puntua_con_el_resto_de_la_coleccion(recomendador):
    # En el item-kNN un juego no es vecino de sí mismo: tener Catan no suma a Catan
    ids_modelo, puntos, _ = recomendador.puntuar([{1: None, 2: None}, {2: None}])
    catan = list(ids_modelo).index(1)
    assert puntos[0, catan] == pytest.approx(puntos[1, catan])


# --------------------------------------------------------------------------- comprar
def test_comprar_no_recomienda_nada_que_tenga_alguien(cliente):
    d = grupo(cliente, [[1, 2], [4]], filtros={"jugadores": 2})
    assert d["recomendaciones"]
    assert not set(ids(d)) & {1, 2, 4}
    assert all(cumple_jugadores(b, 2) for b in ids(d))
    medias = [x["puntuacion"] for x in d["recomendaciones"]]
    assert medias == sorted(medias, reverse=True)
    for x in d["recomendaciones"]:
        assert [p["persona"] for p in x["personas"]] == [0, 1]
        assert all(0 <= p["puntos"] <= 1 and not p["lo_tiene"] for p in x["personas"])
        assert x["puntuacion"] == pytest.approx(sum(p["puntos"] for p in x["personas"]) / 2,
                                                abs=1e-3)


def test_el_porque_es_un_juego_de_esa_persona(cliente):
    colecciones = [[1, 2], [4]]
    d = grupo(cliente, colecciones)
    for x in d["recomendaciones"]:
        for p in x["personas"]:
            if p["porque"]:
                assert p["puntos"] > 0
                assert p["porque"]["bgg_id"] in colecciones[p["persona"]]


def test_sin_colecciones_salen_los_mas_populares(cliente):
    d = grupo(cliente, [[], [], []], k=3)
    assert ids(d) == [1, 3, 2]   # Catan, Pandemic, Carcassonne: los más valorados del modelo
    assert all(p["puntos"] == 0 and p["porque"] is None
               for x in d["recomendaciones"] for p in x["personas"])


# --------------------------------------------------------------------------- jugar
def test_jugar_elige_entre_los_juegos_del_grupo(cliente):
    d = grupo(cliente, [[1, 2], [2, 3], [4]], modo="jugar")
    assert set(ids(d)) == {1, 2, 3, 4}
    primero = d["recomendaciones"][0]
    assert primero["juego"]["bgg_id"] == 2   # lo tienen dos de los tres
    assert [p["lo_tiene"] for p in primero["personas"]] == [True, True, False]
    assert [p["puntos"] for p in primero["personas"]][:2] == [1.0, 1.0]
    assert all(p["porque"] is None for p in primero["personas"] if p["lo_tiene"])


def test_jugar_con_filtros_que_no_cumple_ninguno_da_lista_vacia(cliente):
    # Ninguno de los cuatro admite 5 jugadores
    d = grupo(cliente, [[1, 2], [2, 3], [4]], modo="jugar", filtros={"jugadores": 5})
    assert d["recomendaciones"] == [] and d["candidatos"] == 0


def test_los_excluidos_no_salen_en_ningun_modo(cliente):
    assert 3 not in ids(grupo(cliente, [[1], [4]], excluir=[3]))
    assert 3 not in ids(grupo(cliente, [[1, 3], [4]], modo="jugar", excluir=[3]))


def test_los_juegos_que_no_conoce_el_modelo_se_ignoran(cliente):
    d = grupo(cliente, [[1, 9, 11], [4]], modo="jugar")
    assert d["ignorados"] == [[9, 11], []]
    assert not set(ids(d)) & {9, 11}


# --------------------------------------------------------------------------- errores
@pytest.mark.parametrize("cuerpo", [
    {"modo": "comprar", "personas": [{"coleccion": []}]},                   # una sola persona
    {"modo": "comprar", "personas": [{"coleccion": []}] * 9},               # más de 8
    {"modo": "alquilar", "personas": [{"coleccion": []}] * 2},              # modo que no existe
    {"modo": "jugar", "personas": [{"coleccion": []}] * 2, "jugadores": 2},  # campo desconocido
    {"modo": "comprar", "personas": [{"coleccion": []}] * 2, "filtros": {"etiquetas": [999]}},
])
def test_peticiones_mal_hechas_dan_422(cliente, cuerpo):
    assert cliente.post("/recomendaciones/grupo", json=cuerpo).status_code == 422


def test_sin_modelo_da_503(ruta_gold, monkeypatch):
    def falla(ajustes):
        raise ValueError("MLflow no responde")
    monkeypatch.setattr(bd, "crear_motor", lambda ajustes: motor_sqlite(ruta_gold))
    monkeypatch.setattr(modelo, "cargar", falla)
    with TestClient(crear_app(AJUSTES)) as c:
        cuerpo = {"modo": "comprar", "personas": [{"coleccion": []}] * 2}
        assert c.post("/recomendaciones/grupo", json=cuerpo).status_code == 503