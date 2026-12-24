/** recibir.js — La bodega de destino confirma lo que llegó de un traspaso, completo o en parte. */
import { h, icono } from '../../shared/js/dom.js';
import { formatoFecha, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { contador, fila, vacio } from '../ui.js';
import { cola } from '../cola.js';
import { escanear } from './escaner.js';

const enCola = (n) => cola.lista.some((o) => o.action === 'traspaso.recibir' && o.data && o.data.n_acta === n);

export function recibir() {
  const cuerpo = h('div', { class: 'pila' });
  function pintar() {
    const abiertas = maestros.traspasos.filter((t) => !enCola(t.n_acta));
    const llegan = abiertas.filter((t) => t.puede_recibir && t.bodega_destino === app.bodega);
    const salieron = abiertas.filter((t) => t.bodega_id === app.bodega);
    const guia = (t, texto, tocar) => fila({
      titulo: `Guía N° ${t.n_acta} · ${texto}`, iconoIzq: 'traspasar', alTocar: tocar, derecha: tocar ? icono('siguiente') : undefined,
      detalle: [formatoFecha(t.fecha.slice(0, 10)), t.transportista, plural(t.lineas.reduce((n, l) => n + l.pendiente, 0), 'unidad', 'unidades') + ' en camino'].join(' · ')
    });
    cuerpo.replaceChildren(
      h('div', { class: 'lista' }, h('h2', { class: 'seccion' }, 'Por recibir aquí'),
        ...(llegan.length ? llegan.map((t) => guia(t, 'desde ' + maestros.nombreBodega(t.bodega_id), () => app.ir('recibirGuia', { n_acta: t.n_acta })))
          : [vacio('No hay guías por recibir', `Aparecen aquí cuando otra bodega despacha hacia ${maestros.nombreBodega(app.bodega)}.`)])),
      salieron.length ? h('div', { class: 'lista' }, h('h2', { class: 'seccion' }, 'Enviadas desde aquí, sin confirmar'),
        ...salieron.map((t) => guia(t, 'hacia ' + maestros.nombreBodega(t.bodega_destino)))) : '');
  }
  pintar();
  return { titulo: 'Traspasos', subtitulo: maestros.nombreBodega(app.bodega), cuerpo, alDatos: pintar };
}

export function recibirGuia({ n_acta }) {
  const g = maestros.traspasos.find((t) => t.n_acta === n_acta);
  if (!g) return { titulo: 'Guía N° ' + n_acta, cuerpo: vacio('Esta guía ya no está pendiente', 'Vuelve al inicio y actualiza los datos.') };
  const lineas = g.lineas.filter((l) => l.pendiente > 0);
  const recibidas = Object.fromEntries(lineas.map((l) => [l.linea, l.pendiente]));
  let contando = false; // al escanear se parte desde cero y se va contando lo que llega
  const lista = h('div', { class: 'lista' });
  const confirmar = h('button', { type: 'button', class: 'boton principal grande', onclick: registrar });

  function pintar() {
    lista.replaceChildren(...lineas.map((l) => {
      const n = recibidas[l.linea];
      return h('div', { class: 'linea' + (n < l.pendiente ? ' falta' : '') },
        h('div', { class: 'linea-texto' }, h('strong', {}, l.descripcion),
          h('span', { class: 'detalle' }, [l.codigo, l.n_serie && 'Serie ' + l.n_serie, n < l.pendiente ? `faltan ${l.pendiente - n} de ${l.pendiente}` : `llegan ${l.pendiente}`].filter(Boolean).join(' · '))),
        contador(n, (v) => { recibidas[l.linea] = v; pintar(); }, { maximo: l.pendiente, nombre: l.descripcion }));
    }));
    const total = Object.values(recibidas).reduce((a, x) => a + x, 0), esperado = lineas.reduce((a, l) => a + l.pendiente, 0);
    confirmar.disabled = !total;
    confirmar.textContent = !total ? 'Indica qué llegó' : total < esperado ? `Confirmar ${total} de ${esperado} unidades` : `Confirmar todo (${total})`;
  }

  async function alCodigo(texto) {
    const { tipo, item } = await interpretar(texto);
    const l = tipo === 'SERIE' ? lineas.find((x) => x.n_serie === item.n_serie) : tipo === 'PRODUCTO' ? lineas.find((x) => x.codigo === item.codigo && !x.n_serie) : null;
    if (!l) throw new Error('Eso no viene en esta guía.');
    if (!contando) {
      contando = true;
      lineas.forEach((x) => { recibidas[x.linea] = 0; });
    }
    if (recibidas[l.linea] >= l.pendiente) throw new Error(`Ya contaste las ${l.pendiente} de ${l.descripcion}.`);
    recibidas[l.linea] += 1;
    pintar();
    return { mensaje: `${l.descripcion}: ${recibidas[l.linea]} de ${l.pendiente}` };
  }

  async function registrar() {
    confirmar.disabled = true;
    const datos = { id_cliente: crypto.randomUUID(), n_acta, bodega_destino: g.bodega_destino, lineas: lineas.map((l) => ({ linea: l.linea, codigo: l.codigo, n_serie: l.n_serie, cantidad: recibidas[l.linea] })) };
    const resumen = { tipo: 'RECEPCION', titulo: `Recepción de guía N° ${n_acta}`, quien: 'Desde ' + maestros.nombreBodega(g.bodega_id), lineas: lineas.length };
    const op = await cola.agregar('traspaso.recibir', datos, resumen);
    app.inicio('resultado', { id: op.id, resumen });
    cola.enviar(op.id);
  }

  pintar();
  return {
    titulo: 'Guía N° ' + n_acta, subtitulo: `Desde ${maestros.nombreBodega(g.bodega_id)}`,
    cuerpo: h('div', { class: 'pila' }, h('p', { class: 'nota' }, 'Corrige las cantidades si llegó menos, o cuenta escaneando cada producto.'),
      h('button', { type: 'button', class: 'boton escanear', onclick: () => escanear({ titulo: 'Contar lo recibido', alCodigo }) }, icono('escanear'), 'Contar escaneando'), lista),
    pie: confirmar, alCodigo
  };
}
