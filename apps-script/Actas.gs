/**
 * Actas.gs — Actas de compra, entrega, devolución, baja y finiquito.
 *
 * Un acta agrupa varias líneas: se registran todas o ninguna. datos_json guarda una copia congelada
 * de lo impreso. El PDF lo genera el cliente y se adjunta una sola vez: no se puede reemplazar.
 */

/* ============================================================
 * Piezas comunes (también las usan traspasos y finiquitos)
 * ============================================================ */

/**
 * Evita duplicados cuando el móvil reenvía una operación de la cola sin conexión.
 * Devuelve el acta ya registrada con ese id_cliente, o null.
 */
function actaRepetida_(sesion, d) {
  if (!/^[A-Za-z0-9\-]{8,64}$/.test(String(d.id_cliente || ''))) throw errorCampo_('id_cliente', 'Falta el identificador de la operación.');
  const a = Db.buscar('Actas', 'id_cliente', d.id_cliente)[0];
  if (!a) return null;
  if (a.usuario !== sesion.email) throw errorCampo_('id_cliente', 'El identificador de la operación ya fue usado.');
  return Object.assign(actaVista_(a), { repetida: true });
}

/** Fila nueva de Actas, con su correlativo. No se guarda hasta llamar a guardarActa_. */
function nuevaActa_(sesion, d, o) {
  return Object.assign({
    n_acta: correlativo_('ultimo_n_acta'), usuario: sesion.email, id_cliente: d.id_cliente, estado: ESTADO_ACTA.VIGENTE,
    comentario: limpiarTexto(d.comentario, 300), n_formulario_papel: limpiarTexto(d.n_formulario_papel, 30, true),
    rut_trabajador: '', bodega_id: '', bodega_destino: '', transportista: '', n_guia: '', estado_traspaso: '',
    firma_url: '', foto_url: '', pdf_url: '', pdf_sha256: '', token_verificacion: aleatorioHex_(32), ids_recepcion: ''
  }, o);
}

/** Firma en pantalla, o formulario en papel con su foto. */
function leerEvidencia_(d, exigir) {
  const firma = d.firma ? decodificarArchivo_(d.firma, ['image/png', 'image/jpeg'], 1, 'firma') : null;
  const foto = d.foto ? decodificarArchivo_(d.foto, ['image/jpeg', 'image/png'], 5, 'foto') : null;
  const papel = limpiarTexto(d.n_formulario_papel, 30) && foto;
  if (exigir && !firma && !papel && config_('firma_obligatoria', 'SI') === 'SI') {
    throw new ErrorApp('FALTA_FIRMA', 'Falta la firma del trabajador. Si se firmó en papel, indica el N° del formulario y adjunta su foto.', { campo: 'firma' });
  }
  return { firma: firma, foto: foto };
}

function rutaActa_(acta) {
  const p = fechaIso_(acta.fecha).split('-');
  return ['Actas', p[0], p[1]];
}

function nombreActa_(acta) {
  return 'Acta_' + String(acta.n_acta).padStart(6, '0') + '_' + aIdentificador_(acta.tipo);
}

/** Último paso: con todo validado, sube firma y foto a Drive y guarda el acta con su copia congelada. */
function guardarActa_(sesion, acta, lineas, evidencia) {
  ['firma', 'foto'].forEach(function (k) {
    const f = evidencia && evidencia[k];
    if (f) acta[k + '_url'] = Archivos.guardar(rutaActa_(acta), nombreActa_(acta) + '_' + k + '.' + f.extension, f.bytes, f.mime);
  });
  const trab = Db.leer('Trabajadores');
  const t = acta.rut_trabajador ? trab.find(function (x) { return x.rut === acta.rut_trabajador; }) : null;
  const sup = t && t.supervisor_rut ? trab.find(function (x) { return x.rut === t.supervisor_rut; }) : null;
  const bod = indexar_(Db.leer('Bodegas'), 'id');
  acta.datos_json = {
    empresa: { razon_social: config_('razon_social'), nombre: config_('nombre_empresa'), rut: config_('rut_empresa') },
    trabajador: t ? { rut: t.rut, nombre: nombreCompleto_(t), cargo: t.cargo, sucursal: t.sucursal, supervisor: sup ? nombreCompleto_(sup) : '' } : null,
    bodega: bod[acta.bodega_id] ? bod[acta.bodega_id].nombre : '',
    bodega_destino: bod[acta.bodega_destino] ? bod[acta.bodega_destino].nombre : '',
    entrega: sesion.nombre, declaracion: acta.rut_trabajador ? config_('texto_declaracion') : '', lineas: lineas
  };
  Db.insertar('Actas', acta);
  return acta;
}

