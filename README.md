# Siguiente Partida

Recomendador de juegos de mesa con datos de [BoardGameGeek](https://boardgamegeek.com) (BGG).
Trabajo Fin de Máster del Máster en Data Science & IA de Evolve (2026).

Guardas los juegos que tienes y la web te recomienda los siguientes, cada uno con su motivo
("porque tienes Carcassonne"). También busca regalos con un cuestionario corto, elige a qué
jugar o qué comprar en un grupo y tiene un asistente al que pedir juegos conversando.

El proyecto recorre el ciclo completo: descarga de datos públicos, pipeline Bronze → Silver →
Gold con carga en MySQL, evaluación de varios modelos registrada en MLflow, una API en FastAPI,
una web, un chat con LLM (Gemini y LangGraph) y una librería propia publicada en
[PyPI](https://pypi.org/project/siguiente-partida/). Todo se ejecuta en local con Docker.

## Qué se puede hacer en la web

| Pantalla | Qué hace |
|---|---|
| **Para mí** | 10 recomendaciones a partir de tu colección, cada una con su "porque tienes X" |
| **Para regalar** | Cuestionario (jugadores, duración, complejidad, categorías, temas y juegos que le gustan a quien lo recibe) y 12 ideas con enlaces a tiendas |
| **Para jugar en grupo** | Hasta 8 personas: jugar a uno de los juegos que ya tenéis o comprar uno que no tenga nadie. Todas pesan lo mismo |
| **Asistente** | Chat con Gemini: entiende lo que pides ("para 4 y de menos de una hora", "¿y alguno más corto?") y responde solo con juegos que devuelve el recomendador |
| **Explorar** | Mecánicas, temas, categorías y subcategorías, con sus juegos ordenados para ti o por popularidad |
| **Mis juegos** | Tu colección (con nota opcional), tu lista de deseos y tus descartes |
| **Página de cada juego** | Datos de la caja, jugadores recomendados por la comunidad, etiquetas, juegos parecidos según el modelo y búsqueda en tiendas |

Se entra con Google o como invitado (Firebase Auth), y un invitado puede pasar a su cuenta de
Google sin perder lo guardado. La web está entera en español, también las etiquetas y los
títulos de los juegos que en España se venden con otro nombre.

## Cómo funciona

```mermaid
flowchart LR
    K["Kaggle (threnjen)<br/>y ranking de BGG"] --> B["Bronze<br/>tal como llega"]
    B --> S["Silver<br/>Parquet, seudonimizado"]
    S --> G["Gold<br/>CSV y MySQL"]
    G --> ML["ml/<br/>evaluación y modelo"]
    ML --> MF[("MLflow")]
    G --> API["API<br/>FastAPI"]
    MF --> API
    API <--> GEM["Gemini"]
    API --> W["Web<br/>nginx"]
    W <--> FB["Firebase Auth"]
```

1. **Datos.** El dataset de Kaggle *Board Games Database from BoardGameGeek* (21.925 juegos y
   unos 19 millones de valoraciones) y una foto del ranking de BGG del 12/11/2026. Bronze los
   guarda tal como llegan; Silver limpia tipos, nulos y duplicados y sustituye cada nombre de
   usuario por un seudónimo (HMAC-SHA256 con sal secreta); Gold es el modelo relacional, en CSV
   y en MySQL. Los datos completos no se suben: el repositorio trae una muestra sintética para
   probarlo todo sin cuenta de Kaggle.
2. **Modelo.** Se comparan 20 variantes de tres familias (popularidad, por contenido e
   item-kNN). Todas las decisiones se toman en una validación separada y el test solo mide. Gana
   el item-kNN binario con 10 vecinos, que se reentrena con todas las valoraciones y se registra
   en MLflow con el alias `produccion`.
3. **API.** FastAPI lee el catálogo de MySQL y carga el modelo de MLflow por su alias. Sirve la
   búsqueda, las fichas, las recomendaciones (con filtros), el modo grupo, las cuentas y el chat.
4. **Web.** HTML, CSS y JavaScript sin framework, servidos con nginx, que también hace de
   puerta hacia la API. Los usuarios entran con Firebase y sus listas se guardan en MySQL.

## Resultados

Prueba principal: se reserva al azar el 20 % de las valoraciones de cada usuario y se mide si
el modelo las recupera entre sus 10 primeras recomendaciones (acierto = nota de 7 o más).

| Modelo (test, 222.771 usuarios) | NDCG@10 (IC 95 %) | Catálogo recomendado |
|---|---|---|
| Popularidad (línea base) | 0,132 (0,131-0,133) | 0,3 % |
| Por contenido | 0,025 (0,025-0,025) | 64 % |
| **Item-kNN binario, 10 vecinos** | **0,189 (0,188-0,189)** | **27 %** |

- El item-kNN supera a la popularidad en +0,057 de NDCG@10 (IC 95 % pareado: 0,056 a 0,057) y
  recomienda 80 veces más catálogo.
- También gana con los usuarios de los que el modelo ve 15 notas o menos (0,138 frente a
  0,091), que es el caso de alguien nuevo en la web.
- Límite conocido: no anticipa los juegos que luego suben en el ranking (prueba aparte con el
  ranking de 2026). Recomienda bien lo que ya conoce, no lo emergente.

El detalle, con todas las variantes, está en [`ml/`](ml/) y en los
[notebooks](notebooks/).

## Estructura del repositorio

Cada carpeta tiene su propio README con el detalle.

| Carpeta | Qué hay |
|---|---|
| [`api/`](api/) | API en FastAPI: catálogo, recomendaciones, modo grupo, cuentas y chat con Gemini |
| [`data/`](data/) | Muestra sintética y lista de nombres en español. Bronze, Silver y Gold se generan aquí |
| [`docker/`](docker/) | Imágenes de MLflow, la API y la web, configuración de nginx y creación de los esquemas de MySQL |
| [`frontal/`](frontal/) | La web: HTML, CSS y JavaScript sin framework ni paso de build |
| [`ml/`](ml/) | Evaluación de los modelos, modelo de producción y prueba con el ranking de 2026 |
| [`notebooks/`](notebooks/) | Cuadernos cortos que explican decisiones con los datos reales |
| [`pipeline/`](pipeline/) | Pipeline de datos Bronze → Silver → Gold |
| [`scripts/`](scripts/) | Descarga de Bronze, creación de la muestra sintética y comprobación del paquete antes de subirlo a PyPI |
| [`src/`](src/) | Librería [`siguiente-partida`](https://pypi.org/project/siguiente-partida/): métricas, partición, recomendadores, seudonimización y logging |
| [`tests/`](tests/) | 210 pruebas con pytest, sin MySQL, MLflow, Gemini ni Google |

En la raíz: `docker-compose.yml` (los cuatro servicios), `requirements.txt` (dependencias para
trabajar en local), `pyproject.toml` y `MANIFEST.in` (empaquetado de la librería),
`.env.example` (plantilla de la configuración) y `LICENSE`.

No se suben y se crean al ejecutar: `.env`, el contenido de `data/bronze/`, `data/silver/`,
`data/gold/` y `logs/`.

## Cómo ejecutarlo

### Requisitos

- [Docker](https://docs.docker.com/get-docker/) con Docker Compose.
- Python 3.11 o superior (probado con 3.13, la misma versión que la imagen de la API).
- Para entrar en la web: un proyecto de Firebase (gratuito, ver más abajo).
- Opcional: una clave de la API de Gemini, para el asistente, y una cuenta de Kaggle, para los
  datos completos.

### Resumen

Con la muestra sintética, sin cuenta de Kaggle (en Windows, ver las notas de cada paso):

```bash
git clone https://github.com/FLopez26/TFM_SiguientePartida.git
cd TFM_SiguientePartida
cp .env.example .env                       # y rellenarlo (paso 1)
docker compose up -d mysql mlflow
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m pipeline.silver
python -m pipeline.gold
python -m ml.evaluar
python -m ml.produccion
docker compose up -d --build api frontal
```

Y abrir **http://localhost:8080**.

### 1. Configuración (`.env`)

Copia la plantilla (`copy .env.example .env` en Windows) y rellénala. El `.env` no se sube al
repositorio.

| Variable | Para qué | ¿Hace falta? |
|---|---|---|
| `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD` | Contraseñas de MySQL | Sí. Se fijan la primera vez que arranca MySQL |
| `MLFLOW_TRACKING_URI` | Dirección de MLflow desde tu PC | Sí (ya viene puesta) |
| `MYSQL_PORT`, `MLFLOW_PORT`, `API_PORT`, `FRONTAL_PORT` | Puertos en tu PC | No: 3306, 5000, 8000 y 8080 |
| `SAL_SEUDONIMOS` | Sal secreta de la seudonimización | Con los datos reales. Genera una con `python -c "import secrets; print(secrets.token_hex(32))"` |
| `KAGGLE_API_TOKEN` | Descargar los datos completos | Con los datos reales. Se genera en kaggle.com/settings |
| `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY` | Inicio de sesión | Para entrar en la web. No son secretos |
| `GEMINI_API_KEY`, `GEMINI_MODELO` | Asistente | Para el chat. Sin clave, el resto funciona |

### 2. MySQL y MLflow

```bash
docker compose up -d mysql mlflow
docker compose ps        # esperar a que los dos salgan como "healthy"
```

La primera vez se crean los esquemas `gold`, `app` y `mlflow`. La interfaz de MLflow queda en
http://localhost:5000.

### 3. Entorno de Python

```bash
python -m venv .venv
source .venv/bin/activate          # Windows (PowerShell): .venv\Scripts\Activate.ps1
pip install -r requirements.txt    # instala también la librería del repositorio (-e .)
```

### 4. Datos

Sin hacer nada más, el pipeline usa la muestra sintética de `data/ejemplo/`: el catálogo real
de los 300 juegos más valorados y 2.000 usuarios inventados. Para los datos completos, descarga
antes Bronze (hacen falta `KAGGLE_API_TOKEN` y `SAL_SEUDONIMOS`):

```bash
python scripts/descargar_bronze.py   # solo para los datos completos
```

Después, en los dos casos:

```bash
python -m pipeline.silver    # Bronze (o la muestra) -> data/silver/
python -m pipeline.gold      # Silver -> data/gold/ y esquema gold de MySQL (con los datos reales, un minuto)
```

### 5. Modelo

```bash
python -m ml.evaluar         # validación y test (19 minutos con los datos reales; segundos con la muestra)
python -m ml.produccion      # entrena la ganadora con el 100 % y la registra con el alias "produccion"
python -m ml.ranking_2026    # opcional: prueba aparte con el ranking de 2026
```

La API necesita el modelo con el alias `produccion`. Con la muestra las cifras no son las
reales (el log lo avisa) y se prueban 18 variantes, porque con 300 juegos no caben 400 vecinos.

### 6. API y web

```bash
docker compose up -d --build api frontal
```

| Dirección | Qué es |
|---|---|
| http://localhost:8080 | La web. Usa `localhost`, no `127.0.0.1`: Firebase no admite esa dirección |
| http://localhost:8000/docs | Documentación interactiva de la API |
| http://localhost:8000/salud | Estado de MySQL, el modelo, las cuentas y el chat |
| http://localhost:5000 | MLflow |

Todos los servicios (también MySQL y MLflow) se publican solo en tu propio PC (127.0.0.1).

### Firebase (inicio de sesión)

1. Crea un proyecto en la [consola de Firebase](https://console.firebase.google.com/).
2. En *Authentication*, activa los proveedores **Google** y **Anónimo**.
3. Registra una app web en la configuración del proyecto y copia su `apiKey` y su `projectId`
   en `FIREBASE_API_KEY` y `FIREBASE_PROJECT_ID`.
4. `localhost` ya viene entre los dominios autorizados. Si cambias el `.env` con los
   contenedores en marcha, `docker compose up -d` los vuelve a crear con los valores nuevos.

### Gemini (asistente)

Crea una clave en [Google AI Studio](https://aistudio.google.com/apikey) y ponla en
`GEMINI_API_KEY`. Con la cuota gratuita hay un límite de peticiones: si se supera, el chat lo
avisa y deja reenviar el mensaje. A Gemini solo le llega el texto del chat y datos del
catálogo, nunca datos de la cuenta.

### Tests

```bash
python -m pytest tests -q
```

No necesitan MySQL, MLflow, Gemini ni conexión con Google.

### Parar y borrar

```bash
docker compose stop      # parar; se conserva todo
docker compose down      # quitar los contenedores; los volúmenes (datos, cuentas y modelos) se conservan
docker compose down -v   # borrarlo todo, también Gold, las cuentas y los modelos de MLflow
```

### Problemas frecuentes

| Síntoma | Solución |
|---|---|
| `/salud` responde 503 y dice que falta el modelo | Ejecuta el paso 5 y después `docker compose restart api` |
| La web avisa de que el inicio de sesión no está configurado | Faltan las variables de Firebase en `.env`; después, `docker compose up -d` |
| La API local (`python -m api.main`) no arranca porque el puerto está ocupado | Está en marcha la de Docker: para una de las dos o cambia `API_PORT` |
| Al cargar el modelo, MLflow avisa de que pide `siguiente-partida==0.0.1` | Es conocido y no afecta: el modelo se registró con la 0.1.0 de la librería, que por dentro decía 0.0.1 (corregido en la 0.1.1) |
| Has cambiado `MYSQL_PASSWORD` y MySQL no la acepta | Las contraseñas solo se leen al crear el volumen. `docker compose down -v` lo recrea, pero borra todo |

## Datos y privacidad

- Los nombres de usuario de BGG solo están en Bronze, en local. Desde Silver se usan seudónimos
  que no se pueden recalcular sin la sal secreta, y los datos completos no se suben al
  repositorio.
- De la cuenta de Google solo se guardan el identificador y el nombre visible; el correo y la
  foto se ignoran.
- El registro de la API no guarda el texto del chat, solo filtros, número de juegos y tiempos.
- La web se ejecuta solo en local. Publicarla dependería del permiso de BGG para usar sus datos
  y obligaría a usar la cuota de pago de Gemini, que es la única permitida para usuarios del
  Espacio Económico Europeo.

## Tecnologías

Python · pandas · NumPy · SciPy · scikit-learn · MySQL 9.7 · MLflow 3.18 · FastAPI ·
SQLAlchemy · LangGraph · Gemini · Firebase Auth · nginx · Docker Compose · HTML, CSS y
JavaScript

## Librería en PyPI

El código genérico del recomendador se publica aparte como
[`siguiente-partida`](https://pypi.org/project/siguiente-partida/), que solo depende de NumPy y
SciPy:

```bash
pip install siguiente-partida
```

Incluye las métricas (precision@k, recall@k, NDCG@k, cobertura e intervalos por bootstrap), la
partición por usuario, los recomendadores (popularidad, por contenido e item-kNN), la
seudonimización y la configuración del logging. Ver [`src/`](src/).

## Licencia

El código se publica con la [licencia MIT](LICENSE). La librería lleva su propia copia en
[`src/siguiente_partida/LICENSE`](src/siguiente_partida/LICENSE), que es la que va en el
paquete de PyPI.

La licencia MIT cubre el código, no los datos ni el material de terceros:

- **Datos de los juegos:** proceden de BoardGameGeek, a través del dataset de Kaggle
  [*Board Games Database from BoardGameGeek*](https://www.kaggle.com/datasets/threnjen/board-games-database-from-boardgamegeek)
  de Jen Wadkins (licencia CC BY-SA 3.0) y del ranking recopilado en
  [beefsack/bgg-ranking-historicals](https://github.com/beefsack/bgg-ranking-historicals). Lo
  que la muestra de `data/ejemplo/` copia de esas fuentes conserva sus condiciones; sus
  usuarios y valoraciones son inventados.
- **Tipografías:** Alegreya y Alegreya Sans, con la SIL Open Font License (en
  [`frontal/fuentes/`](frontal/fuentes/)).
- **Nombres, portadas y marcas de los juegos:** de sus autores y editoriales. Las portadas se
  cargan desde BGG y no están en el repositorio.

Proyecto académico, sin relación con BoardGameGeek.

## Autor

[FLopez26](https://github.com/FLopez26). Trabajo Fin de Máster del Máster en Data Science & IA
de Evolve, 2026.