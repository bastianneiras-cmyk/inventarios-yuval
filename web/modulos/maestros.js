/** maestros.js — Trabajadores, productos, series, bodegas y usuarios: crear, editar e importar desde Excel. */
import { h, icono } from '../../shared/js/dom.js';
import { llamar, sesion } from '../../shared/js/api.js';
import { formatoFecha, formatoFechaHora, formatoRut, hoyIso, paraBuscar, plural } from '../../shared/js/formato.js';
import { maestros } from '../../shared/js/maestros.js';
import { aviso, campoLista, campoTexto, confirmar, esAdmin, insignia, ir, pestanas, registra, ventanaFormulario } from '../comun.js';
import { abrirImportador } from '../importar.js';
import { crearTabla } from '../tabla.js';

const TIPOS = ['ROPA', 'EPP', 'CALZADO', 'HERRAMIENTAS', 'EQUIPO', 'REPUESTO', 'SEÑALIZACIÓN'].map((t) => [t, t]);
const TALLAS = [['talla_camisa', 'Camisa'], ['talla_polera', 'Polera'], ['talla_pantalon', 'Pantalón'], ['talla_calzado', 'Calzado'], ['talla_geologo', 'Geólogo'], ['talla_polar', 'Polar']];
const ROLES = [['ADMIN', 'Administrador: todo'], ['BODEGUERO', 'Bodeguero: registra en sus bodegas'], ['SUPERVISOR', 'Supervisor: ve los cargos de su equipo'], ['CONSULTA', 'Consulta: solo lectura']];
const bodegas = () => maestros.bodegas.filter((b) => b.activa).map((b) => [b.id, b.nombre]);
const activo = (x) => (x.activo ? 'Activo' : 'Inactivo');
const distintos = (lista, k) => [...new Set(lista.map((x) => x[k]).filter(Boolean))].sort().map((x) => [x, x]);

/** Guarda, avisa y trae los cambios a la copia local. */
async function guardar(accion, datos, texto) {
  const r = await llamar(accion, datos);
  aviso(texto);
  await maestros.sincronizar().catch(() => {}); // ya quedó guardado: se verá en la próxima sincronización
  return r;
}

/* ============================================================
 * Qué muestra y qué permite cada pestaña
 * ============================================================ */

