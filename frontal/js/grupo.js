// Para jugar en grupo (#/grupo): el grupo elige si quiere jugar a uno de los juegos que ya
// tiene entre todos o comprar uno que no tenga nadie, y el modelo elige el que mejor encaja con
// todos (POST /recomendaciones/grupo, ver api/grupo.py). Tú cuentas con tu colección guardada;
// de los demás se buscan sus juegos aquí. Los nombres no salen del navegador: a la API solo le
// llegan las colecciones, en orden, y nada se guarda.

import { api } from "./api.js";
import { TIENDAS } from "./ficha.js";
import { ficha, idsEn, nombreJuego } from "./perfil.js";
import { DURACIONES } from "./regalo.js";
import * as rutas from "./rutas.js";
import { $, avisar, avisarError, conBoton, el } from "./ui.js";

const MAX_PERSONAS = 8;          // como la API
const MAX_JUEGOS_PERSONA = 50;
const RECOMENDACIONES = 10;

const MODOS = {
  jugar: { boton: "Elegir juego", titulo: "Para jugar ahora", buscar: "Busca un juego que tenga",
           juegos: "De cada persona, los juegos que tiene: el modelo elegirá uno de ellos." },
  comprar: { boton: "Buscar juegos para comprar", titulo: "Para comprar",
             buscar: "Busca un juego que tenga o que le guste",
             juegos: "De cada persona, los juegos que tiene o que le gustan: no saldrá ninguno de ellos." },
};

const otros = [];   // las demás personas: { nombre (input), juegos (Map), ... }
let preparada = false;

/** "A", "A y B", "A, B y C". */
function lista(textos) {
  return textos.length < 2 ? textos.join("") : `${textos.slice(0, -1).join(", ")} y ${textos.at(-1)}`;
}

const modo = () => new FormData($("grupo-form")).get("modo");
const yoJuego = () => $("grupo-yo").checked;
const totalPersonas = () => otros.length + (yoJuego() ? 1 : 0);

/** Nombre de una de las demás personas: el que se ha escrito o "Persona N". */
function nombre(persona) {
  const n = otros.indexOf(persona) + (yoJuego() ? 2 : 1);
  return persona.nombre.value.trim() || `Persona ${n}`;
}

// --------------------------------------------------------------------------- personas
function pintarTu() {
  const n = idsEn("coleccion").length;
  $("grupo-tu-coleccion").textContent = n
    ? `Con tu colección: ${n} ${n === 1 ? "juego" : "juegos"}.`
    : "Tu colección está vacía: añade tus juegos en «Mis juegos» para que cuenten tus gustos.";
}

/** Textos que dependen del modo y del número de personas. */
function pintarTextos() {
  const m = MODOS[modo()];
  $("grupo-buscar").textContent = m.boton;
  $("grupo-explicacion-juegos").textContent = m.juegos;
  otros.forEach((p, i) => {
    p.nombre.placeholder = `Persona ${i + (yoJuego() ? 2 : 1)}`;
    p.texto.placeholder = m.buscar;
    p.quitar.setAttribute("aria-label", `Quitar a ${nombre(p)}`);
  });
  const total = totalPersonas();
  $("grupo-anadir").disabled = total >= MAX_PERSONAS;
  $("grupo-jugadores").textContent = total < 2
    ? "Hacen falta al menos dos personas."
    : `Sois ${total}: solo saldrán juegos que admitan ${total} jugadores.`;
}

function pintarJuegos(persona) {
  persona.elegidos.replaceChildren(...[...persona.juegos.values()].map((juego) => el("li", {},
    el("span", { className: "chip" }, nombreJuego(juego),
      el("button", { type: "button", className: "quitar-chip", textContent: "×",
                     "aria-label": `Quitar ${nombreJuego(juego)} de ${nombre(persona)}`,
                     onclick: () => { persona.juegos.delete(juego.bgg_id); pintarJuegos(persona); pintarSugerencias(persona); } })))));
}

function pintarSugerencias(persona) {
  persona.sugerencias.replaceChildren(...persona.resultados.map((juego) => el("li", {},
    ficha(juego),
    el("div", { className: "acciones" },
      persona.juegos.has(juego.bgg_id)
        ? el("span", { className: "estado" }, "Añadido")
        : el("button", { type: "button", textContent: "Añadir",
                         disabled: persona.juegos.size >= MAX_JUEGOS_PERSONA,
                         onclick: () => {
                           persona.juegos.set(juego.bgg_id, juego);
                           pintarJuegos(persona);
                           pintarSugerencias(persona);
                         } })))));
}

