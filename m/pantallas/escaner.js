/**
 * escaner.js — Cámara a pantalla completa. Queda abierta entre lecturas (modo ráfaga) hasta tocar "Listo".
 *
 * alCodigo(texto) devuelve { mensaje, cerrar } o lanza un error, que se muestra sin cerrar la cámara.
 */
import { h, icono } from '../../shared/js/dom.js';
import { abrirCamara, avisarLectura, prepararSonido } from '../../shared/js/lector.js';
import { abrirCapa } from '../ui.js';

export function escanear({ titulo, alCodigo, alBuscar }) {
  prepararSonido();
  let camara = null, leidos = 0, cerrada = false, encendida = false;

  const video = h('video', { playsinline: true, muted: true, 'aria-label': 'Imagen de la cámara' });
  video.muted = true;
  const guia = h('div', { class: 'escaner-guia' });
  const mensaje = h('p', { class: 'escaner-mensaje', role: 'status', 'aria-live': 'assertive' }, 'Abriendo la cámara…');
  const linterna = h('button', { type: 'button', class: 'boton oscuro', 'aria-pressed': 'false', hidden: true, onclick: async () => {
    encendida = !encendida;
    linterna.setAttribute('aria-pressed', String(encendida));
    await camara.linterna(encendida).catch(() => { linterna.hidden = true; });
  } }, icono('linterna'), 'Linterna');
  const listo = h('button', { type: 'button', class: 'boton principal', onclick: () => cerrar() }, 'Listo');
  const buscar = h('button', { type: 'button', class: 'boton oscuro', hidden: !alBuscar, onclick: () => { cerrar(); alBuscar(); } }, icono('buscar'), 'Buscar a mano');

  const nodo = h('section', { class: 'escaner', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
    video, guia,
    h('header', {}, h('h2', {}, titulo)),
    h('footer', {}, mensaje, h('div', { class: 'escaner-botones' }, linterna, buscar, listo)));

  const leer = async (texto) => {
    try {
      const r = (await alCodigo(texto)) || {};
      if (cerrada) return r;
      avisarLectura(true);
      leidos += 1;
      mensaje.textContent = r.mensaje || 'Leído';
      nodo.dataset.estado = 'bien';
      listo.textContent = `Listo (${leidos})`;
      if (r.cerrar) setTimeout(cerrar, 250);
      return {};
    } catch (e) {
      if (!cerrada) {
        avisarLectura(false);
        mensaje.textContent = e.message;
        nodo.dataset.estado = 'mal';
      }
      return {};
    } finally {
      setTimeout(() => { delete nodo.dataset.estado; }, 700);
    }
  };

  const cerrar = abrirCapa(nodo, {
    alCodigo: leer, // la pistola lectora también funciona con la cámara abierta
    alCerrar: () => { cerrada = true; if (camara) camara.cerrar(); }
  });

  abrirCamara(video, leer).then((c) => {
    if (cerrada) return c.cerrar();
    camara = c;
    linterna.hidden = !c.tieneLinterna;
    mensaje.textContent = 'Apunta al código';
  }).catch((e) => {
    mensaje.textContent = e.message;
    nodo.dataset.estado = 'mal';
  });
}
