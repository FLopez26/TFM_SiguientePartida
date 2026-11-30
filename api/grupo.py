"""Recomendación para un grupo: POST /recomendaciones/grupo.

Dos modos, que el grupo elige en el frontal:
    comprar  juegos que no tiene nadie del grupo
    jugar    uno de los juegos que ya tienen entre todos, para jugar ahora

Cada persona cuenta lo mismo, tenga muchos juegos o pocos:
1. El modelo puntúa los candidatos con la colección de cada persona por separado. A diferencia
   de POST /recomendaciones, también puntúa los juegos que esa persona tiene: en el item-kNN un
   juego no es vecino de sí mismo, así que se puntúa solo con el resto de su colección.
2. Cada persona reparte puntos de 0 a 1 según la posición de cada juego en su lista (Borda): 1
   a los juegos que tiene (el modelo binario cuenta cada juego de la colección como uno que le
   gusta) y, después, menos cuanto más abajo. Lo que el modelo no relaciona con nada suyo se
   queda en 0.
3. Se ordena por la media de los puntos de todos; los empates, por popularidad.

Se reparte por posición y no con la puntuación del modelo, porque la puntuación crece con el
tamaño de la colección y quien tuviera más juegos pesaría más.
"""
from __future__ import annotations

import logging
import time
from collections.abc import Iterable

import numpy as np
from fastapi import APIRouter, HTTPException, Request
from sqlalchemy.engine import Connection

from api import consultas
from api.bd import Conexion
from api.esquemas import EncajePersona, PeticionGrupo, RecomendacionGrupo, RespuestaGrupo
from api.modelo import Recomendador
from api.recomendaciones import recomendador_cargado

log = logging.getLogger("api.grupo")

router = APIRouter(tags=["recomendaciones"])


def puntos_persona(puntuacion: dict[int, float], suyos: set[int],
                   candidatos: Iterable[int]) -> dict[int, float]:
    """Puntos de 0 a 1 de una persona para cada candidato, por posición: primero los suyos,
    empatados arriba con 1, y luego el resto de más a menos puntuación del modelo. Los que no
    tienen puntuación (el modelo no los relaciona con nada suyo) no aparecen: valen 0."""
    candidatos = sorted(candidatos)
    arriba = [b for b in candidatos if b in suyos]
    resto = sorted((b for b in candidatos if b not in suyos and puntuacion.get(b, 0) > 0),
                   key=lambda b: (-puntuacion[b], b))
    total = len(arriba) + len(resto)
    puntos = dict.fromkeys(arriba, 1.0)
    for posicion, b in enumerate(resto, start=len(arriba)):
        puntos[b] = 1 - posicion / total
    return puntos


def combinar(puntos: list[dict[int, float]], candidatos: Iterable[int],
             popularidad: dict[int, float]) -> list[tuple[int, float]]:
    """(bgg_id, media de los puntos de todas las personas), de mayor a menor media. Los empates
    se deshacen por popularidad, como en el modelo, y si no, por bgg_id."""
    medias = [(b, sum(p.get(b, 0.0) for p in puntos) / len(puntos)) for b in candidatos]
    return sorted(medias, key=lambda x: (-x[1], -popularidad.get(x[0], 0.0), x[0]))


def calcular_grupo(rec: Recomendador, c: Connection, peticion: PeticionGrupo) -> RespuestaGrupo:
    inicio = time.perf_counter()
    excluir = set(peticion.excluir)
    colecciones = [{j.bgg_id: j.nota for j in p.coleccion} for p in peticion.personas]
    ignorados = [sorted(b for b in col if b not in rec.juegos) for col in colecciones]
    # Como en calcular(): los excluidos no cuentan para el perfil aunque estén en la colección
    perfiles = [{b: n for b, n in col.items() if b in rec.juegos and b not in excluir}
                for col in colecciones]
    de_alguien = set().union(*colecciones)

    if peticion.filtros.hay_filtros():
        try:
            permitidos = consultas.candidatos(c, peticion.filtros) & rec.juegos
        except consultas.EtiquetasDesconocidas as e:
            raise HTTPException(status_code=422, detail=str(e)) from None
    else:
        permitidos = set(rec.juegos)
    if peticion.modo == "comprar":
        candidatos = permitidos - de_alguien - excluir
    else:
        candidatos = (permitidos & de_alguien) - excluir

    recomendaciones: list[RecomendacionGrupo] = []
    if candidatos:
        ids, puntuaciones, desempate = rec.puntuar(perfiles)
        popularidad = dict(zip(ids.tolist(), desempate.tolist()))
        puntos = []
        for fila, perfil in zip(puntuaciones, perfiles):
            positivos = np.flatnonzero(fila > 0)
            puntuacion = dict(zip(ids[positivos].tolist(), fila[positivos].tolist()))
            puntos.append(puntos_persona(puntuacion, set(perfil), candidatos))
        mejores = combinar(puntos, candidatos, popularidad)[:peticion.k]

        elegidos = [b for b, _ in mejores]
        porques = [rec.explicar(perfil, elegidos) for perfil in perfiles]   # por persona
        juegos = consultas.resumenes(c, {*elegidos, *(b for fila in porques for b in fila if b)})
        for orden, (b, media) in enumerate(mejores):
            juego = juegos.get(b)
            if juego is None:   # el modelo es de un Gold anterior y el juego ya no está
                log.warning("Grupo: el juego %d no está en gold.juego", b)
                continue
            personas = []
            for i, coleccion in enumerate(colecciones):
                lo_tiene = b in coleccion
                p = puntos[i].get(b, 0.0)
                porque = None if lo_tiene or p == 0 else juegos.get(porques[i][orden])
                personas.append(EncajePersona(persona=i, lo_tiene=lo_tiene, puntos=round(p, 3),
                                              porque=porque))
            recomendaciones.append(RecomendacionGrupo(
                posicion=len(recomendaciones) + 1, juego=juego, puntuacion=round(media, 4),
                personas=personas))

    log.info("Grupo (%s): %d personas con %s juegos, %d excluidos, filtros %s, %d candidatos, "
             "%d recomendados en %.0f ms", peticion.modo, len(perfiles),
             "/".join(str(len(p)) for p in perfiles), len(excluir),
             peticion.filtros.model_dump(exclude_defaults=True) or "ninguno", len(candidatos),
             len(recomendaciones), (time.perf_counter() - inicio) * 1000)
    return RespuestaGrupo(recomendaciones=recomendaciones, candidatos=len(candidatos),
                          ignorados=ignorados, modelo_version=rec.version)


@router.post("/recomendaciones/grupo", response_model=RespuestaGrupo,
             responses={503: {"description": "El modelo no está cargado"}})
def recomendar_grupo(peticion: PeticionGrupo, c: Conexion, request: Request) -> RespuestaGrupo:
    return calcular_grupo(recomendador_cargado(request), c, peticion)