/** Copia congelada de una línea, tal como se imprime. */
function lineaActa_(m, p) {
  return {
    linea: m.linea, tipo: m.tipo, codigo: p.codigo, descripcion: p.descripcion, talla: p.talla, unidad: p.unidad,
    n_serie: m.n_serie, cantidad: m.cantidad, estado_item: m.estado_item, fecha_devolucion: m.fecha_devolucion,
    valor_unitario: m.valor_unitario
  };
}

function actaPorNumero_(n) {
  const a = Db.buscar('Actas', 'n_acta', Number(n))[0];
  if (!a) throw new ErrorApp('NO_ENCONTRADO', 'No existe el acta N° ' + limpiarTexto(n, 20) + '.');
  return a;
}

function actaVista_(a) {
  const o = publico_(a, ['datos_json', 'id_cliente', 'ids_recepcion', 'firma_url', 'foto_url', 'pdf_url']);
  o.datos = a.datos_json;
  o.tiene_firma = !!a.firma_url;
  o.tiene_foto = !!a.foto_url;
  o.tiene_pdf = !!a.pdf_url;
  return o;
}

function puedeVerActa_(sesion, a, porRut) {
  if (sesion.rol === ROLES.SUPERVISOR) return !!a.rut_trabajador && puedeTrabajador_(sesion, porRut[a.rut_trabajador]);
  return puedeBodega_(sesion, a.bodega_id) || (!!a.bodega_destino && puedeBodega_(sesion, a.bodega_destino));
}

function actaVisible_(sesion, n) {
  const a = actaPorNumero_(n);
  if (!puedeVerActa_(sesion, a, indexar_(Db.leer('Trabajadores'), 'rut'))) {
    throw new ErrorApp('SIN_PERMISO', 'No tienes permiso para ver esta acta.');
  }
  return a;
}

/** Valida la lista de líneas y rechaza series repetidas. */
function exigirLineas_(d) {
  if (!Array.isArray(d.lineas) || !d.lineas.length) throw errorCampo_('lineas', 'Agrega al menos un producto.');
  if (d.lineas.length > MAX_LINEAS_ACTA) throw errorCampo_('lineas', 'Un acta admite hasta ' + MAX_LINEAS_ACTA + ' líneas.');
  return d.lineas;
}

/**
 * Registra cada línea con fn. Junta todos los faltantes de stock en un solo error,
 * para que el bodeguero vea de una vez qué productos no alcanzan.
 */
function registrarLineas_(lineas, fn) {
  const faltantes = [];
  const movs = [];
  lineas.forEach(function (l, i) {
    try {
      movs.push(conLinea_(i, function () { return fn(l || {}, i + 1); }));
    } catch (e) {
      if (!(e instanceof ErrorApp) || e.codigo !== 'STOCK_INSUFICIENTE') throw e;
      faltantes.push(Object.assign({ linea: i + 1, mensaje: e.message }, e.extra.faltantes[0]));
    }
  });
  if (faltantes.length) {
    throw new ErrorApp('STOCK_INSUFICIENTE', faltantes.map(function (f) { return f.mensaje; }).join(' '), { faltantes: faltantes });
  }
  return movs;
}

