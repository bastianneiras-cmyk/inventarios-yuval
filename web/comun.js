/** comun.js — Piezas de la versión de escritorio: avisos, ventanas, formularios, buscador y PDF. */
import { h, icono } from '../shared/js/dom.js';
import { llamar, sesion } from '../shared/js/api.js';
import { formatoRut, hoyIso } from '../shared/js/formato.js';
import { maestros } from '../shared/js/maestros.js';

export const rol = () => sesion().usuario.rol;
export const esAdmin = () => rol() === 'ADMIN';
export const registra = () => esAdmin() || rol() === 'BODEGUERO';

/** Bodegas que el usuario puede ver. */
export const misBodegas = () => maestros.bodegas.filter((b) => b.permitida);

/** Cambia de módulo. El parámetro es un código corto (P:078, T:AB12, 15), nunca un RUT: queda en el historial del navegador. */
export function ir(modulo, parametro) {
  location.hash = modulo + (parametro ? '/' + encodeURIComponent(parametro) : '');
}
export const irTrabajador = (rut) => { const t = maestros.trabajador(rut); if (t) ir('cargos', t.qr_id); };

/** Todas las filas de una consulta con páginas. */
export async function traerTodo(accion, datos) {
  let filas = [];
  for (let pagina = 1; ; pagina++) {
    const r = await llamar(accion, { ...datos, pagina, por_pagina: 1000 });
    filas = filas.concat(r.filas);
    if (!r.filas.length || filas.length >= r.total) return Object.assign(r, { filas });
  }
}

const hoyChile = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date(iso)) === hoyIso();
/** El administrador anula todo; el bodeguero, solo lo que registró él mismo hoy. El servidor lo valida de nuevo. */
export const puedeAnular = (usuario, fecha) => esAdmin() || (rol() === 'BODEGUERO' && usuario === sesion().usuario.email && hoyChile(fecha));

/* ---------- Aviso breve ---------- */

let zona = null, reloj = 0;
export function aviso(texto, tipo = 'bien') {
  if (!zona) {
    zona = h('div', { class: 'aviso-breve', role: 'status', 'aria-live': 'polite', popover: 'manual' });
    document.body.append(zona);
  }
  zona.textContent = texto;
  zona.className = 'aviso-breve ' + tipo;
  if (zona.showPopover) { // siempre encima de las ventanas abiertas
    if (zona.matches(':popover-open')) zona.hidePopover();
    zona.showPopover();
  }
  clearTimeout(reloj);
  reloj = setTimeout(() => { if (zona.hidePopover && zona.matches(':popover-open')) zona.hidePopover(); else zona.textContent = ''; }, tipo === 'mal' ? 6000 : 3500);
}

/* ---------- Ventanas ---------- */

/** contenido(cerrar) devuelve los nodos. clase: 'lateral' (fichas) o 'ancha'. Devuelve la función para cerrar. */
export function ventana(titulo, contenido, { clase = '', alCerrar, alEscapar } = {}) {
  const cuerpo = h('div', { class: 'ventana-cuerpo' });
  const nodo = h('dialog', { class: 'ventana ' + clase, 'aria-label': titulo },
    h('header', {}, h('h2', {}, titulo), h('button', { type: 'button', class: 'quitar', 'aria-label': 'Cerrar', onclick: () => nodo.close() }, icono('cerrar'))), cuerpo);
  nodo.addEventListener('close', () => { nodo.remove(); if (alCerrar) alCerrar(); });
  if (alEscapar) nodo.addEventListener('cancel', alEscapar);
  // Un clic fuera cierra las fichas, pero no los formularios: se perdería lo escrito
  if (clase === 'lateral') nodo.addEventListener('mousedown', (e) => { if (e.target === nodo) nodo.close(); });
  const cerrar = () => { if (nodo.open) nodo.close(); };
  document.body.append(nodo);
  cuerpo.append(...[contenido(cerrar)].flat(Infinity).filter(Boolean));
  nodo.showModal();
  return cerrar;
}

export function hayVentana() {
  return !!document.querySelector('dialog[open]');
}

