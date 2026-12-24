/**
 * Migracion.gs — Trae la planilla antigua (Base de Datos, STOCK, ENTRADAS Y SALIDA, Entrega EPP y
 * Entrega ROPA) al sistema nuevo.
 *
 * - La web lee el Excel y envía sus hojas. migracion.analizar hace todo el trabajo en memoria y lo
 *   olvida: no escribe nada. migracion.ejecutar guarda una etapa por vez, completa o nada.
 * - El historial migrado NO mueve el stock (origen MIGRACION, delta_stock 0). El stock parte de un
 *   conteo físico o, si se elige, de la hoja STOCK (etapa "saldo").
 * - Lo que no se puede interpretar con seguridad va a la hoja "Revision migracion". Nada se
 *   descarta en silencio: cada fila queda migrada, en revisión u omitida con su motivo.
 */

const HOJA_REVISION = 'Revision migracion', HOJA_CUADRATURA = 'Cuadratura migracion';
const PLANILLA = { base: 'Base de Datos', stock: 'STOCK', movs: 'ENTRADAS Y SALIDA', epp: 'Entrega EPP', ropa: 'Entrega ROPA' };
const REV = { PENDIENTE: 'PENDIENTE', MIGRADA: 'MIGRADA', DESCARTADA: 'DESCARTADA' };
const EPP_HISTORICO = 'H-EPP';

const MOTIVOS_REVISION = {
  SIN_RUT: 'Sin RUT o RUT no válido', RUT_REPETIDO: 'RUT repetido con otros datos', DATOS: 'Faltan datos o no son válidos',
  STOCK: 'Stock que no se puede cargar', FECHA: 'Fecha vacía o imposible', CANTIDAD: 'Cantidad no válida', TIPO: 'Tipo de movimiento desconocido',
  SIGNO: 'Salida anotada como entrada', PRODUCTO: 'El producto no existe', SIN_TRABAJADOR: 'Sin trabajador', VARIAS_PERSONAS: 'Varias personas en una fila',
  NO_ENCONTRADO: 'Trabajador que no está en la nómina', DUDOSO: 'Nombre dudoso', TRABAJADOR_SIN_RUT: 'El trabajador no tiene RUT',
  SIN_DESTINO: 'Envío sin destino', BODEGA: 'Destino que no es una bodega registrada', REPETIDA: 'Posible entrega repetida', PENDIENTE: 'Marcada como pendiente de entrega'
};

/** Interrumpe el análisis de una fila y la manda a revisión. sug: { texto, valores, opciones }. */
class Revision_ extends Error {
  constructor(codigo, sug) {
    super(MOTIVOS_REVISION[codigo]);
    this.codigo = codigo;
    this.sug = sug || {};
  }
}

/* ============================================================
 * Etapas
 * ============================================================ */

/** Cada etapa: qué debe estar listo antes y quién la hace. */
function etapasMigracion_() {
  return {
    trabajadores: { fn: migrarTrabajadores_, antes: [] },
    productos: { fn: migrarProductos_, antes: [] },
    movimientos: { fn: migrarMovimientos_, antes: ['trabajadores', 'productos'] },
    epp: { fn: migrarEpp_, antes: ['movimientos'] },
    ropa: { fn: migrarRopa_, antes: ['movimientos'] },
    saldo: { fn: migrarSaldo_, antes: ['productos'] }
  };
}

function estadoEtapa_(k) {
  const v = config_('migracion_' + k);
  return v ? JSON.parse(v) : null;
}

/** Hojas enviadas, sin importar mayúsculas ni espacios en su nombre. */
function hojaPlanilla_(d, clave) {
  const hojas = d.hojas && typeof d.hojas === 'object' ? d.hojas : {};
  const n = Object.keys(hojas).find(function (x) { return claveTexto_(x) === claveTexto_(PLANILLA[clave]); });
  const m = n && hojas[n];
  if (!Array.isArray(m) || m.length < 2 || !Array.isArray(m[0])) throw errorCampo_('hojas', 'El archivo no tiene la hoja "' + PLANILLA[clave] + '" con datos.');
  return m;
}

/** Todo lo que se necesita para interpretar filas. Se arma de nuevo en cada etapa. */
function contextoMigracion_(sesion, d) {
  const hoy = hoyIso(), limite = fechaOpcional_(d.fecha_planilla, 'fecha_planilla', 'La fecha de la planilla') || hoy;
  const personas = [], vocabulario = {};
  const agregar = function (rut, nombre, pat, mat) {
    const p = { rut: rut, nombre: [nombre, pat, mat].filter(String).join(' '), partes: [nombre, pat, mat].map(palabrasNombre_) };
    p.partes.forEach(function (l) { l.forEach(function (w) { vocabulario[w.t] = true; }); });
    personas.push(p);
  };
  Db.leer('Trabajadores').forEach(function (t) { agregar(t.rut, t.nombre, t.apellido_paterno, t.apellido_materno); });
  // Los que esperan su RUT también se reconocen: así se explica por qué no se pudo asignar
  Db.leer(HOJA_REVISION).forEach(function (r) {
    const x = r.datos_originales || {};
    if (r.hoja_origen === PLANILLA.base && r.estado === REV.PENDIENTE && r.sugerencia && r.sugerencia.codigo === 'SIN_RUT') agregar('', x.nombre || '', x.paterno || '', x.materno || '');
  });
  return {
    sesion: sesion, bodega: bodegaPorId_(d.bodega_id).id, limite: limite < hoy ? limite : hoy, personas: personas, vocabulario: vocabulario, memo: {}, aprox: {},
    trab: indexar_(Db.leer('Trabajadores'), 'rut'), prod: indexar_(Db.leer('Productos'), 'codigo'),
    bodegas: Db.leer('Bodegas').map(function (b) { return { id: b.id, clave: claveTexto_(b.nombre) }; }),
    equivalencias: d.equivalencias && typeof d.equivalencias === 'object' ? d.equivalencias : {}, vistas: {}, entregas: null, res: null
  };
}

function correrEtapa_(sesion, d, k) {
  const ctx = contextoMigracion_(sesion, d);
  ctx.res = { leidas: 0, migradas: 0, revision: 0, omitidas: 0, notas: [] };
  silenciarAuditoria_(function () { etapasMigracion_()[k].fn(ctx, d); });
  ctx.res.aprox = Object.keys(ctx.aprox).map(function (t) { return ctx.aprox[t]; }).slice(0, 200);
  ctx.res.notas = ctx.res.notas.slice(0, 200); // caben en una celda de Config
  return ctx;
}

/** Vista previa completa. No escribe nada. */
function migracionAnalizar_(sesion, d) {
  try {
    const etapas = {}, equivalencias = [];
    ['trabajadores', 'productos', 'movimientos', 'epp', 'ropa'].concat(d.con_saldo ? ['saldo'] : []).forEach(function (k) {
      const hecha = estadoEtapa_(k);
      if (hecha) { etapas[k] = Object.assign({ hecha: true }, hecha); return; }
      const ctx = correrEtapa_(sesion, d, k);
      etapas[k] = ctx.res;
      Object.keys(ctx.vistas).forEach(function (c) { equivalencias.push(ctx.vistas[c]); });
    });
    equivalencias.sort(function (a, b) { return b.filas - a.filas; });
    return {
      etapas: etapas, equivalencias: equivalencias, cuadratura: cuadraturaMigracion_(),
      productos: Db.leer('Productos').filter(function (p) { return p.activo; }).map(function (p) { return { codigo: p.codigo, descripcion: p.descripcion, tipo: p.tipo, talla: p.talla, familia: p.familia }; }),
      revision: Db.leer(HOJA_REVISION).filter(function (r) { return r.estado === REV.PENDIENTE; }).slice(0, 2000).map(revisionVista_)
    };
  } finally {
    Db.descartar();
  }
}

