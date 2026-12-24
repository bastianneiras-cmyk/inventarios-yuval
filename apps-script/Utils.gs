/**
 * Utils.gs — Utilidades comunes: errores, RUT, códigos, fechas, textos, Config y Auditoría.
 */

const TZ = 'America/Santiago';

/** Error controlado: su mensaje se muestra tal cual al usuario. */
class ErrorApp extends Error {
  constructor(codigo, mensaje, extra) {
    super(mensaje);
    this.name = 'ErrorApp';
    this.codigo = codigo;
    this.extra = extra || null;
  }
}

function errorCampo_(campo, mensaje) {
  return new ErrorApp('VALIDACION', mensaje, { campo: campo });
}

/* ---------- RUT ---------- */

/** '12.345.678-k' → '12345678-K' (sin puntos, con guion, sin ceros a la izquierda). */
function normalizarRut(rut) {
  const s = String(rut === null || rut === undefined ? '' : rut).toUpperCase().replace(/[^0-9K]/g, '');
  if (s.length < 2) return '';
  return s.slice(0, -1).replace(/^0+/, '') + '-' + s.slice(-1);
}

/** Dígito verificador (módulo 11). */
function dvRut(cuerpo) {
  let suma = 0, mul = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo.charAt(i)) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

function validarRut(rut) {
  const m = /^(\d{1,8})-([\dK])$/.exec(normalizarRut(rut));
  return !!m && dvRut(m[1]) === m[2];
}

/** '12345678-5' → '12.345.678-5' */
function formatoRut(rut) {
  const n = normalizarRut(rut);
  if (!n) return '';
  const p = n.split('-');
  return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + p[1];
}

/** Normaliza y exige un RUT válido. Rechaza textos con más de un RUT o con nombres. */
function exigirRut_(rut, campo) {
  const texto = String(rut === null || rut === undefined ? '' : rut).trim();
  if (!/^[\d.\s]+-?\s*[\dkK]$/.test(texto) || !validarRut(texto)) {
    throw errorCampo_(campo || 'rut', texto ? 'El RUT no es válido: ' + texto.slice(0, 40) : 'Falta el RUT.');
  }
  return normalizarRut(texto);
}

/* ---------- Códigos ---------- */

/** 78 → '078'. Los códigos numéricos tienen al menos 3 dígitos; los demás van en mayúsculas. */
function normalizarCodigo(c) {
  const s = String(c === null || c === undefined ? '' : c).trim().toUpperCase();
  return /^\d{1,2}$/.test(s) ? s.padStart(3, '0') : s;
}

/** Texto a identificador: 'San Vicente' → 'SAN-VICENTE'. */
function aIdentificador_(s) {
  return sinTildes_(String(s || '')).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
}

function sinTildes_(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Para buscar sin importar mayúsculas ni tildes. */
function paraBuscar_(s) {
  return sinTildes_(s === null || s === undefined ? '' : s).toLowerCase();
}

/* ---------- Números, fechas y textos ---------- */

/** Cantidad: entero positivo. El signo nunca lo pone el usuario. */
function exigirCantidad_(v, campo) {
  const n = typeof v === 'number' ? v : (/^\d+$/.test(String(v || '').trim()) ? Number(v) : NaN);
  if (!Number.isInteger(n) || n <= 0 || n > MAX_CANTIDAD) {
    throw errorCampo_(campo || 'cantidad', 'La cantidad debe ser un número entero mayor que cero.');
  }
  return n;
}

/** Entero mayor o igual a 0, o null si viene vacío. Acepta '12.521' y '$12.521'. */
function enteroOpcional_(v, campo, etiqueta) {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).replace(/[$\s]/g, '');
  // El punto solo separa miles: '12521.5' no puede leerse como 125215
  if (typeof v === 'number' ? !Number.isInteger(v) || v < 0 : !/^(\d+|\d{1,3}(\.\d{3})+)$/.test(s)) {
    throw errorCampo_(campo, etiqueta + ' debe ser un número entero, sin signo.');
  }
  return typeof v === 'number' ? v : Number(s.replace(/\./g, ''));
}

function formatoClp(n) {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-' : '') + '$' + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function hoyIso() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function fechaIso_(d) {
  return d ? Utilities.formatDate(d, TZ, 'yyyy-MM-dd') : '';
}

/** Suma días a una fecha 'yyyy-MM-dd'. */
function sumarDias_(iso, dias) {
  const p = iso.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias)).toISOString().slice(0, 10);
}

/** true si s es una fecha real 'yyyy-MM-dd' con año razonable (evita 1016, 2205, etc.). */
function esFechaIso(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const p = s.split('-').map(Number);
  if (p[0] < 1950 || p[0] > 2100) return false;
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

/** Acepta 'yyyy-MM-dd' o 'dd-mm-aaaa' (también con /). Vacío → ''. */
function fechaOpcional_(v, campo, etiqueta) {
  const s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return '';
  const m = /^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/.exec(s);
  const iso = m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : s;
  if (!esFechaIso(iso)) throw errorCampo_(campo, etiqueta + ' no es una fecha válida (dd-mm-aaaa).');
  return iso;
}

/** Comienzo del día 'yyyy-MM-dd' (más los días indicados) como Date. */
function inicioDia_(iso, mas) {
  const p = iso.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2] + (mas || 0));
}

/**
 * Filtro por rango de fechas (d.desde y d.hasta, ambos inclusive). Compara Date con Date: formatear
 * la fecha de cada fila es muy lento cuando el libro tiene miles.
 */
