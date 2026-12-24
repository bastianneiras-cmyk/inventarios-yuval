/** cargos.js — Lo que tiene a cargo cada trabajador, su historial y los PDF, de a uno o masivos. */
import { descargar, h, icono } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoClp, formatoFecha, formatoNumero, formatoRut, hoyIso, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { blobABase64 } from '../../shared/js/pdf-acta.js';
import { aviso, boton, buscadorTrabajador, campoLista, campoTexto, cargando, confirmar, datos, error, esAdmin, imprimirPdf, insignia, ir, opcionesBodega, pestanas, registra, traerTodo, ventana } from '../comun.js';
import { crearZip } from '../excel.js';
import { nombrePdfCargos, pdfCargos } from '../pdf-cargos.js';
import { crearTabla } from '../tabla.js';
import { formularioEnPapel } from './actas.js';
import { claseMovimiento, COLUMNAS, fichaMovimiento } from './movimientos.js';

const TALLAS = [['Camisa', 'talla_camisa'], ['Polera', 'talla_polera'], ['Pantalón', 'talla_pantalon'], ['Calzado', 'talla_calzado'], ['Geólogo', 'talla_geologo'], ['Polar', 'talla_polar']];
const MAX_LOTE = 300;

/** parametro: el código de credencial (T:…) de un trabajador, o nada para la lista. */
export function cargos(parametro) {
  const t = parametro && maestros.trabajadores.find((x) => x.qr_id === parametro);
  if (parametro && !t) return h('div', {}, h('p', { class: 'aviso' }, 'Ese trabajador no existe o no puedes verlo.'), h('a', { href: '#cargos' }, 'Ver todos'));
  return t ? ficha(t) : lista();
}

/* ---------- Lista ---------- */

function lista() {
  let texto = '', bodega = '', sucursal = '', estado = '', conCargos = true, filas = [];
  const elegidos = h('div', { class: 'barra-seleccion', hidden: true });
  const tabla = crearTabla({
    titulo: 'Cargos por trabajador', orden: 'nombre_completo', alAbrir: (x) => ir('cargos', x.qr_id),
    seleccion: esAdmin() ? { clave: (x) => x.rut, alCambiar: pintarSeleccion } : null,
    columnas: [
      { id: 'nombre_completo', titulo: 'Trabajador' }, { id: 'rut', titulo: 'RUT', valor: (x) => formatoRut(x.rut), clase: 'numero' }, { id: 'cargo', titulo: 'Cargo' }, { id: 'sucursal', titulo: 'Sucursal' }, { id: 'supervisor', titulo: 'Supervisor' },
      { id: 'estado', titulo: 'Estado', celda: (x) => insignia(x.estado) }, { id: 'items', titulo: 'Ítems', tipo: 'num' }, { id: 'unidades', titulo: 'Unidades', tipo: 'num' }, { id: 'valor_total', titulo: 'Valor', tipo: 'clp' },
      { id: 'vencidas', titulo: 'Atrasados', tipo: 'num', celda: (x) => (x.vencidas ? h('span', { class: 'insignia mal' }, String(x.vencidas)) : '') }
    ]
  });

  function filtrar() {
    const palabras = paraBuscar(texto.replace(/(\d)\.(?=\d)/g, '$1')).split(/\s+/).filter(Boolean);
    tabla.poner(filas.filter((x) => (!conCargos || x.items) && (!bodega || x.bodega_id === bodega) && (!sucursal || x.sucursal === sucursal) && (!estado || x.estado === estado) &&
      palabras.every((p) => paraBuscar(`${x.nombre_completo} ${x.rut} ${x.cargo} ${x.supervisor}`).includes(p))));
  }
  async function cargar() {
    try {
      const r = new Map((await llamar('cargos.resumen')).map((x) => [x.rut, x]));
      filas = maestros.trabajadores.filter((t) => t.estado !== 'NO VIGENTE' || r.has(t.rut)).map((t) => ({ ...t, ...(r.get(t.rut) || { items: 0, unidades: 0, valor_total: 0, vencidas: 0 }) }));
      filtrar();
    } catch (e) {
      tabla.fallar(e, cargar);
    }
  }

  function pintarSeleccion(m) {
    elegidos.hidden = !m.size;
    const conCorreo = [...m.values()].filter((x) => x.email).length;
    elegidos.replaceChildren(h('strong', {}, plural(m.size, 'trabajador elegido', 'trabajadores elegidos')),
      boton('Descargar ZIP con los PDF', 'descargar', (b) => descargarZip([...m.keys()], b)),
      boton(`Enviar por correo (${conCorreo})`, 'correo', (b) => enviarVarios([...m.values()], b)));
  }

  cargar();
  const sucursales = [...new Set(maestros.trabajadores.map((t) => t.sucursal).filter(Boolean))].sort();
  return Object.assign(h('div', {},
    h('div', { class: 'filtros' },
      campoTexto('Buscar por nombre, RUT, cargo o supervisor', (v) => { texto = v; filtrar(); }),
      campoLista('Bodega', opcionesBodega('Todas'), (v) => { bodega = v; filtrar(); }),
      campoLista('Sucursal', [['', 'Todas'], ...sucursales.map((s) => [s, s])], (v) => { sucursal = v; filtrar(); }),
      campoLista('Estado', [['', 'Todos'], ['VIGENTE', 'Vigente'], ['LICENCIA', 'Licencia'], ['NO VIGENTE', 'No vigente']], (v) => { estado = v; filtrar(); }),
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { conCargos = e.target.checked; filtrar(); } }), 'Solo con algo a cargo')),
    elegidos, tabla.nodo), { alVolver: cargar });
}

