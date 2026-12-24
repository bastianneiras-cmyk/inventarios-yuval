/**
 * Maestros.gs — Trabajadores, productos, series, bodegas, usuarios, importación masiva y Config.
 *
 * Nada se borra: los registros se desactivan, para no perder la trazabilidad.
 */

/* ============================================================
 * Búsquedas comunes
 * ============================================================ */

function trabajadorPorRut_(rut) {
  const r = exigirRut_(rut, 'rut_trabajador');
  const t = Db.leer('Trabajadores').find(function (x) { return x.rut === r; });
  if (!t) throw new ErrorApp('NO_ENCONTRADO', 'No existe un trabajador con el RUT ' + formatoRut(r) + '.', { campo: 'rut_trabajador' });
  return t;
}

function productoPorCodigo_(codigo) {
  const c = normalizarCodigo(codigo);
  const p = Db.leer('Productos').find(function (x) { return x.codigo === c; });
  if (!p) throw new ErrorApp('NO_ENCONTRADO', 'No existe el producto ' + (c || '(sin código)') + '.', { campo: 'codigo' });
  return p;
}

function normalizarSerie_(s) {
  return limpiarTexto(s, 60, true);
}

function buscarSerie_(nSerie) {
  const n = normalizarSerie_(nSerie);
  return n ? Db.leer('Series').find(function (x) { return x.n_serie === n; }) || null : null;
}

function seriePorNumero_(nSerie) {
  const s = buscarSerie_(nSerie);
  if (!s) throw new ErrorApp('NO_ENCONTRADO', 'No existe la serie ' + (normalizarSerie_(nSerie) || '(sin número)') + '.', { campo: 'n_serie' });
  return s;
}

function bodegaPorId_(id, campo) {
  const b = Db.leer('Bodegas').find(function (x) { return x.id === String(id || '').trim().toUpperCase(); });
  if (!b) throw new ErrorApp('NO_ENCONTRADO', id ? 'No existe la bodega ' + limpiarTexto(id, 40) + '.' : 'Falta indicar la bodega.', { campo: campo || 'bodega_id' });
  return b;
}

/** Filtra por texto libre: todas las palabras deben aparecer en alguno de los campos. */
function filtrarTexto_(lista, texto, campos) {
  const palabras = paraBuscar_(texto).split(/\s+/).filter(String);
  if (!palabras.length) return lista;
  return lista.filter(function (o) {
    const todo = paraBuscar_(campos.map(function (c) { return o[c]; }).join(' '));
    return palabras.every(function (p) { return todo.indexOf(p) >= 0; });
  });
}

/* ============================================================
 * Trabajadores
 * ============================================================ */

const TALLAS = ['talla_camisa', 'talla_polera', 'talla_pantalon', 'talla_calzado', 'talla_geologo', 'talla_polar'];

/** Datos para mostrar: agrega nombre completo y nombre del supervisor. */
function trabajadorVista_(t, porRut) {
  const o = publico_(t);
  o.nombre_completo = nombreCompleto_(t);
  const s = porRut[t.supervisor_rut];
  o.supervisor = s ? nombreCompleto_(s) : '';
  return o;
}

function trabajadoresListar_(sesion, d) {
  const todos = Db.leer('Trabajadores');
  const porRut = indexar_(todos, 'rut');
  let l = todos.filter(function (t) {
    return puedeTrabajador_(sesion, t) &&
      (!d.estado || t.estado === d.estado) &&
      (!d.bodega_id || t.bodega_id === d.bodega_id) &&
      (!d.sucursal || t.sucursal === d.sucursal) &&
      (!d.supervisor_rut || t.supervisor_rut === normalizarRut(d.supervisor_rut));
  });
  // El RUT se puede buscar con o sin puntos
  const texto = String(d.texto || '').replace(/(\d)\.(?=\d)/g, '$1');
  l = filtrarTexto_(l, texto, ['rut', 'nombre', 'apellido_paterno', 'apellido_materno', 'cargo', 'sucursal']);
  l = l.slice().sort(function (a, b) {
    return (a.apellido_paterno + a.apellido_materno + a.nombre).localeCompare(b.apellido_paterno + b.apellido_materno + b.nombre);
  });
  const r = paginar_(l, d);
  r.filas = r.filas.map(function (t) { return trabajadorVista_(t, porRut); });
  return r;
}

