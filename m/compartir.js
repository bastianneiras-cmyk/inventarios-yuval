/** compartir.js — Compartir, abrir o enviar por correo el PDF de un acta. */
import { descargar, h, icono } from '../shared/js/dom.js';
import { llamar } from '../shared/js/api.js';
import { nombreArchivo } from '../shared/js/pdf-acta.js';
import { maestros } from '../shared/js/maestros.js';
import { aviso, hoja } from './ui.js';

/** Abre el menú de compartir del teléfono (WhatsApp, correo). Si no existe, descarga el archivo. */
export async function compartirPdf(acta, pdf) {
  const archivo = new File([pdf], nombreArchivo(acta), { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: `Acta N° ${acta.n_acta}` });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // la persona cerró el menú
    }
  }
  descargar(pdf, archivo.name);
  aviso('PDF descargado', 'bien');
}

export function pedirCorreo(acta) {
  const t = acta.rut_trabajador ? maestros.trabajador(acta.rut_trabajador) : null;
  hoja(`Enviar acta N° ${acta.n_acta}`, (cerrar) => {
    const para = h('input', { type: 'email', required: true, value: t ? t.email : '', autocapitalize: 'none', autocorrect: 'off', enterkeyhint: 'send' });
    const boton = h('button', { class: 'boton principal' }, 'Enviar correo');
    return h('form', { class: 'pila', onsubmit: async (e) => {
      e.preventDefault();
      boton.disabled = true;
      try {
        const r = await llamar('acta.enviarCorreo', { n_acta: acta.n_acta, para: para.value });
        cerrar();
        aviso('Enviada a ' + r.para, 'bien');
      } catch (x) {
        aviso(x.message, 'mal');
        boton.disabled = false;
      }
    } }, h('label', { class: 'campo' }, 'Correo', para), boton);
  });
}

/** Botones para un PDF ya disponible. */
export function botonesPdf(acta, pdf, subido) {
  return [
    h('button', { type: 'button', class: 'boton principal', onclick: () => compartirPdf(acta, pdf) }, icono('compartir'), 'Compartir PDF'),
    h('div', { class: 'par' },
      h('button', { type: 'button', class: 'boton', onclick: () => { descargar(pdf, nombreArchivo(acta)); } }, icono('descargar'), 'Descargar'),
      h('button', { type: 'button', class: 'boton', disabled: !subido, onclick: () => pedirCorreo(acta) }, icono('correo'), 'Correo'))
  ];
}
