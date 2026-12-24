/** app.js — Arranque, ingreso, menú y lector de códigos de la versión de escritorio. */
import { actualizarSesion, guardarSesion, sesion } from '../shared/js/api.js';
import { h, icono } from '../shared/js/dom.js';
import { mostrarIngreso } from '../shared/js/ingreso.js';
import { abrirCamara, avisarLectura, escucharPistola, prepararSonido } from '../shared/js/lector.js';
import { maestros } from '../shared/js/maestros.js';
import { aviso, hayVentana, ir, misBodegas, ventana } from './comun.js';
import { actas } from './modulos/actas.js';
import { alertas } from './modulos/alertas.js';
import { cargos } from './modulos/cargos.js';
import { configuracion } from './modulos/configuracion.js';
import { equipos } from './modulos/equipos.js';
import { etiquetas } from './modulos/etiquetas.js';
import { finiquito } from './modulos/finiquito.js';
import { inicio } from './modulos/inicio.js';
import { modMaestros } from './modulos/maestros.js';
import { movimientos } from './modulos/movimientos.js';
import { reportes } from './modulos/reportes.js';
import { stock } from './modulos/stock.js';
import { trazabilidad } from './modulos/trazabilidad.js';

const TODOS = ['ADMIN', 'BODEGUERO', 'SUPERVISOR', 'CONSULTA'];

/**
 * Para agregar un módulo: súmalo aquí. roles: quién lo ve. crear(parametro) devuelve un nodo.
 * El nodo puede llevar alVolver() (se conserva con sus filtros y se actualiza al regresar) y
 * alLeer(r) (recibe los códigos escaneados mientras está abierto).
 */
const MODULOS = {
  inicio: { nombre: 'Inicio', icono: 'inicio', roles: TODOS, crear: inicio },
  alertas: { nombre: 'Alertas', icono: 'alerta', roles: TODOS, crear: alertas },
  stock: { nombre: 'Stock', icono: 'bodega', roles: TODOS, si: () => misBodegas().length > 0, crear: stock },
  movimientos: { nombre: 'Movimientos', icono: 'libro', roles: TODOS, crear: movimientos },
  actas: { nombre: 'Actas', icono: 'acta', roles: TODOS, crear: actas },
  cargos: { nombre: 'Cargos', icono: 'persona', roles: TODOS, crear: cargos },
  equipos: { nombre: 'Equipos', icono: 'equipo', roles: ['ADMIN', 'SUPERVISOR'], crear: equipos },
  trazabilidad: { nombre: 'Trazabilidad', icono: 'ruta', roles: TODOS, crear: trazabilidad },
  finiquito: { nombre: 'Finiquito', icono: 'finiquito', roles: ['ADMIN'], crear: finiquito },
  reportes: { nombre: 'Reportes', icono: 'reporte', roles: ['ADMIN', 'CONSULTA'], crear: reportes },
  maestros: { nombre: 'Maestros', icono: 'maestros', roles: TODOS, crear: modMaestros },
  etiquetas: { nombre: 'Etiquetas', icono: 'etiqueta', roles: ['ADMIN', 'BODEGUERO'], crear: etiquetas },
  configuracion: { nombre: 'Configuración', icono: 'ajustes', roles: ['ADMIN'], crear: configuracion }
};

const raiz = document.getElementById('app');
const conservados = new Map();
let zona = null, menu = null, contenido = null;

function mostrarLogin(mensaje) {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  conservados.clear();
  zona = null;
  const caja = h('div', { class: 'pila' });
  raiz.className = 'ingreso';
  raiz.replaceChildren(h('main', { class: 'login' },
    h('img', { src: '../shared/img/logo-yuval.png', alt: 'Yuval SpA', width: '220', height: '90' }),
    h('h1', {}, 'Inventarios'), h('p', { class: 'nota' }, mensaje || 'Ingresa con tu cuenta de Google autorizada.'), caja));
  mostrarIngreso(caja, () => entrar(true));
}

async function salir() {
  guardarSesion(null);
  await maestros.olvidar();
  mostrarLogin();
}

const visibles = () => Object.entries(MODULOS).filter(([, m]) => m.roles.includes(sesion().usuario.rol) && (!m.si || m.si()));

function armar() {
  const u = sesion().usuario;
  menu = h('ul', {}, visibles().map(([k, x]) => h('li', {}, h('a', { href: '#' + k, 'data-modulo': k }, icono(x.icono), x.nombre))));
  zona = h('main', {});
  raiz.className = 'escritorio';
  raiz.replaceChildren(
    h('nav', { class: 'menu', 'aria-label': 'Módulos' },
      h('img', { src: '../shared/img/logo-yuval.png', alt: 'Yuval SpA', width: '132', height: '54' }),
      h('button', { type: 'button', class: 'boton escanear', onclick: escanear }, icono('escanear'), 'Escanear'), menu,
      h('div', { class: 'cuenta' }, h('strong', {}, u.nombre), h('span', {}, u.rol), h('a', { href: '../m/' }, 'Abrir versión móvil'), h('button', { type: 'button', class: 'enlace', onclick: salir }, 'Cerrar sesión'))),
    zona);
}

