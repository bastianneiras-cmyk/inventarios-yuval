/** dom.js — Creación de elementos, íconos y archivos. Todo texto entra como texto, nunca como HTML. */

/** h('button', { class: 'boton', onclick: fn }, 'Texto', otroNodo) */
export function h(etiqueta, props, ...hijos) {
  const e = document.createElement(etiqueta);
  Object.entries(props || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'value') e.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'hidden') e[k] = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  });
  e.append(...hijos.flat(Infinity).filter((x) => x !== undefined && x !== null && x !== false));
  return e;
}

const TRAZOS = {
  entregar: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  devolver: 'M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3',
  traspasar: 'M3 7h13M12 3l4 4-4 4M21 17H8M12 13l-4 4 4 4',
  comprar: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  escanear: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  buscar: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.5 16.5L21 21',
  volver: 'M15 5l-7 7 7 7',
  siguiente: 'M9 5l7 7-7 7',
  cerrar: 'M6 6l12 12M18 6L6 18',
  mas: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  borrar: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v5M14 11v5',
  listo: 'M5 12.5l4.5 4.5L19 7.5',
  bodega: 'M3 21V9l9-5 9 5v12M7 21v-8h10v8M7 17h10',
  persona: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  acta: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  compartir: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8',
  descargar: 'M12 4v11M8 11l4 4 4-4M5 20h14',
  imprimir: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z',
  correo: 'M3 6h18v12H3zM3 7l9 7 9-7',
  camara: 'M4 7h4l2-3h4l2 3h4v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  linterna: 'M8 3h8v4l-2 3v11h-4V10L8 7zM12 13v2',
  nube: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.500a4.300 4.300 0 0 1-.5 8.500z',
  sinSenal: 'M3 3l18 18M5 12.500a10 10 0 0 1 4-2.300M8.500 16a5 5 0 0 1 7 0M12 20h.01M12.500 9.500a10 10 0 0 1 6.500 3',
  sincronizar: 'M20 11A8 8 0 0 0 6 6L4 8M4 4v4h4M4 13a8 8 0 0 0 14 5l2-2M20 20v-4h-4',
  alerta: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  salir: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
  etiqueta: 'M3 12V4h8l10 10-8 8zM7.500 8.500h.01',
  inicio: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z',
  reporte: 'M4 4v16h16M8.500 16v-5M12.500 16V7M16.500 16v-3',
  libro: 'M5 4h13v16H5zM8 4v16M11 9h4M11 13h4',
  equipo: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14a6.500 6.500 0 0 1 3.500 6',
  ruta: 'M6 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM18 21a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8.500 5.500H15a3.500 3.500 0 0 1 0 7H9a3.500 3.500 0 0 0 0 7h6.500',
  finiquito: 'M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 20a7 7 0 0 1 10-6.300M15 18h6',
  maestros: 'M4 5h16v14H4zM4 10h16M10 5v14',
  ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  subir: 'M12 16V4M8 8l4-4 4 4M5 20h14',
  editar: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4'
};

export function icono(nombre) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'icono');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', TRAZOS[nombre]);
  s.append(p);
  return s;
}

/** Carga una librería de shared/lib una sola vez. */
const cargadas = {};
export function cargarLibreria(nombre) {
  cargadas[nombre] = cargadas[nombre] || new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = new URL(`../lib/${nombre}.js`, import.meta.url);
    s.onload = ok;
    s.onerror = () => { delete cargadas[nombre]; mal(new Error('No se pudo cargar ' + nombre + '. Revisa tu conexión.')); };
    document.head.append(s);
  });
  return cargadas[nombre];
}

export function base64ABlob(b64, tipo) {
  const bin = atob(b64.replace(/^data:[^,]*,/, ''));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: tipo });
}

export function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: nombre }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Reduce una foto a JPEG para que pese poco. Devuelve data:image/jpeg;base64,… */
export async function reducirFoto(archivo, lado = 1280) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const f = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
    const c = h('canvas');
    c.width = Math.round(img.naturalWidth * f);
    c.height = Math.round(img.naturalHeight * f);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  } catch {
    throw new Error('No se pudo leer la foto. Intenta con otra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
