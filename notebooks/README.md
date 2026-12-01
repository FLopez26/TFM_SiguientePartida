# notebooks

Cuadernos cortos que explican, con los datos reales, decisiones del proyecto. No tienen lógica
propia: importan el código de [`ml/`](../ml/) y de la librería ([`src/`](../src/)), así que lo
que se ve en ellos es exactamente lo que se evalúa y va a producción.

Se suben ejecutados, con sus salidas y gráficos, para que se puedan leer en GitHub sin
ejecutar nada. Las salidas solo contienen cifras agregadas, nunca datos de usuarios.

| Notebook | Qué explica | Necesita |
|---|---|---|
| `00_funcionamiento_item_knn.ipynb` | Cómo funciona el item-kNN: un ejemplo de tres usuarios que se puede comprobar a mano y, con los datos reales, los juegos más parecidos a *CATAN* y una recomendación explicada juego a juego, frente a la popularidad | Gold en CSV (`data/gold/`) |
| `01_por_que_validacion.ipynb` | Por qué las decisiones se toman en una validación y no en el test: la partición real (64 / 16 / 20 %) y una simulación de cuánto se infla la ganadora si se elige mirando el test | Gold en CSV |
| `02_eleccion_de_variantes.ipynb` | Las 20 variantes en validación, la elegida de cada familia y la ganadora; el resultado de las tres elegidas en test, con IC 95 %; y el acierto según cuántas notas tiene cada usuario | MLflow con una evaluación hecha (`python -m ml.evaluar`) |

Se leen en orden: 00 explica el modelo, 01 cómo se elige y 02 qué sale. Las salidas guardadas
son las del lote `20261120-190950`, el mismo de los resultados de [`ml/`](../ml/).

## Cómo ejecutarlos

1. Prepara el proyecto como se explica en el [README principal](../README.md#cómo-ejecutarlo):
   entorno de Python, MySQL y MLflow, Silver y Gold, y `python -m ml.evaluar` para el 02.
2. Abre los notebooks con VS Code (extensión de Jupyter) o con Jupyter
   (`pip install notebook` y `jupyter notebook`), eligiendo como kernel el entorno virtual del
   proyecto. `requirements.txt` ya instala `ipykernel` y `matplotlib`.
3. Cada notebook añade la raíz del repositorio a `sys.path` (el 02 lee también el `.env` de
   allí). Funciona tanto si la carpeta de trabajo es `notebooks/` como si es la raíz.

El 02 lee la última evaluación registrada en MLflow. Para volver al lote de las salidas
guardadas, cambia `LOTE = None` por `LOTE = "20261120-190950"` en su primera celda de código (hace falta
tener ese lote en tu MLflow).

**Con la muestra sintética** los tres se ejecutan en unos segundos, pero las cifras y los
gráficos cambian. Si los ejecutas así, no guardes los cambios, o perderás las salidas con los
datos reales: en VS Code, *Revert File*; con git, `git restore notebooks/`.