/**
 * tabla.js — Tabla con orden, páginas, selección y exportación a Excel o CSV.
 *
 * Dos modos: con todas las filas en memoria (poner) o pidiendo cada página al servidor (pedir).
 */
import { descargar, h, icono } from '../shared/js/dom.js';
import { formatoClp, formatoFecha, formatoFechaHora, formatoNumero, hoyIso } from '../shared/js/formato.js';
import { crearCsv, crearXlsx } from './excel.js';
import { aviso, cargando, error, slug, vacio } from './comun.js';

const MOSTRAR = {
  num: (v) => (v === null || v === undefined || v === '' ? '' : formatoNumero(v)),
  clp: (v) => (v ? formatoClp(v) : ''),
  fecha: formatoFecha, fechahora: formatoFechaHora, txt: (v) => (typeof v === 'boolean' ? (v ? 'Sí' : 'No') : v ?? '')
};
const comparar = (a, b) => {
  const va = a === '' || a === null || a === undefined, vb = b === '' || b === null || b === undefined;
  if (va || vb) return va - vb; // los vacíos van al final
  return typeof a === 'string' ? a.localeCompare(b, 'es', { numeric: true }) : a - b;
};

/**
 * columnas: [{ id, titulo, tipo: txt|num|clp|fecha|fechahora, valor(x), celda(x), fija (sin orden), soloArchivo, soloPantalla }]
 * pedir({ pagina, por_pagina, orden, asc }) → { total, filas }. alAbrir(x): clic en la fila.
 * seleccion: { clave(x), alCambiar(elegidas) } agrega casillas; elegidas es un Map clave → fila.
 */
