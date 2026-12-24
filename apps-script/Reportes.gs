/**
 * Reportes.gs — Consumo, costo por trabajador, rotación y matriz de tallas (ADMIN y CONSULTA).
 *
 * "Entregado" suma ENTREGA y CONSUMO, incluido el historial migrado. "Devuelto" es lo que volvió a
 * bodega. No se cuentan los movimientos anulados ni sus anulaciones.
 */

/** Movimientos válidos con el filtro común: desde, hasta, bodega_id, cargo, tipo (de producto) y rut. */
function movimientosReporte_(sesion, d, tipos) {
  const prod = indexar_(Db.leer('Productos'), 'codigo'), trab = indexar_(Db.leer('Trabajadores'), 'rut');
  const enRango = filtroFechas_(d), rut = d.rut ? normalizarRut(d.rut) : '';
  const bodega = d.bodega_id ? bodegaPorId_(d.bodega_id).id : '';
  if (bodega) exigirBodega_(sesion, bodega);
  const l = [];
  Db.leer('Movimientos').forEach(function (m) {
    if (m.anulado || m.id_movimiento_anula || tipos.indexOf(m.tipo) < 0 || !enRango(m.fecha_hora)) return;
    if (bodega && m.bodega_id !== bodega) return;
    if (rut && m.rut_trabajador !== rut) return;
    const p = prod[m.codigo_producto], t = trab[m.rut_trabajador];
    if (!p || (d.tipo && p.tipo !== d.tipo) || (d.cargo && (!t || t.cargo !== d.cargo))) return;
    if (!puedeVerMovimiento_(sesion, m, trab)) return;
    l.push({ m: m, p: p, t: t || null });
  });
  return l;
}

const TIPOS_ENTREGA = ['ENTREGA', 'CONSUMO', 'DEVOLUCIÓN'];

/** d.agrupar: trabajador, cargo, bodega, mes, producto o tipo. */
function reporteConsumo_(sesion, d) {
  const grupos = {
    trabajador: function (x) { return x.t ? [x.t.rut, nombreCompleto_(x.t)] : ['', '(sin trabajador)']; },
    cargo: function (x) { const c = x.t && x.t.cargo; return [c || '', c || '(sin cargo)']; },
    bodega: function (x) { return [x.m.bodega_id, x.m.bodega_id || '(sin bodega)']; },
    mes: function (x) { const f = fechaIso_(x.m.fecha_hora).slice(0, 7); return [f, f]; },
    producto: function (x) { return [x.p.codigo, x.p.descripcion]; },
    tipo: function (x) { return [x.p.tipo, x.p.tipo]; }
  };
  const agrupar = d.agrupar || 'trabajador';
  if (!Object.prototype.hasOwnProperty.call(grupos, agrupar)) throw errorCampo_('agrupar', 'Forma de agrupar no válida.');
  const g = {};
  movimientosReporte_(sesion, d, TIPOS_ENTREGA).forEach(function (x) {
    const k = grupos[agrupar](x);
    const r = g[k[0]] = g[k[0]] || { clave: k[0], nombre: k[1], cargo: agrupar === 'trabajador' && x.t ? x.t.cargo : '',
      movimientos: 0, entregado: 0, devuelto: 0, valor: 0, sin_valor: 0, personas: {} };
    r.movimientos++;
    if (x.m.tipo === MOV.DEVOLUCION) { r.devuelto += x.m.cantidad; return; }
    r.entregado += x.m.cantidad;
    r.valor += x.m.cantidad * (x.m.valor_unitario || 0);
    if (!x.m.valor_unitario) r.sin_valor += x.m.cantidad;
    if (x.m.rut_trabajador) r.personas[x.m.rut_trabajador] = true;
  });
  const filas = Object.keys(g).map(function (k) { return Object.assign(g[k], { personas: Object.keys(g[k].personas).length }); });
  filas.sort(function (a, b) { return agrupar === 'mes' ? (a.clave < b.clave ? -1 : 1) : b.entregado - a.entregado; });
  return { agrupar: agrupar, filas: filas };
}

/** Costo de EPP, ropa y calzado por trabajador: lo entregado menos lo que volvió a bodega. */
function reporteCostoTrabajador_(sesion, d) {
  const col = { EPP: 'epp', ROPA: 'ropa', CALZADO: 'calzado' }, g = {};
  movimientosReporte_(sesion, d, TIPOS_ENTREGA).forEach(function (x) {
    const c = col[x.p.tipo];
    if (!c || !x.t) return;
    const r = g[x.t.rut] = g[x.t.rut] || { rut: x.t.rut, nombre: nombreCompleto_(x.t), cargo: x.t.cargo, sucursal: x.t.sucursal, estado: x.t.estado,
      epp: 0, ropa: 0, calzado: 0, total: 0, unidades: 0, sin_valor: 0 };
    const q = x.m.tipo === MOV.DEVOLUCION ? -x.m.cantidad : x.m.cantidad, v = q * (x.m.valor_unitario || 0);
    r[c] += v;
    r.total += v;
    r.unidades += q;
    if (!x.m.valor_unitario && q > 0) r.sin_valor += q;
  });
  return { filas: Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.total - a.total; }) };
}

/**
 * Rotación por producto. Veces = salidas / stock promedio del período. El saldo inicial no se toma
 * como una entrada: se supone que ya estaba. Cobertura = meses que alcanza el stock de hoy.
 */