const ENTIDADES = {
  trabajadores: {
    nombre: 'Trabajadores', nuevo: 'Nuevo trabajador', edita: esAdmin, lista: () => maestros.trabajadores, orden: 'nombre_completo',
    texto: (t) => `${t.nombre_completo} ${t.rut} ${t.cargo} ${t.supervisor}`,
    filtros: [['Estado', () => [['VIGENTE', 'Vigente'], ['LICENCIA', 'Licencia'], ['NO VIGENTE', 'No vigente']], (t) => t.estado, 'VIGENTE'], ['Sucursal', () => distintos(maestros.trabajadores, 'sucursal'), (t) => t.sucursal]],
    columnas: () => [
      { id: 'nombre_completo', titulo: 'Nombre' }, { id: 'rut', titulo: 'RUT', valor: (t) => formatoRut(t.rut), clase: 'numero' }, { id: 'cargo', titulo: 'Cargo' }, { id: 'sucursal', titulo: 'Sucursal' }, { id: 'supervisor', titulo: 'Supervisor' },
      { id: 'bodega_id', titulo: 'Bodega', valor: (t) => maestros.nombreBodega(t.bodega_id) }, { id: 'estado', titulo: 'Estado', celda: (t) => insignia(t.estado) }, { id: 'fecha_ingreso', titulo: 'Ingreso', tipo: 'fecha' }, { id: 'fecha_salida', titulo: 'Salida', tipo: 'fecha', soloArchivo: true },
      { id: 'email', titulo: 'Correo' }, ...TALLAS.map(([id, n]) => ({ id, titulo: 'Talla ' + n.toLowerCase(), soloArchivo: true }))
    ],
    abrir: formTrabajador,
    importar: {
      clave: 'rut', notas: 'Los RUT que ya existen se actualizan. Una celda vacía conserva el dato anterior. El estado solo se usa al crear: para cambiarlo, abre la ficha del trabajador.',
      columnas: [
        { id: 'rut', titulo: 'RUT', ejemplo: '11.111.111-1' }, { id: 'nombre', titulo: 'Nombre', alias: ['nombres'], ejemplo: 'JUAN' }, { id: 'apellido_paterno', titulo: 'Apellido paterno', ejemplo: 'PÉREZ' }, { id: 'apellido_materno', titulo: 'Apellido materno', ejemplo: 'SOTO' },
        { id: 'cargo', titulo: 'Cargo', ejemplo: 'OPERADOR' }, { id: 'supervisor_rut', titulo: 'RUT del supervisor', alias: ['supervisor'] }, { id: 'sucursal', titulo: 'Sucursal', alias: ['centro'], ejemplo: 'COELEMU' },
        { id: 'bodega_id', titulo: 'Bodega', convertir: idBodega, ejemplo: 'Coelemu' }, { id: 'estado', titulo: 'Estado', ejemplo: 'VIGENTE' }, { id: 'fecha_ingreso', titulo: 'Fecha de ingreso', tipo: 'fecha', alias: ['ingreso'] }, { id: 'fecha_salida', titulo: 'Fecha de salida', tipo: 'fecha', alias: ['salida'] },
        { id: 'email', titulo: 'Correo', alias: ['e mail', 'mail'] }, ...TALLAS.map(([id, n]) => ({ id, titulo: 'Talla ' + n.toLowerCase(), alias: [n] }))
      ]
    }
  },

  productos: {
    nombre: 'Productos', nuevo: 'Nuevo producto', edita: esAdmin, lista: () => maestros.productos, orden: 'codigo', texto: (p) => `${p.codigo} ${p.descripcion} ${p.familia} ${p.codigo_barra}`,
    filtros: [['Tipo', () => TIPOS, (p) => p.tipo], ['Estado', () => [['Activo', 'Activos'], ['Inactivo', 'Inactivos']], activo, 'Activo']],
    columnas: () => [
      { id: 'codigo', titulo: 'Código' }, { id: 'descripcion', titulo: 'Descripción' }, { id: 'tipo', titulo: 'Tipo' }, { id: 'talla', titulo: 'Talla' }, { id: 'unidad', titulo: 'Unidad', soloArchivo: true }, { id: 'stock_minimo', titulo: 'Stock mínimo', tipo: 'num' }, { id: 'valor_unitario', titulo: 'Valor unitario', tipo: 'clp' },
      { id: 'controla_serie', titulo: 'Con serie' }, { id: 'requiere_devolucion', titulo: 'Se devuelve' }, { id: 'vida_util_dias', titulo: 'Vida útil (días)', tipo: 'num' }, { id: 'codigo_barra', titulo: 'Código de barras', soloArchivo: true }, { id: 'familia', titulo: 'Familia', soloArchivo: true }, { id: 'activo', titulo: 'Estado', valor: activo, celda: (p) => (p.activo ? '' : insignia('Inactivo')) }
    ],
    abrir: formProducto,
    importar: {
      clave: 'codigo', notas: 'Los códigos que ya existen se actualizan. Una celda vacía conserva el dato anterior. En "Con serie", "Se devuelve" y "Activo" escribe SI o NO.',
      columnas: [
        { id: 'codigo', titulo: 'Código', ejemplo: '078' }, { id: 'descripcion', titulo: 'Descripción', alias: ['producto', 'detalle'], ejemplo: 'CASCO DE SEGURIDAD' }, { id: 'tipo', titulo: 'Tipo', ejemplo: 'EPP' }, { id: 'unidad', titulo: 'Unidad', ejemplo: 'UN' }, { id: 'talla', titulo: 'Talla' }, { id: 'familia', titulo: 'Familia' },
        { id: 'stock_minimo', titulo: 'Stock mínimo', tipo: 'numero', alias: ['minimo'], ejemplo: 10 }, { id: 'valor_unitario', titulo: 'Valor unitario', tipo: 'numero', alias: ['valor', 'precio'], ejemplo: 12990 }, { id: 'vida_util_dias', titulo: 'Vida útil (días)', tipo: 'numero', alias: ['vida util'] },
        { id: 'controla_serie', titulo: 'Con serie', alias: ['controla serie'], ejemplo: 'NO' }, { id: 'requiere_devolucion', titulo: 'Se devuelve', alias: ['requiere devolucion'], ejemplo: 'NO' }, { id: 'codigo_barra', titulo: 'Código de barras' }, { id: 'activo', titulo: 'Activo', alias: ['estado'], convertir: (v) => (/^(activo|si|sí|true|1|x)$/i.test(String(v).trim()) ? 'SI' : 'NO'), ejemplo: 'SI' }
      ]
    }
  },

  series: {
    nombre: 'Series', nuevo: 'Nueva serie', edita: registra, lista: () => maestros.series, orden: 'n_serie', texto: (s) => `${s.n_serie} ${s.codigo_producto} ${maestros.producto(s.codigo_producto)?.descripcion} ${s.n_certificado}`,
    filtros: [['Estado', () => ['DISPONIBLE', 'A CARGO', 'EN CERTIFICACIÓN', 'EN TRÁNSITO', 'BAJA'].map((e) => [e, e]), (s) => s.estado], ['Bodega', () => maestros.bodegas.map((b) => [b.id, b.nombre]), (s) => s.bodega_id]],
    columnas: () => [
      { id: 'n_serie', titulo: 'N° de serie' }, { id: 'codigo_producto', titulo: 'Código' }, { id: 'descripcion', titulo: 'Producto', valor: (s) => maestros.producto(s.codigo_producto)?.descripcion || '' }, { id: 'estado', titulo: 'Estado', celda: (s) => insignia(s.estado) },
      { id: 'ubicacion', titulo: 'Dónde está', valor: (s) => (s.rut_trabajador ? maestros.trabajador(s.rut_trabajador)?.nombre_completo || formatoRut(s.rut_trabajador) : s.bodega_id ? maestros.nombreBodega(s.bodega_id) : s.estado === 'DISPONIBLE' ? 'Sin ingresar' : '') },
      { id: 'fecha_vencimiento_certificacion', titulo: 'Certificada hasta', tipo: 'fecha', celda: (s) => (maestros.certificacionVencida(s) && s.estado !== 'BAJA' ? h('span', { class: 'insignia mal' }, 'Venció el ' + formatoFecha(s.fecha_vencimiento_certificacion)) : formatoFecha(s.fecha_vencimiento_certificacion)) }, { id: 'n_certificado', titulo: 'N° de certificado' }
    ],
    abrir: formSerie,
    importar: {
      clave: 'n_serie', notas: 'Crea las series sin stock. Entran a una bodega con una compra o con el saldo inicial.',
      columnas: [{ id: 'n_serie', titulo: 'N° de serie', alias: ['serie', 'n serie'], ejemplo: 'ABC-001' }, { id: 'codigo', titulo: 'Código', alias: ['codigo producto'], ejemplo: '210' }, { id: 'fecha_vencimiento_certificacion', titulo: 'Certificada hasta', tipo: 'fecha', alias: ['vencimiento', 'vence certificacion'] }, { id: 'n_certificado', titulo: 'N° de certificado' }]
    }
  },

  bodegas: {
    nombre: 'Bodegas', nuevo: 'Nueva bodega', edita: esAdmin, lista: () => maestros.bodegas, orden: 'nombre', texto: (b) => b.nombre + ' ' + b.responsable, filtros: [],
    columnas: () => [{ id: 'nombre', titulo: 'Nombre' }, { id: 'id', titulo: 'Identificador' }, { id: 'responsable', titulo: 'Responsable' }, { id: 'activa', titulo: 'Estado', valor: (b) => (b.activa ? 'Activa' : 'Inactiva'), celda: (b) => insignia(b.activa ? 'Activa' : 'Inactiva') }],
    abrir: formBodega
  },

  usuarios: {
    nombre: 'Usuarios', nuevo: 'Nuevo usuario', edita: esAdmin, ve: esAdmin, remota: () => llamar('usuarios.listar'), orden: 'nombre', texto: (u) => u.nombre + ' ' + u.email, filtros: [['Perfil', () => ROLES.map(([k]) => [k, k]), (u) => u.rol]],
    columnas: () => [{ id: 'nombre', titulo: 'Nombre' }, { id: 'email', titulo: 'Cuenta de Google' }, { id: 'rol', titulo: 'Perfil' }, { id: 'bodegas', titulo: 'Bodegas', valor: (u) => (u.rol === 'ADMIN' || u.bodegas_permitidas.includes('*') ? 'Todas' : u.bodegas_permitidas.map(maestros.nombreBodega).join(', ')) },
      { id: 'activo', titulo: 'Estado', valor: activo, celda: (u) => insignia(activo(u)) }, { id: 'ultimo_acceso', titulo: 'Último ingreso', tipo: 'fechahora' }],
    abrir: formUsuario
  }
};

