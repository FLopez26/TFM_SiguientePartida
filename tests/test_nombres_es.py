"""Pruebas de los nombres en español de los juegos: la lista (data/nombres_es.csv), su entrada
en Gold y la API (búsqueda, respuestas y chat), con el Gold de prueba de test_api.py.

    python -m pytest tests/test_nombres_es.py -q
"""
from __future__ import annotations

import pandas as pd
import pytest

from api.agente import _buscar, _titulo
from api.esquemas import JuegoResumen
from pipeline.gold import NOMBRES_ES, anadir_nombres_es, columnas, leer_nombres_es
# Los fixtures de test_api.py (pytest los usa por su nombre al importarlos aquí)
from test_api import cliente, motor_sqlite, recomendador, ruta_gold  # noqa: F401

CABECERA = "bgg_id,nombre_bgg,nombre_es\n"


def escribir(tmp_path, filas: str, cabecera: str = CABECERA):
    ruta = tmp_path / "nombres_es.csv"
    ruta.write_text(cabecera + filas, encoding="utf-8")
    return ruta


def catalogo() -> pd.DataFrame:
    """Silver de juguete: las columnas de gold.juego menos nombre_es, más una que Gold no usa."""
    juegos = pd.DataFrame({c: [None] * 3 for c in columnas("juego") if c != "nombre_es"})
    juegos["bgg_id"] = [13, 9209, 84876]
    juegos["nombre"] = ["Catan", "Ticket to Ride", "The Castles of Burgundy"]
    juegos["buenos_n_jugadores"] = [[3, 4], [2, 3, 4], [2]]
    return juegos


# --------------------------------------------------------------------------- la lista del repositorio
def test_la_lista_del_repositorio_es_valida():
    nombres = leer_nombres_es(NOMBRES_ES)
    assert len(nombres) >= 100
    assert nombres["bgg_id"].dtype == "int64"
    fila = nombres.set_index("bgg_id").loc[84876]
    assert (fila["nombre_bgg"], fila["nombre_es"]) == ("The Castles of Burgundy",
                                                      "Los Castillos de Borgoña")


# --------------------------------------------------------------------------- comprobaciones
@pytest.mark.parametrize("filas, error", [
    ("9209,Ticket to Ride,¡Aventureros al Tren!\n9209,Ticket to Ride,Otro\n", "repetidos"),
    ("abc,Ticket to Ride,¡Aventureros al Tren!\n", "número entero"),
    ("0,Ticket to Ride,¡Aventureros al Tren!\n", "número entero"),
    ("9209,Ticket to Ride,\n", "vacío"),
    ("9209,Ticket to Ride, ¡Aventureros al Tren!\n", "espacios"),
    ("9209,Ticket to Ride,Ticket to Ride\n", "sobra"),
    (f"9209,Ticket to Ride,{'x' * 501}\n", "500"),
])
def test_rechaza_una_lista_con_errores(tmp_path, filas, error):
    with pytest.raises(ValueError, match=error):
        leer_nombres_es(escribir(tmp_path, filas))


def test_rechaza_otras_columnas(tmp_path):
    ruta = escribir(tmp_path, "9209,¡Aventureros al Tren!\n", cabecera="bgg_id,nombre_es\n")
    with pytest.raises(ValueError, match="columnas"):
        leer_nombres_es(ruta)


def test_sin_lista_falla(tmp_path):
    with pytest.raises(FileNotFoundError):
        leer_nombres_es(tmp_path / "no_existe.csv")


def test_un_nombre_con_comas_entre_comillas(tmp_path):
    ruta = escribir(tmp_path, '9209,Ticket to Ride,"Trenes, vías y estaciones"\n')
    assert leer_nombres_es(ruta)["nombre_es"].tolist() == ["Trenes, vías y estaciones"]


# --------------------------------------------------------------------------- entrada en Gold
def test_anade_nombre_es_en_su_sitio_y_vacio_si_no_esta_en_la_lista():
    nombres = pd.DataFrame({"bgg_id": [9209, 84876],
                            "nombre_bgg": ["Ticket to Ride", "The Castles of Burgundy"],
                            "nombre_es": ["¡Aventureros al Tren!", "Los Castillos de Borgoña"]})
    juego = anadir_nombres_es(catalogo(), nombres, {})
    assert list(juego.columns) == columnas("juego")
    assert juego["bgg_id"].tolist() == [13, 9209, 84876]   # mismo orden que el catálogo
    assert pd.isna(juego.loc[0, "nombre_es"])
    assert juego["nombre_es"].tolist()[1:] == ["¡Aventureros al Tren!", "Los Castillos de Borgoña"]


