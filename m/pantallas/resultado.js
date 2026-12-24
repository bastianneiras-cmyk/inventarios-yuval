/** resultado.js — Qué pasó con lo recién confirmado: registrado, guardado sin señal o rechazado. */
import { h, icono } from '../../shared/js/dom.js';
import { hayConexion } from '../../shared/js/api.js';
import { plural } from '../../shared/js/formato.js';
import { app } from '../app.js';
import { cola } from '../cola.js';
import { botonesPdf } from '../compartir.js';
import { accionesConflicto } from './pendientes.js';
import { comenzar } from './inicio.js';

export function resultado({ id, resumen }) {
  const cuerpo = h('div', { class: 'pila resultado', 'aria-live': 'polite' });
  const detalle = h('p', { class: 'nota' }, [resumen.titulo, resumen.quien, plural(resumen.lineas, 'producto', 'productos')].filter(Boolean).join(' · '));
  const cabeza = (clase, ico, titulo) => h('div', { class: 'resultado-titulo ' + clase }, icono(ico), h('h2', {}, titulo));

  function pintar() {
    const op = cola.ver(id), r = cola.resultado(id);
    if (op && op.estado === 'conflicto') {
      return cuerpo.replaceChildren(cabeza('mal', 'alerta', 'No se pudo registrar'), detalle, h('p', { class: 'aviso-error' }, op.error), ...accionesConflicto(op));
    }
    if (r) {
      const parcial = resumen.tipo === 'RECEPCION' && r.acta.estado_traspaso === 'PARCIAL';
      return cuerpo.replaceChildren(
        cabeza('bien', 'listo', resumen.tipo === 'RECEPCION' ? `Guía N° ${r.acta.n_acta} recibida` : `Acta N° ${r.acta.n_acta}`), detalle,
        parcial ? h('p', { class: 'aviso' }, 'Quedan unidades en tránsito. Si no llegan, el administrador debe resolverlas.') : '',
        ...(resumen.tipo === 'RECEPCION' ? [] : r.pdf ? botonesPdf(r.acta, r.pdf, r.subido) : [h('p', { class: 'nota' }, 'Preparando el PDF…')]),
        resumen.tipo !== 'RECEPCION' && r.pdf && !r.subido ? h('p', { class: 'nota' }, op && op.error ? 'El PDF se guardará en Drive al volver la señal.' : 'Guardando el PDF en Drive…') : '');
    }
    if (!hayConexion() || (op && op.error)) {
      return cuerpo.replaceChildren(cabeza('espera', 'nube', 'Guardado en este teléfono'), detalle,
        h('p', { class: 'aviso' }, 'Se enviará solo al volver la señal. Ahí recibe su N° de acta y su PDF. No borres la aplicación ni sus datos antes de eso.'));
    }
    cuerpo.replaceChildren(h('div', { class: 'girando', 'aria-hidden': 'true' }), h('h2', {}, 'Registrando…'), detalle);
  }
  pintar();
  return {
    titulo: resumen.titulo, cuerpo, alDatos: pintar,
    pie: h('div', { class: 'par' }, h('button', { type: 'button', class: 'boton grande', onclick: () => app.inicio() }, 'Ir al inicio'),
      resumen.tipo === 'ENTREGA' && h('button', { type: 'button', class: 'boton grande', onclick: () => comenzar('ENTREGA') }, 'Otra entrega'))
  };
}
