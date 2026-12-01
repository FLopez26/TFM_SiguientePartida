// Ficha de un juego (#/juego/13): portada, los datos de la caja, etiquetas, búsquedas en tiendas
// y juegos parecidos según el modelo. Los datos salen de GET /juegos/{bgg_id}; los parecidos, de
// POST /recomendaciones con ese único juego como colección. Si el juego se vende en España con
// otro nombre, ese es el título y el de BoardGameGeek va debajo.

import { api } from "./api.js";
import { nombreEtiqueta } from "./etiquetas_es.js";
import { cargarEtiquetas } from "./explorar.js";
import { botonesGuardar, cajaRecomendacion, idsEn, nombreJuego } from "./perfil.js";
import * as rutas from "./rutas.js";
import { $, el } from "./ui.js";

const PARECIDOS = 6;

// Búsquedas en tiendas, sin precios (el plan deja fuera los precios reales y el scraping).
// Para añadir una tienda basta con su dirección de búsqueda: {q} se cambia por el nombre.
export const TIENDAS = [
  { nombre: "Zacatrus", url: "https://zacatrus.es/catalogsearch/result/?q={q}" },
  { nombre: "Amazon", url: "https://www.amazon.es/s?k={q}+juego+de+mesa" },
];

const TIPOS = [["mecanica", "Mecánicas"], ["tema", "Temas"], ["categoria", "Categorías"],
               ["subcategoria", "Subcategorías"]];
const COMPLEJIDAD = ["", "Baja", "Media-baja", "Media", "Media-alta", "Alta"];   // peso redondeado

// Iconos de la tira de datos, como los del lateral de una caja. Son constantes de este fichero:
// es lo único de la web que se pinta como HTML.
const ICONOS = {
  jugadores: '<svg viewBox="0 0 24 24"><circle cx="9" cy="7" r="3.2"/><path d="M2.5 20c0-3.8 2.9-6.5 6.5-6.5s6.5 2.7 6.5 6.5z"/><circle cx="17" cy="8" r="2.6"/><path d="M16.2 13.6c3.2-.3 5.8 2.2 5.8 5.4h-4.6c0-2-.4-3.9-1.2-5.4z"/></svg>',
  duracion: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.8" fill="none" stroke-width="2.2"/><path d="M12 7v5.2l3.4 2" fill="none" stroke-width="2.2" stroke-linecap="round"/></svg>',
  edad: '<svg viewBox="0 0 24 24"><circle cx="10" cy="6.5" r="3"/><path d="M4.5 20c0-3.6 2.4-6.2 5.5-6.2s5.5 2.6 5.5 6.2z"/><path d="M19 9v6M16 12h6" fill="none" stroke-width="2.2" stroke-linecap="round"/></svg>',
  peso: '<svg viewBox="0 0 24 24"><path d="M8.6 9.5a3.4 3.4 0 1 1 6.8 0" fill="none" stroke-width="2.2"/><path d="M6.2 11h11.6l1.7 9H4.5z"/></svg>',
};

let numeroPeticion = 0;      // para descartar respuestas de una ficha que ya no está abierta
let huboNavegacion = false;  // se ha cambiado de pantalla desde que se cargó la página

addEventListener("hashchange", () => { huboNavegacion = true; });

// --------------------------------------------------------------------------- textos
const decimal = (n) => String(n).replace(".", ",");
const numero = (n) => n.toLocaleString("es-ES");

/** [3, 4] -> "3 o 4"; [2, 3, 4, 5] -> "de 2 a 5"; [1, 3, 5] -> "1, 3 o 5". */
function listaNumeros(n) {
  const seguidos = n.every((x, i) => i === 0 || x === n[i - 1] + 1);
  if (n.length > 2 && seguidos) return `de ${n[0]} a ${n.at(-1)}`;
  return n.length === 1 ? String(n[0]) : `${n.slice(0, -1).join(", ")} o ${n.at(-1)}`;
}

function textoBgg(f) {
  const partes = [];
  if (f.nota_media_bgg) {
    partes.push(`Nota media en BoardGameGeek: ${decimal(f.nota_media_bgg.toFixed(1))}` +
                (f.n_valoraciones_bgg ? ` con ${numero(f.n_valoraciones_bgg)} valoraciones` : "") +
                (f.rank_general ? `, puesto ${numero(f.rank_general)} del ranking.` : "."));
  }
  if (f.n_expansiones) {
    partes.push(`Tiene ${f.n_expansiones} ${f.n_expansiones === 1 ? "expansión" : "expansiones"}.`);
  }
  return partes.join(" ");
}

