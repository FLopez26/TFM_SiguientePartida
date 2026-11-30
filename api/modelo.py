"""Recomendador de producción, cargado de MLflow por su alias.

Al arrancar, la API pregunta a MLflow qué versión tiene el alias "produccion" y carga esa
versión. Así la versión que muestra /salud es seguro la cargada, aunque se mueva el alias
mientras la API está en marcha. Para usar otra versión: mover el alias y reiniciar la API.

El modelo es el de ml/modelo_mlflow.py: MLflow guarda ese código junto a los vecinos (.npz) y
lo ejecuta al cargarlo. Por eso aquí hace falta la librería siguiente-partida instalada.
"""
from __future__ import annotations

import logging
import ntpath
import os
import tempfile
import time
from dataclasses import dataclass

# Antes de importar mlflow: sin estadísticas de uso ni mensajes en cada arranque
os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")
os.environ.setdefault("MLFLOW_ENABLE_ARTIFACTS_PROGRESS_BAR", "false")   # sin barra al descargar

import mlflow  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
import requests  # noqa: E402
from mlflow.exceptions import MlflowException  # noqa: E402
from mlflow.models import Model  # noqa: E402
from mlflow.pyfunc import PyFuncModel  # noqa: E402
from mlflow.tracking import MlflowClient  # noqa: E402
from scipy import sparse  # noqa: E402

from api.config import ALIAS, NOMBRE_REGISTRO, Ajustes  # noqa: E402

log = logging.getLogger("api.modelo")

NOTA_POR_DEFECTO = 7.0   # la misma que ml/modelo_mlflow.py: si la persona no ha puesto notas