/** Acepta el nombre o el identificador de la bodega. */
function idBodega(v) {
  const b = maestros.bodegas.find((x) => [x.id, x.nombre].some((n) => paraBuscar(n) === paraBuscar(v).trim()));
  return b ? b.id : v;
}

/** parametro: la pestaña ('productos', 'usuarios'…). */
export function modMaestros(parametro) {
  const visibles = Object.entries(ENTIDADES).filter(([, e]) => !e.ve || e.ve());
  const id = visibles.some(([k]) => k === parametro) ? parametro : 'trabajadores', e = ENTIDADES[id];
  let texto = '', filas = [];
  const elegido = e.filtros.map((f) => f[3] || '');
  const tabla = crearTabla({ titulo: e.nombre, columnas: e.columnas(), orden: e.orden, alAbrir: e.edita() ? (x) => e.abrir(x, cargar) : id === 'trabajadores' ? (x) => ir('cargos', x.qr_id) : id === 'bodegas' ? null : (x) => ir('trazabilidad', x.qr_id) });

  function filtrar() {
    const palabras = paraBuscar(texto.replace(/(\d)\.(?=\d)/g, '$1')).split(/\s+/).filter(Boolean);
    tabla.poner(filas.filter((x) => e.filtros.every((f, i) => !elegido[i] || f[2](x) === elegido[i]) && palabras.every((p) => paraBuscar(e.texto(x)).includes(p))));
  }
  async function cargar() {
    try {
      filas = e.remota ? await e.remota() : e.lista();
      filtrar();
    } catch (x) {
      tabla.fallar(x, cargar);
    }
  }
  cargar();
  if (!e.remota) maestros.sincronizar().then(cargar).catch(() => {}); // cambios hechos en otro equipo

  const importar = e.importar && esAdmin() && (() => abrirImportador({
    titulo: 'Importar ' + e.nombre.toLowerCase(), ...e.importar,
    revisar: async (l) => {
      if (l.length > 2000) throw new Error('Son más de 2.000 filas. Divide el archivo.');
      const r = await llamar('maestros.importar', { entidad: id, filas: l });
      return { errores: r.errores, total: r.crear + r.actualizar, resumen: `${plural(r.crear, 'fila nueva', 'filas nuevas')} y ${plural(r.actualizar, 'existente que se actualiza', 'existentes que se actualizan')}.` };
    },
    guardar: async (l, omitir) => {
      const r = await llamar('maestros.importar', { entidad: id, filas: l, ejecutar: true, omitir_errores: omitir });
      return `Listo: ${plural(r.crear, 'creada', 'creadas')} y ${plural(r.actualizar, 'actualizada', 'actualizadas')}.`;
    },
    alTerminar: async () => { await maestros.sincronizar(); cargar(); }
  }));

  return h('div', {},
    pestanas(visibles.map(([k, x]) => [k, x.nombre]), id, (k) => ir('maestros', k), 'Qué administrar'),
    h('div', { class: 'filtros' },
      campoTexto('Buscar', (v) => { texto = v; filtrar(); }),
      e.filtros.map((f, i) => campoLista(f[0], [['', 'Todos'], ...f[1]()], (v) => { elegido[i] = v; filtrar(); }, elegido[i])),
      importar && h('button', { type: 'button', class: 'boton', onclick: importar }, icono('subir'), 'Importar'),
      e.edita() && h('button', { type: 'button', class: 'boton principal', onclick: () => e.abrir(null, cargar) }, icono('mas'), e.nuevo)),
    tabla.nodo);
}

