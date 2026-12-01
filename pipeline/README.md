# pipeline

Pipeline de datos en dos pasos: Bronze → Silver → Gold. Cada paso es un módulo que se ejecuta
desde la raíz del repositorio y deja su registro en `logs/` y en la consola.

| Archivo | Qué hace |
|---|---|
| `silver.py` | Bronze → Silver: tipos, nulos, duplicados, formato largo y seudonimización |
| `gold.py` | Silver → Gold: modelo relacional en CSV y carga en el esquema `gold` de MySQL |
| `rutas.py` | Rutas de las capas y elección del origen: Bronze si está descargado; si no, la muestra |
| `mysql.py` | Conexión a MySQL con los datos de `.env` |

## Uso

```bash
python -m pipeline.silver                    # Bronze si está descargado; si no, la muestra
python -m pipeline.silver --origen ejemplo   # fuerza la muestra (--origen bronze fuerza Bronze)
python -m pipeline.gold                      # CSV y carga en MySQL
python -m pipeline.gold --sin-mysql          # solo los CSV
```

Para cargar Gold en MySQL tiene que estar en marcha (`docker compose up -d mysql`) y hace falta
`MYSQL_PASSWORD` en `.env`. Los registros quedan en `logs/silver.log` y `logs/gold.log`.

Los dos pasos se pueden repetir siempre: cada ejecución reescribe su capa entera. Con el mismo
Bronze y la misma sal, Gold sale idéntico.

## Silver

Lee `data/bronze/` (o `data/ejemplo/`) y escribe en `data/silver/` cuatro Parquet y un informe
de calidad. Cada regla cuenta cuántas filas corrige, y el recuento queda en el log y en
`_informe_calidad.json`.

**Juegos** (`games.csv` → `juegos.parquet`)
- Columnas renombradas al español y con su tipo (texto, entero, decimal o booleano).
- `bgg_id` repetido: se queda la primera fila. `bgg_id` que no es un número: fuera.
- Textos sin espacios a los lados; un texto vacío pasa a nulo.
- Los ceros que en BGG significan "sin dato" pasan a nulo: año, peso, jugadores, duraciones,
  edades y dependencia del idioma.
- Un máximo menor que su mínimo (jugadores o duración según la comunidad) pasa a nulo.
- Los puestos de ranking que threnjen marca como "sin ranking" (21.926) pasan a nulo.
- Los números de jugadores buenos (`GoodPlayers`) pasan de texto a lista: "4+" cuenta como 4.

**Etiquetas** (→ `etiquetas.parquet`)
- De tablas anchas de ceros y unos a formato largo: una fila por juego y etiqueta, con su tipo.
- Cuatro tipos: categoría (las 8 columnas `Cat:` de `games.csv`), subcategoría, mecánica y
  tema. Se quitan los prefijos `Cat:` y `Theme_` y las etiquetas repetidas en un mismo juego.

**Valoraciones** (`user_ratings.csv` → `valoraciones.parquet`)
- Cada nombre de usuario se sustituye por su seudónimo al leerlo: el nombre real no sale de
  esta capa.
- Fuera: usuario vacío, `bgg_id` o nota que no son números, nota fuera de 1-10 y juegos que no
  están en el catálogo.
- Filas repetidas exactas: se queda una. El mismo usuario y juego con notas distintas: se
  promedian.
- Con unos 19 millones de filas se trabaja con arrays de NumPy y una sola ordenación, para no
  agotar la memoria.

**Ranking** (→ `ranking_2026.parquet`)
- `bgg_id` repetido: se queda la primera fila. Puesto vacío o menor que 1 y año 0: pasan a nulo.

**Validación.** Antes de escribir se comprueba que las claves son únicas, que las etiquetas y
las valoraciones apuntan a juegos que existen, que las notas están en 1-10 y que todos los
usuarios son seudónimos. Si algo falla, Silver termina con error y no escribe nada.

### Seudonimización

- HMAC-SHA256 del nombre de usuario con una sal secreta (`SAL_SEUDONIMOS` en `.env`), recortado
  a 16 caracteres hexadecimales. Viene de la librería (`siguiente_partida.seudonimizacion`).
