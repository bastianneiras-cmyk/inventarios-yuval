/**
 * pdf-acta.js — Acta en PDF, tamaño carta. La usan el móvil y la web.
 *
 * Se arma solo con la copia congelada que devuelve el servidor (acta.datos) y la firma. El primer PDF
 * se guarda en Drive y desde entonces siempre se descarga ese mismo archivo.
 */
import { base64ABlob, cargarLibreria } from './dom.js';
import { llamar } from './api.js';
import { qrEnPdf } from './codigos.js';
import { formatoFecha, formatoFechaHora, formatoRut, formatoClp } from './formato.js';

export const TITULOS = {
  ENTREGA: 'Acta de Entrega de EPP y Ropa de Trabajo',
  'DEVOLUCIÓN': 'Acta de Devolución',
  TRASPASO: 'Guía de Traspaso',
  COMPRA: 'Comprobante de Ingreso de Compra',
  BAJA: 'Acta de Baja',
  FINIQUITO: 'Acta de Cierre por Finiquito'
};

const ROJO = [200, 16, 46], LINEA = [205, 211, 216];
export const GRIS = [42, 46, 51], SUAVE = [98, 106, 115];
export const MARGEN = 16, ANCHO = 215.9, ALTO = 279.4, UTIL = ANCHO - MARGEN * 2;

let logo = null;
async function cargarLogo() {
  if (logo) return logo;
  const r = await fetch(new URL('../img/logo-yuval.png', import.meta.url));
  logo = await blobABase64(await r.blob());
  return logo;
}

export function blobABase64(blob) {
  return new Promise((ok) => {
    const l = new FileReader();
    l.onload = () => ok(l.result);
    l.readAsDataURL(blob);
  });
}

/** La página pública lee el código después de #, que no viaja al servidor web. */
export function urlVerificacion(token) {
  return new URL('../../web/verificar.html', import.meta.url).href + '#' + token;
}

export function nombreArchivo(acta) {
  return `Acta_${String(acta.n_acta).padStart(6, '0')}_${acta.tipo.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.pdf`;
}

/* ---------- Piezas comunes a todos los documentos (también las usa web/pdf-cargos.js) ---------- */

/** Texto que entra en el ancho dado, cortado con puntos suspensivos si no cabe. */
export function recortar(doc, texto, ancho) {
  let t = String(texto || '');
  if (doc.getTextWidth(t) <= ancho) return t;
  while (t && doc.getTextWidth(t + '...') > ancho) t = t.slice(0, -1);
  return t + '...';
}

export async function nuevoDocumento() {
  await cargarLibreria('jspdf');
  await cargarLibreria('jspdf-autotable');
  return new jspdf.jsPDF({ unit: 'mm', format: 'letter', compress: true });
}

/** Logo, empresa, título y, a la derecha, número y fecha. */
export async function encabezado(doc, { empresa, titulo, numero, fecha }) {
  doc.addImage(await cargarLogo(), 'PNG', MARGEN, 12, 42, 17.15, 'logo', 'FAST');
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...GRIS);
  doc.text(empresa.razon_social, ANCHO - MARGEN, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...SUAVE);
  doc.text('RUT ' + formatoRut(empresa.rut), ANCHO - MARGEN, 20.5, { align: 'right' });
  doc.setDrawColor(...ROJO).setLineWidth(0.8).line(MARGEN, 33, ANCHO - MARGEN, 33);

  doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(...GRIS);
  doc.text(titulo, MARGEN, 42);
  doc.setFontSize(13).setTextColor(...ROJO);
  if (numero) doc.text(numero, ANCHO - MARGEN, 42, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(...SUAVE);
  if (fecha) doc.text(fecha, ANCHO - MARGEN, 47, { align: 'right' });
}

/** Datos en dos columnas: [[nombre, valor]]. Devuelve la altura siguiente. */
export function datosEnColumnas(doc, pares, y) {
  pares.forEach(([nombre, valor], i) => {
    const x = MARGEN + (i % 2) * (UTIL / 2);
    const fila = y + Math.floor(i / 2) * 9.5;
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...SUAVE).text(nombre, x, fila);
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...GRIS).text(recortar(doc, valor, UTIL / 2 - 4), x, fila + 4.3);
  });
  return y + Math.ceil(pares.length / 2) * 9.5 + 1;
}