/* ============================================================
 * Formularios
 * ============================================================ */

function formTrabajador(t, alGuardar) {
  let cerrarFicha = () => {};
  const acciones = t && h('div', { class: 'acciones inicio entero' },
    h('button', { type: 'button', class: 'boton', onclick: () => { cerrarFicha(); ir('cargos', t.qr_id); } }, icono('persona'), 'Ver cargos'),
    h('button', { type: 'button', class: 'boton', onclick: () => cambiarEstado(t, () => { cerrarFicha(); alGuardar(); }) }, `Cambiar estado (${t.estado.toLowerCase()})`));
  cerrarFicha = ventanaFormulario(t ? t.nombre_completo : 'Nuevo trabajador', {
    clase: 'ancha', boton: 'Guardar', valores: t ? { ...t, rut: formatoRut(t.rut) } : { bodega_id: '' }, extra: acciones,
    campos: [
      { id: 'rut', nombre: 'RUT', requerido: true, fijo: !!t, enviar: true, ejemplo: '11.111.111-1' }, { id: 'nombre', nombre: 'Nombre', requerido: true, max: 60 }, { id: 'apellido_paterno', nombre: 'Apellido paterno', requerido: true, max: 40 }, { id: 'apellido_materno', nombre: 'Apellido materno', max: 40 },
      { id: 'cargo', nombre: 'Cargo', max: 80 }, { id: 'sucursal', nombre: 'Sucursal o centro', max: 60 }, { id: 'supervisor_rut', nombre: 'Supervisor', tipo: 'trabajador' }, { id: 'bodega_id', nombre: 'Bodega que le entrega', tipo: 'lista', vacia: 'Sin asignar', opciones: bodegas() },
      { id: 'fecha_ingreso', nombre: 'Fecha de ingreso', tipo: 'fecha' }, { id: 'email', nombre: 'Correo', tipo: 'correo', max: 120 }, ...TALLAS.map(([id, n]) => ({ id, nombre: 'Talla ' + n.toLowerCase(), max: 12 }))
    ],
    alEnviar: async (v) => { await guardar('trabajadores.guardar', { ...v, editar: !!t }, t ? 'Cambios guardados.' : 'Trabajador creado.'); alGuardar(); }
  });
}