function migracionEjecutar_(sesion, d) {
  const e = etapasMigracion_(), k = String(d.etapa || '');
  if (!Object.prototype.hasOwnProperty.call(e, k)) throw errorCampo_('etapa', 'Etapa de migración no válida.');
  if (estadoEtapa_(k)) throw new ErrorApp('YA_MIGRADA', 'Esta parte ya se migró. No se puede repetir, para no duplicar el historial.');
  e[k].antes.forEach(function (x) { if (!estadoEtapa_(x)) throw new ErrorApp('FALTA_ETAPA', 'Antes hay que migrar: ' + x + '.'); });
  const previa = config_('migracion_bodega');
  if (previa && previa !== String(d.bodega_id || '').toUpperCase()) throw errorCampo_('bodega_id', 'La migración empezó con la bodega ' + previa + '.');

  const res = correrEtapa_(sesion, d, k).res;
  setConfig_('migracion_bodega', bodegaPorId_(d.bodega_id).id);
  setConfig_('migracion_fecha_planilla', fechaOpcional_(d.fecha_planilla, 'fecha_planilla', 'La fecha de la planilla') || hoyIso());
  setConfig_('migracion_' + k, JSON.stringify(Object.assign({ fecha: new Date().toISOString(), usuario: sesion.email }, res)));
  auditar_(sesion, 'migracion.ejecutar', HOJA_REVISION, k, { leidas: res.leidas, migradas: res.migradas, revision: res.revision, omitidas: res.omitidas });
  return res;
}

/** Ejecuta fn para una fila: cuenta el resultado o la deja en revisión. */
function procesarFila_(ctx, hoja, fila, sub, x, fn) {
  ctx.res.leidas++;
  try {
    if (fn() === false) ctx.res.omitidas++; else ctx.res.migradas++;
  } catch (e) {
    const r = e instanceof Revision_ ? e : e instanceof ErrorApp ? new Revision_('DATOS', { texto: e.message }) : null;
    if (!r) throw e;
    ctx.res.revision++;
    Db.insertar(HOJA_REVISION, {
      id: PLANILLA[hoja] + '!' + fila + (sub ? '·' + sub : ''), hoja_origen: PLANILLA[hoja], fila_origen: fila, motivo: r.message,
      datos_originales: x, sugerencia: Object.assign({ codigo: r.codigo }, r.sug), correccion: null, estado: REV.PENDIENTE, actualizado_en: new Date()
    });
  }
}

/* ============================================================
 * Lectura de la planilla y comparación de textos
 * ============================================================ */

/** 'N° OC / Guía' → 'N OC GUIA' */
function claveTexto_(s) {
  return sinTildes_(s === null || s === undefined ? '' : s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
}

function vacia_(v) {
  return v === null || v === undefined || /^[\s\-]*$/.test(String(v)) || /^N\/?A$/i.test(String(v).trim());
}

/** Convierte la matriz en objetos según los títulos. defs: { campo: ['TITULO', …] }; '*' al inicio = obligatorio. */
function filasPlanilla_(m, clave, defs) {
  const titulos = m[0].map(claveTexto_), pos = {};
  Object.keys(defs).forEach(function (k) {
    const alias = defs[k].map(function (a) { return a.replace('*', ''); });
    pos[k] = titulos.findIndex(function (t) { return alias.indexOf(t) >= 0; });
    if (pos[k] < 0 && defs[k][0].charAt(0) === '*') throw errorCampo_('hojas', 'En la hoja "' + PLANILLA[clave] + '" falta la columna "' + alias[0] + '".');
  });
  return m.slice(1).map(function (f, i) {
    const x = {};
    Object.keys(pos).forEach(function (k) {
      const v = pos[k] < 0 ? '' : f[pos[k]];
      x[k] = v === null || v === undefined ? '' : typeof v === 'number' ? v : limpiarTexto(v, 300);
    });
    return { fila: i + 2, x: x };
  });
}

/** Número de serie de Excel, o texto → 'yyyy-MM-dd'. Sin validar el año. '' si no se entiende. */
function fechaCruda_(v) {
  if (typeof v === 'number') return v > 0 && v < 2900000 ? new Date(Math.floor(v - 25569) * 86400000).toISOString().slice(0, 10) : '';
  const s = String(v || '').trim(), iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s), m = /^(\d{1,2})\D?(\d{2})\D?(\d{4})$/.exec(s);
  return iso ? iso[0] : m ? m[3] + '-' + m[2] + '-' + m[1].padStart(2, '0') : '';
}

/** vecina: última fecha correcta leída antes, para proponer el año. */
function fechaMigrada_(ctx, v, vecina) {
  const iso = fechaCruda_(v), ok = function (f) { return esFechaIso(f) && f >= '2010-01-01' && f <= ctx.limite; };
  if (ok(iso)) return iso;
  let propuesta = '';
  if (iso) {
    const ano = Number((vecina || ctx.limite).slice(0, 4));
    propuesta = [ano, ano - 1].map(function (a) { return a + iso.slice(4); }).find(ok) || '';
  }
  throw new Revision_('FECHA', { texto: (v === '' ? 'La fila no tiene fecha.' : 'La fecha "' + (iso ? iso.split('-').reverse().join('-') : v) + '" no es posible.') +
    (propuesta ? ' Por las filas vecinas podría ser ' + propuesta.split('-').reverse().join('-') + '.' : ''), valores: propuesta ? { fecha: propuesta } : {} });
}

function cantidadMigrada_(v) {
  const n = typeof v === 'number' ? v : /^-?\d+$/.test(String(v).trim()) ? Number(v) : NaN;
  if (Number.isInteger(n) && n && Math.abs(n) <= MAX_CANTIDAD) return n;
  const m = /^(\d+)\s*(M|MT|MTS|METRO|METROS)\b/i.exec(String(v).trim()), otra = /^(\d+)/.exec(String(v).trim());
  throw new Revision_('CANTIDAD', { texto: v === '' ? 'La fila no tiene cantidad.' : 'La cantidad dice "' + v + '".' + (m ? ' Parece una medida: sería 1 unidad.' : ''),
    valores: m ? { cantidad: 1 } : otra && Number(otra[1]) ? { cantidad: Number(otra[1]) } : {} });
}

const PALABRAS_VACIAS = ['DE', 'DEL', 'LA', 'LOS', 'LAS', 'EL', 'Y'];

/** Mismo sonido, misma clave: GONZALES y GONZÁLEZ, JHONATAN y JONATHAN. */
function fonetica_(t) {
  return t.replace(/PH/g, 'F').replace(/H/g, '').replace(/C(?=[EI])/g, 'S').replace(/Z/g, 'S').replace(/K/g, 'C').replace(/QU/g, 'C')
    .replace(/V/g, 'B').replace(/LL/g, 'Y').replace(/([A-Z])\1+/g, '$1');
}

function palabrasNombre_(s) {
  return claveTexto_(s).split(' ').filter(function (t) { return t && PALABRAS_VACIAS.indexOf(t) < 0; }).map(function (t) { return { t: t, f: fonetica_(t) }; });
}

function distancia_(a, b) {
  let p = [];
  for (let j = 0; j <= b.length; j++) p.push(j);
  for (let i = 1; i <= a.length; i++) {
    const q = [i];
    for (let j = 1; j <= b.length; j++) q.push(Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)));
    p = q;
  }
  return p[b.length];
}

/** 1 iguales; 0,98 suenan igual; menos, con una o dos letras de diferencia; 0 distintas. */
function parecido_(a, b) {
  if (a.t === b.t) return 1;
  if (/\d/.test(a.t + b.t)) return 0; // una medida o un modelo debe ser idéntico
  if (a.f === b.f) return 0.98;
  const corto = Math.min(a.t.length, b.t.length), largo = Math.max(a.t.length, b.t.length);
  if (corto < 4 || largo - corto > 2 || a.t.charAt(0) !== b.t.charAt(0)) return 0;
  const e = distancia_(a.t, b.t);
  return e > (largo < 8 ? 1 : 2) ? 0 : 1 - e / largo;
}

/**
 * Busca a una persona por un nombre escrito a mano. Todas las palabras deben calzar, con al menos un
 * nombre y un apellido. estado: SEGURA, APROXIMADA, DUDOSA, VARIAS o NINGUNA.
 */
