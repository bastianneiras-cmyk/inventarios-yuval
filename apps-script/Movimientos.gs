/**
 * Movimientos.gs — El libro de movimientos.
 *
 * registrarMovimiento_ es el ÚNICO lugar que agrega filas al libro, y aplicarAcumulados_ el único
 * que cambia Saldos y Cargos. El usuario indica tipo y cantidad positiva; el signo lo calcula
 * efecto_. Un movimiento nunca se edita ni se borra: se anula con un contramovimiento.
 */

/**
 * Efecto de un movimiento: en stock (bodega), cargo (trabajador) y tránsito (bodega de destino).
 * o.etapa distingue las partes de un traspaso: DESPACHO, RECEPCION o VUELVE (retorno al origen).
 */
function efecto_(o) {
  const q = o.cantidad;
  const nada = { bodega: '', stock: 0, cargo: 0, transito: 0 };
  const e = function (x) { return Object.assign({}, nada, x); };
  switch (o.tipo) {
    case MOV.INICIAL:
    case MOV.COMPRA: return e({ bodega: o.destino, stock: q });
    case MOV.ENTREGA: return e({ bodega: o.origen, stock: -q, cargo: q });
    case MOV.CONSUMO: return e({ bodega: o.origen, stock: -q });
    case MOV.DEVOLUCION: return e({ bodega: o.destino, stock: q, cargo: -descuentoCargo_(o) });
    case MOV.BAJA:
      if (o.etapa === 'TRANSITO') return e({ transito: -q });
      if (o.rut) return e({ cargo: -descuentoCargo_(o) });
      return e({ bodega: o.origen, stock: -q });
    case MOV.TRASPASO:
      if (o.etapa === 'DESPACHO') return e({ bodega: o.origen, stock: -q, transito: q });
      if (o.etapa === 'RECEPCION') return e({ bodega: o.destino, stock: q, transito: -q });
      if (o.etapa === 'VUELVE') return e({ bodega: o.origen, stock: q, transito: -q });
      break;
    case MOV.AJUSTE:
      if (o.direccion === 'SUMA') return e({ bodega: o.destino, stock: q });
      if (o.direccion === 'RESTA') return e({ bodega: o.origen, stock: -q });
  }
  throw new Error('Movimiento sin efecto definido: ' + o.tipo + ' ' + (o.etapa || o.direccion || ''));
}

/**
 * Lo que se devuelve obligatoriamente se descuenta completo (y debe estar a cargo). La ropa y los
 * consumibles no quedan a cargo: si alguien los devuelve, solo se descuenta lo que tuviera anotado.
 */
function descuentoCargo_(o) {
  if (o.producto.requiere_devolucion) return o.cantidad;
  const c = buscarCargo_(o.rut, o.producto.codigo, o.serie ? o.serie.n_serie : '');
  return Math.min(o.cantidad, c ? Math.max(c.cantidad, 0) : 0);
}

/**
 * Agrega un movimiento y actualiza saldos, cargos y serie. Lanza ErrorApp si rompe una regla.
 * o: { sesion, tipo, etapa, direccion, producto, serie, cantidad, origen, destino, rut, n_acta, linea,
 *      valor, doc, comentario, estado_item, fecha_devolucion, fecha, fecha_manual, fecha_dispositivo,
 *      permitirNegativo }
 */
