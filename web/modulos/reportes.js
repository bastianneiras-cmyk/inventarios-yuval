/** reportes.js — Consumo, costo por trabajador, rotación y matriz de tallas. Todos se exportan a Excel o CSV. */
import { h } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoClp, formatoFecha, formatoNumero, formatoRut, hoyIso, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { campoLista, campoTexto, ir, irTrabajador, opcionesBodega, pestanas } from '../comun.js';
import { crearTabla } from '../tabla.js';

const GRUPOS = [['trabajador', 'Trabajador'], ['cargo', 'Cargo'], ['bodega', 'Bodega'], ['mes', 'Mes'], ['producto', 'Producto'], ['tipo', 'Tipo de producto']];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (k) => (k ? `${MESES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}` : '');
const abrirProducto = (codigo) => ir('trazabilidad', maestros.producto(codigo)?.qr_id);
const suma = (l, k) => l.reduce((n, x) => n + (x[k] || 0), 0);
const sinPrecio = (n) => (n ? ` ${plural(n, 'unidad no tiene', 'unidades no tienen')} precio cargado: el costo real es mayor.` : '');
const hace = (dias) => new Date(Date.parse(hoyIso()) - dias * 86400000).toISOString().slice(0, 10);

/** Cada reporte: filtros que usa, cómo se pide y cómo se muestra { columnas, resumen, alAbrir, buscarEn }. */
const REPORTES = {
  consumo: {
    nombre: 'Consumo', ayuda: 'Lo que se entregó en el período. Las devoluciones van aparte y no se descuentan.', filtros: ['agrupar', 'tipo', 'cargo'], accion: 'reporte.consumo',
    mostrar(r) {
      const g = r.agrupar, nombre = GRUPOS.find(([k]) => k === g)[1];
      return {
        titulo: 'Consumo por ' + nombre.toLowerCase(), alAbrir: g === 'trabajador' ? (x) => irTrabajador(x.clave) : g === 'producto' ? (x) => abrirProducto(x.clave) : null,
        columnas: [
          g === 'producto' && { id: 'clave', titulo: 'Código' },
          { id: 'nombre', titulo: nombre, valor: (x) => (g === 'bodega' ? maestros.nombreBodega(x.clave) || x.nombre : g === 'mes' ? x.clave : x.nombre), celda: g === 'mes' ? (x) => nombreMes(x.clave) : null },
          g === 'trabajador' && { id: 'rut', titulo: 'RUT', valor: (x) => formatoRut(x.clave), clase: 'numero' }, g === 'trabajador' && { id: 'cargo', titulo: 'Cargo' },
          { id: 'movimientos', titulo: 'Movimientos', tipo: 'num' }, { id: 'entregado', titulo: 'Entregado', tipo: 'num' }, { id: 'devuelto', titulo: 'Devuelto', tipo: 'num', celda: (x) => (x.devuelto ? formatoNumero(x.devuelto) : '') },
          g !== 'trabajador' && { id: 'personas', titulo: 'Personas', tipo: 'num' }, { id: 'valor', titulo: 'Valor entregado', tipo: 'clp' }, { id: 'sin_valor', titulo: 'Unidades sin precio', tipo: 'num', celda: (x) => (x.sin_valor ? formatoNumero(x.sin_valor) : '') }
        ],
        resumen: (l) => `${plural(suma(l, 'entregado'), 'unidad entregada', 'unidades entregadas')} por ${formatoClp(suma(l, 'valor'))}.${sinPrecio(suma(l, 'sin_valor'))}`
      };
    }
  },
  costo: {
    nombre: 'Costo por trabajador', ayuda: 'EPP, ropa y calzado entregados, menos lo que volvió a bodega. Usa el precio que tenía cada producto al entregarlo.', filtros: ['cargo'], accion: 'reporte.costoTrabajador',
    mostrar: () => ({
      titulo: 'Costo de EPP y ropa por trabajador', alAbrir: (x) => irTrabajador(x.rut),
      columnas: [{ id: 'nombre', titulo: 'Trabajador' }, { id: 'rut', titulo: 'RUT', valor: (x) => formatoRut(x.rut), clase: 'numero' }, { id: 'cargo', titulo: 'Cargo' }, { id: 'sucursal', titulo: 'Sucursal' }, { id: 'estado', titulo: 'Estado', soloArchivo: true },
        { id: 'unidades', titulo: 'Unidades', tipo: 'num' }, { id: 'epp', titulo: 'EPP', tipo: 'clp' }, { id: 'ropa', titulo: 'Ropa', tipo: 'clp' }, { id: 'calzado', titulo: 'Calzado', tipo: 'clp' },
        { id: 'total', titulo: 'Total', tipo: 'clp', celda: (x) => h('strong', {}, formatoClp(x.total)) }, { id: 'sin_valor', titulo: 'Unidades sin precio', tipo: 'num', celda: (x) => (x.sin_valor ? formatoNumero(x.sin_valor) : '') }],
      resumen: (l) => `${formatoClp(suma(l, 'total'))} en ${plural(l.length, 'trabajador', 'trabajadores')}: ${formatoClp(l.length ? suma(l, 'total') / l.length : 0)} en promedio.${sinPrecio(suma(l, 'sin_valor'))}`
    })
  },
  rotacion: {
    nombre: 'Rotación', ayuda: 'Veces que se renovó el stock en el período (salidas divididas por el stock promedio) y para cuántos meses alcanza lo que hay.', filtros: ['tipo'], accion: 'reporte.rotacion',
    mostrar: (r) => ({
      titulo: 'Rotación', alAbrir: (x) => abrirProducto(x.codigo),
      columnas: [{ id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto', clase: 'largo' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'talla', titulo: 'Talla' }, { id: 'entradas', titulo: 'Compras', tipo: 'num' }, { id: 'salidas', titulo: 'Salidas', tipo: 'num' },
        { id: 'salidas_mes', titulo: 'Al mes', tipo: 'num', celda: (x) => decimal(x.salidas_mes) }, { id: 'stock', titulo: 'Stock hoy', tipo: 'num' }, { id: 'veces', titulo: 'Rotación', tipo: 'num', celda: (x) => decimal(x.veces) },
        { id: 'cobertura_meses', titulo: 'Alcanza (meses)', tipo: 'num', celda: (x) => decimal(x.cobertura_meses) }, { id: 'ultima_salida', titulo: 'Última salida', tipo: 'fecha' }, { id: 'dias_sin_salida', titulo: 'Días sin salida', tipo: 'num' }, { id: 'valor_stock', titulo: 'Valor del stock', tipo: 'clp' }],
      resumen: (l) => {
        const quietos = l.filter((x) => x.stock > 0 && !x.salidas);
        return `Del ${formatoFecha(r.desde)} al ${formatoFecha(r.hasta)}. ${plural(quietos.length, 'producto con stock no tuvo', 'productos con stock no tuvieron')} salidas (${formatoClp(suma(quietos, 'valor_stock'))}).`;
      }
    })
  },
  tallas: {
    nombre: 'Ropa por talla', ayuda: 'Unidades de ropa y calzado entregadas en cada talla. Sirve para calcular la próxima compra.', filtros: ['por', 'cargo'], accion: 'reporte.matrizTallas',
    mostrar: (r) => ({
      titulo: 'Entrega de ropa por talla', alAbrir: r.por === 'trabajador' ? (x) => irTrabajador(x.rut) : null,
      columnas: [r.por !== 'prenda' && { id: 'grupo', titulo: r.por === 'cargo' ? 'Cargo' : 'Trabajador' }, { id: 'prenda', titulo: 'Prenda' },
        ...r.tallas.map((t) => ({ id: 't-' + t, titulo: t, tipo: 'num', valor: (x) => x.tallas[t] || '' })), { id: 'total', titulo: 'Total', tipo: 'num', celda: (x) => h('strong', {}, formatoNumero(x.total)) }],
      resumen: (l) => `${plural(suma(l, 'total'), 'unidad entregada', 'unidades entregadas')}.`
    })
  }
};
const decimal = (n) => (n === null || n === undefined ? '' : n.toLocaleString('es-CL', { maximumFractionDigits: 1 }));

export function reportes(parametro) {
  const f = { desde: hace(365), hasta: hoyIso(), bodega_id: '', tipo: '', cargo: '', agrupar: 'trabajador', por: 'prenda' };
  let actual = REPORTES[parametro] ? parametro : 'consumo', texto = '', turno = 0, visto = null;
  const zona = h('div'), resumen = h('p', { class: 'nota resumen', role: 'status' }), filtros = h('div', { class: 'filtros' }), ayuda = h('p', { class: 'nota explica' });

  function filtrar() {
    if (!visto) return;
    const palabras = paraBuscar(texto).split(/\s+/).filter(Boolean), cols = visto.columnas.filter((c) => !c.tipo);
    const l = visto.filas.filter((x) => { const todo = paraBuscar(cols.map((c) => (c.valor ? c.valor(x) : x[c.id])).join(' ')); return palabras.every((p) => todo.includes(p)); });
    resumen.textContent = l.length ? visto.resumen(l) : '';
    visto.tabla.poner(l);
  }

  async function cargar() {
    const yo = ++turno, R = REPORTES[actual];
    zona.classList.add('ocupado');
    try {
      const datos = { desde: f.desde, hasta: f.hasta, bodega_id: f.bodega_id };
      R.filtros.forEach((k) => { datos[k] = f[k]; });
      const r = await llamar(R.accion, datos);
      if (yo !== turno) return;
      const v = R.mostrar(r);
      v.columnas = v.columnas.filter(Boolean).map((c) => (c.celda === null ? { ...c, celda: undefined } : c));
      visto = { ...v, filas: r.filas, tabla: crearTabla({ titulo: v.titulo, columnas: v.columnas, alAbrir: v.alAbrir, siVacio: ['No hay entregas con ese filtro.', 'Prueba con otras fechas.'] }) };
      zona.replaceChildren(visto.tabla.nodo);
      filtrar();
    } catch (e) {
      if (yo !== turno) return;
      visto = null;
      resumen.textContent = '';
      zona.replaceChildren(h('p', { class: 'aviso-error' }, e.message));
    } finally {
      if (yo === turno) zona.classList.remove('ocupado');
    }
  }
  const poner = (k) => (v) => { f[k] = v; cargar(); };

  function armar() {
    const usa = (k) => REPORTES[actual].filtros.includes(k);
    const cargosUsados = [...new Set(maestros.trabajadores.map((t) => t.cargo).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const tipos = [...new Set(maestros.productos.map((p) => p.tipo))].sort();
    ayuda.textContent = REPORTES[actual].ayuda;
    filtros.replaceChildren(...[
      usa('agrupar') && campoLista('Agrupar por', GRUPOS, poner('agrupar'), f.agrupar),
      usa('por') && campoLista('Ver por', [['prenda', 'Prenda'], ['cargo', 'Cargo y prenda'], ['trabajador', 'Trabajador y prenda']], poner('por'), f.por),
      campoTexto('Desde', poner('desde'), { tipo: 'date', valor: f.desde }), campoTexto('Hasta', poner('hasta'), { tipo: 'date', valor: f.hasta }),
      campoLista('Bodega', opcionesBodega('Todas'), poner('bodega_id'), f.bodega_id),
      usa('tipo') && campoLista('Tipo', [['', 'Todos'], ...tipos.map((t) => [t, t])], poner('tipo'), f.tipo),
      usa('cargo') && campoLista('Cargo', [['', 'Todos'], ...cargosUsados.map((c) => [c, c])], poner('cargo'), f.cargo),
      campoTexto('Buscar en el resultado', (v) => { texto = v; filtrar(); }, { valor: texto })
    ].filter(Boolean));
    cargar();
  }
  armar();
  return Object.assign(h('div', {}, pestanas(Object.entries(REPORTES).map(([k, r]) => [k, r.nombre]), actual, (k) => { actual = k; texto = ''; armar(); }, 'Reporte'), ayuda, filtros, resumen, zona), { alVolver: cargar });
}
