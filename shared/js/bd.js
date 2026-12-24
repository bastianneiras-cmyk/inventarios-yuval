/** bd.js — Datos guardados en el dispositivo (IndexedDB): 'kv' para la caché y 'cola' para lo pendiente. */

let abierta = null;

function abrir() {
  abierta = abierta || new Promise((ok, mal) => {
    const r = indexedDB.open('inventarios-yuval', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('cola', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      r.result.onclose = () => { abierta = null; };
      ok(r.result);
    };
    r.onerror = () => { abierta = null; mal(new Error('No se pudo abrir el almacenamiento del dispositivo.')); };
  });
  return abierta;
}

async function operar(almacen, modo, fn) {
  const bd = await abrir();
  return new Promise((ok, mal) => {
    const tx = bd.transaction(almacen, modo);
    const r = fn(tx.objectStore(almacen));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => mal(tx.error || new Error('No se pudo guardar en el dispositivo.'));
  });
}

export const bd = {
  leer: (clave) => operar('kv', 'readonly', (s) => s.get(clave)),
  guardar: (clave, valor) => operar('kv', 'readwrite', (s) => s.put(valor, clave)),
  borrar: (clave) => operar('kv', 'readwrite', (s) => s.delete(clave)),
  vaciarCache: () => operar('kv', 'readwrite', (s) => s.clear()),
  cola: () => operar('cola', 'readonly', (s) => s.getAll()),
  colaGuardar: (op) => operar('cola', 'readwrite', (s) => s.put(op)),
  colaBorrar: (id) => operar('cola', 'readwrite', (s) => s.delete(id))
};
