// Explorar (#/explorar y #/explorar/123): las etiquetas del catálogo (mecánicas, temas,
// categorías y subcategorías) y los juegos de la que se elija, ordenados para ti (con tu
// colección) o por popularidad. Usa GET /etiquetas y las mismas recomendaciones que "Para mí"
// con el filtro de esa etiqueta. Las etiquetas se ven en español (etiquetas_es.js).

import { api } from "./api.js";
import { nombreEtiqueta } from "./etiquetas_es.js";
import { cajaRecomendacion, idsEn, nombreJuego } from "./perfil.js";
import * as rutas from "./rutas.js";
import { $, avisarError, conBoton, el } from "./ui.js";

const TIPOS = {
  mecanica: { plural: "Mecánicas", singular: "Mecánica" },
  tema: { plural: "Temas", singular: "Tema" },
  categoria: { plural: "Categorías", singular: "Categoría" },
  subcategoria: { plural: "Subcategorías", singular: "Subcategoría" },
};
const VISIBLES = 40;     // etiquetas que se ven antes de pulsar "Ver las N"
const POR_PAGINA = 24;   // juegos que se piden al abrir una etiqueta
const MAXIMO = 48;       // con "Ver más" (la API da hasta 50)

let etiquetas = null;    // promesa con GET /etiquetas: se pide una sola vez
let lista = [];          // las etiquetas ya cargadas, para filtrar sin volver a pedirlas
let tipoActivo = "mecanica";
let verTodas = false;
let orden = null;        // "para-ti" o "populares"; null = para ti si hay colección
let actual = null;       // etiqueta abierta
let cuantos = POR_PAGINA;
let numeroPeticion = 0;  // para descartar respuestas que ya no son la última

/** Las etiquetas que tienen algún juego (GET /etiquetas), pedidas una sola vez. Si falla, se
 *  vuelve a pedir la próxima vez. La usa también la ficha del juego. */
export function cargarEtiquetas() {
  etiquetas ??= api.get("/etiquetas", { conSesion: false })
    .then((todas) => todas.filter((e) => e.n_juegos > 0))
    .catch((e) => {
      etiquetas = null;
      throw e;
    });
  return etiquetas;
}

const numero = (n) => n.toLocaleString("es-ES");
const normalizar = (texto) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const nombre = (e) => nombreEtiqueta(e.tipo, e.nombre);

/** El filtro busca en español y en el nombre original de BGG ("worker" también encuentra
 *  "Colocación de trabajadores"). */
export function coincide(etiqueta, filtro) {
  return normalizar(nombre(etiqueta)).includes(filtro) || normalizar(etiqueta.nombre).includes(filtro);
}

// --------------------------------------------------------------------------- elegir etiqueta
function pintarEtiquetas() {
  $("explorar-tipos").replaceChildren(...Object.entries(TIPOS).map(([tipo, t]) =>
    el("button", { type: "button", className: "pestana", "aria-pressed": String(tipo === tipoActivo),
                   textContent: t.plural,
                   onclick: () => { tipoActivo = tipo; verTodas = false; pintarEtiquetas(); } })));

  const filtro = normalizar($("explorar-filtro").value);
  const delTipo = lista.filter((e) => e.tipo === tipoActivo && coincide(e, filtro));
  const mostradas = filtro || verTodas ? delTipo : delTipo.slice(0, VISIBLES);
  $("explorar-etiquetas").replaceChildren(...mostradas.map((e) => el("li", {},
    el("a", { className: "chip", href: rutas.enlace("explorar", e.id_etiqueta),
              title: `${numero(e.n_juegos)} juegos` },
       nombre(e), el("span", { className: "cuenta" }, numero(e.n_juegos))))));
  $("explorar-sin-etiquetas").hidden = mostradas.length > 0;

  const todas = $("explorar-todas");
  todas.hidden = Boolean(filtro) || verTodas || delTipo.length <= VISIBLES;
  todas.textContent = `Ver las ${delTipo.length}`;
}

