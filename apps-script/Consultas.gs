/**
 * Consultas.gs — Lecturas: sincronización, dashboard, stock, cargos, libro, trazabilidad y QR.
 *
 * Stock y cargos se leen de Saldos y Cargos, nunca sumando el libro.
 */

/* ============================================================
 * Sincronización del móvil y la web
 * ============================================================ */

/** Maestros modificados desde d.desde (ISO). Sin d.desde, todos. */
function syncMaestros_(sesion, d) {
  const desde = d.desde ? new Date(d.desde) : null;
  const ahora = new Date();
  const nuevos = function (l) {
    // Las filas sin fecha (editadas a mano en el Sheet) se envían siempre
    return !desde || isNaN(desde.getTime()) ? l : l.filter(function (o) { return !o.actualizado_en || o.actualizado_en >= desde; });
  };
  const todos = Db.leer('Trabajadores');
  const porRut = indexar_(todos, 'rut');
  return {
    sincronizado_en: ahora.toISOString(),
    trabajadores: nuevos(todos).filter(function (t) { return puedeTrabajador_(sesion, t); }).map(function (t) { return trabajadorVista_(t, porRut); }),
    productos: nuevos(Db.leer('Productos')).map(function (p) { return publico_(p); }),
    series: nuevos(Db.leer('Series')).filter(function (s) { return puedeSerie_(sesion, s, porRut); }).map(function (s) { return publico_(s); }),
    bodegas: bodegasListar_(sesion)
  };
}

/** Stock de una bodega y cargos vigentes, para trabajar sin conexión. */
function syncSaldos_(sesion, d) {
  const b = bodegaPorId_(d.bodega_id).id;
  exigirBodega_(sesion, b);
  return {
    bodega_id: b, sincronizado_en: new Date().toISOString(),
    saldos: Db.leer('Saldos').filter(function (s) { return s.bodega_id === b && (s.cantidad || s.en_transito); })
      .map(function (s) { return { codigo: s.codigo_producto, cantidad: s.cantidad, en_transito: s.en_transito }; }),
    cargos: Db.leer('Cargos').filter(function (c) { return c.cantidad; }).map(function (c) { return publico_(c, ['actualizado_en']); })
  };
}

/* ============================================================
 * Stock
 * ============================================================ */

function semaforo_(cantidad, minimo) {
  if (cantidad < 0) return 'NEGATIVO';
  if (!minimo) return cantidad ? 'OK' : 'SIN STOCK';
  if (cantidad < minimo) return cantidad ? 'BAJO' : 'SIN STOCK';
  return cantidad < minimo * 1.25 ? 'JUSTO' : 'OK';
}

/** Stock por producto: { codigo: { total, en_transito, bodegas: { id: cantidad } } } */
function stockPorProducto_(sesion, bodegaId) {
  const m = {};
  Db.leer('Saldos').forEach(function (s) {
    if (bodegaId ? s.bodega_id !== bodegaId : !puedeBodega_(sesion, s.bodega_id)) return;
    const x = m[s.codigo_producto] = m[s.codigo_producto] || { total: 0, en_transito: 0, bodegas: {} };
    x.total += s.cantidad;
    x.en_transito += s.en_transito;
    if (s.cantidad) x.bodegas[s.bodega_id] = s.cantidad;
  });
  return m;
}

