/** actas.js — Últimas actas: descargar, compartir o anular. */
import { h, icono } from '../../shared/js/dom.js';
import { hayConexion, llamar, sesion } from '../../shared/js/api.js';
import { formatoFechaHora, hoyIso, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app } from '../app.js';
import { aviso, fila, hoja, vacio } from '../ui.js';
import { obtenerPdf } from '../../shared/js/pdf-acta.js';
import { botonesPdf } from '../compartir.js';

const hoyChile = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date(iso)) === hoyIso();

function puedeAnular(a) {
  const u = sesion().usuario;
  if (a.estado === 'ANULADA' || a.tipo === 'FINIQUITO' || (a.tipo === 'TRASPASO' && a.estado_traspaso !== 'EN TRÁNSITO')) return false;
  return u.rol === 'ADMIN' || (u.rol === 'BODEGUERO' && a.usuario === u.email && hoyChile(a.fecha));
}

export function actas() {
  const cuerpo = h('div', { class: 'pila' });
  const lista = h('div', { class: 'lista' }, h('p', { class: 'nota' }, 'Cargando…'));
  cuerpo.append(lista);

  async function cargar() {
    if (!hayConexion()) return lista.replaceChildren(vacio('Sin señal', 'Las actas se pueden ver cuando vuelva la conexión.'));
    try {
      const r = await llamar('acta.listar', { por_pagina: 40, bodega_id: app.puedeRegistrar() ? app.bodega : undefined });
      lista.replaceChildren(...(r.filas.length ? r.filas.map((a) => fila({
        titulo: `N° ${a.n_acta} · ${a.tipo}`,
        detalle: [a.trabajador || (a.bodega_destino && 'Hacia ' + maestros.nombreBodega(a.bodega_destino)), plural(a.lineas, 'producto', 'productos'), formatoFechaHora(a.fecha)].filter(Boolean).join(' · '),
        derecha: a.estado !== 'VIGENTE' ? h('span', { class: 'marca' }, a.estado) : a.estado_traspaso && a.estado_traspaso !== 'RECIBIDO' ? h('span', { class: 'marca' }, a.estado_traspaso) : icono('siguiente'),
        alTocar: () => abrir(a)
      })) : [vacio('Todavía no hay actas', 'Aquí quedan las entregas, devoluciones, traspasos y compras.')]));
    } catch (e) {
      lista.replaceChildren(h('p', { class: 'aviso-error' }, e.message));
    }
  }

  function abrir(a) {
    hoja(`Acta N° ${a.n_acta}`, (cerrar) => {
      const botones = h('div', { class: 'pila' }, h('p', { class: 'nota' }, 'Buscando el PDF…'));
      obtenerPdf(a.n_acta).then((r) => botones.replaceChildren(...botonesPdf(r.acta, r.pdf, true)))
        .catch((e) => botones.replaceChildren(h('p', { class: 'aviso-error' }, e.message)));
      return [h('p', {}, h('strong', {}, a.tipo), h('span', { class: 'detalle' }, [a.trabajador, formatoFechaHora(a.fecha), a.estado].filter(Boolean).join(' · '))), botones,
        puedeAnular(a) && h('button', { type: 'button', class: 'enlace', onclick: () => { cerrar(); anular(a); } }, 'Anular esta acta')];
    });
  }

  function anular(a) {
    hoja(`Anular acta N° ${a.n_acta}`, (cerrar) => {
      const motivo = h('input', { type: 'text', required: true, maxlength: '200', autocomplete: 'off' });
      const boton = h('button', { class: 'boton principal' }, 'Anular acta');
      return h('form', { class: 'pila', onsubmit: async (e) => {
        e.preventDefault();
        boton.disabled = true;
        try {
          await llamar('acta.anular', { n_acta: a.n_acta, motivo: motivo.value });
          cerrar();
          aviso('Acta anulada. El stock y los cargos volvieron a como estaban.', 'bien');
          app.sincronizar();
          cargar();
        } catch (x) {
          aviso(x.message, 'mal');
          boton.disabled = false;
        }
      } }, h('p', {}, 'El acta queda en el historial como anulada y sus movimientos se revierten.'), h('label', { class: 'campo' }, 'Motivo', motivo), boton);
    });
  }

  cargar();
  return { titulo: 'Actas', subtitulo: app.puedeRegistrar() ? maestros.nombreBodega(app.bodega) : '', cuerpo };
}