/** Pregunta y devuelve true o false. */
export function confirmar(titulo, texto, boton) {
  return new Promise((ok) => {
    let si = false;
    ventana(titulo, (cerrar) => [h('p', {}, texto), h('div', { class: 'acciones' },
      h('button', { type: 'button', class: 'boton', onclick: cerrar }, 'Cancelar'),
      h('button', { type: 'button', class: 'boton principal', onclick: () => { si = true; cerrar(); } }, boton))], { alCerrar: () => ok(si) });
  });
}

/* ---------- Formularios ---------- */

/**
 * campos: [{ id, nombre, tipo, opciones, requerido, ayuda, fijo, entero (ocupa la fila) }]
 * tipo: texto, numero, fecha, lista, si, area, correo, trabajador, producto.
 * alEnviar(valores) puede lanzar un error: se muestra junto al campo que indique el servidor.
 */
export function formulario({ campos, valores = {}, boton, alEnviar, cancelar, extra }) {
  const lectores = {}, controles = {};
  const mensaje = h('p', { class: 'aviso-error entero', role: 'alert', hidden: true });
  const enviar = h('button', { class: 'boton principal' }, boton);
  const nodos = campos.map((c) => {
    const v = valores[c.id], comun = { required: c.requerido, disabled: c.fijo };
    let control;
    if (c.tipo === 'si') {
      control = h('input', { type: 'checkbox', checked: v, disabled: c.fijo });
      lectores[c.id] = () => control.checked;
      controles[c.id] = control;
      return h('label', { class: 'casilla' + (c.entero ? ' entero' : '') }, control, h('span', {}, c.nombre, c.ayuda && h('span', { class: 'ayuda' }, c.ayuda)));
    }
    if (c.tipo === 'lista') {
      control = h('select', comun, (c.requerido && v ? [] : [['', c.vacia || 'Elige…']]).concat(c.opciones).map(([k, n]) => h('option', { value: k, selected: k === (v ?? '') }, n)));
    } else if (c.tipo === 'area') {
      control = h('textarea', { ...comun, rows: c.filas || '3', maxlength: c.max || '300' }, v || '');
    } else if (c.tipo === 'trabajador' || c.tipo === 'producto') {
      let elegido = v || '';
      const persona = c.tipo === 'trabajador', alElegir = (x) => { elegido = x ? (persona ? x.rut : x.codigo) : ''; };
      const b = (persona ? buscadorTrabajador : buscadorProducto)({ valor: elegido, alElegir });
      lectores[c.id] = () => {
        if (!elegido && b.entrada.value.trim()) throw Object.assign(new Error(`${c.nombre}: elige ${persona ? 'una persona' : 'un producto'} de la lista.`), { extra: { campo: c.id } });
        return elegido;
      };
      controles[c.id] = b.entrada;
      return h('label', { class: 'campo' + (c.entero ? ' entero' : '') }, c.nombre, b.nodo, c.ayuda && h('span', { class: 'ayuda' }, c.ayuda));
    } else {
      control = h('input', {
        ...comun, type: { fecha: 'date', correo: 'email' }[c.tipo] || 'text', inputmode: c.tipo === 'numero' ? 'numeric' : null,
        value: v === null || v === undefined ? '' : String(v), maxlength: c.max || null, autocomplete: 'off', placeholder: c.ejemplo || null
      });
    }
    lectores[c.id] = () => control.value.trim();
    controles[c.id] = control;
    return h('label', { class: 'campo' + (c.entero ? ' entero' : '') }, c.nombre, control, c.ayuda && h('span', { class: 'ayuda' }, c.ayuda));
  });

  const leer = () => Object.fromEntries(campos.filter((c) => !c.fijo || c.enviar).map((c) => [c.id, lectores[c.id]()]));
  const form = h('form', { class: 'formulario', onsubmit: async (e) => {
    e.preventDefault();
    mensaje.hidden = true;
    Object.values(controles).forEach((c) => c.removeAttribute('aria-invalid'));
    enviar.disabled = true;
    try {
      await alEnviar(leer());
    } catch (x) {
      mensaje.textContent = x.message;
      mensaje.hidden = false;
      const malo = x.extra && controles[x.extra.campo];
      if (malo) { malo.setAttribute('aria-invalid', 'true'); malo.focus(); } else mensaje.scrollIntoView({ block: 'nearest' });
    }
    enviar.disabled = false;
  } }, nodos, extra, mensaje, h('div', { class: 'acciones entero' }, cancelar && h('button', { type: 'button', class: 'boton', onclick: cancelar }, 'Cancelar'), enviar));
  return Object.assign(form, { leer, controles });
}