/** Con d.bodega_id, el stock de esa bodega; sin él, el consolidado de las bodegas del usuario. */
function stockListar_(sesion, d) {
  const b = d.bodega_id ? bodegaPorId_(d.bodega_id).id : '';
  if (b) exigirBodega_(sesion, b);
  const stock = stockPorProducto_(sesion, b);
  let l = Db.leer('Productos').filter(function (p) {
    return (p.activo || (stock[p.codigo] && stock[p.codigo].total)) && (!d.tipo || p.tipo === d.tipo) && (!d.talla || p.talla === d.talla);
  }).map(function (p) {
    const s = stock[p.codigo] || { total: 0, en_transito: 0, bodegas: {} };
    return {
      codigo: p.codigo, descripcion: p.descripcion, familia: p.familia, tipo: p.tipo, talla: p.talla, unidad: p.unidad,
      controla_serie: p.controla_serie, cantidad: s.total, en_transito: s.en_transito, bodegas: s.bodegas,
      stock_minimo: p.stock_minimo, semaforo: semaforo_(s.total, p.stock_minimo),
      valor_unitario: p.valor_unitario, valor_total: s.total * (p.valor_unitario || 0)
    };
  });
  l = filtrarTexto_(l, d.texto, ['codigo', 'descripcion', 'familia']);
  if (d.semaforo) l = l.filter(function (x) { return x.semaforo === d.semaforo; });
  if (d.solo_con_stock) l = l.filter(function (x) { return x.cantidad || x.en_transito; });
  l.sort(function (x, y) { return x.codigo.localeCompare(y.codigo, 'es', { numeric: true }); });
  const r = paginar_(l, d);
  r.valor_total = l.reduce(function (t, x) { return t + x.valor_total; }, 0);
  r.sin_valor = l.filter(function (x) { return x.cantidad > 0 && !x.valor_unitario; }).length;
  return r;
}

function stockProducto_(sesion, d) {
  const p = productoPorCodigo_(d.codigo);
  const trab = indexar_(Db.leer('Trabajadores'), 'rut');
  return {
    producto: publico_(p),
    bodegas: Db.leer('Saldos').filter(function (s) { return s.codigo_producto === p.codigo && puedeBodega_(sesion, s.bodega_id); })
      .map(function (s) { return { bodega_id: s.bodega_id, cantidad: s.cantidad, en_transito: s.en_transito }; }),
    a_cargo: Db.leer('Cargos').filter(function (c) {
      return c.codigo_producto === p.codigo && c.cantidad && puedeTrabajador_(sesion, trab[c.rut_trabajador]);
    }).map(function (c) {
      return {
        rut: c.rut_trabajador, trabajador: trab[c.rut_trabajador] ? nombreCompleto_(trab[c.rut_trabajador]) : '',
        n_serie: c.n_serie, cantidad: c.cantidad, desde: c.fecha_ultima_entrega ? c.fecha_ultima_entrega.toISOString() : ''
      };
    })
  };
}

/* ============================================================
 * Cargos
 * ============================================================ */

/** Lo que tiene hoy un trabajador, listo para mostrar. */
function cargosVista_(rut) {
  const prod = indexar_(Db.leer('Productos'), 'codigo');
  const series = indexar_(Db.leer('Series'), 'n_serie');
  const hoy = hoyIso();
  return cargosDe_(rut).map(function (c) {
    const p = prod[c.codigo_producto] || { descripcion: '(producto eliminado)', tipo: '', talla: '', unidad: '' };
    const s = series[c.n_serie];
    const desde = fechaIso_(c.fecha_ultima_entrega);
    const finVida = desde && p.vida_util_dias ? sumarDias_(desde, p.vida_util_dias) : '';
    return {
      codigo: c.codigo_producto, descripcion: p.descripcion, tipo: p.tipo, talla: p.talla, unidad: p.unidad, n_serie: c.n_serie,
      cantidad: c.cantidad, fecha_entrega: desde, fecha_devolucion: c.fecha_devolucion,
      devolucion_vencida: !!c.fecha_devolucion && c.fecha_devolucion < hoy,
      fin_vida_util: finVida, vida_util_cumplida: !!finVida && finVida < hoy,
      certificacion_vence: s ? s.fecha_vencimiento_certificacion : '', certificacion_vencida: s ? certificacionVencida_(s) : false,
      valor_unitario: c.valor_unitario, valor_total: c.cantidad * (c.valor_unitario || 0)
    };
  }).sort(function (a, b) { return a.codigo.localeCompare(b.codigo, 'es', { numeric: true }); });
}

function fichaCargos_(t, porRut) {
  const cargos = cargosVista_(t.rut);
  return {
    trabajador: trabajadorVista_(t, porRut), cargos: cargos,
    unidades: cargos.reduce(function (n, c) { return n + c.cantidad; }, 0),
    valor_total: cargos.reduce(function (n, c) { return n + c.valor_total; }, 0)
  };
}

