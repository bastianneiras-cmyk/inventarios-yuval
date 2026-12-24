/** app.js — Arranque, navegación, sincronización y lectura de códigos del móvil. */
import { guardarSesion, hayConexion, llamar, sesion, SIMULADOR } from '../shared/js/api.js';
import { maestros } from '../shared/js/maestros.js';
import { h, icono } from '../shared/js/dom.js';
import { mostrarIngreso } from '../shared/js/ingreso.js';
import { avisarLectura, escucharPistola } from '../shared/js/lector.js';
import { cola } from './cola.js';
import { aviso, capaActual, cerrarCapaActual, confirmar, ocultarAviso } from './ui.js';
import { cargarBorrador } from './borrador.js';

import { inicio } from './pantallas/inicio.js';
import { trabajador } from './pantallas/trabajador.js';
import { productos } from './pantallas/productos.js';
import { cargos } from './pantallas/cargos.js';
import { encabezado } from './pantallas/encabezado.js';
import { revisar } from './pantallas/revisar.js';
import { resultado } from './pantallas/resultado.js';
import { recibir, recibirGuia } from './pantallas/recibir.js';
import { consulta, fichaProducto, fichaSerie, fichaTrabajador } from './pantallas/consulta.js';
import { pendientes } from './pantallas/pendientes.js';
import { actas } from './pantallas/actas.js';

const PANTALLAS = {
  inicio, trabajador, productos, cargos, encabezado, revisar, resultado, recibir, recibirGuia,
  consulta, fichaProducto, fichaSerie, fichaTrabajador, pendientes, actas
};

const raiz = document.getElementById('app');
let pila = [];
let vista = null;

/* ---------- Navegación ---------- */

export const app = {
  ir(nombre, params) {
    if (pila.length) pila[pila.length - 1].desplazado = raiz.querySelector('main')?.scrollTop || 0;
    pila.push({ nombre, params: params || {} });
    history.pushState(null, '');
    pintar();
  },
  volver() {
    if (pila.length > 1) pila.pop();
    pintar(true);
  },
  /** Vuelve al inicio y, si se indica, abre una pantalla encima (el formulario ya usado queda atrás). */
  inicio(nombre, params) {
    pila = [{ nombre: 'inicio', params: {} }];
    if (nombre) pila.push({ nombre, params: params || {} });
    pintar();
  },
  repintar: () => pintar(true),
  puedeRegistrar: () => ['ADMIN', 'BODEGUERO'].includes(sesion()?.usuario.rol),

  get bodega() {
    const permitidas = this.bodegasPermitidas();
    const guardada = localStorage.getItem('inv.bodega');
    return (permitidas.find((b) => b.id === guardada) || permitidas[0] || { id: '' }).id;
  },
  bodegasPermitidas: () => maestros.bodegas.filter((b) => b.permitida && b.activa),
  cambiarBodega(id) {
    localStorage.setItem('inv.bodega', id);
    sincronizar();
    pintar(true);
  },
  sincronizar: (completo) => sincronizar(completo),
  salir
};

// Botón Atrás del teléfono: primero cierra lo que esté encima
window.addEventListener('popstate', () => {
  if (cerrarCapaActual()) history.pushState(null, '');
  else if (pila.length > 1) app.volver();
});

function pintar(conservar) {
  if (!conservar) ocultarAviso();
  const actual = pila[pila.length - 1];
  vista = PANTALLAS[actual.nombre](actual.params);
  const main = h('main', { tabindex: '-1' }, vista.cuerpo);
  raiz.replaceChildren(cabecera(vista), main, vista.pie ? h('footer', { class: 'pie' }, vista.pie) : '');
  if (conservar && actual.desplazado) main.scrollTop = actual.desplazado;
  if (vista.alMostrar) vista.alMostrar();
}

function cabecera(v) {
  const enInicio = pila.length === 1;
  return h('header', { class: 'cabecera' },
    enInicio ? h('img', { class: 'logo', src: '../shared/img/logo-yuval.png', alt: 'Yuval SpA', width: '88', height: '36' })
      : h('button', { type: 'button', class: 'redondo', 'aria-label': 'Volver', onclick: () => app.volver() }, icono('volver')),
    h('div', { class: 'cabecera-texto' }, !enInicio && h('h1', {}, v.titulo), v.subtitulo && h('p', {}, v.subtitulo)),
    h('div', { id: 'senal' }, senal()));
}

/** Estado de la conexión y de lo que falta enviar. Tocarlo abre Pendientes. */
function senal() {
  if (!app.puedeRegistrar()) return hayConexion() ? '' : h('span', { class: 'senal sin' }, icono('sinSenal'), 'Sin señal');
  const n = cola.porEnviar, c = cola.conflictos;
  if (hayConexion() && !n && !c) return '';
  const texto = c ? `${c} por revisar` : n ? `${n} por enviar` : 'Sin señal';
  return h('button', { type: 'button', class: 'senal ' + (c ? 'mal' : 'sin'), onclick: () => { if (vista.nombre !== 'pendientes') app.ir('pendientes'); } },
    icono(c ? 'alerta' : hayConexion() ? 'nube' : 'sinSenal'), texto);
}

