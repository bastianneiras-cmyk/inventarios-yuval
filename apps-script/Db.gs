/**
 * Db.gs — Acceso a las hojas como listas de objetos.
 *
 * - Cada ejecución lee cada hoja una sola vez.
 * - Las escrituras quedan en memoria y se hacen todas juntas en Db.confirmar(). Si una regla de
 *   negocio falla antes, no se escribió nada: cada operación es "todo o nada".
 * - Si Google se cae a mitad de confirmar(), queda una marca. La siguiente escritura la detecta
 *   (Db.recuperar), borra las filas a medio escribir y el sistema recalcula los saldos del libro.
 *
 * El almacén es intercambiable: las pruebas usan uno en memoria y nunca tocan los datos reales.
 */

const Db = (function () {
  // Una lectura aparte tarda más o menos lo mismo que leer estas celdas de una vez (estimación para Google)
  const COSTO_LECTURA = 13000;
  let almacen = null;
  let memo = {};
  let nuevos = {};
  let cambiados = {};

  function alm() {
    if (!almacen) almacen = almacenSheets_();
    return almacen;
  }

  function columnas(nombre) {
    const c = ESQUEMA[nombre];
    if (!c) throw new Error('Hoja desconocida en el esquema: ' + nombre);
    return c;
  }

  function indice(nombre, columna) {
    const i = columnas(nombre).findIndex(function (c) { return c[0] === columna; });
    if (i < 0) throw new Error('Columna desconocida: ' + nombre + '.' + columna);
    return i;
  }

  function aObjetos(nombre, filas, primera) {
    const cols = columnas(nombre);
    return filas.map(function (f, i) {
      const o = deFila_(cols, f);
      o._fila = primera + i;
      return o;
    });
  }

  /** Todas las filas de la hoja, incluidas las que esperan confirmar(). */
  function leer(nombre) {
    if (memo[nombre]) return memo[nombre];
    const n = alm().ultimaFila(nombre) - 1;
    const filas = n > 0 ? alm().leer(nombre, 2, 1, n, columnas(nombre).length) : [];
    memo[nombre] = aObjetos(nombre, filas, 2).concat(nuevos[nombre] || []);
    return memo[nombre];
  }

  /**
   * Lee las filas indicadas (posición desde 0, en orden) agrupándolas en pocas lecturas: junta las que
   * están cerca y trae de paso las del medio. fn(filas, primera) recibe cada grupo. Devuelve false, sin
   * leer nada, si sale más barato leer la hoja entera.
   */
  function leerFilas(nombre, posiciones, total, col, ancho, fn) {
    const salto = Math.max(10, Math.floor(COSTO_LECTURA / ancho)), tramos = [];
    posiciones.forEach(function (i) {
      const t = tramos[tramos.length - 1];
      if (t && i - t.hasta <= salto) t.hasta = i;
      else tramos.push({ desde: i, hasta: i });
    });
    const celdas = tramos.reduce(function (s, t) { return s + (t.hasta - t.desde + 1) * ancho; }, 0);
    if (tramos.length > 1 && celdas + tramos.length * COSTO_LECTURA > total * ancho + COSTO_LECTURA) return false;
    tramos.forEach(function (t) { fn(alm().leer(nombre, t.desde + 2, col, t.hasta - t.desde + 1, ancho), t.desde + 2); });
    return true;
  }

  /** Posiciones de las filas cuyo valor en la columna cumple la condición, leyendo solo esa columna. */
  function posiciones(nombre, columna, total, cumple) {
    const r = [];
    alm().leer(nombre, 2, indice(nombre, columna) + 1, total, 1).forEach(function (f, i) { if (cumple(f[0])) r.push(i); });
    return r;
  }

  /** Filas donde columna = valor (o uno de una lista de valores), sin leer la hoja completa. */
  function buscar(nombre, columna, valor) {
    const buscados = {};
    [].concat(valor).forEach(function (v) { buscados[String(v)] = true; });
    const cumple = function (v) { return buscados[String(v)] === true; };
    const coincide = function (o) { return cumple(o[columna]); };
    if (memo[nombre]) return memo[nombre].filter(coincide);
    const pendientes = (nuevos[nombre] || []).filter(coincide);
    const n = alm().ultimaFila(nombre) - 1;
    if (n < 1) return pendientes;
    let res = [];
    const leidas = leerFilas(nombre, posiciones(nombre, columna, n, cumple), n, 1, columnas(nombre).length,
      function (filas, primera) { res = res.concat(aObjetos(nombre, filas, primera)); });
    return leidas ? res.filter(coincide).concat(pendientes) : leer(nombre).filter(coincide);
  }

  /** Columnas contiguas (desde … hasta) de las filas con fecha >= minimo. Para resúmenes del mes. */
  function leerRecientes(nombre, desde, hasta, columnaFecha, minimo) {
    const a = indice(nombre, desde), cols = columnas(nombre).slice(a, indice(nombre, hasta) + 1);
    const n = alm().ultimaFila(nombre) - 1;
    if (n < 1) return [];
    let res = [];
    const agregar = function (filas) { res = res.concat(filas.map(function (f) { return deFila_(cols, f); })); };
    const reciente = function (v) { return !!v && new Date(v) >= minimo; };
    if (!leerFilas(nombre, posiciones(nombre, columnaFecha, n, reciente), n, a + 1, cols.length, agregar)) {
      agregar(alm().leer(nombre, 2, a + 1, n, cols.length));
    }
    return res.filter(function (o) { return reciente(o[columnaFecha]); });
  }
  function insertar(nombre, obj) {
    columnas(nombre);
    (nuevos[nombre] = nuevos[nombre] || []).push(obj);
    if (memo[nombre]) memo[nombre].push(obj);
    return obj;
  }

  /** Marca para reescribir un objeto leído. Si todavía no se escribe, basta con haberlo modificado. */
  function actualizar(nombre, obj) {
    if (!obj._fila) {
      if ((nuevos[nombre] || []).indexOf(obj) < 0) throw new Error('Db.actualizar requiere un objeto leído de ' + nombre);
      return obj;
    }
    (cambiados[nombre] = cambiados[nombre] || {})[obj._fila] = obj;
    return obj;
  }

  /** Escribe todo lo pendiente: primero filas nuevas (reversibles) y después las modificadas. */
  function confirmar() {
    const conNuevos = Object.keys(nuevos).filter(function (n) { return nuevos[n].length; });
    const conCambios = Object.keys(cambiados);
    if (!conNuevos.length && !conCambios.length) return;

    const inicio = {};
    conNuevos.forEach(function (n) { inicio[n] = alm().ultimaFila(n); });
    alm().marcar(inicio);

    conNuevos.forEach(function (n) {
      const cols = columnas(n);
      alm().escribir(n, inicio[n] + 1, nuevos[n].map(function (o) { return aFila_(cols, o); }), true);
      nuevos[n].forEach(function (o, i) { o._fila = inicio[n] + 1 + i; });
    });
    conCambios.forEach(function (n) {
      const cols = columnas(n);
      const filas = Object.keys(cambiados[n]).map(Number).sort(function (a, b) { return a - b; });
      // Agrupa filas contiguas para escribir con menos llamadas
      let bloque = [];
      filas.forEach(function (f, i) {
        bloque.push(aFila_(cols, cambiados[n][f]));
        if (filas[i + 1] !== f + 1) {
          alm().escribir(n, f - bloque.length + 1, bloque, false);
          bloque = [];
        }
      });
    });
    alm().vaciar();
    alm().marcar(null);
    nuevos = {};
    cambiados = {};
  }

  /** Olvida lo leído y lo pendiente. */
  function descartar() {
    memo = {};
    nuevos = {};
    cambiados = {};
  }

  /** Revierte una escritura interrumpida. Devuelve true si hubo que revertir. */
  function recuperar() {
    const marca = alm().marca();
    if (!marca) return false;
    descartar();
    Object.keys(marca).forEach(function (n) { alm().borrarDesde(n, marca[n] + 1); });
    return true;
  }

  function terminarRecuperacion() {
    alm().marcar(null);
  }

  /** Cambia el almacén (pruebas). Devuelve el anterior. */
  function usar(nuevo) {
    const previo = almacen;
    almacen = nuevo;
    descartar();
    return previo;
  }

  return {
    leer: leer, buscar: buscar, leerRecientes: leerRecientes, insertar: insertar, actualizar: actualizar,
    confirmar: confirmar, descartar: descartar, recuperar: recuperar,
    terminarRecuperacion: terminarRecuperacion, usar: usar
  };
})();