function cargosTrabajador_(sesion, d) {
  const t = trabajadorPorRut_(d.rut);
  exigirTrabajadorVisible_(sesion, t);
  return fichaCargos_(t, indexar_(Db.leer('Trabajadores'), 'rut'));
}

function cargosHistorial_(sesion, d) {
  const t = trabajadorPorRut_(d.rut);
  exigirTrabajadorVisible_(sesion, t);
  return paginarMovimientos_(Db.buscar('Movimientos', 'rut_trabajador', t.rut), d);
}

/** Equipo de un supervisor. El SUPERVISOR solo puede pedir el suyo. */
function cargosSupervisor_(sesion, d) {
  const rut = sesion.rol === ROLES.SUPERVISOR ? sesion.rut : exigirRut_(d.rut);
  const todos = Db.leer('Trabajadores'), porRut = indexar_(todos, 'rut');
  const equipo = todos.filter(function (t) { return t.supervisor_rut === rut && (t.estado !== 'NO VIGENTE' || cargosDe_(t.rut).length); })
    .map(function (t) { return fichaCargos_(t, porRut); });
  return {
    supervisor: porRut[rut] ? trabajadorVista_(porRut[rut], porRut) : null, equipo: equipo,
    unidades: equipo.reduce(function (n, e) { return n + e.unidades; }, 0),
    valor_total: equipo.reduce(function (n, e) { return n + e.valor_total; }, 0)
  };
}

function cargosLote_(sesion, d) {
  if (!Array.isArray(d.ruts) || !d.ruts.length || d.ruts.length > 300) throw errorCampo_('ruts', 'Elige entre 1 y 300 trabajadores.');
  const porRut = indexar_(Db.leer('Trabajadores'), 'rut');
  return d.ruts.map(function (r) { return fichaCargos_(trabajadorPorRut_(r), porRut); });
}

/** Cuánto tiene cada trabajador, para la lista general. Solo aparecen los que tienen algo a cargo. */
function cargosResumen_(sesion) {
  const porRut = indexar_(Db.leer('Trabajadores'), 'rut'), hoy = hoyIso(), m = {};
  Db.leer('Cargos').forEach(function (c) {
    if (!c.cantidad || !puedeTrabajador_(sesion, porRut[c.rut_trabajador])) return;
    const x = m[c.rut_trabajador] = m[c.rut_trabajador] || { rut: c.rut_trabajador, items: 0, unidades: 0, valor_total: 0, vencidas: 0 };
    x.items++;
    x.unidades += c.cantidad;
    x.valor_total += c.cantidad * (c.valor_unitario || 0);
    if (c.fecha_devolucion && c.fecha_devolucion < hoy) x.vencidas++;
  });
  return Object.keys(m).map(function (k) { return m[k]; });
}

/* ============================================================
 * Libro de movimientos y trazabilidad
 * ============================================================ */

const ORDEN_LIBRO = ['fecha_hora', 'tipo', 'codigo_producto', 'n_serie', 'cantidad', 'trabajador', 'n_acta', 'usuario'];

/** Ordena (del más nuevo al más antiguo, salvo que se pida otro orden), pagina y agrega descripciones. */
function paginarMovimientos_(lista, d) {
  const prod = indexar_(Db.leer('Productos'), 'codigo'), trab = indexar_(Db.leer('Trabajadores'), 'rut');
  const orden = ORDEN_LIBRO.indexOf(d.orden) >= 0 ? d.orden : 'fecha_hora', signo = d.asc ? 1 : -1;
  const textos = new Intl.Collator('es', { numeric: true }).compare; // mucho más rápido que localeCompare
  const nombres = {};
  if (orden === 'trabajador') Object.keys(trab).forEach(function (k) { nombres[k] = nombreCompleto_(trab[k]); });
  const valor = orden === 'trabajador' ? function (m) { return nombres[m.rut_trabajador] || ''; } : function (m) { return m[orden]; };
  const r = paginar_(lista.slice().sort(function (a, b) {
    const x = valor(a), y = valor(b);
    const c = typeof x === 'string' ? (x === y ? 0 : textos(x, y)) : x - y;
    if (c) return c * signo;
    return orden === 'fecha_hora' ? (a.id - b.id) * signo : (b.fecha_hora - a.fecha_hora) || (b.id - a.id);
  }), d);
  r.filas = r.filas.map(function (m) {
    const o = publico_(m);
    o.descripcion = prod[m.codigo_producto] ? prod[m.codigo_producto].descripcion : '';
    o.trabajador = trab[m.rut_trabajador] ? nombreCompleto_(trab[m.rut_trabajador]) : '';
    return o;
  });
  return r;
}