function navegar(mover) {
  if (!zona) return;
  const [pedido, ...resto] = location.hash.slice(1).split('/');
  let parametro = '';
  try { parametro = decodeURIComponent(resto.join('/')); } catch { /* dirección mal escrita: se abre el módulo sin parámetro */ }
  const lista = visibles(), [id, m] = lista.find(([k]) => k === pedido) || lista[0];
  menu.querySelectorAll('a').forEach((a) => { if (a.dataset.modulo === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = `${m.nombre} · Inventarios Yuval SpA`;

  contenido = parametro ? null : conservados.get(id);
  if (contenido) contenido.alVolver();
  else {
    contenido = m.crear(parametro);
    if (!parametro && contenido.alVolver) conservados.set(id, contenido);
  }
  const titulo = h('h1', { tabindex: '-1' }, m.nombre);
  zona.replaceChildren(titulo, contenido);
  if (mover) { window.scrollTo(0, 0); titulo.focus({ preventScroll: true }); }
}

/** Con datos guardados de antes, abre al instante y se pone al día por detrás. */
async function entrarConCopia() {
  const perfil = () => JSON.stringify([sesion()?.usuario, visibles().map(([k]) => k)]);
  const antes = perfil();
  let intacta = true;
  const tocar = () => { intacta = false; };
  ['pointerdown', 'keydown', 'hashchange'].forEach((t) => window.addEventListener(t, tocar, { once: true }));
  armar();
  navegar();
  try {
    const [cambio] = await Promise.all([maestros.sincronizar(), actualizarSesion()]);
    if (!sesion() || !zona) return;
    if (perfil() !== antes) { conservados.clear(); armar(); navegar(); } // cambiaron sus permisos
    else if (cambio && intacta) { conservados.clear(); navegar(); }
    else if (cambio && contenido.alVolver) contenido.alVolver();
  } catch (e) {
    if (sesion()) aviso('No se pudieron actualizar los datos: ' + e.message, 'mal');
  }
}

async function entrar(completo) {
  if (!completo && maestros.listo) return entrarConCopia();
  raiz.className = 'ingreso';
  raiz.replaceChildren(h('main', { class: 'login' }, h('p', { class: 'nota' }, 'Cargando datos…')));
  try {
    await Promise.all([maestros.sincronizar(completo), completo ? null : actualizarSesion()]);
  } catch (e) {
    if (!sesion()) return;
    raiz.replaceChildren(h('main', { class: 'login' }, h('p', { class: 'aviso-error' }, e.message),
      h('button', { type: 'button', class: 'boton', onclick: () => entrar(completo) }, 'Intentar de nuevo')));
    return;
  }
  armar();
  navegar();
}

/* ---------- Lector de códigos ---------- */

/** Devuelve el aviso de error, o '' si se pudo usar el código. */
function usarCodigo(texto) {
  const r = maestros.resolver(texto);
  if (!r) return `No se reconoce el código ${texto.slice(0, 40)}.`;
  if (contenido && contenido.alLeer) return contenido.alLeer(r) || '';
  if (r.tipo === 'BODEGA') return `Es la etiqueta de la bodega ${r.item.nombre}.`;
  ir(r.tipo === 'TRABAJADOR' ? 'cargos' : 'trazabilidad', r.item.qr_id);
  return '';
}

function escanear() {
  prepararSonido();
  let camara = null, cerrada = false;
  ventana('Escanear', (cerrar) => {
    const video = h('video', { class: 'camara', playsinline: true, 'aria-label': 'Imagen de la cámara' });
    video.muted = true;
    const mensaje = h('p', { role: 'status' }, 'Abriendo la cámara…');
    abrirCamara(video, async (texto) => {
      const mal = usarCodigo(texto);
      avisarLectura(!mal);
      if (mal) mensaje.textContent = mal; else cerrar();
    }).then((c) => {
      if (cerrada) return c.cerrar();
      camara = c;
      mensaje.textContent = 'Pon el código frente a la cámara.';
    }).catch((e) => { mensaje.textContent = e.message; });
    return [video, mensaje, h('p', { class: 'nota' }, 'Con una pistola lectora no necesitas abrir esta ventana: lee el código en cualquier pantalla.')];
  }, { alCerrar: () => { cerrada = true; if (camara) camara.cerrar(); } });
}

escucharPistola((texto) => {
  if (!zona) return;
  if (hayVentana() && !document.querySelector('.camara')) return aviso('Cierra la ventana abierta antes de leer un código.', 'mal');
  const mal = usarCodigo(texto);
  if (mal) aviso(mal, 'mal');
  else document.querySelectorAll('dialog[open]').forEach((d) => d.close());
});

window.addEventListener('hashchange', () => {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  if (sesion()) navegar(true);
});
window.addEventListener('sesion-expirada', () => {
  if (!sesion()) return;
  guardarSesion(null);
  mostrarLogin('Tu sesión expiró. Ingresa otra vez.');
});

await maestros.cargar();
if (sesion()) entrar(); else mostrarLogin();