/* ============================================================
 * Almacenes
 * ============================================================ */

/** Almacén real: el Google Sheet. */
function almacenSheets_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SPREADSHEET_ID');
  const libro = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!libro) throw new ErrorApp('SIN_CONFIG', 'El sistema no está configurado (falta SPREADSHEET_ID).');
  const hojas = {};

  function hoja(nombre) {
    if (hojas[nombre]) return hojas[nombre];
    const h = libro.getSheetByName(nombre);
    if (!h) throw new ErrorApp('SIN_CONFIG', 'Falta la hoja ' + nombre + '. Ejecuta "Configurar" desde el menú Inventarios.');
    hojas[nombre] = h;
    return h;
  }

  return {
    ultimaFila: function (n) { return hoja(n).getLastRow(); },
    leer: function (n, fila, col, nf, nc) { return hoja(n).getRange(fila, col, nf, nc).getValues(); },
    escribir: function (n, fila, matriz, conFormato) {
      const h = hoja(n);
      const faltan = fila + matriz.length - 1 - h.getMaxRows();
      if (faltan > 0) h.insertRowsAfter(h.getMaxRows(), faltan + 500);
      const r = h.getRange(fila, 1, matriz.length, matriz[0].length);
      if (conFormato) {
        const f = ESQUEMA[n].map(function (c) { return FORMATOS[c[1]]; });
        r.setNumberFormats(matriz.map(function () { return f; }));
      }
      r.setValues(matriz);
    },
    borrarDesde: function (n, fila) {
      const h = hoja(n);
      const ultima = h.getLastRow();
      if (ultima >= fila) h.getRange(fila, 1, ultima - fila + 1, h.getLastColumn()).clearContent();
    },
    marca: function () {
      const m = props.getProperty('TX_ABIERTA');
      return m ? JSON.parse(m) : null;
    },
    marcar: function (m) {
      if (m) props.setProperty('TX_ABIERTA', JSON.stringify(m));
      else props.deleteProperty('TX_ABIERTA');
    },
    vaciar: function () { SpreadsheetApp.flush(); }
  };
}

