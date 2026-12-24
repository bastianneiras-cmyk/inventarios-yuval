/**
 * migracion.js — Trae la planilla antigua: elegir archivo, revisar lo que pasará, migrar y corregir a
 * mano lo dudoso. El Excel se lee en el navegador. Nada se guarda hasta confirmar.
 */
import { h, icono } from '../../shared/js/dom.js';
import { llamar } from '../../shared/js/api.js';
import { formatoFecha, formatoFechaHora, formatoNumero, formatoRut, hoyIso, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { aviso, boton, campoLista, campoTexto, cargando, confirmar, crearBuscador, datos, error, formulario, insignia, misBodegas, pestanas, ventana, ventanaFormulario } from '../comun.js';
import { fechaDeExcel, leerHojas } from '../excel.js';
import { crearTabla } from '../tabla.js';

const ETAPAS = [['trabajadores', 'Trabajadores', 'Base de Datos'], ['productos', 'Productos', 'STOCK'], ['movimientos', 'Historial de movimientos', 'ENTRADAS Y SALIDA'], ['epp', 'Historial de EPP', 'Entrega EPP'], ['ropa', 'Historial de ropa', 'Entrega ROPA']];
const SALDO = ['saldo', 'Saldo inicial', 'STOCK'];
const HOJAS = [...new Set(ETAPAS.map((e) => e[2]))];
const LARGO = 330000; // Apps Script corta a los 6 minutos
const simple = (s) => paraBuscar(s).replace(/[^a-z0-9]+/g, ' ').trim();
const fechaVista = (v) => (typeof v === 'number' && v > 0 && v < 2900000 ? formatoFecha(fechaDeExcel(v)) : String(v ?? ''));

/** Equivalencias elegidas a mano: se conservan en este navegador hasta terminar de migrar. */
const CLAVE_ELEGIDAS = 'inv.equivalencias';
function elegidas() {
  try { return JSON.parse(localStorage.getItem(CLAVE_ELEGIDAS)) || {}; } catch { return {}; }
}
const guardarElegidas = (v) => localStorage.setItem(CLAVE_ELEGIDAS, JSON.stringify(v));

const COL_CUADRATURA = [
  { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto', clase: 'largo', valor: (x) => x.descripcion || '(no está en STOCK)' }, { id: 'stock_planilla', titulo: 'Hoja STOCK', tipo: 'num' }, { id: 'migrado', titulo: 'Según lo migrado', tipo: 'num' },
  { id: 'en_revision', titulo: 'En revisión', tipo: 'num' }, { id: 'descartado', titulo: 'Descartado', tipo: 'num' }, { id: 'diferencia', titulo: 'Diferencia', tipo: 'num', celda: (x) => (x.diferencia ? h('span', { class: 'texto-alerta' }, formatoNumero(x.diferencia)) : '0') }, { id: 'saldo_inicial', titulo: 'Saldo inicial cargado', tipo: 'num' }
];

export function migracion() {
  const zona = h('div', { class: 'pila' }, cargando());
  async function cargar() {
    try {
      const r = await llamar('migracion.reporte');
      zona.replaceChildren(...(ETAPAS.every(([k]) => r.etapas[k]) ? resultado(r, cargar) : inicio(r, cargar)));
    } catch (e) {
      zona.replaceChildren(error(e, cargar));
    }
  }
  cargar();
  return zona;
}

/* ============================================================
 * 1. Elegir el archivo y ver qué pasará
 * ============================================================ */

function inicio(reporte, alTerminar) {
  const empezada = ETAPAS.some(([k]) => reporte.etapas[k]), activas = misBodegas().filter((b) => b.activa);
  let bodega = reporte.bodega_id || (activas.length === 1 ? activas[0].id : '');
  const paso = h('div', { class: 'pila', role: 'status' });
  const entrada = h('input', { type: 'file', accept: '.xlsx', class: 'oculto', onchange: async (e) => {
    const archivo = e.target.files[0];
    e.target.value = '';
    if (!archivo) return;
    if (!bodega) return paso.replaceChildren(h('p', { class: 'aviso-error' }, 'Primero elige a qué bodega pertenece la planilla.'));
    paso.replaceChildren(cargando('Leyendo y revisando la planilla. Puede tardar un par de minutos…'));
    try {
      const l = await leerHojas(archivo, (n) => HOJAS.some((x) => simple(x) === simple(n)));
      const faltan = HOJAS.filter((x) => !Object.keys(l.hojas).some((n) => simple(n) === simple(x)));
      if (faltan.length) throw new Error('Al archivo le faltan estas hojas: ' + faltan.join(', ') + '.');
      const fecha = l.modificado && l.modificado <= hoyIso() ? l.modificado : hoyIso();
      const envio = { hojas: l.hojas, bodega_id: bodega, fecha_planilla: fecha, equivalencias: {} };
      const a = await llamar('migracion.analizar', { ...envio, con_saldo: true }, LARGO);
      paso.replaceChildren(...revisar(archivo.name, envio, a, alTerminar));
    } catch (x) {
      paso.replaceChildren(h('p', { class: 'aviso-error' }, x.message));
    }
  } });
  return [h('div', { class: 'panel angosto' },
    h('p', {}, 'Trae trabajadores, productos e historial desde la planilla antigua. Primero verás el resultado completo: nada se guarda hasta que lo confirmes.'),
    h('ul', { class: 'pasos puntos' },
      h('li', {}, 'El historial queda para consulta y no cambia el stock.'),
      h('li', {}, 'Lo que no se entienda con seguridad queda en una lista para corregirlo a mano.'),
      h('li', {}, 'Se hace una sola vez: usa la versión más nueva de la planilla.')),
    empezada && h('p', { class: 'aviso' }, `La migración quedó a medias. Falta: ${ETAPAS.filter(([k]) => !reporte.etapas[k]).map((e) => e[1].toLowerCase()).join(', ')}. Elige la misma planilla para terminar.`),
    h('div', { class: 'filtros' }, reporte.bodega_id ? h('p', {}, 'Bodega: ', h('strong', {}, maestros.nombreBodega(bodega))) : campoLista('Bodega de la planilla', [...(bodega ? [] : [['', 'Elige…']]), ...activas.map((b) => [b.id, b.nombre])], (v) => { bodega = v; }, bodega),
      h('label', { class: 'boton' }, icono('subir'), 'Elegir planilla', entrada))), paso];
}

const tablaEtapas = (etapas, lista) => h('div', { class: 'tabla libre' }, h('table', {},
  h('thead', {}, h('tr', {}, ['Qué', 'Hoja', 'Filas leídas', 'Se migran', 'A revisión', 'Se omiten'].map((t, i) => h('th', { class: i > 1 ? 'der' : null }, t)))),
  h('tbody', {}, lista.filter(([k]) => etapas[k]).map(([k, n, hoja]) => h('tr', {}, h('td', {}, n, etapas[k].hecha ? h('span', { class: 'nota' }, ' ya migrado') : ''), h('td', {}, hoja), ['leidas', 'migradas', 'revision', 'omitidas'].map((c) => h('td', { class: 'der numero' }, formatoNumero(etapas[k][c])))))))) ;

/** Lo que conviene mirar: nombres parecidos aceptados y filas omitidas. */
function detalles(etapas) {
  const aprox = new Map(), notas = [];
  Object.values(etapas).filter(Boolean).forEach((e) => {
    (e.aprox || []).forEach((a) => { const x = aprox.get(a.texto) || { ...a, filas: 0 }; x.filas += a.filas; aprox.set(a.texto, x); });
    notas.push(...(e.notas || []));
  });
  return [
    aprox.size > 0 && h('details', {}, h('summary', {}, `${plural(aprox.size, 'nombre escrito distinto que se reconoció', 'nombres escritos distinto que se reconocieron')}`), h('ul', { class: 'lista-simple' }, [...aprox.values()].map((a) => h('li', {}, h('span', {}, `${a.texto} es `, h('strong', {}, a.nombre)), h('span', { class: 'nota' }, plural(a.filas, 'fila', 'filas')))))),
    notas.length > 0 && h('details', {}, h('summary', {}, plural(notas.length, 'aviso', 'avisos')), h('ul', { class: 'lista-simple' }, notas.slice(0, 300).map((n) => h('li', {}, n))))
  ].filter(Boolean);
}

function revisar(nombre, envio, a, alTerminar) {
  const eq = envio.equivalencias, productos = new Map(a.productos.map((p) => [p.codigo, p]));
  const pendientes = a.equivalencias.filter((x) => !x.exacta);
  const familias = [...new Set(a.productos.filter((p) => ['ROPA', 'CALZADO'].includes(p.tipo) && p.familia).map((p) => p.familia))].sort((x, y) => x.localeCompare(y));
  const previas = elegidas();
  pendientes.forEach((x) => {
    const v = previas[x.clave], sirve = v === '' || (v && (x.grupo === 'ROPA' ? familias.includes(v) : productos.has(v)));
    eq[x.clave] = sirve ? v : x.recomendada ? x.sugerencia.codigo : '';
  });
  let conSaldo = false;
  const dias = Math.round((Date.parse(hoyIso()) - Date.parse(envio.fecha_planilla)) / 86400000);
  const bodega = maestros.nombreBodega(envio.bodega_id), saldoPlanilla = a.etapas.saldo;

  const elegido = (x) => (eq[x.clave] ? (x.grupo === 'ROPA' ? eq[x.clave] : `${eq[x.clave]} · ${productos.get(eq[x.clave])?.descripcion || ''}`) : '');
  const tEq = crearTabla({
    titulo: 'Equivalencias', orden: 'filas', asc: false, clase: 'corta', siVacio: ['Todas las descripciones coinciden con un producto.'],
    columnas: [{ id: 'texto', titulo: 'En la planilla' }, { id: 'grupo', titulo: 'Hoja', valor: (x) => (x.grupo === 'ROPA' ? 'Entrega ROPA' : 'Entrega EPP') }, { id: 'filas', titulo: 'Filas', tipo: 'num' },
      { id: 'elegido', titulo: 'Se guarda como', valor: (x) => elegido(x) || 'Registro anterior, sin código', celda: (x) => elegido(x) || h('span', { class: 'nota' }, 'Registro anterior, sin código') }],
    alAbrir: (x) => elegirEquivalencia(x, eq, productos, familias, () => tEq.poner(pendientes))
  });
  tEq.poner(pendientes);

  const tRev = tablaRevision(a.revision, () => {});
  const tCua = crearTabla({ titulo: 'Cuadratura', columnas: COL_CUADRATURA, clase: 'corta' });
  tCua.poner(a.cuadratura.filas);
  const vistas = {
    equivalencias: () => [h('p', { class: 'nota' }, 'Estas descripciones no calzan exactamente con un producto. Elige cuál es, sobre todo en las que tienen más filas. Las que dejes sin elegir se guardan igual en el historial del trabajador, con su texto original.'), tEq.nodo],
    revision: () => [h('p', { class: 'nota' }, 'Estas filas no se guardan en el libro todavía. Después de migrar podrás corregirlas o descartarlas una por una.'), tRev],
    cuadratura: () => [h('p', { class: 'nota' }, textoCuadratura(a.cuadratura)), tCua.nodo]
  };
  const visor = h('div', { class: 'pila' }, vistas.equivalencias());
  const avance = h('div', { class: 'pila', role: 'status' });

  const migrar = boton('Migrar', 'listo', async () => {
    if (!await confirmar('Migrar la planilla', `Se guardarán los trabajadores, los productos y el historial de ${nombre}${conSaldo ? `, y el stock de la hoja STOCK como saldo inicial de ${bodega}` : ''}. Se hace una sola vez y no se puede repetir.`, 'Migrar')) return;
    const lista = [...ETAPAS, ...(conSaldo ? [SALDO] : [])].filter(([k]) => !a.etapas[k]?.hecha);
    for (const [i, [k, n]] of lista.entries()) {
      avance.replaceChildren(cargando(`Guardando ${n.toLowerCase()} (${i + 1} de ${lista.length}). No cierres esta página.`));
      try {
        await llamar('migracion.ejecutar', { ...envio, etapa: k }, LARGO);
      } catch (e) {
        if (e.codigo === 'YA_MIGRADA') continue;
        avance.replaceChildren(h('p', { class: 'aviso-error' }, `No se pudo guardar "${n}": ${e.message} Lo anterior quedó guardado. Aprieta Migrar para seguir desde aquí.`));
        return;
      }
    }
    localStorage.removeItem(CLAVE_ELEGIDAS);
    await maestros.sincronizar(true).catch(() => {}); // si falla, se actualiza sola más tarde
    aviso('Planilla migrada.');
    alTerminar();
  }, 'principal');

  return [
    h('div', { class: 'panel' }, h('h2', {}, 'Qué pasará con ' + nombre),
      dias > 15 && h('p', { class: 'aviso' }, `La planilla se guardó por última vez el ${formatoFecha(envio.fecha_planilla)}, hace ${dias} días. Si hay una versión más nueva, usa esa.`),
      tablaEtapas(a.etapas, ETAPAS), detalles(Object.fromEntries(ETAPAS.map(([k]) => [k, a.etapas[k]]))),
      saldoPlanilla && !saldoPlanilla.hecha && h('label', { class: 'casilla' }, h('input', { type: 'checkbox', onchange: (e) => { conSaldo = e.target.checked; } }),
        h('span', {}, `Usar la hoja STOCK como saldo inicial de ${bodega} (${plural(saldoPlanilla.migradas, 'producto', 'productos')})`, h('span', { class: 'ayuda' }, 'Déjalo sin marcar si vas a contar la bodega. El conteo se carga después en Stock, con "Cargar saldo inicial".'))),
      h('div', { class: 'acciones' }, migrar), avance),
    h('div', {}, pestanas([['equivalencias', `Descripciones sin código (${pendientes.length})`], ['revision', `A revisión (${a.revision.length})`], ['cuadratura', 'Cuadratura con STOCK']], 'equivalencias', (k) => visor.replaceChildren(...vistas[k]()), 'Qué revisar'), visor)
  ];
}

function elegirEquivalencia(x, eq, productos, familias, alCambiar) {
  ventana(x.texto, (cerrar) => {
    const poner = (v) => { eq[x.clave] = v; guardarElegidas({ ...elegidas(), [x.clave]: v }); alCambiar(); cerrar(); };
    const ropa = x.grupo === 'ROPA', fuente = ropa ? familias.map((f) => ({ titulo: f, valor: f })) : [...productos.values()].map((p) => ({ titulo: p.descripcion, detalle: `${p.codigo} · ${p.tipo}`, valor: p.codigo }));
    const b = crearBuscador({ marcador: ropa ? 'Nombre de la prenda' : 'Código o descripción', buscar: (t) => { const w = paraBuscar(t).split(/\s+/).filter(Boolean); return fuente.filter((o) => { const todo = paraBuscar(`${o.titulo} ${o.detalle || ''}`); return w.every((p) => todo.includes(p)); }).slice(0, 15); }, alElegir: (v) => { if (v) poner(v); } });
    b.entrada.setAttribute('autofocus', '');
    return [h('p', {}, `Aparece en ${plural(x.filas, 'fila', 'filas')}. `, ropa ? 'Elige la prenda; el código sale de la talla de cada fila. Si una talla no tiene código, queda como registro anterior.' : '¿Qué producto es?'),
      x.sugerencia && h('button', { type: 'button', class: 'boton', onclick: () => poner(x.sugerencia.codigo) }, `Es ${x.sugerencia.descripcion} (${x.sugerencia.codigo})`),
      b.nodo, h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'boton', onclick: () => poner('') }, 'Dejar sin código'))];
  });
}