/** Abre un formulario en una ventana. alEnviar(valores, cerrar). */
export function ventanaFormulario(titulo, opciones) {
  let escrito = false;
  return ventana(titulo, (cerrar) => [opciones.intro && h('p', {}, opciones.intro), h('div', { oninput: () => { escrito = true; } },
    formulario({ ...opciones, cancelar: cerrar, alEnviar: async (v) => { await opciones.alEnviar(v, cerrar); cerrar(); } }))], {
    clase: opciones.clase,
    // Escape no cierra si ya se escribió algo: se perdería
    alEscapar: (e) => { if (escrito) { e.preventDefault(); aviso('Usa Cancelar para cerrar sin guardar.', 'mal'); } }
  });
}

export const campoLista = (nombre, opciones, alCambiar, valor = '') => h('label', { class: 'campo' }, nombre,
  h('select', { onchange: (e) => alCambiar(e.target.value) }, opciones.map(([v, n]) => h('option', { value: v, selected: v === valor }, n))));

export function campoTexto(nombre, alCambiar, { valor = '', espera = 0, tipo = 'search' } = {}) {
  let r = 0;
  return h('label', { class: 'campo' + (tipo === 'search' ? ' crece' : '') }, nombre, h('input', {
    type: tipo, value: valor, autocomplete: 'off', oninput: (e) => {
      clearTimeout(r);
      const v = e.target.value;
      if (espera) r = setTimeout(() => alCambiar(v), espera); else alCambiar(v);
    }
  }));
}

export const opcionesBodega = (todas) => [['', todas], ...misBodegas().map((b) => [b.id, b.nombre])];

/* ---------- Buscador con autocompletado ---------- */

let serial = 0;

/** buscar(texto) devuelve [{ titulo, detalle, valor }]. alElegir(valor) recibe null si se borra lo escrito. */
export function crearBuscador({ marcador, buscar, alElegir, texto = '', limpiar = false }) {
  const id = 'lista-' + (++serial);
  let opciones = [], activa = -1, elegido = texto;
  const lista = h('ul', { class: 'sugerencias', id, role: 'listbox', hidden: true });
  const entrada = h('input', {
    type: 'text', class: 'entrada', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': id, 'aria-autocomplete': 'list', 'aria-label': marcador,
    placeholder: marcador, autocomplete: 'off', spellcheck: 'false', value: texto,
    oninput: () => { if (elegido) { elegido = ''; alElegir(null); } mostrar(); }, onfocus: (e) => { e.target.select(); },
    onblur: () => setTimeout(ocultar, 150),
    onkeydown: (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (lista.hidden) return mostrar();
        marcar((activa + (e.key === 'ArrowDown' ? 1 : -1) + opciones.length) % opciones.length);
      } else if (e.key === 'Enter' && !lista.hidden && opciones.length) {
        e.preventDefault();
        elegir(opciones[Math.max(activa, 0)]);
      } else if (e.key === 'Escape' && !lista.hidden) {
        e.preventDefault();
        ocultar();
      }
    }
  });
  function ocultar() { lista.hidden = true; entrada.setAttribute('aria-expanded', 'false'); entrada.removeAttribute('aria-activedescendant'); }
  function marcar(i) {
    activa = i;
    [...lista.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (lista.children[i]) { entrada.setAttribute('aria-activedescendant', lista.children[i].id); lista.children[i].scrollIntoView({ block: 'nearest' }); }
  }
  function elegir(o) {
    ocultar();
    elegido = entrada.value = limpiar ? '' : o.titulo;
    alElegir(o.valor);
  }
  function mostrar() {
    const t = entrada.value.trim();
    if (!t) return ocultar();
    opciones = buscar(t);
    lista.replaceChildren(...(opciones.length ? opciones.map((o, i) => h('li', { id: `${id}-${i}`, role: 'option', onmousedown: (e) => { e.preventDefault(); elegir(o); } },
      h('strong', {}, o.titulo), o.detalle && h('span', {}, o.detalle))) : [h('li', { class: 'nada' }, 'Sin resultados')]));
    lista.hidden = false;
    entrada.setAttribute('aria-expanded', 'true');
    activa = -1;
  }
  return { nodo: h('span', { class: 'buscador' }, entrada, lista), entrada };
}