function cruzarPersona_(ctx, texto) {
  const clave = claveTexto_(texto);
  if (ctx.memo[clave]) return ctx.memo[clave];
  const T = palabrasNombre_(clave), hallados = [], cerca = [];
  ctx.personas.forEach(function (p) {
    let suma = 0, calzan = 0, dudas = false, apellido = false;
    const usos = [0, 0, 0];
    T.forEach(function (w) {
      let mejor = 0, cual = -1;
      p.partes.forEach(function (l, i) { l.forEach(function (x) { const s = parecido_(w, x); if (s > mejor) { mejor = s; cual = i; } }); });
      if (!mejor) return;
      calzan++;
      suma += mejor;
      usos[cual]++;
      if (cual > 0) apellido = true;
      if (mejor < 0.98 && ctx.vocabulario[w.t]) dudas = true; // esa palabra ya es el nombre de otra persona
    });
    const o = { persona: p, puntaje: suma / Math.max(T.length, 1) + (usos[1] ? 0.05 : 0), dudas: dudas };
    if (T.length >= 2 && calzan === T.length && usos[0] && apellido) hallados.push(o);
    else if (calzan && (apellido || T.length === 1)) cerca.push(Object.assign(o, { puntaje: suma + (apellido ? 0.1 : 0) }));
  });
  const orden = function (a, b) { return b.puntaje - a.puntaje; };
  hallados.sort(orden);
  const mejores = hallados.filter(function (h) { return h.puntaje >= hallados[0].puntaje - 0.001; });
  const opciones = function (l) { return l.filter(function (h) { return h.persona.rut; }).slice(0, 6).map(function (h) { return { rut: h.persona.rut, nombre: h.persona.nombre }; }); };
  let r;
  if (!hallados.length) r = { estado: 'NINGUNA', opciones: opciones(cerca.sort(orden)) };
  else if (mejores.length > 1) r = { estado: 'VARIAS', opciones: opciones(mejores) };
  else r = { estado: mejores[0].dudas ? 'DUDOSA' : mejores[0].puntaje >= 1 ? 'SEGURA' : 'APROXIMADA', persona: mejores[0].persona, opciones: opciones(hallados) };
  return (ctx.memo[clave] = r);
}

/** RUT de quien aparece en un texto libre. Lanza Revision_ si no hay una única persona clara. */
function personaDeTexto_(ctx, original) {
  let t = sinTildes_(String(original)).toUpperCase();
  const recibe = /\b(?:ENTREGA|ENVIA|ENVIO)\s+A\s+(.+)$/.exec(t); // 'X ENTREGA A Y': la recibe Y
  if (recibe) t = recibe[1];
  t = t.replace(/\b(?:A\s+)?(?:MOVIL|CAMION)\s*(?:N\D?\s*)?\d+\b/g, ' ');
  const partes = t.split(/\s+-+\s+|[\/,;&+]|\s+Y\s+/).map(claveTexto_).filter(String);
  const nombres = partes.filter(function (p) { return palabrasNombre_(p).length >= 2 && !/DELEG|BODEGA/.test(p) && !bodegaEnTexto_(ctx, p); });
  if (nombres.length > 1) {
    const c = nombres.map(function (n) { return cruzarPersona_(ctx, n); });
    throw new Revision_('VARIAS_PERSONAS', { texto: 'La fila nombra a ' + nombres.length + ' personas. Indica cuánto recibió cada una.',
      opciones: c.map(function (x) { return x.persona && x.persona.rut ? { rut: x.persona.rut, nombre: x.persona.nombre } : null; }).filter(Boolean) });
  }
  const buscado = partes.length > 1 && nombres.length === 1 ? nombres[0] : claveTexto_(t), r = cruzarPersona_(ctx, buscado);
  const sug = { opciones: r.opciones, valores: r.opciones.length === 1 || r.estado === 'DUDOSA' ? { rut: r.opciones[0] && r.opciones[0].rut } : {} };
  if (r.estado === 'NINGUNA') throw new Revision_('NO_ENCONTRADO', Object.assign(sug, { texto: 'Nadie en la nómina se llama "' + buscado + '".' + (r.opciones.length ? ' Hay nombres parecidos.' : '') }));
  if (r.estado === 'VARIAS') throw new Revision_('DUDOSO', Object.assign(sug, { texto: '"' + buscado + '" puede ser más de una persona.' }));
  if (!r.persona.rut) throw new Revision_('TRABAJADOR_SIN_RUT', { texto: r.persona.nombre + ' está en la nómina sin RUT. Agrega su RUT en la fila de Base de Datos y esta se resolverá sola.' });
  if (r.estado === 'DUDOSA') throw new Revision_('DUDOSO', Object.assign(sug, { texto: '¿"' + buscado + '" es ' + r.persona.nombre + '?' }));
  if (r.estado === 'APROXIMADA') {
    const a = ctx.aprox[buscado] = ctx.aprox[buscado] || { texto: buscado, rut: r.persona.rut, nombre: r.persona.nombre, filas: 0 };
    a.filas++;
  }
  return { rut: r.persona.rut, nota: recibe || partes.length > 1 || r.estado === 'APROXIMADA' ? 'En la planilla: ' + limpiarTexto(original, 100, true) : '' };
}

function bodegaEnTexto_(ctx, texto, excepto) {
  const t = ' ' + claveTexto_(texto) + ' ';
  const b = ctx.bodegas.find(function (x) { return x.id !== excepto && t.indexOf(' ' + x.clave + ' ') >= 0; });
  return b ? b.id : '';
}

/* ============================================================
 * Etapa 1: trabajadores
 * ============================================================ */

function migrarTrabajadores_(ctx, d) {
  const filas = filasPlanilla_(hojaPlanilla_(d, 'base'), 'base', {
    rut: ['*RUT'], paterno: ['*PATERNO', 'APELLIDO PATERNO'], materno: ['MATERNO', 'APELLIDO MATERNO'], nombre: ['*NOMBRE', 'NOMBRES'],
    cargo: ['CARGO'], sucursal: ['SUCURSAL'], email: ['CORREO', 'EMAIL']
  }).filter(function (f) { return [f.x.rut, f.x.nombre, f.x.paterno].some(function (v) { return !vacia_(v); }); });

  // 'MAESTRO DE PODA TALA Y ROCE' y 'MAESTRO DE PODA, TALA Y ROCE' son el mismo cargo: queda la forma más usada
  const formas = {};
  filas.forEach(function (f) {
    const k = claveTexto_(f.x.cargo), v = limpiarTexto(f.x.cargo, 80, true);
    if (k) (formas[k] = formas[k] || {})[v] = (formas[k][v] || 0) + 1;
  });
  const vistos = {};
  filas.forEach(function (f) {
    const x = f.x, g = formas[claveTexto_(x.cargo)];
    if (g) x.cargo = Object.keys(g).sort(function (a, b) { return g[b] - g[a] || b.length - a.length; })[0];
    procesarFila_(ctx, 'base', f.fila, '', x, function () {
      const rut = validarRut(x.rut) ? normalizarRut(x.rut) : '';
      if (rut && vistos[rut]) {
        if (claveTexto_(JSON.stringify(vistos[rut].x)) === claveTexto_(JSON.stringify(x))) {
          ctx.res.notas.push('Fila ' + f.fila + ': repetida, igual a la fila ' + vistos[rut].fila + '.');
          return false;
        }
        throw new Revision_('RUT_REPETIDO', { texto: 'El RUT ' + formatoRut(rut) + ' ya se usó en la fila ' + vistos[rut].fila + ' (' + (vistos[rut].x.sucursal || 'sin sucursal') + ').' });
      }
      if (rut && ctx.trab[rut]) return false; // ya estaba en el sistema: no se toca
      if (rut) vistos[rut] = f;
      crearDesdeBase_(ctx, x);
    });
  });
}

function crearDesdeBase_(ctx, x) {
  if (!validarRut(x.rut)) throw new Revision_('SIN_RUT', { texto: vacia_(x.rut) ? 'La fila no tiene RUT.' : 'El RUT "' + x.rut + '" no es válido.' });
  const s = claveTexto_(x.sucursal);
  return crearTrabajador_({
    rut: x.rut, nombre: x.nombre, apellido_paterno: x.paterno, apellido_materno: x.materno, cargo: x.cargo, sucursal: x.sucursal, email: x.email || '',
    bodega_id: bodegaEnTexto_(ctx, x.sucursal), estado: /FINIQUIT/.test(s) ? 'NO VIGENTE' : /LIC(ENCIA)? ?MED|LICENCIA/.test(s) ? 'LICENCIA' : 'VIGENTE'
  });
}