/** Serie de la línea si el producto la controla. Si no, rechaza que venga una. */
function serieDeLinea_(l, p) {
  if (!p.controla_serie && !normalizarSerie_(l.n_serie)) return null;
  if (!normalizarSerie_(l.n_serie)) {
    throw new ErrorApp('SERIE_REQUERIDA', 'El producto ' + p.codigo + ' ' + p.descripcion + ' exige número de serie.', { campo: 'n_serie', codigo: p.codigo });
  }
  return seriePorNumero_(l.n_serie);
}

function estadoItem_(l, defecto) {
  const e = limpiarTexto(l.estado_item, 20, true) || defecto;
  if (ESTADOS_ITEM.indexOf(e) < 0) throw errorCampo_('estado_item', 'Estado del ítem no válido: ' + e);
  return e;
}

/** Hora del celular en una entrega hecha sin conexión. Es informativa: manda la del servidor. */
function fechaDispositivo_(d) {
  const f = d.fecha_dispositivo ? new Date(d.fecha_dispositivo) : null;
  return f && !isNaN(f.getTime()) ? f : null;
}

/* ============================================================
 * Registrar: compra, entrega, devolución y baja
 * ============================================================ */

function actaRegistrar_(sesion, d) {
  const repetida = actaRepetida_(sesion, d);
  if (repetida) return repetida;

  const pedido = sinTildes_(limpiarTexto(d.tipo, 20, true));
  const tipo = [ACTA.COMPRA, ACTA.ENTREGA, ACTA.DEVOLUCION, ACTA.BAJA].find(function (t) { return sinTildes_(t) === pedido; });
  if (!tipo) throw errorCampo_('tipo', 'Tipo de acta no válido.');

  const b = bodegaPorId_(d.bodega_id);
  exigirBodega_(sesion, b.id);
  if (!b.activa) throw errorCampo_('bodega_id', 'La bodega ' + b.nombre + ' está inactiva.');

  const conTrabajador = tipo === ACTA.ENTREGA || tipo === ACTA.DEVOLUCION || (tipo === ACTA.BAJA && !!d.rut_trabajador);
  const t = conTrabajador ? trabajadorPorRut_(d.rut_trabajador) : null;
  if (tipo === ACTA.ENTREGA && t.estado === 'NO VIGENTE') {
    throw new ErrorApp('TRABAJADOR_NO_VIGENTE', nombreCompleto_(t) + ' no está vigente y no puede recibir entregas.', { campo: 'rut_trabajador' });
  }
  if (tipo === ACTA.BAJA) exigirTexto_(d.comentario, 'comentario', 'el motivo de la baja', 300);

  const lineas = exigirLineas_(d);
  const evidencia = leerEvidencia_(d, tipo === ACTA.ENTREGA || tipo === ACTA.DEVOLUCION);
  const f = fechaRegistro_(sesion, d);
  const negativo = d.permitir_negativo === true;
  if (negativo) {
    if (!esAdmin_(sesion)) throw new ErrorApp('SIN_PERMISO', 'Solo el administrador puede dejar stock negativo.');
    exigirTexto_(d.comentario, 'comentario', 'un comentario que explique el stock negativo', 300);
  }
  const acta = nuevaActa_(sesion, d, { tipo: tipo, fecha: f.fecha, rut_trabajador: t ? t.rut : '', bodega_id: b.id });

  const copia = [];
  registrarLineas_(lineas, function (l, n) {
    const p = productoPorCodigo_(l.codigo);
    if (!p.activo && (tipo === ACTA.ENTREGA || tipo === ACTA.COMPRA)) {
      throw new ErrorApp('VALIDACION', 'El producto ' + p.codigo + ' está inactivo.', { campo: 'codigo' });
    }
    const m = registrarMovimiento_(Object.assign({
      sesion: sesion, producto: p, cantidad: exigirCantidad_(p.controla_serie && l.cantidad === undefined ? 1 : l.cantidad),
      n_acta: acta.n_acta, linea: n, doc: limpiarTexto(d.doc_respaldo, 60, true),
      comentario: limpiarTexto(l.comentario, 300) || acta.comentario,
      fecha: f.fecha, fecha_manual: f.manual, fecha_dispositivo: fechaDispositivo_(d), permitirNegativo: negativo
    }, movimientoDeLinea_(tipo, l, p, b.id, t, fechaIso_(f.fecha))));
    copia.push(lineaActa_(m, p));
    return m;
  });

  guardarActa_(sesion, acta, copia, evidencia);
  auditar_(sesion, 'acta.registrar', 'Actas', acta.n_acta, { tipo: tipo, lineas: copia.length, negativo: negativo, fecha_manual: f.manual });
  return actaVista_(acta);
}

