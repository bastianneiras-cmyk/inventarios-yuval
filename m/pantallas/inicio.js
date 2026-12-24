/** inicio.js — Bodega activa y las operaciones. */
import { h, icono } from '../../shared/js/dom.js';
import { sesion } from '../../shared/js/api.js';
import { haceCuanto, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { aviso, confirmar, fila, hoja } from '../ui.js';
import { borrador, descartarBorrador, nuevoBorrador, TIPOS } from '../borrador.js';
import { escanear } from './escaner.js';

const PRIMERA = { ENTREGA: 'trabajador', 'DEVOLUCIÓN': 'trabajador', TRASPASO: 'encabezado', COMPRA: 'encabezado' };

/** Empieza una operación. Si había otra sin terminar, pregunta antes. */
export async function comenzar(tipo, datos) {
  const b = borrador();
  if (b && b.lineas.length && !await confirmar('Hay un registro sin terminar',
    `${TIPOS[b.tipo].nombre} con ${plural(b.lineas.length, 'producto', 'productos')}. Si empiezas otro, se pierde.`, 'Empezar otro')) return;
  const n = nuevoBorrador(tipo, app.bodega, datos);
  if (n.rut) return app.inicio(tipo === 'ENTREGA' ? 'productos' : 'cargos');
  app.inicio(PRIMERA[tipo]);
}

function continuar() {
  const b = borrador();
  if (TIPOS[b.tipo].conTrabajador && !b.rut) return app.ir('trabajador');
  app.ir(b.tipo === 'DEVOLUCIÓN' ? 'cargos' : 'productos');
}

function elegirBodega() {
  hoja('Bodega activa', (cerrar) => app.bodegasPermitidas().map((b) => fila({
    titulo: b.nombre, iconoIzq: 'bodega', derecha: b.id === app.bodega ? icono('listo') : '',
    alTocar: () => { cerrar(); app.cambiarBodega(b.id); }
  })));
}

function recibirODevolver() {
  const llegan = maestros.traspasos.filter((t) => t.puede_recibir && t.bodega_destino === app.bodega).length;
  hoja('Recibir o devolver', (cerrar) => [
    fila({ titulo: 'Devuelve un trabajador', detalle: 'Vuelve al stock o se da de baja', iconoIzq: 'persona', alTocar: () => { cerrar(); comenzar('DEVOLUCIÓN'); } }),
    fila({
      titulo: 'Llegó un traspaso', detalle: llegan ? plural(llegan, 'guía por recibir', 'guías por recibir') : 'No hay guías por recibir',
      iconoIzq: 'traspasar', alTocar: () => { cerrar(); app.ir('recibir'); }
    })
  ]);
}

/** Un código leído en el inicio abre lo que corresponda. */
async function alCodigo(texto) {
  const { tipo, item } = await interpretar(texto);
  if (tipo === 'BODEGA') {
    if (!app.bodegasPermitidas().some((b) => b.id === item.id)) throw new Error(`No tienes permiso para trabajar con ${item.nombre}.`);
    app.cambiarBodega(item.id);
    return { mensaje: 'Bodega activa: ' + item.nombre, cerrar: true };
  }
  if (tipo === 'TRABAJADOR' && app.puedeRegistrar()) await comenzar('ENTREGA', { rut: vigente(item).rut });
  else if (tipo === 'TRABAJADOR') app.ir('fichaTrabajador', { rut: item.rut });
  else if (tipo === 'SERIE') app.ir('fichaSerie', { n_serie: item.n_serie });
  else app.ir('fichaProducto', { codigo: item.codigo });
  return { cerrar: true };
}

export function vigente(t) {
  if (t.estado === 'NO VIGENTE') throw new Error(`${t.nombre_completo} no está vigente y no puede recibir entregas.`);
  return t;
}

export function inicio() {
  const registra = app.puedeRegistrar();
  const cuerpo = h('div', { class: 'pila' });
  const leer = () => escanear({ titulo: 'Escanear', alCodigo, alBuscar: () => app.ir('consulta') });

  function pintar() {
    const b = borrador();
    const llegan = maestros.traspasos.filter((t) => t.puede_recibir && t.bodega_destino === app.bodega).length;
    cuerpo.replaceChildren(...[
      registra && h('button', { type: 'button', class: 'bodega-activa', onclick: elegirBodega, disabled: !maestros.listo },
        icono('bodega'), h('span', {}, h('small', {}, 'Bodega activa'), h('strong', {}, maestros.nombreBodega(app.bodega) || 'Cargando…')),
        app.bodegasPermitidas().length > 1 && h('span', { class: 'cambiar' }, 'Cambiar')),

      registra && b && b.lineas.length > 0 && h('div', { class: 'aviso sin-terminar' },
        h('p', {}, h('strong', {}, TIPOS[b.tipo].nombre + ' sin terminar'), ` · ${plural(b.lineas.length, 'producto', 'productos')}`,
          b.rut && ` · ${maestros.trabajador(b.rut)?.nombre_completo || ''}`),
        h('div', { class: 'par' }, h('button', { type: 'button', class: 'boton', onclick: async () => {
          if (!await confirmar('Descartar lo que falta terminar', `Se pierde la lista de ${plural(b.lineas.length, 'producto', 'productos')}. No cambia el stock.`, 'Descartar', 'Conservar')) return;
          await descartarBorrador();
          pintar();
        } }, 'Descartar'),
          h('button', { type: 'button', class: 'boton', onclick: continuar }, 'Continuar'))),

      registra && h('div', { class: 'acciones' },
        h('button', { type: 'button', class: 'accion entregar', onclick: () => comenzar('ENTREGA') }, icono('entregar'), 'Entregar'),
        h('button', { type: 'button', class: 'accion devolver', onclick: recibirODevolver }, icono('devolver'), 'Recibir o devolver',
          llegan > 0 && h('span', { class: 'globo', 'aria-label': plural(llegan, 'guía por recibir', 'guías por recibir') }, String(llegan))),
        h('button', { type: 'button', class: 'accion traspasar', onclick: () => comenzar('TRASPASO') }, icono('traspasar'), 'Traspasar')),

      h('button', { type: 'button', class: 'boton escanear grande', onclick: leer }, icono('escanear'), registra ? 'Escanear credencial o producto' : 'Escanear código'),
      h('div', { class: 'lista' },
        fila({ titulo: 'Consultar', detalle: 'Stock, series y cargos', iconoIzq: 'buscar', derecha: icono('siguiente'), alTocar: () => app.ir('consulta') }),
        registra && fila({ titulo: 'Ingreso de compra', detalle: 'Suma productos a la bodega', iconoIzq: 'comprar', derecha: icono('siguiente'), alTocar: () => comenzar('COMPRA') }),
        fila({ titulo: 'Actas', detalle: 'Descargar, compartir o anular', iconoIzq: 'acta', derecha: icono('siguiente'), alTocar: () => app.ir('actas') }),
        registra && fila({ titulo: 'Pendientes', detalle: 'Lo que falta enviar desde este teléfono', iconoIzq: 'nube', derecha: icono('siguiente'), alTocar: () => app.ir('pendientes') })),

      h('div', { class: 'cuenta' },
        h('p', { class: 'nota' }, `${sesion().usuario.nombre} · Datos ${haceCuanto(maestros.sincronizadoEn)}`),
        h('div', { class: 'par' },
          h('button', { type: 'button', class: 'enlace', onclick: async () => aviso(await app.sincronizar(true) ? 'Datos actualizados' : 'No se pudo actualizar', '') }, 'Actualizar datos'),
          h('button', { type: 'button', class: 'enlace', onclick: () => app.salir() }, 'Cerrar sesión')))
    ].filter(Boolean));
  }
  pintar();
  return { titulo: 'Inicio', cuerpo, alCodigo, alDatos: pintar };
}
