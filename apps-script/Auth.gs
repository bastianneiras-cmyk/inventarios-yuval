/**
 * Auth.gs — Inicio de sesión con Google, sesiones, roles y permisos por bodega.
 *
 * 1. El navegador muestra el botón oficial de Google y obtiene una credencial (ID token).
 * 2. auth.google valida esa credencial con Google y busca el correo en la hoja Usuarios.
 * 3. Si está activo, se entrega un token propio firmado con HMAC (SESION_SECRETO).
 *
 * El token solo dice quién es. El rol, las bodegas y si sigue activo se leen de la hoja en cada
 * solicitud, así que un cambio del ADMIN rige de inmediato. Para cerrar las sesiones de un
 * celular perdido se aumenta version_sesion (usuarios.cerrarSesiones).
 */

const SEGUNDOS_LOGIN = 300;

function authGoogle_(sesion, d) {
  const clientId = config_('google_client_id');
  if (!clientId) throw new ErrorApp('SIN_CONFIG', 'Falta configurar google_client_id en la hoja Config.');
  const email = emailDeCredencial_(String(d.credencial || ''), clientId);
  const u = Db.leer('Usuarios').find(function (x) { return x.email.toLowerCase() === email; });
  if (!u || !u.activo) {
    throw new ErrorApp('NO_AUTORIZADO', 'La cuenta ' + email + ' no está autorizada. Pide acceso al administrador.');
  }
  // Solo para el registro: si el sistema está ocupado, no se demora el ingreso.
  conLock_(3000, function () {
    const actual = Db.leer('Usuarios').find(function (x) { return x.email.toLowerCase() === email; });
    actual.ultimo_acceso = new Date();
    Db.actualizar('Usuarios', actual);
    auditar_({ email: email }, 'auth.google', 'Usuarios', email);
  }, true);
  return { token: crearToken_(u), usuario: usuarioSesion_(u) };
}

/** Valida el ID token con Google y devuelve el correo en minúsculas. */
function emailDeCredencial_(credencial, clientId) {
  const invalida = new ErrorApp('CREDENCIAL_INVALIDA', 'No se pudo validar tu cuenta Google. Intenta nuevamente.');
  if (!credencial || credencial.length > 5000) throw invalida;
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credencial),
    { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw invalida;
  const c = JSON.parse(r.getContentText());
  const ahora = Date.now() / 1000;
  const emisorOk = c.iss === 'https://accounts.google.com' || c.iss === 'accounts.google.com';
  if (!emisorOk || c.aud !== clientId || !(Number(c.exp) > ahora - SEGUNDOS_LOGIN) ||
      String(c.email_verified) !== 'true' || !c.email) throw invalida;
  return String(c.email).toLowerCase();
}

/* ---------- Token de sesión ---------- */

function secretoSesion_() {
  const s = PropertiesService.getScriptProperties().getProperty('SESION_SECRETO');
  if (!s) throw new ErrorApp('SIN_CONFIG', 'Falta SESION_SECRETO. Ejecuta "Configurar" desde el menú Inventarios.');
  return s;
}

function firmar_(texto) {
  return bytesAHex(Utilities.computeHmacSha256Signature(texto, secretoSesion_()));
}

function crearToken_(u) {
  const horas = Math.min(Math.max(configNum_('sesion_horas', 168), 1), 720);
  const datos = encodeURIComponent(JSON.stringify({
    e: u.email.toLowerCase(), v: u.version_sesion || 0, x: Date.now() + horas * 3600000
  }));
  return datos + '.' + firmar_(datos);
}

function validarSesion_(token) {
  const expirada = new ErrorApp('SESION_EXPIRADA', 'Tu sesión expiró. Ingresa nuevamente.');
  if (typeof token !== 'string' || token.length > 1000) throw expirada;
  const corte = token.lastIndexOf('.');
  if (corte < 1) throw expirada;
  const datos = token.slice(0, corte);
  // Se comparan los HMAC de ambas firmas, para no revelar por tiempo cuánto coincide.
  if (firmar_(token.slice(corte + 1)) !== firmar_(firmar_(datos))) throw expirada;
  const t = JSON.parse(decodeURIComponent(datos));
  if (!(t.x > Date.now())) throw expirada;
  const u = Db.leer('Usuarios').find(function (x) { return x.email.toLowerCase() === t.e; });
  if (!u || !u.activo || (u.version_sesion || 0) !== t.v) throw expirada;
  return sesionDe_(u);
}

function sesionDe_(u) {
  return {
    email: u.email.toLowerCase(), nombre: u.nombre, rol: u.rol, rut: u.rut,
    bodegas: listaBodegas_(u.bodegas_permitidas)
  };
}

/** 'COELEMU, CHILLAN' → lista. '*' = todas. */
function listaBodegas_(texto) {
  return String(texto || '').split(/[,;]+/).map(function (s) { return s.trim().toUpperCase(); }).filter(String);
}

function usuarioSesion_(u) {
  return { email: u.email, nombre: u.nombre, rol: u.rol, rut: u.rut, bodegas_permitidas: listaBodegas_(u.bodegas_permitidas) };
}

function authYo_(sesion) {
  return {
    usuario: { email: sesion.email, nombre: sesion.nombre, rol: sesion.rol, rut: sesion.rut, bodegas_permitidas: sesion.bodegas },
    bodegas: bodegasVisibles_(sesion),
    empresa: { nombre: config_('nombre_empresa'), razon_social: config_('razon_social'), rut: config_('rut_empresa') },
    texto_declaracion: config_('texto_declaracion'),
    firma_obligatoria: config_('firma_obligatoria', 'SI') === 'SI'
  };
}

/** El token no se guarda en el servidor: basta con que el cliente lo olvide. */
function authSalir_() {
  return { ok: true };
}

/* ---------- Permisos ---------- */

function esAdmin_(sesion) {
  return sesion.rol === ROLES.ADMIN;
}

function puedeBodega_(sesion, bodegaId) {
  return esAdmin_(sesion) || sesion.bodegas.indexOf('*') >= 0 || sesion.bodegas.indexOf(bodegaId) >= 0;
}

function exigirBodega_(sesion, bodegaId) {
  if (!puedeBodega_(sesion, bodegaId)) {
    throw new ErrorApp('SIN_PERMISO', 'No tienes permiso para trabajar con la bodega ' + (bodegaId || '(sin indicar)') + '.');
  }
}

/** El SUPERVISOR solo ve a su equipo (y a sí mismo). Los demás roles ven a todos. */
function puedeTrabajador_(sesion, t) {
  if (sesion.rol !== ROLES.SUPERVISOR) return true;
  return !!sesion.rut && !!t && (t.supervisor_rut === sesion.rut || t.rut === sesion.rut);
}

function exigirTrabajadorVisible_(sesion, t) {
  if (!puedeTrabajador_(sesion, t)) throw new ErrorApp('SIN_PERMISO', 'Ese trabajador no pertenece a tu equipo.');
}

function bodegasVisibles_(sesion) {
  return Db.leer('Bodegas').filter(function (b) { return puedeBodega_(sesion, b.id); }).map(function (b) { return publico_(b); });
}