/** Traduce una línea del acta a un movimiento del libro. */
function movimientoDeLinea_(tipo, l, p, bodegaId, t, fechaActa) {
  if (tipo === ACTA.COMPRA) {
    const valor = enteroOpcional_(l.valor_unitario, 'valor_unitario', 'El valor unitario');
    if (valor !== null) actualizarValor_(p, valor);
    return {
      tipo: MOV.COMPRA, destino: bodegaId, valor: valor, estado_item: estadoItem_(l, 'NUEVO'),
      serie: p.controla_serie ? serieParaIngreso_(l, p) : serieDeLinea_(l, p)
    };
  }
  const serie = serieDeLinea_(l, p);
  if (tipo === ACTA.ENTREGA) {
    if (serie && certificacionVencida_(serie)) {
      throw new ErrorApp('CERTIFICACION_VENCIDA', 'La certificación de la serie ' + serie.n_serie + ' está vencida. No se puede entregar.', { n_serie: serie.n_serie });
    }
    const plazo = fechaOpcional_(l.fecha_devolucion, 'fecha_devolucion', 'La fecha de devolución');
    if (plazo && plazo < fechaActa) throw errorCampo_('fecha_devolucion', 'La fecha de devolución es anterior a la entrega.');
    // Lo que se devuelve queda a cargo; lo demás queda solo en el historial
    return {
      tipo: p.requiere_devolucion ? MOV.ENTREGA : MOV.CONSUMO, origen: bodegaId, rut: t.rut, serie: serie,
      estado_item: estadoItem_(l, 'NUEVO'), fecha_devolucion: plazo
    };
  }
  if (tipo === ACTA.DEVOLUCION) {
    const estado = estadoItem_(l, 'USADO');
    return estado === 'PARA BAJA'
      ? { tipo: MOV.BAJA, rut: t.rut, serie: serie, estado_item: estado }
      : { tipo: MOV.DEVOLUCION, destino: bodegaId, rut: t.rut, serie: serie, estado_item: estado };
  }
  return { tipo: MOV.BAJA, origen: t ? '' : bodegaId, rut: t ? t.rut : '', serie: serie, estado_item: 'PARA BAJA' };
}

/* ============================================================
 * Anular
 * ============================================================ */

function actaAnular_(sesion, d) {
  const a = actaPorNumero_(d.n_acta);
  const motivo = motivoAnulacion_(d);
  if (a.estado === ESTADO_ACTA.ANULADA) throw new ErrorApp('NO_ANULABLE', 'El acta ya está anulada.');
  if (a.tipo === ACTA.FINIQUITO && !esAdmin_(sesion)) throw new ErrorApp('SIN_PERMISO', 'Solo el administrador puede anular un finiquito.');
  if (a.tipo === ACTA.TRASPASO && a.estado_traspaso !== TRASPASO.TRANSITO) {
    throw new ErrorApp('NO_ANULABLE', 'El traspaso ya tiene recepción. Para corregirlo, registra un traspaso de vuelta.');
  }
  exigirPuedeAnular_(sesion, a.usuario, a.fecha, [a.bodega_id]);

  const negativo = esAdmin_(sesion) && d.permitir_negativo === true;
  Db.buscar('Movimientos', 'n_acta', a.n_acta).filter(function (m) { return !m.anulado && !m.id_movimiento_anula; })
    .reverse().forEach(function (m) { anularMovimiento_(sesion, m, motivo, negativo); });

  a.estado = ESTADO_ACTA.ANULADA;
  a.estado_traspaso = '';
  Db.actualizar('Actas', a);
  if (a.tipo === ACTA.FINIQUITO) {
    const t = trabajadorPorRut_(a.rut_trabajador);
    Db.actualizar('Trabajadores', Object.assign(t, { estado: 'VIGENTE', fecha_salida: '', actualizado_en: new Date() }));
  }
  auditar_(sesion, 'acta.anular', 'Actas', a.n_acta, { motivo: motivo });
  return actaVista_(a);
}

