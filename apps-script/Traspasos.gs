/**
 * Traspasos.gs — Traspaso entre bodegas en dos pasos.
 *
 * Despachar descuenta del origen y deja las unidades "en tránsito" hacia el destino. La bodega de
 * destino confirma lo que llegó. Lo que falte sigue en tránsito hasta que el ADMIN lo resuelva:
 * vuelve al origen o se da de baja.
 */

function traspasoDespachar_(sesion, d) {
  const repetida = actaRepetida_(sesion, d);
  if (repetida) return repetida;
  const origen = bodegaPorId_(d.bodega_origen, 'bodega_origen'), destino = bodegaPorId_(d.bodega_destino, 'bodega_destino');
  exigirBodega_(sesion, origen.id);
  if (origen.id === destino.id) throw errorCampo_('bodega_destino', 'El destino debe ser distinto del origen.');
  if (!destino.activa) throw errorCampo_('bodega_destino', 'La bodega ' + destino.nombre + ' está inactiva.');
  const lineas = exigirLineas_(d);
  const evidencia = leerEvidencia_(d, false);

  const acta = nuevaActa_(sesion, d, {
    tipo: ACTA.TRASPASO, fecha: new Date(), bodega_id: origen.id, bodega_destino: destino.id, estado_traspaso: TRASPASO.TRANSITO,
    transportista: exigirTexto_(d.transportista, 'transportista', 'quién transporta', 80, true), n_guia: limpiarTexto(d.n_guia, 40, true)
  });
  const copia = [];
  registrarLineas_(lineas, function (l, n) {
    const p = productoPorCodigo_(l.codigo);
    const m = registrarMovimiento_({
      sesion: sesion, tipo: MOV.TRASPASO, etapa: 'DESPACHO', producto: p, serie: serieDeLinea_(l, p),
      cantidad: exigirCantidad_(p.controla_serie && l.cantidad === undefined ? 1 : l.cantidad),
      origen: origen.id, destino: destino.id, n_acta: acta.n_acta, linea: n, doc: acta.n_guia,
      comentario: limpiarTexto(l.comentario, 300) || acta.comentario, fecha_dispositivo: fechaDispositivo_(d)
    });
    copia.push(lineaActa_(m, p));
    return m;
  });
  guardarActa_(sesion, acta, copia, evidencia);
  auditar_(sesion, 'traspaso.despachar', 'Actas', acta.n_acta, { origen: origen.id, destino: destino.id, lineas: copia.length });
  return actaVista_(acta);
}

/** Guías con unidades en camino, sin leer las demás actas. */
function actasEnTransito_() {
  return Db.buscar('Actas', 'estado_traspaso', [TRASPASO.TRANSITO, TRASPASO.PARCIAL]);
}

/** Lo que sigue en tránsito de una guía, por línea. movs: sus movimientos, si ya se leyeron. */
function pendientesTraspaso_(nActa, movs) {
  const porLinea = {};
  (movs || Db.buscar('Movimientos', 'n_acta', nActa)).forEach(function (m) {
    if (!m.delta_transito) return;
    const l = porLinea[m.linea] = porLinea[m.linea] || { linea: m.linea, codigo: m.codigo_producto, n_serie: m.n_serie, pendiente: 0 };
    l.pendiente += m.delta_transito;
  });
  return Object.keys(porLinea).map(function (k) { return porLinea[k]; }).filter(function (l) { return l.pendiente > 0; });
}

function traspasoAbierto_(n) {
  const a = actaPorNumero_(n);
  if (a.tipo !== ACTA.TRASPASO || [TRASPASO.TRANSITO, TRASPASO.PARCIAL].indexOf(a.estado_traspaso) < 0) {
    throw new ErrorApp('VALIDACION', 'La guía N° ' + a.n_acta + ' no tiene unidades en tránsito.');
  }
  return a;
}

function actualizarEstadoTraspaso_(a) {
  a.estado_traspaso = pendientesTraspaso_(a.n_acta).length ? TRASPASO.PARCIAL : TRASPASO.RECIBIDO;
  Db.actualizar('Actas', a);
}

/**
 * Confirma lo recibido. Sin d.lineas se recibe todo. d.lineas: [{ linea, cantidad }]
 * d.id_cliente evita contar dos veces una recepción reenviada.
 */
