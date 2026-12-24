/** pendientes.js — Lo que falta enviar y lo que el servidor rechazó. */
import { h, icono } from '../../shared/js/dom.js';
import { hayConexion, SIMULADOR, simularSinConexion } from '../../shared/js/api.js';
import { formatoFechaHora, plural } from '../../shared/js/formato.js';
import { app } from '../app.js';
import { cola } from '../cola.js';
import { aviso, confirmar, vacio } from '../ui.js';
import { borradorDesde } from '../borrador.js';

async function eliminar(op) {
  const si = await confirmar('Eliminar este registro', op.resumen.tipo === 'RECEPCION' ? 'La guía seguirá en tránsito.'
    : 'No quedará acta ni movimiento de stock. Hazlo solo si los productos no se movieron.', 'Eliminar', 'Conservar');
  if (!si) return;
  await cola.eliminar(op.id);
  app.inicio();
  aviso('Registro eliminado');
}

/** Botones para algo que el servidor rechazó. */
export function accionesConflicto(op) {
  return [
    op.action !== 'traspaso.recibir' && h('button', { type: 'button', class: 'boton principal', onclick: async () => {
      const b = borradorDesde(op);
      await cola.eliminar(op.id);
      app.inicio(b.tipo === 'DEVOLUCIÓN' ? 'cargos' : 'productos');
    } }, b2(op)),
    h('button', { type: 'button', class: 'boton', onclick: () => cola.reintentar(op.id) }, icono('sincronizar'), 'Reintentar igual'),
    h('button', { type: 'button', class: 'enlace', onclick: () => eliminar(op) }, 'Eliminar')
  ].filter(Boolean);
}
const b2 = (op) => (op.data.firma ? 'Corregir y volver a firmar' : 'Corregir');

export function pendientes() {
  const cuerpo = h('div', { class: 'pila' });

  function tarjeta(op) {
    const mal = op.estado === 'conflicto';
    return h('article', { class: 'tarjeta' + (mal ? ' mal' : '') },
      h('strong', {}, op.resumen.titulo + (op.acta ? ` · Acta N° ${op.acta.n_acta}` : '')),
      h('p', { class: 'detalle' }, [op.resumen.quien, plural(op.resumen.lineas, 'producto', 'productos'), formatoFechaHora(op.creado)].filter(Boolean).join(' · ')),
      mal ? h('p', { class: 'aviso-error' }, op.error) : h('p', { class: 'nota' }, op.estado === 'pdf' ? 'Registrada. Falta guardar el PDF.' : 'Por enviar' + (op.error ? ': ' + op.error : '')),
      ...(mal ? accionesConflicto(op) : cola.sePuedeEliminar(op) ? [h('button', { type: 'button', class: 'enlace', onclick: () => eliminar(op) }, 'Eliminar')] : []));
  }

  function pintar() {
    const l = cola.lista;
    cuerpo.replaceChildren(...[
      !hayConexion() && h('p', { class: 'aviso' }, 'Sin señal. Puedes seguir registrando: todo queda guardado en este teléfono.'),
      ...(l.length ? l.map(tarjeta) : [vacio('Todo enviado', 'No hay registros pendientes en este teléfono.')]),
      cola.deOtros > 0 && h('p', { class: 'nota' }, `Hay ${plural(cola.deOtros, 'registro', 'registros')} de otra cuenta. Se envían cuando esa persona ingrese en este teléfono.`),
      SIMULADOR && h('button', { type: 'button', class: 'boton', onclick: () => { simularSinConexion(!simularSinConexion()); app.repintar(); } },
        icono('sinSenal'), simularSinConexion() ? 'Simulador: recuperar la señal' : 'Simulador: cortar la señal')
    ].filter(Boolean));
  }
  pintar();
  return {
    nombre: 'pendientes', titulo: 'Pendientes', cuerpo, alDatos: pintar,
    pie: h('button', { type: 'button', class: 'boton principal grande', onclick: async () => {
      if (!hayConexion()) return aviso('Todavía no hay señal.', 'mal');
      await cola.enviar();
      if (!cola.lista.length) aviso('Todo enviado', 'bien');
    } }, icono('sincronizar'), 'Enviar ahora')
  };
}
