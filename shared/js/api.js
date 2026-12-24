/**
 * api.js — Comunicación con el backend y sesión del usuario.
 *
 * Un error "temporal" (sin señal, sistema ocupado) se puede reintentar tal cual.
 * Los demás son una respuesta definitiva del servidor, por ejemplo falta de stock.
 */
import { CONFIG } from '../config.js';

const CLAVE_SESION = 'inv.sesion';
const CLAVE_SIN_CONEXION = 'inv.simular-sin-conexion';
const TIEMPO_MAXIMO = 45000;
const TEMPORALES = ['SIN_CONEXION', 'OCUPADO', 'ERROR_INTERNO', 'RESPUESTA_INVALIDA', 'SIN_CONFIG', 'SESION_EXPIRADA'];

// En este computador (localhost) siempre se usa el simulador: Google solo acepta el ingreso desde GitHub Pages.
export const SIMULADOR = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || !CONFIG.API_URL;

export class ErrorApi extends Error {
  constructor(codigo, mensaje, extra) {
    super(mensaje);
    this.codigo = codigo;
    this.extra = extra || null;
    this.temporal = TEMPORALES.includes(codigo);
  }
}

/* ---------- Sesión ---------- */

export function sesion() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_SESION)) || null;
  } catch {
    return null;
  }
}

export function guardarSesion(s) {
  if (s) localStorage.setItem(CLAVE_SESION, JSON.stringify(s));
  else localStorage.removeItem(CLAVE_SESION);
}

/** Valida la credencial de Google y guarda la sesión. */
export async function ingresar(credencial) {
  const r = await llamar('auth.google', { credencial });
  guardarSesion({ token: r.token, usuario: r.usuario });
  return actualizarSesion();
}

/** Trae de nuevo el perfil, los datos de la empresa y la declaración. */
export async function actualizarSesion() {
  const yo = await llamar('auth.yo'), s = sesion();
  if (s) guardarSesion({ token: s.token, usuario: yo.usuario, empresa: yo.empresa, declaracion: yo.texto_declaracion, firma_obligatoria: yo.firma_obligatoria });
  return sesion();
}

/* ---------- Conexión ---------- */

/** Solo en el simulador: permite probar el modo sin conexión. */
export function simularSinConexion(activo) {
  if (activo === undefined) return SIMULADOR && localStorage.getItem(CLAVE_SIN_CONEXION) === '1';
  localStorage.setItem(CLAVE_SIN_CONEXION, activo ? '1' : '0');
  window.dispatchEvent(new Event(activo ? 'offline' : 'online'));
  return activo;
}

export function hayConexion() {
  return SIMULADOR ? !simularSinConexion() : navigator.onLine;
}

/* ---------- Llamadas ---------- */

async function enviar(cuerpo, espera = TIEMPO_MAXIMO) {
  if (!hayConexion()) throw new ErrorApi('SIN_CONEXION', 'Sin conexión a internet.');
  if (SIMULADOR) return (await import('../../dev/gas-local.js')).llamarLocal(cuerpo);
  if (!CONFIG.API_URL) throw new ErrorApi('SIN_CONFIG', 'Falta la dirección del backend en shared/config.js.');

  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), espera);
  try {
    // text/plain evita la consulta previa CORS, que Apps Script no responde
    const r = await fetch(CONFIG.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: cuerpo, signal: corte.signal
    });
    const texto = await r.text();
    try {
      return JSON.parse(texto);
    } catch {
      throw new ErrorApi('RESPUESTA_INVALIDA', 'Google no respondió bien. Intenta de nuevo en unos segundos.');
    }
  } catch (e) {
    if (e instanceof ErrorApi) throw e;
    throw new ErrorApi('SIN_CONEXION', 'No hay conexión con el servidor.');
  } finally {
    clearTimeout(reloj);
  }
}

/**
 * Solicitudes que fallaron sin saberse si el servidor alcanzó a hacerlas: contenido → id_op. Si se
 * repite la misma, va con el mismo id y el servidor no la registra dos veces.
 */
const inciertas = new Map();
const REINTENTAR = ['SIN_CONEXION', 'RESPUESTA_INVALIDA'];

/**
 * Llama a una acción y devuelve sus datos. Lanza ErrorApi si falla. espera: milisegundos, para tareas largas.
 * Una falla rápida de red o de Google se reintenta una vez sin molestar.
 */
export async function llamar(action, data, espera) {
  const s = sesion(), contenido = JSON.stringify(data || {}), huella = action + contenido;
  const id_op = inciertas.get(huella) || crypto.randomUUID();
  const cuerpo = JSON.stringify({ action, token: s ? s.token : undefined, id_op, data: data || {} });
  const inicio = Date.now();
  let r;
  try {
    r = await enviar(cuerpo, espera).catch(async (e) => {
      if (!REINTENTAR.includes(e.codigo) || !hayConexion() || Date.now() - inicio > 15000) throw e;
      await new Promise((ok) => setTimeout(ok, 1500));
      return enviar(cuerpo, espera);
    });
  } catch (e) {
    inciertas.set(huella, id_op);
    if (inciertas.size > 20) inciertas.delete(inciertas.keys().next().value);
    throw e;
  }
  inciertas.delete(huella);
  if (r.ok) return r.data;
  const e = r.error || {};
  if (e.codigo === 'SESION_EXPIRADA') window.dispatchEvent(new Event('sesion-expirada'));
  throw new ErrorApi(e.codigo || 'RESPUESTA_INVALIDA', e.mensaje || 'Respuesta no válida del servidor.', e.extra);
}