function traspasoRecibir_(sesion, d) {
  const a = actaPorNumero_(d.n_acta);
  exigirBodega_(sesion, a.bodega_destino);
  const idCliente = limpiarTexto(d.id_cliente, 64).replace(/,/g, ''), previas = String(a.ids_recepcion || '').split(',');
  if (idCliente && previas.indexOf(idCliente) >= 0) {
    return Object.assign(actaVista_(a), { pendientes: pendientesTraspaso_(a.n_acta), repetida: true });
  }
  traspasoAbierto_(a.n_acta);
  const pendientes = pendientesTraspaso_(a.n_acta);
  const recibidas = Array.isArray(d.lineas) ? d.lineas : pendientes.map(function (p) { return { linea: p.linea, cantidad: p.pendiente }; });
  let total = 0;
  const vistas = {};
  recibidas.forEach(function (r) {
    const p = pendientes.find(function (x) { return x.linea === Number(r.linea); });
    if (!p) throw errorCampo_('lineas', 'La línea ' + limpiarTexto(r.linea, 10) + ' no está pendiente de recepción.');
    if (vistas[p.linea]) throw errorCampo_('lineas', 'La línea ' + p.linea + ' viene repetida.');
    vistas[p.linea] = true;
    if (Number(r.cantidad) === 0) return; // no llegó nada de esta línea
    const q = exigirCantidad_(r.cantidad);
    if (q > p.pendiente) throw errorCampo_('cantidad', 'Línea ' + p.linea + ': solo hay ' + p.pendiente + ' unidades en tránsito.');
    moverTransito_(sesion, a, p, q, MOV.TRASPASO, 'RECEPCION', limpiarTexto(d.comentario, 300));
    total += q;
  });
  if (!total) throw errorCampo_('lineas', 'Indica al menos una unidad recibida.');
  if (idCliente) a.ids_recepcion = previas.concat(idCliente).filter(String).join(',');
  actualizarEstadoTraspaso_(a);
  auditar_(sesion, 'traspaso.recibir', 'Actas', a.n_acta, { unidades: total, estado: a.estado_traspaso });
  return Object.assign(actaVista_(a), { pendientes: pendientesTraspaso_(a.n_acta) });
}

function moverTransito_(sesion, a, p, cantidad, tipo, etapa, comentario) {
  return registrarMovimiento_({
    sesion: sesion, tipo: tipo, etapa: etapa, producto: productoPorCodigo_(p.codigo),
    serie: p.n_serie ? seriePorNumero_(p.n_serie) : null, cantidad: cantidad, origen: a.bodega_id, destino: a.bodega_destino,
    n_acta: a.n_acta, linea: p.linea, doc: a.n_guia, comentario: comentario
  });
}

/** Cierra una diferencia: lo que no llegó vuelve al stock de origen o se da de baja. */
function traspasoResolverFaltante_(sesion, d) {
  const a = traspasoAbierto_(d.n_acta);
  const comentario = exigirTexto_(d.comentario, 'comentario', 'el motivo', 300);
  const accion = limpiarTexto(d.accion, 20, true);
  if (['VUELVE', 'BAJA'].indexOf(accion) < 0) throw errorCampo_('accion', 'Indica si vuelve al origen o se da de baja.');
  const p = pendientesTraspaso_(a.n_acta).find(function (x) { return x.linea === Number(d.linea); });
  if (!p) throw errorCampo_('linea', 'Esa línea no tiene unidades en tránsito.');
  const q = d.cantidad === undefined ? p.pendiente : exigirCantidad_(d.cantidad);
  if (q > p.pendiente) throw errorCampo_('cantidad', 'Solo hay ' + p.pendiente + ' unidades en tránsito.');
  if (accion === 'BAJA') moverTransito_(sesion, a, p, q, MOV.BAJA, 'TRANSITO', comentario);
  else moverTransito_(sesion, a, p, q, MOV.TRASPASO, 'VUELVE', comentario);
  actualizarEstadoTraspaso_(a);
  auditar_(sesion, 'traspaso.resolverFaltante', 'Actas', a.n_acta, { linea: p.linea, cantidad: q, accion: accion, comentario: comentario });
  return Object.assign(actaVista_(a), { pendientes: pendientesTraspaso_(a.n_acta) });
}

/** Guías en tránsito desde o hacia las bodegas del usuario. */
function traspasosPendientes_(sesion, d) {
  const guias = actasEnTransito_().filter(function (a) {
    return (d.bodega_id ? a.bodega_id === d.bodega_id || a.bodega_destino === d.bodega_id : true) &&
      (puedeBodega_(sesion, a.bodega_id) || puedeBodega_(sesion, a.bodega_destino));
  });
  if (!guias.length) return [];
  const movs = {};
  Db.buscar('Movimientos', 'n_acta', guias.map(function (a) { return a.n_acta; }))
    .forEach(function (m) { (movs[m.n_acta] = movs[m.n_acta] || []).push(m); });
  return guias.map(function (a) {
    const pendiente = indexar_(pendientesTraspaso_(a.n_acta, movs[a.n_acta] || []), 'linea');
    const o = actaVista_(a);
    o.puede_recibir = puedeBodega_(sesion, a.bodega_destino);
    o.lineas = a.datos_json.lineas.map(function (l) {
      return Object.assign({}, l, { pendiente: pendiente[l.linea] ? pendiente[l.linea].pendiente : 0 });
    });
    delete o.datos;
    return o;
  });
}