/** Almacén en memoria para las pruebas. fallarEn = N° de escritura que lanza un error. */
function almacenMemoria_() {
  const hojas = {};
  Object.keys(ESQUEMA).forEach(function (n) { hojas[n] = [ESQUEMA[n].map(function (c) { return c[0]; })]; });
  let marca = null;
  const a = {
    escrituras: 0,
    fallarEn: 0,
    lecturas: 0, // en Google, lo lento es leer: se cuentan las lecturas y las celdas
    celdas: 0,
    ultimaFila: function (n) { return hojas[n].length; },
    leer: function (n, fila, col, nf, nc) {
      a.lecturas++;
      a.celdas += nf * nc;
      return hojas[n].slice(fila - 1, fila - 1 + nf).map(function (f) { return f.slice(col - 1, col - 1 + nc); });
    },
    escribir: function (n, fila, matriz) {
      a.escrituras++;
      if (a.fallarEn && a.escrituras === a.fallarEn) throw new Error('Falla simulada de Google Sheets');
      matriz.forEach(function (f, i) {
        hojas[n][fila - 1 + i] = f.map(function (v) { return typeof v === 'string' && v.charAt(0) === "'" ? v.slice(1) : v; });
      });
    },
    borrarDesde: function (n, fila) { hojas[n].length = Math.min(hojas[n].length, fila - 1); },
    marca: function () { return marca; },
    marcar: function (m) { marca = m ? JSON.parse(JSON.stringify(m)) : null; },
    vaciar: function () {}
  };
  return a;
}

/* ============================================================
 * Conversión fila ↔ objeto
 * ============================================================ */

function deFila_(cols, fila) {
  const o = {};
  for (let i = 0; i < cols.length; i++) {
    const v = fila[i];
    const vacio = v === '' || v === null || v === undefined;
    switch (cols[i][1]) {
      case 'num':
      case 'clp':
        o[cols[i][0]] = vacio ? null : Number(v);
        break;
      case 'bool':
        o[cols[i][0]] = v === true || ['TRUE', 'VERDADERO', 'SI', 'SÍ'].indexOf(String(v).toUpperCase()) >= 0;
        break;
      case 'ts': {
        const d = v instanceof Date ? v : (vacio ? null : new Date(v));
        o[cols[i][0]] = d && !isNaN(d.getTime()) ? d : null;
        break;
      }
      case 'fecha':
        o[cols[i][0]] = v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : (vacio ? '' : String(v));
        break;
      case 'json':
        try { o[cols[i][0]] = vacio ? null : JSON.parse(v); } catch (e) { o[cols[i][0]] = null; }
        break;
      default:
        o[cols[i][0]] = vacio ? '' : String(v);
    }
  }
  return o;
}

function aFila_(cols, o) {
  return cols.map(function (c) {
    const v = o[c[0]];
    if (v === null || v === undefined || v === '') return c[1] === 'bool' ? false : '';
    switch (c[1]) {
      case 'num':
      case 'clp': return Number(v);
      case 'bool': return v === true;
      case 'ts': return v instanceof Date ? v : new Date(v);
      case 'json': return JSON.stringify(v);
      default: return textoSeguroCelda_(String(v));
    }
  });
}

/** Evita que un texto escrito por un usuario se interprete como fórmula. */
function textoSeguroCelda_(s) {
  return /^[=+']/.test(s) ? "'" + s : s;
}

/** Copia para enviar al cliente: sin _fila ni campos excluidos, fechas en ISO. */
function publico_(o, excluir) {
  const r = {};
  Object.keys(o).forEach(function (k) {
    if (k.charAt(0) === '_' || (excluir && excluir.indexOf(k) >= 0)) return;
    r[k] = o[k] instanceof Date ? o[k].toISOString() : o[k];
  });
  return r;
}