function registrarMovimiento_(o) {
  const p = o.producto;
  if (p.controla_serie !== !!o.serie) {
    throw new ErrorApp('SERIE_REQUERIDA', p.controla_serie
      ? 'El producto ' + p.codigo + ' ' + p.descripcion + ' exige número de serie.'
      : 'El producto ' + p.codigo + ' no se controla por serie.', { campo: 'n_serie', codigo: p.codigo });
  }
  if (o.serie && o.serie.codigo_producto !== p.codigo) {
    throw new ErrorApp('VALIDACION', 'La serie ' + o.serie.n_serie + ' no corresponde al producto ' + p.codigo + '.', { campo: 'n_serie' });
  }
  if (o.serie && o.cantidad !== 1) throw errorCampo_('cantidad', 'Cada número de serie se registra por separado, con cantidad 1.');

  const e = efecto_(o);
  const nSerie = o.serie ? o.serie.n_serie : '';
  const cargo = o.rut ? buscarCargo_(o.rut, p.codigo, nSerie) : null;
  const m = {
    id: 0, fecha_hora: o.fecha || new Date(), tipo: o.tipo, codigo_producto: p.codigo, n_serie: nSerie,
    cantidad: o.cantidad, bodega_id: e.bodega, delta_stock: e.stock, delta_cargo: e.cargo, delta_transito: e.transito,
    bodega_origen: o.origen || '', bodega_destino: o.destino || '', rut_trabajador: o.rut || '',
    n_acta: o.n_acta || null, linea: o.linea || null,
    valor_unitario: o.valor === null || o.valor === undefined ? p.valor_unitario : o.valor,
    doc_respaldo: o.doc || '', comentario: o.comentario || '', usuario: o.sesion.email,
    estado_item: o.estado_item || '',
    // En una salida de cargo se anota el plazo que tenía, para poder restaurarlo si se anula
    fecha_devolucion: e.cargo < 0 ? (cargo ? cargo.fecha_devolucion : '') : (e.cargo > 0 ? o.fecha_devolucion || '' : ''),
    fecha_dispositivo: o.fecha_dispositivo || null, fecha_manual: !!o.fecha_manual, origen: 'APP',
    anulado: false, id_movimiento_anula: null
  };
  validarSaldos_(m, p, o.permitirNegativo && !o.serie);
  if (o.serie) moverSerie_(o.serie, estadosSerie_(m), false);

  m.id = correlativo_('ultimo_id_movimiento');
  aplicarAcumulados_(m, acumuladosVivos_());
  Db.insertar('Movimientos', m);
  return m;
}

/** Impide stock, tránsito o cargos negativos. Solo empeorar un saldo es error. */
function validarSaldos_(m, p, permitirNegativo) {
  const nombre = p.codigo + ' ' + p.descripcion;
  if (m.delta_stock < 0 && !permitirNegativo) {
    const s = buscarSaldo_(m.bodega_id, p.codigo);
    const hay = s ? s.cantidad : 0;
    if (hay + m.delta_stock < 0) {
      throw new ErrorApp('STOCK_INSUFICIENTE', 'Stock insuficiente de ' + nombre + ' en ' + m.bodega_id + ': hay ' + hay +
        ' y se necesitan ' + (-m.delta_stock) + '.', { faltantes: [{ codigo: p.codigo, disponible: hay, pedido: -m.delta_stock }] });
    }
  }
  if (m.delta_cargo < 0) {
    const c = buscarCargo_(m.rut_trabajador, p.codigo, m.n_serie);
    const tiene = c ? c.cantidad : 0;
    if (tiene + m.delta_cargo < 0) {
      throw new ErrorApp('CARGO_INSUFICIENTE', 'El trabajador tiene a cargo ' + tiene + ' de ' + nombre +
        (m.n_serie ? ' serie ' + m.n_serie : '') + ' y se intenta descontar ' + (-m.delta_cargo) + '.', { codigo: p.codigo, a_cargo: tiene });
    }
  }
  if (m.delta_transito < 0) {
    const t = buscarSaldo_(m.bodega_destino, p.codigo);
    if ((t ? t.en_transito : 0) + m.delta_transito < 0) {
      throw new ErrorApp('TRANSITO_INSUFICIENTE', 'No hay tantas unidades en tránsito de ' + nombre + '.', { codigo: p.codigo });
    }
  }
}

/* ============================================================
 * Saldos y cargos
 * ============================================================ */

function buscarSaldo_(bodegaId, codigo) {
  return Db.leer('Saldos').find(function (s) { return s.codigo_producto === codigo && s.bodega_id === bodegaId; }) || null;
}

function buscarCargo_(rut, codigo, nSerie) {
  return Db.leer('Cargos').find(function (c) {
    return c.rut_trabajador === rut && c.codigo_producto === codigo && c.n_serie === (nSerie || '');
  }) || null;
}

