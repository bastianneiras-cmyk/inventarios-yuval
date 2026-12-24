/**
 * dibujo-etiqueta.js — Arma cada etiqueta como lista de rectángulos y textos, en mm.
 * La vista previa y el PDF salen de la misma lista, así que se ven igual.
 */
import { cargarLibreria } from '../../shared/js/dom.js';
import { rectCode128, rectQr } from '../../shared/js/codigos.js';

const PT = 0.3528; // mm por punto
const MODULO_MINIMO = 0.25; // mm: dos puntos de una impresora térmica de 203 dpi; más fino se imprime borroso

/** Medidas en mm. dx y dy: espacio entre etiquetas. */
export const FORMATOS = {
  carta: { nombre: 'Hoja carta, 3 × 8', hoja: [215.9, 279.4], columnas: 3, filas: 8, ancho: 66, alto: 33, izquierda: 9, arriba: 7.7, dx: 0, dy: 0 },
  a4: { nombre: 'Hoja A4, 3 × 8', hoja: [210, 297], columnas: 3, filas: 8, ancho: 63.5, alto: 33.9, izquierda: 7.2, arriba: 12.9, dx: 2.5, dy: 0 },
  termica: { nombre: 'Térmica, 50 × 25 mm', columnas: 1, filas: 1, ancho: 50, alto: 25, izquierda: 0, arriba: 0, dx: 0, dy: 0 }
};

export const tamanoHoja = (f) => f.hoja || [f.ancho, f.alto];

let regla = null;
async function medir() {
  await cargarLibreria('jspdf');
  regla = regla || new window.jspdf.jsPDF({ unit: 'mm' });
  return (texto, pt, negrita) => {
    regla.setFont('helvetica', negrita ? 'bold' : 'normal');
    return regla.getStringUnitWidth(texto) * pt * PT;
  };
}

/** Reparte el texto en líneas con la letra más grande que quepa. Si ni la más chica cabe, corta con puntos. */
function ajustar(texto, ancho, alto, max, min, ancha) {
  for (let pt = max; ; pt -= 0.5) {
    const lineas = [];
    let linea = '', cabe = true;
    texto.split(/\s+/).forEach((p) => {
      if (ancha(p, pt, true) > ancho) cabe = false;
      const junta = linea ? linea + ' ' + p : p;
      if (ancha(junta, pt, true) <= ancho || !linea) linea = junta;
      else { lineas.push(linea); linea = p; }
    });
    lineas.push(linea);
    const tope = Math.max(1, Math.floor(alto / (pt * PT * 1.12)));
    if (cabe && lineas.length <= tope) return { pt, lineas };
    if (pt <= min) {
      const r = lineas.slice(0, tope);
      for (let i = 0; i < r.length; i++) {
        const falta = i === tope - 1 && lineas.length > tope;
        if (!falta && ancha(r[i], pt, true) <= ancho) continue;
        while (r[i].length > 1 && ancha(r[i] + '...', pt, true) > ancho) r[i] = r[i].slice(0, -1);
        r[i] = r[i].trim() + '...';
      }
      return { pt, lineas: r };
    }
  }
}

/**
 * e: { codigo (lo que lee la lectora), titulo, principal (en grande, opcional), detalle (opcional) }
 * Devuelve { rects, textos, apretada }.
 */
export async function dibujar(e, f, simbolo) {
  const ancha = await medir();
  const m = Math.min(2.5, f.alto * 0.07), an = f.ancho - 2 * m, al = f.alto - 2 * m;
  const textos = [];
  const poner = (bloque, x, y, centro) => bloque.lineas.reduce((yy, texto) => {
    const alto = bloque.pt * PT;
    textos.push({ texto, x: centro ? x + (an - ancha(texto, bloque.pt, bloque.negrita !== false)) / 2 : x, y: yy + alto * 0.86, pt: bloque.pt, negrita: bloque.negrita !== false });
    return yy + alto * 1.12;
  }, y);
  const una = (texto, w, max, min, negrita) => ({ ...ajustar(texto, w, 0, max, min, ancha), negrita });

  if (simbolo === 'CODE128') {
    const abajo = una([e.principal, e.detalle].filter(Boolean).join('  '), an, 11, 6, true);
    const altoAbajo = abajo.pt * PT * 1.12;
    const titulo = ajustar(e.titulo, an, al * 0.36, 9, 6, ancha);
    const y = poner(titulo, m, m, true) + 0.6;
    const { rects, modulo } = await rectCode128(e.codigo, m, y, an, f.alto - m - altoAbajo - 0.6 - y);
    poner(abajo, m, f.alto - m - altoAbajo, true);
    return { rects, textos, apretada: modulo < MODULO_MINIMO };
  }

  const lado = Math.min(al, an * 0.42), x = m + lado + 2.2, w = f.ancho - m - x;
  const rects = await rectQr(e.codigo, m, (f.alto - lado) / 2, lado, 'M');
  const principal = e.principal ? una(e.principal, w, 14, 6, true) : null;
  const detalle = e.detalle ? una(e.detalle, w, 10, 6, false) : null;
  const pie = ((principal ? principal.pt : 0) + (detalle ? detalle.pt : 0)) * PT * 1.12;
  const titulo = ajustar(e.titulo, w, al - pie - 1, principal ? 10 : 13, 5.5, ancha);
  const total = titulo.lineas.length * titulo.pt * PT * 1.12 + 1 + pie;
  let y = poner(titulo, x, Math.max(m, (f.alto - total) / 2)) + 1;
  if (principal) y = poner(principal, x, y);
  if (detalle) poner(detalle, x, y);
  return { rects, textos, apretada: lado / 25 < 0.4 };
}