function puedeVerMovimiento_(sesion, m, porRut) {
  if (sesion.rol === ROLES.SUPERVISOR) return !!m.rut_trabajador && puedeTrabajador_(sesion, porRut[m.rut_trabajador]);
  const b = [m.bodega_id, m.bodega_origen, m.bodega_destino].filter(String);
  return !b.length || b.some(function (x) { return puedeBodega_(sesion, x); });
}

function movListar_(sesion, d) {
  const porRut = indexar_(Db.leer('Trabajadores'), 'rut');
  const prod = indexar_(Db.leer('Productos'), 'codigo');
  const rut = d.rut ? normalizarRut(d.rut) : '', codigo = d.codigo ? normalizarCodigo(d.codigo) : '', serie = normalizarSerie_(d.n_serie);
  let l = rut ? Db.buscar('Movimientos', 'rut_trabajador', rut)
    : d.n_acta ? Db.buscar('Movimientos', 'n_acta', Number(d.n_acta)) : Db.leer('Movimientos');
  const palabras = paraBuscar_(d.texto).split(/\s+/).filter(String);
  const enRango = filtroFechas_(d);
  l = l.filter(function (m) {
    if (d.tipo && m.tipo !== d.tipo) return false;
    if (codigo && m.codigo_producto !== codigo) return false;
    if (serie && m.n_serie !== serie) return false;
    if (d.usuario && m.usuario !== d.usuario) return false;
    if (d.n_acta && m.n_acta !== Number(d.n_acta)) return false;
    if (d.bodega_id && m.bodega_id !== d.bodega_id && m.bodega_origen !== d.bodega_id && m.bodega_destino !== d.bodega_id) return false;
    if (d.ocultar_anulados && (m.anulado || m.id_movimiento_anula)) return false;
    if (!enRango(m.fecha_hora)) return false;
    if (!puedeVerMovimiento_(sesion, m, porRut)) return false;
    if (!palabras.length) return true;
    const p = prod[m.codigo_producto], t = porRut[m.rut_trabajador];
    const todo = paraBuscar_([m.codigo_producto, p && p.descripcion, t && nombreCompleto_(t), m.rut_trabajador, m.n_serie, m.doc_respaldo, m.comentario].join(' '));
    return palabras.every(function (x) { return todo.indexOf(x) >= 0; });
  });
  return paginarMovimientos_(l, d);
}

function trazaProducto_(sesion, d) {
  const p = productoPorCodigo_(d.codigo);
  const porRut = indexar_(Db.leer('Trabajadores'), 'rut');
  const r = paginarMovimientos_(Db.buscar('Movimientos', 'codigo_producto', p.codigo)
    .filter(function (m) { return puedeVerMovimiento_(sesion, m, porRut); }), d);
  return Object.assign(r, stockProducto_(sesion, { codigo: p.codigo }));
}

/** Por qué manos pasó una serie, con sus certificaciones. */
function trazaSerie_(sesion, d) {
  const s = serieObtener_(sesion, d);
  const r = paginarMovimientos_(Db.buscar('Movimientos', 'n_serie', s.n_serie), Object.assign({ por_pagina: 500 }, d));
  return Object.assign(r, { serie: s });
}

/* ============================================================
 * Dashboard
 * ============================================================ */

