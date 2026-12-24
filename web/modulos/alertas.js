/** alertas.js — Todo lo que hay que resolver: productos bajo el mínimo, devoluciones atrasadas y certificaciones por vencer. */
import { h } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoNumero, formatoRut, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { campoLista, cargando, error, insignia, ir, irTrabajador, misBodegas, pestanas } from '../comun.js';
import { crearTabla } from '../tabla.js';
import { fichaProducto } from './stock.js';

const PLAZOS = [['', 'Todos'], ['VENCIDA', 'Vencidas'], ['30 DÍAS', 'Hasta 30 días'], ['60 DÍAS', 'De 31 a 60 días'], ['90 DÍAS', 'De 61 a 90 días']];
const donde = (s) => s.trabajador || (s.bodega_id ? maestros.nombreBodega(s.bodega_id) : '');

/** parametro: minimos, devoluciones o certificaciones. */
export function alertas(parametro) {
  const zona = h('div', { class: 'pila' }, cargando());
  let actual = parametro, plazo = '';

  const vistas = {
    minimos: (d) => tabla('Productos bajo el mínimo', [
      { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'talla', titulo: 'Talla' }, { id: 'cantidad', titulo: 'Stock', tipo: 'num' }, { id: 'stock_minimo', titulo: 'Mínimo', tipo: 'num' },
      { id: 'faltan', titulo: 'Faltan', tipo: 'num', celda: (x) => h('strong', {}, formatoNumero(x.faltan)) }, { id: 'en_transito', titulo: 'En camino', tipo: 'num', celda: (x) => (x.en_transito ? formatoNumero(x.en_transito) : '') }, { id: 'semaforo', titulo: 'Nivel', celda: (x) => insignia(x.semaforo) }
    ], d.minimos, (x) => fichaProducto(x.codigo, cargar), ['Todo está sobre su mínimo.', 'El mínimo de cada producto se define en Maestros. Los que no tienen mínimo no aparecen aquí.']),
    devoluciones: (d) => tabla('Devoluciones vencidas', [
      { id: 'trabajador', titulo: 'Trabajador' }, { id: 'rut', titulo: 'RUT', valor: (x) => formatoRut(x.rut), clase: 'numero' }, { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto' }, { id: 'n_serie', titulo: 'Serie' },
      { id: 'cantidad', titulo: 'Cantidad', tipo: 'num' }, { id: 'fecha_devolucion', titulo: 'Debía volver el', tipo: 'fecha' }, { id: 'dias', titulo: 'Días de atraso', tipo: 'num' }
    ], d.devoluciones, (x) => irTrabajador(x.rut), ['No hay devoluciones atrasadas.']),
    certificaciones(d) {
      const t = tabla('Certificaciones por vencer', [
        { id: 'n_serie', titulo: 'Serie' }, { id: 'descripcion', titulo: 'Producto' }, { id: 'donde', titulo: 'Dónde está', valor: donde }, { id: 'estado', titulo: 'Estado', celda: (x) => insignia(x.estado) }, { id: 'n_certificado', titulo: 'Certificado' },
        { id: 'fecha_vencimiento_certificacion', titulo: 'Vence el', tipo: 'fecha' }, { id: 'dias', titulo: 'Días', tipo: 'num' }, { id: 'plazo', titulo: 'Plazo', celda: (x) => insignia(x.plazo) }
      ], d.certificaciones.filter((x) => !plazo || x.plazo === plazo), (x) => ir('trazabilidad', x.qr_id), ['Ninguna certificación vence en ese plazo.']);
      return [h('div', { class: 'filtros' }, campoLista('Plazo', PLAZOS.map(([k, n]) => [k, k ? `${n} (${d.certificaciones.filter((x) => x.plazo === k).length})` : `${n} (${d.certificaciones.length})`]), (v) => { plazo = v; pintar(d); }, plazo)), t];
    }
  };
  function tabla(titulo, columnas, filas, alAbrir, siVacio) {
    const t = crearTabla({ titulo, columnas, alAbrir, siVacio });
    t.poner(filas);
    return t.nodo;
  }

  let contenido = h('div');
  function pintar(d) { contenido.replaceChildren(...[vistas[actual](d)].flat()); }

  async function cargar() {
    try {
      const d = await llamar('alertas.listar');
      const opciones = [misBodegas().length && ['minimos', `Bajo el mínimo (${formatoNumero(d.minimos.length)})`], ['devoluciones', `Devoluciones vencidas (${formatoNumero(d.devoluciones.length)})`], ['certificaciones', `Certificaciones (${formatoNumero(d.certificaciones.length)})`]].filter(Boolean);
      // Sin elegir, se abre la primera que tenga algo
      if (!opciones.some(([k]) => k === actual)) actual = (opciones.find(([k]) => d[k].length) || opciones[0])[0];
      contenido = h('div');
      const total = d.minimos.length + d.devoluciones.length + d.certificaciones.length;
      zona.replaceChildren(h('p', { class: 'nota', role: 'status' }, total ? `${plural(total, 'alerta', 'alertas')} por revisar.` : 'No hay nada pendiente.'),
        h('div', {}, pestanas(opciones, actual, (k) => { actual = k; pintar(d); }, 'Tipo de alerta'), contenido));
      pintar(d);
    } catch (e) {
      zona.replaceChildren(error(e, cargar));
    }
  }
  cargar();
  return Object.assign(zona, { alVolver: cargar });
}