/* ============================================================
 * Etapas 2 y 6: productos y saldo inicial
 * ============================================================ */

function filasStock_(d) {
  return filasPlanilla_(hojaPlanilla_(d, 'stock'), 'stock', {
    codigo: ['*COD', 'CODIGO'], descripcion: ['*GLOSA DESCRIPCION', 'DESCRIPCION', 'GLOSA'], tipo: ['*TIPO'], unidad: ['UNIDAD'], stock: ['*STOCK'], valor_unitario: ['VALOR', 'VALOR UNITARIO']
  }).filter(function (f) { return !vacia_(f.x.codigo) || !vacia_(f.x.descripcion); });
}

/** EPP que se controla y se devuelve. El resto del EPP es de consumo. Se puede cambiar en Maestros. */
const EPP_SE_DEVUELVE = /ARNES|CUERDA DE VIDA|ESTROBO|PERTIGA|DIELECTRIC|CLASE [0-4]|TIERRA|DETECTOR|LINEA DE VIDA|ROLDANA|\b[BM]T\b/;

/** 'CAMISA AZUL, TALLA  L ADM' → { familia: 'CAMISA AZUL ADM', talla: 'L' } */
function separarTalla_(descripcion) {
  const m = /^(.*?)[\s,.\-]*\b(?:TALL?AS?\b|N[°ºO]?\.?)\s*[:.]?\s*((?:XS|S|M|L|X{1,4}L|\d{2})(?:\s*[\/\-]\s*(?:XS|S|M|L|X{1,4}L|\d{2}))?)(?![A-Z0-9])(.*)$/.exec(descripcion);
  if (!m || !m[1]) return { familia: '', talla: '' };
  return { familia: limpiarTexto(m[1] + ' ' + m[3], 100), talla: m[2].replace(/\s/g, '') };
}

function migrarProductos_(ctx, d) {
  // Último precio anotado en los movimientos
  const precios = {};
  leerMovs_(d).forEach(function (f) {
    const v = Number(f.x.valor), fecha = fechaCruda_(f.x.fecha), c = normalizarCodigo(f.x.codigo);
    if (v > 0 && Number.isFinite(v) && fecha <= ctx.limite && (!precios[c] || fecha >= precios[c].fecha)) precios[c] = { fecha: fecha, valor: Math.round(v) };
  });
  const vistos = {};
  filasStock_(d).forEach(function (f) {
    const x = f.x, codigo = normalizarCodigo(x.codigo);
    Db.insertar(HOJA_CUADRATURA, { codigo: codigo, descripcion: limpiarTexto(x.descripcion, 150, true), stock_planilla: Number(x.stock) || 0 });
    if (precios[codigo] && vacia_(x.valor_unitario)) x.valor_unitario = precios[codigo].valor;
    procesarFila_(ctx, 'stock', f.fila, '', x, function () {
      if (vistos[codigo]) throw new Revision_('DATOS', { texto: 'El código ' + codigo + ' está repetido: ya se usó en la fila ' + vistos[codigo] + '.' });
      vistos[codigo] = f.fila;
      if (ctx.prod[codigo]) return false;
      crearDesdeStock_(ctx, x);
    });
  });
}

function crearDesdeStock_(ctx, x) {
  const des = limpiarTexto(x.descripcion, 150, true), t = claveTexto_(x.tipo);
  const s = ['ROPA', 'CALZADO', 'EPP'].indexOf(t) >= 0 ? separarTalla_(des) : { familia: '', talla: '' };
  const o = { codigo: x.codigo, descripcion: des, tipo: x.tipo, unidad: x.unidad || 'UN', talla: s.talla, familia: s.familia, valor_unitario: vacia_(x.valor_unitario) ? '' : Math.round(Number(x.valor_unitario)) };
  if (t === 'EPP' && EPP_SE_DEVUELVE.test(claveTexto_(des))) o.requiere_devolucion = true;
  return productoGuardar_(ctx.sesion, o);
}

/** Opcional: usa la hoja STOCK como saldo inicial de la bodega, en vez de un conteo. */
function migrarSaldo_(ctx, d) {
  const con = {}, lineas = [];
  Db.leer('Movimientos').forEach(function (m) {
    if (m.tipo === MOV.INICIAL && m.bodega_id === ctx.bodega && m.origen !== 'MIGRACION' && !m.anulado && !m.id_movimiento_anula) con[m.codigo_producto] = true;
  });
  filasStock_(d).forEach(function (f) {
    const c = normalizarCodigo(f.x.codigo), n = Number(f.x.stock) || 0, p = ctx.prod[c];
    if (!n) return;
    ctx.res.leidas++;
    const mal = !p ? 'el producto no se migró' : con[c] ? 'ya tenía saldo inicial' : p.controla_serie ? 'se controla por serie: cárgalo con sus series en Stock' : n < 0 || !Number.isInteger(n) ? 'el stock es ' + n : '';
    if (mal) { ctx.res.omitidas++; ctx.res.notas.push('Producto ' + c + ': ' + mal + '.'); return; }
    con[c] = true;
    lineas.push({ codigo: c, cantidad: n });
  });
  if (lineas.length) movInicial_(ctx.sesion, { bodega_id: ctx.bodega, lineas: lineas, comentario: 'SALDO DE LA PLANILLA AL ' + ctx.limite.split('-').reverse().join('-') });
  ctx.res.migradas = lineas.length;
}

/* ============================================================
 * Etapa 3: ENTRADAS Y SALIDA
 * ============================================================ */

function leerMovs_(d) {
  let vecina = '';
  return filasPlanilla_(hojaPlanilla_(d, 'movs'), 'movs', {
    id: ['ID'], codigo: ['*COD', 'CODIGO'], cantidad: ['*CANTIDAD'], n_entrega: ['N ENTREGA'], fecha: ['*FECHA TRANSACCION', 'FECHA'], tipo: ['*TIPO'], delegacion: ['DELEGACION'],
    valor: ['VALOR'], responsable: ['PERSONA RESPONSABLE'], trabajador: ['*TRABAJADOR'], doc: ['N OC GUIA FACTURA'], comentarios: ['COMENTARIOS']
  }).filter(function (f) { return !vacia_(f.x.codigo) || !vacia_(f.x.tipo); }).map(function (f) {
    f.x.vecina = vecina;
    const iso = fechaCruda_(f.x.fecha);
    if (esFechaIso(iso) && iso >= '2010-01-01' && iso <= hoyIso()) vecina = iso;
    return f;
  });
}

function migrarMovimientos_(ctx, d) {
  const listos = [];
  leerMovs_(d).forEach(function (f) {
    procesarFila_(ctx, 'movs', f.fila, '', f.x, function () { listos.push.apply(listos, clasificarMov_(ctx, f.x, {}, PLANILLA.movs + '!' + f.fila)); });
  });
  insertarHistorial_(ctx, listos);
}

function productoMigrado_(ctx, codigo) {
  const c = normalizarCodigo(codigo);
  if (!ctx.prod[c]) throw new Revision_('PRODUCTO', { texto: c ? 'El código ' + c + ' no está en Productos.' : 'La fila no tiene código.' });
  return ctx.prod[c];
}

