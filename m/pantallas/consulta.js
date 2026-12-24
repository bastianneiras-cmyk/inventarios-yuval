/**
 * consulta.js — Stock de un producto, ficha de una serie y lo que tiene a cargo un trabajador.
 * Con señal pregunta al servidor; sin señal muestra lo último que quedó en el teléfono.
 */
import { h, icono } from '../../shared/js/dom.js';
import { hayConexion, llamar } from '../../shared/js/api.js';
import { formatoClp, formatoFecha, formatoFechaHora, formatoRut, haceCuanto, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { buscador, fila, vacio } from '../ui.js';
import { escanear } from './escaner.js';
import { filaTrabajador } from './trabajador.js';
import { comenzar } from './inicio.js';
import { describirSerie, tallasDe } from './productos.js';

async function alCodigo(texto) {
  const { tipo, item } = await interpretar(texto);
  if (tipo === 'TRABAJADOR') app.ir('fichaTrabajador', { rut: item.rut });
  else if (tipo === 'SERIE') app.ir('fichaSerie', { n_serie: item.n_serie });
  else if (tipo === 'PRODUCTO') app.ir('fichaProducto', { codigo: item.codigo });
  else throw new Error('Es la bodega ' + item.nombre + '. Escanea un producto, una serie o una credencial.');
  return { cerrar: true };
}

let ultimo = '';

export function consulta() {
  const lista = h('div', { class: 'lista' });
  const conStock = (p) => (app.puedeRegistrar() ? h('strong', { class: 'numero' }, String(maestros.stock(app.bodega, p.codigo))) : icono('siguiente'));
  function buscar(texto) {
    ultimo = texto;
    if (!texto.trim()) return lista.replaceChildren(vacio('Busca o escanea', 'Un producto, el número de una serie o el nombre de un trabajador.'));
    const p = maestros.buscarProductos(texto, 30), s = maestros.buscarSeries(texto), t = maestros.buscarTrabajadores(texto, app.bodega, 15);
    const grupo = (titulo, l) => (l.length ? [h('h2', { class: 'seccion' }, titulo), ...l] : []);
    const todo = [
      ...grupo(app.puedeRegistrar() ? `Productos · stock en ${maestros.nombreBodega(app.bodega)}` : 'Productos',
        p.map((x) => fila({ titulo: x.descripcion, detalle: x.codigo, derecha: conStock(x), alTocar: () => app.ir('fichaProducto', { codigo: x.codigo }) }))),
      ...grupo('Series', s.map((x) => fila({ titulo: x.n_serie, detalle: `${maestros.producto(x.codigo_producto)?.descripcion || ''} · ${describirSerie(x)}`, alTocar: () => app.ir('fichaSerie', { n_serie: x.n_serie }) }))),
      ...grupo('Trabajadores', t.map((x) => filaTrabajador(x, () => app.ir('fichaTrabajador', { rut: x.rut }))))
    ];
    lista.replaceChildren(...(todo.length ? todo : [vacio('Sin resultados', 'Prueba con otra palabra.')]));
  }
  const bus = buscador({ marcador: 'Producto, serie o persona', alBuscar: buscar, valor: ultimo, alEscanear: () => escanear({ titulo: 'Escanear para consultar', alCodigo, alBuscar: () => bus.entrada.focus() }) });
  buscar(ultimo);
  return { titulo: 'Consultar', cuerpo: h('div', { class: 'pila' }, bus.nodo, lista), alCodigo, alDatos: () => buscar(bus.entrada.value) };
}

/** Muestra lo local al instante y lo reemplaza por la respuesta del servidor. */
function conServidor(cuerpo, pintar, accion, datos) {
  pintar(null);
  const nota = h('p', { class: 'nota' }, hayConexion() ? 'Actualizando…' : `Sin señal. Datos de ${haceCuanto(maestros.sincronizadoEn)}.`);
  cuerpo.prepend(nota);
  if (!hayConexion()) return;
  llamar(accion, datos).then((r) => pintar(r)).catch((e) => { nota.textContent = e.temporal ? `No se pudo actualizar. Datos de ${haceCuanto(maestros.sincronizadoEn)}.` : e.message; });
}

/** Un traspaso tiene dos movimientos: sale del origen y llega al destino. */
const etapa = (m) => (m.delta_stock < 0 ? ' · enviada a ' + maestros.nombreBodega(m.bodega_destino) : ' · recibida en ' + maestros.nombreBodega(m.bodega_id));

const dato = (n, v) => v && h('div', {}, h('dt', {}, n), h('dd', {}, v));

export function fichaProducto({ codigo }) {
  const p = maestros.producto(codigo);
  const cuerpo = h('div', { class: 'pila' });
  function pintar(r) {
    const bodegas = r ? r.bodegas : app.puedeRegistrar() ? [{ bodega_id: app.bodega, cantidad: maestros.stock(app.bodega, codigo), en_transito: 0 }] : [];
    const quienes = r ? r.a_cargo : maestros.portadores(codigo).map((c) => ({ ...c, trabajador: maestros.trabajador(c.rut)?.nombre_completo }));
    cuerpo.replaceChildren(...[
      h('dl', { class: 'ficha' }, dato('Código', codigo), dato('Tipo', p.tipo), dato('Talla', p.talla), dato('Último valor', p.valor_unitario ? formatoClp(p.valor_unitario) : ''), dato('Stock mínimo', p.stock_minimo ? String(p.stock_minimo) : '')),
      h('div', { class: 'lista' }, h('h2', { class: 'seccion' }, 'Stock'),
        bodegas.length ? bodegas.map((b) => fila({ titulo: maestros.nombreBodega(b.bodega_id), detalle: b.en_transito ? `${b.en_transito} en camino` : '', derecha: h('strong', { class: 'numero grande' }, String(b.cantidad)) })) : vacio('Sin stock en tus bodegas')),
      h('div', { class: 'lista' }, h('h2', { class: 'seccion' }, quienes.length ? `A cargo de ${plural(quienes.length, 'persona', 'personas')}` : 'Nadie lo tiene a cargo'),
        quienes.map((c) => fila({ titulo: c.trabajador || formatoRut(c.rut), detalle: c.n_serie ? 'Serie ' + c.n_serie : '', derecha: h('strong', { class: 'numero' }, String(c.cantidad)), alTocar: () => app.ir('fichaTrabajador', { rut: c.rut }) })))
    ].filter(Boolean));
  }
  conServidor(cuerpo, pintar, 'stock.producto', { codigo });
  return { titulo: p.descripcion, cuerpo, alCodigo };
}

export function fichaSerie({ n_serie }) {
  const s = maestros.serie(n_serie), p = maestros.producto(s.codigo_producto);
  const cuerpo = h('div', { class: 'pila' });
  function pintar(r) {
    const x = r ? r.serie : s, vencida = maestros.certificacionVencida(x);
    cuerpo.replaceChildren(
      h('p', { class: x.estado === 'DISPONIBLE' && !vencida ? 'aviso-ok' : 'aviso' }, 'Esta serie ' + describirSerie(x) + '.'),
      vencida ? h('p', { class: 'aviso-error' }, 'La certificación está vencida. No se puede entregar.') : '',
      h('dl', { class: 'ficha' }, dato('Producto', p?.descripcion), dato('Código', s.codigo_producto), dato('Certificada hasta', formatoFecha(x.fecha_vencimiento_certificacion)), dato('N° de certificado', x.n_certificado)),
      r ? h('div', { class: 'lista' }, h('h2', { class: 'seccion' }, 'Por dónde ha pasado'),
        ...r.filas.map((m) => fila({
          titulo: m.tipo + (m.trabajador ? ' · ' + m.trabajador : m.tipo === 'TRASPASO' ? etapa(m) : m.bodega_id ? ' · ' + maestros.nombreBodega(m.bodega_id) : ''),
          detalle: [formatoFechaHora(m.fecha_hora), m.n_acta && 'Acta N° ' + m.n_acta, m.anulado && 'Anulado', m.id_movimiento_anula && 'Anulación'].filter(Boolean).join(' · ')
        }))) : '');
  }
  conServidor(cuerpo, pintar, 'traza.serie', { n_serie });
  return { titulo: 'Serie ' + n_serie, subtitulo: p?.descripcion, cuerpo, alCodigo };
}

export function fichaTrabajador({ rut }) {
  const t = maestros.trabajador(rut);
  const cuerpo = h('div', { class: 'pila' });
  function pintar(r) {
    const cargos = r ? r.cargos : maestros.cargosDe(rut);
    cuerpo.replaceChildren(...[
      h('dl', { class: 'ficha' }, dato('RUT', formatoRut(rut)), dato('Cargo', t.cargo), dato('Sucursal', t.sucursal), dato('Supervisor', t.supervisor), dato('Estado', t.estado !== 'VIGENTE' ? t.estado : '')),
      tallasDe(t).length > 0 && h('p', { class: 'tallas-persona' }, tallasDe(t).map(([n, v]) => h('span', {}, n + ' ', h('strong', {}, v)))),
      h('div', { class: 'lista' }, h('h2', { class: 'seccion' }, cargos.length ? `Tiene a cargo ${plural(cargos.length, 'ítem', 'ítems')}${r ? ' · ' + formatoClp(r.valor_total) : ''}` : 'No tiene ítems a cargo'),
        cargos.map((c) => fila({
          titulo: c.descripcion || maestros.producto(c.codigo)?.descripcion || c.codigo, clase: c.devolucion_vencida || c.certificacion_vencida ? 'falta' : '',
          detalle: [c.n_serie && 'Serie ' + c.n_serie, c.fecha_entrega && 'desde el ' + formatoFecha(c.fecha_entrega), c.fecha_devolucion && `${c.devolucion_vencida ? 'debía devolver' : 'devuelve'} el ${formatoFecha(c.fecha_devolucion)}`, c.certificacion_vencida && 'certificación vencida'].filter(Boolean).join(' · '),
          derecha: h('strong', { class: 'numero' }, String(c.cantidad))
        })))
    ].filter(Boolean));
  }
  conServidor(cuerpo, pintar, 'cargos.trabajador', { rut });
  return {
    titulo: t.nombre_completo, cuerpo, alCodigo,
    pie: app.puedeRegistrar() ? h('div', { class: 'par' },
      h('button', { type: 'button', class: 'boton grande', onclick: () => comenzar('DEVOLUCIÓN', { rut }) }, 'Devolver'),
      h('button', { type: 'button', class: 'boton principal grande', disabled: t.estado === 'NO VIGENTE', onclick: () => comenzar('ENTREGA', { rut }) }, 'Entregar')) : null
  };
}