function filtroFechas_(d) {
  const a = fechaOpcional_(d.desde, 'desde', 'La fecha inicial'), b = fechaOpcional_(d.hasta, 'hasta', 'La fecha final');
  const desde = a ? inicioDia_(a) : null, hasta = b ? inicioDia_(b, 1) : null;
  return function (f) { return (!desde || f >= desde) && (!hasta || (!!f && f < hasta)); };
}

/** Recorta, colapsa espacios, limita el largo y opcionalmente pasa a mayúsculas. */
function limpiarTexto(s, max, mayusculas) {
  let t = String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
  if (mayusculas) t = t.toUpperCase();
  return max ? t.slice(0, max) : t;
}

function exigirTexto_(s, campo, etiqueta, max, mayusculas) {
  const t = limpiarTexto(s, max, mayusculas);
  if (!t) throw errorCampo_(campo, 'Falta ' + etiqueta + '.');
  return t;
}

function esVerdadero_(v) {
  return v === true || ['SI', 'SÍ', 'TRUE', 'VERDADERO', '1', 'X'].indexOf(String(v).trim().toUpperCase()) >= 0;
}

function validarEmail_(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

/** Bytes (con signo, como los entrega Apps Script) → hexadecimal. */
function bytesAHex(bytes) {
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

/** Hexadecimal aleatorio de n caracteres (UUID v4, de fuente segura). */
function aleatorioHex_(n) {
  let s = '';
  while (s.length < n) s += Utilities.getUuid().replace(/-/g, '');
  return s.slice(0, n);
}

function nombreCompleto_(t) {
  return [t.nombre, t.apellido_paterno, t.apellido_materno].filter(String).join(' ');
}

/** Lista → mapa por clave. */
function indexar_(lista, clave) {
  const m = {};
  lista.forEach(function (o) { m[o[clave]] = o; });
  return m;
}

/** Corta una lista en páginas. Devuelve { total, pagina, por_pagina, filas }. */
function paginar_(lista, d) {
  const por = Math.min(Math.max(Math.floor(Number(d.por_pagina) || 50), 1), 1000);
  const pag = Math.max(Math.floor(Number(d.pagina) || 1), 1);
  return { total: lista.length, pagina: pag, por_pagina: por, filas: lista.slice((pag - 1) * por, pag * por) };
}

/* ---------- Config y auditoría ---------- */

function config_(clave, defecto) {
  const f = Db.leer('Config').find(function (x) { return x.clave === clave; });
  return f && f.valor !== '' ? f.valor : (defecto === undefined ? '' : defecto);
}

function configNum_(clave, defecto) {
  const n = Number(config_(clave, defecto));
  return isNaN(n) ? defecto : n;
}

function setConfig_(clave, valor) {
  const f = Db.leer('Config').find(function (x) { return x.clave === clave; });
  if (f) {
    f.valor = String(valor);
    Db.actualizar('Config', f);
  } else {
    Db.insertar('Config', { clave: clave, valor: String(valor), descripcion: '' });
  }
}

/** Siguiente correlativo. Solo se llama dentro del lock. */
function correlativo_(clave) {
  const n = configNum_(clave, 0) + 1;
  setConfig_(clave, n);
  return n;
}

/** Registra quién hizo qué. El detalle se recorta si es muy largo. */
function auditar_(sesion, accion, entidad, id, detalle) {
  let d = detalle === undefined ? null : detalle;
  const s = JSON.stringify(d);
  if (s && s.length > 10000) d = { truncado: true, inicio: s.slice(0, 10000) };
  Db.insertar('Auditoria', {
    fecha_hora: new Date(), usuario: sesion ? sesion.email : 'SISTEMA', accion: accion,
    entidad: entidad, id_entidad: String(id === null || id === undefined ? '' : id), detalle: d
  });
}

/* ---------- Archivos en Drive ---------- */

/**
 * Acceso a Drive. Es un objeto reemplazable para que las pruebas no creen archivos reales.
 * La carpeta raíz queda en Script Properties (CARPETA_RAIZ_ID).
 */
let Archivos = {
  guardar: function (ruta, nombre, bytes, mime) {
    const id = PropertiesService.getScriptProperties().getProperty('CARPETA_RAIZ_ID');
    if (!id) throw new ErrorApp('SIN_CONFIG', 'Falta la carpeta de Drive. Ejecuta "Configurar" desde el menú Inventarios.');
    let c = DriveApp.getFolderById(id);
    ruta.forEach(function (n) {
      const it = c.getFoldersByName(n);
      c = it.hasNext() ? it.next() : c.createFolder(n);
    });
    return 'https://drive.google.com/file/d/' + c.createFile(Utilities.newBlob(bytes, mime, nombre)).getId() + '/view';
  },
  leer: function (url) {
    const m = /\/d\/([^\/]+)/.exec(url || '');
    if (!m) throw new ErrorApp('NO_ENCONTRADO', 'El archivo no está disponible.');
    return DriveApp.getFileById(m[1]).getBlob().getBytes();
  }
};

const FIRMAS_ARCHIVO = { 'image/png': 'iVBORw0KGgo', 'image/jpeg': '/9j/', 'application/pdf': 'JVBERi0' };

/** Valida un archivo en base64 (con o sin encabezado data:) según su contenido real. */
function decodificarArchivo_(dato, tiposPermitidos, maxMb, campo) {
  const b64 = String(dato || '').replace(/^data:[^,]*,/, '');
  const mime = tiposPermitidos.find(function (t) { return b64.indexOf(FIRMAS_ARCHIVO[t]) === 0; });
  if (!mime) throw errorCampo_(campo, 'El archivo no tiene un formato válido.');
  if (b64.length * 0.75 > maxMb * 1024 * 1024) throw errorCampo_(campo, 'El archivo supera ' + maxMb + ' MB.');
  return { bytes: Utilities.base64Decode(b64), mime: mime, extension: mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg' };
}