/** c: correcciones hechas a mano (codigo, fecha, cantidad, tipo, rut, reparto, bodega_destino). Devuelve uno o más movimientos. */
function clasificarMov_(ctx, x, c, ref) {
  const p = productoMigrado_(ctx, c.codigo || x.codigo);
  const original = c.cantidad ? c.cantidad : cantidadMigrada_(x.cantidad), q = Math.abs(original);
  const fecha = c.fecha || fechaMigrada_(ctx, x.fecha, x.vecina);
  const notas = [vacia_(x.comentarios) ? '' : x.comentarios, vacia_(x.n_entrega) ? '' : 'Formulario ' + x.n_entrega];
  const textos = claveTexto_([x.trabajador, x.comentarios, x.doc].join(' '));

  let tipo = c.tipo || '', dePlanilla = claveTexto_(x.tipo), libre = false; // libre: no exige trabajador
  if (!tipo) {
    if (['ENTREGA', 'ENVIO', 'DEVOLUCION', 'INICIAL', 'COMPRA', 'BAJA'].indexOf(dePlanilla) < 0) throw new Revision_('TIPO', { texto: 'El tipo dice "' + x.tipo + '".' });
    if (['ENTREGA', 'ENVIO', 'BAJA'].indexOf(dePlanilla) >= 0 && Number(x.cantidad) > 0) {
      const t = /DEVOL/.test(textos) ? MOV.DEVOLUCION : /INVENT/.test(textos) ? MOV.INICIAL : dePlanilla === 'ENVIO' ? MOV.TRASPASO : dePlanilla;
      throw new Revision_('SIGNO', { texto: 'Dice ' + dePlanilla + ', pero la cantidad es positiva y la planilla la sumó al stock.', valores: { tipo: t } });
    }
    if (dePlanilla === 'INICIAL') { // varias filas INICIAL son compras con documento o devoluciones
      tipo = /DEVOL/.test(textos) ? MOV.DEVOLUCION : vacia_(x.doc) ? MOV.INICIAL : MOV.COMPRA;
      libre = true;
    } else tipo = { ENTREGA: MOV.ENTREGA, DEVOLUCION: MOV.DEVOLUCION, COMPRA: MOV.COMPRA, BAJA: MOV.BAJA, ENVIO: 'ENVIO' }[dePlanilla];
  } else if (dePlanilla === 'INICIAL') libre = true;

  // ENVIO: traspaso si va a una bodega; entrega si va a una persona
  let destino = c.bodega_destino || '';
  if (tipo === 'ENVIO') {
    if (c.rut || c.reparto) tipo = MOV.ENTREGA;
    else {
      destino = destino || [x.delegacion, x.trabajador, x.comentarios].map(function (t) { return bodegaEnTexto_(ctx, t, ctx.bodega); }).find(String) || '';
      if (destino) tipo = MOV.TRASPASO;
      else if (/DELEG|DELAG|BODEGA/.test(textos)) throw new Revision_('BODEGA', { texto: 'Va a una bodega o delegación que no está registrada. Créala en Maestros o elige el destino.' });
      else if (vacia_(x.trabajador)) throw new Revision_('SIN_DESTINO', { texto: 'El envío no dice a qué bodega ni a quién fue.' });
      else tipo = MOV.ENTREGA;
    }
  }
  if (tipo === MOV.TRASPASO) {
    if (!destino) throw new Revision_('SIN_DESTINO', { texto: 'Falta la bodega de destino.' });
    if (destino === ctx.bodega) throw new Revision_('SIN_DESTINO', { texto: 'El destino es la misma bodega de origen.' });
    if (!vacia_(x.trabajador)) notas.push('En la planilla: ' + limpiarTexto(x.trabajador, 100, true));
  }

  let reparto = [{ rut: '', cantidad: q }];
  if (tipo === MOV.ENTREGA || tipo === MOV.DEVOLUCION) {
    if (c.reparto) {
      reparto = c.reparto;
      if (reparto.reduce(function (n, r) { return n + r.cantidad; }, 0) !== q) throw new Revision_('CANTIDAD', { texto: 'El reparto debe sumar ' + q + '.' });
    } else if (c.rut) reparto = [{ rut: c.rut, cantidad: q }];
    else if (!vacia_(x.trabajador)) {
      try {
        const r = personaDeTexto_(ctx, x.trabajador);
        reparto = [{ rut: r.rut, cantidad: q }];
        notas.push(r.nota);
      } catch (e) {
        if (!(e instanceof Revision_) || !libre) throw e;
        notas.push('En la planilla: ' + x.trabajador);
      }
    } else if (!libre) throw new Revision_('SIN_TRABAJADOR', { texto: 'La fila no dice a quién.' });
    if (c.rut || c.reparto) notas.push(vacia_(x.trabajador) ? '' : 'En la planilla: ' + limpiarTexto(x.trabajador, 100, true));
  }
  const otra = tipo === MOV.TRASPASO ? '' : bodegaEnTexto_(ctx, x.delegacion, ctx.bodega);
  if (otra) notas.push('Delegación ' + x.delegacion);
  const entra = [MOV.INICIAL, MOV.COMPRA, MOV.DEVOLUCION].indexOf(tipo) >= 0;
  return reparto.map(function (r) {
    return {
      tipo: tipo, codigo: p.codigo, cantidad: r.cantidad, fecha: fecha, rut: r.rut, origen: entra ? '' : ctx.bodega, destino: entra ? ctx.bodega : destino,
      valor: Number(x.valor) > 0 ? Math.round(Number(x.valor)) : null, doc: vacia_(x.doc) ? '' : limpiarTexto(x.doc, 100), comentario: notas.filter(String).join(' · '),
      usuario: limpiarTexto(x.responsable, 60, true), ref: ref
    };
  });
}

/** Agrega el historial al libro, del más antiguo al más nuevo. No toca el stock. */
function insertarHistorial_(ctx, lista) {
  lista.sort(function (a, b) { return a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0; }).forEach(function (o) {
    const p = productoPorCodigo_(o.codigo), t = o.rut ? ctx.trab[o.rut] || trabajadorPorRut_(o.rut) : null, f = o.fecha.split('-').map(Number);
    // Queda a cargo solo lo que se devuelve y solo de quien sigue trabajando
    let cargo = 0;
    if (t && p.requiere_devolucion && !p.controla_serie) {
      if (o.tipo === MOV.ENTREGA && t.estado !== 'NO VIGENTE') cargo = o.cantidad;
      if (o.tipo === MOV.DEVOLUCION) {
        const c = buscarCargo_(o.rut, p.codigo, '');
        cargo = c && c.cantidad > 0 ? -Math.min(o.cantidad, c.cantidad) : 0;
      }
    }
    const m = {
      id: correlativo_('ultimo_id_movimiento'), fecha_hora: new Date(f[0], f[1] - 1, f[2], 12, 0, 0), tipo: o.tipo, codigo_producto: p.codigo, n_serie: '', cantidad: o.cantidad,
      bodega_id: ctx.bodega, delta_stock: 0, delta_cargo: cargo, delta_transito: 0, bodega_origen: o.origen, bodega_destino: o.destino, rut_trabajador: o.rut || '',
      n_acta: null, linea: null, valor_unitario: o.valor || p.valor_unitario, doc_respaldo: o.doc || '', comentario: limpiarTexto(o.comentario, 300), usuario: o.usuario || 'MIGRACION',
      estado_item: '', fecha_devolucion: '', fecha_dispositivo: null, fecha_manual: false, origen: 'MIGRACION', anulado: false, id_movimiento_anula: null, ref_origen: o.ref
    };
    aplicarAcumulados_(m, acumuladosVivos_());
    Db.insertar('Movimientos', m);
  });
}

/* ============================================================
 * Etapas 4 y 5: Entrega EPP y Entrega ROPA
 * ============================================================ */

/** Palabras de un producto, en singular y sin conectores. */
function palabrasProducto_(s) {
  return claveTexto_(s).split(' ').filter(function (t) { return t && PALABRAS_VACIAS.concat(['PARA', 'CON', 'EN', 'TIPO', 'COLOR', 'UN', 'PAR', 'N']).indexOf(t) < 0; })
    .map(function (t) { const u = t.length > 3 ? t.replace(/S$/, '') : t; return { t: u, f: fonetica_(u) }; });
}

