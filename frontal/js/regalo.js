// Para regalar (#/regalo): un cuestionario corto sobre quien recibe el regalo y los juegos que
// mejor encajan. No usa tu colección ni guarda nada: las respuestas van a POST /recomendaciones
// como filtros y, si se conocen juegos que le gustan, como su colección (solo para esa petición).

import { api } from "./api.js";
import { nombreEtiqueta } from "./etiquetas_es.js";
import { cargarEtiquetas, coincide } from "./explorar.js";
import { TIENDAS } from "./ficha.js";
import { ficha, nombreJuego } from "./perfil.js";
import * as rutas from "./rutas.js";
import { $, avisar, avisarError, conBoton, el } from "./ui.js";

const RECOMENDACIONES = 12;
const TEMAS_VISIBLES = 18;   // temas que se ven sin filtrar (los más usados)
const MAX_LE_GUSTAN = 20;

// Cada respuesta: lo que se manda en los filtros y cómo se cuenta en el resumen
const JUGADORES = [
  { texto: "Da igual" },
  { texto: "1, en solitario", filtros: { jugadores: 1 }, resumen: "para jugar en solitario" },
  { texto: "2", filtros: { jugadores: 2 }, resumen: "para 2 personas" },
  { texto: "3", filtros: { jugadores: 3 }, resumen: "para 3 personas" },
  { texto: "4", filtros: { jugadores: 4 }, resumen: "para 4 personas" },
  { texto: "5", filtros: { jugadores: 5 }, resumen: "para 5 personas" },
  { texto: "6 o más", filtros: { jugadores: 6 }, resumen: "para 6 personas o más" },
];
export const DURACIONES = [
  { texto: "Da igual" },
  { texto: "Menos de 30 minutos", filtros: { duracion_max: 30 }, resumen: "de menos de 30 minutos" },
  { texto: "De 30 minutos a 1 hora", filtros: { duracion_min: 30, duracion_max: 60 },
    resumen: "de 30 minutos a 1 hora" },
  { texto: "De 1 a 2 horas", filtros: { duracion_min: 60, duracion_max: 120 }, resumen: "de 1 a 2 horas" },
  { texto: "Más de 2 horas", filtros: { duracion_min: 120 }, resumen: "de más de 2 horas" },
];
const COMPLEJIDADES = [   // peso de BGG, de 1 a 5
  { texto: "Da igual" },
  { texto: "Sencillos, que se explican en cinco minutos", filtros: { peso_max: 2 }, resumen: "sencillos" },
  { texto: "Un punto intermedio", filtros: { peso_min: 2, peso_max: 3 }, resumen: "de complejidad media" },
  { texto: "Densos, para pensar mucho", filtros: { peso_min: 3 }, resumen: "densos" },
];
// Las categorías de BGG, con el texto de esta pregunta y el del resumen; si llegara otra, se
// usaría el nombre de etiquetas_es.js
const CATEGORIAS = {
  Family: ["Familiares", "familiares"],
  Party: ["De fiesta", "de fiesta"],
  Strategy: ["De estrategia", "de estrategia"],
  Thematic: ["Temáticos, con mucha ambientación", "temáticos"],
  Abstract: ["Abstractos", "abstractos"],
  Childrens: ["Infantiles", "infantiles"],
  War: ["De guerra", "de guerra"],
  CGS: ["De cartas o miniaturas coleccionables", "coleccionables"],
};

let etiquetas = new Map();     // id_etiqueta -> etiqueta (categorías y temas)
let temas = [];                // los temas, de más a menos usados
const temasElegidos = new Set();
const leGustan = new Map();    // bgg_id -> juego: los que le gustan o ya tiene quien lo recibe
let sugerencias = [];
let numeroBusqueda = 0;
let preparada = false;

/** "A", "A o B", "A, B o C" (o con "y"). */
function lista(textos, y = "o") {
  return textos.length < 2 ? textos.join("") : `${textos.slice(0, -1).join(", ")} ${y} ${textos.at(-1)}`;
}
const normalizar = (texto) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const minuscula = (texto) => texto.charAt(0).toLowerCase() + texto.slice(1);   // en mitad de una frase

// --------------------------------------------------------------------------- preguntas
/** Un grupo de respuestas de las que se elige una; la primera ("Da igual") viene marcada. */
function opcionesUnica(nombre, respuestas) {
  return respuestas.map((r, i) => el("label", { className: "respuesta" },
    el("input", { type: "radio", name: nombre, value: String(i), defaultChecked: i === 0 }),
    el("span", {}, r.texto)));
}

