/** movimientos.js — El libro completo: filtros, detalle, anulación y exportación. */
import { h, icono } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoClp, formatoFecha, formatoFechaHora, formatoNumero, formatoRut } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { aviso, campoLista, campoTexto, datos, esAdmin, insignia, ir, irTrabajador, opcionesBodega, puedeAnular, ventana, ventanaFormulario } from '../comun.js';
import { crearTabla } from '../tabla.js';

const TIPOS = ['INICIAL', 'COMPRA', 'ENTREGA', 'DEVOLUCIÓN', 'TRASPASO', 'CONSUMO', 'BAJA', 'AJUSTE'];
const conSigno = (n) => (n ? (n > 0 ? '+' : '−') + formatoNumero(Math.abs(n)) : '');
const estadoDe = (m) => (m.anulado ? 'ANULADO' : m.id_movimiento_anula ? 'ANULACIÓN' : '');

/** Por dónde se movió, en palabras. */
export function recorrido(m) {
  const b = maestros.nombreBodega;
  if (m.tipo === 'TRASPASO' && m.delta_stock > 0 && m.bodega_id === m.bodega_origen) return `Volvió a ${b(m.bodega_origen)}`;
  if (m.tipo === 'TRASPASO') return `${b(m.bodega_origen)} a ${b(m.bodega_destino)}${m.delta_stock > 0 ? ' (llegada)' : m.delta_stock < 0 ? ' (salida)' : ''}`;
  return m.bodega_id ? b(m.bodega_id) : m.bodega_destino ? b(m.bodega_destino) : '';
}

export const COLUMNAS = {
  fecha: { id: 'fecha_hora', titulo: 'Fecha', tipo: 'fechahora' },
  tipo: { id: 'tipo', titulo: 'Tipo' },
  codigo: { id: 'codigo_producto', titulo: 'Código' },
  descripcion: { id: 'descripcion', titulo: 'Producto', fija: true, clase: 'largo' },
  serie: { id: 'n_serie', titulo: 'Serie', clase: 'numero' },
  cantidad: { id: 'cantidad', titulo: 'Cantidad', tipo: 'num' },
  stock: { id: 'delta_stock', titulo: 'En stock', tipo: 'num', fija: true, celda: (m) => conSigno(m.delta_stock) },
  cargo: { id: 'delta_cargo', titulo: 'En cargo', tipo: 'num', fija: true, celda: (m) => conSigno(m.delta_cargo) },
  bodega: { id: 'bodega', titulo: 'Bodega', fija: true, valor: recorrido },
  trabajador: { id: 'trabajador', titulo: 'Trabajador', clase: 'largo' },
  acta: { id: 'n_acta', titulo: 'Acta', tipo: 'num', celda: (m) => m.n_acta || '' },
  estado: { id: 'estado', titulo: 'Estado', fija: true, valor: estadoDe, celda: (m) => insignia(estadoDe(m)) },
  usuario: { id: 'usuario', titulo: 'Registró', celda: (m) => h('span', { title: m.usuario }, m.usuario.split('@')[0]) },
  comentario: { id: 'comentario', titulo: 'Comentario', soloArchivo: true },
  documento: { id: 'doc_respaldo', titulo: 'Documento', soloArchivo: true }
};
export const claseMovimiento = (m) => (m.anulado || m.id_movimiento_anula ? 'apagada' : '');