/** Producto de la planilla más parecido a una descripción libre: { codigo, descripcion, puntaje } o null. */
function productoParecido_(ctx, texto) {
  const T = palabrasProducto_(texto);
  ctx.productos = ctx.productos || Db.leer('Productos').filter(function (p) { return p.activo; }).map(function (p) { return { p: p, w: palabrasProducto_(p.descripcion) }; });
  let mejor = null, empate = false;
  if (!T.length) return null;
  ctx.productos.forEach(function (o) {
    const usadas = {};
    let n = 0;
    T.forEach(function (w) {
      let s = 0, cual = -1;
      o.w.forEach(function (x, i) { if (usadas[i]) return; const v = parecido_(w, x); if (v > s && v >= 0.8) { s = v; cual = i; } });
      if (cual >= 0) { usadas[cual] = true; n += s; }
    });
    const puntaje = 2 * n / (T.length + o.w.length);
    if (mejor && Math.abs(puntaje - mejor.puntaje) < 0.001) empate = true;
    if (!mejor || puntaje > mejor.puntaje + 0.001) { mejor = { codigo: o.p.codigo, descripcion: o.p.descripcion, puntaje: puntaje, mismas: T.length === o.w.length && Object.keys(usadas).length === T.length }; empate = false; }
  });
  return mejor && mejor.puntaje >= 0.5 ? Object.assign(mejor, { empate: empate }) : null;
}

/** Productos inactivos que solo existen para conservar el historial. */
function productoHistorico_(ctx, codigo, datos) {
  if (!ctx.prod[codigo]) {
    productoGuardar_(ctx.sesion, Object.assign({ codigo: codigo, activo: false, requiere_devolucion: false }, datos));
    ctx.prod[codigo] = productoPorCodigo_(codigo);
  }
  return codigo;
}

function valorEquivalencia_(ctx, k) {
  return Object.prototype.hasOwnProperty.call(ctx.equivalencias, k) ? String(ctx.equivalencias[k] || '') : null;
}

/** Entregas ya anotadas en ENTRADAS Y SALIDA, para no contar dos veces lo que está en ambas hojas. */
function avisarRepetida_(ctx, rut, fecha, texto) {
  if (!ctx.entregas) {
    ctx.entregas = {};
    Db.leer('Movimientos').forEach(function (m) {
      if (m.origen !== 'MIGRACION' || m.tipo !== MOV.ENTREGA || m.ref_origen.indexOf(PLANILLA.movs) !== 0) return;
      const k = m.rut_trabajador + '|' + fechaIso_(m.fecha_hora);
      (ctx.entregas[k] = ctx.entregas[k] || []).push(m);
    });
  }
  const T = palabrasProducto_(texto).filter(function (w) { return w.t.length > 3; });
  const m = (ctx.entregas[rut + '|' + fecha] || []).find(function (e) {
    const p = ctx.prod[e.codigo_producto];
    return p && palabrasProducto_(p.descripcion).some(function (w) { return T.some(function (y) { return y.f === w.f; }); });
  });
  if (m) throw new Revision_('REPETIDA', { texto: 'El mismo día ya recibió ' + m.cantidad + ' de ' + ctx.prod[m.codigo_producto].descripcion + ' en ENTRADAS Y SALIDA, fila ' + m.ref_origen.split('!')[1] + '. Si es la misma entrega, descarta esta fila.' });
}

function rutDeFila_(ctx, x) {
  const r = validarRut(x.rut) ? normalizarRut(x.rut) : '';
  if (r && ctx.trab[r]) return { rut: r, nota: '' };
  if (vacia_(x.trabajador)) throw new Revision_('SIN_TRABAJADOR', { texto: 'La fila no dice a quién.' });
  return personaDeTexto_(ctx, x.trabajador);
}

/** Sirve para EPP y ropa: x trae codigo ya resuelto y "detalle" con lo que decía la planilla. */
function clasificarEntrega_(ctx, x, c, ref) {
  const p = productoMigrado_(ctx, c.codigo || x.codigo), q = c.cantidad || Math.abs(cantidadMigrada_(x.cantidad));
  const fecha = c.fecha || fechaMigrada_(ctx, x.fecha, x.vecina), quien = c.reparto ? null : c.rut ? { rut: c.rut, nota: vacia_(x.trabajador) ? '' : 'En la planilla: ' + x.trabajador } : rutDeFila_(ctx, x);
  if (/PENDIENTE/.test(claveTexto_(x.estado)) && !c.aceptar) throw new Revision_('PENDIENTE', { texto: 'La planilla dice que esta entrega estaba pendiente. Migra la fila solo si se entregó.' });
  const reparto = c.reparto || [{ rut: quien.rut, cantidad: q }];
  if (reparto.reduce(function (n, r) { return n + r.cantidad; }, 0) !== q) throw new Revision_('CANTIDAD', { texto: 'El reparto debe sumar ' + q + '.' });
  if (!c.aceptar) reparto.forEach(function (r) { avisarRepetida_(ctx, r.rut, fecha, x.detalle); });
  const medida = typeof x.cantidad === 'string' && !/^\d+$/.test(x.cantidad) ? x.cantidad : '';
  return reparto.map(function (r) {
    return {
      tipo: MOV.ENTREGA, codigo: p.codigo, cantidad: r.cantidad, fecha: fecha, rut: r.rut, origen: ctx.bodega, destino: '', valor: null, doc: '', ref: ref, usuario: limpiarTexto(x.entrega, 60, true),
      comentario: [x.detalle, medida, vacia_(x.observaciones) ? '' : x.observaciones, /ENVIA/.test(claveTexto_(x.estado)) ? 'Enviado' : '', quien ? quien.nota : ''].filter(String).join(' · ')
    };
  });
}

function migrarEpp_(ctx, d) {
  const listos = [], ref = PLANILLA.epp + '!';
  let vecina = '';
  filasPlanilla_(hojaPlanilla_(d, 'epp'), 'epp', {
    trabajador: ['*NOMBRE TRABAJADOR'], rut: ['RUT'], estado: ['ESTADO'], fecha: ['*FECHA DE ENTREGA'], detalle: ['*DETALLE EPP'], cantidad: ['*CANTIDAD'], entrega: ['PERSONAL QUE ENTREGA'], observaciones: ['OBSERVACIONES']
  }).filter(function (f) { return !vacia_(f.x.trabajador) || !vacia_(f.x.detalle); }).forEach(function (f) {
    const x = f.x;
    x.vecina = vecina;
    if (fechaCruda_(x.fecha) > '2010' && fechaCruda_(x.fecha) <= ctx.limite) vecina = fechaCruda_(x.fecha);
    procesarFila_(ctx, 'epp', f.fila, '', x, function () {
      if (vacia_(x.detalle)) throw new Revision_('PRODUCTO', { texto: 'La fila no dice qué se entregó.' });
      x.codigo = codigoEpp_(ctx, x.detalle);
      listos.push.apply(listos, clasificarEntrega_(ctx, x, {}, ref + f.fila));
    });
  });
  insertarHistorial_(ctx, listos);
}

/** Descripción libre → código. Igual a un producto: se usa ese. Si no, lo que eligió el usuario o el producto histórico. */
function codigoEpp_(ctx, detalle) {
  const k = palabrasProducto_(detalle).map(function (w) { return w.t; }).join(' ') || claveTexto_(detalle);
  let v = ctx.vistas['EPP|' + k];
  if (!v) {
    const s = productoParecido_(ctx, detalle), exacta = !!s && s.puntaje >= 0.999 && !s.empate;
    v = ctx.vistas['EPP|' + k] = { grupo: 'EPP', clave: 'EPP|' + k, texto: limpiarTexto(detalle, 120, true), filas: 0, exacta: exacta,
      sugerencia: s, recomendada: !!s && s.mismas && !s.empate }; // mismas palabras, con otra ortografía
    const elegido = valorEquivalencia_(ctx, v.clave);
    v.codigo = elegido !== null ? (elegido ? productoPorCodigo_(elegido).codigo : '') : exacta ? s.codigo : '';
  }
  v.filas++;
  return v.codigo || productoHistorico_(ctx, EPP_HISTORICO, { descripcion: 'EPP entregado antes del sistema (ver comentario)', tipo: 'EPP' });
}

const TALLA_DE_PRENDA = { CAMISA: 'talla_camisa', POLERAS: 'talla_polera', POLERA: 'talla_polera', PANTALON: 'talla_pantalon', GEOLOGO: 'talla_geologo', POLAR: 'talla_polar', ZAPATOS: 'talla_calzado' };

