# data

Datos del proyecto, por capas: Bronze (tal como llegan), Silver (limpios) y Gold (modelo
relacional). En el repositorio solo están la muestra sintética y la lista de nombres en
español; el resto se genera al ejecutar y está en `.gitignore`.

| Ruta | ¿En el repositorio? | Qué es | Lo crea |
|---|---|---|---|
| `bronze/` | Vacía | Datos completos, tal como llegan | [`scripts/descargar_bronze.py`](../scripts/) |
| `ejemplo/` | Sí (2,2 MB) | Muestra sintética con la misma estructura que Bronze | [`scripts/crear_ejemplo.py`](../scripts/) |
| `silver/` | No | Datos limpios y seudonimizados, en Parquet | `python -m pipeline.silver` |
| `gold/` | No | Las tablas de Gold en CSV (también se cargan en MySQL) | `python -m pipeline.gold` |
| `nombres_es.csv` | Sí | Títulos de la edición española de 113 juegos | A mano |

Las reglas de limpieza y el modelo de Gold están en [`pipeline/`](../pipeline/). Docker no lee
esta carpeta: la API lee Gold de MySQL.

## Bronze

Dos fuentes, cada una en su carpeta:

- `kaggle_threnjen/`: el dataset de Kaggle
  [*Board Games Database from BoardGameGeek*](https://www.kaggle.com/datasets/threnjen/board-games-database-from-boardgamegeek),
  versión 4 fijada. Se descarga entero; el pipeline usa `games.csv` (21.925 juegos),
  `mechanics.csv`, `themes.csv`, `subcategories.csv` y `user_ratings.csv` (unos 19 millones de
  valoraciones).
- `bgg_ranks/2026-11-12.csv`: la foto del ranking de BGG de ese día, del repositorio
  [beefsack/bgg-ranking-historicals](https://github.com/beefsack/bgg-ranking-historicals). Solo
  se usa en la prueba aparte con el ranking de 2026.

`_manifiesto.json` guarda la versión y, de cada fichero, el tamaño, el SHA-256, las columnas y
el número de filas. El pipeline solo usa Bronze si existe ese manifiesto, es decir, si la
descarga terminó.

`user_ratings.csv` trae los nombres de usuario reales de BGG. Por eso Bronze no se sube nunca y
los nombres se sustituyen por seudónimos al pasar a Silver.

## Muestra sintética (`ejemplo/`)

Permite ejecutar el pipeline, el modelo, los tests y Docker sin cuenta de Kaggle y sin
compartir valoraciones reales.

- **Misma estructura que Bronze:** las mismas carpetas, ficheros y columnas, con su propio
  `_manifiesto.json`, que guarda también los parámetros y la semilla con que se creó.
- **Catálogo real:** los 300 juegos con más valoraciones en BGG. Sus filas de `games.csv`,
  `mechanics.csv`, `themes.csv`, `subcategories.csv` y del ranking se copian sin cambiar ningún
  valor.
- **Valoraciones inventadas:** 2.000 usuarios ficticios (`ejemplo_00001`, ...) con 63.890 notas,
  entre 10 y 150 por usuario (mediana de 25). Cada usuario recibe unos gustos al azar por
  categoría y complejidad, valora con más probabilidad los juegos populares y los que encajan
  con esos gustos, y su nota parte de la nota media real del juego. Del `user_ratings.csv` real
  no se guarda nada.
- Las columnas agregadas de `games.csv` (nota media, número de valoraciones...) son las reales
  de BGG, así que no cuadran con las valoraciones inventadas.

Cuándo se usa:

- Sola, si Bronze está vacío. Con `python -m pipeline.silver --origen ejemplo` se usa aunque
  haya Bronze.
- Sin `SAL_SEUDONIMOS` en `.env`, Silver le aplica una sal pública y lo avisa en el log, porque
  sus usuarios son inventados. Con los datos reales la sal es obligatoria.
- Las cifras del modelo no son las reales: el log lo avisa y la etiqueta `datos` de MLflow lo
  indica. Con 300 juegos se prueban 18 variantes en vez de 20 (no caben 400 vecinos).

Para regenerarla hace falta Bronze: `python scripts/crear_ejemplo.py`. Con la misma semilla sale
la misma muestra.

Lo que la muestra copia del dataset y del ranking conserva sus condiciones de uso (el dataset
tiene licencia CC BY-SA 3.0); ver la [licencia del proyecto](../README.md#licencia).

## Silver (`silver/`)

| Fichero | Contenido |
|---|---|
| `juegos.parquet` | Una fila por juego, con las columnas en español y su tipo |
| `etiquetas.parquet` | Categorías, subcategorías, mecánicas y temas en formato largo (`bgg_id`, `tipo`, `etiqueta`) |
| `valoraciones.parquet` | (`usuario`, `bgg_id`, `nota`), con el usuario ya seudonimizado |
| `ranking_2026.parquet` | El ranking del 12/11/2026, limpio |
| `_informe_calidad.json` | Filas de entrada y salida de cada tabla y cuántas filas corrigió cada regla |

## Gold (`gold/`)

Un CSV por cada tabla de Gold (`juego`, `etiqueta`, `juego_etiqueta`, `juego_jugadores`,
`usuario`, `valoracion` y `ranking_2026`) y `_informe_gold.json`. Son las mismas tablas que se
cargan en el esquema `gold` de MySQL. El modelo lee los CSV de forma predeterminada (o MySQL,
con `--origen mysql`) y la API lee MySQL.

Con los datos reales, `valoracion` queda con 18,3 millones de notas de 224.558 usuarios sobre
21.924 juegos; `juego` es el catálogo completo (21.925).

## Nombres en español (`nombres_es.csv`)

Lista propia, revisada a mano, con el título de la edición española de los juegos que en España
se venden con otro nombre (*¡Aventureros al Tren!*, *Código Secreto*, *Los Castillos de
Borgoña*...) y de juegos tradicionales (*Ajedrez*, *Damas*, *Dominó*...). Gold la usa para
rellenar `juego.nombre_es`; en el resto de juegos queda vacío.

| Columna | Qué es |
|---|---|
| `bgg_id` | Id del juego en BGG, comprobado con el ranking del 12/11/2026 |
| `nombre_bgg` | Nombre en BGG. Solo sirve para revisar la lista |
| `nombre_es` | Título en español |

- Gold falla si la lista tiene errores: ids repetidos o que no son números, nombres vacíos o con
  espacios sobrantes, o un `nombre_es` igual al de BGG.
- Los juegos que no están en el catálogo se ignoran (con la muestra, 55 de los 113).
- Si un juego se llama en el catálogo distinto de `nombre_bgg`, se apunta en el log por si el id
  estuviera mal. Con los datos reales pasa en 12, que son cambios de nombre en BGG
  (*Exit* → *EXIT*...).

Para cambiar o añadir un título: se edita el CSV (UTF-8, separado por comas) y se vuelve a
ejecutar `python -m pipeline.gold`.