function trabajadorObtener_(sesion, d) {
  const t = trabajadorPorRut_(d.rut);
  exigirTrabajadorVisible_(sesion, t);
  return trabajadorVista_(t, indexar_(Db.leer('Trabajadores'), 'rut'));
}

/** Valida los datos de un trabajador. Los campos que no vienen conservan el valor anterior. */
function datosTrabajador_(d, previo) {
  const v = function (k) { return d[k] === undefined ? (previo ? previo[k] : '') : d[k]; };
  const r = {
    nombre: exigirTexto_(v('nombre'), 'nombre', 'el nombre', 60, true),
    apellido_paterno: exigirTexto_(v('apellido_paterno'), 'apellido_paterno', 'el apellido paterno', 40, true),
    apellido_materno: limpiarTexto(v('apellido_materno'), 40, true),
    cargo: limpiarTexto(v('cargo'), 80, true),
    supervisor_rut: v('supervisor_rut') ? exigirRut_(v('supervisor_rut'), 'supervisor_rut') : '',
    sucursal: limpiarTexto(v('sucursal'), 60, true),
    bodega_id: v('bodega_id') ? bodegaPorId_(v('bodega_id')).id : '',
    fecha_ingreso: fechaOpcional_(v('fecha_ingreso'), 'fecha_ingreso', 'La fecha de ingreso'),
    fecha_salida: fechaOpcional_(v('fecha_salida'), 'fecha_salida', 'La fecha de salida'),
    email: limpiarTexto(v('email'), 120).toLowerCase()
  };
  TALLAS.forEach(function (k) { r[k] = limpiarTexto(v(k), 12, true).replace(/^TALLA\s*/, ''); });
  if (r.email && !validarEmail_(r.email)) throw errorCampo_('email', 'El correo no es válido.');
  return r;
}

/** Código aleatorio para la credencial: no revela el RUT. Sin letras ni números que se confundan. */
function nuevoQrTrabajador_() {
  const letras = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const usados = indexar_(Db.leer('Trabajadores'), 'qr_id');
  for (;;) {
    const hex = aleatorioHex_(16);
    let s = 'T:';
    for (let i = 0; i < 8; i++) s += letras.charAt(parseInt(hex.substr(i * 2, 2), 16) % letras.length);
    if (!usados[s]) return s;
  }
}

function crearTrabajador_(d) {
  const rut = exigirRut_(d.rut);
  if (Db.leer('Trabajadores').some(function (x) { return x.rut === rut; })) {
    throw errorCampo_('rut', 'Ya existe un trabajador con el RUT ' + formatoRut(rut) + '.');
  }
  const estado = d.estado ? limpiarTexto(d.estado, 20, true) : 'VIGENTE';
  if (ESTADOS_TRABAJADOR.indexOf(estado) < 0) throw errorCampo_('estado', 'Estado no válido: ' + estado);
  const ahora = new Date();
  return Db.insertar('Trabajadores', Object.assign({ rut: rut, estado: estado }, datosTrabajador_(d, null),
    { qr_id: nuevoQrTrabajador_(), creado_en: ahora, actualizado_en: ahora }));
}

/** Crea (RUT nuevo) o edita (editar = true). El RUT no cambia; el estado se cambia aparte. */
function trabajadorGuardar_(sesion, d) {
  let t;
  if (d.editar) {
    t = trabajadorPorRut_(d.rut);
    Object.assign(t, datosTrabajador_(d, t), { actualizado_en: new Date() });
    Db.actualizar('Trabajadores', t);
  } else {
    t = crearTrabajador_(d);
  }
  if (t.supervisor_rut === t.rut) throw errorCampo_('supervisor_rut', 'Un trabajador no puede ser su propio supervisor.');
  if (t.supervisor_rut) trabajadorPorRut_(t.supervisor_rut);
  auditar_(sesion, d.editar ? 'trabajadores.editar' : 'trabajadores.crear', 'Trabajadores', t.rut, publico_(t));
  return trabajadorVista_(t, indexar_(Db.leer('Trabajadores'), 'rut'));
}