async function buscarJuego(persona) {
  const pedido = ++persona.numeroBusqueda;
  const texto = persona.texto.value.trim();
  if (texto.length < 2) {
    persona.resultados = [];
    pintarSugerencias(persona);
    return;
  }
  const juegos = await api.get(`/juegos?q=${encodeURIComponent(texto)}&limite=5`, { conSesion: false });
  if (pedido !== persona.numeroBusqueda) return;   // mientras tanto se ha escrito otra cosa
  persona.resultados = juegos;
  pintarSugerencias(persona);
}

/** Una persona más. Sus elementos se crean una sola vez, para no perder lo que se escribe. */
function anadirPersona() {
  const persona = { juegos: new Map(), resultados: [], numeroBusqueda: 0, espera: null };
  persona.nombre = el("input", { type: "text", className: "persona-nombre", maxLength: 30,
                                 autocomplete: "off", "aria-label": "Nombre (opcional)" });
  persona.texto = el("input", { type: "search", autocomplete: "off", maxLength: 100,
                                "aria-label": "Buscar un juego de esta persona" });
  persona.quitar = el("button", { type: "button", className: "secundario", textContent: "Quitar",
                                  onclick: () => quitarPersona(persona) });
  persona.sugerencias = el("ul", { className: "juegos" });
  persona.elegidos = el("ul", { className: "chips" });
  persona.caja = el("li", { className: "persona" },
    el("div", { className: "persona-cabecera" }, persona.nombre, persona.quitar),
    persona.texto, persona.sugerencias, persona.elegidos);

  persona.nombre.addEventListener("input", () => { pintarTextos(); pintarJuegos(persona); });
  persona.texto.addEventListener("input", () => {
    clearTimeout(persona.espera);
    persona.espera = setTimeout(() => buscarJuego(persona).catch(avisarError), 300);
  });
  persona.texto.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();   // Enter busca el juego, no envía el formulario
    clearTimeout(persona.espera);
    buscarJuego(persona).catch(avisarError);
  });

  otros.push(persona);
  $("grupo-personas").append(persona.caja);
  pintarTextos();
  return persona;
}

function quitarPersona(persona) {
  otros.splice(otros.indexOf(persona), 1);
  persona.caja.remove();
  pintarTextos();
  for (const p of otros) pintarJuegos(p);   // los nombres por defecto cambian de número
}

// --------------------------------------------------------------------------- resultado
function textoEncaje(p, esTu, sinJuegos) {
  if (p.lo_tiene) return esTu ? "Lo tienes" : "Lo tiene";
  if (p.porque) return `${esTu ? "Porque tienes" : "Porque tiene"} ${nombreJuego(p.porque)}`;
  if (sinJuegos) return esTu ? "Tu colección está vacía" : "No ha dicho juegos";
  return esTu ? "No tienes nada parecido" : "No tiene nada parecido";
}

function cajaGrupo(r, nombres, tu, sinJuegos, conTiendas) {
  const nombreTienda = nombreJuego(r.juego);   // en las tiendas, por el nombre con el que se vende aquí
  const q = encodeURIComponent(nombreTienda);
  return el("li", {}, ficha(r.juego),
    el("ul", { className: "encajes" }, r.personas.map((p) => el("li", {},
      el("span", { className: "quien" }, nombres[p.persona]),
      el("span", { className: "motivo" }, textoEncaje(p, p.persona === tu, sinJuegos[p.persona])),
      // Cuánto le encaja a esa persona (de 0 a 1): la barra solo acompaña al texto
      el("span", { className: "medidor", "aria-hidden": "true" },
         el("span", { style: `width: ${Math.round(p.puntos * 100)}%` }))))),
    conTiendas
      ? el("div", { className: "acciones" },
          el("span", { className: "nota-tiendas" }, "Buscar en"),
          TIENDAS.map((t) => el("a", { className: "boton", href: t.url.replace("{q}", q),
                                       target: "_blank", rel: "noopener",
                                       title: `Buscar ${nombreTienda} en ${t.nombre}` }, t.nombre)))
      : null);
}