const avance = (b, i, n) => { b.lastChild.textContent = `Preparando ${i} de ${n}`; };

async function descargarZip(ruts, b) {
  if (ruts.length > MAX_LOTE) throw new Error(`Elige hasta ${MAX_LOTE} trabajadores por archivo.`);
  const rotulo = b.lastChild.textContent;
  try {
    const fichas = await llamar('cargos.lote', { ruts }), archivos = [], usados = {};
    for (const f of fichas) {
      avance(b, archivos.length + 1, fichas.length);
      const base = nombrePdfCargos(f.trabajador), n = usados[base] = (usados[base] || 0) + 1; // dos personas con el mismo nombre
      archivos.push({ nombre: n > 1 ? base.replace('.pdf', `_${n}.pdf`) : base, datos: new Uint8Array(await (await pdfCargos(f)).arrayBuffer()) });
    }
    descargar(crearZip(archivos), `Cargos_${hoyIso()}.zip`);
    aviso(`ZIP listo con ${plural(archivos.length, 'PDF', 'PDF')}.`);
  } finally {
    b.lastChild.textContent = rotulo;
  }
}

async function enviarVarios(trabajadores, b) {
  const con = trabajadores.filter((t) => t.email), sin = trabajadores.length - con.length;
  if (!con.length) throw new Error('Ninguno de los elegidos tiene correo. Agrégalo en Maestros.');
  if (con.length > MAX_LOTE) throw new Error(`Elige hasta ${MAX_LOTE} trabajadores por envío.`);
  if (!await confirmar('Enviar cargos por correo', `${con.length === 1 ? 'Se enviará' : 'Se enviarán'} ${plural(con.length, 'correo', 'correos')} a la dirección registrada de cada trabajador, con el PDF de lo que tiene a cargo.${sin ? ` ${plural(sin, 'elegido no tiene correo y no recibirá nada', 'elegidos no tienen correo y no recibirán nada')}.` : ''}`, `Enviar ${plural(con.length, 'correo', 'correos')}`)) return;
  const rotulo = b.lastChild.textContent, enviados = [];
  let falla = null;
  try {
    const fichas = await llamar('cargos.lote', { ruts: con.map((t) => t.rut) });
    for (const f of fichas) {
      avance(b, enviados.length + 1, fichas.length);
      await llamar('cargos.enviarCorreo', { rut: f.trabajador.rut, pdf: await blobABase64(await pdfCargos(f)) });
      enviados.push(f.trabajador.rut);
    }
  } catch (e) {
    falla = e;
  }
  b.lastChild.textContent = rotulo;
  if (!falla) return aviso(`${enviados.length === 1 ? 'Se envió' : 'Se enviaron'} ${plural(enviados.length, 'correo', 'correos')}.`);
  const faltan = con.filter((t) => !enviados.includes(t.rut));
  ventana('El envío se detuvo', () => [h('p', { class: 'aviso-error' }, falla.message), h('p', {}, `Se enviaron ${enviados.length} de ${con.length}. Faltaron:`), h('ul', { class: 'lista-simple' }, faltan.map((t) => h('li', {}, t.nombre_completo)))]);
}

/* ---------- Ficha de un trabajador ---------- */

/** Tabla de cargos, común a esta ficha y a la de equipos. */
export const COLUMNAS_CARGOS = [
  { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'talla', titulo: 'Talla' }, { id: 'n_serie', titulo: 'Serie' }, { id: 'cantidad', titulo: 'Cantidad', tipo: 'num' },
  { id: 'fecha_entrega', titulo: 'Entregado', tipo: 'fecha' }, { id: 'fecha_devolucion', titulo: 'Debe devolver', tipo: 'fecha' },
  { id: 'alertas', titulo: 'Atención', valor: (c) => [c.devolucion_vencida && 'Devolución atrasada', c.certificacion_vencida && 'Certificación vencida', c.vida_util_cumplida && `Vida útil cumplida el ${formatoFecha(c.fin_vida_util)}`].filter(Boolean).join('. '), clase: 'texto-alerta' },
  { id: 'valor_total', titulo: 'Valor', tipo: 'clp' }
];