function cambiarEstado(t, alGuardar) {
  ventanaFormulario('Cambiar estado', {
    intro: `${t.nombre_completo} está ${t.estado}. Si se va de la empresa y tiene cosas a cargo, usa Finiquito.`, boton: 'Cambiar estado', valores: { estado: t.estado, fecha_salida: t.fecha_salida || hoyIso() },
    campos: [{ id: 'estado', nombre: 'Estado', tipo: 'lista', requerido: true, opciones: [['VIGENTE', 'Vigente'], ['LICENCIA', 'Licencia'], ['NO VIGENTE', 'No vigente']] }, { id: 'fecha_salida', nombre: 'Fecha de salida', tipo: 'fecha', ayuda: 'Solo si queda no vigente.' }, { id: 'motivo', nombre: 'Motivo', max: 200, entero: true }],
    alEnviar: async (v) => {
      try {
        await guardar('trabajadores.cambiarEstado', { rut: t.rut, ...v }, 'Estado actualizado.');
      } catch (e) {
        if (e.codigo === 'CARGOS_PENDIENTES') throw new Error(e.message.split('. ')[0] + '. Resuélvelos en Finiquito.');
        throw e;
      }
      alGuardar();
    }
  });
}

function formProducto(p, alGuardar) {
  ventanaFormulario(p ? `${p.codigo} · ${p.descripcion}` : 'Nuevo producto', {
    clase: 'ancha', boton: 'Guardar', valores: p || { unidad: 'UN', activo: true },
    campos: [
      { id: 'codigo', nombre: 'Código', requerido: true, fijo: !!p, enviar: true, max: 20 }, { id: 'tipo', nombre: 'Tipo', tipo: 'lista', requerido: true, opciones: TIPOS }, { id: 'descripcion', nombre: 'Descripción', requerido: true, max: 150, entero: true },
      { id: 'talla', nombre: 'Talla', max: 12 }, { id: 'unidad', nombre: 'Unidad', max: 10 }, { id: 'familia', nombre: 'Familia', max: 100, ayuda: 'Agrupa el mismo producto en distintas tallas.' }, { id: 'codigo_barra', nombre: 'Código de barras de fábrica', max: 40 },
      { id: 'stock_minimo', nombre: 'Stock mínimo', tipo: 'numero' }, { id: 'valor_unitario', nombre: 'Valor unitario ($)', tipo: 'numero', ayuda: 'Se actualiza solo con cada compra que indique precio.' }, { id: 'vida_util_dias', nombre: 'Vida útil (días)', tipo: 'numero' },
      { id: 'requiere_devolucion', nombre: 'Se devuelve', tipo: 'si', ayuda: 'Queda a cargo del trabajador hasta que lo devuelva.' }, { id: 'controla_serie', nombre: 'Se controla por N° de serie', tipo: 'si', ayuda: 'Cada unidad se identifica por separado.' }, { id: 'activo', nombre: 'Activo', tipo: 'si' }
    ],
    alEnviar: async (v) => { await guardar('productos.guardar', { ...v, editar: !!p }, p ? 'Cambios guardados.' : 'Producto creado.'); alGuardar(); }
  });
}