/* ============================================================
 * Consultar, PDF y verificación
 * ============================================================ */

function actaObtener_(sesion, d) {
  const a = actaVisible_(sesion, d.n_acta);
  const o = actaVista_(a);
  // La firma se envía para armar el PDF cuando todavía no existe, o si se pide
  if (a.firma_url && (d.incluir_firma || !a.pdf_url)) o.firma = Utilities.base64Encode(Archivos.leer(a.firma_url));
  if (a.foto_url && d.incluir_foto) o.foto = Utilities.base64Encode(Archivos.leer(a.foto_url));
  if (a.tipo === ACTA.TRASPASO) o.pendientes = pendientesTraspaso_(a.n_acta);
  return o;
}

function actaListar_(sesion, d) {
  const porRut = indexar_(Db.leer('Trabajadores'), 'rut');
  const rut = d.rut ? normalizarRut(d.rut) : '';
  const enRango = filtroFechas_(d);
  const palabras = paraBuscar_(d.texto).split(/\s+/).filter(String);
  const base = d.en_transito ? actasEnTransito_() : rut ? Db.buscar('Actas', 'rut_trabajador', rut) : Db.leer('Actas');
  const l = base.filter(function (a) {
    if (palabras.length) {
      const t = a.datos_json && a.datos_json.trabajador;
      const todo = paraBuscar_([a.n_acta, t && t.nombre, a.rut_trabajador, a.n_guia, a.n_formulario_papel, a.comentario].join(' '));
      if (!palabras.every(function (p) { return todo.indexOf(p) >= 0; })) return false;
    }
    return puedeVerActa_(sesion, a, porRut) && (!d.tipo || a.tipo === d.tipo) && (!d.estado || a.estado === d.estado) &&
      (!d.bodega_id || a.bodega_id === d.bodega_id || a.bodega_destino === d.bodega_id) && (!rut || a.rut_trabajador === rut) &&
      enRango(a.fecha) && (!d.sin_pdf || !a.pdf_url);
  }).reverse();
  const r = paginar_(l, d);
  r.filas = r.filas.map(function (a) {
    const o = actaVista_(a);
    o.trabajador = a.datos_json && a.datos_json.trabajador ? a.datos_json.trabajador.nombre : '';
    o.lineas = a.datos_json && a.datos_json.lineas ? a.datos_json.lineas.length : 0;
    delete o.datos;
    return o;
  });
  return r;
}

/** Guarda el PDF definitivo. Reenviar el mismo archivo no falla; uno distinto se rechaza. */
function actaAdjuntarPdf_(sesion, d) {
  const a = actaVisible_(sesion, d.n_acta);
  const f = decodificarArchivo_(d.pdf, ['application/pdf'], 8, 'pdf');
  const hash = bytesAHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, f.bytes));
  if (a.pdf_url) {
    if (a.pdf_sha256 === hash) return { n_acta: a.n_acta, pdf_sha256: hash };
    throw new ErrorApp('PDF_YA_EXISTE', 'El acta N° ' + a.n_acta + ' ya tiene su PDF definitivo y no se puede reemplazar.');
  }
  a.pdf_url = Archivos.guardar(rutaActa_(a), nombreActa_(a) + '.pdf', f.bytes, f.mime);
  a.pdf_sha256 = hash;
  Db.actualizar('Actas', a);
  auditar_(sesion, 'acta.adjuntarPdf', 'Actas', a.n_acta, { sha256: hash });
  return { n_acta: a.n_acta, pdf_sha256: hash };
}

