# siguiente-partida

Utilidades genéricas del recomendador de juegos de mesa
[Siguiente Partida](https://github.com/FLopez26/TFM_SiguientePartida): recomendadores
(popularidad, por contenido e item-kNN), métricas top-k con intervalos de confianza por
bootstrap, partición de valoraciones por usuario, seudonimización y configuración del logging.

Es la parte reutilizable de un Trabajo Fin de Máster. No lleva datos ni nada propio del
proyecto, y solo depende de NumPy y SciPy.

```bash
pip install siguiente-partida
```

Necesita Python 3.10 o superior. Se instala como `siguiente-partida` y se importa como
`siguiente_partida`.

## Módulos

| Módulo | Contenido |
|---|---|
| `siguiente_partida.recomendadores` | `Popularidad`, `ItemKNN`, `PorContenido` y `cargar_recomendador` |
| `siguiente_partida.metricas` | `metricas_por_usuario` (precision@k, recall@k y NDCG@k), `cobertura`, `ic_bootstrap`, `ic_bootstrap_pareado` y `aciertos` |
| `siguiente_partida.particion` | `reservar_por_usuario`: reserva al azar una parte de las notas de cada usuario |
| `siguiente_partida.seudonimizacion` | `seudonimo`, `seudonimizar` y `es_seudonimo`, con HMAC-SHA256 y una sal secreta |
| `siguiente_partida.registro` | `configurar_logging`: fichero rotativo y consola, con un formato común |

Las funciones de seudonimización y `configurar_logging` también se pueden importar directamente
desde `siguiente_partida`.

## Recomendar

Los modelos trabajan con una matriz dispersa de usuarios × juegos con la nota (0 = sin nota) y
reciben las notas de cada persona, no su identificador. Así, el mismo modelo sirve para los
usuarios con los que se entrenó y para alguien nuevo que solo trae su colección.

```python
import numpy as np
from scipy import sparse

from siguiente_partida.recomendadores import ItemKNN, cargar_recomendador

juegos = ["Catan", "Carcassonne", "Ticket to Ride", "Pandemic", "Azul", "Gloomhaven", "Spirit Island"]

# Valoraciones: una fila por usuario, una columna por juego, la nota (0 = sin nota)
R = sparse.csr_matrix(np.array([
    [8, 7, 9, 0, 7, 0, 0],
    [7, 8, 8, 6, 0, 0, 0],
    [0, 0, 0, 7, 0, 9, 9],
    [9, 0, 8, 0, 8, 0, 0],
    [0, 0, 0, 8, 0, 8, 7],
    [8, 9, 0, 7, 6, 0, 0],
], dtype=float))

modelo = ItemKNN(vecinos=3, variante="binaria").ajustar(R)

# Alguien nuevo, que tiene Catan y Carcassonne
mia = sparse.csr_matrix(np.array([[8, 7, 0, 0, 0, 0, 0]], dtype=float))
top, puntuacion = modelo.recomendar(mia, k=3)
porque = modelo.explicar(mia, top[0])
for j, p in zip(top[0], porque):
    motivo = f"porque tienes {juegos[p]}" if p >= 0 else "por popularidad"   # -1: ninguno aporta
    print(juegos[j], motivo)

# Guardar y cargar (un .npz con arrays de NumPy, sin pickle)
modelo.guardar("modelo.npz", ids=np.array([13, 822, 9209, 30549, 230802, 174430, 162886]))
modelo, ids = cargar_recomendador("modelo.npz")
```

```text
Ticket to Ride porque tienes Catan
Azul porque tienes Catan
Pandemic por popularidad
```

- **`ItemKNN(vecinos, variante)`:** dos juegos se parecen si los ha valorado la misma gente
  (coseno entre columnas), y de cada juego se guardan sus `vecinos` más parecidos. Con
  `variante="binaria"` solo cuenta haber valorado el juego; con `"centrada"`, la nota menos la
  media del usuario, así que lo que puntuó por debajo de su media resta.
- **`PorContenido(rasgos, vecinos, variante)`:** igual, pero la similitud sale de una matriz de
  rasgos de los juegos (etiquetas, numéricos, texto...), con una fila por juego.
- **`Popularidad(criterio, umbral)`:** línea base que recomienda lo mismo a todos: los juegos
  con más notas (`"valoraciones"`) o con más notas iguales o mayores que `umbral`
  (`"positivas"`).
- **`recomendar(R_usuarios, k)`** devuelve, para cada fila, los índices de los `k` juegos con
  más puntuación y esa puntuación. Por defecto no recomienda lo que ya está en la fila; con
  `excluir` (una matriz dispersa con las mismas filas) se indican otros juegos que no se pueden
  recomendar. Los empates se deciden por popularidad. La puntuación solo sirve para ordenar: no
  es una nota ni una probabilidad.
- **`explicar(R_usuario, juegos)`** devuelve, para cada juego recomendado a una persona, el
  juego suyo que más aporta a su puntuación, o -1 si no aporta ninguno (viene del desempate por
  popularidad).
- **`guardar(ruta, ids)`** escribe un `.npz` con arrays de NumPy, sin pickle.
  `cargar_recomendador(ruta)` devuelve el modelo listo para recomendar y los ids de los juegos.
  Un `PorContenido` se recupera como `ItemKNN`: con sus vecinos calculados ya no necesita los
  rasgos.
- La similitud se calcula por bloques de juegos, sin crear nunca la matriz completa juegos ×
  juegos, así que sirve para catálogos de decenas de miles de juegos.

## Evaluar

```python
import numpy as np
from scipy import sparse

from siguiente_partida.metricas import cobertura, ic_bootstrap, ic_bootstrap_pareado, metricas_por_usuario
from siguiente_partida.particion import reservar_por_usuario
from siguiente_partida.recomendadores import ItemKNN, Popularidad

# Datos de juguete: 1.000 usuarios de dos tipos y 60 juegos. Cada usuario valora 15 juegos
# de su mitad del catálogo (con un 8) y 5 de la otra (con un 5)
rng = np.random.default_rng(0)
n_usuarios, n_juegos = 1000, 60
filas = []
for u, t in enumerate(rng.integers(0, 2, n_usuarios)):
    suyos = rng.choice(30, 15, replace=False) + 30 * t
    otros = rng.choice(30, 5, replace=False) + 30 * (1 - t)
    filas += [(u, j, 8.0) for j in suyos] + [(u, j, 5.0) for j in otros]
usuario, juego, nota = map(np.array, zip(*filas))

# Se reserva al azar el 20 % de las notas de cada usuario (test)
test = reservar_por_usuario(usuario, fraccion=0.2, semilla=2026)
forma = (n_usuarios, n_juegos)
R = sparse.csr_matrix((nota[~test], (usuario[~test], juego[~test])), shape=forma)
relevantes = sparse.csr_matrix(((nota[test] >= 7).astype(float), (usuario[test], juego[test])), shape=forma)

knn = ItemKNN(vecinos=10, variante="binaria").ajustar(R)
pop = Popularidad("valoraciones").ajustar(R)
top_knn, _ = knn.recomendar(R, k=10)
top_pop, _ = pop.recomendar(R, k=10)
m_knn = metricas_por_usuario(top_knn, relevantes)   # precision, recall y ndcg de cada usuario
m_pop = metricas_por_usuario(top_pop, relevantes)

ok = ~np.isnan(m_knn["ndcg"])                       # sin relevantes reservados: no se puntúa
media, inf, sup = ic_bootstrap(m_knn["ndcg"][ok])
dif, dif_inf, dif_sup = ic_bootstrap_pareado(m_knn["ndcg"][ok], m_pop["ndcg"][ok])
print(f"NDCG@10 item-kNN: {media:.3f} (IC 95 %: {inf:.3f}-{sup:.3f})")
print(f"Diferencia con la popularidad: {dif:+.3f} (IC 95 %: {dif_inf:.3f} a {dif_sup:.3f})")
print(f"Cobertura: {cobertura(top_knn, n_juegos):.0%} frente a {cobertura(top_pop, n_juegos):.0%}")
```

```text
NDCG@10 item-kNN: 0.339 (IC 95 %: 0.326-0.352)
Diferencia con la popularidad: +0.153 (IC 95 %: 0.135 a 0.171)
Cobertura: 93% frente a 38%
```

- **`reservar_por_usuario(usuarios, fraccion, semilla)`** devuelve una máscara con las filas
  reservadas: de cada usuario, `round(fraccion × n)` notas al azar, al menos una, y siempre le
  queda al menos una sin reservar. El resultado depende de la semilla y del orden de las filas:
  para que sea reproducible, ordénalas antes por usuario y juego.
- **`metricas_por_usuario(top, relevantes)`** devuelve precision@k, recall@k y NDCG@k (ganancia
  binaria) de cada usuario. Los que no tienen ningún relevante salen con NaN, porque no se
  pueden puntuar.
- **`ic_bootstrap(valores)`** da la media y su IC 95 % por percentiles, remuestreando usuarios
  (1.000 remuestras por defecto).
- **`ic_bootstrap_pareado(a, b)`** compara dos modelos sobre los mismos usuarios: en cada
  remuestra, cada usuario se compara consigo mismo. El intervalo de la diferencia suele ser
  mucho más estrecho que comparar los dos IC por separado.
- **`cobertura(top, n_juegos)`** es la proporción del catálogo que aparece en la lista de algún
  usuario.

## Seudonimizar

```python
from siguiente_partida import es_seudonimo, seudonimizar, seudonimo

sal = "una-sal-secreta-de-ejemplo"    # en un proyecto real, en una variable de entorno
seudonimo("mi_usuario_bgg", sal)      # 'afe836332d27ea84'
seudonimizar(["ana", "berto"], sal)   # ['d327aac4ba4cf585', '3b63a4b2553736da']
es_seudonimo("mi_usuario_bgg")        # False
```

HMAC-SHA256 con una sal secreta, recortado a 16 caracteres hexadecimales. El mismo valor con la
misma sal da siempre el mismo seudónimo, así que se pueden cruzar tablas sin guardar el valor
original, y sin la sal no se puede calcular el seudónimo de un nombre conocido. La sal tiene que
tener al menos 16 bytes, y `seudonimizar` falla si dos valores distintos dan el mismo
seudónimo.

## Logging

```python
import logging

from siguiente_partida import configurar_logging

configurar_logging("mi_proceso.log", carpeta="logs")
logging.getLogger("mi_modulo").info("Modelo entrenado")
```

```text
2026-12-02 00:21:34 | INFO    | mi_modulo | Modelo entrenado
```

Configura el logger raíz con un fichero rotativo (5 MB y 5 copias) y la salida por consola. La
carpeta sale del argumento, de la variable de entorno `SIGUIENTE_PARTIDA_LOGS` o, si no hay
ninguna, de `./logs`. Se puede llamar varias veces sin duplicar los mensajes. Conviene un
fichero distinto por proceso: en Windows, dos procesos que escriben en el mismo fichero
rotativo hacen fallar la rotación.

## En el repositorio

El código está en
[`src/siguiente_partida/`](https://github.com/FLopez26/TFM_SiguientePartida/tree/main/src/siguiente_partida).
En el proyecto lo usan el pipeline (seudonimización y logging), el modelo (partición, métricas y
recomendadores) y la API (el modelo de producción).

- **Tests:** `tests/test_particion_metricas.py` y `tests/test_recomendadores.py`
  (`python -m pytest tests/test_particion_metricas.py tests/test_recomendadores.py -q`).
- **Instalación en local:** `requirements.txt` la instala en modo editable (`-e .`), así que el
  proyecto usa siempre el código de `src/`. La imagen de la API, que no copia `src/`, instala la
  versión fija de PyPI.
- **Empaquetado:** `pyproject.toml` (setuptools 77 o superior). `MANIFEST.in` deja fuera del
  paquete los tests y el README de la raíz.
- **Publicar una versión:** cada versión se sube una sola vez. Los pasos, con la comprobación
  de que el paquete solo lleva la librería, su licencia y esta descripción, están en
  [`scripts/`](https://github.com/FLopez26/TFM_SiguientePartida/tree/main/scripts).

## Versiones

| Versión | Fecha | Cambios |
|---|---|---|
| 0.1.1 | 02/12/2026 | Esta descripción en PyPI. `__version__` ya coincide con la versión publicada (en la 0.1.0 decía 0.0.1). El código no cambia |
| 0.1.0 | 21/11/2026 | Primera versión: recomendadores, métricas, partición, seudonimización y logging |

## Licencia

[MIT](https://github.com/FLopez26/TFM_SiguientePartida/blob/main/src/siguiente_partida/LICENSE).
La licencia de la librería cubre solo este código, no los datos del proyecto.