function formSerie(s, alGuardar) {
  let cerrarFicha = () => {};
  const listo = () => { cerrarFicha(); alGuardar(); };
  const acciones = s && h('div', { class: 'acciones inicio entero' },
    h('button', { type: 'button', class: 'boton', onclick: () => { cerrarFicha(); ir('trazabilidad', s.qr_id); } }, icono('ruta'), 'Ver trazabilidad'),
    s.estado === 'DISPONIBLE' && s.bodega_id && h('button', { type: 'button', class: 'boton', onclick: () => enviarACertificar(s, listo) }, 'Enviar a certificar'),
    s.estado === 'EN CERTIFICACIÓN' && h('button', { type: 'button', class: 'boton', onclick: () => recibirDeCertificar(s, listo) }, 'Volvió del laboratorio'));
  cerrarFicha = ventanaFormulario(s ? 'Serie ' + s.n_serie : 'Nueva serie', {
    boton: 'Guardar', extra: acciones, intro: s ? '' : 'Se crea sin stock. Entra a una bodega con una compra o con el saldo inicial.', valores: s ? { ...s, codigo: s.codigo_producto } : {},
    campos: [
      { id: 'n_serie', nombre: 'N° de serie', requerido: true, fijo: !!s, enviar: true, max: 60 },
      { id: 'codigo', nombre: 'Producto', tipo: 'lista', requerido: true, fijo: !!s, opciones: maestros.productos.filter((p) => p.controla_serie && (p.activo || p.codigo === s?.codigo_producto)).map((p) => [p.codigo, `${p.codigo} · ${p.descripcion}`]) },
      { id: 'fecha_vencimiento_certificacion', nombre: 'Certificada hasta', tipo: 'fecha' }, { id: 'n_certificado', nombre: 'N° de certificado', max: 60 }
    ],
    alEnviar: async (v) => { await guardar('series.guardar', { ...v, editar: !!s }, s ? 'Cambios guardados.' : 'Serie creada.'); alGuardar(); }
  });
}

function enviarACertificar(s, alGuardar) {
  ventanaFormulario('Enviar a certificar', {
    intro: `La serie ${s.n_serie} no se podrá entregar hasta que vuelva.`, boton: 'Registrar envío', valores: { fecha_envio: hoyIso() },
    campos: [{ id: 'fecha_envio', nombre: 'Fecha de envío', tipo: 'fecha', requerido: true }, { id: 'laboratorio', nombre: 'Laboratorio', max: 80 }, { id: 'comentario', nombre: 'Comentario', max: 300, entero: true }],
    alEnviar: async (v) => { await guardar('series.enviarCertificacion', { n_serie: s.n_serie, ...v }, 'Envío registrado.'); alGuardar(); }
  });
}

