/** finiquito.js — Salida de un trabajador: cada cosa a cargo se devuelve o se da de baja, y queda un acta de cierre. */
import { descargar, h, icono, reducirFoto } from '../../shared/js/dom.js';
import { llamar, sesion } from '../../shared/js/api.js';
import { crearFirma } from '../../shared/js/firma.js';
import { formatoClp, formatoNumero, formatoRut, hoyIso, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { nombreArchivo, obtenerPdf } from '../../shared/js/pdf-acta.js';
import { aviso, boton, buscadorTrabajador, cargando, confirmar, datos, error, imprimirPdf, insignia, ir, misBodegas, vacio } from '../comun.js';

/** parametro: credencial (T:…) del trabajador. */
export function finiquito(parametro) {
  const t = parametro && maestros.trabajadores.find((x) => x.qr_id === parametro);
  const buscador = buscadorTrabajador({ marcador: 'Nombre o RUT de quien se va', limpiar: true, filtro: (x) => x.estado !== 'NO VIGENTE', alElegir: (x) => { if (x) ir('finiquito', x.qr_id); } });
  const contenido = h('div', { class: 'pila' }, t ? cargando() : vacio('Elige al trabajador que se va', 'Verás todo lo que tiene a cargo para registrar qué devuelve y qué se da de baja.'));
  const nodo = h('div', { class: 'pila' }, buscador.nodo, contenido);
  if (t) cargar(t, contenido, nodo);
  return nodo;
}

async function cargar(t, zona, nodo) {
  try {
    const r = await llamar('finiquito.preparar', { rut: t.rut });
    if (r.trabajador.estado === 'NO VIGENTE') zona.replaceChildren(h('p', { class: 'aviso' }, `${r.trabajador.nombre_completo} ya no está vigente.`));
    else nodo.alLeer = checklist(r.trabajador, r.cargos, zona, crypto.randomUUID());
  } catch (e) {
    zona.replaceChildren(error(e, () => cargar(t, zona, nodo)));
  }
}

/** Devuelve la función que recibe los códigos escaneados. */
function checklist(t, cargos, zona, idCliente) {
  const items = cargos.map((c) => ({ c, devuelve: 0, baja: 0, motivo: '' }));
  const d = { bodega_id: misBodegas().some((b) => b.id === t.bodega_id && b.activa) ? t.bodega_id : '', fecha_salida: t.fecha_salida || hoyIso(), comentario: '', como: 'pantalla', n_formulario_papel: '', foto: '' };
  const firma = crearFirma(estado);
  const falta = (i) => i.c.cantidad - i.devuelve - i.baja;
  const pendientes = () => items.filter((i) => falta(i) > 0);

  const cerrar = h('button', { type: 'button', class: 'boton principal', onclick: registrar }, 'Cerrar finiquito');
  const situacion = h('p', { role: 'status' });
  const mensaje = h('p', { class: 'aviso-error', role: 'alert', hidden: true });

  /** Qué impide cerrar, o ''. */
  function impedimento() {
    if (!d.bodega_id) return 'Elige la bodega que recibe.';
    if (items.some((i) => falta(i) < 0)) return 'Hay ítems con más unidades de las que tiene a cargo.';
    if (items.some((i) => i.baja && !i.motivo.trim())) return 'Escribe el motivo de cada baja.';
    if (d.como === 'pantalla' && !firma.firmada()) return 'Falta la firma del trabajador.';
    if (d.como === 'papel' && !d.n_formulario_papel.trim()) return 'Falta el N° del formulario en papel.';
    if (d.como === 'papel' && !d.foto) return 'Falta la foto del formulario firmado.';
    if (d.como === 'ninguna' && !d.comentario.trim()) return 'Explica en la observación por qué no firma.';
    if (pendientes().length && !d.comentario.trim()) return 'Para cerrar con ítems pendientes, explica el motivo en la observación.';
    return '';
  }
  function estado() {
    const p = pendientes().length, no = impedimento();
    situacion.className = p ? 'aviso' : 'aviso-ok';
    situacion.textContent = !items.length ? 'No tiene nada a cargo. Se puede cerrar.' : p ? `${plural(p, 'ítem sigue', 'ítems siguen')} sin resolver.` : 'Todo resuelto.';
    cerrar.disabled = !!no;
    cerrar.textContent = p ? `Cerrar con ${plural(p, 'pendiente', 'pendientes')}` : 'Cerrar finiquito';
    ayuda.textContent = no;
  }
  const ayuda = h('span', { class: 'nota' });

  /* ---------- Ítems ---------- */

  const cuerpo = h('tbody');
  function pintarItems() {
    cuerpo.replaceChildren(...items.map((i) => {
      const c = i.c, serie = !!c.n_serie;
      const quedan = h('td', { class: 'der numero' });
      const ver = () => { const f = falta(i); quedan.replaceChildren(f === 0 ? h('span', { class: 'insignia bien' }, 'Resuelto') : h('span', { class: 'insignia ' + (f < 0 ? 'mal' : 'ojo') }, f < 0 ? 'Sobran ' + -f : 'Faltan ' + f)); motivo.hidden = !i.baja; estado(); };
      const motivo = h('input', { type: 'text', class: 'entrada chica', value: i.motivo, maxlength: '300', placeholder: 'Motivo de la baja', 'aria-label': 'Motivo de la baja de ' + c.descripcion, oninput: (e) => { i.motivo = e.target.value; estado(); } });
      const casilla = (k, nombre) => h('td', { class: 'der' }, serie
        ? h('input', { type: 'checkbox', checked: i[k] === 1, 'aria-label': `${nombre}: ${c.descripcion} serie ${c.n_serie}`, onchange: (e) => { i[k] = e.target.checked ? 1 : 0; if (e.target.checked) i[k === 'devuelve' ? 'baja' : 'devuelve'] = 0; pintarItems(); } })
        : h('input', { type: 'number', min: '0', max: String(c.cantidad), class: 'copias', value: String(i[k]), 'aria-label': `${nombre}: ${c.descripcion}`, onfocus: (e) => e.target.select(), oninput: (e) => { i[k] = Math.max(0, parseInt(e.target.value, 10) || 0); ver(); } }));
      const fila = h('tr', {}, h('td', {}, c.codigo), h('td', {}, c.descripcion, serie && h('span', { class: 'nota' }, ' Serie ' + c.n_serie), motivo), h('td', { class: 'der numero' }, formatoNumero(c.cantidad)), h('td', { class: 'der numero' }, c.valor_total ? formatoClp(c.valor_total) : ''),
        casilla('devuelve', 'Devuelve'), casilla('baja', 'Dar de baja'), quedan);
      ver();
      return fila;
    }));
  }
  const todoDevuelto = () => { items.forEach((i) => { i.devuelve = i.c.cantidad; i.baja = 0; i.motivo = ''; }); pintarItems(); };

  /* ---------- Firma ---------- */

  const zonaFirma = h('div', { class: 'pila' });
  function pintarFirma() {
    const foto = h('input', { type: 'file', accept: 'image/*', class: 'oculto', onchange: async (e) => {
      if (!e.target.files[0]) return;
      try { d.foto = await reducirFoto(e.target.files[0]); } catch (x) { aviso(x.message, 'mal'); }
      pintarFirma();
      estado();
    } });
    zonaFirma.replaceChildren(...{
      pantalla: () => [firma.nodo],
      papel: () => [h('label', { class: 'campo' }, 'N° del formulario', h('input', { type: 'text', value: d.n_formulario_papel, maxlength: '30', oninput: (e) => { d.n_formulario_papel = e.target.value; estado(); } })),
        d.foto ? h('p', {}, h('img', { class: 'miniatura', src: d.foto, alt: 'Foto del formulario' }), h('button', { type: 'button', class: 'enlace', onclick: () => { d.foto = ''; pintarFirma(); estado(); } }, 'Quitar foto')) : h('label', { class: 'boton' }, icono('camara'), 'Elegir foto del formulario', foto)],
      ninguna: () => [h('p', { class: 'nota' }, 'Explica el motivo en la observación, por ejemplo: "No se presentó a firmar".')]
    }[d.como]());
  }
  const opcion = (k, nombre) => h('label', { class: 'casilla' }, h('input', { type: 'radio', name: 'como', checked: d.como === k, onchange: () => { d.como = k; pintarFirma(); estado(); } }), nombre);

  /* ---------- Cierre ---------- */

  async function registrar() {
    const p = pendientes();
    const texto = `${t.nombre_completo} quedará NO VIGENTE y no podrá recibir entregas.` + (p.length ? ` ${plural(p.length, 'ítem seguirá', 'ítems seguirán')} a su cargo: ${p.map((i) => i.c.descripcion).slice(0, 5).join(', ')}.` : '');
    if (!await confirmar('Cerrar finiquito', texto, p.length ? 'Cerrar con pendientes' : 'Cerrar finiquito')) return;
    cerrar.disabled = true;
    cerrar.textContent = 'Registrando…';
    mensaje.hidden = true;
    const lineas = items.flatMap(({ c, devuelve, baja, motivo }) => [
      devuelve && { codigo: c.codigo, n_serie: c.n_serie, cantidad: devuelve, accion: 'DEVOLVER' }, baja && { codigo: c.codigo, n_serie: c.n_serie, cantidad: baja, accion: 'BAJA', comentario: motivo.trim() }].filter(Boolean));
    try {
      const a = await llamar('finiquito.cerrar', {
        id_cliente: idCliente, rut: t.rut, bodega_id: d.bodega_id, fecha_salida: d.fecha_salida, comentario: d.comentario.trim(), items: lineas, forzar: p.length > 0,
        firma: d.como === 'pantalla' ? firma.exportar() : undefined, n_formulario_papel: d.como === 'papel' ? d.n_formulario_papel.trim() : undefined, foto: d.como === 'papel' ? d.foto : undefined
      });
      maestros.sincronizar().catch(() => {});
      listo(a);
    } catch (e) {
      mensaje.textContent = e.message;
      mensaje.hidden = false;
      estado();
    }
  }
  function listo(a) {
    const conPdf = (usar) => async () => usar((await obtenerPdf(a.n_acta)).pdf);
    zona.replaceChildren(h('div', { class: 'panel' }, h('h2', {}, 'Finiquito cerrado'), h('p', {}, `${t.nombre_completo} quedó NO VIGENTE. Se registró el acta N° ${a.n_acta}. Imprímela para la carpeta laboral.`),
      h('div', { class: 'acciones inicio' }, boton('Imprimir acta de cierre', 'imprimir', conPdf(imprimirPdf), 'principal'), boton('Descargar PDF', 'descargar', conPdf((pdf) => descargar(pdf, nombreArchivo(a)))), h('button', { type: 'button', class: 'boton', onclick: () => ir('actas', a.n_acta) }, icono('acta'), 'Ver acta'))));
    window.scrollTo(0, 0);
    obtenerPdf(a.n_acta).catch(() => {}); // deja guardado el PDF definitivo aunque no se imprima ahora
  }

  if (sesion().firma_obligatoria === false) d.como = 'ninguna';
  pintarFirma();
  zona.replaceChildren(
    h('div', { class: 'panel' }, h('h2', {}, t.nombre_completo, ' ', t.estado !== 'VIGENTE' ? insignia(t.estado) : ''), datos([['RUT', formatoRut(t.rut)], ['Cargo', t.cargo], ['Sucursal', t.sucursal], ['Supervisor', t.supervisor]])),
    items.length ? h('div', {},
      h('div', { class: 'cabeza-lista' }, h('h2', {}, 'Lo que tiene a cargo'), h('button', { type: 'button', class: 'boton', onclick: todoDevuelto }, icono('listo'), 'Devuelve todo')),
      h('div', { class: 'tabla libre' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Código'), h('th', {}, 'Producto'), ['A cargo', 'Valor', 'Devuelve', 'Dar de baja', ''].map((x) => h('th', { class: 'der' }, x)))), cuerpo))) : '',
    situacion,
    h('div', { class: 'columnas' },
      h('div', { class: 'panel' }, h('h2', {}, 'Cierre'), h('div', { class: 'dos' },
        h('label', { class: 'campo' }, 'Bodega que recibe', h('select', { onchange: (e) => { d.bodega_id = e.target.value; estado(); } }, d.bodega_id ? '' : h('option', { value: '' }, 'Elige…'), misBodegas().filter((b) => b.activa).map((b) => h('option', { value: b.id, selected: b.id === d.bodega_id }, b.nombre)))),
        h('label', { class: 'campo' }, 'Fecha de salida', h('input', { type: 'date', value: d.fecha_salida, onchange: (e) => { d.fecha_salida = e.target.value; } }))),
      h('label', { class: 'campo' }, 'Observación', h('textarea', { rows: '4', maxlength: '300', oninput: (e) => { d.comentario = e.target.value; estado(); } }))),
      h('div', { class: 'panel' }, h('h2', {}, 'Firma del trabajador'), h('div', { class: 'opciones', role: 'radiogroup', 'aria-label': 'Cómo firma' }, opcion('pantalla', 'En pantalla'), opcion('papel', 'Firmó en papel'), opcion('ninguna', 'No firma')), zonaFirma)),
    mensaje, h('div', { class: 'acciones' }, ayuda, cerrar));
  pintarItems();
  estado();

  return (r) => {
    if (r.tipo !== 'PRODUCTO' && r.tipo !== 'SERIE') return 'Lee la etiqueta de un producto o una serie.';
    const i = items.find((x) => (r.tipo === 'SERIE' ? x.c.n_serie === r.item.n_serie : x.c.codigo === r.item.codigo && !x.c.n_serie));
    if (!i) return 'No está en la lista de lo que tiene a cargo.';
    if (falta(i) <= 0) return `${i.c.descripcion}: ya está todo resuelto.`;
    i.devuelve += 1;
    pintarItems();
    aviso(`Devuelve 1: ${i.c.descripcion}`);
    return '';
  };
}