/** cols: [[título, (fila) => valor, estilo]]. Devuelve la altura siguiente. */
export function tablaPdf(doc, cols, filas, y, estilos) {
  doc.autoTable({
    startY: y, margin: { left: MARGEN, right: MARGEN, top: 18, bottom: 18 }, theme: 'grid',
    head: [cols.map((c) => c[0])], body: filas.map((l) => cols.map((c) => String(c[1](l) ?? ''))),
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 1.8, textColor: GRIS, lineColor: LINEA, lineWidth: 0.2, overflow: 'linebreak', ...estilos },
    headStyles: { fillColor: GRIS, textColor: 255, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, c[2]])),
    didParseCell: (c) => { if (c.section === 'head' && cols[c.column.index][2].halign) c.cell.styles.halign = cols[c.column.index][2].halign; }
  });
  return doc.lastAutoTable.finalY + 6;
}

export function piePaginas(doc, texto) {
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i).setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...SUAVE);
    doc.text(texto, MARGEN, ALTO - 9);
    doc.text(`Página ${i} de ${paginas}`, ANCHO - MARGEN, ALTO - 9, { align: 'right' });
  }
}

/* ---------- Acta ---------- */

function datosGenerales(a, d) {
  const t = d.trabajador;
  if (t) {
    return [
      ['Trabajador', t.nombre], ['RUT', formatoRut(t.rut)], ['Cargo', t.cargo], ['Sucursal / centro', t.sucursal],
      ['Supervisor', t.supervisor], ['Bodega', d.bodega]
    ];
  }
  if (a.tipo === 'TRASPASO') {
    return [['Bodega de origen', d.bodega], ['Bodega de destino', d.bodega_destino], ['Transporta', a.transportista], ['N° de guía', a.n_guia]];
  }
  return [['Bodega', d.bodega], ['Registrado por', d.entrega]];
}

/** Columnas de la tabla: solo las que tienen algún dato. */
function columnas(a, lineas) {
  const conValor = a.tipo === 'COMPRA' && lineas.some((l) => l.valor_unitario);
  return [
    ['Código', (l) => l.codigo, { cellWidth: 17 }],
    ['Descripción', (l) => l.descripcion, {}],
    lineas.some((l) => l.talla) && ['Talla', (l) => l.talla, { cellWidth: 15 }],
    lineas.some((l) => l.n_serie) && ['N° de serie', (l) => l.n_serie, { cellWidth: 32 }],
    ['Cant.', (l) => l.cantidad, { cellWidth: 14, halign: 'right' }],
    a.tipo !== 'TRASPASO' && ['Estado', (l) => l.estado_item, { cellWidth: 23 }],
    a.tipo === 'ENTREGA' && lineas.some((l) => l.fecha_devolucion) && ['Devolver el', (l) => formatoFecha(l.fecha_devolucion), { cellWidth: 23 }],
    conValor && ['Valor unit.', (l) => (l.valor_unitario ? formatoClp(l.valor_unitario) : ''), { cellWidth: 24, halign: 'right' }]
  ].filter(Boolean);
}

/**
 * Genera el PDF. acta: respuesta de acta.registrar o acta.obtener. firma: data URL PNG, opcional.
 * Devuelve un Blob.
 */
