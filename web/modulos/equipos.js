/** equipos.js — Todo lo que tiene a cargo el equipo de un supervisor, por persona y por producto. */
import { h } from '../../shared/js/dom.js';
import { llamar, sesion } from '../../shared/js/api.js';
import { formatoClp, formatoNumero, formatoRut, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { campoLista, cargando, error, insignia, ir, irTrabajador, pestanas, vacio } from '../comun.js';
import { crearTabla } from '../tabla.js';
import { COLUMNAS_CARGOS } from './cargos.js';

/** parametro: credencial (T:…) del supervisor. El SUPERVISOR solo ve su equipo. */
export function equipos(parametro) {
  const contenido = h('div', { class: 'pila' });
  const propio = sesion().usuario.rol === 'SUPERVISOR';

  async function cargar(rut) {
    contenido.replaceChildren(cargando());
    try {
      mostrar(await llamar('cargos.supervisor', { rut }));
    } catch (e) {
      contenido.replaceChildren(error(e, () => cargar(rut)));
    }
  }

  function mostrar(r) {
    if (!r.equipo.length) return contenido.replaceChildren(vacio('Sin equipo', 'Ningún trabajador tiene a esta persona como supervisor. Se indica en la ficha de cada trabajador, en Maestros.'));
    const nombre = r.supervisor ? r.supervisor.nombre_completo : '';
    const detalle = r.equipo.flatMap((e) => e.cargos.map((c) => ({ ...c, trabajador: e.trabajador.nombre_completo, rut: e.trabajador.rut })));
    const porProducto = new Map();
    detalle.forEach((c) => {
      const x = porProducto.get(c.codigo) || { ...c, cantidad: 0, valor_total: 0, personas: new Set() };
      x.cantidad += c.cantidad;
      x.valor_total += c.valor_total;
      x.personas.add(c.rut);
      porProducto.set(c.codigo, x);
    });
    const tabla = (titulo, columnas, filas, orden, alAbrir, siVacio) => {
      const t = crearTabla({ titulo: `${titulo} - ${nombre}`, columnas, orden, alAbrir, siVacio, clase: 'corta' });
      t.poner(filas);
      return t.nodo;
    };
    const nada = ['El equipo no tiene nada a cargo.'];
    const vistas = {
      personas: () => tabla('Equipo', [
        { id: 'nombre', titulo: 'Trabajador', valor: (e) => e.trabajador.nombre_completo }, { id: 'rut', titulo: 'RUT', valor: (e) => formatoRut(e.trabajador.rut), clase: 'numero' }, { id: 'cargo', titulo: 'Cargo', valor: (e) => e.trabajador.cargo },
        { id: 'estado', titulo: 'Estado', valor: (e) => e.trabajador.estado, celda: (e) => insignia(e.trabajador.estado) }, { id: 'items', titulo: 'Ítems', tipo: 'num', valor: (e) => e.cargos.length }, { id: 'unidades', titulo: 'Unidades', tipo: 'num' },
        { id: 'atrasados', titulo: 'Atrasados', tipo: 'num', valor: (e) => e.cargos.filter((c) => c.devolucion_vencida).length }, { id: 'valor_total', titulo: 'Valor', tipo: 'clp' }
      ], r.equipo, 'nombre', (e) => irTrabajador(e.trabajador.rut)),
      productos: () => tabla('Equipo por producto', [
        { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'talla', titulo: 'Talla' }, { id: 'cantidad', titulo: 'Cantidad', tipo: 'num' },
        { id: 'personas', titulo: 'Personas', tipo: 'num', valor: (x) => x.personas.size }, { id: 'valor_total', titulo: 'Valor', tipo: 'clp' }
      ], [...porProducto.values()], 'codigo', (x) => ir('trazabilidad', maestros.producto(x.codigo)?.qr_id), nada),
      detalle: () => tabla('Detalle del equipo', [{ id: 'trabajador', titulo: 'Trabajador' }, { id: 'rut', titulo: 'RUT', valor: (c) => formatoRut(c.rut), clase: 'numero' }, ...COLUMNAS_CARGOS], detalle, 'trabajador', (c) => irTrabajador(c.rut), nada)
    };
    const zona = h('div', {}, vistas.personas());
    contenido.replaceChildren(
      h('p', { class: 'resumen-equipo' }, h('strong', {}, nombre), ` ${plural(r.equipo.length, 'persona', 'personas')}, ${plural(r.unidades, 'unidad', 'unidades')} a cargo, ${formatoClp(r.valor_total)}`),
      h('div', {}, pestanas([['personas', 'Por persona'], ['productos', 'Por producto'], ['detalle', `Detalle (${formatoNumero(detalle.length)})`]], 'personas', (k) => zona.replaceChildren(vistas[k]()), 'Cómo verlo'), zona));
  }

  if (propio) {
    cargar();
    return contenido;
  }
  const conEquipo = [...new Set(maestros.trabajadores.map((t) => t.supervisor_rut).filter(Boolean))].map((r) => maestros.trabajador(r)).filter(Boolean).sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo));
  if (!conEquipo.length) return vacio('Todavía no hay equipos', 'Indica el supervisor de cada trabajador en Maestros.');
  const elegido = conEquipo.find((t) => t.qr_id === parametro) || (conEquipo.length === 1 ? conEquipo[0] : null);
  if (elegido) cargar(elegido.rut); else contenido.append(vacio('Elige un supervisor'));
  return h('div', {}, h('div', { class: 'filtros' }, campoLista('Supervisor', [...(elegido ? [] : [['', 'Elige…']]), ...conEquipo.map((t) => [t.qr_id, t.nombre_completo])], (v) => ir('equipos', v), elegido ? elegido.qr_id : '')), contenido);
}
