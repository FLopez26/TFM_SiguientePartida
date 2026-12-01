# frontal

La web de Siguiente Partida: HTML, CSS y JavaScript sin framework (módulos ES), sin Node ni
paso de build. La sirve nginx (ver [`docker/`](../docker/)) en **http://localhost:8080** y habla
con la API por la misma dirección, en `/api/...`.

La web está entera en español: los textos, las etiquetas de BGG (traducidas en
`etiquetas_es.js`) y los títulos de los juegos que en España se venden con otro nombre
(`nombre_es`, ver [`data/`](../data/)).

## Pantallas

Cada pantalla tiene su dirección, así que funcionan los botones de atrás y adelante y se pueden
guardar marcadores.

| Dirección | Pantalla | Módulo | Rutas de la API |
|---|---|---|---|
| (sin sesión) | Entrada: con Google o como invitado | `app.js`, `sesion.js` | `POST /cuenta/sesion` |
| `#/inicio` | Inicio, con acceso a cada parte | `app.js` | — |
| `#/para-mi` | 10 recomendaciones a partir de tu colección, con su "porque tienes X" | `perfil.js` | `POST /cuenta/recomendaciones` |
| `#/regalo` | Cuestionario y 12 ideas para regalar, con enlaces a tiendas | `regalo.js` | `GET /etiquetas`, `GET /juegos`, `POST /recomendaciones` |
| `#/grupo` | Jugar a uno de los juegos del grupo o comprar uno que no tenga nadie | `grupo.js` | `GET /juegos`, `POST /recomendaciones/grupo` |
| `#/asistente` | Chat con el asistente | `chat.js` | `POST /chat` |
| `#/explorar` | Mecánicas, temas, categorías y subcategorías, y los juegos de cada una (para ti o por popularidad) | `explorar.js` | `GET /etiquetas`, `POST /cuenta/recomendaciones`, `POST /recomendaciones` |
| `#/mis-juegos` | Buscar juegos y las tres listas: colección, deseos y descartes | `perfil.js` | `GET /juegos`, `/cuenta/juegos` |
| `#/juego/{bgg_id}` | Página de un juego: datos, etiquetas, tiendas y juegos parecidos | `ficha.js` | `GET /juegos/{bgg_id}`, `POST /recomendaciones` |
| `#/cuenta` | Mi cuenta: enlazar con Google, salir y borrar la cuenta | `app.js` | `GET /cuenta`, `DELETE /cuenta`, `POST /cuenta/fusionar` |

El menú lateral agrupa las pantallas (Inicio; Recomendar; Catálogo; Lo tuyo) y en el móvil pasa
a una tira horizontal.

## Ficheros

| Fichero | Qué hay |
|---|---|
| `index.html` | Todas las pantallas, cada una en un elemento con `data-vista` |
| `css/estilos.css` · `css/pantallas.css` | Estilos base (colores, letras, menú, fichas, avisos) · los de cada pantalla |
| `fuentes/` | Alegreya y Alegreya Sans en woff2, con su licencia SIL Open Font License. Se sirven desde aquí, sin depender de un CDN |
| `js/app.js` | Arranque, entrada, menú y cuenta |
| `js/sesion.js` | Todo lo de Firebase Auth (es el único módulo que habla con Firebase) |
| `js/api.js` | Llamadas a la API con el token de la sesión |
| `js/rutas.js` | Navegación entre pantallas con la parte de la dirección que va detrás de `#` |
| `js/ui.js` | Avisos, botones y creación de elementos |
| `js/perfil.js` | Mis juegos, "Para mí" y las piezas comunes de un juego (nombre, ficha y botones para guardarlo) |
| `js/ficha.js` · `js/explorar.js` · `js/regalo.js` · `js/grupo.js` · `js/chat.js` | Cada pantalla |
| `js/etiquetas_es.js` | Nombres en español de 392 etiquetas de BGG. Una que no esté se ve en inglés |

## Cómo funciona

- **Inicio de sesión** con el SDK de Firebase 13.4.0, cargado desde su CDN: con Google, en una
  ventana emergente, o como invitado anónimo. Con la redirección, las protecciones de
  privacidad de los navegadores actuales hacen fallar el inicio de sesión cuando la web no está
  en el dominio de Firebase.
- **La configuración de Firebase** llega de `/config.js`, que genera nginx a partir del `.env`.
  Si falta, la entrada avisa de que el inicio de sesión no está configurado y no deja entrar.
  Firebase admite `localhost` pero no `127.0.0.1`, así que la web redirige de una a otra.
- **Llamadas a la API** (`api.js`): cada una lleva el ID token de Firebase. Si la API responde
  401, pide un token nuevo y la repite una vez.
- **De invitado a Google:** si Firebase puede enlazar la cuenta, el usuario no cambia. Si esa
  cuenta de Google ya existía, la web guarda el token del invitado, entra con Google y pide a la
  API que fusione las dos. Salir siendo invitado borra su cuenta, tras pedir confirmación, porque
  después no hay forma de volver a ella. Borrar una cuenta de Google pide antes confirmar la
  identidad en la ventana de Google.
- **Asistente:** la conversación solo vive en la página (se pierde al recargar) y en cada turno
  se mandan los últimos 10 mensajes. Cada respuesta enseña el texto, una línea "He buscado: …"
  con lo que ha entendido la API y las fichas de los juegos. Los errores salen dentro del chat y
  el mensaje vuelve al cuadro para reenviarlo. Si falta la clave de Gemini, el chat se desactiva
  con un aviso.
- **Para jugar en grupo:** tú cuentas con tu colección guardada y de los demás se buscan sus
  juegos en la pantalla. Los nombres de las personas no salen del navegador: a la API solo le
  llegan las colecciones.
- **Tiendas:** búsquedas en Zacatrus y Amazon por el nombre en español si lo tiene, sin precios.
  Para añadir otra, basta con su dirección de búsqueda en `TIENDAS` (`ficha.js`).
- **Seguridad:** los textos que vienen de los datos (nombres, etiquetas, respuestas del chat) se
  pintan siempre como texto, nunca como HTML.

## Cambiar algo

Después de editar cualquier fichero:

```bash
docker compose up -d --build frontal
```

nginx sirve la web con `Cache-Control: no-cache`, así que basta con recargar la página. No se
puede abrir `index.html` directamente desde la carpeta: `/config.js` y `/api/...` los pone
nginx.

El frontal no tiene tests automáticos. Se probó en Chrome sin interfaz, en escritorio y en
móvil, con Firebase y la API simulados y sin errores en la consola, y después a mano con
Firebase, Gemini y los datos reales.