const textoCuadratura = (c) => `Compara la hoja STOCK con la suma de sus movimientos. ${c.con_diferencia ? `${plural(c.con_diferencia, 'producto tiene', 'productos tienen')} diferencia: cuenta esos primero en la bodega.` : 'Todos los productos cuadran.'}`;

/* ============================================================
 * 2. Resultado, filas en revisión y cuadratura
 * ============================================================ */

function resultado(r, recargar) {
  const zona = h('div', { class: 'pila' }), n = (k) => r.revision[k] || 0;
  const vistas = {
    revision: () => vistaRevision(recargar, (total) => { fichas.firstChild.textContent = `Por revisar (${formatoNumero(total)})`; }),
    cuadratura: () => {
      const t = crearTabla({ titulo: 'Cuadratura de la migración', columnas: COL_CUADRATURA });
      t.poner(r.cuadratura.filas);
      return [h('p', { class: 'nota' }, textoCuadratura(r.cuadratura)), t.nodo];
    },
    resumen: () => [h('div', { class: 'panel' }, h('p', {}, `Planilla del ${formatoFecha(r.fecha_planilla)}, bodega ${maestros.nombreBodega(r.bodega_id)}. Migrada el ${formatoFechaHora(r.etapas.ropa.fecha)}.`), tablaEtapas(r.etapas, [...ETAPAS, SALDO]),
      h('p', {}, `De las filas enviadas a revisión: ${formatoNumero(n('MIGRADA'))} ya corregidas, ${formatoNumero(n('DESCARTADA'))} descartadas y ${formatoNumero(n('PENDIENTE'))} pendientes.`), detalles(r.etapas),
      !r.etapas.saldo && h('p', { class: 'aviso' }, 'El stock no se tomó de la planilla. Cárgalo desde el conteo de cada bodega en Stock, con "Cargar saldo inicial".'))]
  };
  const ver = (k) => zona.replaceChildren(...vistas[k]());
  const primera = n('PENDIENTE') ? 'revision' : 'resumen';
  const fichas = pestanas([['revision', `Por revisar (${formatoNumero(n('PENDIENTE'))})`], ['cuadratura', 'Cuadratura con STOCK'], ['resumen', 'Resumen']], primera, ver, 'Migración');
  ver(primera);
  return [h('div', {}, fichas, zona)];
}