function recibirDeCertificar(s, alGuardar) {
  ventanaFormulario('Volvió del laboratorio', {
    intro: `Serie ${s.n_serie}. Si la rechazaron, se da de baja y sale del stock.`, boton: 'Registrar resultado', valores: { fecha_retorno: hoyIso() },
    campos: [
      { id: 'resultado', nombre: 'Resultado', tipo: 'lista', requerido: true, opciones: [['APROBADO', 'Aprobada'], ['RECHAZADO', 'Rechazada: dar de baja']] }, { id: 'fecha_retorno', nombre: 'Fecha en que volvió', tipo: 'fecha', requerido: true },
      { id: 'fecha_vencimiento', nombre: 'Certificada hasta', tipo: 'fecha', ayuda: 'Obligatoria si fue aprobada.' }, { id: 'n_certificado', nombre: 'N° de certificado', max: 60 }, { id: 'comentario', nombre: 'Comentario', max: 200, entero: true }
    ],
    alEnviar: async (v) => { await guardar('series.recibirCertificacion', { n_serie: s.n_serie, ...v }, 'Resultado registrado.'); alGuardar(); }
  });
}

function formBodega(b, alGuardar) {
  ventanaFormulario(b ? b.nombre : 'Nueva bodega', {
    boton: 'Guardar', valores: b || {}, campos: [{ id: 'nombre', nombre: 'Nombre', requerido: true, max: 60 }, { id: 'responsable', nombre: 'Responsable', max: 80 }, ...(b ? [{ id: 'activa', nombre: 'Activa', tipo: 'si' }] : [])],
    alEnviar: async (v) => { await guardar('bodegas.guardar', { ...v, id: b ? b.id : undefined }, b ? 'Cambios guardados.' : 'Bodega creada.'); alGuardar(); }
  });
}

function formUsuario(u, alGuardar) {
  const permitidas = new Set(u ? u.bodegas_permitidas : []), propio = u && u.email === sesion().usuario.email;
  const casilla = (id, nombre) => h('label', { class: 'casilla' }, h('input', { type: 'checkbox', checked: permitidas.has(id), onchange: (e) => { if (e.target.checked) permitidas.add(id); else permitidas.delete(id); } }), nombre);
  const extra = [
    h('fieldset', { class: 'entero grupo' }, h('legend', {}, 'Bodegas que puede ver'), h('div', { class: 'opciones' }, casilla('*', 'Todas'), maestros.bodegas.map((b) => casilla(b.id, b.nombre))), h('p', { class: 'nota' }, 'El administrador siempre ve todas. El bodeguero necesita al menos una.')),
    u && h('p', { class: 'nota entero' }, 'Último ingreso: ', formatoFechaHora(u.ultimo_acceso) || 'nunca', '. ', h('button', { type: 'button', class: 'enlace', onclick: async () => {
      if (!await confirmar('Cerrar sesiones', `${u.nombre} tendrá que volver a ingresar en todos sus dispositivos.`, 'Cerrar sesiones')) return;
      try { await llamar('usuarios.cerrarSesiones', { email: u.email }); aviso('Sesiones cerradas.'); } catch (e) { aviso(e.message, 'mal'); }
    } }, 'Cerrar sus sesiones'))
  ].filter(Boolean);
  ventanaFormulario(u ? u.nombre : 'Nuevo usuario', {
    clase: 'ancha', boton: 'Guardar', valores: u || { activo: true }, extra,
    campos: [
      { id: 'email', nombre: 'Cuenta de Google', tipo: 'correo', requerido: true, fijo: !!u, enviar: true, max: 120, ayuda: 'Con esta cuenta ingresa.' }, { id: 'nombre', nombre: 'Nombre', requerido: true, max: 80 },
      { id: 'rol', nombre: 'Perfil', tipo: 'lista', requerido: true, opciones: ROLES }, { id: 'rut', nombre: 'Trabajador asociado', tipo: 'trabajador', ayuda: 'Obligatorio para un supervisor: define cuál es su equipo.' },
      { id: 'activo', nombre: 'Activo', tipo: 'si', fijo: propio, enviar: true, ayuda: 'Si se desactiva, no puede ingresar.' }
    ],
    alEnviar: async (v) => { await guardar('usuarios.guardar', { ...v, bodegas_permitidas: permitidas.has('*') ? ['*'] : [...permitidas], editar: !!u }, u ? 'Cambios guardados.' : 'Usuario creado.'); alGuardar(); }
  });
}
