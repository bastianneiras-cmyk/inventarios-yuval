/** ui.js — Piezas de interfaz del móvil: avisos, hojas inferiores, listas y selector de cantidad. */
import { h, icono } from '../shared/js/dom.js';

/* ---------- Capas (hojas y escáner): el botón Atrás del teléfono las cierra ---------- */

const capas = [];

export function abrirCapa(nodo, { alCerrar, alCodigo } = {}) {
  const c = { nodo, alCerrar, alCodigo, foco: document.activeElement };
  capas.push(c);
  document.body.append(nodo);
  return () => cerrarCapa(c);
}

function cerrarCapa(c) {
  const i = capas.indexOf(c);
  if (i < 0) return;
  capas.splice(i, 1);
  c.nodo.remove();
  if (c.alCerrar) c.alCerrar();
  if (c.foco && c.foco.isConnected) c.foco.focus({ preventScroll: true });
}

export const capaActual = () => capas[capas.length - 1];

/** true si había algo que cerrar. */
export function cerrarCapaActual() {
  const c = capaActual();
  if (c) cerrarCapa(c);
  return !!c;
}

window.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarCapaActual(); });

/** Hoja inferior. contenido(cerrar) devuelve los nodos. */
export function hoja(titulo, contenido, opciones) {
  const cuerpo = h('div', { class: 'hoja-cuerpo' });
  const panel = h('section', { class: 'hoja', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, tabindex: '-1' },
    h('header', { class: 'hoja-titulo' }, h('h2', {}, titulo),
      h('button', { type: 'button', class: 'redondo', 'aria-label': 'Cerrar', onclick: () => cerrar() }, icono('cerrar'))),
    cuerpo);
  const fondo = h('div', { class: 'velo', onclick: (e) => { if (e.target === fondo) cerrar(); } }, panel);
  const cerrar = abrirCapa(fondo, opciones);
  cuerpo.append(...[contenido(cerrar)].flat().filter(Boolean));
  panel.focus({ preventScroll: true });
  return cerrar;
}

/** Pregunta y devuelve true o false. */
export function confirmar(titulo, texto, boton, cancelar = 'Cancelar') {
  return new Promise((ok) => {
    let respuesta = false;
    hoja(titulo, (cerrar) => [
      h('p', {}, texto),
      h('div', { class: 'pila' },
        h('button', { type: 'button', class: 'boton principal', onclick: () => { respuesta = true; cerrar(); } }, boton),
        h('button', { type: 'button', class: 'boton', onclick: cerrar }, cancelar))
    ], { alCerrar: () => ok(respuesta) });
  });
}

/* ---------- Aviso breve ---------- */

let zona = null, reloj = 0;

export function aviso(texto, tipo = '') {
  if (!zona) {
    zona = h('div', { class: 'aviso-breve', role: 'status', 'aria-live': 'polite' });
    document.body.append(zona);
  }
  document.body.append(zona); // siempre encima de las capas
  zona.textContent = texto;
  zona.className = 'aviso-breve visible ' + tipo;
  clearTimeout(reloj);
  reloj = setTimeout(() => { zona.className = 'aviso-breve ' + tipo; }, tipo === 'mal' ? 5000 : 2600);
}

export function ocultarAviso() {
  if (zona) zona.classList.remove('visible');
}

/* ---------- Piezas ---------- */

/** Fila tocable: título, detalle y algo a la derecha. */
export function fila({ titulo, detalle, derecha, alTocar, clase, iconoIzq, deshabilitada }) {
  const contenido = [
    iconoIzq && icono(iconoIzq),
    h('span', { class: 'fila-texto' }, h('strong', {}, titulo), detalle && h('span', { class: 'detalle' }, detalle)),
    derecha !== undefined && h('span', { class: 'fila-derecha' }, derecha)
  ];
  return alTocar
    ? h('button', { type: 'button', class: 'fila ' + (clase || ''), onclick: alTocar, disabled: deshabilitada }, contenido)
    : h('div', { class: 'fila ' + (clase || '') }, contenido);
}

/** − n +. alCambiar(n). Con minimo 0, en 1 el botón menos es un basurero. */
export function contador(valor, alCambiar, { minimo = 0, maximo = 9999, nombre = '' } = {}) {
  const poner = (n) => alCambiar(Math.max(minimo, Math.min(maximo, n)));
  return h('div', { class: 'contador' },
    h('button', { type: 'button', 'aria-label': (valor === 1 && minimo === 0 ? 'Quitar ' : 'Restar ') + nombre, disabled: valor <= minimo, onclick: () => poner(valor - 1) },
      icono(valor === 1 && minimo === 0 ? 'borrar' : 'menos')),
    h('input', {
      type: 'text', inputmode: 'numeric', value: String(valor), 'aria-label': 'Cantidad de ' + nombre, enterkeyhint: 'done',
      onfocus: (e) => e.target.select(),
      onchange: (e) => poner(/^\d+$/.test(e.target.value.trim()) ? Number(e.target.value) : valor)
    }),
    h('button', { type: 'button', 'aria-label': 'Sumar ' + nombre, disabled: valor >= maximo, onclick: () => poner(valor + 1) }, icono('mas')));
}

export function vacio(titulo, texto) {
  return h('div', { class: 'vacio' }, h('strong', {}, titulo), texto && h('p', {}, texto));
}

/** Buscador con botón de escáner. alBuscar(texto) en cada cambio; alEnter(texto) al confirmar. */
export function buscador({ marcador, alBuscar, alEnter, alEscanear, valor = '' }) {
  const entrada = h('input', {
    type: 'search', class: 'entrada', placeholder: marcador, 'aria-label': marcador, value: valor,
    autocomplete: 'off', autocorrect: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search',
    oninput: (e) => alBuscar(e.target.value),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (alEnter) alEnter(e.target.value); else e.target.blur(); } }
  });
  const nodo = h('div', { class: 'buscador' }, entrada,
    alEscanear && h('button', { type: 'button', class: 'boton escanear', onclick: alEscanear }, icono('escanear'), 'Escanear'));
  return { nodo, entrada, limpiar: () => { entrada.value = ''; alBuscar(''); } };
}