const NOMBRES = {
  id: 'ID', codigo: 'Código', cantidad: 'Cantidad', n_entrega: 'N° de entrega', fecha: 'Fecha', tipo: 'Tipo', delegacion: 'Delegación', valor: 'Valor', responsable: 'Responsable', trabajador: 'Trabajador', doc: 'Documento', comentarios: 'Comentarios',
  rut: 'RUT', nombre: 'Nombre', paterno: 'Apellido paterno', materno: 'Apellido materno', cargo: 'Cargo', sucursal: 'Sucursal', email: 'Correo', descripcion: 'Descripción', unidad: 'Unidad', stock: 'Stock', valor_unitario: 'Valor unitario',
  estado: 'Estado', detalle: 'Qué se entregó', entrega: 'Quién entregó', observaciones: 'Observaciones'
};
const quienDe = (x) => x.trabajador || [x.nombre, x.paterno, x.materno].filter(Boolean).join(' ');
const queDe = (x) => x.detalle || x.descripcion || (x.codigo !== undefined && x.codigo !== '' ? `${maestros.producto(String(x.codigo).padStart(3, '0'))?.descripcion || 'Código ' + x.codigo}` : '');

const COL_REVISION = [
  { id: 'motivo', titulo: 'Problema' }, { id: 'hoja_origen', titulo: 'Hoja' }, { id: 'fila_origen', titulo: 'Fila', tipo: 'num' }, { id: 'quien', titulo: 'Trabajador', clase: 'largo', valor: (r) => quienDe(r.datos_originales) },
  { id: 'que', titulo: 'Producto', clase: 'largo', valor: (r) => queDe(r.datos_originales) }, { id: 'cantidad', titulo: 'Cantidad', clase: 'numero', valor: (r) => r.datos_originales.cantidad ?? '' }, { id: 'fecha', titulo: 'Fecha', clase: 'numero', valor: (r) => fechaVista(r.datos_originales.fecha) },
  { id: 'detalle', titulo: 'Explicación', valor: (r) => r.sugerencia.texto || '', clase: 'largo' }
];

