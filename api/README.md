# api

API de Siguiente Partida, en FastAPI. Lee el catálogo del esquema `gold` de MySQL, guarda las
cuentas y sus listas en el esquema `app` y carga el recomendador de MLflow por su alias
`produccion`. Sirve el catálogo, las recomendaciones (con filtros), el modo grupo, las cuentas y
el chat con Gemini.

No importa nada de `ml/` ni de `pipeline/`: en Docker solo hacen falta esta carpeta y la
librería `siguiente-partida` de PyPI.

## Arrancar

En Docker, que es lo normal (ver el [README principal](../README.md#cómo-ejecutarlo)):

```bash
docker compose up -d --build api       # http://localhost:8000/docs
```

En local, para desarrollar:

```bash
docker compose up -d mysql mlflow
python -m api.main                     # http://127.0.0.1:8000/docs, registro en logs/api.log
```

La API local y la de Docker usan el mismo puerto, así que no pueden estar en marcha a la vez,
salvo cambiando `API_PORT` en `.env`.

- **Si algo falla al arrancar**, la API arranca igual. Sin MySQL o sin modelo lo registra como
  ERROR y `/salud` responde 503 diciendo qué parte falla. Sin `FIREBASE_PROJECT_ID`, las rutas
  de `/cuenta` responden 503; sin `GEMINI_API_KEY`, `/chat` responde 503. Esas dos últimas solo
  se indican en `/salud`, sin cambiar su código: el catálogo y el modo regalo funcionan sin
  ellas.
- **Cambiar de modelo:** al arrancar, la API pregunta a MLflow qué versión tiene el alias
  `produccion` y carga esa, nunca una ruta fija. Para usar otra versión se mueve el alias en
  MLflow y se reinicia la API (`docker compose restart api`).
- Un modelo registrado desde Windows guarda la ruta de su código con `\`, y en Linux MLflow no
  la encuentra. La API la corrige en la copia que descarga, sin tocar el modelo registrado.

## Rutas

La documentación completa, con cada campo y la posibilidad de probarlo, está en `/docs`.

| Ruta | Token | Qué hace |
|---|---|---|
| `GET /salud` | — | Estado de MySQL, del modelo (versión, variante y juegos), de las cuentas y del chat. 200, o 503 si fallan MySQL o el modelo |
| `GET /juegos?q=&limite=` | — | Busca por el nombre de BGG o el español, sin distinguir mayúsculas ni tildes. Primero el nombre exacto, luego los que empiezan por el texto y luego el resto; dentro de cada grupo, los más valorados en BGG |
| `GET /juegos/{bgg_id}` | — | Ficha: datos de la caja, etiquetas por tipo, jugadores recomendados por la comunidad y enlace a BGG. 404 si no está en el catálogo |
| `GET /etiquetas?tipo=` | — | Etiquetas con cuántos juegos tiene cada una (para el cuestionario del regalo y Explorar) |
| `POST /recomendaciones` | — | Recomendaciones para una colección, con filtros: "para mí" sin cuenta, regalo, Explorar y los juegos parecidos de una ficha |
| `POST /recomendaciones/grupo` | — | Recomendación para un grupo de 2 a 8 personas |
| `POST /cuenta/sesion` | Sí | Crea o actualiza la cuenta después de iniciar sesión (nombre, invitado y último acceso) |
| `GET /cuenta` · `DELETE /cuenta` | Sí | Perfil, con cuántos juegos hay en cada lista · Borrar la cuenta y sus juegos |
| `POST /cuenta/fusionar` | Sí | Pasa los juegos de un invitado a una cuenta de Google que ya existía |
| `GET /cuenta/juegos?lista=` | Sí | Juegos guardados en una lista |
| `PUT /cuenta/juegos/{bgg_id}` · `DELETE ...` | Sí | Guardar un juego en una lista (o moverlo a otra) · Quitarlo |
| `POST /cuenta/recomendaciones` | Sí | "Para mí" con lo guardado |
| `POST /chat` | Sí (vale el de invitado) | Un turno del asistente |

Las respuestas con juegos traen siempre `nombre` (el de BGG) y `nombre_es` (vacío si no tiene),
y los campos se llaman igual que las columnas de Gold. Un campo desconocido en una petición da
error 422.

## Recomendaciones

```bash
curl -X POST http://localhost:8000/recomendaciones -H "Content-Type: application/json" \
     -d '{"coleccion": [{"bgg_id": 13, "nota": 8}, {"bgg_id": 822}],
          "excluir": [9209],
          "filtros": {"jugadores": 4, "duracion_max": 60},
          "k": 10}'
```

En Windows es más cómodo probarlo desde `/docs`, con *Try it out*.

| Campo | Qué es |
|---|---|
| `coleccion` | Juegos de la persona (`bgg_id` y `nota` opcional de 1 a 10). Son su perfil |
| `excluir` | Juegos que no se recomiendan y no cuentan para el perfil (descartes, deseos). Si un juego está en las dos listas, cuenta como excluido |
| `filtros` | Opcionales: `jugadores`, `duracion_min` y `duracion_max` (minutos), `peso_min` y `peso_max` (complejidad de 1 a 5) y `etiquetas` (ids de `GET /etiquetas`) |
| `k` | Cuántos juegos devolver, hasta 50 (10 por defecto) |

- **Jugadores:** si la comunidad votó los números de jugadores del juego, tiene que ser uno de
  los recomendados; si no, basta con que esté entre el mínimo y el máximo de la caja.
- **Etiquetas:** dentro de un mismo tipo basta con una (O); entre tipos distintos hacen falta
  todas (Y).
- Un juego sin el dato de un filtro no lo cumple.
- Los filtros se aplican antes del modelo: los juegos que no los cumplen se le pasan como
  excluidos. Da lo mismo que ordenar todo el catálogo y filtrar después, y está comprobado en
  los tests. Los juegos de la colección cuentan para el perfil aunque no cumplan los filtros.
- Con la colección vacía salen los más populares que cumplen los filtros.

La respuesta trae, por cada recomendación, `posicion`, `juego`, `porque` (el juego de la
colección que más aporta, o vacío) y `puntuacion` (solo ordena: la web no la enseña). Además,
`candidatos` (juegos entre los que se ha elegido), `ignorados` (juegos de la colección que el
modelo no conoce) y `modelo_version`.

El cálculo está en `calcular()` (`recomendaciones.py`), que usan esta ruta, la de "para mí" con
cuenta y el chat.

## Grupo

`POST /recomendaciones/grupo` recibe `modo`, `personas` (de 2 a 8, cada una con su
`coleccion`; sin nombres, solo por su posición), `excluir`, `filtros` y `k`.

- **Candidatos:** en `jugar`, los juegos que tiene alguien del grupo; en `comprar`, los que no
  tiene nadie. En los dos, los que cumplen los filtros y no están excluidos.
- **Cálculo:** el modelo puntúa los candidatos para cada persona por separado y cada una reparte
  puntos según su orden, al estilo Borda: 1 a sus propios juegos; de 1 hacia 0 al resto que el
  modelo relaciona con ella, según su puesto; y 0 a los que no relaciona. Se ordena por la media
  de todas las personas, con los empates decididos por popularidad. Se usa el puesto y no la
  puntuación del modelo porque la puntuación crece con el tamaño de la colección, y quien
  tuviera más juegos pesaría más.
- **Respuesta:** cada juego con el encaje de cada persona (`lo_tiene`, `puntos` de 0 a 1 y
  `porque`). Con 8 personas y todo el catálogo tarda unos 90 ms.

## Cuentas

- **Inicio de sesión:** el navegador entra con Firebase Auth (Google o invitado) y manda el ID
  token en `Authorization: Bearer`. La API lo comprueba con PyJWT y las claves públicas de
  Google, como indica la guía de Firebase para librerías de terceros: algoritmo RS256, `kid`,
  `exp`, `iat`, `auth_time`, `aud`, `iss` y `sub`. No usa `firebase-admin`, que pediría una
  cuenta de servicio (un secreto más); basta con `FIREBASE_PROJECT_ID`, que no es secreto.
- Un token vale hasta que caduca (1 hora), porque sin cuenta de servicio no se puede saber si
  se ha revocado. Del token solo se usan el uid, si es invitado y el nombre visible; el correo y
  la foto se ignoran y no se registran.
- La cuenta se crea sola la primera vez que llega un usuario. Las respuestas nunca llevan el
  uid de Firebase ni el id interno de la cuenta.
- **Listas:** colección (con nota opcional de 1 a 10, con un decimal), deseos y descartes. Un
  juego está en una sola lista: guardarlo en otra lo mueve. 404 si el juego no está en el
  catálogo.
- **Fusión** (un invitado inicia sesión con una cuenta de Google que ya existía): sus juegos
  pasan a la cuenta de Google y, si un juego está en las dos, se queda el dato de Google.
  Repetirla no hace nada.
- **Escrituras:** se repiten hasta 3 veces si MySQL las cancela por interbloqueo (error 1213),
  como pasaba con un doble clic. El SQL es el común a MySQL y SQLite, para que los tests no
  necesiten MySQL.

## Chat

El grafo de LangGraph está en `agente.py`:

```text
START → interpretar ─┬─ pide juegos o pregunta por alguno ─→ recuperar ─→ responder → END
                     └─ saludo o fuera de tema ────────────────────────→ responder
```

- **interpretar:** Gemini con salida estructurada traduce toda la conversación a filtros de
  `POST /recomendaciones`, juegos que le gustan y que no, juegos por los que pregunta y si es
  para otra persona. Las etiquetas se le pasan en el prompt (`id=nombre`), sin embeddings.
- **recuperar** (sin LLM): revisa lo que ha devuelto Gemini (descarta valores fuera de rango y
  etiquetas que no existen), busca los juegos nombrados como `GET /juegos`, suma la colección
  guardada (salvo si es para otra persona) y llama a `calcular()` con k = 5.
- **responder:** Gemini presenta esas 5 recomendaciones en el orden del modelo, sin inventar ni
  reordenar, con los nombres en español si los tienen.

Son dos llamadas a Gemini por turno, con un reintento y 30 s como máximo cada una. La API no
guarda la conversación: el frontal manda los últimos mensajes en cada turno (la API acepta
hasta 20, de hasta 2.000 caracteres, y el último tiene que ser del usuario). El chat no crea ni
modifica la cuenta.

| Error | Cuándo |
|---|---|
| 429 | Se ha superado la cuota gratuita de Gemini (el frontal avisa y deja reenviar) |
| 502 | Gemini no ha respondido bien: red, tiempo agotado, servidor saturado o salida que no sigue el esquema |
| 503 | Falta `GEMINI_API_KEY` o la clave no vale |

A Gemini no le llegan datos personales (ni el nombre, ni el uid, ni el token): solo el texto del
chat y datos del catálogo. El registro tampoco guarda el texto del chat, solo filtros, número de
juegos y tiempos.

## Ficheros

| Fichero | Qué hace |
|---|---|
| `main.py` | Crea la app, carga MySQL, el modelo, las cuentas y el chat al arrancar, y define `/salud` |
| `config.py` | Lee las variables de entorno |
| `bd.py` | Grupo de conexiones con SQLAlchemy. Las consultas son SQL escrito a mano con `text()`, sin ORM |
| `consultas.py` · `consultas_app.py` | Consultas al esquema `gold` (catálogo) · al esquema `app` (cuentas y listas) |
| `modelo.py` | Carga el modelo de MLflow por su alias y puntúa varias colecciones a la vez para el grupo |
| `esquemas.py` | Formato de las peticiones y las respuestas (Pydantic) |
| `catalogo.py` · `recomendaciones.py` · `grupo.py` · `cuentas.py` · `chat.py` | Rutas |
| `agente.py` | Grafo del chat |
| `auth.py` | Comprobación de los tokens de Firebase |

## Variables de entorno

En local salen del `.env` de la raíz; en Docker las pone `docker-compose.yml`.

| Variable | Por defecto | Para qué |
|---|---|---|
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER` | `127.0.0.1`, `3306`, `tfm` | MySQL (`mysql` dentro de Docker) |
| `MYSQL_PASSWORD` | (obligatoria) | Contraseña del usuario `tfm` |
| `MLFLOW_TRACKING_URI` | `http://localhost:5000` | MLflow (`http://mlflow:5000` dentro de Docker) |
| `API_HOST`, `API_PORT` | `127.0.0.1`, `8000` | Dónde escucha (`0.0.0.0` dentro del contenedor) |
| `FIREBASE_PROJECT_ID` | (vacía) | Proyecto de Firebase. Sin ella, `/cuenta` da 503 |
| `GEMINI_API_KEY` | (vacía) | Clave de Gemini. Sin ella, `/chat` da 503 |
| `GEMINI_MODELO` | `gemini-3.5-flash-lite` | Modelo de Gemini; se cambia sin tocar el código |

Las pruebas de la API están en [`tests/`](../tests/).