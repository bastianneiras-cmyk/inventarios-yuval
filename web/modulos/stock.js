/** stock.js — Existencias por bodega y consolidado, ficha de producto, ajustes y saldo inicial. */
import { h, icono } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoClp, formatoFechaHora, formatoNumero, formatoRut, normalizarCodigo, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { aviso, boton, campoLista, campoTexto, cargando, datos, error, esAdmin, insignia, ir, irTrabajador, misBodegas, opcionesBodega, traerTodo, vacio, ventana, ventanaFormulario } from '../comun.js';
import { crearTabla } from '../tabla.js';
import { abrirImportador } from '../importar.js';

const NIVELES = {
  bajo: ['Bajo el mínimo', (x) => x.stock_minimo > 0 && x.cantidad < x.stock_minimo],
  justo: ['Justo sobre el mínimo', (x) => x.semaforo === 'JUSTO'],
  cero: ['Sin stock', (x) => x.cantidad <= 0],
  ok: ['Suficiente', (x) => x.semaforo === 'OK']
};
const ordenTallas = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '3XL', '4XL', '5XL'];
const porTalla = (a, b) => (ordenTallas.indexOf(a) - ordenTallas.indexOf(b)) || a.localeCompare(b, 'es', { numeric: true });

export function stock(parametro) {
  let bodega = '', texto = '', tipo = '', talla = '', nivel = NIVELES[parametro] ? parametro : '', conStock = false, todas = [];
  const resumen = h('p', { class: 'nota resumen', role: 'status' });

  function columnas() {
    return [
      { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Descripción' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'talla', titulo: 'Talla' },
      // En el consolidado, una columna por bodega
      ...(bodega || misBodegas().length < 2 ? [] : misBodegas().filter((b) => b.activa || todas.some((x) => x.bodegas[b.id])).map((b) => ({ id: 'b-' + b.id, titulo: b.nombre, tipo: 'num', valor: (x) => x.bodegas[b.id] || 0, celda: (x) => (x.bodegas[b.id] ? formatoNumero(x.bodegas[b.id]) : '') }))),
      { id: 'cantidad', titulo: bodega ? 'Stock' : 'Total', tipo: 'num', celda: (x) => h('strong', {}, formatoNumero(x.cantidad)) },
      { id: 'en_transito', titulo: 'En camino', tipo: 'num', celda: (x) => (x.en_transito ? formatoNumero(x.en_transito) : '') },
      { id: 'stock_minimo', titulo: 'Mínimo', tipo: 'num' },
      { id: 'semaforo', titulo: 'Nivel', celda: (x) => insignia(x.semaforo) },
      { id: 'valor_unitario', titulo: 'Valor unitario', tipo: 'clp' }, { id: 'valor_total', titulo: 'Valor total', tipo: 'clp' }
    ];
  }

  const tabla = crearTabla({ titulo: 'Stock', columnas: columnas(), orden: 'codigo', alAbrir: (x) => fichaProducto(x.codigo, cargar) });

  function filtrar() {
    const palabras = paraBuscar(texto).split(/\s+/).filter(Boolean);
    const l = todas.filter((x) => (!tipo || x.tipo === tipo) && (!talla || x.talla === talla) && (!nivel || NIVELES[nivel][1](x)) && (!conStock || x.cantidad || x.en_transito) &&
      palabras.every((p) => paraBuscar(`${x.codigo} ${x.descripcion} ${x.familia}`).includes(p)));
    const sinValor = l.filter((x) => x.cantidad > 0 && !x.valor_unitario).length;
    resumen.textContent = `Valor: ${formatoClp(l.reduce((n, x) => n + x.valor_total, 0))}` + (sinValor ? ` · ${plural(sinValor, 'producto con stock no tiene', 'productos con stock no tienen')} valor cargado` : '');
    tabla.poner(l, columnas());
  }

  const zonaTalla = h('span', { class: 'contenedor' });
  function pintarTallas() {
    const l = [...new Set(todas.filter((x) => !tipo || x.tipo === tipo).map((x) => x.talla).filter(Boolean))].sort(porTalla);
    if (!l.includes(talla)) talla = '';
    zonaTalla.replaceChildren(campoLista('Talla', [['', 'Todas'], ...l.map((t) => [t, t])], (v) => { talla = v; filtrar(); }, talla));
  }

  async function cargar() {
    try {
      todas = (await traerTodo('stock.listar', { bodega_id: bodega })).filas;
      pintarTallas();
      filtrar();
    } catch (e) {
      tabla.fallar(e, cargar);
    }
  }
  cargar();

  const tipos = [...new Set(maestros.productos.map((p) => p.tipo))].sort();
  return Object.assign(h('div', {},
    h('div', { class: 'filtros' },
      campoTexto('Buscar', (v) => { texto = v; filtrar(); }),
      campoLista('Bodega', opcionesBodega('Todas (consolidado)'), (v) => { bodega = v; cargar(); }),
      campoLista('Tipo', [['', 'Todos'], ...tipos.map((t) => [t, t])], (v) => { tipo = v; pintarTallas(); filtrar(); }), zonaTalla,
      campoLista('Nivel', [['', 'Todos'], ...Object.entries(NIVELES).map(([k, v]) => [k, v[0]])], (v) => { nivel = v; filtrar(); }, nivel),
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', onchange: (e) => { conStock = e.target.checked; filtrar(); } }), 'Solo con stock'),
      esAdmin() && h('button', { type: 'button', class: 'boton', onclick: () => cargarInicial(cargar) }, icono('subir'), 'Cargar saldo inicial')),
    resumen, tabla.nodo), { alVolver: cargar });
}

/* ---------- Ficha de un producto ---------- */

export function fichaProducto(codigo, alCambiar) {
  const p = maestros.producto(codigo);
  ventana(p ? p.descripcion : codigo, (cerrar) => {
    const zona = h('div', { class: 'pila' }, cargando());
    async function cargar() {
      try {
        const r = await llamar('stock.producto', { codigo }), x = r.producto;
        zona.replaceChildren(
          datos([['Código', x.codigo], ['Tipo', x.tipo], ['Talla', x.talla], ['Familia', x.familia], ['Unidad', x.unidad], ['Stock mínimo', x.stock_minimo && formatoNumero(x.stock_minimo)],
            ['Último precio', x.valor_unitario && formatoClp(x.valor_unitario)], ['Código de barras', x.codigo_barra], ['Se controla por serie', x.controla_serie && 'Sí'], ['Queda a cargo', x.requiere_devolucion ? 'Sí, se devuelve' : 'No, es de consumo'], ['Estado', !x.activo && 'Inactivo']]),
          h('h3', {}, 'Stock por bodega'),
          r.bodegas.some((b) => b.cantidad || b.en_transito) ? h('ul', { class: 'lista-simple' }, r.bodegas.filter((b) => b.cantidad || b.en_transito).map((b) => h('li', {}, h('span', {}, maestros.nombreBodega(b.bodega_id), b.en_transito ? h('span', { class: 'nota' }, ` ${b.en_transito} en camino`) : ''), h('strong', { class: 'numero' }, formatoNumero(b.cantidad))))) : h('p', { class: 'nota' }, 'Sin stock.'),
          h('h3', {}, r.a_cargo.length ? 'Quién lo tiene' : 'Nadie lo tiene a cargo'),
          h('ul', { class: 'lista-simple' }, r.a_cargo.slice(0, 100).map((c) => h('li', {}, h('span', {}, h('button', { type: 'button', class: 'enlace', onclick: () => { cerrar(); irTrabajador(c.rut); } }, c.trabajador || formatoRut(c.rut)), h('span', { class: 'nota' }, [c.n_serie && ' Serie ' + c.n_serie, c.desde && ' desde el ' + formatoFechaHora(c.desde).slice(0, 10)].filter(Boolean).join(','))), h('strong', { class: 'numero' }, formatoNumero(c.cantidad))))),
          h('div', { class: 'acciones' },
            h('button', { type: 'button', class: 'boton', onclick: () => { cerrar(); ir('trazabilidad', x.qr_id); } }, icono('ruta'), 'Ver trazabilidad'),
            esAdmin() && !x.controla_serie && h('button', { type: 'button', class: 'boton', onclick: () => ajustar(x, r.bodegas, () => { cargar(); if (alCambiar) alCambiar(); }) }, icono('editar'), 'Ajustar stock')));
      } catch (e) {
        zona.replaceChildren(error(e, cargar));
      }
    }
    cargar();
    return zona;
  }, { clase: 'lateral' });
}

/** Se escribe lo contado; el sistema calcula si suma o resta. */
function ajustar(p, bodegas, alTerminar) {
  const hay = (id) => bodegas.find((b) => b.bodega_id === id)?.cantidad || 0;
  ventanaFormulario('Ajustar stock', {
    intro: `${p.codigo} · ${p.descripcion}. Escribe cuánto contaste: el sistema registra la diferencia como un ajuste en el libro.`, boton: 'Registrar ajuste',
    campos: [
      { id: 'bodega_id', nombre: 'Bodega', tipo: 'lista', requerido: true, opciones: misBodegas().filter((b) => b.activa).map((b) => [b.id, `${b.nombre} (sistema: ${formatoNumero(hay(b.id))})`]) },
      { id: 'contado', nombre: 'Cantidad contada', tipo: 'numero', requerido: true },
      { id: 'comentario', nombre: 'Motivo', requerido: true, max: '300', entero: true }
    ],
    alEnviar: async (v) => {
      if (!/^\d+$/.test(v.contado)) throw Object.assign(new Error('La cantidad contada debe ser un número entero.'), { extra: { campo: 'contado' } });
      const dif = Number(v.contado) - hay(v.bodega_id);
      if (!dif) throw new Error('Lo contado es igual a lo que tiene el sistema: no hay nada que ajustar.');
      try {
        await llamar('mov.ajustar', { bodega_id: v.bodega_id, codigo: p.codigo, direccion: dif > 0 ? 'SUMA' : 'RESTA', cantidad: Math.abs(dif), comentario: v.comentario, stock_visto: hay(v.bodega_id) });
      } catch (e) {
        if (e.codigo === 'STOCK_CAMBIO') { // el próximo intento parte del stock actual
          const b = bodegas.find((x) => x.bodega_id === v.bodega_id);
          if (b) b.cantidad = e.extra.actual; else bodegas.push({ bodega_id: v.bodega_id, cantidad: e.extra.actual, en_transito: 0 });
        }
        throw e;
      }
      aviso(`Ajuste registrado: ${dif > 0 ? '+' : '−'}${formatoNumero(Math.abs(dif))} en ${maestros.nombreBodega(v.bodega_id)}.`);
      alTerminar();
    }
  });
}

/* ---------- Saldo inicial ---------- */

function cargarInicial(alTerminar) {
  let bodega = '', revisada = '';
  const elegir = campoLista('Bodega que se contó', [['', 'Elige…'], ...misBodegas().filter((b) => b.activa).map((b) => [b.id, b.nombre])], (v) => { bodega = v; });
  const exigir = () => { if (!bodega) throw new Error('Primero elige la bodega que se contó.'); };
  abrirImportador({
    titulo: 'Saldo inicial', clave: 'codigo', antes: elegir, alTerminar: async () => { await maestros.sincronizar(); alTerminar(); },
    notas: 'Es el conteo físico con que parte una bodega. Cada producto admite un solo saldo inicial por bodega; después se corrige con un ajuste. En los productos con serie va una fila por cada serie. Máximo 1.000 filas por archivo.',
    columnas: [
      { id: 'codigo', titulo: 'Código', ejemplo: '078' }, { id: 'cantidad', titulo: 'Cantidad', tipo: 'numero', ejemplo: 10 }, { id: 'n_serie', titulo: 'N° de serie', alias: ['serie', 'n serie'] },
      { id: 'fecha_vencimiento_certificacion', titulo: 'Vence certificación', tipo: 'fecha', alias: ['vencimiento'] }, { id: 'n_certificado', titulo: 'N° de certificado' }, { id: 'valor_unitario', titulo: 'Valor unitario', tipo: 'numero', alias: ['valor', 'precio'], ejemplo: 18990 }
    ],
    revisar: async (filas) => {
      exigir();
      if (filas.length > 1000) throw new Error('Son más de 1.000 filas. Divide el archivo.');
      const errores = [], vistos = {};
      filas.forEach((f) => {
        const p = maestros.producto(normalizarCodigo(f.codigo)), mal = (m) => errores.push({ fila: f._fila, clave: String(f.codigo ?? ''), mensaje: m });
        if (p?.controla_serie && f.cantidad === undefined) f.cantidad = 1;
        const k = p && (p.controla_serie ? 'S' + String(f.n_serie).toUpperCase() : p.codigo);
        if (!p) mal('El código no existe en Productos.');
        else if (p.controla_serie && !f.n_serie) mal('Falta el número de serie.');
        else if (!p.controla_serie && f.n_serie) mal('Este producto no se controla por serie.');
        else if (p.controla_serie && Number(f.cantidad) !== 1) mal('Cada serie va en su propia fila, con cantidad 1.');
        else if (!(Number.isInteger(Number(f.cantidad)) && Number(f.cantidad) > 0)) mal('La cantidad debe ser un entero mayor que cero.');
        else if (vistos[k]) mal('Está repetido en la fila ' + vistos[k] + '.');
        if (k) vistos[k] = vistos[k] || f._fila;
      });
      revisada = bodega;
      const malas = new Set(errores.map((e) => e.fila)), correctas = filas.filter((f) => !malas.has(f._fila));
      return { errores, correctas, total: correctas.length, resumen: `${plural(correctas.reduce((n, f) => n + Number(f.cantidad), 0), 'unidad', 'unidades')} en ${plural(correctas.length, 'fila', 'filas')} para ${maestros.nombreBodega(bodega)}.` };
    },
    guardar: async (filas) => {
      if (bodega !== revisada) throw new Error('Cambiaste la bodega después de revisar el archivo.');
      try {
        await llamar('mov.inicial', { bodega_id: bodega, lineas: filas });
      } catch (e) {
        if (e.extra?.linea) throw new Error(`Fila ${filas[e.extra.linea - 1]._fila}: ${e.message.replace(/^Línea \d+: /, '')}`);
        throw e;
      }
      return `Saldo inicial registrado en ${maestros.nombreBodega(bodega)}: ${plural(filas.length, 'fila', 'filas')}.`;
    }
  });
}