/** Cada prenda ocupa tres columnas seguidas: cantidad, talla y fecha. Se reconocen por el título de la primera. */
function migrarRopa_(ctx, d) {
  const m = hojaPlanilla_(d, 'ropa'), titulos = m[0].map(claveTexto_), prendas = [], col = function (n) { return titulos.indexOf(n); };
  for (let i = 0; i < titulos.length - 2; i++) {
    const t = /^(?:CANTIDAD|ENTREGA) (?:ENTREGA )?(?:DE )?(.+)$/.exec(titulos[i]);
    if (t) { prendas.push({ i: i, nombre: t[1] }); i += 2; }
  }
  if (col('NOMBRE TRABAJADOR') < 0 || !prendas.length) throw errorCampo_('hojas', 'La hoja "Entrega ROPA" no tiene las columnas esperadas.');
  const listos = [], vecinas = {}, tallas = {};
  const dato = function (f, i) { return i < 0 || f[i] === undefined || f[i] === null ? '' : typeof f[i] === 'number' ? f[i] : limpiarTexto(f[i], 200); };
  m.slice(1).forEach(function (f, n) {
    prendas.forEach(function (p) {
      // Algunas prendas anotan SI o NO en vez de la cantidad
      let cantidad = dato(f, p.i);
      const no = vacia_(cantidad) || Number(cantidad) === 0 || claveTexto_(cantidad) === 'NO';
      if (no && vacia_(dato(f, p.i + 2))) return;
      if (claveTexto_(cantidad) === 'SI') cantidad = 1;
      const x = {
        trabajador: dato(f, col('NOMBRE TRABAJADOR')), rut: dato(f, col('RUT')), estado: dato(f, col('ESTADO')), prenda: p.nombre, cantidad: cantidad,
        talla: claveTexto_(dato(f, p.i + 1)).replace(/^TALLA\s*/, '').slice(0, 6), fecha: dato(f, p.i + 2), entrega: dato(f, col('PERSONAL QUE ENTREGA')), observaciones: dato(f, col('OBSERVACIONES')), vecina: vecinas[p.i] || ''
      };
      x.detalle = p.nombre + (x.talla ? ' TALLA ' + x.talla : '');
      const iso = fechaCruda_(x.fecha);
      if (iso > '2010' && iso <= ctx.limite) vecinas[p.i] = iso;
      procesarFila_(ctx, 'ropa', n + 2, p.nombre, x, function () {
        x.codigo = codigoRopa_(ctx, x);
        const l = clasificarEntrega_(ctx, x, {}, PLANILLA.ropa + '!' + (n + 2));
        listos.push.apply(listos, l);
        const campo = TALLA_DE_PRENDA[p.nombre], k = l[0].rut + '|' + campo;
        if (campo && x.talla && (!tallas[k] || l[0].fecha >= tallas[k].fecha)) tallas[k] = { rut: l[0].rut, campo: campo, talla: x.talla, fecha: l[0].fecha };
      });
    });
  });
  insertarHistorial_(ctx, listos);
  // La última talla entregada completa la ficha del trabajador, si estaba vacía
  Object.keys(tallas).forEach(function (k) {
    const x = tallas[k], t = ctx.trab[x.rut];
    if (!t || t[x.campo]) return;
    t[x.campo] = x.talla;
    t.actualizado_en = new Date();
    Db.actualizar('Trabajadores', t);
  });
}

function codigoRopa_(ctx, x) {
  const k = 'ROPA|' + x.prenda, tipo = /ZAPATO|BOTA|CALZADO/.test(x.prenda) ? 'CALZADO' : 'ROPA';
  const v = ctx.vistas[k] = ctx.vistas[k] || { grupo: 'ROPA', clave: k, texto: x.prenda, filas: 0, exacta: false, sugerencia: null, codigo: valorEquivalencia_(ctx, k) || '' };
  v.filas++;
  // Se elige la familia (por ejemplo, CAMISA MEZCLILLA AZUL) y la talla decide el código
  const p = v.codigo && x.talla ? Db.leer('Productos').find(function (y) { return y.familia === v.codigo && y.talla === x.talla && y.activo; }) : null;
  if (p) return p.codigo;
  return productoHistorico_(ctx, ('H-' + aIdentificador_(x.prenda).slice(0, 12) + (x.talla ? '-' + aIdentificador_(x.talla) : '')).slice(0, 20),
    { descripcion: x.detalle + ' (REGISTRO ANTERIOR)', tipo: tipo, talla: x.talla, familia: x.prenda });
}

/* ============================================================
 * Revisión y corrección a mano
 * ============================================================ */

function revisionVista_(r) {
  const o = publico_(r);
  o.sugerencia = r.sugerencia || {};
  return o;
}

/** Filas que se resuelven con la misma respuesta: igual problema e igual nombre escrito. */
function grupoRevision_(r) {
  const c = r.sugerencia && r.sugerencia.codigo, x = r.datos_originales || {};
  return ['NO_ENCONTRADO', 'DUDOSO', 'BODEGA'].indexOf(c) >= 0 && !vacia_(x.trabajador) ? c + '|' + claveTexto_(x.trabajador) : '';
}

function migracionRevision_(sesion, d) {
  const todas = Db.leer(HOJA_REVISION), iguales = {}, motivos = {};
  todas.forEach(function (r) {
    if (r.estado !== REV.PENDIENTE) return;
    motivos[r.motivo] = (motivos[r.motivo] || 0) + 1;
    const g = grupoRevision_(r);
    if (g) iguales[g] = (iguales[g] || 0) + 1;
  });
  const estado = d.estado || REV.PENDIENTE;
  let l = todas.filter(function (r) { return r.estado === estado && (!d.hoja || r.hoja_origen === d.hoja) && (!d.motivo || r.motivo === d.motivo); }).map(function (r) {
    const o = revisionVista_(r);
    o.iguales = estado === REV.PENDIENTE ? iguales[grupoRevision_(r)] || 1 : 1;
    o.resumen = JSON.stringify(r.datos_originales);
    return o;
  });
  l = filtrarTexto_(l, d.texto, ['resumen', 'motivo']);
  const r = paginar_(l, d);
  r.filas.forEach(function (o) { delete o.resumen; });
  return Object.assign(r, { motivos: motivos });
}

/** Valida lo que escribió el usuario. */
function limpiarCorreccion_(v) {
  const c = {}, hay = function (k) { return v[k] !== undefined && v[k] !== null && v[k] !== ''; };
  if (hay('rut')) c.rut = trabajadorPorRut_(v.rut).rut;
  if (hay('codigo')) c.codigo = productoPorCodigo_(v.codigo).codigo;
  if (hay('cantidad')) c.cantidad = exigirCantidad_(v.cantidad);
  if (hay('bodega_destino')) c.bodega_destino = bodegaPorId_(v.bodega_destino, 'bodega_destino').id;
  if (hay('fecha')) {
    c.fecha = fechaOpcional_(v.fecha, 'fecha', 'La fecha');
    if (c.fecha > hoyIso() || c.fecha < '2010-01-01') throw errorCampo_('fecha', 'La fecha no es posible.');
  }
  if (hay('tipo')) {
    c.tipo = limpiarTexto(v.tipo, 20, true);
    if ([MOV.ENTREGA, MOV.TRASPASO, MOV.DEVOLUCION, MOV.INICIAL, MOV.COMPRA, MOV.BAJA].indexOf(c.tipo) < 0) throw errorCampo_('tipo', 'Tipo no válido.');
  }
  if (v.aceptar === true) c.aceptar = true;
  if (Array.isArray(v.reparto) && v.reparto.length) {
    c.reparto = v.reparto.slice(0, 20).map(function (r) { return { rut: trabajadorPorRut_(r.rut).rut, cantidad: exigirCantidad_(r.cantidad) }; });
    delete c.rut;
  }
  return c;
}

/** Vuelve a interpretar una fila en revisión con las correcciones, y la guarda si ya no tiene problemas. */
function migrarRevisada_(ctx, r, c) {
  const x = r.datos_originales, ref = r.hoja_origen + '!' + r.fila_origen;
  if (r.hoja_origen === PLANILLA.base) {
    const y = Object.assign({}, x, c);
    if (validarRut(y.rut) && ctx.trab[normalizarRut(y.rut)]) throw new Revision_('RUT_REPETIDO', { texto: 'Ya existe un trabajador con el RUT ' + formatoRut(y.rut) + '.' });
    const t = crearDesdeBase_(ctx, y);
    ctx.trab[t.rut] = t;
  } else if (r.hoja_origen === PLANILLA.stock) crearDesdeStock_(ctx, Object.assign({}, x, c));
  else insertarHistorial_(ctx, r.hoja_origen === PLANILLA.movs ? clasificarMov_(ctx, x, c, ref) : clasificarEntrega_(ctx, x, c, ref));
}

