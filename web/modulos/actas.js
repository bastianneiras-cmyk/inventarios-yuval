/** actas.js — Buscar actas, ver su ficha, imprimir, enviar, anular y cerrar traspasos con faltantes. */
import { base64ABlob, descargar, h, icono } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoClp, formatoFecha, formatoFechaHora, formatoNumero, formatoRut, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { nombreArchivo, obtenerPdf, TITULOS } from '../../shared/js/pdf-acta.js';
import { aviso, boton, campoLista, campoTexto, cargando, datos, error, esAdmin, imprimirPdf, insignia, irTrabajador, misBodegas, opcionesBodega, puedeAnular, registra, ventana, ventanaFormulario } from '../comun.js';
import { crearTabla } from '../tabla.js';
import { pdfFormulario } from '../pdf-cargos.js';

const contraparte = (a) => a.trabajador || (a.bodega_destino ? 'Hacia ' + maestros.nombreBodega(a.bodega_destino) : '');
const estadoDe = (a) => (a.estado !== 'VIGENTE' ? a.estado : a.estado_traspaso || 'VIGENTE');

/** parametro: 'transito' o un N° de acta. */
export function actas(parametro) {
  const f = { texto: '', tipo: '', estado: '', bodega_id: '', desde: '', hasta: '', en_transito: parametro === 'transito' };
  const tabla = crearTabla({
    titulo: 'Actas', siVacio: ['No hay actas con ese filtro.'], claseFila: (a) => (a.estado === 'ANULADA' ? 'apagada' : ''),
    columnas: [
      { id: 'n_acta', titulo: 'N°', tipo: 'num', fija: true }, { id: 'tipo', titulo: 'Tipo', fija: true }, { id: 'fecha', titulo: 'Fecha', tipo: 'fechahora', fija: true },
      { id: 'contraparte', titulo: 'Trabajador o destino', fija: true, valor: contraparte }, { id: 'bodega', titulo: 'Bodega', fija: true, valor: (a) => maestros.nombreBodega(a.bodega_id) },
      { id: 'lineas', titulo: 'Líneas', tipo: 'num', fija: true }, { id: 'n_formulario_papel', titulo: 'Formulario en papel', fija: true }, { id: 'estado', titulo: 'Estado', fija: true, valor: estadoDe, celda: (a) => insignia(estadoDe(a)) },
      { id: 'usuario', titulo: 'Registró', fija: true, celda: (a) => h('span', { title: a.usuario }, a.usuario.split('@')[0]) }, { id: 'comentario', titulo: 'Comentario', soloArchivo: true }
    ],
    pedir: (p) => llamar('acta.listar', { ...f, ...p }), alAbrir: (a) => fichaActa(a.n_acta, () => tabla.recargar(true))
  });
  const poner = (k) => (v) => { f[k] = v; tabla.recargar(); };
  if (/^\d+$/.test(parametro || '')) setTimeout(() => fichaActa(Number(parametro), () => tabla.recargar(true)));
  return Object.assign(h('div', {},
    h('div', { class: 'filtros' },
      campoTexto('Buscar por N°, trabajador, guía o formulario', poner('texto'), { espera: 350 }),
      campoLista('Tipo', [['', 'Todos'], ...Object.keys(TITULOS).map((t) => [t, t])], poner('tipo')),
      campoLista('Estado', [['', 'Todos'], ['VIGENTE', 'Vigentes'], ['ANULADA', 'Anuladas'], ['ANULADA EN PARTE', 'Anuladas en parte']], poner('estado')),
      campoLista('Bodega', opcionesBodega('Todas'), poner('bodega_id')),
      campoTexto('Desde', poner('desde'), { tipo: 'date' }), campoTexto('Hasta', poner('hasta'), { tipo: 'date' }),
      h('label', { class: 'casilla' }, h('input', { type: 'checkbox', checked: f.en_transito, onchange: (e) => poner('en_transito')(e.target.checked) }), 'Solo traspasos en camino'),
      registra() && h('button', { type: 'button', class: 'boton', onclick: () => formularioEnPapel() }, icono('imprimir'), 'Formulario en papel')),
    tabla.nodo), { alVolver: () => tabla.recargar(true) });
}

