/**
 * Main.gs — Punto de entrada del Web App.
 *
 * POST con Content-Type text/plain (evita el bloqueo CORS de Apps Script) y cuerpo JSON:
 *   { "action": "acta.registrar", "token": "...", "id_op": "...", "data": { ... } }
 * Respuesta:
 *   { "ok": true,  "data": ... }
 *   { "ok": false, "error": { "codigo": "STOCK_INSUFICIENTE", "mensaje": "...", "extra": ... } }
 *
 * Toda acción que escribe ("muta") corre bajo LockService, una a la vez, y se confirma completa.
 */

const VERSION_API = '1.1.0';

/**
 * Tabla de rutas. roles: quién puede (A=ADMIN, B=BODEGUERO, S=SUPERVISOR, C=CONSULTA).
 * Los permisos por bodega y por equipo se validan dentro de cada función.
 * Es una función porque Apps Script carga los archivos en orden alfabético.
 */
function rutas_() {
  return {
    'auth.google': { fn: authGoogle_, publica: true },
    'auth.yo': { fn: authYo_, roles: 'ABSC' },
    'auth.salir': { fn: authSalir_, publica: true },

    'sync.maestros': { fn: syncMaestros_, roles: 'ABSC' },
    'sync.saldos': { fn: syncSaldos_, roles: 'AB' },

    'trabajadores.listar': { fn: trabajadoresListar_, roles: 'ABSC' },
    'trabajadores.obtener': { fn: trabajadorObtener_, roles: 'ABSC' },
    'trabajadores.guardar': { fn: trabajadorGuardar_, roles: 'A', muta: true },
    'trabajadores.cambiarEstado': { fn: trabajadorCambiarEstado_, roles: 'A', muta: true },
    'productos.listar': { fn: productosListar_, roles: 'ABSC' },
    'productos.obtener': { fn: productoObtener_, roles: 'ABSC' },
    'productos.guardar': { fn: productoGuardar_, roles: 'A', muta: true },
    'series.listar': { fn: seriesListar_, roles: 'ABSC' },
    'series.obtener': { fn: serieObtener_, roles: 'ABSC' },
    'series.guardar': { fn: serieGuardar_, roles: 'AB', muta: true },
    'series.enviarCertificacion': { fn: serieEnviarCertificacion_, roles: 'AB', muta: true },
    'series.recibirCertificacion': { fn: serieRecibirCertificacion_, roles: 'AB', muta: true },
    'bodegas.listar': { fn: bodegasListar_, roles: 'ABSC' },
    'bodegas.guardar': { fn: bodegaGuardar_, roles: 'A', muta: true },
    'usuarios.listar': { fn: usuariosListar_, roles: 'A' },
    'usuarios.guardar': { fn: usuarioGuardar_, roles: 'A', muta: true },
    'usuarios.cerrarSesiones': { fn: usuarioCerrarSesiones_, roles: 'A', muta: true },
    'maestros.importar': { fn: maestrosImportar_, roles: 'A', muta: true },

    'acta.registrar': { fn: actaRegistrar_, roles: 'AB', muta: true },
    'acta.adjuntarPdf': { fn: actaAdjuntarPdf_, roles: 'AB', muta: true },
    'acta.obtener': { fn: actaObtener_, roles: 'ABSC' },
    'acta.listar': { fn: actaListar_, roles: 'ABSC' },
    'acta.pdf': { fn: actaPdf_, roles: 'ABSC' },
    'acta.enviarCorreo': { fn: actaEnviarCorreo_, roles: 'AB', muta: true },
    'acta.verificar': { fn: actaVerificar_, publica: true },
    'acta.anular': { fn: actaAnular_, roles: 'AB', muta: true },

    'traspaso.despachar': { fn: traspasoDespachar_, roles: 'AB', muta: true },
    'traspaso.recibir': { fn: traspasoRecibir_, roles: 'AB', muta: true },
    'traspaso.resolverFaltante': { fn: traspasoResolverFaltante_, roles: 'A', muta: true },
    'traspaso.pendientes': { fn: traspasosPendientes_, roles: 'AB' },

    'mov.listar': { fn: movListar_, roles: 'ABSC' },
    'mov.anular': { fn: movAnular_, roles: 'AB', muta: true },
    'mov.ajustar': { fn: movAjustar_, roles: 'A', muta: true },
    'mov.inicial': { fn: movInicial_, roles: 'A', muta: true },

    'dashboard.resumen': { fn: dashboardResumen_, roles: 'ABSC' },
    'stock.listar': { fn: stockListar_, roles: 'ABSC' },
    'stock.producto': { fn: stockProducto_, roles: 'ABSC' },
    'cargos.trabajador': { fn: cargosTrabajador_, roles: 'ABSC' },
    'cargos.historial': { fn: cargosHistorial_, roles: 'ABSC' },
    'cargos.supervisor': { fn: cargosSupervisor_, roles: 'AS' },
    'cargos.lote': { fn: cargosLote_, roles: 'A' },
    'cargos.resumen': { fn: cargosResumen_, roles: 'ABSC' },
    'cargos.enviarCorreo': { fn: cargosEnviarCorreo_, roles: 'AB', muta: true },
    'traza.producto': { fn: trazaProducto_, roles: 'ABSC' },
    'traza.serie': { fn: trazaSerie_, roles: 'ABSC' },
    'qr.resolver': { fn: qrResolver_, roles: 'ABSC' },
    'etiquetas.registrar': { fn: etiquetasRegistrar_, roles: 'AB', muta: true },

    'reporte.consumo': { fn: reporteConsumo_, roles: 'AC' },
    'reporte.costoTrabajador': { fn: reporteCostoTrabajador_, roles: 'AC' },
    'reporte.rotacion': { fn: reporteRotacion_, roles: 'AC' },
    'reporte.matrizTallas': { fn: reporteMatrizTallas_, roles: 'AC' },
    'alertas.listar': { fn: alertasListar_, roles: 'ABSC' },

    'migracion.analizar': { fn: migracionAnalizar_, roles: 'A' },
    'migracion.ejecutar': { fn: migracionEjecutar_, roles: 'A', muta: true },
    'migracion.revision': { fn: migracionRevision_, roles: 'A' },
    'migracion.corregir': { fn: migracionCorregir_, roles: 'A', muta: true },
    'migracion.reporte': { fn: migracionReporte_, roles: 'A' },

    'finiquito.preparar': { fn: finiquitoPreparar_, roles: 'A' },
    'finiquito.cerrar': { fn: finiquitoCerrar_, roles: 'A', muta: true },

    'config.leer': { fn: configLeer_, roles: 'A' },
    'config.guardar': { fn: configGuardar_, roles: 'A', muta: true },
    'auditoria.listar': { fn: auditoriaListar_, roles: 'A' },
    'saldos.verificar': { fn: saldosVerificar_, roles: 'A' },
    'saldos.reconstruir': { fn: saldosReconstruir_, roles: 'A', muta: true }
  };
}