export async function crearPdfActa(acta, firma) {
  const doc = await nuevoDocumento();
  const d = acta.datos, lineas = d.lineas;
  const titulo = TITULOS[acta.tipo] || 'Acta';
  const numero = 'N° ' + String(acta.n_acta).padStart(6, '0');
  doc.setProperties({ title: `${titulo} ${numero}`, author: d.empresa.nombre });
  await encabezado(doc, { empresa: d.empresa, titulo, numero, fecha: 'Fecha y hora: ' + formatoFechaHora(acta.fecha) });
  let y = datosEnColumnas(doc, datosGenerales(acta, d).filter((x) => x[1]), 54);
  if (lineas.length) y = tablaPdf(doc, columnas(acta, lineas), lineas, y);

  /* Observación y declaración */
  const parrafo = (texto, tamano) => {
    doc.setFont('helvetica', 'normal').setFontSize(tamano).setTextColor(...GRIS);
    const l = doc.splitTextToSize(texto, UTIL);
    const alto = l.length * tamano * 0.42;
    if (y + alto > ALTO - 20) { doc.addPage(); y = 20; }
    doc.text(l, MARGEN, y + 3);
    y += alto + 5;
  };
  const total = lineas.reduce((n, l) => n + l.cantidad, 0);
  parrafo((lineas.length ? `Total: ${total} ${total === 1 ? 'unidad' : 'unidades'} en ${lineas.length} ${lineas.length === 1 ? 'línea' : 'líneas'}.`
    : 'No se registraron elementos en esta acta.') + (acta.comentario ? ' Observación: ' + acta.comentario : ''), 9);
  if (acta.tipo === 'ENTREGA' && d.declaracion) parrafo(d.declaracion, 9.5);
  if (acta.n_formulario_papel) parrafo(`Firmado en el formulario en papel N° ${acta.n_formulario_papel}. La foto del documento queda guardada con el acta.`, 9);

  /* Firmas y QR: siempre juntos en la misma página */
  const altoFirmas = 46;
  if (y + altoFirmas > ALTO - 16) { doc.addPage(); y = 20; }
  const anchoFirma = 62, base = y + 27;
  const firmante = d.trabajador ? ['Firma del trabajador', d.trabajador.nombre, formatoRut(d.trabajador.rut)]
    : acta.tipo === 'TRASPASO' ? ['Recibe en destino', d.bodega_destino, ''] : null;
  const pie = (x, [rotulo, nombre, rut]) => {
    doc.setDrawColor(...GRIS).setLineWidth(0.3).line(x, base, x + anchoFirma, base);
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(...GRIS).text(recortar(doc, nombre, anchoFirma), x, base + 4);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...SUAVE).text([rotulo, rut].filter(Boolean).join(' · '), x, base + 8);
  };
  if (firma && firmante) {
    const p = doc.getImageProperties(firma);
    const f = Math.min((anchoFirma - 4) / p.width, 23 / p.height);
    doc.addImage(firma, 'PNG', MARGEN + (anchoFirma - p.width * f) / 2, base - 1 - p.height * f, p.width * f, p.height * f, 'firma', 'FAST');
  }
  if (firmante) pie(MARGEN, firmante);
  const quien = { 'DEVOLUCIÓN': 'Recibe', FINIQUITO: 'Recibe', COMPRA: 'Registra', BAJA: 'Registra', TRASPASO: 'Despacha' }[acta.tipo] || 'Entrega';
  pie(firmante ? MARGEN + anchoFirma + 8 : MARGEN, [quien, d.entrega, '']);

  const lado = 27, xQr = ANCHO - MARGEN - lado;
  await qrEnPdf(doc, urlVerificacion(acta.token_verificacion), xQr, y, lado, 'M');
  doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...SUAVE);
  doc.text('Escanea para verificar', xQr + lado / 2, y + lado + 4, { align: 'center' });
  doc.text('esta acta', xQr + lado / 2, y + lado + 7, { align: 'center' });

  piePaginas(doc, `${d.empresa.nombre} · ${titulo} ${numero}`);
  return doc.output('blob');
}

/** El PDF guardado en Drive. Si el acta todavía no lo tiene, lo genera y lo guarda. */
export async function obtenerPdf(nActa) {
  const acta = await llamar('acta.obtener', { n_acta: nActa });
  if (acta.tiene_pdf) return { acta, pdf: base64ABlob((await llamar('acta.pdf', { n_acta: nActa })).pdf, 'application/pdf') };
  const pdf = await crearPdfActa(acta, acta.firma ? 'data:image/png;base64,' + acta.firma : '');
  await llamar('acta.adjuntarPdf', { n_acta: nActa, pdf: await blobABase64(pdf) });
  return { acta, pdf };
}