function elegida(nombre, respuestas) {
  return respuestas[Number(new FormData($("regalo-form")).get(nombre) ?? 0)];
}

function pintarTemas() {
  const filtro = normalizar($("regalo-filtro-temas").value);
  // Los elegidos se ven siempre, aunque el filtro no los incluya
  const visibles = filtro ? temas.filter((t) => coincide(t, filtro))
                          : temas.slice(0, TEMAS_VISIBLES);
  const mostrados = [...temas.filter((t) => temasElegidos.has(t.id_etiqueta) && !visibles.includes(t)),
                     ...visibles];
  $("regalo-temas").replaceChildren(...mostrados.map((t) => el("label", { className: "respuesta" },
    el("input", { type: "checkbox", value: String(t.id_etiqueta), checked: temasElegidos.has(t.id_etiqueta),
                  onchange: (ev) => {
                    if (ev.target.checked) temasElegidos.add(t.id_etiqueta);
                    else temasElegidos.delete(t.id_etiqueta);
                  } }),
    el("span", {}, nombreEtiqueta("tema", t.nombre)))));
  $("regalo-sin-temas").hidden = mostrados.length > 0;
}

async function preparar() {
  $("regalo-jugadores").replaceChildren(...opcionesUnica("jugadores", JUGADORES));
  $("regalo-duracion").replaceChildren(...opcionesUnica("duracion", DURACIONES));
  $("regalo-complejidad").replaceChildren(...opcionesUnica("complejidad", COMPLEJIDADES));

  const todas = await cargarEtiquetas();   // de explorar.js, ya ordenadas de más a menos usadas
  etiquetas = new Map(todas.map((e) => [e.id_etiqueta, e]));
  $("regalo-categorias").replaceChildren(...todas.filter((e) => e.tipo === "categoria").map((e) =>
    el("label", { className: "respuesta" },
      el("input", { type: "checkbox", name: "categoria", value: String(e.id_etiqueta) }),
      el("span", {}, CATEGORIAS[e.nombre]?.[0] ?? nombreEtiqueta("categoria", e.nombre)))));
  temas = todas.filter((e) => e.tipo === "tema");
  pintarTemas();
  preparada = true;
}

$("regalo-filtro-temas").addEventListener("input", pintarTemas);
$("regalo-filtro-temas").addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") ev.preventDefault();   // Enter aquí no envía el cuestionario
});

// --------------------------------------------------------------------------- juegos que le gustan
function pintarLeGustan() {
  $("regalo-le-gustan").replaceChildren(...[...leGustan.values()].map((juego) => el("li", {},
    el("span", { className: "chip" }, nombreJuego(juego),
      el("button", { type: "button", className: "quitar-chip", textContent: "×",
                     "aria-label": `Quitar ${nombreJuego(juego)}`,
                     onclick: () => { leGustan.delete(juego.bgg_id); pintarLeGustan(); pintarSugerencias(); } })))));
}

function pintarSugerencias() {
  $("regalo-sugerencias").replaceChildren(...sugerencias.map((juego) => el("li", {},
    ficha(juego),
    el("div", { className: "acciones" },
      leGustan.has(juego.bgg_id)
        ? el("span", { className: "estado" }, "Añadido")
        : el("button", { type: "button", textContent: "Le gusta o lo tiene",
                         disabled: leGustan.size >= MAX_LE_GUSTAN,
                         onclick: () => { leGustan.set(juego.bgg_id, juego); pintarLeGustan(); pintarSugerencias(); } })))));
}

async function buscarJuego(texto) {
  const pedido = ++numeroBusqueda;
  texto = texto.trim();
  if (texto.length < 2) {
    sugerencias = [];
    pintarSugerencias();
    return;
  }
  const juegos = await api.get(`/juegos?q=${encodeURIComponent(texto)}&limite=5`, { conSesion: false });
  if (pedido !== numeroBusqueda) return;   // mientras tanto se ha escrito otra cosa
  sugerencias = juegos;
  pintarSugerencias();
}