export function movimientos() {
  const f = { desde: '', hasta: '', tipo: '', bodega_id: '', texto: '', usuario: '', ocultar_anulados: false };
  const C = COLUMNAS;
  const tabla = crearTabla({
    titulo: 'Movimientos', orden: 'fecha_hora', asc: false, claseFila: claseMovimiento,
    columnas: [C.fecha, C.tipo, C.codigo, C.descripcion, C.serie, C.cantidad, C.stock, C.bodega, C.trabajador, C.acta, C.estado, C.usuario, C.documento, C.comentario],
    pedir: (p) => llamar('mov.listar', { ...f, ...p }), alAbrir: (m) => fichaMovimiento(m, () => tabla.recargar(true)),
    siVacio: ['No hay movimientos con ese filtro.']
  });
  const poner = (k) => (v) => { f[k] = v; tabla.recargar(); };
  const usuario = h('span', { class: 'contenedor' });
  if (esAdmin()) {
    llamar('usuarios.listar').then((l) => usuario.replaceChildren(campoLista('Registró', [['', 'Todos'], ...l.map((u) => [u.email.toLowerCase(), u.nombre])], poner('usuario')))).catch(() => {});
  }
  return Object.assign(h('div', {},
    h('div', { class: 'filtros' },
      campoTexto('Buscar producto, trabajador, serie o documento', poner('texto'), { espera: 350 }),
      campoTexto('Desde', poner('desde'), { tipo: 'date' }), campoTexto('Hasta', poner('hasta'), { tipo: 'date' }),
      campoLista('Tipo', [['', 'Todos'], ...TIPOS.map((t) => [t, t])], poner('tipo')),
      campoLista('Bodega', opcionesBodega('Todas'), poner('bodega_id')), usuario,
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', onchange: (e) => poner('ocultar_anulados')(e.target.checked) }), 'Ocultar anulados')),
    tabla.nodo), { alVolver: () => tabla.recargar(true) });
}

export function fichaMovimiento(m, alCambiar) {
  const enlace = (texto, fn, cerrar) => h('button', { type: 'button', class: 'enlace', onclick: () => { cerrar(); fn(); } }, texto);
  const anulable = !m.anulado && !m.id_movimiento_anula && m.tipo !== 'TRASPASO' && m.origen !== 'MIGRACION' && puedeAnular(m.usuario, m.fecha_hora);
  ventana(`${m.tipo} · movimiento ${m.id}`, (cerrar) => [
    m.anulado && h('p', { class: 'aviso' }, 'Este movimiento fue anulado. Su efecto se revirtió con otro movimiento.'),
    m.id_movimiento_anula && h('p', { class: 'aviso' }, `Es la anulación del movimiento ${m.id_movimiento_anula}.`),
    datos([
      ['Fecha', formatoFechaHora(m.fecha_hora) + (m.fecha_manual ? ' (fecha pasada, puesta por el administrador)' : '')],
      ['Producto', enlace(`${m.codigo_producto} · ${m.descripcion}`, () => ir('trazabilidad', maestros.producto(m.codigo_producto)?.qr_id), cerrar)],
      ['Serie', m.n_serie && enlace(m.n_serie, () => ir('trazabilidad', maestros.serie(m.n_serie)?.qr_id), cerrar)],
      ['Cantidad', formatoNumero(m.cantidad)], ['Efecto en stock', conSigno(m.delta_stock)], ['Efecto en cargo del trabajador', conSigno(m.delta_cargo)], ['Efecto en camino', conSigno(m.delta_transito)],
      ['Bodega', recorrido(m)], ['Trabajador', m.rut_trabajador && enlace(m.trabajador || formatoRut(m.rut_trabajador), () => irTrabajador(m.rut_trabajador), cerrar)],
      ['Acta', m.n_acta && enlace('N° ' + m.n_acta, () => ir('actas', m.n_acta), cerrar)], ['Documento', m.doc_respaldo], ['Estado del ítem', m.estado_item], ['Devolución acordada', formatoFecha(m.fecha_devolucion)],
      ['Valor unitario', m.valor_unitario && formatoClp(m.valor_unitario)], ['Comentario', m.comentario], ['Registró', m.usuario],
      ['Origen', m.origen === 'MIGRACION' && `Planilla antigua, ${String(m.ref_origen || '').replace('!', ', fila ')}. No mueve el stock.`],
      ['Hora en el teléfono', m.fecha_dispositivo && formatoFechaHora(m.fecha_dispositivo)]
    ]),
    anulable && h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'boton', onclick: () => anular(m, () => { cerrar(); if (alCambiar) alCambiar(); }) }, icono('borrar'), 'Anular movimiento'))
  ], { clase: 'lateral' });
}

function anular(m, alTerminar) {
  ventanaFormulario('Anular movimiento ' + m.id, {
    intro: 'Queda en el libro como anulado y se registra el movimiento contrario.' + (m.n_acta ? ` Solo se anula esta línea; para anular todo, usa el acta N° ${m.n_acta}.` : ''),
    boton: 'Anular movimiento', campos: [{ id: 'motivo', nombre: 'Motivo', requerido: true, max: '200', entero: true }],
    alEnviar: async (v) => {
      await llamar('mov.anular', { id: m.id, motivo: v.motivo });
      aviso('Movimiento anulado.');
      maestros.sincronizar().catch(() => {});
      alTerminar();
    }
  });
}