function cargosDe_(rut) {
  return Db.leer('Cargos').filter(function (c) { return c.rut_trabajador === rut && c.cantidad; });
}

function saldoVacio_(bodegaId, codigo) {
  return { bodega_id: bodegaId, codigo_producto: codigo, cantidad: 0, en_transito: 0, actualizado_en: null };
}

function cargoVacio_(rut, codigo, nSerie) {
  return {
    rut_trabajador: rut, codigo_producto: codigo, n_serie: nSerie, cantidad: 0,
    fecha_ultima_entrega: null, fecha_devolucion: '', valor_unitario: null, actualizado_en: null
  };
}

/** Acceso a las filas reales de Saldos y Cargos: las crea si faltan y las marca para escribir. */
function acumuladosVivos_() {
  return {
    saldo: function (b, c) {
      const s = buscarSaldo_(b, c);
      return s ? Db.actualizar('Saldos', s) : Db.insertar('Saldos', saldoVacio_(b, c));
    },
    cargo: function (r, c, n) {
      const x = buscarCargo_(r, c, n);
      return x ? Db.actualizar('Cargos', x) : Db.insertar('Cargos', cargoVacio_(r, c, n));
    }
  };
}

/** Suma un movimiento a los acumulados. Lo usan el registro en vivo y la reconstrucción. */
function aplicarAcumulados_(m, acc) {
  const ahora = new Date();
  if (m.delta_stock) {
    const s = acc.saldo(m.bodega_id, m.codigo_producto);
    s.cantidad += m.delta_stock;
    s.actualizado_en = ahora;
  }
  if (m.delta_transito) {
    const t = acc.saldo(m.bodega_destino, m.codigo_producto);
    t.en_transito += m.delta_transito;
    t.actualizado_en = ahora;
  }
  if (m.delta_cargo) {
    const c = acc.cargo(m.rut_trabajador, m.codigo_producto, m.n_serie);
    if (m.delta_cargo > 0) {
      const antiguo = m.origen === 'MIGRACION' && c.fecha_ultima_entrega && m.fecha_hora < c.fecha_ultima_entrega;
      if (!m.id_movimiento_anula && !antiguo) {
        c.fecha_ultima_entrega = m.fecha_hora;
        c.valor_unitario = m.valor_unitario;
      }
      // Con varias entregas pendientes manda el plazo más próximo
      const plazos = [c.cantidad > 0 ? c.fecha_devolucion : '', m.fecha_devolucion].filter(String).sort();
      c.fecha_devolucion = plazos[0] || '';
    }
    c.cantidad += m.delta_cargo;
    if (!c.cantidad) c.fecha_devolucion = '';
    c.actualizado_en = ahora;
  }
}

/* ============================================================
 * Series
 * ============================================================ */

/** Estado que debe tener la serie antes del movimiento y el que tiene después. */
function estadosSerie_(m) {
  const est = function (estado, bodega, rut) { return { estado: estado, bodega_id: bodega || '', rut_trabajador: rut || '' }; };
  const enBodega = est(SERIE.DISPONIBLE, m.bodega_id), aCargo = est(SERIE.A_CARGO, '', m.rut_trabajador);
  const transito = est(SERIE.TRANSITO), baja = est(SERIE.BAJA), sinIngreso = est(SERIE.DISPONIBLE);
  switch (m.tipo) {
    case MOV.INICIAL:
    case MOV.COMPRA: return { antes: sinIngreso, despues: enBodega };
    case MOV.ENTREGA: return { antes: enBodega, despues: aCargo };
    case MOV.DEVOLUCION: return { antes: aCargo, despues: enBodega };
    case MOV.BAJA: return { antes: m.delta_transito ? transito : m.delta_cargo ? aCargo : enBodega, despues: baja };
    case MOV.TRASPASO: return m.delta_stock < 0 ? { antes: enBodega, despues: transito } : { antes: transito, despues: enBodega };
  }
  throw new ErrorApp('VALIDACION', 'Los productos con serie no admiten ' + m.tipo + '. Usa una compra o una baja.');
}