// --------------------------------------------------------------------------- piezas
function icono(nombre) {
  const caja = el("span", { className: "icono", "aria-hidden": "true" });
  caja.innerHTML = ICONOS[nombre];
  return caja;
}

/** La tira de datos de la caja: jugadores, duración, edad y complejidad (los que haya). */
function tiraDatos(f) {
  const datos = [];
  if (f.min_jugadores) {
    const valor = !f.max_jugadores ? `${f.min_jugadores}+`
                : f.min_jugadores === f.max_jugadores ? String(f.min_jugadores)
                : `${f.min_jugadores}–${f.max_jugadores}`;
    datos.push(["jugadores", valor, f.max_jugadores === 1 ? "jugador" : "jugadores"]);
  }
  if (f.duracion_fabricante) datos.push(["duracion", String(f.duracion_fabricante), "minutos"]);
  if (f.edad_min_fabricante) datos.push(["edad", `${f.edad_min_fabricante}+`, "años"]);
  if (f.peso) {
    datos.push(["peso", COMPLEJIDAD[Math.round(f.peso)],
                `complejidad: ${decimal(f.peso.toFixed(1))} de 5`]);
  }
  if (!datos.length) return null;
  return el("ul", { className: "tira-datos" }, datos.map(([nombre, valor, texto]) =>
    el("li", {}, icono(nombre), el("strong", {}, valor), el("span", {}, texto))));
}

function bloqueEtiquetas(f, todas) {
  // Cada etiqueta lleva a Explorar; si no se han podido cargar sus ids, se ven sin enlace
  const ids = new Map((todas ?? []).map((e) => [`${e.tipo}|${e.nombre}`, e.id_etiqueta]));
  const grupos = TIPOS.filter(([tipo]) => f.etiquetas[tipo].length).map(([tipo, titulo]) =>
    el("div", { className: "grupo-etiquetas" },
      el("h3", {}, titulo),
      el("ul", { className: "chips" }, f.etiquetas[tipo]
        .map((nombre) => [nombre, nombreEtiqueta(tipo, nombre)])
        .sort(([, a], [, b]) => a.localeCompare(b, "es"))   // por orden alfabético en español
        .map(([nombre, texto]) => {
          const id = ids.get(`${tipo}|${nombre}`);
          return el("li", {}, id ? el("a", { className: "chip", href: rutas.enlace("explorar", id) }, texto)
                                 : el("span", { className: "chip" }, texto));
        }))));
  if (!grupos.length) return null;
  return el("div", { className: "bloque" },
    el("h2", {}, "Cómo es"),
    el("p", { className: "nota" }, "Pulsa una etiqueta para ver más juegos que la tienen."),
    grupos);
}

function bloqueTiendas(f) {
  // Por el nombre con el que se vende en España, si es otro: es como lo tienen las tiendas
  const q = encodeURIComponent(nombreJuego(f));
  return el("div", { className: "bloque" },
    el("h2", {}, "Dónde encontrarlo"),
    el("p", { className: "nota" }, f.nombre_es
      ? "Son búsquedas por el nombre con el que se vende en España: el precio y si hay " +
        "existencias se ven en cada tienda."
      : "Son búsquedas por el nombre que tiene en BoardGameGeek: el precio y si hay existencias " +
        "se ven en cada tienda. En España algunos juegos se venden con otro nombre."),
    el("ul", { className: "tiendas" }, TIENDAS.map((t) => el("li", {},
      el("a", { className: "boton", href: t.url.replace("{q}", q), target: "_blank", rel: "noopener" },
         `Buscar en ${t.nombre}`)))));
}