function ficha(t) {
  const contenido = h('div', { class: 'pila' }, cargando());
  const cambiar = buscadorTrabajador({ marcador: 'Ver a otro trabajador', limpiar: true, alElegir: (x) => { if (x) ir('cargos', x.qr_id); } });

  async function cargar() {
    try {
      const r = await llamar('cargos.trabajador', { rut: t.rut }), x = r.trabajador;
      const conPdf = (conHistorial, usar) => async () => usar(await pdfCargos(r, conHistorial() ? (await traerTodo('cargos.historial', { rut: t.rut })).filas : null));
      const incluir = h('input', { type: 'checkbox' }), si = () => incluir.checked;
      const hoy = crearTabla({ titulo: 'Cargos de ' + x.nombre_completo, orden: 'codigo', columnas: COLUMNAS_CARGOS, siVacio: ['No tiene nada a cargo.'], clase: 'corta', alAbrir: (c) => ir('trazabilidad', c.n_serie ? maestros.serie(c.n_serie)?.qr_id : maestros.producto(c.codigo)?.qr_id) });
      hoy.poner(r.cargos);
      let historial = null;
      const zona = h('div', {}, hoy.nodo);
      const C = COLUMNAS;
      const ver = (k) => {
        if (k === 'historial' && !historial) {
          historial = crearTabla({
            titulo: 'Historial de ' + x.nombre_completo, orden: 'fecha_hora', asc: false, claseFila: claseMovimiento, clase: 'corta', siVacio: ['Todavía no tiene movimientos.'],
            columnas: [C.fecha, C.tipo, C.codigo, C.descripcion, C.serie, C.cantidad, C.cargo, C.bodega, C.acta, C.estado, C.usuario, C.comentario],
            pedir: (p) => llamar('cargos.historial', { rut: t.rut, ...p }), alAbrir: (m) => fichaMovimiento(m, () => { cargar(); })
          });
        }
        zona.replaceChildren((k === 'historial' ? historial : hoy).nodo);
      };
      contenido.replaceChildren(
        h('div', { class: 'panel ficha-persona' },
          h('div', {}, h('h2', {}, x.nombre_completo, ' ', x.estado !== 'VIGENTE' ? insignia(x.estado) : ''),
            datos([['RUT', formatoRut(x.rut)], ['Cargo', x.cargo], ['Sucursal', x.sucursal], ['Supervisor', x.supervisor], ['Bodega', x.bodega_id && maestros.nombreBodega(x.bodega_id)], ['Ingreso', formatoFecha(x.fecha_ingreso)], ['Salida', formatoFecha(x.fecha_salida)], ['Correo', x.email],
              ['Tallas', TALLAS.filter(([, k]) => x[k]).map(([n, k]) => `${n} ${x[k]}`).join(' · ')]])),
          h('div', { class: 'total-cargo' }, h('span', { class: 'cifra-nombre' }, 'A cargo hoy'), h('strong', { class: 'numero' }, formatoClp(r.valor_total)), h('span', { class: 'nota' }, plural(r.unidades, 'unidad', 'unidades') + ' en ' + plural(r.cargos.length, 'ítem', 'ítems')))),
        h('div', { class: 'acciones inicio' },
          boton('Imprimir PDF de cargos', 'imprimir', conPdf(si, imprimirPdf), 'principal'), boton('Descargar', 'descargar', conPdf(si, (pdf) => descargar(pdf, nombrePdfCargos(x)))),
          h('label', { class: 'casilla' }, incluir, 'Con historial'),
          registra() && boton('Enviar por correo', 'correo', async () => {
            if (!x.email) throw new Error('No tiene un correo registrado. Agrégalo en Maestros.');
            if (!await confirmar('Enviar por correo', `Se enviará el PDF de cargos a ${x.email}.`, 'Enviar')) return;
            await conPdf(si, async (pdf) => { const e = await llamar('cargos.enviarCorreo', { rut: x.rut, pdf: await blobABase64(pdf) }); aviso('Enviado a ' + e.para); })();
          }),
          registra() && x.estado !== 'NO VIGENTE' && h('button', { type: 'button', class: 'boton', onclick: () => formularioEnPapel(x) }, icono('acta'), 'Formulario en papel'),
          esAdmin() && x.estado !== 'NO VIGENTE' && h('button', { type: 'button', class: 'boton', onclick: () => ir('finiquito', x.qr_id) }, icono('finiquito'), 'Finiquito')),
        h('div', {}, pestanas([['hoy', `A cargo hoy (${formatoNumero(r.cargos.length)})`], ['historial', 'Historial completo']], 'hoy', ver, 'Qué ver'), zona));
    } catch (e) {
      contenido.replaceChildren(error(e, cargar));
    }
  }
  cargar();
  return h('div', { class: 'pila' }, h('div', { class: 'barra-ficha' }, h('a', { href: '#cargos', class: 'volver' }, icono('volver'), 'Todos los trabajadores'), cambiar.nodo), contenido);
}
