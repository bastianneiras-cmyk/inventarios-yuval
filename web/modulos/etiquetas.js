/** etiquetas.js — Elige productos, series, bodegas o trabajadores e imprime sus etiquetas. */
import { descargar, h, icono } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoNumero, hoyIso, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { dibujar, FORMATOS, pdfEtiquetas, svgHoja, ubicar } from './dibujo-etiqueta.js';

const MAX_FILAS = 400, MAX_ITEMS = 1000, MAX_ETIQUETAS = 2400;
const MEDIDAS = { ancho: 'Ancho', alto: 'Alto', izquierda: 'Margen izquierdo', arriba: 'Margen superior', dx: 'Entre columnas', dy: 'Entre filas', columnas: 'Columnas', filas: 'Filas' };

const sinTalla = (p) => (p.talla ? p.descripcion.replace(/,?\s*TALLA\s+\S+$/i, '') : p.descripcion);
const opcionesBodega = () => maestros.bodegas.map((b) => [b.id, b.nombre]);

/** Cada pestaña: de dónde salen los datos, cómo se filtran y qué lleva la etiqueta. */
const TIPOS = {
  PRODUCTO: {
    nombre: 'Productos', lista: () => maestros.productos.filter((p) => p.activo), id: (p) => p.codigo,
    texto: (p) => `${p.codigo} ${p.descripcion} ${p.familia}`, filtro: { nombre: 'Familia', opciones: () => [...new Set(maestros.productos.map((p) => p.familia).filter(Boolean))].sort().map((f) => [f, f]), valor: (p) => p.familia },
    columnas: ['Código', 'Descripción', 'Talla'], celdas: (p) => [p.codigo, sinTalla(p), p.talla],
    etiqueta: (p) => ({ codigo: p.qr_id, titulo: sinTalla(p), principal: p.codigo, detalle: p.talla ? 'Talla ' + p.talla : '' })
  },
  SERIE: {
    nombre: 'Series', lista: () => maestros.series.filter((s) => s.estado !== 'BAJA'), id: (s) => s.n_serie,
    texto: (s) => `${s.n_serie} ${maestros.producto(s.codigo_producto)?.descripcion}`, filtro: { nombre: 'Bodega', opciones: opcionesBodega, valor: (s) => s.bodega_id },
    columnas: ['N° de serie', 'Producto', 'Estado'], celdas: (s) => [s.n_serie, maestros.producto(s.codigo_producto)?.descripcion || s.codigo_producto, s.estado],
    etiqueta: (s) => ({ codigo: s.qr_id, titulo: maestros.producto(s.codigo_producto)?.descripcion || s.codigo_producto, principal: s.n_serie, detalle: 'Serie · ' + s.codigo_producto })
  },
  BODEGA: {
    nombre: 'Bodegas', lista: () => maestros.bodegas, id: (b) => b.id, texto: (b) => b.id + ' ' + b.nombre,
    columnas: ['Id', 'Nombre'], celdas: (b) => [b.id, b.nombre],
    etiqueta: (b) => ({ codigo: b.qr_id, titulo: b.nombre, principal: '', detalle: 'Bodega' })
  },
  TRABAJADOR: {
    nombre: 'Trabajadores', lista: () => maestros.trabajadores.filter((t) => t.estado !== 'NO VIGENTE'), id: (t) => t.rut,
    texto: (t) => `${t.nombre_completo} ${t.cargo} ${t.rut}`, filtro: { nombre: 'Bodega', opciones: opcionesBodega, valor: (t) => t.bodega_id },
    columnas: ['Nombre', 'Cargo'], celdas: (t) => [t.nombre_completo, t.cargo],
    // La credencial nunca lleva el RUT: el código es un identificador al azar
    etiqueta: (t) => ({ codigo: t.qr_id, titulo: t.nombre_completo, principal: '', detalle: t.cargo })
  }
};

const leerMedidas = () => { try { return JSON.parse(localStorage.getItem('inv.etiquetas')) || {}; } catch { return {}; } };