- El seudónimo no se puede deshacer, y sin la sal tampoco se puede calcular a partir de un
  nombre para buscar a alguien en los datos. Si dos nombres dieran el mismo seudónimo, Silver se
  detiene.
- Con los datos reales la sal es obligatoria. La muestra, cuyos usuarios son inventados, usa una
  sal pública si no hay ninguna.
- Si se cambia la sal, cambian todos los seudónimos y el orden de los usuarios en Gold. Como la
  partición al azar sigue ese orden, las cifras del modelo pueden variar un poco: para
  reproducirlas hay que usar la misma sal.

## Gold

Lee `data/silver/` y escribe un CSV por tabla en `data/gold/`, con `_informe_gold.json`, y
después los carga en MySQL.

| Tabla | Clave | Qué guarda |
|---|---|---|
| `juego` | `bgg_id` | Catálogo completo, sin filtrar, con `nombre_es` (ver [`data/`](../data/)) |
| `etiqueta` | `id_etiqueta` | Categorías, subcategorías, mecánicas y temas, con id propio |
| `juego_etiqueta` | `bgg_id`, `id_etiqueta` | Etiquetas de cada juego |
| `juego_jugadores` | `bgg_id`, `n_jugadores` | Números de jugadores que recomienda la comunidad |
| `usuario` | `id_usuario` | Usuarios seudonimizados que pasan el filtro, con un id entero y su número de notas |
| `valoracion` | `id_usuario`, `bgg_id` | Notas filtradas, con las que se entrena y evalúa (CHECK de 1 a 10) |
| `ranking_2026` | `bgg_id` | Ranking del 12/11/2026, solo para la prueba aparte; sin clave foránea, porque incluye juegos que no están en el catálogo |

**Filtro de valoraciones.** Se quedan los usuarios con al menos 10 notas y los juegos con al
menos 5, repitiendo hasta que no cambia nada (al quitar juegos, algún usuario puede bajar de
10). Así cada usuario tiene notas suficientes para reservar el 20 % en la evaluación. Con los
datos reales quedan 18,3 millones de valoraciones de 224.558 usuarios sobre 21.924 juegos.

**Columnas con fuga de información.** Algunas columnas de `juego` las calcula BGG con todas las
valoraciones, incluidas las que el modelo tiene que acertar en el test, o las generan los mismos
usuarios: las notas de BGG (media, bayesiana y desviación), el número de valoraciones, los
rankings y los contadores de propietarios, interesados, deseados, comentarios y votos de
complejidad. Se quedan en `juego` para la ficha de cada juego, pero:
- llevan un comentario `FUGA` en MySQL;
- están en la constante `COLUMNAS_CON_FUGA` de `gold.py`, que importa `ml/datos.py`. Ese
  módulo no lee esas columnas y falla si alguna aparece como rasgo de un modelo.

**Carga en MySQL.**
- El esquema `gold` se regenera entero: se borran y se vuelven a crear las tablas, se cargan los
  CSV con `LOAD DATA LOCAL INFILE` y después se añaden las claves foráneas y los índices. Con
  los datos reales tarda alrededor de un minuto.
- Cualquier aviso de MySQL durante la carga se trata como error, y se comprueba que cada tabla
  tiene en MySQL las mismas filas que su CSV.
- No toca el esquema `app` (cuentas y listas de la web). Solo avisa si algún juego guardado por
  un usuario ya no está en el catálogo, porque `app` no tiene claves foráneas hacia `gold`.

**Validación.** Antes de escribir se comprueban las claves primarias, la integridad referencial,
los mínimos del filtro y que ningún texto supere el tamaño de su columna. La lista de nombres en
español también se valida (ver [`data/`](../data/)).

## Variables de entorno

| Variable | Valor por defecto | Para qué |
|---|---|---|
| `SAL_SEUDONIMOS` | (obligatoria con los datos reales) | Sal de la seudonimización |
| `MYSQL_HOST` | `127.0.0.1` | Servidor de MySQL |
| `MYSQL_PORT` | `3306` | Puerto |
| `MYSQL_USER` | `tfm` | Usuario del proyecto |
| `MYSQL_PASSWORD` | (obligatoria para cargar en MySQL) | Contraseña de ese usuario |