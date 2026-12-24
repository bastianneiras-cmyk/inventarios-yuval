/**
 * excel.js — Crea y lee archivos .xlsx y .csv, y crea .zip. Sin librerías externas.
 *
 * Los códigos y RUT se escriben como texto: así "078" no se convierte en 78.
 */
import { formatoFecha, formatoFechaHora } from '../shared/js/formato.js';

const utf8 = (s) => new TextEncoder().encode(s);

/* ============================================================
 * ZIP
 * ============================================================ */

let tablaCrc = null;
function crc32(u8) {
  tablaCrc = tablaCrc || Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = tablaCrc[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** archivos: [{ nombre, datos: Uint8Array | string }]. Sin comprimir: los PDF ya vienen comprimidos. */
export function crearZip(archivos, tipo = 'application/zip') {
  const partes = [], indice = [], f = new Date();
  const hora = (f.getHours() << 11) | (f.getMinutes() << 5) | (f.getSeconds() >> 1);
  const dia = ((f.getFullYear() - 1980) << 9) | ((f.getMonth() + 1) << 5) | f.getDate();
  let pos = 0;
  archivos.forEach((a) => {
    const datos = typeof a.datos === 'string' ? utf8(a.datos) : a.datos, nombre = utf8(a.nombre), crc = crc32(datos);
    const comun = (dv, i) => { // versión, UTF-8, sin comprimir, fecha, CRC, tamaños y largo del nombre
      [[20, 2], [0x0800, 2], [0, 2], [hora, 2], [dia, 2], [crc, 4], [datos.length, 4], [datos.length, 4], [nombre.length, 2]].forEach(([v, n]) => {
        if (n === 2) dv.setUint16(i, v, true); else dv.setUint32(i, v, true);
        i += n;
      });
    };
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    comun(local, 4);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    comun(central, 6);
    central.setUint32(42, pos, true);
    partes.push(local.buffer, nombre, datos);
    indice.push(central.buffer, nombre);
    pos += 30 + nombre.length + datos.length;
  });
  const largo = indice.reduce((n, x) => n + x.byteLength, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, archivos.length, true);
  fin.setUint16(10, archivos.length, true);
  fin.setUint32(12, largo, true);
  fin.setUint32(16, pos, true);
  return new Blob([...partes, ...indice, fin.buffer], { type: tipo });
}

/** Devuelve una función que entrega el texto de un archivo del ZIP, o ''. */
function abrirZip(buffer) {
  const dv = new DataView(buffer);
  let fin = buffer.byteLength - 22;
  while (fin >= 0 && dv.getUint32(fin, true) !== 0x06054b50) fin--;
  if (fin < 0) throw new Error('El archivo no es un Excel válido (.xlsx).');
  const entradas = {};
  let p = dv.getUint32(fin + 16, true);
  for (let i = dv.getUint16(fin + 10, true); i > 0; i--) {
    const nombre = new TextDecoder().decode(new Uint8Array(buffer, p + 46, dv.getUint16(p + 28, true)));
    entradas[nombre] = { metodo: dv.getUint16(p + 10, true), largo: dv.getUint32(p + 20, true), pos: dv.getUint32(p + 42, true) };
    p += 46 + dv.getUint16(p + 28, true) + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return async (nombre) => {
    const e = entradas[nombre];
    if (!e) return '';
    const inicio = e.pos + 30 + dv.getUint16(e.pos + 26, true) + dv.getUint16(e.pos + 28, true);
    const datos = new Uint8Array(buffer, inicio, e.largo);
    if (e.metodo === 0) return new TextDecoder().decode(datos);
    if (!('DecompressionStream' in window)) throw new Error('Este navegador no puede leer Excel. Guarda el archivo como CSV.');
    return new Response(new Blob([datos]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

/* ============================================================
 * Crear .xlsx y .csv
 * ============================================================ */

// eslint-disable-next-line no-control-regex
const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const letra = (n) => (n < 26 ? '' : letra(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + n % 26);
const ESTILO = { txt: 1, num: 2, clp: 3, fecha: 4, fechahora: 5 };

/** 'dd-mm-aaaa hh:mm' → número de serie de Excel. */
function serieExcel(texto) {
  const m = /^(\d{2})-(\d{2})-(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(texto);
  return m ? Date.UTC(m[3], m[2] - 1, m[1], m[4] || 0, m[5] || 0) / 86400000 + 25569 : null;
}

function celda(v, tipo, ref) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') v = v ? 'SI' : 'NO';
  if ((tipo === 'num' || tipo === 'clp') && Number.isFinite(Number(v))) return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${Number(v)}</v></c>`;
  if (tipo === 'fecha' || tipo === 'fechahora') {
    const n = serieExcel(tipo === 'fecha' ? formatoFecha(v) : formatoFechaHora(v));
    if (n !== null) return `<c r="${ref}" s="${ESTILO[tipo]}"><v>${n}</v></c>`;
  }
  return `<c r="${ref}" s="1" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
}

/** columnas: [{ titulo, tipo, valor(fila) }] */
export function crearXlsx(nombreHoja, columnas, filas) {
  const ultima = letra(columnas.length - 1);
  const anchos = columnas.map((c) => Math.min(48, Math.max(c.titulo.length + 4, ...filas.slice(0, 300).map((f) => String(c.valor(f) ?? '').length + 2), 8)));
  const hoja = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.tipo === 'fecha' ? 12 : c.tipo === 'fechahora' ? 17 : anchos[i]}" customWidth="1"/>`).join('')}</cols><sheetData>` +
    `<row r="1">${columnas.map((c, i) => `<c r="${letra(i)}1" s="6" t="inlineStr"><is><t>${xml(c.titulo)}</t></is></c>`).join('')}</row>` +
    filas.map((f, n) => `<row r="${n + 2}">${columnas.map((c, i) => celda(c.valor(f), c.tipo || 'txt', letra(i) + (n + 2))).join('')}</row>`).join('') +
    `</sheetData><autoFilter ref="A1:${ultima}${filas.length + 1}"/></worksheet>`;
  const estilos = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/><numFmt numFmtId="165" formatCode="dd\\-mm\\-yyyy"/><numFmt numFmtId="166" formatCode="dd\\-mm\\-yyyy\\ hh:mm"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF32312E"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="7">${[0, 49, 3, 164, 165, 166].map((n) => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006', M = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const cabeza = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return crearZip([
    { nombre: '[Content_Types].xml', datos: `${cabeza}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${M}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${M}worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${M}styles+xml"/></Types>` },
    { nombre: '_rels/.rels', datos: `${cabeza}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { nombre: 'xl/workbook.xml', datos: `${cabeza}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets><sheet name="${xml(nombreHoja.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { nombre: 'xl/_rels/workbook.xml.rels', datos: `${cabeza}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>` },
    { nombre: 'xl/styles.xml', datos: estilos },
    { nombre: 'xl/worksheets/sheet1.xml', datos: hoja }
  ], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/** CSV con punto y coma y marca UTF-8, como lo espera Excel en Chile. */
export function crearCsv(columnas, filas) {
  const texto = (v, tipo) => {
    let s = v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? 'SI' : 'NO') : tipo === 'fecha' ? formatoFecha(v) : tipo === 'fechahora' ? formatoFechaHora(v) : String(v);
    if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s; // que Excel no lo tome como fórmula
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lineas = [columnas.map((c) => texto(c.titulo)), ...filas.map((f) => columnas.map((c) => texto(c.valor(f), c.tipo)))];
  return new Blob(['\ufeff' + lineas.map((l) => l.join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

/* ============================================================
 * Leer .xlsx y .csv
 * ============================================================ */

/** Primera hoja del archivo como matriz. Los números de Excel llegan como número y el resto como texto. */
export async function leerArchivo(archivo) {
  if (archivo.size > 10 * 1024 * 1024) throw new Error('El archivo supera 10 MB.');
  const buffer = await archivo.arrayBuffer();
  const inicio = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (inicio[0] === 0x50 && inicio[1] === 0x4b) return leerXlsx(buffer);
  if (inicio[0] === 0xd0 && inicio[1] === 0xcf) throw new Error('Es un Excel antiguo (.xls) o con contraseña. Guárdalo como .xlsx sin contraseña.');
  let texto;
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    texto = new TextDecoder('windows-1252').decode(buffer); // CSV guardado por Excel en Windows
  }
  return leerCsv(texto);
}

export function leerCsv(texto) {
  const primera = texto.replace(/^\ufeff/, '').split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].reduce((a, b) => (primera.split(b).length > primera.split(a).length ? b : a));
  const filas = [];
  let fila = [], campo = '', comillas = false;
  const t = texto.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') comillas = false; else campo += c;
    } else if (c === '"' && campo === '') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo.replace(/\r$/, '')); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

async function leerXlsx(buffer) {
  const libro = await abrirLibro(buffer);
  return libro.hoja(libro.nombres[0]);
}

/** Varias hojas de un Excel: { hojas: { nombre: matriz }, modificado: 'yyyy-MM-dd' o '' }. usar(nombre) dice cuáles leer. */
export async function leerHojas(archivo, usar) {
  if (archivo.size > 20 * 1024 * 1024) throw new Error('El archivo supera 20 MB.');
  const buffer = await archivo.arrayBuffer(), inicio = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (inicio[0] !== 0x50 || inicio[1] !== 0x4b) throw new Error('El archivo debe ser un Excel .xlsx sin contraseña.');
  const libro = await abrirLibro(buffer), hojas = {};
  for (const n of libro.nombres.filter(usar)) hojas[n] = await libro.hoja(n);
  return { hojas, modificado: libro.modificado };
}

/** { nombres, modificado, hoja(nombre) → matriz } */
async function abrirLibro(buffer) {
  const leer = abrirZip(buffer);
  const doc = async (nombre) => new DOMParser().parseFromString(await leer(nombre) || '<vacio/>', 'application/xml');
  const libro = await doc('xl/workbook.xml'), rels = await doc('xl/_rels/workbook.xml.rels');
  const todas = [...libro.getElementsByTagNameNS('*', 'sheet')];
  if (!todas.length) throw new Error('El archivo no tiene hojas.');
  const abrirHoja = (nombre) => {
    const idRel = todas.find((x) => x.getAttribute('name') === nombre).getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = [...rels.getElementsByTagNameNS('*', 'Relationship')].find((r) => r.getAttribute('Id') === idRel);
    const destino = rel ? rel.getAttribute('Target') : 'worksheets/sheet1.xml';
    return doc(destino.startsWith('/') ? destino.slice(1) : 'xl/' + destino);
  };

  // Texto de una celda o cadena: une los tramos con formato y omite la guía fonética
  const textoDe = (n) => [...n.getElementsByTagNameNS('*', 't')].filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  const compartidos = [...(await doc('xl/sharedStrings.xml')).getElementsByTagNameNS('*', 'si')].map(textoDe);
  const modificado = ((await doc('docProps/core.xml')).getElementsByTagNameNS('*', 'modified')[0]?.textContent || '').slice(0, 10);
  return { nombres: todas.map((x) => x.getAttribute('name')), modificado, hoja: async (nombre) => matrizDe(await abrirHoja(nombre), compartidos, textoDe) };
}

function matrizDe(hoja, compartidos, textoDe) {
  const filas = [];
  for (const r of hoja.getElementsByTagNameNS('*', 'row')) {
    const fila = [];
    for (const c of r.getElementsByTagNameNS('*', 'c')) {
      const col = (c.getAttribute('r') || '').replace(/\d/g, '');
      const i = col ? [...col].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : fila.length;
      const tipo = c.getAttribute('t'), v = c.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
      if (tipo === 's') fila[i] = compartidos[Number(v)] ?? '';
      else if (tipo === 'inlineStr') fila[i] = textoDe(c);
      else if (tipo === 'b') fila[i] = v === '1' ? 'SI' : 'NO';
      else if (tipo === 'str' || tipo === 'd') fila[i] = v;
      else if (tipo === 'e') fila[i] = '';
      else fila[i] = v === '' ? '' : Number(v);
    }
    filas[Number(r.getAttribute('r') || filas.length + 1) - 1] = Array.from(fila, (x) => x ?? '');
  }
  return Array.from(filas, (f) => f || []);
}

/** Número de serie de Excel → 'yyyy-MM-dd'. */
export function fechaDeExcel(n) {
  return new Date(Math.round((n - 25569) * 86400) * 1000).toISOString().slice(0, 10);
}