export function etiquetas() {
  let tipo = 'PRODUCTO', texto = '', filtro = '';
  let formato = 'carta', simbolo = 'QR', saltar = 0, ajustes = leerMedidas();
  const elegidas = new Map(); // 'TIPO|id' -> { tipo, id, copias }

  const medidas = () => ({ ...FORMATOS[formato], ...ajustes[formato] });
  const total = () => [...elegidas.values()].reduce((n, e) => n + e.copias, 0);
  const buscarItem = (e) => TIPOS[e.tipo].lista().find((x) => TIPOS[e.tipo].id(x) === e.id);

  /* ---------- Lista para elegir ---------- */

  const pestanas = h('div', { class: 'pestanas', role: 'group', 'aria-label': 'Qué etiquetar' });
  const barra = h('div', { class: 'filtros' });
  const tabla = h('div', { class: 'tabla' });

  function filtrados() {
    const t = TIPOS[tipo], palabras = paraBuscar(texto).split(/\s+/).filter(Boolean);
    return t.lista().filter((x) => (!filtro || !t.filtro || t.filtro.valor(x) === filtro) && palabras.every((p) => paraBuscar(t.texto(x)).includes(p)));
  }

  function pintarPestanas() {
    pestanas.replaceChildren(...Object.entries(TIPOS).map(([k, t]) => h('button', {
      type: 'button', 'aria-pressed': String(k === tipo), onclick: () => { tipo = k; texto = filtro = ''; pintarPestanas(); pintarFiltros(); pintarTabla(); }
    }, t.nombre)));
  }

  function pintarFiltros() {
    const f = TIPOS[tipo].filtro;
    barra.replaceChildren(
      h('label', { class: 'campo crece' }, 'Buscar', h('input', { type: 'search', autocomplete: 'off', oninput: (e) => { texto = e.target.value; pintarTabla(); } })),
      f ? h('label', { class: 'campo' }, f.nombre, h('select', { onchange: (e) => { filtro = e.target.value; pintarTabla(); } }, h('option', { value: '' }, 'Todas'), f.opciones().map(([v, n]) => h('option', { value: v }, n)))) : '');
  }

  function pintarTabla() {
    const t = TIPOS[tipo], l = filtrados(), clave = (x) => tipo + '|' + t.id(x);
    const todas = l.length > 0 && l.every((x) => elegidas.has(clave(x)));
    const marcar = (x, si) => { if (si) { if (!elegidas.has(clave(x))) elegidas.set(clave(x), { tipo, id: t.id(x), copias: 1 }); } else elegidas.delete(clave(x)); };
    if (!l.length) return tabla.replaceChildren(h('p', { class: 'vacio' }, 'Nada coincide con el filtro.'));
    tabla.replaceChildren(h('table', {},
      h('thead', {}, h('tr', {},
        h('th', { class: 'marca' }, h('input', { type: 'checkbox', checked: todas, 'aria-label': `Elegir ${l.length === 1 ? 'el que se muestra' : 'los ' + l.length + ' del filtro'}`, onchange: (e) => { l.forEach((x) => marcar(x, e.target.checked)); pintarTabla(); pintarPanel(); } })),
        t.columnas.map((c) => h('th', {}, c)))),
      h('tbody', {}, l.slice(0, MAX_FILAS).map((x) => {
        const caja = h('input', { type: 'checkbox', checked: elegidas.has(clave(x)), 'aria-label': 'Elegir ' + t.id(x), onchange: (e) => { marcar(x, e.target.checked); pintarPanel(); fila.classList.toggle('elegida', e.target.checked); } });
        const fila = h('tr', { class: elegidas.has(clave(x)) ? 'elegida' : '', onclick: (e) => { if (e.target !== caja) caja.click(); } }, h('td', { class: 'marca' }, caja), t.celdas(x).map((c) => h('td', {}, c || '')));
        return fila;
      }))),
    l.length > MAX_FILAS ? h('p', { class: 'nota' }, `Se muestran ${MAX_FILAS} de ${formatoNumero(l.length)}. La casilla de arriba los elige todos.`) : '');
  }

  /* ---------- Panel de impresión ---------- */

  const seleccion = h('div', { class: 'seleccion' });
  const vista = h('div', { class: 'vista-hoja' });
  const mensaje = h('div', { role: 'status' });
  const zonaMedidas = h('div', { class: 'medidas' });
  const abrir = h('button', { type: 'button', class: 'boton principal', onclick: () => imprimir(true) }, icono('imprimir'), 'Abrir para imprimir');
  const bajar = h('button', { type: 'button', class: 'boton', onclick: () => imprimir(false) }, icono('descargar'), 'Descargar PDF');
  const posicion = h('input', { type: 'number', min: '1', value: '1', oninput: (e) => { saltar = Math.max(0, Math.min(medidas().columnas * medidas().filas - 1, (parseInt(e.target.value, 10) || 1) - 1)); previa(); } });
  const campoPosicion = h('label', { class: 'campo' }, 'Empezar en la etiqueta N°', posicion, h('span', { class: 'ayuda' }, 'Para aprovechar una hoja ya empezada.'));

  function pintarPanel() {
    const n = total();
    seleccion.replaceChildren(...(elegidas.size ? [
      h('div', { class: 'cabeza' }, h('strong', {}, plural(n, 'etiqueta', 'etiquetas')),
        h('label', {}, 'Copias de cada una ', h('input', { type: 'number', min: '1', max: '200', class: 'copias', placeholder: '', oninput: (e) => { const v = parseInt(e.target.value, 10); if (v > 0) { elegidas.forEach((x) => { x.copias = Math.min(v, 200); }); seleccion.querySelectorAll('li .copias').forEach((i) => { i.value = Math.min(v, 200); }); contar(); } } })),
        h('button', { type: 'button', class: 'enlace', onclick: () => { elegidas.clear(); pintarTabla(); pintarPanel(); } }, 'Quitar todas')),
      h('ul', {}, [...elegidas.entries()].slice(0, 200).map(([k, e]) => {
        const et = TIPOS[e.tipo].etiqueta(buscarItem(e));
        return h('li', {}, h('span', {}, et.principal && h('strong', {}, et.principal + ' '), et.titulo),
          h('input', { type: 'number', min: '1', max: '200', class: 'copias', value: String(e.copias), 'aria-label': 'Copias de ' + (et.principal || et.titulo), oninput: (x) => { e.copias = Math.max(1, Math.min(200, parseInt(x.target.value, 10) || 1)); contar(); } }),
          h('button', { type: 'button', class: 'quitar', 'aria-label': 'Quitar ' + (et.principal || et.titulo), onclick: () => { elegidas.delete(k); pintarTabla(); pintarPanel(); } }, icono('cerrar')));
      })),
      elegidas.size > 200 ? h('p', { class: 'nota' }, `Y ${elegidas.size - 200} más.`) : ''
    ] : [h('p', { class: 'nota' }, 'Marca en la lista lo que quieres etiquetar.')]));
    previa();
  }
  function contar() {
    seleccion.querySelector('.cabeza strong').textContent = plural(total(), 'etiqueta', 'etiquetas');
    previa();
  }

  function pintarMedidas() {
    const f = medidas();
    campoPosicion.hidden = f.columnas * f.filas === 1;
    posicion.max = String(f.columnas * f.filas);
    zonaMedidas.replaceChildren(...Object.entries(MEDIDAS).filter(([k]) => FORMATOS[formato].hoja || ['ancho', 'alto'].includes(k)).map(([k, n]) => {
      const entero = k === 'columnas' || k === 'filas';
      return h('label', { class: 'campo' }, n + (entero ? '' : ' (mm)'), h('input', { type: 'number', step: entero ? '1' : '0.1', min: '0', value: String(f[k]), onchange: (e) => {
        const v = Number(e.target.value), minimo = entero ? 1 : ['ancho', 'alto'].includes(k) ? 15 : 0;
        if (!Number.isFinite(v) || v < minimo || v > 300 || (entero && !Number.isInteger(v))) { e.target.value = String(medidas()[k]); return; }
        ajustes[formato] = { ...ajustes[formato], [k]: v };
        localStorage.setItem('inv.etiquetas', JSON.stringify(ajustes));
        pintarMedidas();
        previa();
      } }));
    }), ajustes[formato] ? h('button', { type: 'button', class: 'enlace', onclick: () => { delete ajustes[formato]; localStorage.setItem('inv.etiquetas', JSON.stringify(ajustes)); pintarMedidas(); previa(); } }, 'Volver a las medidas originales') : '');
  }

  /** Por qué no se puede imprimir, o ''. */
  function problema() {
    const f = medidas(), n = total();
    if (elegidas.size > MAX_ITEMS || n > MAX_ETIQUETAS) return `Son demasiadas para una impresión. El máximo es ${formatoNumero(MAX_ETIQUETAS)} etiquetas de ${formatoNumero(MAX_ITEMS)} ítems.`;
    if (f.hoja) {
      const fin = ubicar(f.columnas * f.filas - 1, f);
      if (fin.x + f.ancho > f.hoja[0] + 0.05 || fin.y + f.alto > f.hoja[1] + 0.05) return 'Las etiquetas se salen de la hoja. Revisa las medidas.';
    }
    return '';
  }

  let turno = 0;
  async function previa() {
    const yo = ++turno, f = medidas(), porHoja = f.columnas * f.filas, malo = problema();
    abrir.disabled = bajar.disabled = !elegidas.size || !!malo;
    mensaje.replaceChildren(malo ? h('p', { class: 'aviso-error' }, malo) : '');
    if (malo) return;
    const casillas = Array(Math.min(saltar, porHoja)).fill(null);
    try {
      let apretada = '';
      for (const e of elegidas.values()) {
        // Con barras se revisan todas: el ancho depende del largo de cada código
        if (casillas.length >= porHoja && simbolo === 'QR') break;
        const et = TIPOS[e.tipo].etiqueta(buscarItem(e)), d = await dibujar(et, f, simbolo);
        if (d.apretada) apretada = et.principal || et.titulo;
        for (let c = 0; c < e.copias && casillas.length < porHoja; c++) casillas.push(d);
      }
      if (yo !== turno) return; // ya se pidió otra
      while (casillas.length < porHoja) casillas.push(null);
      vista.innerHTML = svgHoja(casillas, f);
      if (apretada) mensaje.replaceChildren(h('p', { class: 'aviso' }, simbolo === 'CODE128' ? `El código de barras de ${apretada} queda muy apretado para leerse. Usa QR o una etiqueta más ancha.` : 'El QR queda muy chico. Usa una etiqueta más grande.'));
    } catch (e) {
      if (yo !== turno) return;
      abrir.disabled = bajar.disabled = true;
      mensaje.replaceChildren(h('p', { class: 'aviso-error' }, e.message));
    }
  }

  async function imprimir(enPestana) {
    const pestana = enPestana ? window.open('', '_blank') : null; // antes de esperar, o el navegador la bloquea
    if (pestana) pestana.document.body.textContent = 'Preparando las etiquetas…';
    abrir.disabled = bajar.disabled = true;
    mensaje.replaceChildren(h('p', { class: 'nota' }, 'Preparando el PDF…'));
    try {
      const f = medidas(), lista = [];
      for (const e of elegidas.values()) lista.push({ dibujo: await dibujar(TIPOS[e.tipo].etiqueta(buscarItem(e)), f, simbolo), copias: e.copias });
      const pdf = await pdfEtiquetas(lista, f, saltar);
      const r = await llamar('etiquetas.registrar', { formato: `${formato}-${simbolo}`, items: [...elegidas.values()].map((e) => ({ tipo: e.tipo, id: e.id, cantidad: e.copias })) });
      if (pestana) pestana.location = URL.createObjectURL(pdf);
      else descargar(pdf, `Etiquetas_${hoyIso()}.pdf`);
      mensaje.replaceChildren(h('p', { class: 'aviso-ok' }, `PDF listo con ${plural(total(), 'etiqueta', 'etiquetas')}. Imprime a tamaño real (100 %).` + (r.reimpresiones ? ` ${plural(r.reimpresiones, 'ítem ya tenía', 'ítems ya tenían')} etiqueta: quedó registrado como reimpresión.` : '')));
    } catch (e) {
      if (pestana) pestana.close();
      mensaje.replaceChildren(h('p', { class: 'aviso-error' }, e.message));
    }
    abrir.disabled = bajar.disabled = false;
  }

  const elegir = (nombre, opciones, valor, alCambiar) => h('label', { class: 'campo' }, nombre,
    h('select', { onchange: (e) => alCambiar(e.target.value) }, opciones.map(([v, n]) => h('option', { value: v, selected: v === valor }, n))));

  pintarPestanas();
  pintarFiltros();
  pintarTabla();
  pintarMedidas();
  pintarPanel();
  return h('div', { class: 'etiquetas' },
    h('section', { class: 'elegir', 'aria-label': 'Elegir' }, pestanas, barra, tabla),
    h('section', { class: 'panel', 'aria-label': 'Imprimir' },
      seleccion,
      h('div', { class: 'dos' },
        elegir('Formato', Object.entries(FORMATOS).map(([k, f]) => [k, f.nombre]), formato, (v) => { formato = v; saltar = 0; posicion.value = '1'; pintarMedidas(); previa(); }),
        elegir('Código', [['QR', 'QR'], ['CODE128', 'Barras (Code128)']], simbolo, (v) => { simbolo = v; previa(); })),
      campoPosicion,
      h('details', {}, h('summary', {}, 'Ajustar medidas'), zonaMedidas),
      vista, mensaje, h('div', { class: 'dos' }, abrir, bajar)));
}