function actaPdf_(sesion, d) {
  const a = actaVisible_(sesion, d.n_acta);
  if (!a.pdf_url) throw new ErrorApp('SIN_PDF', 'El PDF de esta acta todavía no se genera.');
  return { nombre: nombreActa_(a) + '.pdf', pdf: Utilities.base64Encode(Archivos.leer(a.pdf_url)) };
}

function actaEnviarCorreo_(sesion, d) {
  const a = actaVisible_(sesion, d.n_acta);
  if (!a.pdf_url) throw new ErrorApp('SIN_PDF', 'El PDF de esta acta todavía no se genera.');
  let para = limpiarTexto(d.para, 120).toLowerCase();
  if (!para && a.rut_trabajador) para = trabajadorPorRut_(a.rut_trabajador).email;
  if (!validarEmail_(para)) throw errorCampo_('para', 'Indica un correo válido.');
  enviarPdf_(para, 'Acta N° ' + a.n_acta + ' (' + a.tipo + ')',
    'Se adjunta el acta N° ' + a.n_acta + ' del ' + Utilities.formatDate(a.fecha, TZ, 'dd-MM-yyyy') + '.', nombreActa_(a) + '.pdf', Archivos.leer(a.pdf_url));
  auditar_(sesion, 'acta.enviarCorreo', 'Actas', a.n_acta, { para: para });
  return { para: para };
}

function enviarPdf_(para, asunto, texto, nombre, bytes) {
  try {
    MailApp.sendEmail({
      to: para, subject: config_('nombre_empresa') + ' - ' + asunto, body: texto + '\n\n' + config_('razon_social'),
      name: config_('nombre_empresa'), attachments: [Utilities.newBlob(bytes, 'application/pdf', nombre)]
    });
  } catch (e) {
    console.error(e);
    throw new ErrorApp('CORREO_NO_ENVIADO', 'Google no pudo enviar el correo a ' + para + '. Puede que se haya llegado al límite de correos del día.');
  }
}

/** Envía a un trabajador el PDF de lo que tiene a cargo. Solo a su correo registrado, nunca a otro. */
function cargosEnviarCorreo_(sesion, d) {
  const t = trabajadorPorRut_(d.rut);
  exigirTrabajadorVisible_(sesion, t);
  if (!validarEmail_(t.email)) throw new ErrorApp('SIN_CORREO', nombreCompleto_(t) + ' no tiene un correo registrado.');
  const f = decodificarArchivo_(d.pdf, ['application/pdf'], 8, 'pdf');
  const fecha = hoyIso().split('-').reverse().join('-');
  enviarPdf_(t.email, 'Elementos a tu cargo al ' + fecha, 'Hola ' + t.nombre + ':\n\nSe adjunta el detalle de los elementos que tienes a cargo al ' + fecha + '.',
    'Cargos_' + fecha + '.pdf', f.bytes);
  auditar_(sesion, 'cargos.enviarCorreo', 'Trabajadores', t.rut, { para: t.email });
  return { para: t.email };
}

/** Público (QR impreso). No entrega datos personales. */
function actaVerificar_(sesion, d) {
  const token = String(d.token || '');
  const a = /^[0-9a-f]{32}$/.test(token) ? Db.buscar('Actas', 'token_verificacion', token)[0] : null;
  if (!a) throw new ErrorApp('NO_ENCONTRADO', 'El código no corresponde a un acta de ' + config_('nombre_empresa', 'la empresa') + '.');
  return {
    empresa: config_('razon_social'), n_acta: a.n_acta, tipo: a.tipo, fecha: a.fecha.toISOString(),
    estado: a.estado, lineas: a.datos_json && a.datos_json.lineas ? a.datos_json.lineas.length : 0, pdf_sha256: a.pdf_sha256
  };
}

