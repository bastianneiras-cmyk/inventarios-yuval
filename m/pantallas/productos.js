/** productos.js — Agregar productos a una entrega, un traspaso o una compra: escaneando o buscando. */
import { h, icono } from '../../shared/js/dom.js';
import { hayConexion } from '../../shared/js/api.js';
import { formatoFecha, formatoRut, hoyIso, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { app, interpretar } from '../app.js';
import { aviso, buscador, contador, fila, hoja, vacio } from '../ui.js';
import { borrador, guardarBorrador, TIPOS } from '../borrador.js';
import { escanear } from './escaner.js';

/** Talla del trabajador que corresponde a un producto, según su descripción. */
const TALLA_DE = [[/polera/, 'talla_polera'], [/geologo/, 'talla_geologo'], [/polar/, 'talla_polar'], [/pantalon|jeans/, 'talla_pantalon'],
  [/zapat|botin|bota|calzado/, 'talla_calzado'], [/camisa/, 'talla_camisa']];

function tallaSugerida(t, p) {
  if (!t) return '';
  const texto = paraBuscar(p.descripcion + ' ' + p.tipo);
  const r = TALLA_DE.find((x) => x[0].test(texto));
  return r ? t[r[1]] : '';
}

export function tallasDe(t) {
  return [['Camisa', t.talla_camisa], ['Polera', t.talla_polera], ['Pantalón', t.talla_pantalon], ['Calzado', t.talla_calzado],
    ['Geólogo', t.talla_geologo], ['Polar', t.talla_polar]].filter((x) => x[1]);
}

/** Dónde está una serie, en palabras. */
export function describirSerie(s) {
  if (s.estado === 'A CARGO') return 'está a cargo de ' + (maestros.trabajador(s.rut_trabajador)?.nombre_completo || formatoRut(s.rut_trabajador));
  if (s.estado === 'DISPONIBLE') return s.bodega_id ? 'está en ' + maestros.nombreBodega(s.bodega_id) : 'todavía no ingresa al inventario';
  return s.estado === 'BAJA' ? 'está dada de baja' : 'está ' + s.estado.toLowerCase();
}

export function productos() {
  const b = borrador();
  const tipo = TIPOS[b.tipo], esCompra = b.tipo === 'COMPRA';
  const t = b.rut ? maestros.trabajador(b.rut) : null;
  const total = (codigo) => b.lineas.filter((l) => l.codigo === codigo).reduce((n, l) => n + l.cantidad, 0);
  const quedan = (codigo) => maestros.stock(b.bodega_id, codigo) - total(codigo);
  const faltaStock = () => tipo.saca && b.lineas.some((l) => quedan(l.codigo) < 0);

  /* ---------- Agregar ---------- */

  /** Agrega un producto. Devuelve el mensaje para mostrar, o lanza un error si no se puede. */
  function agregar(p, cantidad = 1) {
    if (!p.activo) throw new Error(`El producto ${p.codigo} está inactivo.`);
    if (p.controla_serie) {
      if (esCompra) serieNueva(p);
      else elegirSerie(p);
      return 'Indica el número de serie';
    }
    let l = b.lineas.find((x) => x.codigo === p.codigo);
    if (l) l.cantidad += cantidad;
    else b.lineas.unshift(l = { codigo: p.codigo, n_serie: '', cantidad, estado_item: 'NUEVO', fecha_devolucion: '' });
    cambio();
    const queda = quedan(p.codigo);
    if (tipo.saca && queda < 0) {
      if (hayConexion()) { quitar(l, cantidad); throw new Error(`No queda más stock de ${p.descripcion}.`); }
      return `${p.descripcion}: ${l.cantidad}. Revisa el stock, los datos pueden estar atrasados.`;
    }
    return `${p.descripcion}: ${l.cantidad}`;
  }

  function quitar(l, cantidad) {
    l.cantidad -= cantidad;
    if (l.cantidad <= 0) b.lineas.splice(b.lineas.indexOf(l), 1);
    cambio();
  }

  function agregarSerie(s) {
    if (b.lineas.some((l) => l.n_serie === s.n_serie)) throw new Error(`La serie ${s.n_serie} ya está en la lista.`);
    const p = maestros.producto(s.codigo_producto);
    if (esCompra) {
      if (s.estado !== 'DISPONIBLE' || s.bodega_id) throw new Error(`La serie ${s.n_serie} ${describirSerie(s)}.`);
    } else {
      if (s.estado !== 'DISPONIBLE' || s.bodega_id !== b.bodega_id) throw new Error(`La serie ${s.n_serie} ${describirSerie(s)}.`);
      if (b.tipo === 'ENTREGA' && maestros.certificacionVencida(s)) throw new Error(`La certificación de ${s.n_serie} venció el ${formatoFecha(s.fecha_vencimiento_certificacion)}. No se puede entregar.`);
    }
    b.lineas.unshift({ codigo: p.codigo, n_serie: s.n_serie, cantidad: 1, estado_item: esCompra ? 'NUEVO' : 'USADO', fecha_devolucion: '' });
    cambio();
    return `${p.descripcion}, serie ${s.n_serie}`;
  }

  function elegirSerie(p) {
    const usadas = b.lineas.map((l) => l.n_serie);
    const series = maestros.seriesDisponibles(b.bodega_id, p.codigo).filter((s) => !usadas.includes(s.n_serie));
    hoja('Elige la serie', (cerrar) => [
      h('p', { class: 'nota' }, p.descripcion),
      series.length ? h('div', { class: 'lista' }, series.map((s) => {
        const vencida = b.tipo === 'ENTREGA' && maestros.certificacionVencida(s);
        return fila({
          titulo: s.n_serie, deshabilitada: vencida,
          detalle: s.fecha_vencimiento_certificacion ? `${vencida ? 'Certificación vencida el' : 'Certificada hasta el'} ${formatoFecha(s.fecha_vencimiento_certificacion)}` : 'Sin certificación registrada',
          alTocar: () => { cerrar(); probar(() => agregarSerie(s)); }
        });
      })) : vacio('No hay series disponibles', `En ${maestros.nombreBodega(b.bodega_id)} no queda ninguna de este producto.`)
    ], { alCodigo });
  }

  function serieNueva(p) {
    hoja('Serie que ingresa', (cerrar) => {
      const n = h('input', { type: 'text', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', required: true });
      const vence = h('input', { type: 'date', min: hoyIso() });
      const cert = h('input', { type: 'text', autocapitalize: 'characters' });
      return h('form', { class: 'pila', onsubmit: (e) => {
        e.preventDefault();
        const serie = n.value.trim().toUpperCase();
        const existe = maestros.serie(serie);
        try {
          if (b.lineas.some((l) => l.n_serie === serie)) throw new Error(`La serie ${serie} ya está en la lista.`);
          if (existe && (existe.estado !== 'DISPONIBLE' || existe.bodega_id)) throw new Error(`La serie ${serie} ${describirSerie(existe)}.`);
          b.lineas.unshift({ codigo: p.codigo, n_serie: serie, cantidad: 1, estado_item: 'NUEVO', fecha_vencimiento_certificacion: vence.value, n_certificado: cert.value.trim() });
          cambio();
          cerrar();
        } catch (x) {
          aviso(x.message, 'mal');
        }
      } }, h('p', { class: 'nota' }, p.descripcion), h('label', { class: 'campo' }, 'N° de serie', n),
      h('label', { class: 'campo' }, 'Certificación vence el (opcional)', vence), h('label', { class: 'campo' }, 'N° de certificado (opcional)', cert),
      h('button', { class: 'boton principal' }, 'Agregar'));
    });
  }

  const probar = (fn) => {
    try {
      const m = fn();
      if (m) aviso(m, 'bien');
    } catch (e) {
      aviso(e.message, 'mal');
    }
  };

  async function alCodigo(texto) {
    const { tipo: que, item } = await interpretar(texto);
    if (que === 'PRODUCTO') {
      const mensaje = agregar(item);
      return { mensaje, cerrar: item.controla_serie };
    }
    if (que === 'SERIE') return { mensaje: agregarSerie(item) };
    if (que === 'TRABAJADOR') throw new Error(t ? 'Ya elegiste a ' + t.nombre_completo + '.' : 'Aquí se escanean productos.');
    throw new Error('Ese es el código de una bodega. Escanea un producto.');
  }

  /* ---------- Resultados de búsqueda, con las tallas de una misma prenda juntas ---------- */

  const resultados = h('div', { class: 'lista' });
  const lineas = h('div', { class: 'lista' });

  function buscar(texto) {
    resultados.hidden = !texto.trim();
    lineas.hidden = !resultados.hidden;
    if (resultados.hidden) return;
    const grupos = new Map();
    maestros.buscarProductos(texto).forEach((p) => {
      const k = p.familia && p.talla ? 'f:' + p.familia : p.codigo;
      grupos.set(k, (grupos.get(k) || []).concat(p));
    });
    const elegir = (p) => { probar(() => agregar(p)); bus.limpiar(); };
    resultados.replaceChildren(...(grupos.size ? [...grupos.values()].map((g) => {
      if (g.length === 1) {
        const p = g[0], q = quedan(p.codigo);
        return fila({
          titulo: p.descripcion, detalle: `${p.codigo} · ${tipo.saca ? textoStock(q) : p.tipo}`, deshabilitada: tipo.saca && q <= 0 && hayConexion(),
          derecha: icono('mas'), alTocar: () => elegir(p)
        });
      }
      const sugerida = tallaSugerida(t, g[0]);
      return h('div', { class: 'fila tallas' }, h('strong', {}, g[0].familia), h('div', { class: 'opciones' }, g.map((p) => {
        const q = quedan(p.codigo);
        return h('button', {
          type: 'button', class: 'talla' + (p.talla === sugerida ? ' sugerida' : ''), disabled: tipo.saca && q <= 0 && hayConexion(), onclick: () => elegir(p),
          'aria-label': `Talla ${p.talla}, ${textoStock(q)}${p.talla === sugerida ? ', es la talla del trabajador' : ''}`
        }, h('strong', {}, p.talla), h('small', {}, tipo.saca ? String(Math.max(q, 0)) : p.codigo));
      })));
    }) : [vacio('Ningún producto coincide', 'Prueba con otra palabra o con el código.')]));
  }

  const textoStock = (q) => (q > 0 ? `quedan ${q}` : 'sin stock');

  /* ---------- Lista de lo agregado ---------- */

  function opcionesLinea(l, p) {
    return h('div', { class: 'opciones-linea' },
      b.tipo === 'ENTREGA' && h('button', { type: 'button', class: 'enlace', 'aria-label': `Estado: ${l.estado_item}. Tocar para cambiar`, onclick: () => { l.estado_item = l.estado_item === 'NUEVO' ? 'USADO' : 'NUEVO'; cambio(); } }, l.estado_item === 'NUEVO' ? 'Nuevo' : 'Usado'),
      b.tipo === 'ENTREGA' && p.requiere_devolucion && h('button', { type: 'button', class: 'enlace', onclick: () => plazo(l) }, l.fecha_devolucion ? 'Devuelve el ' + formatoFecha(l.fecha_devolucion) : 'Fijar devolución'),
      esCompra && h('label', { class: 'valor' }, 'Valor unitario $', h('input', {
        type: 'text', inputmode: 'numeric', value: l.valor_unitario ?? '', 'aria-label': 'Valor unitario de ' + p.descripcion,
        onchange: (e) => {
          const v = e.target.value.replace(/\D/g, '');
          b.lineas.filter((x) => x.codigo === l.codigo).forEach((x) => { x.valor_unitario = v ? Number(v) : ''; });
          cambio();
        }
      })));
  }

  function plazo(l) {
    hoja('Fecha de devolución', (cerrar) => {
      const f = h('input', { type: 'date', min: hoyIso(), value: l.fecha_devolucion });
      const fijar = (v) => { l.fecha_devolucion = v; cambio(); cerrar(); };
      return [h('label', { class: 'campo' }, 'El trabajador lo devuelve el', f),
        h('div', { class: 'par' }, h('button', { type: 'button', class: 'boton', onclick: () => fijar('') }, 'Sin fecha'),
          h('button', { type: 'button', class: 'boton principal', onclick: () => fijar(f.value) }, 'Guardar'))];
    });
  }

  function pintarLineas() {
    lineas.replaceChildren(...(b.lineas.length ? b.lineas.map((l) => {
      const p = maestros.producto(l.codigo) || { descripcion: '(producto desconocido)' };
      const q = quedan(l.codigo), falta = tipo.saca && q < 0;
      return h('div', { class: 'linea' + (falta ? ' falta' : '') },
        h('div', { class: 'linea-texto' }, h('strong', {}, p.descripcion),
          h('span', { class: 'detalle' }, [l.codigo, l.n_serie && 'Serie ' + l.n_serie, tipo.saca && !l.n_serie && (falta ? `solo hay ${q + total(l.codigo)}` : textoStock(q))].filter(Boolean).join(' · ')),
          opcionesLinea(l, p)),
        l.n_serie ? h('button', { type: 'button', class: 'redondo', 'aria-label': 'Quitar serie ' + l.n_serie, onclick: () => quitar(l, 1) }, icono('borrar'))
          : contador(l.cantidad, (n) => { if (n) { l.cantidad = n; cambio(); } else quitar(l, l.cantidad); }, { nombre: p.descripcion }));
    }) : [vacio('Sin productos todavía', 'Escanea su etiqueta o búscalos por nombre o código.')]));
  }

  const seguir = h('button', { type: 'button', class: 'boton principal grande', onclick: () => app.ir('revisar') });

  function cambio() {
    guardarBorrador();
    pintarLineas();
    const n = b.lineas.length, falta = faltaStock();
    seguir.disabled = !n || (falta && hayConexion());
    seguir.textContent = falta && hayConexion() ? 'Hay productos sin stock' : n ? `Revisar ${plural(n, 'producto', 'productos')}` : 'Agrega un producto';
  }

  const bus = buscador({
    marcador: 'Producto o código', alBuscar: buscar,
    alEnter: async (texto) => {
      const p = maestros.producto(texto.trim().toUpperCase().padStart(3, '0')) || (maestros.buscarProductos(texto).length === 1 && maestros.buscarProductos(texto)[0]);
      if (p) { probar(() => agregar(p)); bus.limpiar(); } else bus.entrada.blur();
    },
    alEscanear: () => escanear({ titulo: 'Escanear productos', alCodigo, alBuscar: () => bus.entrada.focus() })
  });

  buscar('');
  cambio();
  const destino = b.tipo === 'TRASPASO' && `Hacia ${maestros.nombreBodega(b.bodega_destino)}`;
  return {
    titulo: tipo.nombre, subtitulo: t ? t.nombre_completo : destino || maestros.nombreBodega(b.bodega_id),
    cuerpo: h('div', { class: 'pila' },
      t && tallasDe(t).length > 0 && h('p', { class: 'tallas-persona' }, tallasDe(t).map(([n, v]) => h('span', {}, n + ' ', h('strong', {}, v)))),
      bus.nodo, resultados, lineas),
    pie: seguir, alCodigo,
    alDatos: () => { cambio(); buscar(bus.entrada.value); }
  };
}