export function buscadorTrabajador({ valor = '', alElegir, marcador = 'Nombre o RUT', filtro = () => true, limpiar }) {
  return crearBuscador({
    marcador, limpiar, texto: valor ? maestros.trabajador(valor)?.nombre_completo || formatoRut(valor) : '',
    buscar: (t) => maestros.buscarTrabajadores(t, '', 40).filter(filtro).slice(0, 12).map((x) => ({
      titulo: x.nombre_completo, detalle: [formatoRut(x.rut), x.cargo, x.estado !== 'VIGENTE' && x.estado].filter(Boolean).join(' · '), valor: x
    })),
    alElegir
  });
}

export function buscadorProducto({ valor = '', alElegir, marcador = 'Código o descripción', limpiar }) {
  return crearBuscador({
    marcador, limpiar, texto: valor ? maestros.producto(valor)?.descripcion || valor : '', alElegir,
    buscar: (t) => maestros.buscarProductos(t).slice(0, 12).map((p) => ({ titulo: p.descripcion, detalle: [p.codigo, p.tipo, p.talla && 'Talla ' + p.talla].filter(Boolean).join(' · '), valor: p }))
  });
}

/* ---------- Piezas ---------- */

const TONOS = {
  VIGENTE: 'bien', DISPONIBLE: 'bien', OK: 'bien', RECIBIDO: 'bien', APROBADO: 'bien', Activo: 'bien', Activa: 'bien',
  JUSTO: 'ojo', 'EN TRÁNSITO': 'ojo', PARCIAL: 'ojo', 'EN CERTIFICACIÓN': 'ojo', LICENCIA: 'ojo', 'ANULADA EN PARTE': 'ojo', 'POR VENCER': 'ojo',
  BAJO: 'mal', 'SIN STOCK': 'mal', NEGATIVO: 'mal', ANULADA: 'mal', VENCIDA: 'mal', RECHAZADO: 'mal'
};
/** Estado con su nombre escrito: el color solo acompaña. */
export const insignia = (texto) => (texto ? h('span', { class: 'insignia ' + (TONOS[texto] || '') }, texto) : '');

/** Lista de datos: [[nombre, valor]]. Omite los vacíos. */
export const datos = (pares) => h('dl', { class: 'datos' }, pares.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false).map(([n, v]) => h('div', {}, h('dt', {}, n), h('dd', {}, v))));

export const vacio = (titulo, texto) => h('div', { class: 'vacio' }, h('strong', {}, titulo), texto && h('p', {}, texto));
export const cargando = (texto = 'Cargando…') => h('p', { class: 'nota cargando' }, texto);
export const error = (e, reintentar) => h('div', { class: 'aviso-error' }, e.message, reintentar && h('button', { type: 'button', class: 'enlace', onclick: reintentar }, 'Intentar de nuevo'));

/** Botón que se desactiva mientras trabaja y muestra el error si falla. */
export function boton(texto, nombreIcono, fn, clase = '') {
  const b = h('button', { type: 'button', class: 'boton ' + clase, onclick: async () => {
    b.disabled = true;
    try { await fn(b); } catch (e) { aviso(e.message, 'mal'); }
    b.disabled = false;
  } }, nombreIcono && icono(nombreIcono), texto);
  return b;
}

/** Pestañas simples. opciones: [[id, nombre]]. */
export function pestanas(opciones, actual, alCambiar, etiqueta) {
  const nodo = h('div', { class: 'pestanas', role: 'group', 'aria-label': etiqueta }, opciones.map(([k, n]) => h('button', {
    type: 'button', 'aria-pressed': String(k === actual), onclick: (e) => {
      [...nodo.children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      alCambiar(k);
    }
  }, n)));
  return nodo;
}

/* ---------- PDF ---------- */

/** Abre el cuadro de impresión con el PDF, sin salir de la página. */
export function imprimirPdf(pdf) {
  document.querySelectorAll('iframe.impresion').forEach((x) => x.remove());
  const url = URL.createObjectURL(pdf);
  const marco = h('iframe', { class: 'impresion', title: 'Documento para imprimir', src: url });
  marco.addEventListener('load', () => {
    try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch { window.open(url, '_blank'); }
  });
  document.body.append(marco);
}

export const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
