/**
 * cola.js — Todo lo que se registra pasa por aquí: primero se guarda en el teléfono y después se envía.
 *
 * Estados de una operación:
 *   pendiente  falta enviarla (sin señal o sistema ocupado). Se reintenta sola.
 *   conflicto  el servidor la rechazó, por ejemplo por falta de stock. Necesita una decisión.
 *   pdf        ya está registrada; falta guardar su PDF en Drive.
 *
 * El servidor reconoce el id de la operación, así que reenviarla nunca la duplica.
 */
import { hayConexion, llamar, sesion, ErrorApi } from '../shared/js/api.js';
import { bd } from '../shared/js/bd.js';
import { maestros } from '../shared/js/maestros.js';
import { crearPdfActa } from '../shared/js/pdf-acta.js';
import { base64ABlob } from '../shared/js/dom.js';

let ops = [];
const resultados = new Map(); // id → { acta, pdf } de esta sesión, para compartir el PDF

const avisar = () => window.dispatchEvent(new Event('cola'));
const propia = (op) => op.usuario === sesion()?.usuario.email;

export const cola = {
  async cargar() {
    ops = (await bd.cola()).sort((a, b) => a.creado.localeCompare(b.creado));
    maestros.fijarPendientes(() => ops.filter((o) => o.estado === 'pendiente').flatMap(efectos));
  },
  get lista() { return ops.filter(propia); },
  get deOtros() { return ops.length - ops.filter(propia).length; },
  get porEnviar() { return ops.filter((o) => propia(o) && o.estado !== 'conflicto').length; },
  get conflictos() { return ops.filter((o) => propia(o) && o.estado === 'conflicto').length; },
  ver: (id) => ops.find((o) => o.id === id),
  resultado: (id) => resultados.get(id),
  /** Solo se elimina lo que el servidor rechazó o lo que nunca se intentó enviar. */
  sePuedeEliminar: (op) => op.estado === 'conflicto' || (op.estado === 'pendiente' && !op.intentos),

  async agregar(action, data, resumen) {
    const op = {
      id: data.id_cliente, usuario: sesion().usuario.email, action, resumen,
      data: Object.assign({ fecha_dispositivo: new Date().toISOString() }, data),
      creado: new Date().toISOString(), estado: 'pendiente', intentos: 0, error: ''
    };
    await bd.colaGuardar(op);
    ops.push(op);
    avisar();
    return op;
  },

  async eliminar(id) {
    await bd.colaBorrar(id);
    ops = ops.filter((o) => o.id !== id);
    avisar();
  },

  async reintentar(id) {
    const op = this.ver(id);
    if (op && op.estado === 'conflicto') Object.assign(op, { estado: 'pendiente', error: '' });
    await this.enviar(id);
  },

  /** Envía una operación, o todas las propias si no se indica cuál. Nunca lanza errores. */
  enviar(id) {
    turno = turno.then(async () => {
      if (!hayConexion() || !sesion()) return;
      const lote = id ? ops.filter((o) => o.id === id) : ops.filter((o) => propia(o) && o.estado !== 'conflicto');
      let hubo = false;
      for (const op of lote) {
        const r = await procesar(op);
        if (r === 'esperar') break;
        hubo = true;
      }
      if (hubo) window.dispatchEvent(new Event('cola-enviada'));
    }).catch((e) => console.error(e));
    return turno;
  }
};

let turno = Promise.resolve();

async function procesar(op) {
  try {
    if (op.estado === 'pendiente') await registrar(op);
    if (op.estado === 'pdf') await guardarPdf(op);
    return 'listo';
  } catch (e) {
    if (e instanceof ErrorApi && !e.temporal) {
      Object.assign(op, { estado: 'conflicto', error: e.message, codigo: e.codigo });
      await bd.colaGuardar(op);
      return 'listo';
    }
    op.error = e.message;
    await bd.colaGuardar(op);
    return 'esperar';
  } finally {
    avisar();
  }
}

async function registrar(op) {
  op.intentos += 1;
  await bd.colaGuardar(op); // si la app se cierra ahora, se sabe que pudo haber llegado
  const acta = await llamar(op.action, op.data);
  const efecto = efectos(op);
  resultados.set(op.id, { acta, pdf: null });
  if (op.action === 'traspaso.recibir' || acta.tiene_pdf) {
    await cola.eliminar(op.id);
  } else {
    Object.assign(op, { estado: 'pdf', acta, firma: op.data.firma || '', data: null, error: '' });
    await bd.colaGuardar(op);
  }
  if (!acta.repetida) await maestros.aplicar(efecto);
  avisar();
}

const aBase64 = (blob) => new Promise((ok) => {
  const l = new FileReader();
  l.onload = () => ok(l.result);
  l.readAsDataURL(blob);
});

async function guardarPdf(op) {
  if (!op.pdf) {
    // Se guarda antes de subirlo: el que se comparte y el que queda en Drive son el mismo archivo
    op.pdf = await aBase64(await crearPdfActa(op.acta, op.firma));
    op.firma = '';
    await bd.colaGuardar(op);
  }
  const r = resultados.get(op.id) || { acta: op.acta };
  r.pdf = base64ABlob(op.pdf, 'application/pdf');
  resultados.set(op.id, r);
  avisar();
  try {
    await llamar('acta.adjuntarPdf', { n_acta: op.acta.n_acta, pdf: op.pdf });
  } catch (e) {
    if (e.codigo !== 'PDF_YA_EXISTE') throw e;
    r.pdf = base64ABlob((await llamar('acta.pdf', { n_acta: op.acta.n_acta })).pdf, 'application/pdf');
  }
  r.subido = true;
  await cola.eliminar(op.id);
}

/** Cómo cambia el stock y los cargos una operación. Mismas reglas que Movimientos.gs. */
export function efectos(op) {
  const d = op.data;
  if (!d) return [];
  const linea = (l, bodega, stock, cargo) => {
    const p = maestros.producto(l.codigo);
    return {
      codigo: l.codigo, n_serie: l.n_serie || '', bodega_id: bodega, stock: stock * l.cantidad,
      rut: d.rut_trabajador || '', cargo: p && p.requiere_devolucion ? cargo * l.cantidad : 0
    };
  };
  if (op.action === 'traspaso.despachar') return d.lineas.map((l) => linea(l, d.bodega_origen, -1, 0));
  if (op.action === 'traspaso.recibir') return d.lineas.map((l) => linea(l, d.bodega_destino, 1, 0));
  if (op.action !== 'acta.registrar') return [];
  if (d.tipo === 'ENTREGA') return d.lineas.map((l) => linea(l, d.bodega_id, -1, 1));
  if (d.tipo === 'COMPRA') return d.lineas.map((l) => linea(l, d.bodega_id, 1, 0));
  return d.lineas.map((l) => linea(l, d.bodega_id, l.estado_item === 'PARA BAJA' ? 0 : 1, -1));
}
