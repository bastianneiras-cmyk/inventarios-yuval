/** cargos.js — Devolución: lo que la persona tiene a cargo; se marca qué devuelve y en qué estado. */
import { h, icono } from '../../shared/js/dom.js';
import { formatoFecha, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { aviso, buscador, contador, fila, vacio } from '../ui.js';
import { borrador, guardarBorrador } from '../borrador.js';
import { escanear } from './escaner.js';

export function cargos() {
  const b = borrador();
  const t = maestros.trabajador(b.rut);
  const linea = (codigo, serie) => b.lineas.find((l) => l.codigo === codigo && (l.n_serie || '') === serie);

  function poner(codigo, serie, cantidad) {
    const l = linea(codigo, serie);
    if (!cantidad) b.lineas = b.lineas.filter((x) => x !== l);
    else if (l) l.cantidad = cantidad;
    else b.lineas.push({ codigo, n_serie: serie, cantidad, estado_item: 'USADO' });
    cambio();
  }

  /** Suma una unidad, sin pasar de lo que tiene a cargo. */
  function sumar(p, serie) {
    const c = maestros.cargosDe(t.rut).find((x) => x.codigo === p.codigo && x.n_serie === serie);
    const lleva = linea(p.codigo, serie)?.cantidad || 0;
    if (p.requiere_devolucion) {
      if (!c) throw new Error(`${t.nombre} no tiene a cargo ${p.descripcion}${serie ? ' serie ' + serie : ''}.`);
      if (lleva >= c.cantidad) throw new Error(`Ya marcaste todo lo que tiene de ${p.descripcion}.`);
    }
    poner(p.codigo, serie, lleva + 1);
    return `Devuelve ${p.descripcion}${serie ? ', serie ' + serie : ''}: ${lleva + 1}`;
  }

  async function alCodigo(texto) {
    const { tipo, item } = await interpretar(texto);
    if (tipo === 'SERIE') return { mensaje: sumar(maestros.producto(item.codigo_producto), item.n_serie) };
    if (tipo !== 'PRODUCTO') throw new Error('Escanea lo que el trabajador devuelve.');
    if (item.controla_serie) throw new Error('Este producto se devuelve por serie. Escanea la etiqueta de la serie o márcala en la lista.');
    return { mensaje: sumar(item, '') };
  }

  const lista = h('div', { class: 'lista' });

  function tarjeta(codigo, serie, maximo, desde) {
    const p = maestros.producto(codigo) || { descripcion: '(producto desconocido)' };
    const l = linea(codigo, serie), marcada = !!l;
    return h('div', { class: 'linea devolucion' + (marcada ? ' marcada' : '') },
      h('button', { type: 'button', class: 'marcar', role: 'checkbox', 'aria-checked': String(marcada), 'aria-label': `Devuelve ${p.descripcion} ${serie}`, onclick: () => poner(codigo, serie, marcada ? 0 : maximo || 1) },
        h('span', { class: 'casilla' }, marcada && icono('listo')),
        h('span', { class: 'linea-texto' }, h('strong', {}, p.descripcion),
          h('span', { class: 'detalle' }, [codigo, serie && 'Serie ' + serie, maximo && `tiene ${maximo}`, desde && 'desde el ' + formatoFecha(desde)].filter(Boolean).join(' · ')))),
      marcada && h('div', { class: 'devolucion-detalle' },
        h('div', { class: 'segmentos', role: 'group', 'aria-label': 'Estado de lo devuelto' },
          [['USADO', 'Bueno'], ['PARA BAJA', 'Para baja']].map(([v, n]) => h('button', { type: 'button', 'aria-pressed': String(l.estado_item === v), onclick: () => { l.estado_item = v; cambio(); } }, n))),
        !serie && (maximo || 99) > 1 && contador(l.cantidad, (n) => poner(codigo, serie, n), { minimo: 1, maximo: maximo || 9999, nombre: p.descripcion })));
  }

  function pintar() {
    const tiene = maestros.cargosDe(t.rut);
    const otras = b.lineas.filter((l) => !tiene.some((c) => c.codigo === l.codigo && c.n_serie === (l.n_serie || '')));
    lista.replaceChildren(
      h('h2', { class: 'seccion' }, tiene.length ? `Tiene a cargo ${plural(tiene.length, 'ítem', 'ítems')}` : 'No tiene ítems a cargo'),
      ...tiene.map((c) => tarjeta(c.codigo, c.n_serie, c.cantidad, c.fecha_entrega)),
      otras.length ? h('h2', { class: 'seccion' }, 'También devuelve') : '',
      ...otras.map((l) => tarjeta(l.codigo, l.n_serie || '', 0, '')));
  }

  const resultados = h('div', { class: 'lista' });
  function buscar(texto) {
    resultados.hidden = !texto.trim();
    lista.hidden = !resultados.hidden;
    const l = resultados.hidden ? [] : maestros.buscarProductos(texto).filter((p) => !p.controla_serie);
    resultados.replaceChildren(...(l.length ? l.map((p) => fila({
      titulo: p.descripcion, detalle: p.codigo + (p.requiere_devolucion ? '' : ' · no queda a cargo'), derecha: icono('mas'),
      alTocar: () => { try { aviso(sumar(p, ''), 'bien'); bus.limpiar(); } catch (e) { aviso(e.message, 'mal'); } }
    })) : [vacio('Ningún producto coincide', 'Los productos con serie se marcan en la lista de cargos.')]));
  }

  const seguir = h('button', { type: 'button', class: 'boton principal grande', onclick: () => app.ir('revisar') });
  function cambio() {
    guardarBorrador();
    pintar();
    seguir.disabled = !b.lineas.length;
    seguir.textContent = b.lineas.length ? `Revisar ${plural(b.lineas.length, 'producto', 'productos')}` : 'Marca lo que devuelve';
  }

  const bus = buscador({
    marcador: 'Ropa u otro producto', alBuscar: buscar,
    alEscanear: () => escanear({ titulo: 'Escanear lo devuelto', alCodigo, alBuscar: () => bus.entrada.focus() })
  });
  buscar('');
  cambio();
  return {
    titulo: 'Devolución', subtitulo: t.nombre_completo, cuerpo: h('div', { class: 'pila' }, bus.nodo, resultados, lista), pie: seguir, alCodigo,
    alDatos: cambio
  };
}