def test_informa_de_los_que_no_estan_y_de_los_nombres_distintos(caplog):
    nombres = pd.DataFrame({"bgg_id": [9209, 84876, 999999],
                            "nombre_bgg": ["Ticket to Ride", "Castles of Burgundy", "Juego nuevo"],
                            "nombre_es": ["¡Aventureros al Tren!", "Los Castillos de Borgoña", "Nuevo"]})
    informe: dict = {}
    with caplog.at_level("INFO", logger="gold"):
        juego = anadir_nombres_es(catalogo(), nombres, informe)
    assert informe["nombres_es"] == {"en_lista": 3, "en_catalogo": 2,
                                     "fuera_del_catalogo": [999999], "nombre_distinto": [84876]}
    assert "«Castles of Burgundy» en la lista y «The Castles of Burgundy»" in caplog.text
    # Un nombre distinto solo se avisa: el nombre en español se pone igual
    assert juego.set_index("bgg_id").loc[84876, "nombre_es"] == "Los Castillos de Borgoña"
    assert 999999 not in juego["bgg_id"].tolist()


# --------------------------------------------------------------------------- API
def buscar(cliente, q: str) -> list[int]:
    r = cliente.get("/juegos", params={"q": q})
    assert r.status_code == 200, r.text
    return [j["bgg_id"] for j in r.json()]


def test_buscar_tambien_por_el_nombre_en_espanol(cliente):
    r = cliente.get("/juegos", params={"q": "secreto"}).json()
    assert [(j["bgg_id"], j["nombre"], j["nombre_es"]) for j in r] == [
        (6, "Codenames", "Código Secreto")]
    assert buscar(cliente, "codenames") == [6]                  # y por el de BGG


def test_buscar_ordena_igual_con_los_dos_nombres(cliente):
    # "Pandemia" es exacto y va antes que "La pandemia zombi", más valorado pero que solo lo
    # contiene; Pandemic no contiene "pandemia"
    assert buscar(cliente, "pandemia") == [9, 7]
    # Sin nombre en español no se descolocan: Pandemic empieza por "pandem" y es el más valorado
    assert buscar(cliente, "pandem") == [3, 9, 7]


def test_las_respuestas_traen_el_nombre_en_espanol(cliente):
    assert cliente.get("/juegos/6").json()["nombre_es"] == "Código Secreto"
    assert cliente.get("/juegos/1").json()["nombre_es"] is None
    d = cliente.post("/recomendaciones", json={"k": 5}).json()
    juegos = {x["juego"]["bgg_id"]: x["juego"]["nombre_es"] for x in d["recomendaciones"]}
    assert juegos[6] == "Código Secreto" and juegos[1] is None


def test_el_chat_encuentra_los_juegos_por_su_nombre_en_espanol(ruta_gold):
    with motor_sqlite(ruta_gold).connect() as c:
        encontrados, faltan = _buscar(c, ["Código Secreto", "Juego Inventado"])
    assert [j.bgg_id for j in encontrados] == [6]
    assert faltan == ["Juego Inventado"]


@pytest.mark.parametrize("nombre_es, anio, titulo", [
    ("Los Castillos de Borgoña", 2011, "Los Castillos de Borgoña (The Castles of Burgundy, 2011)"),
    ("Los Castillos de Borgoña", None, "Los Castillos de Borgoña (The Castles of Burgundy)"),
    (None, 2011, "The Castles of Burgundy (2011)"),
    (None, None, "The Castles of Burgundy"),
])
def test_gemini_recibe_primero_el_nombre_en_espanol(nombre_es, anio, titulo):
    juego = JuegoResumen(bgg_id=84876, nombre="The Castles of Burgundy", nombre_es=nombre_es,
                         anio=anio, imagen_url=None)
    assert _titulo(juego) == titulo