function pintar(f, todas) {
  const nombre = nombreJuego(f);
  $("juego-nombre").textContent = nombre;
  document.title = `${nombre} | Siguiente Partida`;
  const recomendados = f.jugadores_recomendados.length
    ? `La comunidad de BoardGameGeek lo recomienda con ${listaNumeros(f.jugadores_recomendados)} ` +
      `${f.jugadores_recomendados.length === 1 && f.jugadores_recomendados[0] === 1 ? "jugador" : "jugadores"}.`
    : null;
  $("juego-contenido").replaceChildren(...[
    f.nombre_es ? el("p", { className: "juego-original" }, `En BoardGameGeek se llama ${f.nombre}`)
                : null,
    el("div", { className: "juego-cabecera" },
      f.imagen_url ? el("img", { className: "juego-portada", src: f.imagen_url, alt: `Portada de ${nombre}` })
                   : el("div", { className: "juego-portada sin-imagen" }),
      el("div", { className: "juego-resumen" },
        f.anio ? el("p", { className: "juego-anio" },
                    f.anio < 0 ? `Publicado en el ${-f.anio} a. C.` : `Publicado en ${f.anio}`) : null,
        tiraDatos(f),
        recomendados ? el("p", { className: "nota" }, recomendados) : null,
        botonesGuardar(f.bgg_id),
        el("p", { className: "nota" }, textoBgg(f), " ",
           el("a", { href: f.url_bgg, target: "_blank", rel: "noopener" }, "Ver en BoardGameGeek")))),
    bloqueEtiquetas(f, todas),
    bloqueTiendas(f),
    el("div", { id: "juego-parecidos-bloque", className: "bloque", hidden: true },
      el("h2", {}, `Si te gusta ${nombre}`),
      el("p", { className: "nota" }, "Los elige el modelo: son los juegos que más se repiten " +
                                     "entre las personas que también tienen este."),
      el("ol", { id: "juego-parecidos", className: "juegos cajas" })),
  ].filter(Boolean));
}

async function pintarParecidos(f, pedido) {
  // No salen los que ya tienes ni tus descartes (el propio juego cuenta aunque sea tuyo)
  const excluir = idsEn("coleccion", "descarte").filter((b) => b !== f.bgg_id);
  const r = await api.post("/recomendaciones",
                           { coleccion: [{ bgg_id: f.bgg_id }], excluir, k: PARECIDOS },
                           { conSesion: false });
  if (pedido !== numeroPeticion) return;
  // Solo los vecinos de verdad: los que el modelo rellena por popularidad no traen "porque". Si
  // el juego no tiene valoraciones en los datos, el modelo no lo conoce y no hay parecidos
  const parecidos = r.recomendaciones.filter((x) => x.porque);
  if (!parecidos.length) return;
  $("juego-parecidos").replaceChildren(...parecidos.map((x) => cajaRecomendacion(x)));
  $("juego-parecidos-bloque").hidden = false;
}

// --------------------------------------------------------------------------- pantalla
function noEsta() {
  $("juego-nombre").textContent = "Este juego no está en el catálogo";
  $("juego-contenido").replaceChildren(el("p", { className: "nota" },
    "Puede que el enlace esté mal o que el catálogo se haya regenerado. Búscalo por su nombre en ",
    el("a", { href: rutas.enlace("mis-juegos") }, "Mis juegos"), "."));
}

$("juego-volver").addEventListener("click", () => history.back());

rutas.alEntrar("juego", async ([id]) => {
  const pedido = ++numeroPeticion;
  // "Volver" solo si se ha llegado desde otra pantalla de la web; abriendo el enlace
  // directamente, volver atrás sacaría de la web. Se apunta en la entrada del historial, así
  // que sigue siendo correcto al ir adelante y atrás
  if (history.state === null) history.replaceState({ anterior: huboNavegacion }, "");
  $("juego-volver").hidden = !history.state?.anterior;
  $("juego-nombre").textContent = "Cargando…";
  $("juego-contenido").replaceChildren();

  const bggId = Number(id);
  if (!Number.isInteger(bggId) || bggId < 1) return noEsta();
  let f, todas;
  try {
    [f, todas] = await Promise.all([api.get(`/juegos/${bggId}`, { conSesion: false }),
                                    cargarEtiquetas().catch(() => null)]);
  } catch (e) {
    if (pedido !== numeroPeticion) return;
    if (e.estado === 404) return noEsta();
    $("juego-nombre").textContent = "No se ha podido cargar el juego";
    throw e;
  }
  if (pedido !== numeroPeticion) return;
  pintar(f, todas);
  await pintarParecidos(f, pedido);
});