/** Formulario de entrega para llenar a mano, vacío o con los datos de un trabajador. */
export function formularioEnPapel(trabajador) {
  ventanaFormulario('Formulario de entrega en papel', {
    intro: 'Para cuando no se pueda usar el teléfono. Después se registra en la versión móvil, con el N° del formulario y una foto del documento firmado.',
    boton: 'Preparar impresión', valores: { rut: trabajador?.rut, bodega: trabajador?.bodega_id, copias: '1' },
    campos: [
      { id: 'rut', nombre: 'Trabajador', tipo: 'trabajador', entero: true, ayuda: 'Opcional. Sin trabajador sale con los datos en blanco.' },
      { id: 'bodega', nombre: 'Bodega', tipo: 'lista', vacia: 'En blanco', opciones: misBodegas().map((b) => [b.id, b.nombre]) },
      { id: 'numero', nombre: 'Primer N° de formulario', max: '20', ejemplo: '0-2030', ayuda: 'Opcional. Sube de uno en uno en cada copia.' },
      { id: 'copias', nombre: 'Copias', tipo: 'numero', requerido: true }
    ],
    alEnviar: async (v) => {
      const copias = Number(v.copias);
      if (!(Number.isInteger(copias) && copias >= 1 && copias <= 100)) throw Object.assign(new Error('Indica entre 1 y 100 copias.'), { extra: { campo: 'copias' } });
      if (v.numero && !/\d$/.test(v.numero)) throw Object.assign(new Error('El N° debe terminar en un número, por ejemplo 0-2030.'), { extra: { campo: 'numero' } });
      const pdf = await pdfFormulario({ trabajador: v.rut ? maestros.trabajador(v.rut) : null, bodega: v.bodega ? maestros.nombreBodega(v.bodega) : '', numero: v.numero, copias });
      ventana('Formulario listo', () => [h('p', {}, plural(copias, 'página', 'páginas') + ' en tamaño carta.'), h('div', { class: 'acciones' },
        h('button', { type: 'button', class: 'boton', onclick: () => descargar(pdf, 'Formulario_de_entrega.pdf') }, icono('descargar'), 'Descargar'),
        h('button', { type: 'button', class: 'boton principal', onclick: () => imprimirPdf(pdf) }, icono('imprimir'), 'Imprimir'))]);
    }
  });
}

/* ---------- Ficha ---------- */

export function fichaActa(nActa, alCambiar) {
  const cambio = () => { if (alCambiar) alCambiar(); };
  ventana('Acta N° ' + nActa, (cerrar) => {
    const zona = h('div', { class: 'pila' }, cargando());
    async function cargar() {
      try {
        const a = await llamar('acta.obtener', { n_acta: nActa }), d = a.datos;
        const sinPdf = !a.tiene_pdf && !registra();
        const conPdf = (usar) => async () => { const r = await obtenerPdf(nActa); usar(r.pdf, r.acta); };
        const anulable = a.estado !== 'ANULADA' && puedeAnular(a.usuario, a.fecha) && (a.tipo !== 'FINIQUITO' || esAdmin()) && (a.tipo !== 'TRASPASO' || a.estado_traspaso === 'EN TRÁNSITO');
        zona.replaceChildren(...[
          h('p', {}, h('strong', {}, TITULOS[a.tipo] || a.tipo), ' ', insignia(estadoDe(a))),
          h('div', { class: 'acciones inicio' },
            !sinPdf && boton('Imprimir', 'imprimir', conPdf((pdf) => imprimirPdf(pdf)), 'principal'), !sinPdf && boton('Descargar PDF', 'descargar', conPdf((pdf, x) => descargar(pdf, nombreArchivo(x)))),
            registra() && h('button', { type: 'button', class: 'boton', onclick: () => enviarCorreo(a) }, icono('correo'), 'Enviar'),
            a.tiene_foto && boton('Ver foto', 'camara', async () => {
              const r = await llamar('acta.obtener', { n_acta: nActa, incluir_foto: true });
              ventana('Foto del acta N° ' + nActa, () => h('img', { class: 'foto-acta', alt: 'Foto adjunta al acta', src: URL.createObjectURL(base64ABlob(r.foto, 'image/jpeg')) }), { clase: 'ancha' });
            })),
          sinPdf && h('p', { class: 'aviso' }, 'El PDF de esta acta todavía no se genera. Pide a la bodega que la abra.'),
          datos([
            ['Fecha', formatoFechaHora(a.fecha)], ['Trabajador', d.trabajador && h('button', { type: 'button', class: 'enlace', onclick: () => { cerrar(); irTrabajador(d.trabajador.rut); } }, d.trabajador.nombre)],
            ['RUT', d.trabajador && formatoRut(d.trabajador.rut)], ['Cargo', d.trabajador && d.trabajador.cargo], ['Bodega', d.bodega], ['Destino', d.bodega_destino], ['Transporta', a.transportista], ['N° de guía', a.n_guia],
            ['Formulario en papel', a.n_formulario_papel], ['Firma', a.tiene_firma ? 'En pantalla' : a.n_formulario_papel ? 'En papel' : d.trabajador ? 'Sin firma' : ''], ['Registró', `${d.entrega} (${a.usuario})`], ['Comentario', a.comentario]
          ]),
          h('h3', {}, plural(d.lineas.length, 'línea', 'líneas')),
          h('ul', { class: 'lista-simple' }, d.lineas.map((l) => {
            const p = (a.pendientes || []).find((x) => x.linea === l.linea);
            return h('li', {}, h('span', {}, h('strong', {}, l.codigo + ' '), l.descripcion, h('span', { class: 'nota' }, [l.talla && ` Talla ${l.talla}`, l.n_serie && ` Serie ${l.n_serie}`, l.estado_item && ' ' + l.estado_item.toLowerCase(), a.tipo === 'ENTREGA' && l.fecha_devolucion && ` devuelve el ${formatoFecha(l.fecha_devolucion)}`, a.tipo === 'COMPRA' && l.valor_unitario && ` a ${formatoClp(l.valor_unitario)}`].filter(Boolean).join(' ·')),
              p && a.estado !== 'ANULADA' && h('span', { class: 'aviso linea-aviso' }, `${p.pendiente} sin recibir `, esAdmin() && a.estado_traspaso === 'PARCIAL' && h('button', { type: 'button', class: 'enlace', onclick: () => resolver(a, l, p, () => { cargar(); cambio(); }) }, 'Resolver'))),
            h('strong', { class: 'numero' }, formatoNumero(l.cantidad)));
          })),
          anulable && h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'boton', onclick: () => anular(a, () => { cargar(); cambio(); }) }, icono('borrar'), 'Anular acta'))
        ].filter(Boolean));
      } catch (e) {
        zona.replaceChildren(error(e, cargar));
      }
    }
    cargar();
    return zona;
  }, { clase: 'lateral' });
}