export function crearTabla({ columnas, titulo, pedir, alAbrir, orden, asc = true, porPagina = 100, seleccion, siVacio = ['Nada coincide con el filtro.'], clase = '', claseFila }) {
  let filas = [], total = 0, pagina = 1, turno = 0, cols = columnas;
  const elegidas = new Map();
  const zona = h('div', { class: 'tabla ' + clase, tabindex: '-1' });
  const pie = h('div', { class: 'pie-tabla' });
  const nodo = h('div', { class: 'zona-tabla' }, zona, pie);
  const valor = (c, x) => (c.valor ? c.valor(x) : x[c.id]);

  function ordenar() {
    const c = cols.find((x) => x.id === orden);
    if (c) filas = filas.slice().sort((a, b) => {
      const va = valor(c, a), vb = valor(c, b), r = comparar(va, vb);
      const hueco = va === '' || va === null || va === undefined || vb === '' || vb === null || vb === undefined;
      return hueco || asc ? r : -r;
    });
  }

  async function recargar(mantener) {
    if (!pedir) return pintar();
    const yo = ++turno;
    if (!mantener) pagina = 1;
    if (!filas.length) zona.replaceChildren(cargando()); else zona.classList.add('ocupado');
    try {
      const r = await pedir({ pagina, por_pagina: porPagina, orden, asc });
      if (yo !== turno) return; // ya se pidió otra
      filas = r.filas;
      total = r.total;
      if (!filas.length && total && pagina > 1) return recargar();
      pintar();
    } catch (e) {
      if (yo !== turno) return;
      filas = [];
      zona.replaceChildren(error(e, () => recargar(true)));
      pie.replaceChildren();
    } finally {
      if (yo === turno) zona.classList.remove('ocupado');
    }
  }

  function cambiarOrden(c) {
    if (orden === c.id) asc = !asc;
    else { orden = c.id; asc = !['num', 'clp', 'fechahora'].includes(c.tipo); }
    if (pedir) return recargar();
    ordenar();
    pagina = 1;
    pintar();
  }

  function fila(x) {
    const k = seleccion && seleccion.clave(x);
    const caja = seleccion && h('input', { type: 'checkbox', checked: elegidas.has(k), 'aria-label': 'Elegir ' + valor(cols[0], x), onchange: (e) => {
      if (e.target.checked) elegidas.set(k, x); else elegidas.delete(k);
      tr.classList.toggle('elegida', e.target.checked);
      seleccion.alCambiar(elegidas);
    } });
    const tr = h('tr', { class: [alAbrir && 'abre', seleccion && elegidas.has(k) && 'elegida', claseFila && claseFila(x)].filter(Boolean).join(' '),
      onclick: alAbrir && ((e) => { if (!e.target.closest('a, input, label, button:not(.abrir)') && !String(getSelection())) alAbrir(x); }) },
    caja && h('td', { class: 'marca' }, caja),
    cols.filter((c) => !c.soloArchivo).map((c, i) => {
      const v = c.celda ? c.celda(x) : MOSTRAR[c.tipo || 'txt'](valor(c, x));
      // El botón permite abrir la fila con el teclado; el clic lo atiende la fila
      return h('td', { class: c.tipo === 'num' || c.tipo === 'clp' ? 'der numero' : c.tipo ? 'numero' : c.clase || null }, i === 0 && alAbrir ? h('button', { type: 'button', class: 'abrir' }, v || '(sin dato)') : v);
    }));
    return tr;
  }

  function pintar() {
    if (!pedir) total = filas.length;
    const paginas = Math.max(1, Math.ceil(total / porPagina));
    if (!pedir) pagina = Math.min(pagina, paginas);
    const visibles = pedir ? filas : filas.slice((pagina - 1) * porPagina, pagina * porPagina);
    if (!total) {
      zona.replaceChildren(vacio(...siVacio));
      pie.replaceChildren();
      return;
    }
    const todas = seleccion && filas.length > 0 && filas.every((x) => elegidas.has(seleccion.clave(x)));
    zona.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {},
        seleccion && h('th', { class: 'marca' }, h('input', { type: 'checkbox', checked: todas, 'aria-label': 'Elegir todos los de la lista', onchange: (e) => {
          filas.forEach((x) => { if (e.target.checked) elegidas.set(seleccion.clave(x), x); else elegidas.delete(seleccion.clave(x)); });
          pintar();
          seleccion.alCambiar(elegidas);
        } })),
        cols.filter((c) => !c.soloArchivo).map((c) => h('th', {
          scope: 'col', class: c.tipo === 'num' || c.tipo === 'clp' ? 'der' : null, 'aria-sort': c.fija ? null : orden === c.id ? (asc ? 'ascending' : 'descending') : 'none'
        }, c.fija ? c.titulo : h('button', { type: 'button', onclick: () => cambiarOrden(c) }, c.titulo))))),
      h('tbody', {}, visibles.map(fila))));
    const desde = (pagina - 1) * porPagina + 1;
    const mover = (n) => { pagina += n; if (pedir) recargar(true); else pintar(); zona.scrollTop = 0; };
    pie.replaceChildren(
      h('span', { class: 'numero' }, paginas > 1 ? `${formatoNumero(desde)} a ${formatoNumero(Math.min(desde + porPagina - 1, total))} de ${formatoNumero(total)}` : `${formatoNumero(total)} ${total === 1 ? 'fila' : 'filas'}`),
      paginas > 1 ? h('span', { class: 'paginas' },
        h('button', { type: 'button', class: 'quitar', disabled: pagina <= 1, 'aria-label': 'Página anterior', onclick: () => mover(-1) }, icono('volver')),
        h('span', { class: 'numero' }, `Página ${pagina} de ${paginas}`),
        h('button', { type: 'button', class: 'quitar', disabled: pagina >= paginas, 'aria-label': 'Página siguiente', onclick: () => mover(1) }, icono('siguiente'))) : '',
      titulo ? h('span', { class: 'exportar' }, 'Exportar a', h('button', { type: 'button', class: 'enlace', onclick: (e) => exportar(e.currentTarget, 'xlsx') }, 'Excel'), h('button', { type: 'button', class: 'enlace', onclick: (e) => exportar(e.currentTarget, 'csv') }, 'CSV')) : '');
  }

  /** Todas las filas del filtro, no solo la página a la vista. */
  async function exportar(b, formato) {
    const texto = b.textContent;
    b.disabled = true;
    try {
      let todo = filas;
      if (pedir) {
        todo = [];
        for (let p = 1; ; p++) {
          const r = await pedir({ pagina: p, por_pagina: 1000, orden, asc });
          todo = todo.concat(r.filas);
          if (!r.filas.length || todo.length >= r.total) break;
          b.textContent = `${Math.round(todo.length / r.total * 100)} %`;
        }
      }
      const c = cols.filter((x) => !x.soloPantalla).map((x) => ({ titulo: x.titulo, tipo: x.tipo, valor: (f) => valor(x, f) }));
      descargar(formato === 'csv' ? crearCsv(c, todo) : crearXlsx(titulo, c, todo), `${slug(titulo)}_${hoyIso()}.${formato}`);
    } catch (e) {
      aviso(e.message, 'mal');
    }
    b.textContent = texto;
    b.disabled = false;
  }

  if (pedir) recargar(); else zona.replaceChildren(cargando());
  return {
    nodo, recargar, elegidas,
    get filas() { return filas; },
    poner(nuevas, nuevasColumnas) {
      if (nuevasColumnas) cols = nuevasColumnas;
      filas = nuevas;
      ordenar();
      pintar();
    },
    fallar(e, reintentar) { zona.replaceChildren(error(e, reintentar)); pie.replaceChildren(); }
  };
}
