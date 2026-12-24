/** trabajador.js — Paso 1 de una entrega o devolución: elegir a la persona. */
import { h } from '../../shared/js/dom.js';
import { formatoRut } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { aviso, buscador, fila, vacio } from '../ui.js';
import { borrador, guardarBorrador, TIPOS } from '../borrador.js';
import { escanear } from './escaner.js';
import { vigente } from './inicio.js';

const CLAVE = 'inv.recientes';

function recientes() {
  try {
    return JSON.parse(localStorage.getItem(CLAVE)) || [];
  } catch {
    return [];
  }
}

export function filaTrabajador(t, alTocar) {
  return fila({
    titulo: t.nombre_completo, detalle: [formatoRut(t.rut), t.cargo].filter(Boolean).join(' · '),
    derecha: t.estado !== 'VIGENTE' ? h('span', { class: 'marca' }, t.estado) : undefined, alTocar
  });
}

export function trabajador() {
  const b = borrador();
  const esEntrega = b.tipo === 'ENTREGA';

  function elegir(t) {
    if (esEntrega) vigente(t);
    localStorage.setItem(CLAVE, JSON.stringify([t.rut, ...recientes().filter((r) => r !== t.rut)].slice(0, 6)));
    b.rut = t.rut;
    guardarBorrador();
    app.ir(esEntrega ? 'productos' : 'cargos');
  }
  const tocar = (t) => { try { elegir(t); } catch (e) { aviso(e.message, 'mal'); } };

  async function alCodigo(texto) {
    const { tipo, item } = await interpretar(texto);
    if (tipo !== 'TRABAJADOR') throw new Error('Ese código no es de un trabajador. Primero elige a la persona.');
    elegir(item);
    return { mensaje: item.nombre_completo, cerrar: true };
  }

  const lista = h('div', { class: 'lista' });
  let encontrados = [];
  function buscar(texto) {
    encontrados = maestros.buscarTrabajadores(texto, app.bodega);
    if (texto.trim()) {
      lista.replaceChildren(...(encontrados.length ? encontrados.map((t) => filaTrabajador(t, () => tocar(t)))
        : [vacio('Nadie coincide con esa búsqueda', 'Prueba con el RUT o solo un apellido. Si es nuevo, el administrador debe crearlo.')]));
      return;
    }
    const r = recientes().map((x) => maestros.trabajador(x)).filter(Boolean);
    lista.replaceChildren(...(r.length ? [h('h2', { class: 'seccion' }, 'Últimos atendidos'), ...r.map((t) => filaTrabajador(t, () => tocar(t)))]
      : [vacio('¿A quién?', 'Escribe el nombre o el RUT, o escanea su credencial.')]));
  }

  const bus = buscador({
    marcador: 'Nombre o RUT', alBuscar: buscar, alEnter: () => { if (encontrados.length === 1) tocar(encontrados[0]); else bus.entrada.blur(); },
    alEscanear: () => escanear({ titulo: 'Escanear credencial', alCodigo, alBuscar: () => bus.entrada.focus() })
  });
  buscar('');
  return {
    titulo: TIPOS[b.tipo].nombre, subtitulo: esEntrega ? '¿Quién recibe?' : '¿Quién devuelve?', cuerpo: h('div', { class: 'pila' }, bus.nodo, lista),
    alCodigo, alDatos: () => buscar(bus.entrada.value)
  };
}
