/**
 * borrador.js — La operación que se está armando. Se guarda en cada cambio: si el teléfono cierra la
 * aplicación a mitad de una entrega, se puede continuar. La firma no se guarda en el borrador.
 */
import { bd } from '../shared/js/bd.js';
import { sesion } from '../shared/js/api.js';

export const TIPOS = {
  ENTREGA: { nombre: 'Entrega', accion: 'Entregar', conTrabajador: true, saca: true },
  'DEVOLUCIÓN': { nombre: 'Devolución', accion: 'Devolver', conTrabajador: true },
  TRASPASO: { nombre: 'Traspaso', accion: 'Traspasar', saca: true },
  COMPRA: { nombre: 'Ingreso de compra', accion: 'Ingresar' }
};

let actual = null;

export async function cargarBorrador() {
  actual = (await bd.leer('borrador')) || null;
}

/** El borrador del usuario conectado, o null. */
export const borrador = () => (actual && actual.usuario === sesion()?.usuario.email ? actual : null);

export function guardarBorrador() {
  return actual ? bd.guardar('borrador', actual) : bd.borrar('borrador');
}

export function nuevoBorrador(tipo, bodega, datos) {
  actual = Object.assign({
    id_cliente: crypto.randomUUID(), usuario: sesion().usuario.email, tipo, bodega_id: bodega, rut: '', lineas: [],
    bodega_destino: '', transportista: '', n_guia: '', doc_respaldo: '', comentario: '', foto: '', en_papel: false, n_formulario_papel: ''
  }, datos);
  guardarBorrador();
  return actual;
}

export function descartarBorrador() {
  actual = null;
  return guardarBorrador();
}

/** Convierte una operación rechazada otra vez en borrador, para corregirla. Hay que volver a firmar. */
export function borradorDesde(op) {
  const d = op.data;
  return nuevoBorrador(op.action === 'traspaso.despachar' ? 'TRASPASO' : d.tipo, d.bodega_origen || d.bodega_id, {
    rut: d.rut_trabajador || '', lineas: d.lineas, bodega_destino: d.bodega_destino || '', transportista: d.transportista || '',
    n_guia: d.n_guia || '', doc_respaldo: d.doc_respaldo || '', comentario: d.comentario || '', foto: d.foto || '',
    en_papel: !!d.n_formulario_papel, n_formulario_papel: d.n_formulario_papel || ''
  });
}
