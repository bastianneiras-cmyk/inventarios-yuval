/** inicio.js — Resumen: valor del stock, lo que hay que resolver y el movimiento del mes. */
import { h } from '../../shared/js/dom.js';
import { llamar, sesion } from '../../shared/js/api.js';
import { formatoClp, formatoFecha, formatoNumero, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { cargando, error, insignia, ir, irTrabajador, misBodegas } from '../comun.js';
import { fichaProducto } from './stock.js';

/** Barras de un solo color, con el valor escrito al lado. */
function barras(titulo, filas, nombre) {
  const maximo = Math.max(1, ...filas.map((f) => f.valor));
  return h('section', { class: 'panel' }, h('h2', {}, titulo), filas.length ? h('table', { class: 'barras' },
    h('thead', { class: 'solo-lector' }, h('tr', {}, h('th', {}, titulo), h('th', {}, 'Proporción'), h('th', {}, 'Valor'), h('th', {}, 'Unidades'))),
    h('tbody', {}, filas.map((f) => h('tr', {}, h('th', { scope: 'row' }, nombre(f.nombre)),
      h('td', { class: 'pista' }, h('span', { style: `width:${Math.max(f.valor / maximo * 100, f.valor ? 0.6 : 0)}%` })),
      h('td', { class: 'der numero' }, formatoClp(f.valor)), h('td', { class: 'der numero nota' }, plural(f.unidades, 'unidad', 'unidades')))))) : h('p', { class: 'nota' }, 'Todavía no hay stock.'));
}

/** Lista corta con lo pendiente. fila(x): [título, detalle, a la derecha, al abrir]. */
function pendientes(titulo, total, filas, fila, siVacio, verTodo) {
  return h('section', { class: 'panel' }, h('h2', {}, titulo, total ? h('span', { class: 'cuenta-lista numero' }, formatoNumero(total)) : ''),
    filas.length ? h('ul', { class: 'lista-corta' }, filas.slice(0, 8).map((x) => {
      const [t, detalle, derecha, abrir] = fila(x);
      return h('li', {}, h('button', { type: 'button', onclick: abrir }, h('span', {}, h('strong', {}, t), h('span', { class: 'nota' }, detalle)), h('span', { class: 'numero' }, derecha)));
    })) : h('p', { class: 'nota' }, siVacio),
    total > 8 && verTodo ? h('button', { type: 'button', class: 'enlace', onclick: verTodo }, `Ver los ${formatoNumero(total)}`) : '');
}

export function inicio() {
  const zona = h('div', { class: 'pila' }, cargando());
  const conStock = sesion().usuario.rol === 'ADMIN' || misBodegas().length > 0;

  async function cargar() {
    try {
      const d = await llamar('dashboard.resumen'), c = d.certificaciones, porVencer = c.vencidas + c.d30 + c.d60 + c.d90;
      const cifra = (nombre, valor, detalle, alAbrir, alerta) => h(alAbrir ? 'button' : 'div', { type: alAbrir ? 'button' : null, class: 'cifra' + (alerta ? ' alerta' : ''), onclick: alAbrir },
        h('span', { class: 'cifra-nombre' }, nombre), h('strong', { class: 'numero' }, valor), h('span', { class: 'nota' }, detalle));
      zona.replaceChildren(
        h('div', { class: 'cifras' },
          conStock && cifra('Valor del stock', formatoClp(d.valor_total), d.sin_valor ? `${plural(d.sin_valor, 'producto', 'productos')} con stock y sin valor cargado` : 'A último precio de compra', () => ir('stock')),
          conStock && cifra('Bajo el mínimo', formatoNumero(d.bajo_minimo.total), d.bajo_minimo.total === 1 ? 'producto por reponer' : 'productos por reponer', () => ir('stock', 'bajo'), d.bajo_minimo.total),
          cifra('Devoluciones vencidas', formatoNumero(d.devoluciones_vencidas.total), 'pasaron la fecha acordada', () => ir('alertas', 'devoluciones'), d.devoluciones_vencidas.total),
          cifra('Certificaciones vencidas', formatoNumero(c.vencidas), `${c.d30} a 30 días · ${c.d60} a 60 · ${c.d90} a 90`, () => ir('alertas', 'certificaciones'), c.vencidas),
          conStock && cifra('Traspasos en camino', formatoNumero(d.traspasos_pendientes), d.traspasos_pendientes === 1 ? 'espera recepción' : 'esperan recepción', () => ir('actas', 'transito')),
          cifra('Movimientos', formatoNumero(d.movimientos.mes), `este mes · ${formatoNumero(d.movimientos.hoy)} hoy`, () => ir('movimientos'))),
        conStock ? h('div', { class: 'columnas' }, barras('Valor del stock por bodega', d.por_bodega, maestros.nombreBodega), barras('Valor del stock por tipo', d.por_tipo, (n) => n)) : '',
        h('div', { class: 'columnas tres' },
          conStock && pendientes('Productos bajo el mínimo', d.bajo_minimo.total, d.bajo_minimo.filas, (x) => [x.descripcion, x.codigo, `${x.cantidad} de ${x.stock_minimo}`, () => fichaProducto(x.codigo, cargar)], 'Todo está sobre su mínimo.', () => ir('stock', 'bajo')),
          pendientes('Devoluciones vencidas', d.devoluciones_vencidas.total, d.devoluciones_vencidas.filas, (x) => [x.trabajador, `${x.descripcion}${x.n_serie ? ' · Serie ' + x.n_serie : ''}`, formatoFecha(x.fecha_devolucion), () => irTrabajador(x.rut)], 'No hay devoluciones atrasadas.', () => ir('alertas', 'devoluciones')),
          pendientes('Certificaciones a 90 días', porVencer, c.detalle, (x) => [x.n_serie, [x.descripcion, x.trabajador || maestros.nombreBodega(x.bodega_id)].filter(Boolean).join(' · '), h('span', {}, x.certificacion_vencida ? insignia('VENCIDA') : '', ' ', formatoFecha(x.fecha_vencimiento_certificacion)), () => ir('trazabilidad', x.qr_id)], 'Ninguna vence en los próximos 90 días.', () => ir('alertas', 'certificaciones'))),
        h('section', { class: 'panel' }, h('h2', {}, 'Movimientos del mes'), Object.keys(d.movimientos.por_tipo_mes).length ? h('ul', { class: 'conteos' },
          Object.entries(d.movimientos.por_tipo_mes).sort((a, b) => b[1] - a[1]).map(([t, n]) => h('li', {}, h('strong', { class: 'numero' }, formatoNumero(n)), t.toLowerCase()))) : h('p', { class: 'nota' }, 'Todavía no hay movimientos este mes.')));
    } catch (e) {
      zona.replaceChildren(error(e, cargar));
    }
  }
  cargar();
  return zona;
}