function moverSerie_(s, t, alReves) {
  const desde = alReves ? t.despues : t.antes, hasta = alReves ? t.antes : t.despues;
  const coincide = s.estado === desde.estado && s.bodega_id === desde.bodega_id && s.rut_trabajador === desde.rut_trabajador;
  // Una serie en el laboratorio se puede dar de baja desde su bodega
  const bajaEnLab = s.estado === SERIE.CERTIFICACION && hasta.estado === SERIE.BAJA && s.bodega_id === desde.bodega_id;
  if (!coincide && !bajaEnLab) {
    throw new ErrorApp('SERIE_NO_DISPONIBLE', 'La serie ' + s.n_serie + ' ' + describirSerie_(s) + '.', { n_serie: s.n_serie, estado: s.estado });
  }
  Object.assign(s, hasta, { actualizado_en: new Date() });
  Db.actualizar('Series', s);
}

function describirSerie_(s) {
  if (s.estado === SERIE.A_CARGO) {
    const t = Db.leer('Trabajadores').find(function (x) { return x.rut === s.rut_trabajador; });
    return 'está a cargo de ' + (t ? nombreCompleto_(t) : formatoRut(s.rut_trabajador));
  }
  if (s.estado === SERIE.DISPONIBLE) return s.bodega_id ? 'está disponible en ' + s.bodega_id : 'todavía no ingresa al inventario';
  if (s.estado === SERIE.BAJA) return 'está dada de baja';
  return 'está ' + s.estado.toLowerCase();
}

/* ============================================================
 * Anulación
 * ============================================================ */

/** Contramovimiento: mismos datos con los efectos invertidos. */
function anularMovimiento_(sesion, m, motivo, permitirNegativo) {
  if (m.id_movimiento_anula) throw new ErrorApp('NO_ANULABLE', 'El movimiento ' + m.id + ' es una anulación y no se puede anular.');
  if (m.anulado) throw new ErrorApp('NO_ANULABLE', 'El movimiento ' + m.id + ' ya está anulado.');
  if (m.origen === 'MIGRACION') throw new ErrorApp('NO_ANULABLE', 'El historial migrado no se anula. Usa un ajuste si el stock no cuadra.');

  const inverso = Object.assign({}, m, {
    fecha_hora: new Date(), delta_stock: -m.delta_stock, delta_cargo: -m.delta_cargo, delta_transito: -m.delta_transito,
    comentario: 'ANULA MOVIMIENTO ' + m.id + ': ' + motivo, usuario: sesion.email,
    fecha_dispositivo: null, fecha_manual: false, origen: 'APP', anulado: false, id_movimiento_anula: m.id
  });
  delete inverso._fila;
  validarSaldos_(inverso, productoPorCodigo_(m.codigo_producto), permitirNegativo && !m.n_serie);
  if (m.n_serie) moverSerie_(seriePorNumero_(m.n_serie), estadosSerie_(m), true);

  inverso.id = correlativo_('ultimo_id_movimiento');
  aplicarAcumulados_(inverso, acumuladosVivos_());
  Db.insertar('Movimientos', inverso);
  m.anulado = true;
  Db.actualizar('Movimientos', m);
  return inverso;
}

/** El BODEGUERO solo anula lo que registró él mismo, el mismo día. */
function exigirPuedeAnular_(sesion, usuario, fecha, bodegas) {
  if (esAdmin_(sesion)) return;
  bodegas.filter(String).forEach(function (b) { exigirBodega_(sesion, b); });
  if (usuario !== sesion.email || fechaIso_(fecha) !== hoyIso()) {
    throw new ErrorApp('SIN_PERMISO', 'Solo puedes anular lo que registraste tú mismo hoy. Pide al administrador que lo anule.');
  }
}

function motivoAnulacion_(d) {
  return exigirTexto_(d.motivo, 'motivo', 'el motivo de la anulación', 200);
}