/** No se puede dejar NO VIGENTE a quien tiene cargos, salvo que el ADMIN lo fuerce con un motivo. */
function trabajadorCambiarEstado_(sesion, d) {
  const t = trabajadorPorRut_(d.rut);
  const estado = limpiarTexto(d.estado, 20, true);
  if (ESTADOS_TRABAJADOR.indexOf(estado) < 0) throw errorCampo_('estado', 'Estado no válido.');
  const motivo = limpiarTexto(d.motivo, 200);
  const pendientes = cargosDe_(t.rut).length;
  if (estado === 'NO VIGENTE' && pendientes) {
    if (!d.forzar) {
      throw new ErrorApp('CARGOS_PENDIENTES', nombreCompleto_(t) + ' todavía tiene ' + pendientes +
        ' ítem(s) a cargo. Registra la devolución o la baja antes de cerrar.', { pendientes: pendientes });
    }
    if (!motivo) throw errorCampo_('motivo', 'Indica el motivo para cerrar con cargos pendientes.');
  }
  const antes = t.estado;
  t.estado = estado;
  t.fecha_salida = estado === 'NO VIGENTE'
    ? (fechaOpcional_(d.fecha_salida, 'fecha_salida', 'La fecha de salida') || t.fecha_salida || hoyIso()) : '';
  t.actualizado_en = new Date();
  Db.actualizar('Trabajadores', t);
  auditar_(sesion, 'trabajadores.cambiarEstado', 'Trabajadores', t.rut,
    { antes: antes, despues: estado, motivo: motivo, cargos_pendientes: pendientes, forzado: !!(d.forzar && pendientes) });
  return publico_(t);
}

/* ============================================================
 * Productos
 * ============================================================ */

function productosListar_(sesion, d) {
  let l = Db.leer('Productos').filter(function (p) {
    return (!d.tipo || p.tipo === d.tipo) && (!d.talla || p.talla === d.talla) &&
      (!d.familia || p.familia === d.familia) && (d.incluir_inactivos || p.activo);
  });
  l = filtrarTexto_(l, d.texto, ['codigo', 'descripcion', 'familia', 'codigo_barra'])
    .slice().sort(function (a, b) { return a.codigo.localeCompare(b.codigo, 'es', { numeric: true }); });
  const r = paginar_(l, d);
  r.filas = r.filas.map(function (p) { return publico_(p); });
  return r;
}

function productoObtener_(sesion, d) {
  return publico_(productoPorCodigo_(d.codigo));
}

/** Acepta 'SENALIZACION ' o 'ropa' y devuelve el tipo oficial. */
function tipoProducto_(v) {
  const s = sinTildes_(limpiarTexto(v, 30, true));
  const t = TIPOS_PRODUCTO.find(function (x) { return sinTildes_(x) === s; });
  if (!t) throw errorCampo_('tipo', 'Tipo de producto no válido: ' + (s || '(vacío)') + '.');
  return t;
}

function datosProducto_(d, previo) {
  const v = function (k, defecto) { return d[k] === undefined ? (previo ? previo[k] : defecto) : d[k]; };
  const tipo = tipoProducto_(v('tipo'));
  const controlaSerie = esVerdadero_(v('controla_serie', false));
  // Si no se indica: herramientas y equipos se devuelven; ropa, calzado y EPP desechable no.
  const devuelve = esVerdadero_(v('requiere_devolucion', tipo === 'HERRAMIENTAS' || tipo === 'EQUIPO'));
  return {
    descripcion: exigirTexto_(v('descripcion'), 'descripcion', 'la descripción', 150, true),
    tipo: tipo,
    unidad: limpiarTexto(v('unidad', 'UN'), 10, true) || 'UN',
    talla: limpiarTexto(v('talla'), 12, true),
    controla_serie: controlaSerie,
    requiere_devolucion: devuelve || controlaSerie, // lo que lleva serie siempre queda a cargo
    vida_util_dias: enteroOpcional_(v('vida_util_dias'), 'vida_util_dias', 'La vida útil'),
    stock_minimo: enteroOpcional_(v('stock_minimo'), 'stock_minimo', 'El stock mínimo'),
    valor_unitario: enteroOpcional_(v('valor_unitario'), 'valor_unitario', 'El valor unitario'),
    codigo_barra: limpiarTexto(v('codigo_barra'), 40).replace(/\s/g, ''),
    familia: limpiarTexto(v('familia'), 100, true),
    activo: esVerdadero_(v('activo', true))
  };
}