let espera;
$("regalo-texto-juego").addEventListener("input", (ev) => {
  clearTimeout(espera);
  espera = setTimeout(() => buscarJuego(ev.target.value).catch(avisarError), 300);
});
$("regalo-texto-juego").addEventListener("keydown", (ev) => {
  if (ev.key !== "Enter") return;
  ev.preventDefault();   // Enter busca el juego, no envía el cuestionario
  clearTimeout(espera);
  buscarJuego(ev.target.value).catch(avisarError);
});

// --------------------------------------------------------------------------- buscar ideas
function cajaRegalo(r) {
  const nombre = nombreJuego(r.juego);   // en las tiendas, por el nombre con el que se vende aquí
  const q = encodeURIComponent(nombre);
  return el("li", {}, ficha(r.juego),
    el("p", { className: "porque" },
       r.porque ? `Porque le gusta ${nombreJuego(r.porque)}` : "De los más populares que encajan"),
    el("div", { className: "acciones" },
      el("span", { className: "nota-tiendas" }, "Buscar en"),
      TIENDAS.map((t) => el("a", { className: "boton", href: t.url.replace("{q}", q), target: "_blank",
                                   rel: "noopener", title: `Buscar ${nombre} en ${t.nombre}` },
                            t.nombre))));
}

async function buscarIdeas() {
  avisar(null);
  const respuestas = [elegida("jugadores", JUGADORES), elegida("duracion", DURACIONES),
                      elegida("complejidad", COMPLEJIDADES)];
  const categorias = [...$("regalo-categorias").querySelectorAll("input:checked")].map((c) => Number(c.value));
  const filtros = Object.assign({}, ...respuestas.map((r) => r.filtros),
                                { etiquetas: [...categorias, ...temasElegidos] });
  const respuesta = await api.post("/recomendaciones", {
    coleccion: [...leGustan.keys()].map((bggId) => ({ bgg_id: bggId })),
    filtros,
    k: RECOMENDACIONES,
  }, { conSesion: false });

  // Resumen de lo pedido, en una frase
  const nombre = (id) => etiquetas.get(id)?.nombre ?? String(id);
  const partes = [
    ...respuestas.map((r) => r.resumen),
    categorias.length ? lista(categorias.map((id) => CATEGORIAS[nombre(id)]?.[1]
                                                     ?? minuscula(nombreEtiqueta("categoria", nombre(id))))) : null,
    temasElegidos.size ? `con tema ${lista([...temasElegidos].map((id) => minuscula(nombreEtiqueta("tema", nombre(id)))))}` : null,
    leGustan.size ? `parecidos a ${lista([...leGustan.values()].map(nombreJuego), "y")}` : null,
  ].filter(Boolean);
  // Sin punto final si la frase ya acaba en "!" o "?" (¡Aventureros al Tren!)
  const frase = `Has buscado juegos ${partes.join(", ")}`;
  $("regalo-resumen").textContent = partes.length
    ? frase + (/[!?]$/.test(frase) ? "" : ".")
    : "No has marcado nada, así que salen los más populares del catálogo.";

  const n = respuesta.candidatos;
  const textos = [n === 0
    ? "Ningún juego del catálogo cumple todo a la vez. Prueba a marcar «Da igual» en alguna " +
      "pregunta o a quitar algún tema."
    : `${n.toLocaleString("es-ES")} ${n === 1 ? "juego cumple" : "juegos cumplen"} lo que buscas; ` +
      "estos son los que mejor encajan."];
  if (respuesta.ignorados.length) {
    textos.push(`${respuesta.ignorados.length} de los juegos que le gustan no tienen valoraciones ` +
                "en los datos y no cuentan.");
  }
  $("regalo-cuantos").textContent = textos.join(" ");
  $("regalo-juegos").replaceChildren(...respuesta.recomendaciones.map(cajaRegalo));

  $("regalo-resultado").hidden = false;
  const titulo = $("regalo-titulo-resultado");
  const suave = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  titulo.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "start" });
  titulo.focus({ preventScroll: true });
}

$("regalo-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  conBoton($("regalo-buscar"), buscarIdeas);
});

$("regalo-limpiar").addEventListener("click", () => {
  $("regalo-form").reset();   // las respuestas únicas vuelven a "Da igual"
  temasElegidos.clear();
  leGustan.clear();
  sugerencias = [];
  pintarTemas();
  pintarLeGustan();
  pintarSugerencias();
  $("regalo-resultado").hidden = true;
  window.scrollTo(0, 0);
});

// --------------------------------------------------------------------------- pantalla
rutas.alEntrar("regalo", async () => {
  if (!preparada) await preparar();
});