function dashboardResumen_(sesion) {
  const hoy = hoyIso(), mes = hoy.slice(0, 7);
  const prod = indexar_(Db.leer('Productos'), 'codigo'), trab = indexar_(Db.leer('Trabajadores'), 'rut');

  const porBodega = {}, porTipo = {};
  let valor = 0;
  Db.leer('Saldos').forEach(function (s) {
    if (!s.cantidad || !puedeBodega_(sesion, s.bodega_id)) return;
    const p = prod[s.codigo_producto] || {};
    const v = s.cantidad * (p.valor_unitario || 0);
    [[porBodega, s.bodega_id], [porTipo, p.tipo || 'SIN TIPO']].forEach(function (x) {
      const g = x[0][x[1]] = x[0][x[1]] || { nombre: x[1], unidades: 0, valor: 0 };
      g.unidades += s.cantidad;
      g.valor += v;
    });
    valor += v;
  });

  const stock = stockListar_(sesion, { por_pagina: 1000 }).filas;
  const bajo = stock.filter(function (x) { return x.stock_minimo && x.cantidad < x.stock_minimo; });

  const vencidas = Db.leer('Cargos').filter(function (c) {
    return c.cantidad && c.fecha_devolucion && c.fecha_devolucion < hoy && puedeTrabajador_(sesion, trab[c.rut_trabajador]);
  }).map(function (c) {
    return {
      rut: c.rut_trabajador, trabajador: trab[c.rut_trabajador] ? nombreCompleto_(trab[c.rut_trabajador]) : '', codigo: c.codigo_producto,
      descripcion: prod[c.codigo_producto] ? prod[c.codigo_producto].descripcion : '', n_serie: c.n_serie, cantidad: c.cantidad, fecha_devolucion: c.fecha_devolucion
    };
  }).sort(function (a, b) { return a.fecha_devolucion < b.fecha_devolucion ? -1 : 1; });

  const limites = { 30: sumarDias_(hoy, 30), 60: sumarDias_(hoy, 60), 90: sumarDias_(hoy, 90) };
  const cert = { vencidas: 0, d30: 0, d60: 0, d90: 0, detalle: [] };
  Db.leer('Series').forEach(function (s) {
    const f = s.fecha_vencimiento_certificacion;
    if (!f || f > limites[90] || s.estado === SERIE.BAJA || !puedeSerie_(sesion, s, trab)) return;
    if (f < hoy) cert.vencidas++;
    else if (f <= limites[30]) cert.d30++;
    else if (f <= limites[60]) cert.d60++;
    else cert.d90++;
    cert.detalle.push(serieVista_(s, prod, trab));
  });
  cert.detalle.sort(function (a, b) { return a.fecha_vencimiento_certificacion < b.fecha_vencimiento_certificacion ? -1 : 1; });

  // Solo las columnas necesarias y desde el primer movimiento del mes
  const conteo = { hoy: 0, mes: 0, por_tipo_mes: {} };
  const inicioHoy = inicioDia_(hoy), inicioMes = inicioDia_(mes + '-01');
  Db.leerRecientes('Movimientos', 'fecha_hora', 'rut_trabajador', 'fecha_hora', inicioMes).forEach(function (m) {
    if (!m.fecha_hora || m.fecha_hora < inicioMes || !puedeVerMovimiento_(sesion, m, trab)) return;
    conteo.mes++;
    conteo.por_tipo_mes[m.tipo] = (conteo.por_tipo_mes[m.tipo] || 0) + 1;
    if (m.fecha_hora >= inicioHoy) conteo.hoy++;
  });

  const lista = function (g) { return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.valor - a.valor; }); };
  return {
    valor_total: valor, por_bodega: lista(porBodega), por_tipo: lista(porTipo),
    sin_valor: stock.filter(function (x) { return x.cantidad > 0 && !x.valor_unitario; }).length,
    bajo_minimo: { total: bajo.length, filas: bajo.slice(0, 50) },
    devoluciones_vencidas: { total: vencidas.length, filas: vencidas.slice(0, 50) },
    certificaciones: Object.assign(cert, { detalle: cert.detalle.slice(0, 50) }),
    traspasos_pendientes: actasEnTransito_().filter(function (a) { return puedeVerActa_(sesion, a, trab); }).length,
    movimientos: conteo
  };
}