function productoGuardar_(sesion, d) {
  const codigo = normalizarCodigo(d.codigo);
  if (!/^[A-Z0-9][A-Z0-9._\-]{0,19}$/.test(codigo)) throw errorCampo_('codigo', 'El código no es válido.');
  const existentes = Db.leer('Productos');
  let p = existentes.find(function (x) { return x.codigo === codigo; });
  if (d.editar && !p) productoPorCodigo_(codigo);
  if (!d.editar && p) throw errorCampo_('codigo', 'Ya existe el producto ' + codigo + '.');

  const datos = datosProducto_(d, p);
  if (datos.codigo_barra && existentes.some(function (x) { return x.codigo !== codigo && x.codigo_barra === datos.codigo_barra; })) {
    throw errorCampo_('codigo_barra', 'Ese código de barras ya pertenece a otro producto.');
  }
  const ahora = new Date();
  if (p) {
    const enUso = Db.leer('Saldos').some(function (s) { return s.codigo_producto === codigo && (s.cantidad || s.en_transito); }) ||
      Db.leer('Cargos').some(function (c) { return c.codigo_producto === codigo && c.cantidad; });
    if (enUso && p.controla_serie !== datos.controla_serie) {
      throw errorCampo_('controla_serie', 'No se puede cambiar el control por serie mientras haya stock o cargos de este producto.');
    }
    if (enUso && p.activo && !datos.activo) {
      throw errorCampo_('activo', 'No se puede desactivar un producto con stock o cargos.');
    }
    Object.assign(p, datos, { actualizado_en: ahora });
    Db.actualizar('Productos', p);
  } else {
    p = Db.insertar('Productos', Object.assign({ codigo: codigo, qr_id: 'P:' + codigo }, datos, { creado_en: ahora, actualizado_en: ahora }));
  }
  auditar_(sesion, d.editar ? 'productos.editar' : 'productos.crear', 'Productos', codigo, publico_(p));
  return publico_(p);
}

/* ============================================================
 * Series y certificaciones
 * ============================================================ */

function serieVista_(s, productos, trabajadores) {
  const o = publico_(s);
  const p = productos[s.codigo_producto], t = trabajadores[s.rut_trabajador];
  o.descripcion = p ? p.descripcion : '';
  o.trabajador = t ? nombreCompleto_(t) : '';
  o.certificacion_vencida = certificacionVencida_(s);
  return o;
}

function certificacionVencida_(s) {
  return !!s.fecha_vencimiento_certificacion && s.fecha_vencimiento_certificacion < hoyIso();
}

/** Una serie se ve si está en una bodega permitida o a cargo de alguien visible. */
function puedeSerie_(sesion, s, trabajadores) {
  if (s.rut_trabajador) return puedeTrabajador_(sesion, trabajadores[s.rut_trabajador]);
  return !s.bodega_id || puedeBodega_(sesion, s.bodega_id);
}

function seriesListar_(sesion, d) {
  const prod = indexar_(Db.leer('Productos'), 'codigo'), trab = indexar_(Db.leer('Trabajadores'), 'rut');
  const limite = d.vence_en_dias ? sumarDias_(hoyIso(), Number(d.vence_en_dias)) : '';
  let l = Db.leer('Series').filter(function (s) {
    return puedeSerie_(sesion, s, trab) && (!d.estado || s.estado === d.estado) &&
      (!d.bodega_id || s.bodega_id === d.bodega_id) &&
      (!d.codigo || s.codigo_producto === normalizarCodigo(d.codigo)) &&
      (!limite || (s.fecha_vencimiento_certificacion && s.fecha_vencimiento_certificacion <= limite && s.estado !== SERIE.BAJA));
  }).map(function (s) { return serieVista_(s, prod, trab); });
  l = filtrarTexto_(l, d.texto, ['n_serie', 'descripcion', 'n_certificado', 'trabajador']);
  return paginar_(l, d);
}

