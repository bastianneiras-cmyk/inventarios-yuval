/**
 * maestros.js — Copia local de trabajadores, productos, series, bodegas, stock y cargos.
 *
 * Permite buscar al instante y trabajar sin señal. El stock mostrado es el último del servidor más
 * lo que está pendiente de enviar en este dispositivo. El servidor siempre valida de nuevo.
 */
import { llamar } from './api.js';
import { bd } from './bd.js';
import { hoyIso, normalizarCodigo, normalizarRut, paraBuscar } from './formato.js';

const DIA = 86400000;
const LISTAS = { trabajadores: 'rut', productos: 'codigo', series: 'n_serie', bodegas: 'id' };

const vacio = () => ({ trabajadores: [], productos: [], series: [], bodegas: [], sincronizado_en: '', completo_en: '', saldos: {}, cargos: [], traspasos: [] });
let datos = vacio();
let indices = {};
let pendientes = () => [];

function indexar() {
  Object.entries(LISTAS).forEach(([lista, clave]) => { indices[lista] = new Map(datos[lista].map((x) => [x[clave], x])); });
}

export const maestros = {
  /** fn() devuelve los efectos de las operaciones que faltan por enviar. */
  fijarPendientes(fn) { pendientes = fn; },

  async cargar() {
    datos = Object.assign(vacio(), await bd.leer('maestros'));
    indexar();
  },

  async olvidar() {
    datos = vacio();
    indexar();
    await bd.vaciarCache();
  },

  get listo() { return !!datos.sincronizado_en; },
  get sincronizadoEn() { return datos.sincronizado_en; },
  get bodegas() { return datos.bodegas; },
  get trabajadores() { return datos.trabajadores; },
  get productos() { return datos.productos; },
  get series() { return datos.series; },
  get traspasos() { return datos.traspasos; },

  /** Trae solo lo cambiado; una vez al día, todo (por si alguien editó el Sheet a mano). Devuelve true si llegó algo nuevo. */
  async sincronizar(completo) {
    const todo = completo || !datos.sincronizado_en || !(Date.now() - new Date(datos.completo_en) < DIA);
    const r = await llamar('sync.maestros', todo ? {} : { desde: datos.sincronizado_en });
    const antes = JSON.stringify(datos.bodegas);
    Object.entries(LISTAS).forEach(([lista, clave]) => {
      if (todo || lista === 'bodegas') datos[lista] = r[lista];
      else {
        const m = new Map(datos[lista].map((x) => [x[clave], x]));
        r[lista].forEach((x) => m.set(x[clave], x));
        datos[lista] = [...m.values()];
      }
    });
    datos.sincronizado_en = r.sincronizado_en;
    if (todo) datos.completo_en = r.sincronizado_en;
    indexar();
    await bd.guardar('maestros', datos);
    return todo || r.trabajadores.length + r.productos.length + r.series.length > 0 || JSON.stringify(datos.bodegas) !== antes;
  },

  async sincronizarSaldos(bodegaId) {
    const r = await llamar('sync.saldos', { bodega_id: bodegaId });
    datos.saldos[bodegaId] = { en: r.sincronizado_en, cantidades: Object.fromEntries(r.saldos.map((s) => [s.codigo, s.cantidad])) };
    datos.cargos = r.cargos;
    await bd.guardar('maestros', datos);
  },

  async sincronizarTraspasos() {
    datos.traspasos = await llamar('traspaso.pendientes');
    await bd.guardar('maestros', datos);
  },

  /** Una operación recién aceptada por el servidor se suma a la copia local, hasta la próxima sincronización. */
  async aplicar(efectos) {
    efectos.forEach((e) => {
      const s = datos.saldos[e.bodega_id];
      if (e.stock && s) s.cantidades[e.codigo] = (s.cantidades[e.codigo] || 0) + e.stock;
      if (e.cargo) {
        const c = datos.cargos.find((x) => x.rut_trabajador === e.rut && x.codigo_producto === e.codigo && x.n_serie === e.n_serie);
        if (c) c.cantidad += e.cargo;
        else datos.cargos.push({ rut_trabajador: e.rut, codigo_producto: e.codigo, n_serie: e.n_serie, cantidad: e.cargo, fecha_ultima_entrega: new Date().toISOString(), fecha_devolucion: '', valor_unitario: null });
      }
    });
    datos.cargos = datos.cargos.filter((c) => c.cantidad);
    await bd.guardar('maestros', datos);
  },

  trabajador: (rut) => indices.trabajadores?.get(rut),
  producto: (codigo) => indices.productos?.get(codigo),
  serie: (n) => indices.series?.get(String(n || '').trim().toUpperCase()),
  bodega: (id) => indices.bodegas?.get(id),
  nombreBodega: (id) => indices.bodegas?.get(id)?.nombre || id,

  saldosEn: (bodegaId) => datos.saldos[bodegaId]?.en || '',

  stock(bodegaId, codigo) {
    const base = datos.saldos[bodegaId]?.cantidades[codigo] || 0;
    return pendientes().reduce((n, e) => n + (e.stock && e.bodega_id === bodegaId && e.codigo === codigo ? e.stock : 0), base);
  },

  /** Lo que tiene a cargo un trabajador: [{ codigo, n_serie, cantidad, fecha_entrega, fecha_devolucion }] */
  cargosDe(rut) {
    const m = new Map();
    const sumar = (codigo, n_serie, cantidad, extra) => {
      const k = codigo + '|' + n_serie;
      const x = m.get(k) || { codigo, n_serie, cantidad: 0, fecha_entrega: '', fecha_devolucion: '' };
      x.cantidad += cantidad;
      m.set(k, Object.assign(x, extra));
    };
    datos.cargos.filter((c) => c.rut_trabajador === rut).forEach((c) => sumar(c.codigo_producto, c.n_serie, c.cantidad,
      { fecha_entrega: (c.fecha_ultima_entrega || '').slice(0, 10), fecha_devolucion: c.fecha_devolucion }));
    pendientes().filter((e) => e.cargo && e.rut === rut).forEach((e) => sumar(e.codigo, e.n_serie, e.cargo));
    return [...m.values()].filter((c) => c.cantidad > 0).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }));
  },

  /** Quiénes tienen un producto. */
  portadores(codigo) {
    return datos.cargos.filter((c) => c.codigo_producto === codigo && c.cantidad)
      .map((c) => ({ rut: c.rut_trabajador, n_serie: c.n_serie, cantidad: c.cantidad }));
  },

  seriesDisponibles(bodegaId, codigo) {
    return datos.series.filter((s) => s.codigo_producto === codigo && s.bodega_id === bodegaId && s.estado === 'DISPONIBLE');
  },

  certificacionVencida: (s) => !!s.fecha_vencimiento_certificacion && s.fecha_vencimiento_certificacion < hoyIso(),

  /** Primero los vigentes y los de la bodega activa. */
  buscarTrabajadores(texto, bodegaId, limite = 30) {
    const limpio = String(texto || '').replace(/(\d)\.(?=\d)/g, '$1');
    const palabras = paraBuscar(limpio).split(/\s+/).filter(Boolean);
    if (!palabras.length) return [];
    return datos.trabajadores
      .filter((t) => {
        const todo = paraBuscar(`${t.rut} ${t.rut.replace('-', '')} ${t.nombre_completo} ${t.cargo}`);
        return palabras.every((p) => todo.includes(p));
      })
      .sort((a, b) => (a.estado === 'NO VIGENTE') - (b.estado === 'NO VIGENTE') || (b.bodega_id === bodegaId) - (a.bodega_id === bodegaId) ||
        a.nombre_completo.localeCompare(b.nombre_completo))
      .slice(0, limite);
  },

  buscarProductos(texto, limite = 60) {
    const palabras = paraBuscar(texto).split(/\s+/).filter(Boolean);
    if (!palabras.length) return [];
    const exacto = normalizarCodigo(texto);
    return datos.productos
      .filter((p) => p.activo && palabras.every((x) => paraBuscar(`${p.codigo} ${p.descripcion} ${p.familia} ${p.codigo_barra}`).includes(x)))
      .sort((a, b) => (b.codigo === exacto) - (a.codigo === exacto) || a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
      .slice(0, limite);
  },

  buscarSeries(texto, limite = 20) {
    const t = paraBuscar(texto).trim();
    return t.length < 2 ? [] : datos.series.filter((s) => paraBuscar(s.n_serie).includes(t)).slice(0, limite);
  },

  /** Interpreta P:, S:, B:, T:, un código de barras de fábrica o un código de producto. Devuelve null si no existe. */
  resolver(leido) {
    const texto = String(leido || '').trim(), mayus = texto.toUpperCase();
    const porQr = (lista) => datos[lista].find((x) => x.qr_id && x.qr_id.toUpperCase() === mayus);
    const armar = (tipo, item) => (item ? { tipo, item } : null);
    if (mayus.startsWith('S:')) return armar('SERIE', porQr('series'));
    if (mayus.startsWith('B:')) return armar('BODEGA', porQr('bodegas'));
    if (mayus.startsWith('T:')) return armar('TRABAJADOR', porQr('trabajadores'));
    if (mayus.startsWith('P:')) return armar('PRODUCTO', indices.productos?.get(normalizarCodigo(mayus.slice(2))));
    return armar('PRODUCTO', datos.productos.find((p) => p.codigo_barra && p.codigo_barra === texto) || indices.productos?.get(normalizarCodigo(mayus))) ||
      armar('SERIE', indices.series?.get(mayus)) || (validoComoRut(texto) ? armar('TRABAJADOR', indices.trabajadores?.get(normalizarRut(texto))) : null);
  }
};

function validoComoRut(t) {
  return /^[\d.]{7,10}-?[\dkK]$/.test(t);
}
