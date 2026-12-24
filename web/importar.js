/** importar.js — Carga masiva desde Excel o CSV, con revisión antes de guardar. */
import { descargar, h, icono } from '../shared/js/dom.js';
import { paraBuscar, plural } from '../shared/js/formato.js';
import { crearXlsx, fechaDeExcel, leerArchivo } from './excel.js';
import { cargando, slug, ventana } from './comun.js';

const nombreSimple = (s) => paraBuscar(s).replace(/[^a-z0-9]+/g, ' ').trim();

/** Convierte la matriz del archivo en objetos, según los títulos de las columnas. */
export function interpretar(matriz, columnas, clave) {
  const buscar = (t) => columnas.find((c) => [c.id, c.titulo, ...(c.alias || [])].some((n) => nombreSimple(n) === nombreSimple(t)));
  const nFila = matriz.slice(0, 15).findIndex((f) => f.some((t) => t !== '' && buscar(t)?.id === clave));
  if (nFila < 0) throw new Error(`No se encontró la columna "${columnas.find((c) => c.id === clave).titulo}". Usa la planilla de ejemplo.`);
  const cols = matriz[nFila].map((t) => (t === '' ? null : buscar(t)));
  const ignoradas = matriz[nFila].filter((t, i) => t !== '' && !cols[i]).map(String);
  const filas = [];
  matriz.slice(nFila + 1).forEach((f, i) => {
    const o = {};
    f.forEach((v, k) => {
      const c = cols[k];
      if (!c || v === '' || v === null || (typeof v === 'string' && !v.trim())) return; // vacío: no cambia lo que había
      if (c.tipo === 'fecha' && typeof v === 'number') v = fechaDeExcel(v);
      o[c.id] = c.convertir ? c.convertir(v) : v;
    });
    if (Object.keys(o).length) filas.push(Object.assign(o, { _fila: nFila + i + 2 }));
  });
  if (!filas.length) throw new Error('El archivo no tiene filas con datos.');
  return { filas, ignoradas, usadas: cols.filter(Boolean) };
}

/**
 * columnas: [{ id, titulo, tipo, alias, convertir, ejemplo }]. clave: columna obligatoria.
 * revisar(filas) → { resumen, errores: [{ fila, clave, mensaje }], total (cuántas están bien), correctas (opcional) }.
 * guardar(correctas o todas, hayErrores) → texto con el resultado.
 */
export function abrirImportador({ titulo, columnas, clave, notas, revisar, guardar, alTerminar, antes }) {
  ventana(titulo, (cerrar) => {
    const paso = h('div', { class: 'pila', role: 'status' });
    const entrada = h('input', { type: 'file', accept: '.xlsx,.csv', class: 'oculto', onchange: async (e) => {
      const archivo = e.target.files[0];
      e.target.value = '';
      if (!archivo) return;
      paso.replaceChildren(cargando('Revisando el archivo…'));
      try {
        const { filas, ignoradas, usadas } = interpretar(await leerArchivo(archivo), columnas, clave);
        mostrar(archivo.name, filas, ignoradas, usadas, await revisar(filas));
      } catch (x) {
        paso.replaceChildren(h('p', { class: 'aviso-error' }, x.message));
      }
    } });

    function mostrar(nombre, filas, ignoradas, usadas, r) {
      const malas = r.errores.length;
      const listo = h('button', { type: 'button', class: 'boton principal', disabled: !r.total, onclick: async () => {
        listo.disabled = true;
        listo.textContent = 'Guardando…';
        try {
          const texto = await guardar(r.correctas || filas, malas > 0);
          paso.replaceChildren(h('p', { class: 'aviso-ok' }, texto), h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'boton principal', onclick: cerrar }, 'Listo')));
          if (alTerminar) alTerminar();
        } catch (x) {
          paso.replaceChildren(h('p', { class: 'aviso-error' }, x.message), h('p', { class: 'nota' }, 'No se guardó nada. Corrige el archivo y vuelve a elegirlo.'));
        }
      } }, malas ? `Guardar las ${r.total} correctas y omitir ${malas}` : 'Guardar ' + plural(r.total, 'fila', 'filas'));
      paso.replaceChildren(...[
        h('p', {}, h('strong', {}, nombre), ': ' + r.resumen),
        h('p', { class: 'nota' }, 'Columnas reconocidas: ' + usadas.map((c) => c.titulo).join(', ') + '.'),
        ignoradas.length && h('p', { class: 'aviso' }, 'Columnas que no se usan: ' + ignoradas.join(', ') + '.'),
        malas && h('p', { class: 'aviso-error' }, `${plural(malas, 'fila con error', 'filas con error')}. No se guardarán.`),
        malas && h('div', { class: 'tabla baja' }, h('table', {}, h('thead', {}, h('tr', {}, ['Fila', 'Dato', 'Problema'].map((t) => h('th', {}, t)))),
          h('tbody', {}, r.errores.slice(0, 300).map((e) => h('tr', {}, h('td', { class: 'numero' }, String(e.fila)), h('td', {}, e.clave), h('td', {}, e.mensaje)))))),
        h('div', { class: 'acciones' }, listo)
      ].filter(Boolean));
    }

    return [
      antes,
      h('ol', { class: 'pasos' },
        h('li', {}, 'Descarga la ', h('button', { type: 'button', class: 'enlace', onclick: () => descargar(crearXlsx(titulo, columnas.map((c) => ({ titulo: c.titulo, tipo: c.tipo === 'numero' ? 'num' : c.tipo || 'txt', valor: (f) => f[c.id] })), [Object.fromEntries(columnas.map((c) => [c.id, c.ejemplo ?? '']))]), `Ejemplo_${slug(titulo)}.xlsx`) }, 'planilla de ejemplo'), ' o usa la tuya, con esos títulos en las columnas.'),
        h('li', {}, 'Elige el archivo (.xlsx o .csv). Se lee solo la primera hoja.'),
        h('li', {}, 'Revisa el resultado. Nada se guarda hasta que lo confirmes.')),
      notas && h('p', { class: 'nota' }, notas),
      h('label', { class: 'boton' }, icono('subir'), 'Elegir archivo', entrada), paso
    ];
  }, { clase: 'ancha' });
}