function tablaRevision(filas) {
  const t = crearTabla({ titulo: 'Filas a revisión', columnas: COL_REVISION, clase: 'corta', siVacio: ['No hay filas dudosas.'] });
  t.poner(filas);
  return t.nodo;
}

/** alContar(total): cuántas quedan pendientes en total, sin contar el filtro. */
function vistaRevision(recargar, alContar) {
  const f = { hoja: '', motivo: '', texto: '', estado: 'PENDIENTE' }, zonaMotivo = h('span', { class: 'contenedor' });
  const tabla = crearTabla({
    titulo: 'Filas a revisión', clase: 'corta', columnas: [...COL_REVISION.map((c) => ({ ...c, fija: true })), { id: 'iguales', titulo: 'Iguales', tipo: 'num', fija: true, celda: (r) => (r.iguales > 1 ? formatoNumero(r.iguales) : '') }],
    pedir: async (p) => {
      const r = await llamar('migracion.revision', { ...f, ...p });
      const lista = Object.entries(r.motivos).sort((a, b) => b[1] - a[1]);
      alContar(lista.reduce((n, x) => n + x[1], 0));
      if (f.motivo && !r.motivos[f.motivo] && f.estado === 'PENDIENTE') lista.push([f.motivo, 0]);
      zonaMotivo.replaceChildren(campoLista('Problema', [['', 'Todos'], ...lista.map(([m, n]) => [m, `${m} (${n})`])], (v) => { f.motivo = v; tabla.recargar(); }, f.motivo));
      return r;
    },
    alAbrir: (r) => corregir(r, () => tabla.recargar(true)), siVacio: ['No queda nada con ese filtro.']
  });
  const poner = (k) => (v) => { f[k] = v; tabla.recargar(); };
  return [h('p', { class: 'nota' }, 'Abre una fila para corregirla. Si falta una persona, créala en Maestros y después usa "Revisar de nuevo": las filas que ya se entiendan se migran solas.'),
    h('div', { class: 'filtros' }, campoTexto('Buscar', poner('texto'), { espera: 350 }), campoLista('Hoja', [['', 'Todas'], ...HOJAS.map((x) => [x, x])], poner('hoja')), zonaMotivo,
      campoLista('Estado', [['PENDIENTE', 'Pendientes'], ['MIGRADA', 'Corregidas'], ['DESCARTADA', 'Descartadas']], poner('estado')),
      boton('Revisar de nuevo', 'sincronizar', async () => {
        const r = await llamar('migracion.corregir', { reintentar: true }, LARGO);
        aviso(r.migradas ? `Se migraron ${plural(r.migradas, 'fila', 'filas')}. Quedan ${formatoNumero(r.pendientes)}.` : 'Ninguna fila cambió.');
        await maestros.sincronizar();
        recargar();
      })), tabla.nodo];
}

