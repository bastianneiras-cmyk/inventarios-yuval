/**
 * sw.js — Permite abrir la aplicación sin señal.
 *
 * Guarda todos los archivos de la aplicación y los sirve desde el teléfono. Con señal revisa si hay
 * cambios publicados y, solo si los puede bajar todos, reemplaza el conjunto completo: así nunca se
 * mezclan archivos de dos versiones. No hay que cambiar ningún número al publicar.
 *
 * Si agregas un archivo nuevo a la aplicación, súmalo a ARCHIVOS.
 */
const CACHE = 'inventarios-movil';
const ESPERA = 10 * 60000; // entre una revisión y otra

const ARCHIVOS = [
  './', 'manifest.json', 'app.js', 'cola.js', 'ui.js', 'borrador.js', 'compartir.js', 'css/movil.css',
  ...['inicio', 'trabajador', 'productos', 'cargos', 'encabezado', 'revisar', 'resultado', 'recibir',
    'consulta', 'pendientes', 'actas', 'escaner'].map((p) => `pantallas/${p}.js`),
  'iconos/icono-192.png', 'iconos/icono-512.png', 'iconos/icono-apple-180.png',
  '../shared/config.js', '../shared/css/base.css', '../shared/img/logo-yuval.png',
  ...['api', 'ingreso', 'dom', 'formato', 'bd', 'maestros', 'codigos', 'lector', 'firma', 'pdf-acta'].map((p) => `../shared/js/${p}.js`),
  '../shared/lib/jspdf.js', '../shared/lib/jspdf-autotable.js', '../shared/lib/zxing.js'
].map((u) => new URL(u, self.location).href);

let revisado = 0;

/** Lee cada archivo entero al recibirlo: dejar respuestas a medio leer bloquea las demás descargas. */
async function bajarTodo() {
  return Promise.all(ARCHIVOS.map(async (u) => {
    const r = await fetch(u, { cache: 'no-cache' });
    if (!r.ok) throw new Error('No se pudo bajar ' + u);
    return { datos: await r.arrayBuffer(), tipo: r.headers.get('Content-Type') || '' };
  }));
}

async function guardar(archivos) {
  const c = await caches.open(CACHE);
  await Promise.all(archivos.map((a, i) => c.put(ARCHIVOS[i], new Response(a.datos, { headers: { 'Content-Type': a.tipo } }))));
}

/** true si algún archivo publicado es distinto del guardado. */
async function hayCambios(archivos) {
  const c = await caches.open(CACHE);
  const distintos = await Promise.all(archivos.map(async ({ datos }, i) => {
    const g = await c.match(ARCHIVOS[i]);
    if (!g) return true;
    const b = await g.arrayBuffer();
    if (datos.byteLength !== b.byteLength) return true;
    const x = new Uint8Array(datos), y = new Uint8Array(b);
    return x.some((v, k) => v !== y[k]);
  }));
  return distintos.some(Boolean);
}

async function revisar() {
  if (Date.now() - revisado < ESPERA) return;
  revisado = Date.now();
  try {
    const r = await bajarTodo();
    if (!await hayCambios(r)) return;
    await guardar(r);
    (await self.clients.matchAll()).forEach((c) => c.postMessage('version-nueva'));
  } catch {
    revisado = 0; // sin señal: se intenta en la próxima apertura
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(bajarTodo().then(guardar).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  url.hash = url.search = '';
  if (url.pathname.endsWith('/m/index.html')) url.pathname = url.pathname.slice(0, -10);
  if (!ARCHIVOS.includes(url.href)) return; // el backend y Google van siempre a la red
  e.respondWith(caches.open(CACHE).then((c) => c.match(url.href)).then((r) => r || fetch(e.request)));
  if (e.request.mode === 'navigate') e.waitUntil(revisar());
});
