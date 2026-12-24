/**
 * Alertas.gs — Lista completa de productos bajo el mínimo, devoluciones vencidas y certificaciones
 * vencidas o por vencer (30, 60 y 90 días). Cada perfil ve solo sus bodegas o su equipo.
 */

function alertasListar_(sesion) {
  const hoy = hoyIso(), prod = indexar_(Db.leer('Productos'), 'codigo'), trab = indexar_(Db.leer('Trabajadores'), 'rut');
  const conBodega = Db.leer('Bodegas').some(function (b) { return puedeBodega_(sesion, b.id); });

  const stock = conBodega ? stockPorProducto_(sesion, '') : {};
  const minimos = !conBodega ? [] : Db.leer('Productos').filter(function (p) { return p.activo && p.stock_minimo; }).map(function (p) {
    const s = stock[p.codigo] || { total: 0, en_transito: 0 };
    return {
      codigo: p.codigo, descripcion: p.descripcion, tipo: p.tipo, talla: p.talla, cantidad: s.total, en_transito: s.en_transito,
      stock_minimo: p.stock_minimo, faltan: p.stock_minimo - s.total, semaforo: semaforo_(s.total, p.stock_minimo)
    };
  }).filter(function (x) { return x.faltan > 0; }).sort(function (a, b) { return a.cantidad / a.stock_minimo - b.cantidad / b.stock_minimo; });

  const devoluciones = Db.leer('Cargos').filter(function (c) {
    return c.cantidad && c.fecha_devolucion && c.fecha_devolucion < hoy && puedeTrabajador_(sesion, trab[c.rut_trabajador]);
  }).map(function (c) {
    const t = trab[c.rut_trabajador], p = prod[c.codigo_producto];
    return {
      rut: c.rut_trabajador, trabajador: t ? nombreCompleto_(t) : '', codigo: c.codigo_producto, descripcion: p ? p.descripcion : '', n_serie: c.n_serie,
      cantidad: c.cantidad, fecha_devolucion: c.fecha_devolucion, dias: diasEntre_(c.fecha_devolucion, hoy)
    };
  }).sort(function (a, b) { return b.dias - a.dias; });

  const limite = sumarDias_(hoy, 90);
  const certificaciones = Db.leer('Series').filter(function (s) {
    const f = s.fecha_vencimiento_certificacion;
    return f && f <= limite && s.estado !== SERIE.BAJA && puedeSerie_(sesion, s, trab);
  }).map(function (s) {
    const o = serieVista_(s, prod, trab);
    o.dias = diasEntre_(hoy, s.fecha_vencimiento_certificacion);
    o.plazo = o.dias < 0 ? 'VENCIDA' : o.dias <= 30 ? '30 DÍAS' : o.dias <= 60 ? '60 DÍAS' : '90 DÍAS';
    return o;
  }).sort(function (a, b) { return a.dias - b.dias; });

  return { minimos: minimos, devoluciones: devoluciones, certificaciones: certificaciones };
}

/** Días desde a hasta b, ambas 'yyyy-MM-dd'. */
function diasEntre_(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}
