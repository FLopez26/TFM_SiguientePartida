# docker

Imágenes y configuración de los cuatro servicios de `docker-compose.yml`, que está en la raíz.
Cada parte del proyecto se metió en un contenedor cuando ya funcionaba.

| Servicio | Imagen | En tu PC | Qué hace |
|---|---|---|---|
| `mysql` | `mysql:9.7` | 127.0.0.1:3306 | Base de datos, con los esquemas `gold` (catálogo y valoraciones), `app` (cuentas y listas) y `mlflow` (metadatos de MLflow) |
| `mlflow` | `tfm-mlflow:3.18.0` (`mlflow/`) | 127.0.0.1:5000 | Servidor de MLflow: experimentos y registro de modelos |
| `api` | `tfm-api` (`api/`) | 127.0.0.1:8000 | La API (ver [`api/`](../api/)) |
| `frontal` | `tfm-frontal` (`frontal/`) | 127.0.0.1:8080 | nginx: sirve la web y pasa `/api/...` a la API |

Todos se publican solo en el propio PC (127.0.0.1), así que no se ven desde otros equipos de la
red. Los puertos se cambian en `.env` con `MYSQL_PORT`, `MLFLOW_PORT`, `API_PORT` y
`FRONTAL_PORT`.

**Orden de arranque.** MLflow espera a que MySQL esté sano; la API espera a los dos, porque al
arrancar descarga el modelo. El frontal solo arranca después de la API, sin esperar a que esté
sana: nginx busca el nombre `api` en cada petición, así que funciona aunque la API se reinicie.
Cada servicio comprueba su estado: MySQL con `mysqladmin ping`, MLflow con `/health`, la API
con `/salud` cada 15 s y nginx pidiendo su página principal.

## Contenido de la carpeta

### `mysql/init/`

Scripts que MySQL ejecuta **solo la primera vez**, cuando crea el volumen `mysql_data`:

- `01_esquemas.sql`: crea los esquemas `gold`, `app` y `mlflow` (utf8mb4) y da permisos sobre
  ellos al usuario `tfm`.
- `02_app.sql`: las tablas de la web.
  - `cuenta`: id propio, uid de Firebase (único y distinguiendo mayúsculas), nombre visible,
    si es invitado y fechas.
  - `cuenta_juego`: una fila por cuenta y juego, con la lista (colección, deseo o descarte) y
    la nota opcional, solo en la colección. Se borra con la cuenta.
  - Sin claves foráneas hacia `gold`, porque `gold` se regenera entero. Se puede ejecutar varias
    veces sin borrar nada.

Si el volumen ya existía antes de un cambio en estos scripts, hay que ejecutarlos a mano. La
carpeta está montada dentro del contenedor, así que este comando sirve igual en bash que en
PowerShell:

```bash
docker compose exec mysql sh -c 'mysql -uroot -p$MYSQL_ROOT_PASSWORD < /docker-entrypoint-initdb.d/02_app.sql'
```

Opciones de MySQL en `docker-compose.yml`: utf8mb4, `local-infile` (Gold se carga con
`LOAD DATA LOCAL INFILE`), 1 GB de caché de InnoDB y sin registro binario, que no hace falta y
ocuparía mucho al regenerar Gold.

### `mlflow/`

`Dockerfile` sobre `python:3.12-slim` con MLflow 3.18.0, PyMySQL y `cryptography`, sin
telemetría. El servidor guarda los metadatos en el esquema `mlflow` de MySQL y los ficheros
(modelos y artefactos) en el volumen `mlflow_artefactos`. Con `--artifacts-destination`, los
ficheros se suben y se descargan a través del propio servidor, así que ni tu PC ni la API
necesitan acceder al volumen.

### `api/`

- `Dockerfile` sobre `python:3.13-slim`, con un usuario sin privilegios de root. Del
  repositorio solo copia `api/`: la librería se instala desde PyPI y el modelo se descarga de
  MLflow al arrancar, así que la imagen no lleva ni datos, ni modelos, ni `.env`.
- `requirements.txt` con versiones fijas: mlflow, NumPy, SciPy y pandas iguales a las que guardó
  el modelo, `siguiente-partida==0.1.0`, FastAPI, SQLAlchemy, PyJWT, LangGraph y
  `langchain-google-genai`. En local se usa el `requirements.txt` de la raíz.
- El registro va al volumen `api_logs` (`docker compose logs api` muestra lo mismo). No se monta
  en `logs/` porque en Linux el contenedor, que no corre como root, podría no tener permiso para
  escribir ahí.

### `frontal/`

- `Dockerfile` sobre `nginxinc/nginx-unprivileged:stable-alpine` (nginx sin root, en el puerto
  8080). Copia la carpeta `frontal/` tal cual: no hay paso de build.
- `default.conf.template`: al arrancar, nginx sustituye en la plantilla `FIREBASE_API_KEY` y
  `FIREBASE_PROJECT_ID` y la usa como configuración:
  - `/config.js`: la configuración pública de Firebase, generada desde `.env`. No va en el
    repositorio ni en la imagen;
  - `/api/...` → `http://api:8000/...`: la API va por la misma dirección que la web, así que el
    navegador no necesita CORS;
  - la web se sirve con `Cache-Control: no-cache`: al reconstruir la imagen se ve la versión
    nueva sin vaciar la caché del navegador.

## `.dockerignore` (en la raíz)

Las imágenes se construyen con la raíz del repositorio como contexto, y el `.dockerignore` solo
deja pasar `api/`, `docker/api/requirements.txt`, `frontal/` y `docker/frontal/`, sin los README
ni `__pycache__`. Ni los datos, ni el `.env`, ni los modelos llegan nunca a una imagen.

## Volúmenes

| Volumen | Qué guarda |
|---|---|
| `mysql_data` | MySQL: Gold, las cuentas de la web y los metadatos de MLflow |
| `mlflow_artefactos` | Los ficheros de MLflow: modelos registrados y artefactos de cada ejecución |
| `api_logs` | El registro de la API |

Los metadatos de MLflow (en `mysql_data`) y sus ficheros (en `mlflow_artefactos`) van juntos:
hay que conservar los dos. `docker compose down` conserva los volúmenes; `docker compose down -v`
los borra todos.

## Comandos útiles

```bash
docker compose up -d --build              # construir y arrancar todo
docker compose ps                         # estado de cada servicio
docker compose logs -f api                # registro de la API en directo
docker compose restart api                # después de mover el alias del modelo en MLflow
docker compose up -d                      # después de cambiar el .env: recrea lo que haya cambiado
docker compose exec mysql mysql -utfm -p  # consola de MySQL con el usuario del proyecto
```