function movAnular_(sesion, d) {
  const m = Db.buscar('Movimientos', 'id', Number(d.id))[0];
  if (!m) throw new ErrorApp('NO_ENCONTRADO', 'No existe el movimiento ' + limpiarTexto(d.id, 20) + '.');
  if (m.tipo === MOV.TRASPASO) throw new ErrorApp('NO_ANULABLE', 'Un traspaso se anula completo, desde su guía.');
  exigirPuedeAnular_(sesion, m.usuario, m.fecha_hora, [m.bodega_id]);
  const inverso = anularMovimiento_(sesion, m, motivoAnulacion_(d), esAdmin_(sesion) && d.permitir_negativo === true);

  if (m.n_acta) {
    const acta = actaPorNumero_(m.n_acta);
    if (acta.tipo === ACTA.FINIQUITO) throw new ErrorApp('NO_ANULABLE', 'Un finiquito se anula completo, desde su acta.');
    const otros = Db.buscar('Movimientos', 'n_acta', m.n_acta).some(function (x) {
      return x.id !== m.id && x.id !== inverso.id && !x.anulado && !x.id_movimiento_anula;
    });
    acta.estado = otros ? ESTADO_ACTA.PARCIAL : ESTADO_ACTA.ANULADA;
    Db.actualizar('Actas', acta);
  }
  auditar_(sesion, 'mov.anular', 'Movimientos', m.id, { motivo: d.motivo, contramovimiento: inverso.id });
  return { id: m.id, contramovimiento: inverso.id };
}

/* ============================================================
 * Ajustes y saldo inicial (ADMIN)
 * ============================================================ */

/** Fecha de un registro. Solo el ADMIN puede usar una fecha pasada, y queda marcada. */
function fechaRegistro_(sesion, d) {
  const iso = fechaOpcional_(d.fecha_manual, 'fecha_manual', 'La fecha');
  if (!iso || iso === hoyIso()) return { fecha: new Date(), manual: false };
  if (!esAdmin_(sesion)) throw new ErrorApp('SIN_PERMISO', 'Solo el administrador puede registrar con una fecha pasada.', { campo: 'fecha_manual' });
  if (iso > hoyIso()) throw errorCampo_('fecha_manual', 'La fecha no puede ser futura.');
  const p = iso.split('-').map(Number);
  return { fecha: new Date(p[0], p[1] - 1, p[2], 12, 0, 0), manual: true };
}

function movAjustar_(sesion, d) {
  const direccion = limpiarTexto(d.direccion, 10, true);
  if (['SUMA', 'RESTA'].indexOf(direccion) < 0) throw errorCampo_('direccion', 'Indica si el ajuste suma o resta.');
  const b = bodegaPorId_(d.bodega_id).id;
  const f = fechaRegistro_(sesion, d);
  const p = productoPorCodigo_(d.codigo);
  // La pantalla calcula la diferencia con el stock que mostraba: si cambió, el ajuste quedaría mal
  if (d.stock_visto !== undefined && d.stock_visto !== null) {
    const s = buscarSaldo_(b, p.codigo), hay = s ? s.cantidad : 0;
    if (hay !== Number(d.stock_visto)) {
      throw new ErrorApp('STOCK_CAMBIO', 'El stock cambió mientras hacías el ajuste: ahora el sistema tiene ' + hay +
        '. Confirma lo que contaste y registra de nuevo.', { actual: hay });
    }
  }
  const m = registrarMovimiento_({
    sesion: sesion, tipo: MOV.AJUSTE, direccion: direccion, producto: p,
    cantidad: exigirCantidad_(d.cantidad), origen: direccion === 'RESTA' ? b : '', destino: direccion === 'SUMA' ? b : '',
    comentario: exigirTexto_(d.comentario, 'comentario', 'el comentario del ajuste', 300),
    fecha: f.fecha, fecha_manual: f.manual, permitirNegativo: d.permitir_negativo === true
  });
  auditar_(sesion, 'mov.ajustar', 'Movimientos', m.id, { codigo: m.codigo_producto, bodega: b, delta: m.delta_stock, comentario: m.comentario });
  return publico_(m);
}