async function buscar() {
  avisar(null);
  const personas = [];
  const nombres = [];
  if (yoJuego()) {
    personas.push({ coleccion: idsEn("coleccion").map((b) => ({ bgg_id: b })) });
    nombres.push("Tú");
  }
  for (const p of otros) {
    personas.push({ coleccion: [...p.juegos.keys()].map((b) => ({ bgg_id: b })) });
    nombres.push(nombre(p));
  }
  if (personas.length < 2) {
    avisar("Hacen falta al menos dos personas: añade a alguien más o marca «Juego yo también».");
    return;
  }
  const m = modo();
  const duracion = DURACIONES[Number(new FormData($("grupo-form")).get("duracion") ?? 0)];
  const respuesta = await api.post("/recomendaciones/grupo", {
    modo: m,
    personas,
    excluir: idsEn("descarte"),   // lo que has dicho que no te interesa no sale
    filtros: { jugadores: personas.length, ...duracion.filtros },
    k: RECOMENDACIONES,
  }, { conSesion: false });

  const tu = yoJuego() ? 0 : -1;   // tú vas el primero, si juegas
  const sinJuegos = personas.map((p) => p.coleccion.length === 0);
  const quienes = nombres.map((n, i) => (i === tu ? "tú" : n));
  $("grupo-titulo-resultado").textContent = MODOS[m].titulo;
  $("grupo-resumen").textContent = `Sois ${personas.length}: ${lista(quienes)}. Solo salen ` +
    `juegos para ${personas.length} jugadores${duracion.resumen ? ` ${duracion.resumen}` : ""}.`;
  const n = respuesta.candidatos;
  const textos = [];
  if (m === "jugar") {
    textos.push(n === 0
      ? "Ninguno de vuestros juegos cumple eso. Añadid más juegos o marcad «Da igual» en el tiempo."
      : `Entre todos tenéis ${n} ${n === 1 ? "juego que lo cumple" : "juegos que lo cumplen"}; ` +
        "este es el orden en que mejor encajan con todos.");
  } else {
    textos.push(n === 0
      ? "Ningún juego del catálogo cumple eso. Prueba a marcar «Da igual» en el tiempo."
      : `${n.toLocaleString("es-ES")} juegos lo cumplen y no los tiene nadie; estos son los que ` +
        "mejor encajan con todos.");
  }
  const ignorados = respuesta.ignorados.flat().length;
  if (ignorados) {
    textos.push(`${ignorados} ${ignorados === 1 ? "juego no tiene" : "juegos no tienen"} ` +
                "valoraciones en los datos y no cuentan.");
  }
  $("grupo-cuantos").textContent = textos.join(" ");
  $("grupo-juegos").replaceChildren(...respuesta.recomendaciones.map((r) =>
    cajaGrupo(r, nombres, tu, sinJuegos, m === "comprar")));

  $("grupo-resultado").hidden = false;
  const titulo = $("grupo-titulo-resultado");
  const suave = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  titulo.scrollIntoView({ behavior: suave ? "smooth" : "auto", block: "start" });
  titulo.focus({ preventScroll: true });
}

// --------------------------------------------------------------------------- pantalla
function preparar() {
  $("grupo-duracion").replaceChildren(...DURACIONES.map((r, i) => el("label", { className: "respuesta" },
    el("input", { type: "radio", name: "duracion", value: String(i), defaultChecked: i === 0 }),
    el("span", {}, r.texto))));
  anadirPersona();   // de entrada, tú y una persona más
  preparada = true;
}

$("grupo-form").addEventListener("change", (ev) => {
  if (ev.target.name === "modo" || ev.target.id === "grupo-yo") pintarTextos();
});
$("grupo-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  conBoton($("grupo-buscar"), buscar);
});
$("grupo-anadir").addEventListener("click", () => anadirPersona().nombre.focus());

$("grupo-limpiar").addEventListener("click", () => {
  $("grupo-form").reset();   // modo "jugar", tú dentro y el tiempo en "Da igual"
  for (const p of [...otros]) quitarPersona(p);
  anadirPersona();
  $("grupo-resultado").hidden = true;
  window.scrollTo(0, 0);
});

rutas.alEntrar("grupo", () => {
  if (!preparada) preparar();
  pintarTu();   // tu colección puede haber cambiado en "Mis juegos"
  pintarTextos();
});