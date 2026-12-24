/**
 * Setup.gs — Instalación y tareas de administración desde el Google Sheet (menú Inventarios).
 * Todas las funciones se pueden ejecutar varias veces sin duplicar nada.
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Inventarios')
    .addItem('1. Configurar hojas y carpetas', 'configurar')
    .addItem('2. Crear administrador', 'crearAdministrador')
    .addItem('3. Revisar la instalación', 'menuRevisarInstalacion')
    .addSeparator()
    .addItem('Verificar saldos contra el libro', 'menuVerificarSaldos')
    .addItem('Medir rendimiento', 'menuMedirRendimiento')
    .addItem('Ejecutar pruebas (no toca los datos)', 'ejecutarPruebas')
    .addToUi();
}

/** El Sheet de la instalación: el que contiene el proyecto o el de INSTALACION.ID_PLANILLA. */
function libroInstalacion_() {
  const id = String(INSTALACION.ID_PLANILLA || '').trim();
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (e) {
      throw new Error('No se pudo abrir el Sheet ' + id + '. Revisa ID_PLANILLA en Instalacion y que esta cuenta pueda editarlo. (' + e.message + ')');
    }
  }
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  if (!libro) throw new Error('Escribe en INSTALACION, al inicio del código, el ID_PLANILLA: la parte de la dirección del Sheet entre /d/ y /edit.');
  return libro;
}

function configurar() {
  const libro = libroInstalacion_();
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', libro.getId());
  if (!props.getProperty('SESION_SECRETO')) props.setProperty('SESION_SECRETO', aleatorioHex_(64));
  libro.setSpreadsheetTimeZone(TZ);

  const informe = Object.keys(ESQUEMA).map(function (n) { return prepararHoja_(libro, n); });
  const carpeta = carpetaRaiz_(props);

  conLock_(25000, sembrarDatos_, false);

  // Elimina la hoja vacía que trae un Sheet nuevo
  ['Hoja 1', 'Hoja1', 'Sheet1'].forEach(function (n) {
    const h = libro.getSheetByName(n);
    if (h && h.getLastRow() === 0 && libro.getSheets().length > 1) libro.deleteSheet(h);
  });
  avisar_('Configuración lista en el Sheet "' + libro.getName() + '".\n\n' + informe.join('\n') + '\n\nCarpeta en Drive: ' + carpeta.getUrl());
}

/** Parámetros y bodegas iniciales: agrega solo lo que falta. */
function sembrarDatos_() {
  const conf = indexar_(Db.leer('Config'), 'clave');
  CONFIG_DEFECTO.forEach(function (c) {
    if (!conf[c[0]]) Db.insertar('Config', { clave: c[0], valor: c[1], descripcion: c[2] });
  });
  if (!Db.leer('Bodegas').length) BODEGAS_DEFECTO.forEach(function (n) { crearBodega_({ nombre: n }); });
}

/** Crea la hoja si no existe, valida los encabezados y aplica formatos por columna. */
function prepararHoja_(libro, nombre) {
  const cols = ESQUEMA[nombre];
  let h = libro.getSheetByName(nombre);
  let estado = 'existente';
  if (!h) {
    h = libro.insertSheet(nombre);
    estado = 'creada';
  }
  const nCols = h.getLastColumn();
  const actuales = nCols ? h.getRange(1, 1, 1, nCols).getValues()[0].map(String) : [];
  cols.forEach(function (c, i) {
    if (actuales[i] && actuales[i] !== c[0]) {
      throw new Error('La hoja ' + nombre + ' tiene "' + actuales[i] + '" en la columna ' + (i + 1) + ' y se esperaba "' + c[0] +
        '". Corrige el encabezado (no reordenes columnas) y vuelve a ejecutar.');
    }
  });
  if (h.getMaxColumns() < cols.length) h.insertColumnsAfter(h.getMaxColumns(), cols.length - h.getMaxColumns());
  h.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c[0]; })])
    .setFontWeight('bold').setBackground('#C8102E').setFontColor('#FFFFFF');
  h.setFrozenRows(1);
  const filas = Math.max(h.getMaxRows() - 1, 1);
  cols.forEach(function (c, i) { h.getRange(2, i + 1, filas, 1).setNumberFormat(FORMATOS[c[1]]); });
  const nuevas = cols.length - actuales.filter(String).length;
  if (estado === 'existente' && nuevas > 0) estado = 'actualizada (+' + nuevas + ' columnas)';
  return '• ' + nombre + ': ' + estado;
}

function carpetaRaiz_(props) {
  const id = props.getProperty('CARPETA_RAIZ_ID');
  if (id) {
    try {
      const f = DriveApp.getFolderById(id);
      if (!f.isTrashed()) return f;
    } catch (e) { /* ya no existe: se crea de nuevo */ }
  }
  const it = DriveApp.getRootFolder().getFoldersByName('Inventarios Yuval');
  const c = it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder('Inventarios Yuval');
  props.setProperty('CARPETA_RAIZ_ID', c.getId());
  return c;
}