@dataclass(frozen=True)
class Recomendador:
    modelo: PyFuncModel
    version: str              # versión del registro de MLflow
    variante: str             # p. ej. item_knn-binaria-k10
    juegos: frozenset[int]    # juegos que conoce el modelo (los que tienen notas en Gold)

    def recomendar(self, coleccion: pd.DataFrame, k: int = 10) -> pd.DataFrame:
        """coleccion: bgg_id, nota (opcional) y excluir (opcional); ver ml/modelo_mlflow.py.
        Devuelve posicion, bgg_id, puntuacion y porque_bgg_id."""
        return self.modelo.predict(coleccion, params={"k": k})

    # Para el grupo (api/grupo.py) hace falta lo que hay dentro del modelo: puntuar todos los
    # juegos, también los del propio perfil, que recomendar() siempre quita. Se usa el
    # recomendador de la librería que lleva dentro el modelo de MLflow (ml/modelo_mlflow.py)
    def _matriz(self, perfiles: list[dict[int, float | None]]) -> sparse.csr_matrix:
        """Una fila por perfil (bgg_id -> nota o None) y una columna por juego del modelo. Las
        notas que faltan se rellenan como en ml/modelo_mlflow.py."""
        interno = self.modelo.unwrap_python_model()
        filas, columnas, notas = [], [], []
        for i, perfil in enumerate(perfiles):
            puestas = [n for n in perfil.values() if n is not None]
            por_defecto = float(np.mean(puestas)) if puestas else NOTA_POR_DEFECTO
            for bgg_id, nota in perfil.items():
                if bgg_id in interno.posicion.index:
                    filas.append(i)
                    columnas.append(int(interno.posicion[bgg_id]))
                    notas.append(por_defecto if nota is None else nota)
        return sparse.csr_matrix((np.array(notas, dtype=np.float32), (filas, columnas)),
                                 shape=(len(perfiles), len(interno.ids)))

    def puntuar(self, perfiles: list[dict[int, float | None]]
                ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Puntuación de cada juego del modelo para cada perfil, sin quitar nada. En el item-kNN
        un juego no es vecino de sí mismo, así que un juego del perfil se puntúa solo con el
        resto del perfil. Devuelve (bgg_id de cada columna, puntuaciones con una fila por
        perfil, popularidad para desempatar)."""
        interno = self.modelo.unwrap_python_model()
        puntos = interno.modelo.puntuar(self._matriz(perfiles))
        return interno.ids, puntos, interno.modelo.desempate_

    def explicar(self, perfil: dict[int, float | None], juegos: list[int]) -> list[int | None]:
        """Para cada juego, el del perfil que más aporta a su puntuación ("porque tienes X"), o
        None si no aporta ninguno. Solo el item-kNN sabe explicarlo; con otro modelo, todo None."""
        interno = self.modelo.unwrap_python_model()
        if not juegos or not hasattr(interno.modelo, "explicar"):
            return [None] * len(juegos)
        columnas = interno.posicion[juegos].to_numpy()
        mejores = interno.modelo.explicar(self._matriz([perfil]), columnas)
        return [int(interno.ids[m]) if m >= 0 else None for m in mejores]


def corregir_ruta_del_codigo(carpeta_modelo: str) -> bool:
    """Deja el MLmodel descargado listo para cargarse en cualquier sistema. True si lo cambia.
    """
    mlmodel = Model.load(carpeta_modelo)
    pyfunc = mlmodel.flavors.get("python_function", {})
    ruta = pyfunc.get("model_code_path")
    if not ruta or ntpath.basename(ruta) == ruta:   # ntpath corta por "\" y por "/"
        return False
    pyfunc["model_code_path"] = ntpath.basename(ruta)
    mlmodel.save(os.path.join(carpeta_modelo, "MLmodel"))
    log.info("Modelo: código en %s (en el MLmodel ponía %s)", pyfunc["model_code_path"], ruta)
    return True


def cargar(ajustes: Ajustes) -> Recomendador:
    inicio = time.perf_counter()
    uri = ajustes.mlflow_uri
    # Comprobación rápida: si MLflow no está arrancado, su cliente reintentaría durante minutos
    try:
        requests.get(f"{uri}/health", timeout=5).raise_for_status()
    except requests.RequestException as e:
        raise ValueError(f"MLflow no responde en {uri} ({e.__class__.__name__}). "
                         "Arráncalo con: docker compose up -d mlflow") from None
    mlflow.set_tracking_uri(uri)
    logging.getLogger("mlflow").setLevel(logging.WARNING)

    try:
        version = MlflowClient().get_model_version_by_alias(NOMBRE_REGISTRO, ALIAS)
    except MlflowException:
        raise ValueError(f"MLflow no tiene el modelo {NOMBRE_REGISTRO} con el alias '{ALIAS}': "
                         "ejecuta python -m ml.produccion") from None
    # Se descarga primero para poder corregir el MLmodel antes de cargarlo. Al cargarlo, los
    # vecinos pasan a memoria y la carpeta temporal ya no hace falta
    with tempfile.TemporaryDirectory(prefix="modelo_", ignore_cleanup_errors=True) as tmp:
        carpeta = mlflow.artifacts.download_artifacts(
            artifact_uri=f"models:/{NOMBRE_REGISTRO}/{version.version}", dst_path=tmp)
        corregir_ruta_del_codigo(carpeta)
        modelo = mlflow.pyfunc.load_model(carpeta)
    rec = Recomendador(
        modelo=modelo,
        version=version.version,
        variante=version.tags.get("variante", "desconocida"),
        juegos=frozenset(modelo.unwrap_python_model().ids.tolist()),
    )

    # Comprobación: con una colección vacía tiene que devolver los más populares
    prueba = rec.recomendar(pd.DataFrame({"bgg_id": pd.Series([], dtype="int64")}), k=3)
    if len(prueba) != 3:
        raise ValueError(f"El modelo cargado devuelve {len(prueba)} juegos en vez de 3")
    log.info("Modelo: %s versión %s (alias '%s', %s) con %s juegos, cargado en %.1f s",
             NOMBRE_REGISTRO, rec.version, ALIAS, rec.variante,
             f"{len(rec.juegos):,}".replace(",", "."), time.perf_counter() - inicio)
    return rec