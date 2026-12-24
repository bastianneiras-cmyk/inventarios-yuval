/** firma.js — Firma con el dedo o el mouse. Guarda los trazos en proporción al ancho, así sobrevive a girar el teléfono. */
import { h, icono } from './dom.js';

const LARGO_MINIMO = 0.25; // en anchos del recuadro: evita aceptar un toque accidental

export function crearFirma(alCambiar) {
  let trazos = [], actual = null, ancho = 0;
  const canvas = h('canvas', { class: 'firma-lienzo', role: 'img', 'aria-label': 'Recuadro para firmar con el dedo' });
  const guia = h('span', { class: 'firma-guia', 'aria-hidden': 'true' }, 'Firma aquí');
  const borrar = h('button', { type: 'button', class: 'enlace', hidden: true, onclick: () => { trazos = []; pintar(); cambio(); } }, icono('borrar'), 'Borrar firma');
  const nodo = h('div', { class: 'firma' }, h('div', { class: 'firma-marco' }, canvas, guia), borrar);

  function trazar(ctx, escala, dx = 0, dy = 0) {
    ctx.lineWidth = Math.max(1.5, 0.0075 * escala);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = '#111';
    trazos.forEach((t) => {
      const p = t.map(([x, y]) => [(x - dx) * escala, (y - dy) * escala]);
      ctx.beginPath();
      if (p.length === 1) {
        ctx.arc(p[0][0], p[0][1], ctx.lineWidth / 2, 0, 7);
        ctx.fill();
        return;
      }
      ctx.moveTo(...p[0]);
      for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(...p[i], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
      ctx.lineTo(...p[p.length - 1]);
      ctx.stroke();
    });
  }

  function pintar() {
    const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (!r.width) return;
    ancho = r.width;
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    trazar(ctx, ancho);
  }

  const largo = () => trazos.reduce((s, t) => s + t.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - t[i - 1][0], p[1] - t[i - 1][1]) : 0), 0), 0);
  function cambio() {
    guia.hidden = trazos.length > 0;
    borrar.hidden = !trazos.length;
    alCambiar();
  }

  const punto = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (actual) return; // un solo dedo
    try { canvas.setPointerCapture(e.pointerId); } catch { /* el puntero ya terminó */ }
    actual = { id: e.pointerId, trazo: [punto(e)] };
    trazos.push(actual.trazo);
    guia.hidden = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!actual || e.pointerId !== actual.id) return;
    const varios = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    (varios.length ? varios : [e]).forEach((x) => actual.trazo.push(punto(x)));
    pintar();
  });
  const soltar = (e) => {
    if (!actual || e.pointerId !== actual.id) return;
    actual = null;
    pintar();
    cambio();
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  new ResizeObserver(pintar).observe(canvas);

  return {
    nodo,
    firmada: () => largo() >= LARGO_MINIMO,
    /** PNG recortado a la firma, de tamaño contenido. */
    exportar() {
      const xs = trazos.flat().map((p) => p[0]), ys = trazos.flat().map((p) => p[1]), m = 0.02;
      const x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m;
      const an = Math.max(...xs) + m - x0, al = Math.max(...ys) + m - y0;
      const escala = Math.min(900, 700 / an, 400 / al);
      const c = h('canvas');
      c.width = Math.ceil(an * escala);
      c.height = Math.ceil(al * escala);
      trazar(c.getContext('2d'), escala, x0, y0);
      return c.toDataURL('image/png');
    }
  };
}
