# scripts

Scripts que se ejecutan a mano, desde la raíz del repositorio, cuando hacen falta. No forman
parte del pipeline ni de la aplicación.

| Script | Qué hace | Cuándo |
|---|---|---|
| `descargar_bronze.py` | Descarga los datos completos en `data/bronze/` | Solo para trabajar con los datos reales, una vez |
| `crear_ejemplo.py` | Crea la muestra sintética de `data/ejemplo/` a partir de Bronze | Solo para regenerar la muestra |
| `comprobar_paquete.py` | Revisa que el paquete de PyPI solo lleva la librería, su licencia y su descripción | Antes de subir cada versión |

## `descargar_bronze.py`

```bash
python scripts/descargar_bronze.py            # descarga solo lo que falte
python scripts/descargar_bronze.py --forzar   # vuelve a descargarlo todo
```

- Descarga el dataset de Kaggle `threnjen/board-games-database-from-boardgamegeek`, con la
  versión 4 fijada, en `data/bronze/kaggle_threnjen/`, y el ranking de BGG del 12/11/2026
  (repositorio beefsack/bgg-ranking-historicals) en `data/bronze/bgg_ranks/`.
- No cambia ningún valor. Comprueba que están los ficheros y las columnas que necesita el
  pipeline y escribe `data/bronze/_manifiesto.json` con la versión y el tamaño, el SHA-256 y las
  filas de cada fichero.
- Necesita `KAGGLE_API_TOKEN` en `.env`, que se genera en kaggle.com/settings (*API* →
  *Generate New Token*). Si Kaggle lo rechaza, el script lo dice; si cambió la versión del
  dataset, pide repetir con `--forzar`.
- `user_ratings.csv` trae los nombres de usuario reales: `data/bronze/` no se sube al
  repositorio.
- Registro en `logs/descarga_bronze.log`.

## `crear_ejemplo.py`

```bash
python scripts/crear_ejemplo.py               # necesita Bronze descargado
```

Escribe `data/ejemplo/` con los mismos ficheros, carpetas y columnas que Bronze:

- **Catálogo real:** los 300 juegos con más valoraciones. Sus filas de `games.csv`,
  `mechanics.csv`, `themes.csv`, `subcategories.csv` y del ranking se copian sin cambios.
- **Valoraciones inventadas**, para 2.000 usuarios ficticios:
  1. cada usuario recibe unos gustos al azar por las 8 categorías de BGG y una complejidad
     preferida;
  2. elige qué juegos valora con una probabilidad que sube con la popularidad real del juego y
     con lo que encaja con sus gustos;
  3. la nota parte de la nota media real del juego, más un sesgo propio del usuario, un término
     de afinidad y ruido, y se redondea como lo haría una persona (sobre todo a enteros).
- Del `user_ratings.csv` real solo lee la columna de notas, para copiar cómo se escriben ("8" u
  "8.0"). No guarda nada de ese fichero.

Los parámetros son constantes al principio del script y quedan guardados en el manifiesto de la
muestra:

| Constante | Valor | Qué controla |
|---|---|---|
| `N_JUEGOS` | 300 | Juegos del catálogo |
| `N_USUARIOS` | 2.000 | Usuarios inventados |
| `MEDIANA_VAL_USUARIO`, `MIN_VAL_USUARIO`, `MAX_VAL_USUARIO` | 25, 10, 150 | Cuántas notas pone cada usuario |
| `POTENCIA_POP` | 0,7 | Cuánto pesa la popularidad real al elegir juegos |
| `PESO_AFINIDAD` | 1,5 | Cuánto pesan los gustos del usuario al elegir juegos |
| `SEMILLA` | 2026 | Semilla: con la misma, sale la misma muestra |

Registro en `logs/crear_ejemplo.log`. Qué es la muestra y cuándo se usa: [`data/`](../data/).

## `comprobar_paquete.py`

```bash
python -m build
python scripts/comprobar_paquete.py
```

Lee la versión de `pyproject.toml` y abre los dos ficheros de `dist/`: el sdist (`.tar.gz`) y el
wheel (`.whl`). Si encuentra algo que no sea el código de `src/siguiente_partida/`, su licencia,
la descripción de PyPI (`src/README.md`) o los metadatos del paquete (un `.env`, datos, tests,
código de `ml/` o `pipeline/`...), lo lista y termina con error. Escribe por pantalla, sin
fichero de registro.

Es uno de los pasos antes de subir una versión a PyPI. Como cada versión se sube una sola vez,
un fallo después de subir obliga a publicar otra. Los pasos, en orden:

1. `python -m build` y `twine check dist/*`.
2. `python scripts/comprobar_paquete.py`.
3. Instalar el wheel en un entorno limpio y pasarle los tests de la librería.
4. `twine upload dist/*`, con un token de PyPI limitado al proyecto, que no se guarda en el
   repositorio.
5. Instalar desde PyPI, repetir los tests y marcar el commit con la etiqueta `vX.Y.Z`.

Más sobre la librería en [`src/`](../src/).