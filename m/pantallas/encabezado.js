/** encabezado.js — Datos previos de un traspaso (destino, transporte, guía) o de una compra (documento). */
import { h, icono } from '../../shared/js/dom.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { aviso } from '../ui.js';
import { borrador, guardarBorrador, TIPOS } from '../borrador.js';

export function encabezado() {
  const b = borrador();
  const esTraspaso = b.tipo === 'TRASPASO';
  const campo = (rotulo, clave, extra) => h('label', { class: 'campo' }, rotulo, h('input', Object.assign({
    type: 'text', value: b[clave], autocapitalize: 'characters', autocorrect: 'off', enterkeyhint: 'next',
    oninput: (e) => { b[clave] = e.target.value; guardarBorrador(); }
  }, extra)));

  const destinos = h('div', { class: 'opciones destinos', role: 'group', 'aria-label': 'Bodega de destino' });
  const pintarDestinos = () => destinos.replaceChildren(...maestros.bodegas.filter((x) => x.activa && x.id !== b.bodega_id).map((x) => h('button', {
    type: 'button', class: 'opcion', 'aria-pressed': String(x.id === b.bodega_destino),
    onclick: () => { b.bodega_destino = x.id; guardarBorrador(); pintarDestinos(); }
  }, x.nombre)));
  pintarDestinos();

  function seguir() {
    if (esTraspaso && !b.bodega_destino) return aviso('Elige la bodega de destino.', 'mal');
    if (esTraspaso && !b.transportista.trim()) return aviso('Indica quién transporta.', 'mal');
    app.ir('productos');
  }

  async function alCodigo(texto) {
    const { tipo, item } = await interpretar(texto);
    if (!esTraspaso || tipo !== 'BODEGA') throw new Error('Completa estos datos antes de escanear productos.');
    if (item.id === b.bodega_id) throw new Error('El destino debe ser distinto del origen.');
    b.bodega_destino = item.id;
    guardarBorrador();
    pintarDestinos();
    return { mensaje: 'Destino: ' + item.nombre };
  }

  return {
    titulo: TIPOS[b.tipo].nombre, subtitulo: (esTraspaso ? 'Desde ' : 'Ingresa a ') + maestros.nombreBodega(b.bodega_id),
    cuerpo: h('div', { class: 'pila' }, esTraspaso
      ? [h('p', { class: 'rotulo' }, '¿A qué bodega?'), destinos, campo('¿Quién transporta?', 'transportista', { autocomplete: 'off' }), campo('N° de guía (opcional)', 'n_guia', { autocomplete: 'off' })]
      : [campo('Documento: factura, guía u OC', 'doc_respaldo', { placeholder: 'FAC 12345', autocomplete: 'off' }),
        h('p', { class: 'nota' }, 'El valor que ingreses por producto queda como su último precio de compra.')]),
    pie: h('button', { type: 'button', class: 'boton principal grande', onclick: seguir }, 'Agregar productos', icono('siguiente')),
    alCodigo
  };
}