/** Posición de la etiqueta n (contando desde 0) y su hoja. */
export function ubicar(n, f) {
  const porHoja = f.columnas * f.filas, k = n % porHoja;
  return {
    hoja: Math.floor(n / porHoja),
    x: f.izquierda + (k % f.columnas) * (f.ancho + f.dx),
    y: f.arriba + Math.floor(k / f.columnas) * (f.alto + f.dy)
  };
}

const escapar = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Primera hoja como SVG. dibujos: uno por posición, o null si la posición queda vacía. */
export function svgHoja(dibujos, f) {
  const [w, alto] = tamanoHoja(f), n = (v) => v.toFixed(2);
  const partes = dibujos.map((d, i) => {
    const { x, y } = ubicar(i, f);
    const borde = `<rect x="${n(x)}" y="${n(y)}" width="${n(f.ancho)}" height="${n(f.alto)}" rx="1.5" fill="${d ? '#fff' : '#eceef0'}" stroke="#b9c0c6" stroke-width="0.2" stroke-dasharray="1 0.8"/>`;
    if (!d) return borde;
    return `${borde}<g transform="translate(${n(x)} ${n(y)})">${d.rects.map((r) => `<rect x="${r[0].toFixed(3)}" y="${r[1].toFixed(3)}" width="${r[2].toFixed(3)}" height="${r[3].toFixed(3)}"/>`).join('')}${
      d.textos.map((t) => `<text x="${n(t.x)}" y="${n(t.y)}" font-size="${n(t.pt * PT)}"${t.negrita ? ' font-weight="700"' : ''}>${escapar(t.texto)}</text>`).join('')}</g>`;
  });
  return `<svg viewBox="0 0 ${w} ${alto}" role="img" aria-label="Vista previa de la primera hoja" font-family="Helvetica, Arial, sans-serif" xmlns="http://www.w3.org/2000/svg"><rect width="${w}" height="${alto}" fill="#fff"/>${partes.join('')}</svg>`;
}

/** PDF con todas las etiquetas. lista: [{ dibujo, copias }]; saltar: posiciones ya usadas de la primera hoja. */
export async function pdfEtiquetas(lista, f, saltar) {
  await cargarLibreria('jspdf');
  const hoja = tamanoHoja(f), giro = hoja[0] > hoja[1] ? 'landscape' : 'portrait';
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: hoja, orientation: giro, compress: true });
  let n = saltar, actual = 0;
  doc.setFillColor(0, 0, 0);
  lista.forEach(({ dibujo, copias }) => {
    for (let c = 0; c < copias; c++, n++) {
      const u = ubicar(n, f);
      if (u.hoja !== actual) { doc.addPage(hoja, giro); doc.setFillColor(0, 0, 0); actual = u.hoja; }
      dibujo.rects.forEach((r) => doc.rect(u.x + r[0], u.y + r[1], r[2], r[3], 'F'));
      dibujo.textos.forEach((t) => {
        doc.setFont('helvetica', t.negrita ? 'bold' : 'normal');
        doc.setFontSize(t.pt);
        doc.text(t.texto, u.x + t.x, u.y + t.y);
      });
    }
  });
  doc.setProperties({ title: 'Etiquetas de inventario' });
  doc.viewerPreferences({ PrintScaling: 'None' }); // que el visor no achique la hoja al imprimir
  return doc.output('blob');
}
