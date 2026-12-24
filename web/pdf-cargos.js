/** pdf-cargos.js — PDF de lo que tiene a cargo un trabajador y formulario de entrega en papel. */
import { sesion } from '../shared/js/api.js';
import { formatoClp, formatoFecha, formatoFechaHora, formatoRut, hoyIso } from '../shared/js/formato.js';
import { ALTO, ANCHO, datosEnColumnas, encabezado, GRIS, MARGEN, nuevoDocumento, piePaginas, SUAVE, tablaPdf, TITULOS, UTIL } from '../shared/js/pdf-acta.js';
import { slug } from './comun.js';

const DER = { halign: 'right' };
const datosTrabajador = (t) => [['Trabajador', t.nombre_completo], ['RUT', formatoRut(t.rut)], ['Cargo', t.cargo], ['Sucursal / centro', t.sucursal], ['Supervisor', t.supervisor], ['Estado', t.estado]];

export const nombrePdfCargos = (t) => `Cargos_${slug(t.nombre_completo)}_${hoyIso()}.pdf`;

/** ficha: respuesta de cargos.trabajador. historial: movimientos, opcional. Devuelve un Blob. */
export async function pdfCargos(ficha, historial) {
  const { trabajador: t, cargos } = ficha, empresa = sesion().empresa, titulo = 'Elementos a Cargo del Trabajador';
  const doc = await nuevoDocumento();
  doc.setProperties({ title: `${titulo} - ${t.nombre_completo}`, author: empresa.nombre });
  await encabezado(doc, { empresa, titulo, fecha: 'Emitido el ' + formatoFechaHora(new Date().toISOString()) });
  let y = datosEnColumnas(doc, datosTrabajador(t).filter((x) => x[1]), 54);

  const texto = (s, negrita, tamano = 9) => {
    if (y > ALTO - 28) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', negrita ? 'bold' : 'normal').setFontSize(tamano).setTextColor(...GRIS).text(s, MARGEN, y + 3);
    y += tamano * 0.42 + 4;
  };
  if (cargos.length) {
    y = tablaPdf(doc, [
      ['Código', (c) => c.codigo, { cellWidth: 17 }], ['Descripción', (c) => c.descripcion, {}],
      cargos.some((c) => c.talla) && ['Talla', (c) => c.talla, { cellWidth: 14 }],
      cargos.some((c) => c.n_serie) && ['N° de serie', (c) => c.n_serie, { cellWidth: 30 }],
      ['Cant.', (c) => c.cantidad, { cellWidth: 13, ...DER }], ['Entregado', (c) => formatoFecha(c.fecha_entrega), { cellWidth: 22 }],
      cargos.some((c) => c.fecha_devolucion) && ['Devolver el', (c) => formatoFecha(c.fecha_devolucion), { cellWidth: 22 }],
      ['Valor', (c) => (c.valor_total ? formatoClp(c.valor_total) : ''), { cellWidth: 23, ...DER }]
    ].filter(Boolean), cargos, y);
    texto(`Total: ${ficha.unidades} ${ficha.unidades === 1 ? 'unidad' : 'unidades'}. Valor: ${formatoClp(ficha.valor_total)}.`, true);
  } else texto('No tiene elementos a cargo.', true);

  if (historial) {
    const vigentes = historial.filter((m) => !m.anulado && !m.id_movimiento_anula);
    y += 4;
    texto('Historial', true, 12);
    if (vigentes.length) {
      y = tablaPdf(doc, [
        ['Fecha', (m) => formatoFechaHora(m.fecha_hora).slice(0, 10), { cellWidth: 20 }], ['Movimiento', (m) => m.tipo, { cellWidth: 25 }],
        ['Código', (m) => m.codigo_producto, { cellWidth: 16 }], ['Descripción', (m) => m.descripcion, {}],
        vigentes.some((m) => m.n_serie) && ['N° de serie', (m) => m.n_serie, { cellWidth: 28 }],
        ['Cant.', (m) => m.cantidad, { cellWidth: 13, ...DER }], ['Acta', (m) => m.n_acta || '', { cellWidth: 14, ...DER }]
      ].filter(Boolean), vigentes, y, { fontSize: 8, cellPadding: 1.3 });
      texto('No incluye los movimientos anulados.');
    } else texto('Sin movimientos.');
  }
  piePaginas(doc, `${empresa.nombre} · ${titulo} · ${t.nombre_completo}`);
  return doc.output('blob');
}

/** Suma n al número final: '0-2030' + 1 → '0-2031'. */
const siguiente = (numero, n) => numero.replace(/\d+$/, (d) => String(Number(d) + n).padStart(d.length, '0'));

/** Formulario de entrega vacío, o con los datos de un trabajador, para llenar a mano. */
export async function pdfFormulario({ trabajador: t, bodega, numero, copias }) {
  const { empresa, declaracion } = sesion(), titulo = TITULOS.ENTREGA;
  const doc = await nuevoDocumento();
  doc.setProperties({ title: 'Formulario - ' + titulo, author: empresa.nombre });
  for (let i = 0; i < copias; i++) {
    if (i) doc.addPage();
    await encabezado(doc, { empresa, titulo, numero: numero ? 'Formulario N° ' + siguiente(numero, i) : 'Formulario N° ______', fecha: 'Fecha: ____ / ____ / ______' });
    const datos = [['Trabajador', t?.nombre_completo], ['RUT', t && formatoRut(t.rut)], ['Cargo', t?.cargo], ['Sucursal / centro', t?.sucursal], ['Supervisor', t?.supervisor], ['Bodega', bodega]];
    let y = datosEnColumnas(doc, datos.map(([n, v]) => [n, v || '']), 56);
    datos.forEach(([, v], k) => {
      if (!v) doc.setDrawColor(...SUAVE).setLineWidth(0.2).line(MARGEN + (k % 2) * (UTIL / 2), 61.5 + Math.floor(k / 2) * 9.5, MARGEN + (k % 2) * (UTIL / 2) + UTIL / 2 - 6, 61.5 + Math.floor(k / 2) * 9.5);
    });
    y = tablaPdf(doc, [
      ['Código', () => '', { cellWidth: 18 }], ['Descripción', () => '', {}], ['Talla', () => '', { cellWidth: 15 }], ['N° de serie', () => '', { cellWidth: 30 }],
      ['Cant.', () => '', { cellWidth: 14 }], ['Nuevo / usado', () => '', { cellWidth: 28 }], ['Devolver el', () => '', { cellWidth: 24 }]
    ], Array(14).fill({}), y + 2, { minCellHeight: 8 });
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...GRIS);
    const parrafo = doc.splitTextToSize(declaracion || '', UTIL);
    doc.text(parrafo, MARGEN, y + 3);
    const base = Math.min(y + parrafo.length * 4 + 27, ALTO - 26);
    [['Firma del trabajador', MARGEN], ['Entrega (nombre y firma)', ANCHO / 2 + 6]].forEach(([rotulo, x]) => {
      doc.setDrawColor(...GRIS).setLineWidth(0.3).line(x, base, x + 80, base);
      doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...SUAVE).text(rotulo, x, base + 4.5);
    });
    doc.setFontSize(8).text('Después de firmarlo, regístralo en la aplicación con este N° de formulario y una foto del documento.', MARGEN, base + 12);
  }
  piePaginas(doc, `${empresa.nombre} · Formulario en papel`);
  return doc.output('blob');
}