/**
 * d.id con d.valores corrige una fila; d.iguales aplica la misma persona o bodega a las que tienen el
 * mismo nombre escrito. d.descartar: la fila no se migra, pero queda registrada con su motivo.
 * d.reintentar: revisa otra vez todas las pendientes (por ejemplo, después de agregar trabajadores).
 */
function migracionCorregir_(sesion, d) {
  const todas = Db.leer(HOJA_REVISION), pendientes = todas.filter(function (r) { return r.estado === REV.PENDIENTE; });
  const cerrar = function (r, estado, c) {
    Object.assign(r, { estado: estado, correccion: c || null, usuario: sesion.email, actualizado_en: new Date() });
    Db.actualizar(HOJA_REVISION, r);
  };
  const datosCtx = { bodega_id: config_('migracion_bodega'), fecha_planilla: config_('migracion_fecha_planilla') };
  let hechas = 0;

  if (!d.reintentar) {
    const ids = Array.isArray(d.ids) ? d.ids.map(String) : [String(d.id || '')], elegidas = pendientes.filter(function (r) { return ids.indexOf(r.id) >= 0; });
    if (!elegidas.length) throw new ErrorApp('NO_ENCONTRADO', 'Esa fila ya no está pendiente.');
    if (d.descartar) {
      const motivo = exigirTexto_(d.motivo, 'motivo', 'el motivo', 200);
      elegidas.forEach(function (r) { cerrar(r, REV.DESCARTADA, { motivo: motivo }); });
      auditar_(sesion, 'migracion.descartar', HOJA_REVISION, elegidas[0].id, { filas: elegidas.map(function (r) { return r.id; }), motivo: motivo });
      return { descartadas: elegidas.length };
    }
    const v = d.valores && typeof d.valores === 'object' ? d.valores : {}, ctx = contextoMigracion_(sesion, datosCtx);
    silenciarAuditoria_(function () {
      elegidas.forEach(function (r) {
        const maestro = r.hoja_origen === PLANILLA.base || r.hoja_origen === PLANILLA.stock;
        const c = maestro ? soloTextos_(v) : limpiarCorreccion_(v);
        try { migrarRevisada_(ctx, r, c); } catch (e) {
          if (e instanceof Revision_) throw new ErrorApp('SIGUE_PENDIENTE', e.sug.texto || e.message, { motivo: e.codigo });
          throw e;
        }
        cerrar(r, REV.MIGRADA, c);
        hechas++;
      });
      const g = d.iguales ? grupoRevision_(elegidas[0]) : '';
      if (g) {
        const comun = limpiarCorreccion_({ rut: v.rut, bodega_destino: v.bodega_destino });
        pendientes.forEach(function (r) {
          if (r.estado !== REV.PENDIENTE || grupoRevision_(r) !== g) return;
          try { migrarRevisada_(ctx, r, comun); cerrar(r, REV.MIGRADA, comun); hechas++; } catch (e) { if (!(e instanceof Revision_)) throw e; }
        });
      }
    });
  } else {
    silenciarAuditoria_(function () {
      // Primero los maestros: al crear a una persona se destraban sus movimientos
      [[PLANILLA.base, PLANILLA.stock], [PLANILLA.movs], [PLANILLA.epp, PLANILLA.ropa]].forEach(function (hojas) {
        const ctx = contextoMigracion_(sesion, datosCtx);
        pendientes.filter(function (r) { return hojas.indexOf(r.hoja_origen) >= 0; }).forEach(function (r) {
          try { migrarRevisada_(ctx, r, {}); cerrar(r, REV.MIGRADA, {}); hechas++; } catch (e) {
            if (!(e instanceof Revision_) && !(e instanceof ErrorApp)) throw e;
            if (e instanceof Revision_ && r.motivo !== e.message) {
              r.motivo = e.message;
              r.sugerencia = Object.assign({ codigo: e.codigo }, e.sug);
              Db.actualizar(HOJA_REVISION, r);
            }
          }
        });
      });
    });
  }
  auditar_(sesion, d.reintentar ? 'migracion.reintentar' : 'migracion.corregir', HOJA_REVISION, d.reintentar ? '' : d.id || '', { migradas: hechas, valores: d.valores || null });
  return { migradas: hechas, pendientes: pendientes.filter(function (r) { return r.estado === REV.PENDIENTE; }).length };
}

function soloTextos_(v) {
  const c = {};
  ['rut', 'nombre', 'paterno', 'materno', 'cargo', 'sucursal', 'codigo', 'descripcion', 'tipo', 'unidad'].forEach(function (k) { if (v[k] !== undefined && v[k] !== '') c[k] = limpiarTexto(v[k], 150); });
  return c;
}

/* ============================================================
 * Reporte final y cuadratura
 * ============================================================ */

/**
 * Compara la hoja STOCK con el historial. stock_planilla = migrado + en revisión + descartado + diferencia.
 * La diferencia muestra dónde la planilla sumaba mal (por ejemplo, entregas anotadas en positivo).
 */
function cuadraturaMigracion_() {
  const g = {}, fila = function (c) {
    return g[c] || (g[c] = { codigo: c, descripcion: '', stock_planilla: null, migrado: 0, en_revision: 0, descartado: 0, diferencia: 0, saldo_inicial: 0 });
  };
  Db.leer(HOJA_CUADRATURA).forEach(function (x) { const r = fila(x.codigo); r.descripcion = x.descripcion; r.stock_planilla = (r.stock_planilla || 0) + x.stock_planilla; });
  Db.leer('Movimientos').forEach(function (m) {
    const deMovs = m.origen === 'MIGRACION' && m.ref_origen.indexOf(PLANILLA.movs) === 0, inicial = m.origen !== 'MIGRACION' && m.tipo === MOV.INICIAL;
    if (deMovs) fila(m.codigo_producto).migrado += [MOV.INICIAL, MOV.COMPRA, MOV.DEVOLUCION].indexOf(m.tipo) >= 0 ? m.cantidad : -m.cantidad;
    else if (inicial && g[m.codigo_producto]) g[m.codigo_producto].saldo_inicial += m.delta_stock;
  });
  Db.leer(HOJA_REVISION).forEach(function (r) {
    if (r.hoja_origen !== PLANILLA.movs || r.estado === REV.MIGRADA) return;
    const x = r.datos_originales || {}, n = Number(x.cantidad) || 0, c = normalizarCodigo(x.codigo);
    if (c) fila(c)[r.estado === REV.PENDIENTE ? 'en_revision' : 'descartado'] += n;
  });
  const filas = Object.keys(g).map(function (c) {
    const r = g[c];
    r.diferencia = (r.stock_planilla || 0) - r.migrado - r.en_revision - r.descartado;
    return r;
  }).sort(function (a, b) { return Math.abs(b.diferencia) - Math.abs(a.diferencia) || (a.codigo < b.codigo ? -1 : 1); });
  return { filas: filas, productos: filas.length, con_diferencia: filas.filter(function (r) { return r.diferencia; }).length };
}

function migracionReporte_() {
  const etapas = {}, motivos = {}, estados = {};
  Object.keys(etapasMigracion_()).forEach(function (k) { etapas[k] = estadoEtapa_(k); });
  Db.leer(HOJA_REVISION).forEach(function (r) {
    estados[r.estado] = (estados[r.estado] || 0) + 1;
    if (r.estado === REV.PENDIENTE) motivos[r.motivo] = (motivos[r.motivo] || 0) + 1;
  });
  return { etapas: etapas, bodega_id: config_('migracion_bodega'), fecha_planilla: config_('migracion_fecha_planilla'), revision: estados, motivos: motivos, cuadratura: cuadraturaMigracion_() };
}