/** Actualiza lo que depende de los datos sin perder lo que se está escribiendo. */
function refrescar() {
  const s = document.getElementById('senal');
  if (s) s.replaceChildren(senal());
  if (vista && vista.alDatos) vista.alDatos();
}

/* ---------- Sincronización ---------- */

let sincronizando = null, otraVez = false;

function sincronizar(completo) {
  if (!hayConexion() || !sesion()) return Promise.resolve(false);
  // Si algo cambió mientras se sincronizaba, se repite: la respuesta en camino puede ser anterior
  if (sincronizando) otraVez = true;
  sincronizando = sincronizando || (async () => {
    try {
      await maestros.sincronizar(completo);
      if (app.puedeRegistrar() && app.bodega) await Promise.all([maestros.sincronizarSaldos(app.bodega), maestros.sincronizarTraspasos()]);
      return true;
    } catch (e) {
      if (!e.temporal) aviso(e.message, 'mal');
      return false;
    } finally {
      sincronizando = null;
      refrescar();
      if (otraVez) { otraVez = false; sincronizar(); }
    }
  })();
  return sincronizando;
}

window.addEventListener('cola', refrescar);
window.addEventListener('cola-enviada', () => sincronizar());
window.addEventListener('offline', refrescar);
window.addEventListener('online', () => { refrescar(); cola.enviar().then(() => sincronizar()); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !sesion()) return;
  if (cola.porEnviar) cola.enviar();
  if (Date.now() - new Date(maestros.sincronizadoEn || 0) > 120000) sincronizar();
});
setInterval(() => { if (cola.porEnviar && !document.hidden) cola.enviar(); }, 45000);

/* ---------- Códigos ---------- */

/** Busca un código en la copia local y, si no está, pregunta al servidor. */
export async function interpretar(texto) {
  let r = maestros.resolver(texto);
  if (!r && hayConexion()) {
    try {
      await llamar('qr.resolver', { codigo: texto });
      await maestros.sincronizar();
      r = maestros.resolver(texto);
    } catch (e) {
      if (!['CODIGO_DESCONOCIDO', 'SIN_CONEXION'].includes(e.codigo)) throw e;
    }
  }
  if (!r) throw new Error(`El código "${texto.slice(0, 40)}" no existe. Búscalo a mano.`);
  return r;
}

escucharPistola(async (texto) => {
  const destino = capaActual() || vista;
  if (!destino || !destino.alCodigo) return;
  try {
    const r = await destino.alCodigo(texto);
    avisarLectura(true);
    if (r && r.mensaje) aviso(r.mensaje, 'bien');
  } catch (e) {
    avisarLectura(false);
    aviso(e.message, 'mal');
  }
});

/* ---------- Sesión y arranque ---------- */

async function salir() {
  const n = cola.lista.length;
  if (n && !await confirmar('Cerrar sesión', `Quedan ${n} registros sin enviar. Se guardan en este teléfono y se envían cuando vuelvas a ingresar con tu cuenta.`, 'Cerrar sesión')) return;
  guardarSesion(null);
  await maestros.olvidar(); // los datos personales no quedan en el teléfono
  mostrarLogin();
}

function mostrarLogin(mensaje) {
  while (cerrarCapaActual());
  pila = [];
  vista = null;
  const zona = h('div', { class: 'pila' });
  raiz.replaceChildren(h('main', { class: 'login' },
    h('img', { src: '../shared/img/logo-yuval.png', alt: 'Yuval SpA', width: '220', height: '90' }),
    h('h1', {}, 'Inventarios'), h('p', { class: 'nota' }, mensaje || 'Ingresa con tu cuenta de Google autorizada.'), zona));
  mostrarIngreso(zona, entrar);
}

async function entrar() {
  app.inicio();
  await cola.enviar();
  await sincronizar(true);
}

window.addEventListener('sesion-expirada', () => {
  if (!sesion()) return;
  guardarSesion(null);
  mostrarLogin('Tu sesión expiró. Ingresa otra vez para continuar; lo registrado en este teléfono no se pierde.');
});

async function arrancar() {
  await maestros.cargar();
  await cola.cargar();
  await cargarBorrador();
  history.replaceState(null, '');
  if (!sesion()) return mostrarLogin();
  app.inicio();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  await cola.enviar();
  await sincronizar();
}

arrancar().catch((e) => {
  console.error(e);
  raiz.replaceChildren(h('main', { class: 'login' }, h('p', { class: 'aviso-error' }, 'La aplicación no pudo abrirse: ' + e.message),
    h('button', { type: 'button', class: 'boton', onclick: () => location.reload() }, 'Intentar de nuevo')));
});

if ('serviceWorker' in navigator && (!SIMULADOR || new URLSearchParams(location.search).has('sw'))) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin conexión:', e.message));
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data === 'version-nueva') aviso('Hay una versión nueva. Se usará la próxima vez que abras la aplicación.');
  });
}