$("explorar-filtro").addEventListener("input", pintarEtiquetas);
$("explorar-todas").addEventListener("click", () => {
  verTodas = true;
  pintarEtiquetas();
});

// --------------------------------------------------------------------------- juegos de una etiqueta
async function pintarResultado() {
  const etiqueta = actual;
  const hayColeccion = idsEn("coleccion").length > 0;
  const ordenActivo = hayColeccion ? orden ?? "para-ti" : "populares";

  $("explorar-tipo").textContent = TIPOS[etiqueta.tipo].singular;
  $("explorar-nombre").textContent = nombre(etiqueta);
  $("explorar-cuantos").textContent =
    `En el catálogo hay ${numero(etiqueta.n_juegos)} ${etiqueta.n_juegos === 1 ? "juego" : "juegos"} con esta etiqueta.`;
  // Sin colección, "para ti" daría lo mismo que "los más populares": no se ofrece
  $("explorar-orden").hidden = !hayColeccion;
  $("explorar-orden").replaceChildren(...[["para-ti", "Para ti"], ["populares", "Los más populares"]]
    .map(([valor, texto]) => el("button", {
      type: "button", className: "pestana", "aria-pressed": String(valor === ordenActivo),
      textContent: texto,
      onclick: () => { orden = valor; cuantos = POR_PAGINA; pintarResultado().catch(avisarError); },
    })));
  $("explorar-explicacion").textContent = ordenActivo === "para-ti"
    ? "Ordenados a partir de tu colección. No salen los que ya tienes, tus deseos ni tus descartes."
    : "Ordenados por popularidad en BoardGameGeek. No salen tus descartes." +
      (hayColeccion ? "" : " Añade tus juegos en «Mis juegos» para verlos ordenados para ti.");

  const pedido = ++numeroPeticion;
  const filtros = { etiquetas: [etiqueta.id_etiqueta] };
  const respuesta = ordenActivo === "para-ti"
    ? await api.post("/cuenta/recomendaciones", { filtros, k: cuantos })
    : await api.post("/recomendaciones", { excluir: idsEn("descarte"), filtros, k: cuantos },
                     { conSesion: false });
  if (pedido !== numeroPeticion) return;   // mientras tanto se ha abierto otra cosa

  $("explorar-juegos").replaceChildren(...respuesta.recomendaciones.map((r) =>
    cajaRecomendacion(r, ordenActivo !== "para-ti" ? null
                         : r.porque ? `Porque tienes ${nombreJuego(r.porque)}`
                         : "De los más populares con esta etiqueta")));
  $("explorar-vacio").hidden = respuesta.recomendaciones.length > 0;
  $("explorar-mas").hidden = cuantos >= MAXIMO || respuesta.recomendaciones.length < cuantos;
}

$("explorar-mas").addEventListener("click", (ev) => {
  cuantos = MAXIMO;
  conBoton(ev.currentTarget, pintarResultado);
});

// --------------------------------------------------------------------------- pantalla
rutas.alEntrar("explorar", async ([id]) => {
  lista = await cargarEtiquetas();
  const etiqueta = id ? lista.find((e) => e.id_etiqueta === Number(id)) : null;
  $("explorar-elegir").hidden = Boolean(etiqueta);
  $("explorar-resultado").hidden = !etiqueta;
  if (!etiqueta) {
    pintarEtiquetas();
    return;
  }
  if (actual?.id_etiqueta !== etiqueta.id_etiqueta) {
    actual = etiqueta;
    cuantos = POR_PAGINA;
    $("explorar-juegos").replaceChildren();
  }
  tipoActivo = etiqueta.tipo;   // al volver a "Elegir otra", se abre en su tipo
  document.title = `${nombre(etiqueta)} | Siguiente Partida`;
  await pintarResultado();
});