const LETRA_ROL = { A: 'ADMIN', B: 'BODEGUERO', S: 'SUPERVISOR', C: 'CONSULTA' };

function doPost(e) {
  return responderJson_(procesarSolicitud_(e && e.postData ? e.postData.contents : ''));
}

/** GET solo sirve para verificar que el despliegue responde. */
function doGet() {
  return responderJson_({ ok: true, app: 'Inventarios Yuval SpA', version: VERSION_API });
}

function responderJson_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function procesarSolicitud_(cuerpo) {
  try {
    let req;
    try {
      req = JSON.parse(cuerpo || '{}');
    } catch (e) {
      throw new ErrorApp('SOLICITUD_INVALIDA', 'Solicitud inválida.');
    }
    const data = ejecutarAccion_(req.action, function () { return validarSesion_(req.token); }, req.data, req.id_op);
    return { ok: true, data: data };
  } catch (err) {
    Db.descartar();
    if (err instanceof ErrorApp) {
      return { ok: false, error: { codigo: err.codigo, mensaje: err.message, extra: err.extra } };
    }
    console.error(err && err.stack ? err.stack : err);
    return { ok: false, error: { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado. Si se repite, avisa al administrador.', extra: null } };
  }
}

/**
 * Recuerda por 6 horas lo que respondió cada escritura. Si la respuesta se pierde en el camino y la
 * aplicación la reenvía con el mismo id_op, se entrega la misma respuesta sin registrar de nuevo.
 */
const Respuestas = {
  ver: function (clave) {
    try {
      const r = CacheService.getScriptCache().get(clave);
      return r ? JSON.parse(r) : null;
    } catch (e) { return null; }
  },
  guardar: function (clave, r) {
    const cache = CacheService.getScriptCache();
    try {
      cache.put(clave, JSON.stringify({ r: r }), 21600);
    } catch (e) { // la memoria de Google admite hasta 100 KB: basta con saber que ya se hizo
      try { cache.put(clave, JSON.stringify({ r: { repetida: true } }), 21600); } catch (x) { console.error(x); }
    }
  }
};

/** Busca la ruta, valida sesión y rol, y ejecuta. obtenerSesion se llama dentro del lock. */
function ejecutarAccion_(accion, obtenerSesion, data, idOp) {
  const rutas = rutas_();
  const ruta = Object.prototype.hasOwnProperty.call(rutas, accion) ? rutas[accion] : null;
  if (!ruta) {
    throw new ErrorApp('ACCION_DESCONOCIDA', 'El servidor no reconoce la acción ' + String(accion).slice(0, 60) +
      '. Si se acaba de actualizar la aplicación, falta publicar la versión nueva en Apps Script.');
  }
  const d = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const conId = ruta.muta && /^[A-Za-z0-9\-]{8,64}$/.test(String(idOp || ''));
  let clave = '';

  function correr() {
    let sesion = null;
    if (!ruta.publica) {
      sesion = obtenerSesion();
      const permitido = ruta.roles.split('').some(function (l) { return LETRA_ROL[l] === sesion.rol; });
      if (!permitido) throw new ErrorApp('SIN_PERMISO', 'Tu perfil (' + sesion.rol + ') no tiene permiso para esta acción.');
    }
    if (conId) {
      const k = 'op:' + accion + ':' + sesion.email + ':' + idOp, previa = Respuestas.ver(k);
      if (previa) return previa.r;
      clave = k;
    }
    return ruta.fn(sesion, d);
  }
  if (!ruta.muta) return correr();
  return conLock_(25000, correr, false, function (r) { if (clave) Respuestas.guardar(clave, r); });
}

/**
 * Ejecuta fn con el sistema bloqueado para otros y confirma sus escrituras al final.
 * opcional = true: si no se consigue el lock, se omite sin error. alConfirmar(r): ya quedó escrito.
 */
function conLock_(espera, fn, opcional, alConfirmar) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(espera)) {
    if (opcional) return null;
    throw new ErrorApp('OCUPADO', 'El sistema está ocupado. Intenta nuevamente en unos segundos.');
  }
  try {
    Db.descartar(); // lo leído antes del lock puede estar desactualizado
    if (Db.recuperar()) {
      reconstruirSaldos_();
      auditar_(null, 'sistema.recuperacion', 'Movimientos', '', { motivo: 'Se revirtió una escritura interrumpida.' });
      Db.confirmar();
      Db.terminarRecuperacion();
      Db.descartar();
    }
    const r = fn();
    Db.confirmar();
    if (alConfirmar) alConfirmar(r);
    return r;
  } catch (e) {
    Db.descartar();
    throw e;
  } finally {
    lock.releaseLock();
  }
}
