/** revisar.js — Resumen, firma y foto en una sola pantalla. Confirmar registra la operación. */
import { h, icono, reducirFoto } from '../../shared/js/dom.js';
import { sesion } from '../../shared/js/api.js';
import { formatoFecha, formatoRut, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app } from '../app.js';
import { aviso } from '../ui.js';
import { cola } from '../cola.js';
import { borrador, descartarBorrador, guardarBorrador, TIPOS } from '../borrador.js';
import { crearFirma } from '../../shared/js/firma.js';

/** Datos que se envían al servidor. */
function armar(b, firma) {
  const lineas = b.lineas.map((l) => Object.fromEntries(Object.entries(l).filter(([, v]) => v !== '' && v !== undefined)));
  const comun = { id_cliente: b.id_cliente, comentario: b.comentario.trim(), foto: b.foto || undefined, lineas };
  if (b.tipo === 'TRASPASO') {
    return ['traspaso.despachar', { ...comun, bodega_origen: b.bodega_id, bodega_destino: b.bodega_destino, transportista: b.transportista, n_guia: b.n_guia }];
  }
  return ['acta.registrar', {
    ...comun, tipo: b.tipo, bodega_id: b.bodega_id, rut_trabajador: b.rut || undefined, doc_respaldo: b.doc_respaldo || undefined,
    firma, n_formulario_papel: b.en_papel ? b.n_formulario_papel.trim() : undefined
  }];
}

export function revisar() {
  const b = borrador();
  const tipo = TIPOS[b.tipo];
  const t = b.rut ? maestros.trabajador(b.rut) : null;
  const firma = t ? crearFirma(estado) : null;
  const unidades = b.lineas.reduce((n, l) => n + l.cantidad, 0);
  const confirmar = h('button', { type: 'button', class: 'boton principal grande', onclick: registrar }, `Confirmar ${tipo.nombre.toLowerCase()}`);

  /** Qué falta para confirmar, o ''. */
  function falta() {
    if (!t || !sesion().firma_obligatoria) return '';
    if (b.en_papel) return !b.n_formulario_papel.trim() ? 'Falta el N° del formulario' : !b.foto ? 'Falta la foto del formulario' : '';
    return firma.firmada() ? '' : 'Falta la firma';
  }
  function estado() {
    const f = falta();
    confirmar.disabled = !!f;
    confirmar.textContent = f || `Confirmar ${tipo.nombre.toLowerCase()}`;
  }

  /* ---------- Foto ---------- */

  const zonaFoto = h('div', { class: 'foto' });
  function pintarFoto() {
    const entrada = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'oculto', onchange: async (e) => {
      if (!e.target.files[0]) return;
      try {
        b.foto = await reducirFoto(e.target.files[0]);
        guardarBorrador();
      } catch (x) {
        aviso(x.message, 'mal');
      }
      pintarFoto();
      estado();
    } });
    const rotulo = b.en_papel ? 'Foto del formulario firmado' : b.tipo === 'COMPRA' ? 'Foto del documento (opcional)' : 'Agregar foto (opcional)';
    zonaFoto.replaceChildren(b.foto
      ? h('div', { class: 'foto-lista' }, h('img', { src: b.foto, alt: 'Foto adjunta' }),
        h('button', { type: 'button', class: 'enlace', onclick: () => { b.foto = ''; guardarBorrador(); pintarFoto(); estado(); } }, icono('borrar'), 'Quitar foto'))
      : h('label', { class: 'boton' }, icono('camara'), rotulo, entrada));
  }

  /* ---------- Firma ---------- */

  const zonaFirma = h('div', { class: 'pila' });
  function pintarFirma() {
    if (!t) return;
    const cambiar = h('button', { type: 'button', class: 'enlace', onclick: () => { b.en_papel = !b.en_papel; guardarBorrador(); pintarFirma(); pintarFoto(); estado(); } },
      b.en_papel ? 'Firmar en la pantalla' : 'Se firmó en papel');
    zonaFirma.replaceChildren(...(b.en_papel
      ? [h('label', { class: 'campo' }, 'N° del formulario en papel', h('input', {
        type: 'text', value: b.n_formulario_papel, placeholder: '0-2030', autocapitalize: 'characters', autocomplete: 'off',
        oninput: (e) => { b.n_formulario_papel = e.target.value; guardarBorrador(); estado(); }
      }))]
      : [b.tipo === 'ENTREGA' && sesion().declaracion && h('p', { class: 'declaracion' }, sesion().declaracion), firma.nodo].filter(Boolean)), cambiar);
  }

  async function registrar() {
    confirmar.disabled = true;
    confirmar.textContent = 'Registrando…';
    try {
      const [accion, datos] = armar(b, t && !b.en_papel && firma.firmada() ? firma.exportar() : undefined);
      const resumen = { tipo: b.tipo, titulo: tipo.nombre, quien: t ? t.nombre_completo : b.tipo === 'TRASPASO' ? 'Hacia ' + maestros.nombreBodega(b.bodega_destino) : b.doc_respaldo, lineas: b.lineas.length };
      const op = await cola.agregar(accion, datos, resumen);
      await descartarBorrador(); // desde aquí está a salvo en la cola
      app.inicio('resultado', { id: op.id, resumen });
      cola.enviar(op.id);
    } catch (e) {
      aviso(e.message, 'mal');
      estado();
    }
  }

  pintarFoto();
  pintarFirma();
  estado();

  return {
    titulo: 'Revisar y ' + (t ? 'firmar' : 'confirmar'), subtitulo: tipo.nombre,
    cuerpo: h('div', { class: 'pila' },
      h('div', { class: 'resumen' },
        t && h('p', {}, h('strong', {}, t.nombre_completo), h('span', { class: 'detalle' }, [formatoRut(t.rut), t.cargo].filter(Boolean).join(' · '))),
        b.tipo === 'TRASPASO' && h('p', {}, h('strong', {}, `${maestros.nombreBodega(b.bodega_id)} a ${maestros.nombreBodega(b.bodega_destino)}`),
          h('span', { class: 'detalle' }, ['Transporta ' + b.transportista, b.n_guia && 'Guía ' + b.n_guia].filter(Boolean).join(' · '))),
        b.tipo === 'COMPRA' && h('p', {}, h('strong', {}, maestros.nombreBodega(b.bodega_id)), h('span', { class: 'detalle' }, b.doc_respaldo || 'Sin documento de respaldo')),
        h('ul', {}, b.lineas.map((l) => {
          const p = maestros.producto(l.codigo);
          const extra = [l.n_serie && 'Serie ' + l.n_serie, l.estado_item === 'PARA BAJA' && 'Para baja', l.estado_item === 'USADO' && b.tipo === 'ENTREGA' && 'Usado', l.fecha_devolucion && 'Devuelve el ' + formatoFecha(l.fecha_devolucion)].filter(Boolean).join(' · ');
          return h('li', {}, h('span', { class: 'numero cantidad' }, String(l.cantidad)), h('span', {}, p ? p.descripcion : l.codigo, extra && h('span', { class: 'detalle' }, extra)));
        })),
        h('p', { class: 'nota' }, `${plural(unidades, 'unidad', 'unidades')} · ${maestros.nombreBodega(b.bodega_id)}`)),
      zonaFirma,
      h('label', { class: 'campo' }, 'Observación (opcional)', h('input', { type: 'text', value: b.comentario, maxlength: '300', autocomplete: 'off', oninput: (e) => { b.comentario = e.target.value; guardarBorrador(); } })),
      zonaFoto),
    pie: confirmar
  };
}
