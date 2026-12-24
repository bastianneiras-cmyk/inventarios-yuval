/** codigos.js — Genera QR y Code128 y normaliza lo que entrega una lectora. Usa shared/lib/zxing.js. */
import { cargarLibreria } from './dom.js';

/** Módulos de un QR: { lado, oscuro(x, y) }. nivel: 'L' | 'M' | 'Q' | 'H'. */
export async function crearQr(texto, nivel = 'M') {
  await cargarLibreria('zxing');
  const m = ZXing.QRCodeEncoder.encode(texto, ZXing.QRCodeDecoderErrorCorrectionLevel[nivel]).getMatrix();
  return { lado: m.getWidth(), oscuro: (x, y) => m.get(x, y) === 1 };
}

/** Un QR como lista de rectángulos [x, y, ancho, alto], con esquina en (x, y) y el tamaño indicado. */
export async function rectQr(texto, x, y, tamano, nivel) {
  const q = await crearQr(texto, nivel);
  const p = tamano / q.lado, r = [];
  for (let j = 0; j < q.lado; j++) {
    for (let i = 0; i < q.lado; i++) {
      if (!q.oscuro(i, j)) continue;
      let n = 1;
      while (i + n < q.lado && q.oscuro(i + n, j)) n++;
      // Un poco más grande que el módulo, para que no queden líneas blancas al imprimir
      r.push([x + i * p, y + j * p, n * p + 0.02, p + 0.02]);
      i += n - 1;
    }
  }
  return r;
}

export async function qrEnPdf(doc, texto, x, y, tamano, nivel) {
  doc.setFillColor(0, 0, 0);
  (await rectQr(texto, x, y, tamano, nivel)).forEach((r) => doc.rect(...r, 'F'));
}

/** Anchos alternados barra/espacio de un Code128 (juego B, con C para series largas de números). */
export async function crearCode128(texto) {
  await cargarLibreria('zxing');
  if (!/^[\x20-\x7e]+$/.test(texto)) throw new Error(`"${texto}" tiene letras que Code128 no admite. Usa QR.`);
  const valores = [];
  let juego = '', i = 0;
  const pares = (desde) => /^\d*/.exec(texto.slice(desde))[0].length;
  const cambiar = (j) => {
    if (juego !== j) valores.push(juego ? (j === 'C' ? 99 : 100) : (j === 'C' ? 105 : 104));
    juego = j;
  };
  while (i < texto.length) {
    const n = pares(i);
    if (n >= 4 && n % 2 === 0 || (juego === 'C' && n >= 2)) {
      cambiar('C');
      valores.push(Number(texto.substr(i, 2)));
      i += 2;
    } else {
      cambiar('B');
      valores.push(texto.charCodeAt(i) - 32);
      i += 1;
    }
  }
  valores.push(valores.reduce((s, v, k) => s + v * Math.max(k, 1), 0) % 103, 106);
  return valores.flatMap((v) => Array.from(ZXing.Code128Reader.CODE_PATTERNS[v]));
}

/** { rects, modulo }: modulo es el ancho de la barra más fina, para avisar si quedó muy chica. */
export async function rectCode128(texto, x, y, ancho, alto) {
  const barras = await crearCode128(texto);
  const total = barras.reduce((s, b) => s + b, 0);
  const modulo = Math.min(0.4, ancho / (total + 20)); // 10 módulos de silencio por lado
  const rects = [];
  let cx = x + (ancho - total * modulo) / 2;
  barras.forEach((b, i) => {
    if (i % 2 === 0) rects.push([cx, y, b * modulo, alto]);
    cx += b * modulo;
  });
  return { rects, modulo };
}

/**
 * Corrige lecturas de pistolas que escriben como teclado inglés en un Windows en español:
 * "P:078" llega como "PÑ078" y el guion llega como apóstrofo.
 */
export function normalizarLectura(texto) {
  return String(texto || '').trim().replace(/^([PSBT])[ÑÇ;.>]/i, (_, l) => l.toUpperCase() + ':').replace(/['´]/g, '-');
}
