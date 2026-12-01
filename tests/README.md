# tests

210 pruebas con pytest de la API, el chat, las cuentas, los nombres en español y la librería.
No necesitan nada externo: ni MySQL, ni MLflow, ni Gemini, ni conexión con Google. Se ejecutan
en unos segundos.

```bash
python -m pytest tests -q                    # todas
python -m pytest tests/test_api.py -q        # un fichero
```

## Qué prueba cada fichero

| Fichero | Tests | Qué prueba | Con qué sustituye lo externo |
|---|---|---|---|
| `test_api.py` | 34 | Catálogo y recomendaciones: búsqueda, ficha, etiquetas, filtros, `/salud` y los fallos de MySQL o del modelo | Un Gold de juguete en SQLite y un item-kNN de la librería servido con `ml/modelo_mlflow.py`, la misma clase que va a producción |
| `test_auth.py` | 39 | Comprobación de los tokens de Firebase: firma, algoritmo, caducidad, proyecto, proveedores admitidos y descarga de las claves de Google | Tokens firmados con una clave RSA generada en la prueba, que hace de clave pública de Google |
| `test_cuentas.py` | 52 | Rutas de `/cuenta`: sesión, listas, notas, fusión de un invitado, borrado, "para mí" y los reintentos por interbloqueo | Un esquema `app` de juguete en SQLite con las mismas claves y restricciones que `02_app.sql`, un verificador de tokens falso y un modelo espía que guarda lo que recibe |
| `test_chat.py` | 28 | El grafo del chat y `POST /chat`: filtros, juegos nombrados, uso de la colección, saludos, lo que llega a Gemini y sus errores | Un Gemini falso que devuelve la interpretación y el texto de cada test y guarda lo que recibe |
| `test_grupo.py` | 17 | El reparto de puntos del grupo y la ruta en los modos jugar y comprar | El Gold y el modelo de `test_api.py` |
| `test_nombres_es.py` | 21 | La lista de nombres en español, su entrada en Gold, la búsqueda, las respuestas y el chat | El Gold de `test_api.py` |
| `test_config.py` | 5 | La lectura de las variables de entorno | Variables puestas en la prueba, sin leer el `.env` |
| `test_particion_metricas.py` | 6 | Partición por usuario y métricas de la librería | — |
| `test_recomendadores.py` | 8 | Recomendadores de la librería | — |

En SQLite, los esquemas `gold` y `app` se adjuntan con esos mismos nombres (`ATTACH`), así que
las consultas de la API son exactamente las de MySQL. Por eso el SQL de la API se limita al que
entienden los dos.

Los dos últimos ficheros son los de la librería: antes de subir una versión a PyPI se pasan
contra el wheel instalado en un entorno limpio (ver [`scripts/`](../scripts/)).

## Lo que no cubren

- Lo que solo hace MySQL, como buscar sin distinguir tildes ("castillos de borgona" encuentra
  *Los Castillos de Borgoña*). Se comprobó con MySQL a mano. Las rutas de cuenta también se
  pasaron, durante el desarrollo, contra MariaDB 10.11 con el `02_app.sql` real.
- Las llamadas reales a Gemini, Firebase y MLflow. Se probaron a mano con los servicios de
  verdad.
- El pipeline y el ML, que se comprueban a sí mismos en cada ejecución: validaciones de Silver
  y Gold y resultados reproducibles con la misma semilla (ver [`pipeline/`](../pipeline/) y
  [`ml/`](../ml/)).
- El frontal (ver [`frontal/`](../frontal/)).