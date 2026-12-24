/** trazabilidad.js — Por qué manos pasó un producto o una serie, y en qué fechas. */
import { h } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoFecha, formatoNumero, formatoRut, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { cargando, crearBuscador, datos, error, insignia, ir, irTrabajador, vacio } from '../comun.js';
import { crearTabla } from '../tabla.js';
import { fichaProducto } from './stock.js';
import { claseMovimiento, COLUMNAS as C, fichaMovimiento } from './movimientos.js';

/** parametro: el código QR del producto (P:078) o de la serie (S:…). */
export function trazabilidad(parametro) {
  const buscador = crearBuscador({
    marcador: 'Código, nombre del producto o N° de serie', limpiar: true, alElegir: (v) => { if (v) ir('trazabilidad', v); },
    buscar: (t) => [
      ...maestros.buscarSeries(t, 6).map((s) => ({ titulo: 'Serie ' + s.n_serie, detalle: maestros.producto(s.codigo_producto)?.descripcion || '', valor: s.qr_id })),
      ...maestros.buscarProductos(t, 12).map((p) => ({ titulo: p.descripcion, detalle: p.codigo, valor: p.qr_id }))
    ]
  });
  const contenido = h('div', { class: 'pila' });
  const r = parametro && maestros.resolver(parametro);
  if (r?.tipo === 'SERIE') serie(r.item, contenido);
  else if (r?.tipo === 'PRODUCTO') producto(r.item, contenido);
  else contenido.append(parametro ? h('p', { class: 'aviso' }, 'Ese código no existe.') : vacio('Busca un producto o una serie', 'También puedes leer su etiqueta con la pistola o la cámara.'));
  return h('div', { class: 'pila' }, buscador.nodo, contenido);
}

function producto(p, zona) {
  const cabeza = h('div', { class: 'pila' }, cargando());
  const tabla = crearTabla({
    titulo: `Trazabilidad ${p.codigo}`, orden: 'fecha_hora', asc: false, claseFila: claseMovimiento, clase: 'corta', siVacio: ['Este producto todavía no tiene movimientos.'],
    columnas: [C.fecha, C.tipo, C.serie, C.cantidad, C.stock, C.bodega, C.trabajador, C.acta, C.estado, C.usuario, C.documento, C.comentario],
    pedir: async (q) => { const r = await llamar('traza.producto', { codigo: p.codigo, ...q }); if (q.pagina === 1) pintar(r); return r; },
    alAbrir: (m) => fichaMovimiento(m, () => tabla.recargar(true))
  });
  function pintar(r) {
    const series = maestros.series.filter((s) => s.codigo_producto === p.codigo && s.estado !== 'BAJA');
    const conStock = r.bodegas.filter((b) => b.cantidad || b.en_transito);
    cabeza.replaceChildren(h('div', { class: 'panel' },
      h('h2', {}, p.descripcion),
      datos([['Código', p.codigo], ['Tipo', p.tipo], ['Talla', p.talla],
        ['Stock', conStock.length ? conStock.map((b) => `${maestros.nombreBodega(b.bodega_id)} ${formatoNumero(b.cantidad)}${b.en_transito ? ` (+${b.en_transito} en camino)` : ''}`).join(' · ') : 'Sin stock'],
        ['A cargo de', r.a_cargo.length ? plural(new Set(r.a_cargo.map((c) => c.rut)).size, 'persona', 'personas') : 'Nadie']]),
      series.length ? h('p', {}, 'Series: ', series.slice(0, 40).map((s, i) => [i ? ', ' : '', h('button', { type: 'button', class: 'enlace', onclick: () => ir('trazabilidad', s.qr_id) }, s.n_serie)])) : '',
      h('button', { type: 'button', class: 'enlace', onclick: () => fichaProducto(p.codigo, () => tabla.recargar()) }, 'Ver ficha del producto')));
  }
  zona.append(cabeza, tabla.nodo);
}

function serie(s, zona) {
  zona.append(cargando());
  (async function cargar() {
    try {
      const r = await llamar('traza.serie', { n_serie: s.n_serie }), x = r.serie;
      const donde = x.rut_trabajador ? h('button', { type: 'button', class: 'enlace', onclick: () => irTrabajador(x.rut_trabajador) }, x.trabajador || formatoRut(x.rut_trabajador)) : x.bodega_id ? maestros.nombreBodega(x.bodega_id) : '';
      const tabla = crearTabla({ titulo: `Trazabilidad serie ${x.n_serie}`, orden: 'fecha_hora', asc: false, claseFila: claseMovimiento, clase: 'corta', siVacio: ['Esta serie todavía no ingresa al inventario.'],
        columnas: [C.fecha, C.tipo, C.bodega, C.trabajador, C.acta, C.estado, C.usuario, C.comentario], alAbrir: (m) => fichaMovimiento(m, cargar) });
      tabla.poner(r.filas);
      zona.replaceChildren(...[
        h('div', { class: 'panel' }, h('h2', {}, 'Serie ' + x.n_serie, ' ', insignia(x.estado), ' ', x.certificacion_vencida ? insignia('VENCIDA') : ''),
          datos([['Producto', h('button', { type: 'button', class: 'enlace', onclick: () => ir('trazabilidad', maestros.producto(x.codigo_producto)?.qr_id) }, `${x.codigo_producto} · ${x.descripcion}`)],
            [x.rut_trabajador ? 'La tiene' : 'Está en', donde], ['Certificada hasta', formatoFecha(x.fecha_vencimiento_certificacion)], ['N° de certificado', x.n_certificado]])),
        x.certificaciones.length && h('div', { class: 'panel' }, h('h3', {}, 'Certificaciones'), h('div', { class: 'tabla baja' }, h('table', {},
          h('thead', {}, h('tr', {}, ['Enviada', 'Laboratorio', 'Volvió', 'Resultado', 'Vence', 'Certificado'].map((t) => h('th', {}, t)))),
          h('tbody', {}, x.certificaciones.map((c) => h('tr', {}, h('td', {}, formatoFecha(c.fecha_envio)), h('td', {}, c.laboratorio), h('td', {}, formatoFecha(c.fecha_retorno)), h('td', {}, c.resultado ? insignia(c.resultado) : 'En el laboratorio'), h('td', {}, formatoFecha(c.fecha_vencimiento)), h('td', {}, c.n_certificado))))))),
        tabla.nodo
      ].filter(Boolean));
    } catch (e) {
      zona.replaceChildren(error(e, cargar));
    }
  })();
}