/* ============================================================
 * Códigos QR, de barras y etiquetas
 * ============================================================ */

/** Interpreta P:, S:, B:, T:, un código de barras de fábrica o un código de producto. */
function qrResolver_(sesion, d) {
  const leido = limpiarTexto(d.codigo, 120);
  const texto = leido.toUpperCase();
  const prefijo = texto.slice(0, 2);
  const noExiste = new ErrorApp('CODIGO_DESCONOCIDO', 'El código "' + leido.slice(0, 40) + '" no existe. Búscalo a mano.', { codigo: leido });
  const porQr = function (hoja, valor) { return Db.leer(hoja).find(function (x) { return x.qr_id.toUpperCase() === valor; }); };

  if (prefijo === 'S:') {
    const s = porQr('Series', texto);
    if (!s) throw noExiste;
    return { tipo: 'SERIE', serie: serieObtener_(sesion, { n_serie: s.n_serie }), producto: productoObtener_(sesion, { codigo: s.codigo_producto }) };
  }
  if (prefijo === 'B:') {
    const b = porQr('Bodegas', texto);
    if (!b) throw noExiste;
    return { tipo: 'BODEGA', bodega: publico_(b), permitida: puedeBodega_(sesion, b.id) };
  }
  if (prefijo === 'T:') {
    const t = porQr('Trabajadores', texto);
    if (!t) throw noExiste;
    return Object.assign({ tipo: 'TRABAJADOR' }, cargosTrabajador_(sesion, { rut: t.rut }));
  }
  const p = prefijo === 'P:' ? porQr('Productos', 'P:' + normalizarCodigo(texto.slice(2)))
    : Db.leer('Productos').find(function (x) { return x.codigo_barra && x.codigo_barra === leido; }) ||
      Db.leer('Productos').find(function (x) { return x.codigo === normalizarCodigo(texto); });
  if (!p) throw noExiste;
  return Object.assign({ tipo: 'PRODUCTO' }, stockProducto_(sesion, { codigo: p.codigo }));
}

/** Deja registro de cada impresión. d.items: [{ tipo: 'PRODUCTO'|'SERIE'|'BODEGA'|'TRABAJADOR', id, cantidad }] */
function etiquetasRegistrar_(sesion, d) {
  if (!Array.isArray(d.items) || !d.items.length || d.items.length > 1000) throw errorCampo_('items', 'Elige entre 1 y 1.000 etiquetas.');
  const formato = exigirTexto_(d.formato, 'formato', 'el formato', 30, true);
  const previas = {};
  Db.leer('Etiquetas').forEach(function (e) { previas[e.tipo + '|' + e.id_item] = true; });
  const ahora = new Date();
  const buscar = {
    PRODUCTO: function (id) { return productoPorCodigo_(id).codigo; },
    SERIE: function (id) { return seriePorNumero_(id).n_serie; },
    BODEGA: function (id) { return bodegaPorId_(id).id; },
    TRABAJADOR: function (id) { return trabajadorPorRut_(id).rut; }
  };
  let reimpresiones = 0;
  d.items.forEach(function (it) {
    const tipo = limpiarTexto(it && it.tipo, 20, true);
    if (!Object.prototype.hasOwnProperty.call(buscar, tipo)) throw errorCampo_('tipo', 'Tipo de etiqueta no válido.');
    const id = buscar[tipo](it.id);
    const repetida = !!previas[tipo + '|' + id];
    if (repetida) reimpresiones++;
    previas[tipo + '|' + id] = true;
    Db.insertar('Etiquetas', {
      id: Utilities.getUuid(), fecha_hora: ahora, usuario: sesion.email, tipo: tipo, id_item: id,
      cantidad: exigirCantidad_(it.cantidad || 1), formato: formato, es_reimpresion: repetida
    });
  });
  return { registradas: d.items.length, reimpresiones: reimpresiones };
}