/** Autoriza el primer correo con rol ADMIN. Con menú lo pregunta; desde el editor usa INSTALACION. */
function crearAdministrador() {
  let correo = String(INSTALACION.CORREO_ADMIN || '').trim(), nombre = String(INSTALACION.NOMBRE_ADMIN || '').trim();
  const ui = interfaz_();
  if (ui) {
    const r1 = ui.prompt('Crear administrador', 'Correo de su cuenta Google:', ui.ButtonSet.OK_CANCEL);
    if (r1.getSelectedButton() !== ui.Button.OK) return;
    const r2 = ui.prompt('Crear administrador', 'Nombre completo:', ui.ButtonSet.OK_CANCEL);
    if (r2.getSelectedButton() !== ui.Button.OK) return;
    correo = r1.getResponseText();
    nombre = r2.getResponseText();
  } else if (!correo || !nombre) {
    throw new Error('Escribe CORREO_ADMIN y NOMBRE_ADMIN en INSTALACION, al inicio del código, y ejecuta otra vez.');
  }
  try {
    const u = conLock_(20000, function () {
      return usuarioGuardar_({ email: 'SISTEMA' }, { email: correo, nombre: nombre, rol: 'ADMIN', bodegas_permitidas: '*' });
    }, false);
    avisar_('Administrador creado: ' + u.email);
  } catch (e) {
    if (!ui) throw e;
    avisar_('No se pudo crear: ' + e.message);
  }
}

/** Menú: comprueba cada paso de la instalación y dice qué falta. No cambia nada. */
function menuRevisarInstalacion() {
  const r = revisarInstalacion_(), malas = r.filter(function (x) { return !x.ok; });
  avisar_((malas.length ? 'Falta resolver ' + malas.length + ' punto(s):' : 'Todo listo.') + '\n\n' +
    r.map(function (x) { return (x.ok ? '✔ ' : '✘ ') + x.nombre + (x.ok ? '' : '\n     → ' + x.falta); }).join('\n'));
}

function revisarInstalacion_() {
  const props = PropertiesService.getScriptProperties(), lista = [];
  const revisar = function (nombre, fn, falta) {
    let ok = false;
    try { ok = !!fn(); } catch (e) { console.warn(nombre + ': ' + e.message); }
    lista.push({ nombre: nombre, ok: ok, falta: falta });
  };
  revisar('Hojas y columnas', function () {
    const libro = SpreadsheetApp.openById(props.getProperty('SPREADSHEET_ID'));
    return Object.keys(ESQUEMA).every(function (n) {
      const h = libro.getSheetByName(n), cols = ESQUEMA[n];
      return h && h.getRange(1, 1, 1, cols.length).getValues()[0].every(function (v, i) { return v === cols[i][0]; });
    });
  }, 'Ejecuta "1. Configurar hojas y carpetas".');
  revisar('Carpeta en Drive', function () { return !DriveApp.getFolderById(props.getProperty('CARPETA_RAIZ_ID')).isTrashed(); }, 'Ejecuta "1. Configurar hojas y carpetas".');
  revisar('Administrador', function () {
    return Db.leer('Usuarios').some(function (u) { return u.rol === ROLES.ADMIN && u.activo; });
  }, 'Ejecuta "2. Crear administrador".');
  revisar('ID de cliente de Google', function () { return /^[\w-]+\.apps\.googleusercontent\.com$/.test(config_('google_client_id')); },
    'Copia el ID en la hoja Config, fila google_client_id (README, paso 4).');
  revisar('Datos de la empresa', function () { return config_('razon_social') && validarRut(config_('rut_empresa')); }, 'Completa la razón social y el RUT en la hoja Config.');
  revisar('Saldos iguales al libro', function () { return saldosVerificar_().cuadra; }, 'Entra a la web: Configuración › Revisar stock.');
  return lista;
}

function menuVerificarSaldos() {
  const r = saldosVerificar_();
  avisar_(r.cuadra ? 'Todo cuadra: los saldos coinciden con los ' + r.movimientos + ' movimientos del libro.'
    : 'Hay ' + r.diferencias + ' diferencia(s) con el libro:\n' +
      r.detalle.slice(0, 20).map(function (x) { return x.hoja + ' ' + x.clave + ': guardado ' + x.guardado + ', libro ' + x.libro; }).join('\n') +
      '\n\nPara corregirlas, el administrador entra a la web: Configuración › Revisar stock.');
}

/** Menú: mide las consultas principales con los datos reales. Solo lee. */
function menuMedirRendimiento() {
  const admin = { email: 'SISTEMA', nombre: 'SISTEMA', rol: ROLES.ADMIN, rut: '', bodegas: ['*'] };
  const t = Db.leer('Trabajadores')[0];
  const casos = [['Stock', 'stock.listar', {}], ['Libro de movimientos', 'mov.listar', {}], ['Dashboard', 'dashboard.resumen', {}]];
  if (t) casos.push(['Cargos de un trabajador', 'cargos.trabajador', { rut: t.rut }], ['Historial de un trabajador', 'cargos.historial', { rut: t.rut }]);
  const lineas = casos.map(function (c) {
    Db.descartar();
    const inicio = Date.now();
    ejecutarAccion_(c[1], function () { return admin; }, c[2]);
    const ms = Date.now() - inicio;
    return (ms < 3000 ? '✔ ' : '✘ ') + c[0] + ': ' + (ms / 1000).toFixed(1) + ' s';
  });
  avisar_('Tiempos en el servidor con ' + Db.leer('Movimientos').length + ' movimientos (meta: menos de 3 segundos):\n\n' + lineas.join('\n') +
    '\n\nEn la pantalla se suma el viaje por internet, normalmente cerca de un segundo.');
}

/** La interfaz del Sheet, o null si se ejecuta desde el editor de un proyecto aparte. */
function interfaz_() {
  try {
    return SpreadsheetApp.getUi();
  } catch (e) {
    return null;
  }
}

/** Muestra un mensaje en el Sheet, o en el registro de ejecución si se ejecuta desde el editor. */
function avisar_(msg) {
  const ui = interfaz_();
  if (ui) ui.alert(msg);
  else console.log(msg);
}