function reporteRotacion_(sesion, d) {
  const hoy = hoyIso();
  const rango = { desde: fechaOpcional_(d.desde, 'desde', 'La fecha inicial') || sumarDias_(hoy, -180), hasta: fechaOpcional_(d.hasta, 'hasta', 'La fecha final') || hoy };
  if (rango.desde > rango.hasta) throw errorCampo_('desde', 'La fecha inicial es posterior a la final.');
  const meses = Math.max((inicioDia_(rango.hasta, 1) - inicioDia_(rango.desde)) / 86400000 / 30.4, 0.5);
  const b = d.bodega_id ? bodegaPorId_(d.bodega_id).id : '';
  if (b) exigirBodega_(sesion, b);
  const stock = stockPorProducto_(sesion, b), desde = inicioDia_(rango.desde), hasta = inicioDia_(rango.hasta, 1), g = {};
  Db.leer('Movimientos').forEach(function (m) {
    if (!m.bodega_id || (b ? m.bodega_id !== b : !puedeBodega_(sesion, m.bodega_id))) return;
    const x = g[m.codigo_producto] = g[m.codigo_producto] || { salidas: 0, entradas: 0, despues: 0, durante: 0, ultima: null };
    if (m.fecha_hora >= hasta) x.despues += m.delta_stock;
    else if (m.fecha_hora >= desde && m.tipo !== MOV.INICIAL) x.durante += m.delta_stock;
    if (m.anulado || m.id_movimiento_anula) return;
    const salida = [MOV.ENTREGA, MOV.CONSUMO].indexOf(m.tipo) >= 0;
    if (salida && (!x.ultima || m.fecha_hora > x.ultima)) x.ultima = m.fecha_hora;
    if (m.fecha_hora < desde || m.fecha_hora >= hasta) return;
    if (salida) x.salidas += m.cantidad;
    if (m.tipo === MOV.COMPRA) x.entradas += m.cantidad;
  });
  const filas = Db.leer('Productos').filter(function (p) { return (!d.tipo || p.tipo === d.tipo) && (p.activo || (stock[p.codigo] && stock[p.codigo].total)); }).map(function (p) {
    const x = g[p.codigo] || { salidas: 0, entradas: 0, despues: 0, durante: 0, ultima: null };
    const actual = stock[p.codigo] ? stock[p.codigo].total : 0, fin = actual - x.despues, promedio = (fin + Math.max(fin - x.durante, 0)) / 2;
    const mensual = x.salidas / meses, redondo = function (n) { return Math.round(n * 10) / 10; };
    return {
      codigo: p.codigo, descripcion: p.descripcion, tipo: p.tipo, talla: p.talla, entradas: x.entradas, salidas: x.salidas, salidas_mes: redondo(mensual), stock: actual,
      veces: promedio > 0 ? redondo(x.salidas / promedio) : null, cobertura_meses: mensual ? redondo(Math.max(actual, 0) / mensual) : null,
      ultima_salida: fechaIso_(x.ultima), dias_sin_salida: x.ultima ? Math.max(Math.floor((Date.now() - x.ultima) / 86400000), 0) : null, valor_stock: actual * (p.valor_unitario || 0)
    };
  }).sort(function (x, y) { return y.salidas - x.salidas; });
  return { desde: rango.desde, hasta: rango.hasta, filas: filas };
}

const ORDEN_TALLAS = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '3XL', '4XL', '5XL'];

/** Prendas por talla. d.por: prenda, trabajador o cargo. Cuenta lo entregado, sin restar devoluciones. */
function reporteMatrizTallas_(sesion, d) {
  const por = d.por || 'prenda';
  if (['prenda', 'trabajador', 'cargo'].indexOf(por) < 0) throw errorCampo_('por', 'Forma de ver la matriz no válida.');
  const g = {}, tallas = {};
  movimientosReporte_(sesion, d, [MOV.ENTREGA, MOV.CONSUMO]).forEach(function (x) {
    if (['ROPA', 'CALZADO'].indexOf(x.p.tipo) < 0) return;
    const prenda = x.p.familia || x.p.descripcion, talla = x.p.talla || 'Sin talla';
    const grupo = por === 'prenda' ? '' : por === 'cargo' ? (x.t && x.t.cargo) || '(sin cargo)' : x.t ? nombreCompleto_(x.t) : '(sin trabajador)';
    const k = (por === 'trabajador' && x.t ? x.t.rut : grupo) + '|' + prenda;
    const r = g[k] = g[k] || { grupo: grupo, rut: por === 'trabajador' && x.t ? x.t.rut : '', prenda: prenda, tallas: {}, total: 0 };
    r.tallas[talla] = (r.tallas[talla] || 0) + x.m.cantidad;
    r.total += x.m.cantidad;
    tallas[talla] = true;
  });
  const textos = new Intl.Collator('es', { numeric: true }).compare;
  const peso = function (t) { const i = ORDEN_TALLAS.indexOf(t); return i >= 0 ? i : t === 'Sin talla' ? 999 : 100; };
  return {
    por: por, tallas: Object.keys(tallas).sort(function (a, b) { return peso(a) - peso(b) || textos(a, b); }),
    filas: Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return textos(a.grupo, b.grupo) || textos(a.prenda, b.prenda); })
  };
}