/* ============================================================
 * Finiquito
 * ============================================================ */

function finiquitoPreparar_(sesion, d) {
  const t = trabajadorPorRut_(d.rut);
  return { trabajador: trabajadorVista_(t, indexar_(Db.leer('Trabajadores'), 'rut')), cargos: cargosVista_(t.rut) };
}

/**
 * Cierra la salida de un trabajador: cada ítem se devuelve o se da de baja. Debe quedar todo saldado,
 * salvo que el ADMIN lo fuerce con un comentario.
 * d.items: [{ codigo, n_serie, cantidad, accion: 'DEVOLVER' | 'BAJA', comentario }]
 */
function finiquitoCerrar_(sesion, d) {
  const repetida = actaRepetida_(sesion, d);
  if (repetida) return repetida;
  const t = trabajadorPorRut_(d.rut);
  if (t.estado === 'NO VIGENTE') throw new ErrorApp('TRABAJADOR_NO_VIGENTE', nombreCompleto_(t) + ' ya está NO VIGENTE.');
  const b = bodegaPorId_(d.bodega_id);
  if (!b.activa) throw errorCampo_('bodega_id', 'La bodega ' + b.nombre + ' está inactiva.');
  const items =Array.isArray(d.items) ? d.items : [];
  if (items.length > MAX_LINEAS_ACTA) throw errorCampo_('items', 'Un acta admite hasta ' + MAX_LINEAS_ACTA + ' líneas.');
  const comentario = limpiarTexto(d.comentario, 300);
  // El trabajador puede no estar: sin firma se exige explicar por qué
  const evidencia = leerEvidencia_(d, !comentario);
  const salida = fechaOpcional_(d.fecha_salida, 'fecha_salida', 'La fecha de salida') || hoyIso();

  const acta = nuevaActa_(sesion, d, { tipo: ACTA.FINIQUITO, fecha: new Date(), rut_trabajador: t.rut, bodega_id: b.id });
  const copia = [];
  registrarLineas_(items, function (l, n) {
    const p = productoPorCodigo_(l.codigo);
    const accion = limpiarTexto(l.accion, 20, true);
    if (['DEVOLVER', 'BAJA'].indexOf(accion) < 0) throw errorCampo_('accion', 'Indica si el ítem se devuelve o se da de baja.');
    const m = registrarMovimiento_({
      sesion: sesion, tipo: accion === 'BAJA' ? MOV.BAJA : MOV.DEVOLUCION, producto: p, serie: serieDeLinea_(l, p),
      cantidad: exigirCantidad_(l.cantidad), destino: accion === 'BAJA' ? '' : b.id, rut: t.rut, n_acta: acta.n_acta, linea: n,
      estado_item: accion === 'BAJA' ? 'PARA BAJA' : 'USADO', comentario: limpiarTexto(l.comentario, 300) || 'FINIQUITO'
    });
    copia.push(lineaActa_(m, p));
    return m;
  });

  const quedan = cargosDe_(t.rut).length;
  if (quedan && !(d.forzar === true && comentario)) {
    throw new ErrorApp('CARGOS_PENDIENTES', 'Quedan ' + quedan + ' ítem(s) a cargo sin resolver.' +
      (d.forzar === true ? ' Para cerrar igual, explica el motivo en el comentario.' : ''), { pendientes: cargosVista_(t.rut) });
  }
  Db.actualizar('Trabajadores', Object.assign(t, { estado: 'NO VIGENTE', fecha_salida: salida, actualizado_en: new Date() }));
  guardarActa_(sesion, acta, copia, evidencia);
  auditar_(sesion, 'finiquito.cerrar', 'Trabajadores', t.rut, { n_acta: acta.n_acta, items: items.length, pendientes: quedan });
  return actaVista_(acta);
}