/** Saldo inicial de una bodega (conteo físico). Un producto solo puede tener un inicial por bodega. */
function movInicial_(sesion, d) {
  const b = bodegaPorId_(d.bodega_id).id;
  if (!Array.isArray(d.lineas) || !d.lineas.length || d.lineas.length > 1000) {
    throw errorCampo_('lineas', 'Indica entre 1 y 1.000 productos.');
  }
  const f = fechaRegistro_(sesion, d);
  const previos = {};
  Db.leer('Movimientos').forEach(function (m) {
    if (m.tipo === MOV.INICIAL && m.origen !== 'MIGRACION' && m.bodega_id === b && !m.anulado && !m.id_movimiento_anula && !m.n_serie) previos[m.codigo_producto] = true;
  });
  d.lineas.forEach(function (l, i) {
    conLinea_(i, function () {
      const p = productoPorCodigo_(l.codigo);
      if (previos[p.codigo]) {
        throw new ErrorApp('VALIDACION', 'El producto ' + p.codigo + ' ya tiene saldo inicial en ' + b + '. Corrígelo con un ajuste.');
      }
      if (!p.controla_serie) previos[p.codigo] = true;
      const valor = enteroOpcional_(l.valor_unitario, 'valor_unitario', 'El valor unitario');
      if (valor !== null) actualizarValor_(p, valor);
      registrarMovimiento_({
        sesion: sesion, tipo: MOV.INICIAL, producto: p, cantidad: exigirCantidad_(l.cantidad), destino: b,
        serie: p.controla_serie ? serieParaIngreso_(l, p) : null, valor: valor,
        comentario: limpiarTexto(d.comentario, 300) || 'INVENTARIO INICIAL', fecha: f.fecha, fecha_manual: f.manual
      });
    });
  });
  auditar_(sesion, 'mov.inicial', 'Movimientos', '', { bodega: b, lineas: d.lineas.length });
  return { bodega_id: b, lineas: d.lineas.length };
}

/** Valorización: último precio de compra. */
function actualizarValor_(p, valor) {
  if (p.valor_unitario === valor) return;
  p.valor_unitario = valor;
  p.actualizado_en = new Date();
  Db.actualizar('Productos', p);
}

/** Serie que entra al inventario: usa la existente o la crea con los datos de la línea. */
function serieParaIngreso_(l, p) {
  if (!normalizarSerie_(l.n_serie)) {
    throw new ErrorApp('SERIE_REQUERIDA', 'El producto ' + p.codigo + ' ' + p.descripcion + ' exige número de serie.', { campo: 'n_serie', codigo: p.codigo });
  }
  return buscarSerie_(l.n_serie) || crearSerie_(l.n_serie, p, l);
}

/** Agrega el N° de línea a los errores de una operación con varias líneas. */
function conLinea_(i, fn) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ErrorApp) {
      e.message = 'Línea ' + (i + 1) + ': ' + e.message;
      e.extra = Object.assign({ linea: i + 1 }, e.extra);
    }
    throw e;
  }
}

/* ============================================================
 * Cuadratura: saldos contra el libro
 * ============================================================ */

/** Recorre el libro completo y calcula los saldos, cargos y series que deberían existir. */
function calcularDesdeLibro_() {
  const saldos = {}, cargos = {}, series = {}, porId = {}, anulados = {};
  const acc = {
    saldo: function (b, c) { const k = b + '|' + c; return saldos[k] || (saldos[k] = saldoVacio_(b, c)); },
    cargo: function (r, c, n) { const k = r + '|' + c + '|' + n; return cargos[k] || (cargos[k] = cargoVacio_(r, c, n)); }
  };
  Db.leer('Movimientos').forEach(function (m) {
    porId[m.id] = m;
    if (m.id_movimiento_anula) anulados[m.id_movimiento_anula] = true;
    aplicarAcumulados_(m, acc);
    if (m.n_serie && m.origen !== 'MIGRACION') {
      const original = m.id_movimiento_anula ? porId[m.id_movimiento_anula] : null;
      series[m.n_serie] = original ? estadosSerie_(original).antes : estadosSerie_(m).despues;
    }
  });
  return { saldos: saldos, cargos: cargos, series: series, anulados: anulados };
}