function serieObtener_(sesion, d) {
  const s = seriePorNumero_(d.n_serie);
  const trab = indexar_(Db.leer('Trabajadores'), 'rut');
  if (!puedeSerie_(sesion, s, trab)) throw new ErrorApp('SIN_PERMISO', 'No tienes permiso para ver esta serie.');
  const o = serieVista_(s, indexar_(Db.leer('Productos'), 'codigo'), trab);
  o.certificaciones = Db.buscar('Certificaciones', 'n_serie', s.n_serie).map(function (c) { return publico_(c); });
  return o;
}

/** Crea una serie sin stock: entra al inventario con una COMPRA o un saldo INICIAL. */
function crearSerie_(nSerie, producto, d) {
  const n = normalizarSerie_(nSerie);
  if (!/^[A-Z0-9ÑÁÉÍÓÚ][^"'<>]*$/.test(n)) throw errorCampo_('n_serie', 'El número de serie no es válido.');
  if (!producto.controla_serie) throw errorCampo_('codigo', 'El producto ' + producto.codigo + ' no se controla por serie.');
  const ahora = new Date();
  return Db.insertar('Series', {
    n_serie: n, codigo_producto: producto.codigo, estado: SERIE.DISPONIBLE,
    fecha_vencimiento_certificacion: fechaOpcional_(d.fecha_vencimiento_certificacion, 'fecha_vencimiento_certificacion', 'El vencimiento'),
    n_certificado: limpiarTexto(d.n_certificado, 60, true), qr_id: 'S:' + n, bodega_id: '', rut_trabajador: '',
    creado_en: ahora, actualizado_en: ahora
  });
}

function serieGuardar_(sesion, d) {
  let s = buscarSerie_(d.n_serie);
  if (d.editar) {
    s = s || seriePorNumero_(d.n_serie);
    if (s.bodega_id) exigirBodega_(sesion, s.bodega_id);
    if (d.fecha_vencimiento_certificacion !== undefined) {
      s.fecha_vencimiento_certificacion = fechaOpcional_(d.fecha_vencimiento_certificacion, 'fecha_vencimiento_certificacion', 'El vencimiento');
    }
    if (d.n_certificado !== undefined) s.n_certificado = limpiarTexto(d.n_certificado, 60, true);
    s.actualizado_en = new Date();
    Db.actualizar('Series', s);
  } else {
    if (s) throw errorCampo_('n_serie', 'Ya existe la serie ' + s.n_serie + '.');
    s = crearSerie_(d.n_serie, productoPorCodigo_(d.codigo), d);
  }
  auditar_(sesion, d.editar ? 'series.editar' : 'series.crear', 'Series', s.n_serie, publico_(s));
  return publico_(s);
}

/** La serie sigue en el stock de la bodega, pero no se puede entregar mientras está en el laboratorio. */
function serieEnviarCertificacion_(sesion, d) {
  const s = seriePorNumero_(d.n_serie);
  if (s.estado !== SERIE.DISPONIBLE || !s.bodega_id) {
    throw new ErrorApp('SERIE_NO_DISPONIBLE', 'La serie ' + s.n_serie + ' está ' + s.estado + '. Para certificarla debe estar disponible en bodega.');
  }
  exigirBodega_(sesion, s.bodega_id);
  const c = Db.insertar('Certificaciones', {
    id: Utilities.getUuid(), n_serie: s.n_serie,
    fecha_envio: fechaOpcional_(d.fecha_envio, 'fecha_envio', 'La fecha de envío') || hoyIso(),
    laboratorio: limpiarTexto(d.laboratorio, 80, true), usuario: sesion.email, comentario: limpiarTexto(d.comentario, 300)
  });
  s.estado = SERIE.CERTIFICACION;
  s.actualizado_en = new Date();
  Db.actualizar('Series', s);
  auditar_(sesion, 'series.enviarCertificacion', 'Series', s.n_serie, publico_(c));
  return publico_(s);
}

/** APROBADO: vuelve a estar disponible con su nuevo vencimiento. RECHAZADO: se da de baja. */
function serieRecibirCertificacion_(sesion, d) {
  const s = seriePorNumero_(d.n_serie);
  if (s.estado !== SERIE.CERTIFICACION) throw new ErrorApp('SERIE_NO_DISPONIBLE', 'La serie ' + s.n_serie + ' no está en certificación.');
  exigirBodega_(sesion, s.bodega_id);
  const resultado = limpiarTexto(d.resultado, 20, true);
  if (['APROBADO', 'RECHAZADO'].indexOf(resultado) < 0) throw errorCampo_('resultado', 'El resultado debe ser APROBADO o RECHAZADO.');

  const vence = fechaOpcional_(d.fecha_vencimiento, 'fecha_vencimiento', 'El vencimiento');
  if (resultado === 'APROBADO' && (!vence || vence < hoyIso())) {
    throw errorCampo_('fecha_vencimiento', 'Indica la nueva fecha de vencimiento de la certificación.');
  }
  const c = Db.buscar('Certificaciones', 'n_serie', s.n_serie).filter(function (x) { return !x.resultado; }).pop();
  const datos = {
    fecha_retorno: fechaOpcional_(d.fecha_retorno, 'fecha_retorno', 'La fecha de retorno') || hoyIso(),
    resultado: resultado, n_certificado: limpiarTexto(d.n_certificado, 60, true), fecha_vencimiento: vence
  };
  if (c) Db.actualizar('Certificaciones', Object.assign(c, datos));
  else Db.insertar('Certificaciones', Object.assign({ id: Utilities.getUuid(), n_serie: s.n_serie, usuario: sesion.email }, datos));

  if (resultado === 'APROBADO') {
    Object.assign(s, { estado: SERIE.DISPONIBLE, fecha_vencimiento_certificacion: vence, n_certificado: datos.n_certificado, actualizado_en: new Date() });
    Db.actualizar('Series', s);
  } else {
    registrarMovimiento_({
      sesion: sesion, tipo: MOV.BAJA, producto: productoPorCodigo_(s.codigo_producto), serie: s, cantidad: 1,
      origen: s.bodega_id, comentario: 'Certificación rechazada. ' + limpiarTexto(d.comentario, 200)
    });
  }
  auditar_(sesion, 'series.recibirCertificacion', 'Series', s.n_serie, datos);
  return publico_(s);
}

/* ============================================================
 * Bodegas
 * ============================================================ */

/** Todos ven los nombres de todas las bodegas (para elegir el destino de un traspaso). */
function bodegasListar_(sesion) {
  return Db.leer('Bodegas').map(function (b) {
    const o = publico_(b);
    o.permitida = puedeBodega_(sesion, b.id);
    return o;
  });
}

function crearBodega_(d) {
  const nombre = exigirTexto_(d.nombre, 'nombre', 'el nombre de la bodega', 60);
  const id = aIdentificador_(nombre);
  if (!id) throw errorCampo_('nombre', 'El nombre de la bodega no es válido.');
  if (Db.leer('Bodegas').some(function (x) { return x.id === id; })) throw errorCampo_('nombre', 'Ya existe la bodega ' + id + '.');
  return Db.insertar('Bodegas', { id: id, nombre: nombre, responsable: limpiarTexto(d.responsable, 80), activa: true, qr_id: 'B:' + id });
}

function bodegaGuardar_(sesion, d) {
  let b;
  if (d.id) {
    b = bodegaPorId_(d.id, 'id');
    if (d.nombre !== undefined) b.nombre = exigirTexto_(d.nombre, 'nombre', 'el nombre de la bodega', 60);
    if (d.responsable !== undefined) b.responsable = limpiarTexto(d.responsable, 80);
    if (d.activa !== undefined) {
      const activa = esVerdadero_(d.activa);
      if (!activa && Db.leer('Saldos').some(function (s) { return s.bodega_id === b.id && (s.cantidad || s.en_transito); })) {
        throw errorCampo_('activa', 'No se puede desactivar una bodega con stock o traspasos en camino.');
      }
      b.activa = activa;
    }
    Db.actualizar('Bodegas', b);
  } else {
    b = crearBodega_(d);
  }
  auditar_(sesion, 'bodegas.guardar', 'Bodegas', b.id, publico_(b));
  return publico_(b);
}

/* ============================================================
 * Usuarios
 * ============================================================ */

function usuariosListar_() {
  return Db.leer('Usuarios').map(function (u) {
    const o = publico_(u, ['version_sesion']);
    o.bodegas_permitidas = listaBodegas_(u.bodegas_permitidas);
    return o;
  });
}

function usuarioPorEmail_(email) {
  const e = limpiarTexto(email, 120).toLowerCase();
  const u = Db.leer('Usuarios').find(function (x) { return x.email.toLowerCase() === e; });
  if (!u) throw new ErrorApp('NO_ENCONTRADO', 'No existe el usuario ' + (e || '(sin correo)') + '.');
  return u;
}

function usuarioGuardar_(sesion, d) {
  const email = limpiarTexto(d.email, 120).toLowerCase();
  if (!validarEmail_(email)) throw errorCampo_('email', 'El correo no es válido.');
  let u = Db.leer('Usuarios').find(function (x) { return x.email.toLowerCase() === email; });
  if (d.editar && !u) usuarioPorEmail_(email);
  if (!d.editar && u) throw errorCampo_('email', 'Ya existe un usuario con ese correo.');

  const v = function (k, defecto) { return d[k] === undefined ? (u ? u[k] : defecto) : d[k]; };
  const rol = limpiarTexto(v('rol'), 20, true);
  if (!ROLES[rol]) throw errorCampo_('rol', 'Rol no válido.');
  const lista = Array.isArray(d.bodegas_permitidas) ? d.bodegas_permitidas.join(',') : v('bodegas_permitidas', '');
  const bodegas = listaBodegas_(lista).map(function (b) { return b === '*' ? b : bodegaPorId_(b, 'bodegas_permitidas').id; });
  if (rol === ROLES.BODEGUERO && !bodegas.length) throw errorCampo_('bodegas_permitidas', 'Elige al menos una bodega.');
  const rut = v('rut', '') ? exigirRut_(v('rut', '')) : '';
  if (rol === ROLES.SUPERVISOR && !rut) throw errorCampo_('rut', 'El supervisor necesita su RUT, para saber cuál es su equipo.');
  const activo = esVerdadero_(v('activo', true));
  if (email === sesion.email && (rol !== ROLES.ADMIN || !activo)) {
    throw errorCampo_('rol', 'No puedes quitarte el rol ADMIN ni desactivarte.');
  }

  const datos = {
    nombre: exigirTexto_(v('nombre'), 'nombre', 'el nombre', 80), rol: rol, rut: rut, activo: activo,
    bodegas_permitidas: bodegas.join(','), actualizado_en: new Date()
  };
  if (u) Db.actualizar('Usuarios', Object.assign(u, datos));
  else u = Db.insertar('Usuarios', Object.assign({ email: email, version_sesion: 0, creado_en: new Date() }, datos));
  auditar_(sesion, d.editar ? 'usuarios.editar' : 'usuarios.crear', 'Usuarios', email, usuarioSesion_(u));
  return usuarioSesion_(u);
}

function usuarioCerrarSesiones_(sesion, d) {
  const u = usuarioPorEmail_(d.email);
  u.version_sesion = (u.version_sesion || 0) + 1;
  Db.actualizar('Usuarios', u);
  auditar_(sesion, 'usuarios.cerrarSesiones', 'Usuarios', u.email);
  return { ok: true };
}

/* ============================================================
 * Importación masiva
 * ============================================================ */

/**
 * Importa filas de trabajadores, productos o series (nuevas o existentes).
 * Sin ejecutar = true solo devuelve la vista previa, sin escribir nada.
 * Si hay filas con error, se importan las correctas solo con omitir_errores = true.
 */
function maestrosImportar_(sesion, d) {
  const entidades = {
    trabajadores: { hoja: 'Trabajadores', clave: 'rut', norm: normalizarRut, guardar: importarTrabajador_ },
    productos: { hoja: 'Productos', clave: 'codigo', norm: normalizarCodigo, guardar: productoGuardar_ },
    series: { hoja: 'Series', clave: 'n_serie', norm: normalizarSerie_, guardar: serieGuardar_ }
  };
  const e = Object.prototype.hasOwnProperty.call(entidades, d.entidad) ? entidades[d.entidad] : null;
  if (!e) throw errorCampo_('entidad', 'Elige trabajadores, productos o series.');
  if (!Array.isArray(d.filas) || !d.filas.length || d.filas.length > 2000) {
    throw errorCampo_('filas', 'El archivo debe tener entre 1 y 2.000 filas.');
  }
  const existentes = indexar_(Db.leer(e.hoja), e.clave);
  const vistos = {};
  const res = { crear: 0, actualizar: 0, errores: [], ejecutado: false };

  silenciarAuditoria_(function () {
    d.filas.forEach(function (f, i) {
      const fila = Number(f && f._fila) || i + 1; // N° de fila en el archivo original
      try {
        const clave = e.norm(f && f[e.clave]);
        if (clave && vistos[clave]) throw new ErrorApp('VALIDACION', 'Repetido en el archivo (fila ' + vistos[clave] + ').');
        vistos[clave] = fila;
        const editar = !!existentes[clave];
        e.guardar(sesion, Object.assign({}, f, { editar: editar }));
        res[editar ? 'actualizar' : 'crear']++;
      } catch (err) {
        if (!(err instanceof ErrorApp)) throw err;
        res.errores.push({ fila: fila, clave: String((f && f[e.clave]) || ''), mensaje: err.message });
      }
    });
  });

  if (!d.ejecutar) {
    Db.descartar(); // vista previa: se olvida todo lo preparado
    return res;
  }
  if (res.errores.length && !d.omitir_errores) {
    throw new ErrorApp('IMPORTACION_CON_ERRORES', 'Hay ' + res.errores.length + ' fila(s) con error. Corrígelas o elige omitirlas.', { errores: res.errores.slice(0, 200) });
  }
  res.ejecutado = true;
  auditar_(sesion, 'maestros.importar', e.hoja, '', { crear: res.crear, actualizar: res.actualizar, errores: res.errores.length });
  return res;
}

/** Igual que guardar, pero sin exigir que el supervisor ya exista (puede venir más abajo en el archivo). */
function importarTrabajador_(sesion, d) {
  if (!d.editar) return crearTrabajador_(d);
  const t = trabajadorPorRut_(d.rut);
  return Db.actualizar('Trabajadores', Object.assign(t, datosTrabajador_(d, t), { actualizado_en: new Date() }));
}

/** Evita una línea de auditoría por cada fila importada: queda una sola con el resumen. */
function silenciarAuditoria_(fn) {
  const original = Db.insertar;
  Db.insertar = function (n, o) { return n === 'Auditoria' ? o : original(n, o); };
  try { fn(); } finally { Db.insertar = original; }
}

/* ============================================================
 * Config y auditoría
 * ============================================================ */

function configLeer_() {
  const editables = {};
  CONFIG_DEFECTO.forEach(function (c) { editables[c[0]] = c[3]; });
  return Db.leer('Config').map(function (c) {
    return { clave: c.clave, valor: c.valor, descripcion: c.descripcion, editable: !!editables[c.clave] };
  });
}

function configGuardar_(sesion, d) {
  const valores = d.valores && typeof d.valores === 'object' ? d.valores : {};
  const cambios = {};
  Object.keys(valores).forEach(function (k) {
    const def = CONFIG_DEFECTO.find(function (c) { return c[0] === k; });
    if (!def || !def[3]) throw errorCampo_(k, 'Ese parámetro no se puede cambiar desde la web: ' + limpiarTexto(k, 40));
    let v = limpiarTexto(valores[k], 2000);
    if (k === 'rut_empresa') v = exigirRut_(v, k);
    if (k === 'firma_obligatoria') v = esVerdadero_(v) ? 'SI' : 'NO';
    if (k === 'sesion_horas' && !(Number(v) >= 1 && Number(v) <= 720)) throw errorCampo_(k, 'Las horas de sesión van de 1 a 720.');
    cambios[k] = { antes: config_(k), despues: v };
    setConfig_(k, v);
  });
  auditar_(sesion, 'config.guardar', 'Config', '', cambios);
  return configLeer_();
}

function auditoriaListar_(sesion, d) {
  const enRango = filtroFechas_(d);
  const l = Db.leer('Auditoria').filter(function (a) {
    return (!d.usuario || a.usuario === d.usuario) && (!d.accion || a.accion.indexOf(d.accion) === 0) &&
      (!d.entidad || a.entidad === d.entidad) && (!d.id_entidad || a.id_entidad === String(d.id_entidad)) &&
      enRango(a.fecha_hora);
  }).reverse();
  const r = paginar_(l, d);
  r.filas = r.filas.map(function (a) { return publico_(a); });
  return r;
}
