/** configuracion.js — Datos de la empresa, declaración, revisión del stock contra el libro y auditoría. */
import { h } from '../../shared/js/dom.js';
import { actualizarSesion, llamar } from '../../shared/js/api.js';
import { formatoFechaHora, formatoNumero, formatoRut, plural } from '../../shared/js/formato.js';
import { aviso, boton, campoTexto, cargando, confirmar, datos, error, formulario, pestanas, ventana } from '../comun.js';
import { crearTabla } from '../tabla.js';
import { migracion } from './migracion.js';

const CAMPOS = [
  { id: 'razon_social', nombre: 'Razón social', requerido: true, ayuda: 'Aparece en las actas.' }, { id: 'nombre_empresa', nombre: 'Nombre visible', requerido: true }, { id: 'rut_empresa', nombre: 'RUT de la empresa', requerido: true },
  { id: 'sesion_horas', nombre: 'Duración de la sesión (horas)', tipo: 'numero', requerido: true, ayuda: 'Después pide ingresar otra vez. 168 horas es una semana.' },
  { id: 'texto_declaracion', nombre: 'Declaración que firma el trabajador', tipo: 'area', max: 2000, filas: 5, entero: true, ayuda: 'Solo cambia las actas nuevas. Las ya firmadas conservan su texto.' },
  { id: 'firma_obligatoria', nombre: 'Exigir firma', tipo: 'si', entero: true, ayuda: 'En entregas y devoluciones: firma en pantalla, o N° de formulario en papel con foto.' }
];

/** parametro: pestaña con que se abre. */
export function configuracion(parametro) {
  const zona = h('div', { class: 'zona-config' });
  const vistas = { empresa, saldos, migracion, auditoria }, primera = Object.keys(vistas).includes(parametro) ? parametro : 'empresa';
  const ver = (k) => zona.replaceChildren(vistas[k]());
  ver(primera);
  return h('div', {}, pestanas([['empresa', 'Empresa y actas'], ['saldos', 'Revisar stock'], ['migracion', 'Migrar planilla'], ['auditoria', 'Auditoría']], primera, ver, 'Qué configurar'), zona);
}

function empresa() {
  const zona = h('div', { class: 'panel angosto' }, cargando());
  (async function cargar() {
    try {
      const v = Object.fromEntries((await llamar('config.leer')).map((c) => [c.clave, c.valor]));
      zona.replaceChildren(formulario({
        campos: CAMPOS, boton: 'Guardar', valores: { ...v, rut_empresa: formatoRut(v.rut_empresa), firma_obligatoria: v.firma_obligatoria === 'SI' },
        alEnviar: async (valores) => {
          await llamar('config.guardar', { valores });
          await actualizarSesion();
          aviso('Configuración guardada.');
        }
      }));
    } catch (e) {
      zona.replaceChildren(error(e, cargar));
    }
  })();
  return zona;
}

function saldos() {
  const resultado = h('div', { class: 'pila', role: 'status' });
  const claves = (c) => Object.values(typeof c === 'object' ? c : { c }).filter(Boolean).join(' · ');
  const valor = (v) => (v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${x}`).join(', ') : String(v ?? 0));
  const revisar = async () => {
    const r = await llamar('saldos.verificar');
    if (r.cuadra) return resultado.replaceChildren(h('p', { class: 'aviso-ok' }, `Todo cuadra. Se revisaron ${plural(r.movimientos, 'movimiento', 'movimientos')}.`));
    resultado.replaceChildren(h('p', { class: 'aviso-error' }, `${plural(r.diferencias, 'saldo no coincide', 'saldos no coinciden')} con el libro.`),
      h('div', { class: 'tabla baja' }, h('table', {}, h('thead', {}, h('tr', {}, ['Hoja', 'Cuál', 'Guardado', 'Según el libro'].map((t) => h('th', {}, t)))),
        h('tbody', {}, r.detalle.map((d) => h('tr', {}, h('td', {}, d.hoja), h('td', {}, claves(d.clave)), h('td', { class: 'numero' }, valor(d.guardado)), h('td', { class: 'numero' }, valor(d.libro))))))),
      h('div', { class: 'acciones inicio' }, boton('Corregir según el libro', 'sincronizar', async () => {
        if (!await confirmar('Corregir saldos', `Se corregirán ${plural(r.diferencias, 'saldo', 'saldos')} para que coincidan con el libro de movimientos.`, 'Corregir')) return;
        aviso(`Se corrigieron ${formatoNumero((await llamar('saldos.reconstruir')).corregidos)}.`);
        await revisar();
      }, 'principal')));
  };
  return h('div', { class: 'panel angosto' }, h('p', {}, 'Compara el stock y los cargos guardados con la suma de todos los movimientos. Úsalo si alguien editó la planilla a mano.'),
    h('div', { class: 'acciones inicio' }, boton('Revisar ahora', 'listo', revisar)), resultado);
}

function auditoria() {
  const f = { desde: '', hasta: '', accion: '' };
  const tabla = crearTabla({
    titulo: 'Auditoría', siVacio: ['No hay registros con ese filtro.'],
    columnas: [{ id: 'fecha_hora', titulo: 'Fecha', tipo: 'fechahora', fija: true }, { id: 'usuario', titulo: 'Usuario', fija: true }, { id: 'accion', titulo: 'Acción', fija: true }, { id: 'entidad', titulo: 'En', fija: true }, { id: 'id_entidad', titulo: 'Registro', fija: true },
      { id: 'detalle', titulo: 'Detalle', soloArchivo: true, valor: (a) => (a.detalle ? JSON.stringify(a.detalle) : '') }],
    pedir: (p) => llamar('auditoria.listar', { ...f, ...p }),
    alAbrir: (a) => ventana(a.accion, () => [datos([['Fecha', formatoFechaHora(a.fecha_hora)], ['Usuario', a.usuario], ['En', a.entidad], ['Registro', a.id_entidad]]),
      a.detalle && h('pre', { class: 'detalle-json' }, JSON.stringify(a.detalle, null, 2))], { clase: 'lateral' })
  });
  const poner = (k) => (v) => { f[k] = v.trim(); tabla.recargar(); };
  return h('div', {}, h('div', { class: 'filtros' }, campoTexto('Acción, por ejemplo: acta, productos, usuarios', poner('accion'), { espera: 350 }), campoTexto('Desde', poner('desde'), { tipo: 'date' }), campoTexto('Hasta', poner('hasta'), { tipo: 'date' })), tabla.nodo);
}