function enviarCorreo(a) {
  ventanaFormulario('Enviar acta N° ' + a.n_acta, {
    boton: 'Enviar correo', valores: { para: maestros.trabajador(a.rut_trabajador)?.email }, campos: [{ id: 'para', nombre: 'Correo', tipo: 'correo', requerido: true, entero: true }],
    alEnviar: async (v) => {
      await obtenerPdf(a.n_acta); // lo genera si todavía no existe
      const r = await llamar('acta.enviarCorreo', { n_acta: a.n_acta, para: v.para });
      aviso('Acta enviada a ' + r.para);
    }
  });
}

function anular(a, alTerminar) {
  ventanaFormulario('Anular acta N° ' + a.n_acta, {
    intro: 'El acta queda en el historial como anulada y sus movimientos se revierten.' + (a.tipo === 'FINIQUITO' ? ' El trabajador vuelve a quedar vigente y recupera sus cargos.' : ''),
    boton: 'Anular acta', campos: [{ id: 'motivo', nombre: 'Motivo', requerido: true, max: '200', entero: true }],
    alEnviar: async (v) => {
      await llamar('acta.anular', { n_acta: a.n_acta, motivo: v.motivo });
      aviso('Acta anulada. El stock y los cargos volvieron a como estaban.');
      maestros.sincronizar().catch(() => {});
      alTerminar();
    }
  });
}

/** Lo que salió y no llegó: vuelve al origen o se da de baja. */
function resolver(a, l, p, alTerminar) {
  ventanaFormulario('Resolver lo que no llegó', {
    intro: `${l.codigo} · ${l.descripcion}: ${plural(p.pendiente, 'unidad sigue', 'unidades siguen')} en camino.`, boton: 'Registrar', valores: { cantidad: String(p.pendiente) },
    campos: [
      { id: 'accion', nombre: 'Qué pasó', tipo: 'lista', requerido: true, opciones: [['VUELVE', `Volvió a ${maestros.nombreBodega(a.bodega_id)}`], ['BAJA', 'Se perdió o dañó: dar de baja']] },
      { id: 'cantidad', nombre: 'Unidades', tipo: 'numero', requerido: true }, { id: 'comentario', nombre: 'Motivo', requerido: true, entero: true }
    ],
    alEnviar: async (v) => {
      await llamar('traspaso.resolverFaltante', { n_acta: a.n_acta, linea: p.linea, ...v });
      aviso('Diferencia resuelta.');
      maestros.sincronizar().catch(() => {});
      alTerminar();
    }
  });
}