/** Lista las diferencias entre el libro y las hojas Saldos, Cargos, Series y la marca "anulado". */
function diferencias_(c) {
  const dif = [];
  const vistosS = {}, vistosC = {};
  Db.leer('Saldos').forEach(function (s) {
    const k = s.bodega_id + '|' + s.codigo_producto;
    const esperado = vistosS[k] ? saldoVacio_() : (c.saldos[k] || saldoVacio_());
    vistosS[k] = true;
    if (s.cantidad !== esperado.cantidad || s.en_transito !== esperado.en_transito) {
      dif.push({ hoja: 'Saldos', clave: k, fila: s, nuevo: { cantidad: esperado.cantidad, en_transito: esperado.en_transito },
        guardado: s.cantidad, libro: esperado.cantidad });
    }
  });
  Object.keys(c.saldos).forEach(function (k) {
    const s = c.saldos[k];
    if (!vistosS[k] && (s.cantidad || s.en_transito)) dif.push({ hoja: 'Saldos', clave: k, fila: null, nuevo: s, guardado: null, libro: s.cantidad });
  });
  Db.leer('Cargos').forEach(function (x) {
    const k = x.rut_trabajador + '|' + x.codigo_producto + '|' + x.n_serie;
    const esperado = vistosC[k] ? cargoVacio_() : (c.cargos[k] || cargoVacio_());
    vistosC[k] = true;
    if (x.cantidad !== esperado.cantidad) {
      dif.push({ hoja: 'Cargos', clave: k, fila: x, guardado: x.cantidad, libro: esperado.cantidad, nuevo: {
        cantidad: esperado.cantidad, fecha_ultima_entrega: esperado.fecha_ultima_entrega,
        fecha_devolucion: esperado.fecha_devolucion, valor_unitario: esperado.valor_unitario } });
    }
  });
  Object.keys(c.cargos).forEach(function (k) {
    const x = c.cargos[k];
    if (!vistosC[k] && x.cantidad) dif.push({ hoja: 'Cargos', clave: k, fila: null, nuevo: x, guardado: null, libro: x.cantidad });
  });
  Db.leer('Series').forEach(function (s) {
    const e = c.series[s.n_serie] || { estado: SERIE.DISPONIBLE, bodega_id: '', rut_trabajador: '' };
    const enLab = s.estado === SERIE.CERTIFICACION && e.estado === SERIE.DISPONIBLE && e.bodega_id === s.bodega_id;
    if (!enLab && (s.estado !== e.estado || s.bodega_id !== e.bodega_id || s.rut_trabajador !== e.rut_trabajador)) {
      dif.push({ hoja: 'Series', clave: s.n_serie, fila: s, nuevo: e, guardado: s.estado, libro: e.estado });
    }
  });
  Db.leer('Movimientos').forEach(function (m) {
    if (m.anulado !== !!c.anulados[m.id]) {
      dif.push({ hoja: 'Movimientos', clave: String(m.id), fila: m, nuevo: { anulado: !!c.anulados[m.id] }, guardado: m.anulado, libro: !!c.anulados[m.id] });
    }
  });
  return dif;
}

function diferenciaPublica_(x) {
  return { hoja: x.hoja, clave: x.clave, guardado: x.guardado, libro: x.libro };
}

function saldosVerificar_() {
  const dif = diferencias_(calcularDesdeLibro_());
  return {
    cuadra: !dif.length, movimientos: Db.leer('Movimientos').length, diferencias: dif.length,
    detalle: dif.slice(0, 200).map(diferenciaPublica_)
  };
}

function reconstruirSaldos_() {
  const dif = diferencias_(calcularDesdeLibro_());
  dif.forEach(function (x) {
    if (x.fila) Db.actualizar(x.hoja, Object.assign(x.fila, x.nuevo));
    else Db.insertar(x.hoja, x.nuevo);
  });
  return dif;
}

function saldosReconstruir_(sesion) {
  const antes = diferencias_(calcularDesdeLibro_()).map(diferenciaPublica_);
  reconstruirSaldos_();
  auditar_(sesion, 'saldos.reconstruir', 'Saldos', '', { corregidos: antes.length, detalle: antes.slice(0, 50) });
  return { corregidos: antes.length, detalle: antes.slice(0, 200) };
}