/** Qué campo corrige cada problema. Los demás se muestran al pedir "Corregir otros datos". */
const PRINCIPAL = {
  FECHA: ['fecha'], CANTIDAD: ['cantidad'], TIPO: ['tipo'], SIGNO: ['tipo'], PRODUCTO: ['codigo'], SIN_TRABAJADOR: ['rut'], NO_ENCONTRADO: ['rut'], DUDOSO: ['rut'], TRABAJADOR_SIN_RUT: ['rut'],
  SIN_DESTINO: ['bodega_destino', 'rut'], BODEGA: ['bodega_destino', 'rut'], REPETIDA: [], PENDIENTE: []
};

function corregir(r, alTerminar) {
  const x = r.datos_originales, s = r.sugerencia, cod = s.codigo, base = r.hoja_origen === 'Base de Datos', stock = r.hoja_origen === 'STOCK', movs = r.hoja_origen === 'ENTRADAS Y SALIDA';
  ventana(`${r.hoja_origen}, fila ${r.fila_origen}`, (cerrar) => {
    let iguales = r.iguales > 1;
    const enviar = async (valores) => {
      const y = await llamar('migracion.corregir', { id: r.id, valores, iguales }, LARGO);
      aviso(y.migradas > 1 ? `Se migraron ${y.migradas} filas.` : 'Fila migrada.');
      if (base || stock) maestros.sincronizar().catch(() => {});
      cerrar();
      alTerminar();
    };
    const original = datos(Object.entries(x).filter(([k, v]) => NOMBRES[k] && v !== '' && !(k === 'codigo' && !movs && !stock)).map(([k, v]) => [NOMBRES[k], k === 'fecha' ? fechaVista(v) : String(v)]));
    const cabeza = [h('p', { class: r.estado === 'PENDIENTE' ? 'aviso' : 'nota' }, h('strong', {}, r.motivo + '. '), s.texto || ''), h('h3', {}, 'Lo que dice la planilla'), original];
    if (r.estado !== 'PENDIENTE') {
      return [...cabeza, h('p', {}, insignia(r.estado === 'MIGRADA' ? 'CORREGIDA' : 'DESCARTADA'), ` por ${r.usuario} el ${formatoFechaHora(r.actualizado_en)}`), r.correccion?.motivo && h('p', {}, 'Motivo: ' + r.correccion.motivo)];
    }
    const zona = h('div', { class: 'pila' });
    const todos = base ? ['rut', 'nombre', 'paterno', 'materno', 'cargo', 'sucursal'].map((id) => ({ id, nombre: NOMBRES[id], requerido: ['rut', 'nombre', 'paterno'].includes(id) }))
      : stock ? ['codigo', 'descripcion', 'tipo', 'unidad'].map((id) => ({ id, nombre: NOMBRES[id], requerido: id !== 'unidad' }))
        : [{ id: 'rut', nombre: 'Trabajador', tipo: 'trabajador', entero: true }, movs && { id: 'bodega_destino', nombre: 'Bodega de destino', tipo: 'lista', opciones: maestros.bodegas.map((b) => [b.id, b.nombre]), vacia: 'No fue a una bodega' },
          movs && { id: 'tipo', nombre: 'Tipo de movimiento', tipo: 'lista', vacia: 'El de la planilla', opciones: ['ENTREGA', 'TRASPASO', 'DEVOLUCIÓN', 'INICIAL', 'COMPRA', 'BAJA'].map((t) => [t, t]) },
          { id: 'fecha', nombre: 'Fecha', tipo: 'fecha' }, { id: 'cantidad', nombre: 'Cantidad', tipo: 'numero' }, { id: 'codigo', nombre: 'Producto', tipo: 'producto', entero: true }].filter(Boolean);
    const aceptar = ['REPETIDA', 'PENDIENTE'].includes(cod);

    function pintar(completo) {
      const campos = base || stock || completo ? todos : todos.filter((c) => (PRINCIPAL[cod] || todos.map((t) => t.id)).includes(c.id));
      zona.replaceChildren(...[
        (s.opciones || []).length > 0 && cod !== 'VARIAS_PERSONAS' && h('div', { class: 'acciones inicio' }, s.opciones.map((o) => boton(`Es ${o.nombre}`, null, () => enviar({ rut: o.rut })))),
        r.iguales > 1 && h('label', { class: 'casilla' }, h('input', { type: 'checkbox', checked: iguales, onchange: (e) => { iguales = e.target.checked; } }), `Aplicar también a las otras ${plural(r.iguales - 1, 'fila', 'filas')} que dicen "${x.trabajador}"`),
        cod === 'VARIAS_PERSONAS' ? reparto(x, s, enviar) : formulario({
          campos, valores: base || stock ? x : s.valores || {}, boton: aceptar ? 'Migrar igual: no es la misma' : 'Guardar y migrar',
          alEnviar: (v) => enviar({ ...Object.fromEntries(Object.entries(v).filter(([, y]) => y !== '')), ...(aceptar ? { aceptar: true } : {}) })
        }),
        !base && !stock && !completo && cod !== 'VARIAS_PERSONAS' && h('button', { type: 'button', class: 'enlace', onclick: () => pintar(true) }, 'Corregir otros datos de la fila')
      ].filter(Boolean));
      const b = aceptar && cod === 'PENDIENTE' && zona.querySelector('form .principal');
      if (b) b.textContent = 'Migrar: sí se entregó';
    }
    pintar(false);
    return [...cabeza, h('h3', {}, 'Corrección'), zona, h('button', { type: 'button', class: 'enlace', onclick: () => descartar(r, () => { cerrar(); alTerminar(); }) }, 'Descartar esta fila')];
  }, { clase: 'lateral' });
}

/** Varias personas en una fila: cuánto recibió cada una. */
function reparto(x, s, enviar) {
  const total = Math.abs(Number(x.cantidad)) || 0, personas = (s.opciones || []).map((o) => o.rut), filas = [];
  while (personas.length < 2) personas.push('');
  const cada = total % personas.length === 0 ? total / personas.length : '';
  return formulario({
    campos: personas.flatMap((rut, i) => { filas.push(i); return [{ id: 'rut' + i, nombre: `Persona ${i + 1}`, tipo: 'trabajador' }, { id: 'cantidad' + i, nombre: 'Cantidad', tipo: 'numero' }]; }),
    valores: Object.fromEntries(personas.flatMap((rut, i) => [['rut' + i, rut], ['cantidad' + i, cada]])), boton: 'Guardar y migrar', extra: h('p', { class: 'nota entero' }, `En total deben sumar ${formatoNumero(total)}.`),
    alEnviar: (v) => enviar({ reparto: filas.filter((i) => v['rut' + i]).map((i) => ({ rut: v['rut' + i], cantidad: v['cantidad' + i] })) })
  });
}

function descartar(r, alTerminar) {
  ventanaFormulario('Descartar la fila', {
    intro: 'No se migra, pero queda guardada en la hoja de revisión con el motivo.', boton: 'Descartar', campos: [{ id: 'motivo', nombre: 'Motivo', requerido: true, max: '200', entero: true }],
    valores: { motivo: r.sugerencia.codigo === 'REPETIDA' ? 'Es la misma entrega, anotada en dos hojas' : '' },
    alEnviar: async (v) => { await llamar('migracion.corregir', { id: r.id, descartar: true, motivo: v.motivo }); aviso('Fila descartada.'); alTerminar(); }
  });
}
