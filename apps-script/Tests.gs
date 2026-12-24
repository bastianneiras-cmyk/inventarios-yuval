/**
 * Tests.gs — Pruebas de las reglas de negocio.
 *
 * Usan un almacén en memoria y archivos simulados: NUNCA tocan las hojas ni el Drive reales.
 * Ejecutar desde el menú Inventarios › Ejecutar pruebas, o en local con dev/ (ver README).
 */

const FIRMA_PRUEBA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const FOTO_PRUEBA = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2Q==';

function ejecutarPruebas() {
  const r = correrPruebas_();
  const malas = r.casos.filter(function (c) { return !c.ok; }).map(function (c) { return '✘ ' + c.nombre + ' → ' + c.error; });
  avisar_(r.ok + ' de ' + r.casos.length + ' pruebas OK.' + (malas.length ? '\n\n' + malas.join('\n') : ''));
  return r;
}

/**
 * Base de prueba en memoria. Devuelve una función api(quien, accion, data) que recorre el mismo
 * camino que una solicitud real (rol, permisos, lock y escritura) y relee todo en cada llamada.
 */
function entornoPrueba_() {
  const almacen = almacenMemoria_();
  Db.usar(almacen);
  const R = function (n) { return n + '-' + dvRut(String(n)); };
  const ruts = { ana: R(11111111), luis: R(12345678), sofia: R(15000001), pedro: R(16000002), exjuan: R(17000003) };
  const usuarios = {
    admin: { email: 'admin@prueba.cl', nombre: 'Admin', rol: 'ADMIN', rut: '', bodegas: ['*'] },
    coelemu: { email: 'bodega@prueba.cl', nombre: 'Bodeguero Coelemu', rol: 'BODEGUERO', rut: '', bodegas: ['COELEMU'] },
    chillan: { email: 'chillan@prueba.cl', nombre: 'Bodeguero Chillán', rol: 'BODEGUERO', rut: '', bodegas: ['CHILLAN'] },
    supervisor: { email: 'sup@prueba.cl', nombre: 'Sofía', rol: 'SUPERVISOR', rut: ruts.sofia, bodegas: [] },
    consulta: { email: 'consulta@prueba.cl', nombre: 'Consulta', rol: 'CONSULTA', rut: '', bodegas: ['*'] }
  };
  const e = { ruts: ruts, usuarios: usuarios, almacen: almacen, archivos: [], n: 0 };
  e.api = function (quien, accion, data) {
    Db.descartar();
    return JSON.parse(JSON.stringify(ejecutarAccion_(accion, function () { return usuarios[quien]; }, data || {})));
  };
  e.id = function () { return 'prueba-' + String(++e.n).padStart(6, '0'); };
  /** Acta con valores por defecto, para escribir pruebas cortas. */
  e.acta = function (quien, tipo, lineas, mas) {
    return e.api(quien, 'acta.registrar', Object.assign({
      id_cliente: e.id(), tipo: tipo, bodega_id: 'COELEMU', rut_trabajador: ruts.ana, firma: FIRMA_PRUEBA, lineas: lineas
    }, mas));
  };
  e.stock = function (codigo, bodega) {
    const b = e.api('admin', 'stock.producto', { codigo: codigo }).bodegas.find(function (x) { return x.bodega_id === (bodega || 'COELEMU'); });
    return b ? b.cantidad : 0;
  };
  e.cargo = function (codigo, rut) {
    return e.api('admin', 'cargos.trabajador', { rut: rut || ruts.ana }).cargos
      .filter(function (c) { return c.codigo === codigo; }).reduce(function (n, c) { return n + c.cantidad; }, 0);
  };

  conLock_(5000, sembrarDatos_, false);
  e.api('admin', 'trabajadores.guardar', { rut: ruts.sofia, nombre: 'Sofía', apellido_paterno: 'Soto', cargo: 'Supervisora' });
  e.api('admin', 'trabajadores.guardar', { rut: ruts.ana, nombre: 'Ana', apellido_paterno: 'Araya', cargo: 'Liniera', supervisor_rut: ruts.sofia, talla_camisa: 'Talla M' });
  e.api('admin', 'trabajadores.guardar', { rut: ruts.luis, nombre: 'Luis', apellido_paterno: 'Lagos' });
  e.api('admin', 'trabajadores.guardar', { rut: ruts.exjuan, nombre: 'Juan', apellido_paterno: 'Jara', estado: 'NO VIGENTE' });
  e.api('admin', 'productos.guardar', { codigo: 1, descripcion: 'Camisa azul', tipo: 'ropa', talla: 'M', valor_unitario: 12521, stock_minimo: 5 });
  e.api('admin', 'productos.guardar', { codigo: '78', descripcion: 'Alicate', tipo: 'HERRAMIENTAS', valor_unitario: '$20.000' });
  e.api('admin', 'productos.guardar', { codigo: '200', descripcion: 'Guante clase 2', tipo: 'EPP', controla_serie: true, valor_unitario: 90000 });
  e.api('admin', 'productos.guardar', { codigo: '300', descripcion: 'Bloqueador solar', tipo: 'EPP', codigo_barra: '7801234567890' });
  e.api('admin', 'mov.inicial', { bodega_id: 'COELEMU', lineas: [{ codigo: '001', cantidad: 20 }, { codigo: '078', cantidad: 10 }, { codigo: '300', cantidad: 50 }] });
  const vence = sumarDias_(hoyIso(), 45);
  e.api('admin', 'acta.registrar', { id_cliente: e.id(), tipo: 'COMPRA', bodega_id: 'COELEMU', doc_respaldo: 'FAC 1', lineas: [
    { codigo: '200', n_serie: 'GT-1', fecha_vencimiento_certificacion: vence }, { codigo: '200', n_serie: 'GT-2', fecha_vencimiento_certificacion: '2020-01-01' }] });
  return e;
}

function correrPruebas_() {
  const casos = [];
  const archivosReales = Archivos;
  const almacenReal = Db.usar(null);
  const guardados = {};
  Archivos = {
    guardar: function (ruta, nombre, bytes) { const u = 'https://drive.prueba/d/' + nombre + '/view'; guardados[u] = { ruta: ruta.join('/'), bytes: bytes }; return u; },
    leer: function (u) { return guardados[u].bytes; }
  };

  function prueba(nombre, fn) {
    try {
      fn();
      casos.push({ nombre: nombre, ok: true });
    } catch (e) {
      casos.push({ nombre: nombre, ok: false, error: e.message + (e.codigo ? ' [' + e.codigo + ']' : ' ' + String(e.stack || '').split('\n').slice(1, 3).join(' ')) });
    }
  }
  function igual(obtenido, esperado, que) {
    const a = JSON.stringify(obtenido), b = JSON.stringify(esperado);
    if (a !== b) throw new Error((que ? que + ': ' : '') + 'se esperaba ' + b + ' y se obtuvo ' + a);
  }
  function lanza(codigo, fn) {
    try { fn(); } catch (e) {
      if (e.codigo !== codigo) throw new Error('se esperaba el error ' + codigo + ' y fue ' + (e.codigo || e.message) + ': ' + e.message);
      return e;
    }
    throw new Error('no lanzó el error ' + codigo);
  }
  /** Prueba con base propia. Al final, los saldos SIEMPRE deben cuadrar con el libro. */
  function caso(nombre, fn) {
    prueba(nombre, function () {
      const e = entornoPrueba_();
      fn(e, e.ruts);
      const v = e.api('admin', 'saldos.verificar');
      if (!v.cuadra) throw new Error('los saldos no cuadran con el libro: ' + JSON.stringify(v.detalle));
    });
  }

  try {
    /* ---------- Utilidades ---------- */
    prueba('RUT: normaliza y valida', function () {
      igual(normalizarRut('12.345.678-5'), '12345678-5');
      igual(normalizarRut('0012345678-5'), '12345678-5');
      igual([validarRut('77.282.915-9'), validarRut('77.282.915-1'), validarRut(''), validarRut('123')], [true, false, false, false]);
      igual(formatoRut('123456785'), '12.345.678-5');
    });
    prueba('RUT: rechaza dos personas en un campo', function () {
      lanza('VALIDACION', function () { exigirRut_('12.345.678-5 / 11.111.111-1'); });
      lanza('VALIDACION', function () { exigirRut_('NOMBRE1 - NOMBRE2'); });
    });
    prueba('Código: 78 → 078', function () {
      igual([normalizarCodigo(78), normalizarCodigo('1'), normalizarCodigo('1234'), normalizarCodigo(' ab-1 ')], ['078', '001', '1234', 'AB-1']);
    });
    prueba('Cantidad: solo enteros positivos', function () {
      igual(exigirCantidad_('3'), 3);
      [0, -2, 1.5, '-1', '', null, 'abc', '1e3'].forEach(function (v) { lanza('VALIDACION', function () { exigirCantidad_(v); }); });
    });
    prueba('Fechas: rechaza años como 1016 o 2205', function () {
      igual(fechaOpcional_('09-03-2026', 'f', 'Fecha'), '2026-03-09');
      igual(fechaOpcional_('', 'f', 'Fecha'), '');
      ['9/03/1016', '2205-12-01', '31-02-2026', 'ayer'].forEach(function (v) { lanza('VALIDACION', function () { fechaOpcional_(v, 'f', 'Fecha'); }); });
    });
    prueba('Texto con fórmula se guarda como texto', function () { igual(textoSeguroCelda_('=SUMA(A1)'), "'=SUMA(A1)"); });
    prueba('Montos', function () {
      igual(enteroOpcional_('$12.521', 'v', 'Valor'), 12521);
      igual(formatoClp(12521), '$12.521');
      igual([enteroOpcional_('1.250.000', 'v', 'Valor'), enteroOpcional_(0, 'v', 'Valor'), enteroOpcional_('', 'v', 'Valor')], [1250000, 0, null]);
      [-5, 12521.5, '12521.5', '12521,5', '1.25'].forEach(function (v) { lanza('VALIDACION', function () { enteroOpcional_(v, 'v', 'Valor'); }); });
    });

    /* ---------- Maestros ---------- */
    caso('Maestros: códigos, tipos y tallas normalizados', function (e, r) {
      const p = e.api('admin', 'productos.obtener', { codigo: 78 });
      igual([p.codigo, p.qr_id, p.requiere_devolucion, p.valor_unitario], ['078', 'P:078', true, 20000]);
      const t = e.api('admin', 'trabajadores.obtener', { rut: r.ana });
      igual([t.talla_camisa, t.supervisor, t.estado], ['M', 'SOFÍA SOTO', 'VIGENTE']);
      if (!/^T:[2-9A-Z]{8}$/.test(t.qr_id) || t.qr_id.indexOf(r.ana.slice(0, 4)) >= 0) throw new Error('QR no válido: ' + t.qr_id);
    });
    caso('Maestros: no admite duplicados ni RUT inválido', function (e, r) {
      lanza('VALIDACION', function () { e.api('admin', 'trabajadores.guardar', { rut: r.ana, nombre: 'X', apellido_paterno: 'Y' }); });
      lanza('VALIDACION', function () { e.api('admin', 'trabajadores.guardar', { rut: '11111111-2', nombre: 'X', apellido_paterno: 'Y' }); });
      lanza('VALIDACION', function () { e.api('admin', 'productos.guardar', { codigo: '1', descripcion: 'x', tipo: 'ROPA' }); });
      lanza('VALIDACION', function () { e.api('admin', 'productos.guardar', { codigo: '900', descripcion: 'x', tipo: 'JUGUETE' }); });
    });
    caso('Maestros: editar conserva lo que no se envía', function (e, r) {
      e.api('admin', 'trabajadores.guardar', { editar: true, rut: r.ana, cargo: 'Jefa de faena' });
      const t = e.api('admin', 'trabajadores.obtener', { rut: r.ana });
      igual([t.cargo, t.nombre, t.talla_camisa], ['JEFA DE FAENA', 'ANA', 'M']);
    });
    caso('Maestros: no cambia el control por serie si hay stock', function (e) {
      lanza('VALIDACION', function () { e.api('admin', 'productos.guardar', { editar: true, codigo: '078', controla_serie: true }); });
      lanza('VALIDACION', function () { e.api('admin', 'productos.guardar', { editar: true, codigo: '078', activo: false }); });
    });
    caso('Importación: la vista previa no escribe', function (e) {
      const filas = [{ codigo: '400', descripcion: 'Casco', tipo: 'EPP' }, { codigo: '1', descripcion: 'Camisa celeste', tipo: 'ROPA' },
        { codigo: '401', descripcion: '', tipo: 'EPP' }, { codigo: '400', descripcion: 'Repetido', tipo: 'EPP' }];
      const v = e.api('admin', 'maestros.importar', { entidad: 'productos', filas: filas });
      igual([v.crear, v.actualizar, v.errores.map(function (x) { return x.fila; }), v.ejecutado], [1, 1, [3, 4], false]);
      lanza('NO_ENCONTRADO', function () { e.api('admin', 'productos.obtener', { codigo: '400' }); });
      lanza('IMPORTACION_CON_ERRORES', function () { e.api('admin', 'maestros.importar', { entidad: 'productos', filas: filas, ejecutar: true }); });
      lanza('NO_ENCONTRADO', function () { e.api('admin', 'productos.obtener', { codigo: '400' }); });
      e.api('admin', 'maestros.importar', { entidad: 'productos', filas: filas, ejecutar: true, omitir_errores: true });
      igual(e.api('admin', 'productos.obtener', { codigo: '400' }).descripcion, 'CASCO');
      igual(e.api('admin', 'productos.obtener', { codigo: '001' }).valor_unitario, 12521, 'conserva el valor');
    });

    /* ---------- Entregas y devoluciones ---------- */
    caso('Entrega: descuenta stock y deja a cargo', function (e) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }]);
      igual([a.n_acta, e.stock('078'), e.cargo('078')], [2, 8, 2]);
      igual([a.datos.trabajador.supervisor, a.datos.lineas[0].descripcion, a.tiene_firma], ['SOFÍA SOTO', 'ALICATE', true]);
    });
    caso('Entrega de consumible: CONSUMO, en el historial pero no a cargo', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '300', cantidad: 3 }]);
      igual([e.stock('300'), e.cargo('300')], [47, 0]);
      igual(e.api('admin', 'cargos.historial', { rut: r.ana }).filas.map(function (m) { return [m.tipo, m.delta_stock]; }), [['CONSUMO', -3]]);
    });
    caso('Entrega: el signo lo pone el sistema, no el usuario', function (e) {
      lanza('VALIDACION', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: -2 }]); });
      lanza('VALIDACION', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 0 }]); });
      igual(e.stock('078'), 10);
    });
    caso('Entrega: sin RUT válido, sin trabajador o no vigente', function (e, r) {
      [undefined, '', '11.111.111-2', 'ANA ARAYA - LUIS LAGOS'].forEach(function (x) {
        lanza('VALIDACION', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: x }); });
      });
      lanza('NO_ENCONTRADO', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: r.pedro }); });
      lanza('TRABAJADOR_NO_VIGENTE', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: r.exjuan }); });
    });
    caso('Entrega sin stock: avisa todos los faltantes y no escribe nada', function (e) {
      const err = lanza('STOCK_INSUFICIENTE', function () {
        e.acta('coelemu', 'ENTREGA', [{ codigo: '300', cantidad: 1 }, { codigo: '078', cantidad: 11 }, { codigo: '001', cantidad: 21 }]);
      });
      igual(err.extra.faltantes.map(function (f) { return [f.linea, f.codigo, f.disponible, f.pedido]; }), [[2, '078', 10, 11], [3, '001', 20, 21]]);
      igual([e.stock('300'), e.stock('078'), e.stock('001')], [50, 10, 20]);
    });
    caso('Entrega: el mismo producto en dos líneas suma contra el stock', function (e) {
      lanza('STOCK_INSUFICIENTE', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 6 }, { codigo: '078', cantidad: 5 }]); });
    });
    caso('Stock negativo: solo ADMIN, con confirmación y comentario', function (e) {
      const l = [{ codigo: '078', cantidad: 12 }];
      lanza('SIN_PERMISO', function () { e.acta('coelemu', 'ENTREGA', l, { permitir_negativo: true, comentario: 'x' }); });
      lanza('STOCK_INSUFICIENTE', function () { e.acta('admin', 'ENTREGA', l); });
      lanza('VALIDACION', function () { e.acta('admin', 'ENTREGA', l, { permitir_negativo: true }); });
      e.acta('admin', 'ENTREGA', l, { permitir_negativo: true, comentario: 'Urgencia' });
      igual(e.stock('078'), -2);
    });
    caso('Entrega: exige firma, o formulario en papel con foto', function (e) {
      const l = [{ codigo: '078', cantidad: 1 }];
      lanza('FALTA_FIRMA', function () { e.acta('coelemu', 'ENTREGA', l, { firma: null }); });
      lanza('FALTA_FIRMA', function () { e.acta('coelemu', 'ENTREGA', l, { firma: null, n_formulario_papel: '0-2030' }); });
      lanza('VALIDACION', function () { e.acta('coelemu', 'ENTREGA', l, { firma: 'data:image/png;base64,PHNjcmlwdD4=' }); });
      igual(e.acta('coelemu', 'ENTREGA', l, { firma: null, n_formulario_papel: '0-2030', foto: FOTO_PRUEBA }).tiene_foto, true);
    });
    caso('Reenvío de la cola sin conexión: no duplica', function (e) {
      const d = { id_cliente: 'misma-operacion-1' };
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }], d);
      const b = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }], d);
      igual([b.n_acta, b.repetida, e.stock('078')], [a.n_acta, true, 8]);
      lanza('VALIDACION', function () { e.acta('admin', 'ENTREGA', [{ codigo: '078', cantidad: 2 }], d); });
    });
    caso('Devolución: vuelve al stock y descuenta el cargo', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 3 }]);
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '078', cantidad: 1 }]);
      igual([e.stock('078'), e.cargo('078')], [8, 2]);
      lanza('CARGO_INSUFICIENTE', function () { e.acta('coelemu', 'DEVOLUCIÓN', [{ codigo: '078', cantidad: 3 }]); });
    });
    caso('Devolución para baja: sale del cargo y no vuelve al stock', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 3 }]);
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '078', cantidad: 1, estado_item: 'PARA BAJA' }]);
      igual([e.stock('078'), e.cargo('078')], [7, 2]);
    });
    caso('Devolución de ropa (no queda a cargo): suma al stock', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 2 }]);
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '001', cantidad: 1 }]);
      igual([e.stock('001'), e.cargo('001')], [19, 0]);
    });
    caso('Baja desde bodega: exige motivo', function (e) {
      lanza('VALIDACION', function () { e.acta('coelemu', 'BAJA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: undefined }); });
      e.acta('coelemu', 'BAJA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: undefined, comentario: 'Deterioro' });
      igual(e.stock('078'), 9);
    });
    caso('Compra: suma stock y actualiza el valor unitario', function (e) {
      e.acta('coelemu', 'COMPRA', [{ codigo: '078', cantidad: 5, valor_unitario: 21500 }], { rut_trabajador: undefined, doc_respaldo: 'FAC 15766' });
      igual([e.stock('078'), e.api('admin', 'productos.obtener', { codigo: '078' }).valor_unitario], [15, 21500]);
      igual(e.api('admin', 'mov.listar', { texto: '15766' }).total, 1);
    });
    caso('Fecha pasada: solo ADMIN y queda marcada', function (e) {
      const l = [{ codigo: '078', cantidad: 1 }];
      lanza('SIN_PERMISO', function () { e.acta('coelemu', 'ENTREGA', l, { fecha_manual: '2026-01-15' }); });
      lanza('VALIDACION', function () { e.acta('admin', 'ENTREGA', l, { fecha_manual: sumarDias_(hoyIso(), 2) }); });
      const a = e.acta('admin', 'ENTREGA', l, { fecha_manual: '15-01-2026' });
      const m = e.api('admin', 'mov.listar', { n_acta: a.n_acta }).filas[0];
      igual([m.fecha_manual, m.fecha_hora.slice(0, 10)], [true, '2026-01-15']);
    });

    /* ---------- Series ---------- */
    caso('Serie: exige número, cambia de estado y vuelve', function (e, r) {
      lanza('SERIE_REQUERIDA', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '200', cantidad: 1 }]); });
      lanza('NO_ENCONTRADO', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'NO-EXISTE' }]); });
      e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'gt-1' }]);
      let s = e.api('admin', 'series.obtener', { n_serie: 'GT-1' });
      igual([s.estado, s.rut_trabajador, s.bodega_id, e.stock('200')], ['A CARGO', r.ana, '', 1]);
      lanza('SERIE_NO_DISPONIBLE', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'GT-1' }], { rut_trabajador: r.luis }); });
      lanza('CARGO_INSUFICIENTE', function () { e.acta('coelemu', 'DEVOLUCION', [{ codigo: '200', n_serie: 'GT-1' }], { rut_trabajador: r.luis }); });
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '200', n_serie: 'GT-1' }]);
      s = e.api('admin', 'series.obtener', { n_serie: 'GT-1' });
      igual([s.estado, s.bodega_id, s.rut_trabajador], ['DISPONIBLE', 'COELEMU', '']);
      igual(e.api('admin', 'traza.serie', { n_serie: 'GT-1' }).filas.map(function (m) { return m.tipo; }), ['DEVOLUCIÓN', 'ENTREGA', 'COMPRA']);
    });
    caso('Serie: no se entrega con la certificación vencida', function (e) {
      lanza('CERTIFICACION_VENCIDA', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'GT-2' }]); });
    });
    caso('Serie: repetida en la misma acta', function (e) {
      const err = lanza('SERIE_NO_DISPONIBLE', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'GT-1' }, { codigo: '200', n_serie: 'GT-1' }]); });
      igual(err.extra.linea, 2);
    });
    caso('Serie: no se puede ingresar dos veces', function (e) {
      lanza('SERIE_NO_DISPONIBLE', function () { e.acta('coelemu', 'COMPRA', [{ codigo: '200', n_serie: 'GT-1' }], { rut_trabajador: undefined }); });
    });
    caso('Certificación: bloquea la entrega, aprobada vuelve y rechazada se da de baja', function (e) {
      e.api('coelemu', 'series.enviarCertificacion', { n_serie: 'GT-2', laboratorio: 'Lab' });
      lanza('SERIE_NO_DISPONIBLE', function () { e.api('coelemu', 'series.enviarCertificacion', { n_serie: 'GT-2' }); });
      lanza('VALIDACION', function () { e.api('coelemu', 'series.recibirCertificacion', { n_serie: 'GT-2', resultado: 'APROBADO' }); });
      e.api('coelemu', 'series.recibirCertificacion', { n_serie: 'GT-2', resultado: 'APROBADO', fecha_vencimiento: sumarDias_(hoyIso(), 180), n_certificado: 'C-9' });
      e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'GT-2' }]);
      e.api('coelemu', 'series.enviarCertificacion', { n_serie: 'GT-1' });
      lanza('SERIE_NO_DISPONIBLE', function () { e.acta('coelemu', 'ENTREGA', [{ codigo: '200', n_serie: 'GT-1' }]); });
      e.api('coelemu', 'series.recibirCertificacion', { n_serie: 'GT-1', resultado: 'RECHAZADO' });
      const s = e.api('admin', 'series.obtener', { n_serie: 'GT-1' });
      igual([s.estado, e.stock('200'), s.certificaciones.length, s.certificaciones[0].resultado], ['BAJA', 0, 1, 'RECHAZADO']);
    });

    /* ---------- Traspasos ---------- */
    caso('Traspaso: en tránsito hasta que el destino confirma', function (e) {
      const g = e.api('coelemu', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN',
        transportista: 'Pedro', lineas: [{ codigo: '078', cantidad: 4 }, { codigo: '200', n_serie: 'GT-1' }] });
      igual([g.estado_traspaso, e.stock('078'), e.stock('078', 'CHILLAN')], ['EN TRÁNSITO', 6, 0]);
      igual(e.api('admin', 'series.obtener', { n_serie: 'GT-1' }).estado, 'EN TRÁNSITO');
      igual(e.api('chillan', 'traspaso.pendientes').map(function (x) { return [x.n_acta, x.puede_recibir, x.lineas[0].pendiente]; }), [[g.n_acta, true, 4]]);
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'traspaso.recibir', { n_acta: g.n_acta }); });
      igual(e.api('chillan', 'traspaso.recibir', { n_acta: g.n_acta }).estado_traspaso, 'RECIBIDO');
      igual([e.stock('078', 'CHILLAN'), e.stock('200', 'CHILLAN')], [4, 1]);
      lanza('VALIDACION', function () { e.api('chillan', 'traspaso.recibir', { n_acta: g.n_acta }); });
    });
    caso('Traspaso parcial: lo que falta lo resuelve el ADMIN', function (e) {
      const g = e.api('coelemu', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN',
        transportista: 'Pedro', lineas: [{ codigo: '078', cantidad: 5 }] });
      lanza('VALIDACION', function () { e.api('chillan', 'traspaso.recibir', { n_acta: g.n_acta, lineas: [{ linea: 1, cantidad: 6 }] }); });
      igual(e.api('chillan', 'traspaso.recibir', { n_acta: g.n_acta, lineas: [{ linea: 1, cantidad: 3 }] }).estado_traspaso, 'PARCIAL');
      lanza('SIN_PERMISO', function () { e.api('chillan', 'traspaso.resolverFaltante', { n_acta: g.n_acta, linea: 1, accion: 'BAJA', comentario: 'x' }); });
      e.api('admin', 'traspaso.resolverFaltante', { n_acta: g.n_acta, linea: 1, cantidad: 1, accion: 'VUELVE', comentario: 'Quedó en Coelemu' });
      const f = e.api('admin', 'traspaso.resolverFaltante', { n_acta: g.n_acta, linea: 1, accion: 'BAJA', comentario: 'Perdido' });
      igual([f.estado_traspaso, e.stock('078'), e.stock('078', 'CHILLAN')], ['RECIBIDO', 6, 3]);
    });
    caso('Traspaso: reenviar la recepción no la cuenta dos veces', function (e) {
      const g = e.api('coelemu', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN',
        transportista: 'Pedro', lineas: [{ codigo: '078', cantidad: 5 }] });
      const d = { id_cliente: e.id(), n_acta: g.n_acta, lineas: [{ linea: 1, cantidad: 2 }] };
      e.api('chillan', 'traspaso.recibir', d);
      const r = e.api('chillan', 'traspaso.recibir', d);
      igual([r.repetida, r.pendientes[0].pendiente, e.stock('078', 'CHILLAN')], [true, 3, 2]);
      e.api('chillan', 'traspaso.recibir', Object.assign({}, d, { id_cliente: e.id(), lineas: [{ linea: 1, cantidad: 3 }] }));
      igual([e.api('chillan', 'traspaso.recibir', d).estado_traspaso, e.stock('078', 'CHILLAN')], ['RECIBIDO', 5]);
    });
    caso('Traspaso: se anula solo antes de recibir', function (e) {
      const t = function () { return e.api('coelemu', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN', transportista: 'P', lineas: [{ codigo: '078', cantidad: 2 }] }); };
      const a = t();
      e.api('coelemu', 'acta.anular', { n_acta: a.n_acta, motivo: 'Error' });
      igual(e.stock('078'), 10);
      const b = t();
      e.api('chillan', 'traspaso.recibir', { n_acta: b.n_acta });
      lanza('NO_ANULABLE', function () { e.api('admin', 'acta.anular', { n_acta: b.n_acta, motivo: 'x' }); });
    });

    /* ---------- Anulación ---------- */
    caso('Anular: contramovimiento, sin borrar nada', function (e) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }, { codigo: '200', n_serie: 'GT-1' }]);
      const antes = e.api('admin', 'mov.listar').total;
      lanza('VALIDACION', function () { e.api('coelemu', 'acta.anular', { n_acta: a.n_acta }); });
      igual(e.api('coelemu', 'acta.anular', { n_acta: a.n_acta, motivo: 'Trabajador equivocado' }).estado, 'ANULADA');
      igual([e.stock('078'), e.cargo('078'), e.stock('200')], [10, 0, 2]);
      igual(e.api('admin', 'mov.listar').total, antes + 2);
      igual(e.api('admin', 'series.obtener', { n_serie: 'GT-1' }).estado, 'DISPONIBLE');
      lanza('NO_ANULABLE', function () { e.api('admin', 'acta.anular', { n_acta: a.n_acta, motivo: 'x' }); });
    });
    caso('Anular una línea: el acta queda anulada en parte', function (e) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }, { codigo: '300', cantidad: 1 }]);
      const movs = e.api('admin', 'mov.listar', { n_acta: a.n_acta }).filas;
      const r1 = e.api('coelemu', 'mov.anular', { id: movs[0].id, motivo: 'Error' });
      igual(e.api('admin', 'acta.obtener', { n_acta: a.n_acta }).estado, 'ANULADA EN PARTE');
      lanza('NO_ANULABLE', function () { e.api('admin', 'mov.anular', { id: movs[0].id, motivo: 'x' }); });
      lanza('NO_ANULABLE', function () { e.api('admin', 'mov.anular', { id: r1.contramovimiento, motivo: 'x' }); });
      e.api('coelemu', 'mov.anular', { id: movs[1].id, motivo: 'Error' });
      igual(e.api('admin', 'acta.obtener', { n_acta: a.n_acta }).estado, 'ANULADA');
    });
    caso('Anular: no deja cargos ni stock en negativo', function (e) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }]);
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '078', cantidad: 2 }]);
      lanza('CARGO_INSUFICIENTE', function () { e.api('admin', 'acta.anular', { n_acta: a.n_acta, motivo: 'x' }); });
      const c = e.acta('coelemu', 'COMPRA', [{ codigo: '001', cantidad: 5 }], { rut_trabajador: undefined });
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 23 }]);
      lanza('STOCK_INSUFICIENTE', function () { e.api('admin', 'acta.anular', { n_acta: c.n_acta, motivo: 'x' }); });
    });
    caso('Anular: el bodeguero solo lo suyo', function (e) {
      const a = e.acta('admin', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'acta.anular', { n_acta: a.n_acta, motivo: 'x' }); });
      lanza('SIN_PERMISO', function () { e.api('chillan', 'acta.anular', { n_acta: a.n_acta, motivo: 'x' }); });
    });
    caso('Anular una devolución restaura el plazo comprometido', function (e) {
      const plazo = sumarDias_(hoyIso(), 10);
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1, fecha_devolucion: plazo }]);
      const d = e.acta('coelemu', 'DEVOLUCION', [{ codigo: '078', cantidad: 1 }]);
      e.api('coelemu', 'acta.anular', { n_acta: d.n_acta, motivo: 'x' });
      igual(e.api('admin', 'cargos.trabajador', { rut: e.ruts.ana }).cargos[0].fecha_devolucion, plazo);
    });

    /* ---------- Ajustes e inicial ---------- */
    caso('Ajuste: solo ADMIN y con comentario', function (e) {
      const d = { bodega_id: 'COELEMU', codigo: '078', cantidad: 3, direccion: 'RESTA', comentario: 'Conteo' };
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'mov.ajustar', d); });
      lanza('VALIDACION', function () { e.api('admin', 'mov.ajustar', Object.assign({}, d, { comentario: ' ' })); });
      e.api('admin', 'mov.ajustar', d);
      igual(e.stock('078'), 7);
    });
    caso('Ajuste: se rechaza si el stock cambió desde que se mostró', function (e) {
      const d = { bodega_id: 'COELEMU', codigo: '078', cantidad: 3, direccion: 'RESTA', comentario: 'Conteo', stock_visto: 10 };
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }]);
      igual(lanza('STOCK_CAMBIO', function () { e.api('admin', 'mov.ajustar', d); }).extra.actual, 8);
      e.api('admin', 'mov.ajustar', Object.assign({}, d, { cantidad: 1, stock_visto: 8 }));
      igual(e.stock('078'), 7);
    });
    caso('Respuesta perdida: reenviar con el mismo id no registra dos veces', function (e) {
      const d = { bodega_id: 'COELEMU', codigo: '078', cantidad: 3, direccion: 'RESTA', comentario: 'Conteo' };
      const enviar = function (quien, id, datos) {
        Db.descartar();
        return ejecutarAccion_('mov.ajustar', function () { return e.usuarios[quien]; }, datos || d, id);
      };
      const id = Utilities.getUuid(), otro = Utilities.getUuid();
      const a = enviar('admin', id), b = enviar('admin', id);
      igual([a.id === b.id, e.stock('078')], [true, 7]);
      enviar('admin', otro);
      igual(e.stock('078'), 4, 'con otro id es una operación nueva');
      // Lo que falla no se recuerda: al corregirlo se registra
      const c = Utilities.getUuid();
      lanza('VALIDACION', function () { enviar('admin', c, Object.assign({}, d, { comentario: '' })); });
      enviar('admin', c);
      igual(e.stock('078'), 1);
      lanza('SIN_PERMISO', function () { enviar('coelemu', id); });
      // Tampoco lo que se cortó antes de quedar escrito
      const f = Utilities.getUuid(), uno = Object.assign({}, d, { cantidad: 1 });
      e.almacen.escrituras = 0;
      e.almacen.fallarEn = 2;
      try { enviar('admin', f, uno); } catch (x) { if (!/simulada/.test(x.message)) throw x; }
      e.almacen.fallarEn = 0;
      enviar('admin', f, uno); // esta sí se registra
      enviar('admin', f, uno); // y esta ya no
      igual(e.stock('078'), 0);
    });
    caso('Lecturas: stock y cargos no recorren el libro, y las búsquedas dan lo mismo que leer todo', function (e, r) {
      conLock_(5000, function () {
        for (let i = 0; i < 1500; i++) {
          registrarMovimiento_({ sesion: e.usuarios.admin, tipo: MOV.COMPRA, producto: productoPorCodigo_(i % 700 ? '078' : '001'), cantidad: 1, destino: 'COELEMU', fecha: new Date(2024, 0, 1 + i % 300) });
        }
      }, false);
      const libro = 1500 * ESQUEMA.Movimientos.length;
      [['stock.listar', {}], ['stock.producto', { codigo: '001' }], ['cargos.trabajador', { rut: r.ana }], ['cargos.resumen', {}], ['dashboard.resumen', {}], ['traspaso.pendientes', {}]].forEach(function (c) {
        e.almacen.celdas = 0;
        e.api('admin', c[0], c[1]);
        if (e.almacen.celdas > libro / 4) throw new Error(c[0] + ' leyó ' + e.almacen.celdas + ' celdas');
      });
      [['codigo_producto', '001'], ['codigo_producto', ['001', '300']], ['codigo_producto', '078'], ['rut_trabajador', r.ana], ['id', [1, 900, 1400]]].forEach(function (c) {
        Db.descartar();
        const buscadas = Db.buscar('Movimientos', c[0], c[1]).map(function (m) { return m.id; });
        Db.descartar();
        const lista = [].concat(c[1]).map(String);
        igual(buscadas, Db.leer('Movimientos').filter(function (m) { return lista.indexOf(String(m[c[0]])) >= 0; }).map(function (m) { return m.id; }), c[0]);
      });
    });
    caso('Saldo inicial: uno solo por producto y bodega', function (e) {
      lanza('VALIDACION', function () { e.api('admin', 'mov.inicial', { bodega_id: 'COELEMU', lineas: [{ codigo: '078', cantidad: 5 }] }); });
      e.api('admin', 'mov.inicial', { bodega_id: 'LINARES', lineas: [{ codigo: '078', cantidad: 5 }] });
      igual(e.stock('078', 'LINARES'), 5);
    });

    /* ---------- Finiquito ---------- */
    caso('Finiquito: no devuelve a una bodega inactiva', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      e.api('admin', 'bodegas.guardar', { id: 'LINARES', nombre: 'Linares', activa: false });
      lanza('VALIDACION', function () {
        e.api('admin', 'finiquito.cerrar', { id_cliente: e.id(), rut: r.ana, bodega_id: 'LINARES', firma: FIRMA_PRUEBA, items: [{ codigo: '078', cantidad: 1, accion: 'DEVOLVER' }] });
      });
      igual([e.cargo('078'), e.stock('078', 'LINARES')], [1, 0]);
    });
    caso('Finiquito: no cierra con cargos pendientes', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }, { codigo: '200', n_serie: 'GT-1' }]);
      lanza('CARGOS_PENDIENTES', function () { e.api('admin', 'trabajadores.cambiarEstado', { rut: r.ana, estado: 'NO VIGENTE' }); });
      const base = { rut: r.ana, bodega_id: 'COELEMU', firma: FIRMA_PRUEBA };
      lanza('CARGOS_PENDIENTES', function () {
        e.api('admin', 'finiquito.cerrar', Object.assign({ id_cliente: e.id(), items: [{ codigo: '078', cantidad: 2, accion: 'DEVOLVER' }] }, base));
      });
      igual([e.cargo('078'), e.stock('078')], [2, 8], 'no debe quedar a medias');
      const a = e.api('admin', 'finiquito.cerrar', Object.assign({ id_cliente: e.id(), items: [
        { codigo: '078', cantidad: 1, accion: 'DEVOLVER' }, { codigo: '078', cantidad: 1, accion: 'BAJA' }, { codigo: '200', n_serie: 'GT-1', cantidad: 1, accion: 'DEVOLVER' }] }, base));
      igual([a.tipo, e.cargo('078'), e.stock('078'), e.api('admin', 'trabajadores.obtener', { rut: r.ana }).estado], ['FINIQUITO', 0, 9, 'NO VIGENTE']);
      e.api('admin', 'acta.anular', { n_acta: a.n_acta, motivo: 'Se reincorpora' });
      igual([e.api('admin', 'trabajadores.obtener', { rut: r.ana }).estado, e.cargo('078')], ['VIGENTE', 2]);
    });

    /* ---------- Permisos ---------- */
    caso('Permisos: por rol y por bodega en el backend', function (e, r) {
      lanza('SIN_PERMISO', function () { e.acta('chillan', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]); });
      ['consulta', 'supervisor'].forEach(function (q) { lanza('SIN_PERMISO', function () { e.acta(q, 'ENTREGA', [{ codigo: '078', cantidad: 1 }]); }); });
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'usuarios.listar'); });
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'productos.guardar', { codigo: '9', descripcion: 'x', tipo: 'EPP' }); });
      lanza('SIN_PERMISO', function () { e.api('chillan', 'stock.listar', { bodega_id: 'COELEMU' }); });
      igual(e.api('chillan', 'stock.listar', { solo_con_stock: true }).total, 0);
      lanza('ACCION_DESCONOCIDA', function () { e.api('admin', 'constructor'); });
    });
    caso('Permisos: el supervisor solo ve a su equipo', function (e, r) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      const b = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }], { rut_trabajador: r.luis });
      igual(e.api('supervisor', 'cargos.trabajador', { rut: r.ana }).unidades, 1);
      lanza('SIN_PERMISO', function () { e.api('supervisor', 'cargos.trabajador', { rut: r.luis }); });
      lanza('SIN_PERMISO', function () { e.api('supervisor', 'cargos.historial', { rut: r.luis }); });
      lanza('SIN_PERMISO', function () { e.api('supervisor', 'acta.obtener', { n_acta: b.n_acta }); });
      igual(e.api('supervisor', 'acta.listar').filas.map(function (x) { return x.n_acta; }), [a.n_acta]);
      igual(e.api('supervisor', 'mov.listar').total, 1);
      igual(e.api('supervisor', 'cargos.supervisor', { rut: r.luis }).equipo.map(function (x) { return x.trabajador.rut; }), [r.ana]);
      igual(e.api('supervisor', 'stock.producto', { codigo: '078' }).a_cargo.length, 1);
    });
    caso('Usuarios: el ADMIN no puede dejarse sin acceso', function (e) {
      e.api('admin', 'usuarios.guardar', { email: 'admin@prueba.cl', nombre: 'Admin', rol: 'ADMIN', bodegas_permitidas: ['*'] });
      lanza('VALIDACION', function () { e.api('admin', 'usuarios.guardar', { editar: true, email: 'admin@prueba.cl', rol: 'CONSULTA' }); });
      lanza('VALIDACION', function () { e.api('admin', 'usuarios.guardar', { email: 'b@prueba.cl', nombre: 'B', rol: 'BODEGUERO' }); });
      lanza('VALIDACION', function () { e.api('admin', 'usuarios.guardar', { email: 's@prueba.cl', nombre: 'S', rol: 'SUPERVISOR' }); });
    });
    caso('Sesión: token firmado, revocable y sin alteraciones', function (e) {
      e.api('admin', 'usuarios.guardar', { email: 'nuevo@prueba.cl', nombre: 'Nuevo', rol: 'BODEGUERO', bodegas_permitidas: ['COELEMU'] });
      Db.descartar();
      const token = crearToken_(usuarioPorEmail_('nuevo@prueba.cl'));
      igual([validarSesion_(token).rol, validarSesion_(token).bodegas], ['BODEGUERO', ['COELEMU']]);
      const otro = encodeURIComponent(JSON.stringify({ e: 'admin@prueba.cl', v: 0, x: Date.now() + 1e9 })) + token.slice(token.lastIndexOf('.'));
      [null, '', 'x', 'a.b', otro, token + '0'].forEach(function (t) { lanza('SESION_EXPIRADA', function () { validarSesion_(t); }); });
      e.api('admin', 'usuarios.cerrarSesiones', { email: 'nuevo@prueba.cl' });
      Db.descartar();
      lanza('SESION_EXPIRADA', function () { validarSesion_(token); });
    });

    /* ---------- PDF, verificación y QR ---------- */
    caso('PDF: se adjunta una sola vez', function (e) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      lanza('SIN_PDF', function () { e.api('coelemu', 'acta.pdf', { n_acta: a.n_acta }); });
      lanza('VALIDACION', function () { e.api('coelemu', 'acta.adjuntarPdf', { n_acta: a.n_acta, pdf: FIRMA_PRUEBA }); });
      const pdf = Utilities.base64Encode(Utilities.newBlob('%PDF-1.4 uno').getBytes()), otro = Utilities.base64Encode(Utilities.newBlob('%PDF-1.4 dos').getBytes());
      e.api('coelemu', 'acta.adjuntarPdf', { n_acta: a.n_acta, pdf: pdf });
      e.api('coelemu', 'acta.adjuntarPdf', { n_acta: a.n_acta, pdf: pdf });
      lanza('PDF_YA_EXISTE', function () { e.api('admin', 'acta.adjuntarPdf', { n_acta: a.n_acta, pdf: otro }); });
      igual(e.api('coelemu', 'acta.pdf', { n_acta: a.n_acta }), { nombre: 'Acta_000002_ENTREGA.pdf', pdf: pdf });
      lanza('SIN_PERMISO', function () { e.api('chillan', 'acta.pdf', { n_acta: a.n_acta }); });
    });
    caso('Verificación pública: sin datos personales', function (e, r) {
      const a = e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      const v = e.api('nadie', 'acta.verificar', { token: a.token_verificacion });
      igual([v.n_acta, v.estado, v.lineas], [a.n_acta, 'VIGENTE', 1]);
      if (/ARAYA|11111111/.test(JSON.stringify(v))) throw new Error('muestra datos personales');
      lanza('NO_ENCONTRADO', function () { e.api('nadie', 'acta.verificar', { token: 'f'.repeat(32) }); });
      lanza('NO_ENCONTRADO', function () { e.api('nadie', 'acta.verificar', { token: '' }); });
    });
    caso('QR: P, S, B, T, código de barras y desconocido', function (e, r) {
      const q = function (c) { return e.api('coelemu', 'qr.resolver', { codigo: c }); };
      const qrAna = e.api('admin', 'trabajadores.obtener', { rut: r.ana }).qr_id;
      igual([q('P:078').producto.codigo, q('p:78').producto.codigo, q('7801234567890').producto.codigo, q('78').producto.codigo], ['078', '078', '300', '078']);
      igual([q('S:GT-1').serie.estado, q('B:COELEMU').permitida, q('B:CHILLAN').permitida, q(qrAna).trabajador.rut], ['DISPONIBLE', true, false, r.ana]);
      ['P:999', 'S:X', 'T:NOEXISTE', 'http://otro.cl', ''].forEach(function (c) { lanza('CODIGO_DESCONOCIDO', function () { q(c); }); });
    });
    caso('Etiquetas: registra las reimpresiones', function (e) {
      const d = { formato: '3x8', items: [{ tipo: 'PRODUCTO', id: '078', cantidad: 3 }] };
      igual([e.api('coelemu', 'etiquetas.registrar', d).reimpresiones, e.api('coelemu', 'etiquetas.registrar', d).reimpresiones], [0, 1]);
    });

    /* ---------- Consultas ---------- */
    caso('Dashboard y stock: valorización, mínimos y certificaciones', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 16 }]);
      const d = e.api('admin', 'dashboard.resumen');
      igual([d.valor_total, d.bajo_minimo.filas.map(function (x) { return x.codigo; })], [4 * 12521 + 10 * 20000 + 2 * 90000, ['001']]);
      igual([d.certificaciones.vencidas, d.certificaciones.d60, d.sin_valor, d.movimientos.hoy], [1, 1, 1, 6]);
      const s = e.api('admin', 'stock.listar', { texto: 'camisa' });
      igual([s.total, s.filas[0].cantidad, s.filas[0].semaforo], [1, 4, 'BAJO']);
    });
    caso('Sincronización: maestros nuevos, saldos y cargos', function (e) {
      const a = e.api('coelemu', 'sync.maestros');
      igual([a.productos.length, a.trabajadores.length, a.bodegas.length], [4, 4, 4]);
      igual(e.api('coelemu', 'sync.maestros', { desde: new Date(Date.now() + 60000).toISOString() }).productos.length, 0);
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      const s = e.api('coelemu', 'sync.saldos', { bodega_id: 'COELEMU' });
      igual([s.saldos.find(function (x) { return x.codigo === '078'; }).cantidad, s.cargos.length], [9, 1]);
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'sync.saldos', { bodega_id: 'CHILLAN' }); });
    });
    caso('Filtro por fechas: ambos extremos incluidos', function (e) {
      e.acta('admin', 'ENTREGA', [{ codigo: '078', cantidad: 1 }], { fecha_manual: '2026-01-15' });
      const n = function (desde, hasta) { return e.api('admin', 'mov.listar', { desde: desde, hasta: hasta }).total; };
      igual([n('2026-01-15', '2026-01-15'), n('2026-01-16', '2026-01-20'), n('2026-01-01', '2026-01-14'), n(hoyIso(), hoyIso())], [1, 0, 0, 5]);
      igual(e.api('admin', 'acta.listar', { desde: '15-01-2026', hasta: '15-01-2026' }).total, 1);
      igual(e.api('admin', 'dashboard.resumen').movimientos.hoy, 5);
    });
    caso('Libro: se ordena por cualquier columna', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 3 }], { rut_trabajador: r.luis });
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      const col = function (d, k) { return e.api('admin', 'mov.listar', d).filas.map(function (m) { return m[k]; }); };
      igual(col({ orden: 'cantidad' }, 'cantidad'), [50, 20, 10, 3, 1, 1, 1]);
      igual(col({ orden: 'trabajador' }, 'trabajador').slice(0, 2), ['LUIS LAGOS', 'ANA ARAYA']);
      igual([col({}, 'id'), col({ asc: true }, 'id'), col({ orden: 'inventado' }, 'id')[0]], [[7, 6, 5, 4, 3, 2, 1], [1, 2, 3, 4, 5, 6, 7], 7]);
    });
    caso('Actas: búsqueda por texto y traspasos en camino', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      e.api('admin', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN', transportista: 'P', n_guia: 'G-55', lineas: [{ codigo: '078', cantidad: 1 }] });
      const n = function (d) { return e.api('admin', 'acta.listar', d).filas.map(function (a) { return a.n_acta; }); };
      igual([n({ texto: 'araya ana' }), n({ texto: 'g-55' }), n({ en_transito: true }), n({ texto: 'nadie' })], [[2], [3], [3], []]);
    });
    caso('Cargos: resumen por trabajador y correo', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }, { codigo: '200', n_serie: 'GT-1' }]);
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: r.luis });
      igual(e.api('admin', 'cargos.resumen').find(function (x) { return x.rut === r.ana; }), { rut: r.ana, items: 2, unidades: 3, valor_total: 130000, vencidas: 0 });
      igual(e.api('supervisor', 'cargos.resumen').map(function (x) { return x.rut; }), [r.ana]);
      const pdf = Utilities.base64Encode(Utilities.newBlob('%PDF-1.4 uno').getBytes());
      lanza('SIN_CORREO', function () { e.api('admin', 'cargos.enviarCorreo', { rut: r.ana, pdf: pdf, para: 'otro@prueba.cl' }); });
      lanza('SIN_PERMISO', function () { e.api('supervisor', 'cargos.enviarCorreo', { rut: r.ana, pdf: pdf }); });
    });
    caso('Auditoría: queda quién hizo qué', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]);
      const a = e.api('admin', 'auditoria.listar', { accion: 'acta.registrar' }).filas[0];
      igual([a.usuario, a.entidad, a.id_entidad], ['bodega@prueba.cl', 'Actas', '2']);
    });
    caso('Config: no permite tocar los correlativos', function (e) {
      e.api('admin', 'config.guardar', { valores: { texto_declaracion: 'Nuevo texto' } });
      igual(e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 1 }]).datos.declaracion, 'Nuevo texto');
      lanza('VALIDACION', function () { e.api('admin', 'config.guardar', { valores: { ultimo_n_acta: '0' } }); });
    });

    /* ---------- Reportes y alertas ---------- */
    caso('Reporte de consumo: suma entregas, separa devoluciones y omite lo anulado', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 3 }, { codigo: '078', cantidad: 2 }]);
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 5 }], { rut_trabajador: r.luis });
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '078', cantidad: 1 }]);
      const m = e.api('admin', 'mov.listar', { rut: r.luis }).filas[0];
      e.api('admin', 'mov.anular', { id: m.id, motivo: 'error' });
      const f = e.api('admin', 'reporte.consumo', { agrupar: 'trabajador' }).filas;
      igual(f.map(function (x) { return [x.clave, x.entregado, x.devuelto, x.valor]; }), [[r.ana, 5, 1, 3 * 12521 + 2 * 20000]]);
      igual(e.api('admin', 'reporte.consumo', { agrupar: 'cargo' }).filas[0].nombre, 'LINIERA');
      igual(e.api('admin', 'reporte.consumo', { agrupar: 'mes', bodega_id: 'CHILLAN' }).filas, []);
      lanza('VALIDACION', function () { e.api('admin', 'reporte.consumo', { agrupar: 'otra' }); });
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'reporte.consumo', {}); });
    });
    caso('Reporte de costo: solo EPP, ropa y calzado, menos lo devuelto', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 2 }, { codigo: '078', cantidad: 1 }, { codigo: '300', cantidad: 4 }, { codigo: '200', n_serie: 'GT-1' }]);
      let x = e.api('consulta', 'reporte.costoTrabajador').filas[0];
      igual([x.ropa, x.epp, x.total, x.sin_valor], [25042, 90000, 115042, 4]);
      e.acta('coelemu', 'DEVOLUCION', [{ codigo: '200', n_serie: 'GT-1' }]);
      x = e.api('consulta', 'reporte.costoTrabajador').filas[0];
      igual([x.epp, x.total], [0, 25042]);
    });
    caso('Reporte de rotación: salidas sobre stock promedio', function (e) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 10 }]);
      const x = e.api('admin', 'reporte.rotacion').filas.find(function (p) { return p.codigo === '001'; });
      igual([x.salidas, x.stock, x.veces, x.dias_sin_salida], [10, 10, 0.7, 0]); // 10 / ((20 + 10) / 2)
    });
    caso('Matriz de tallas: por prenda y por trabajador', function (e, r) {
      e.api('admin', 'productos.guardar', { codigo: '2', descripcion: 'Camisa azul L', tipo: 'ROPA', talla: 'L', familia: 'CAMISA' });
      e.api('admin', 'productos.guardar', { editar: true, codigo: '1', familia: 'CAMISA' });
      e.api('admin', 'mov.inicial', { bodega_id: 'COELEMU', lineas: [{ codigo: '002', cantidad: 5 }] });
      e.acta('coelemu', 'ENTREGA', [{ codigo: '002', cantidad: 1 }, { codigo: '001', cantidad: 2 }, { codigo: '300', cantidad: 1 }]);
      const m = e.api('admin', 'reporte.matrizTallas');
      igual([m.tallas, m.filas.map(function (f) { return [f.prenda, f.tallas, f.total]; })], [['M', 'L'], [['CAMISA', { L: 1, M: 2 }, 3]]]);
      igual(e.api('admin', 'reporte.matrizTallas', { por: 'trabajador' }).filas[0].rut, r.ana);
    });
    caso('Alertas: mínimos, devoluciones y certificaciones según el perfil', function (e, r) {
      e.acta('coelemu', 'ENTREGA', [{ codigo: '001', cantidad: 17 }]);
      Db.descartar();
      e.acta('admin', 'ENTREGA', [{ codigo: '078', cantidad: 1 }], { rut_trabajador: r.luis });
      Db.descartar();
      const c = buscarCargo_(r.luis, '078', '');
      c.fecha_devolucion = sumarDias_(hoyIso(), -3);
      Db.actualizar('Cargos', c);
      Db.confirmar();
      const a = e.api('admin', 'alertas.listar');
      igual(a.minimos.map(function (x) { return [x.codigo, x.cantidad, x.faltan]; }), [['001', 3, 2]]);
      igual(a.devoluciones.map(function (x) { return [x.rut, x.dias]; }), [[r.luis, 3]]);
      igual(a.certificaciones.map(function (x) { return [x.n_serie, x.plazo]; }), [['GT-2', 'VENCIDA'], ['GT-1', '60 DÍAS']]);
      const s = e.api('supervisor', 'alertas.listar'); // Luis no es de su equipo
      igual([s.minimos.length, s.devoluciones.length], [0, 0]);
    });

    /* ---------- Migración ---------- */
    const planilla = function (r) {
      const serie = function (iso) { return Date.parse(iso + 'T00:00:00Z') / 86400000 + 25569; };
      const mov = function (cod, q, f, tipo, trab, mas) { return Object.assign(['1', cod, q, '-', '-', '-', 'N/A', f, tipo, '', '', 'ROSA', trab, '', ''], mas || {}); };
      return {
        'Base de Datos': [['g', 'RUT', 'COD', 'PATERNO', 'MATERNO', 'NOMBRE', 'CARGO', 'SUCURSAL'],
          ['', '18000001-' + dvRut('18000001'), 1, 'GONZÁLEZ', 'PINO', 'MARIO ANDRÉS', 'MAESTRO DE PODA, TALA', 'COELEMU - X'], ['', '18000002-' + dvRut('18000002'), 2, 'ROJAS', 'VERA', 'ELSA', 'MAESTRO DE PODA TALA', 'AA2 - FINIQUITO '],
          ['', '18000003-' + dvRut('18000003'), 3, 'TAPIA', 'LARA', 'HUGO', 'MAESTRO DE PODA, TALA', 'CGE'], ['', '', 4, 'SIN', 'RUT', 'PEDRO', '', 'CGE'], ['', r.ana, 5, 'ARAYA', '', 'ANA', '', '']],
        STOCK: [['Cod', 'Glosa  / Descripción', 'Tipo', 'Unidad', 'STOCK'],
          ['901', 'MARTILLO', 'HERRAMIENTAS', 'UN', 4], ['902', 'CAMISA ROJA, TALLA  L', 'ROPA', 'UN', 9], ['903', 'GUANTES DE CABRETILLA', 'EPP', 'UN', 8], [78, 'ALICATE', 'HERRAMIENTAS', 'UN', 3]],
        'ENTRADAS Y SALIDA': [['ID', 'Cod', 'Cantidad', 'Descripción', 'Unidad', 'Stock', 'N° ENTREGA', 'Fecha Transacción', 'TIPO', 'DELEGACIÓN', 'Valor', 'Persona Responsable', 'TRABAJADOR', 'N° OC / Guia / Factura', 'Comentarios'],
          mov('901', 10, serie('2026-01-05'), 'INICIAL', '', { 10: 5000 }), mov('901', -2, serie('2026-01-10'), 'ENTREGA ', 'Mario Gonzales'), mov('901', -1, serie('2026-01-11'), 'ENTREGA', 'ELSA ROJAS'),
          mov('901', 1, serie('2026-02-01'), 'DEVOLUCION', 'MARIO GONZALEZ'), mov('901', -3, serie('2026-02-02'), 'ENVIO', '', { 14: 'BODEGA CHILLAN PEDRO' }), mov('901', -1, serie('2026-02-03'), 'ENVIO', 'JEFE ENTREGA A HUGO TAPIA'),
          mov('901', -2, serie('2026-02-04'), 'ENTREGA', 'MARIO GONZALEZ - HUGO TAPIA'), mov('901', -1, serie('2205-02-05'), 'ENTREGA', 'HUGO TAPIA'), mov('901', -1, serie('2026-02-06'), 'ENTREGA', ''),
          mov('901', 2, serie('2026-02-06'), 'ENTREGA', 'HUGO TAPIA', { 14: 'INVENTARIO' }), mov('903', -1, serie('2026-02-06'), 'ENTREGA', 'PEDRO SIN'), mov('999', -1, serie('2026-02-06'), 'ENTREGA', 'HUGO TAPIA'),
          mov('903', -1, serie('2026-02-07'), 'ENTREGA', 'HUGO TAPIA'), mov('903', -1, serie('2026-02-08'), 'ENTREGA', 'KARLA NADIE'), mov('903', -2, serie('2026-02-09'), 'ENTREGA', 'KARLA NADIE'), ['', '', '', '-', '-', '-']],
        'Entrega EPP': [['nombre trabajador', 'Rut', 'Codigo', 'Cargo', 'Estado', 'Fecha de Entrega ', 'Detalle EPP', 'Cantidad', 'Personal que Entrega', 'Observaciones'],
          ['HUGO TAPIA LARA', '', '', '', 'Entregado', serie('2025-06-01'), 'GUANTE CABRETILLA', 1, 'X', ''], ['HUGO TAPIA LARA', '', '', '', 'Entregado', serie('2026-02-07'), 'GUANTES DE CABRETILLA', 1, 'X', ''],
          ['HUGO TAPIA LARA', '', '', '', 'Entregado', serie('2025-06-02'), 'COSA RARA', 1, 'X', ''], ['HUGO TAPIA LARA', '', '', '', 'Entregado', serie('2025-06-02'), 'COSA RARA', '18MTS', 'X', '']],
        'Entrega ROPA': [['NOMBRE TRABAJADOR', 'Rut', 'Codigo', 'Cargo', 'Estado', 'Cantidad Entrega Camisa', 'Talla Camisa', 'Fecha de Entrega Camisa', 'Entrega Zapatos', 'Talla de Zapatos', 'Fecha de Entrega Zapatos'],
          ['HUGO TAPIA LARA', '', '', '', 'Entregado', 2, ' Talla L', serie('2025-05-01'), 1, 'Talla 42', '26/06/0225'], ['HUGO TAPIA LARA', '', '', '', 'Entregado', 1, ' Talla M', serie('2025-04-01'), 'NO', '', ''],
          ['HUGO TAPIA LARA', '', '', '', 'Entregado', '', '', '', 'SI', '43', serie('2025-04-01')], ['HUGO TAPIA LARA', '', '', '', 'Entregado', '', '', '', 'NO', '43', serie('2025-04-02')]]
      };
    };
    const datosMig = function (r) { return { hojas: planilla(r), bodega_id: 'COELEMU', fecha_planilla: '2026-02-20', equivalencias: { 'ROPA|CAMISA': 'CAMISA ROJA' } }; };
    const migrar = function (e, r) {
      const d = datosMig(r), res = {};
      ['trabajadores', 'productos', 'movimientos', 'epp', 'ropa'].forEach(function (k) { res[k] = e.api('admin', 'migracion.ejecutar', Object.assign({ etapa: k }, d)); });
      return res;
    };
    const cuenta = function (x) { return [x.leidas, x.migradas, x.revision, x.omitidas]; };
    caso('Migración: el análisis da los mismos números y no escribe nada', function (e, r) {
      const antes = [e.api('admin', 'mov.listar').total, e.api('admin', 'trabajadores.listar').total], a = e.api('admin', 'migracion.analizar', datosMig(r));
      igual([e.api('admin', 'mov.listar').total, e.api('admin', 'trabajadores.listar').total, e.api('admin', 'migracion.revision').total], antes.concat(0));
      const b = migrar(e, r);
      ['trabajadores', 'productos', 'movimientos', 'epp', 'ropa'].forEach(function (k) { igual(cuenta(a.etapas[k]), cuenta(b[k]), k); });
      igual([cuenta(b.trabajadores), cuenta(b.productos), cuenta(b.movimientos), cuenta(b.epp), cuenta(b.ropa)], [[5, 3, 1, 1], [4, 3, 0, 1], [15, 7, 8, 0], [4, 2, 2, 0], [5, 3, 2, 0]]);
      lanza('YA_MIGRADA', function () { e.api('admin', 'migracion.ejecutar', Object.assign({ etapa: 'epp' }, datosMig(r))); });
      lanza('SIN_PERMISO', function () { e.api('coelemu', 'migracion.reporte'); });
    });
    caso('Migración: el historial no mueve stock y solo deja a cargo lo que corresponde', function (e, r) {
      migrar(e, r);
      const mario = '18000001-' + dvRut('18000001'), elsa = '18000002-' + dvRut('18000002'), hugo = '18000003-' + dvRut('18000003');
      igual([e.stock('901'), e.stock('078')], [0, 10]);
      igual([e.cargo('901', mario), e.cargo('901', elsa), e.cargo('901', hugo), e.cargo('903', hugo)], [1, 0, 1, 0]);
      const t = e.api('admin', 'trabajadores.obtener', { rut: elsa }), h = e.api('admin', 'trabajadores.obtener', { rut: hugo });
      igual([t.estado, t.cargo, h.talla_camisa], ['NO VIGENTE', 'MAESTRO DE PODA, TALA', 'L']);
      const p = e.api('admin', 'productos.obtener', { codigo: '902' });
      igual([p.talla, p.familia], ['L', 'CAMISA ROJA']);
      igual(e.api('admin', 'productos.obtener', { codigo: '901' }).valor_unitario, 5000);
      const m = e.api('admin', 'mov.listar', { tipo: 'TRASPASO' }).filas[0];
      igual([m.bodega_destino, m.cantidad, m.delta_stock, m.origen, m.ref_origen], ['CHILLAN', 3, 0, 'MIGRACION', 'ENTRADAS Y SALIDA!6']);
      igual(e.api('admin', 'cargos.historial', { rut: hugo }).filas.filter(function (x) { return x.codigo_producto === '902'; })[0].cantidad, 2);
      lanza('NO_ANULABLE', function () { e.api('admin', 'mov.anular', { id: e.api('admin', 'mov.listar', { tipo: 'ENTREGA' }).filas[0].id, motivo: 'x' }); });
      e.api('admin', 'mov.inicial', { bodega_id: 'COELEMU', lineas: [{ codigo: '901', cantidad: 6 }] }); // el INICIAL histórico no estorba
      igual(e.stock('901'), 6);
    });
    caso('Migración: revisión con motivo, corrección, reparto y descarte', function (e, r) {
      migrar(e, r);
      const lista = function (f) { return e.api('admin', 'migracion.revision', Object.assign({ por_pagina: 1000 }, f)).filas; };
      const de = function (fila) { return lista({ hoja: 'ENTRADAS Y SALIDA' }).find(function (x) { return x.fila_origen === fila; }); };
      igual([8, 9, 10, 11, 12, 13, 15].map(function (n) { return de(n).sugerencia.codigo; }), ['VARIAS_PERSONAS', 'FECHA', 'SIN_TRABAJADOR', 'SIGNO', 'TRABAJADOR_SIN_RUT', 'PRODUCTO', 'NO_ENCONTRADO']);
      igual([de(9).sugerencia.valores.fecha, de(11).sugerencia.valores.tipo, de(15).iguales, de(8).sugerencia.opciones.length], ['2026-02-05', 'INICIAL', 2, 2]);
      const mario = '18000001-' + dvRut('18000001'), hugo = '18000003-' + dvRut('18000003');
      const corregir = function (n, valores, mas) { return e.api('admin', 'migracion.corregir', Object.assign({ id: de(n).id, valores: valores }, mas)); };
      lanza('SIGUE_PENDIENTE', function () { corregir(8, { reparto: [{ rut: mario, cantidad: 1 }] }); });
      corregir(8, { reparto: [{ rut: mario, cantidad: 1 }, { rut: hugo, cantidad: 1 }] });
      igual([e.cargo('901', mario), e.cargo('901', hugo)], [2, 2]);
      corregir(9, { fecha: '2026-02-05' });
      igual(corregir(15, { rut: r.ana }, { iguales: true }).migradas, 2);
      lanza('VALIDACION', function () { corregir(10, null, { descartar: true }); });
      corregir(10, null, { descartar: true, motivo: 'No se sabe' });
      corregir(11, { tipo: 'INICIAL' });
      const base = lista({ hoja: 'Base de Datos' })[0];
      e.api('admin', 'migracion.corregir', { id: base.id, valores: { rut: '18000009-' + dvRut('18000009') } });
      igual(e.api('admin', 'migracion.corregir', { reintentar: true }).migradas, 1); // se destraba la entrega de Pedro
      igual(lista({ estado: 'DESCARTADA' }).length, 1);
      igual(lista({ hoja: 'Entrega EPP' }).map(function (x) { return x.sugerencia.codigo; }), ['REPETIDA', 'CANTIDAD']);
    });
    caso('Migración: la cuadratura explica cada unidad y el saldo se puede tomar de STOCK', function (e, r) {
      migrar(e, r);
      const c = e.api('admin', 'migracion.reporte').cuadratura.filas.find(function (x) { return x.codigo === '901'; });
      // 10 - 2 - 1 + 1 - 3 - 1 = 4; en revisión: -2 - 1 - 1 + 2 = -2; la planilla dice 4
      igual([c.stock_planilla, c.migrado, c.en_revision, c.diferencia], [4, 4, -2, 2]);
      const s = e.api('admin', 'migracion.ejecutar', Object.assign({ etapa: 'saldo' }, datosMig(r)));
      igual([cuenta(s), e.stock('901'), e.stock('078')], [[4, 3, 0, 1], 4, 10]); // el 078 ya tenía saldo inicial
    });

    /* ---------- Integridad ---------- */
    caso('Cuadratura: detecta y corrige un saldo editado a mano', function (e) {
      Db.descartar();
      const s = buscarSaldo_('COELEMU', '078');
      s.cantidad = 999;
      Db.actualizar('Saldos', s);
      Db.confirmar();
      igual(e.api('admin', 'saldos.verificar').detalle, [{ hoja: 'Saldos', clave: 'COELEMU|078', guardado: 999, libro: 10 }]);
      igual(e.api('admin', 'saldos.reconstruir').corregidos, 1);
      igual(e.stock('078'), 10);
    });
    caso('Corte a mitad de escritura: la siguiente operación lo revierte', function (e) {
      const total = e.api('admin', 'mov.listar').total;
      for (let n = 1; n <= 6; n++) {
        e.almacen.escrituras = 0;
        e.almacen.fallarEn = n;
        let fallo = false;
        try { e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }, { codigo: '200', n_serie: 'GT-1' }]); } catch (x) { fallo = /simulada/.test(x.message); }
        e.almacen.fallarEn = 0;
        if (!fallo) throw new Error('la escritura ' + n + ' no falló como se esperaba');
        // Cualquier otra escritura dispara la recuperación
        e.api('admin', 'config.guardar', { valores: { sesion_horas: '24' } });
        igual([e.api('admin', 'mov.listar').total, e.stock('078'), e.cargo('078'), e.api('admin', 'series.obtener', { n_serie: 'GT-1' }).estado],
          [total, 10, 0, 'DISPONIBLE'], 'corte en la escritura ' + n);
      }
      e.acta('coelemu', 'ENTREGA', [{ codigo: '078', cantidad: 2 }]);
      const ids = e.api('admin', 'mov.listar', { por_pagina: 1000 }).filas.map(function (m) { return m.id; });
      igual(ids.length, ids.filter(function (x, i) { return ids.indexOf(x) === i; }).length, 'ids repetidos');
    });
    caso('Operaciones al azar: el stock siempre cuadra con el libro', function (e, r) {
      let semilla = 42;
      const azar = function (n) { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor(semilla / 2147483648 * n); };
      const hechas = {};
      for (let i = 0; i < 150; i++) {
        const cod = ['001', '078', '300'][azar(3)], q = 1 + azar(6), rut = azar(2) ? r.ana : r.luis;
        const op = azar(7);
        try {
          if (op <= 1) e.acta('admin', 'ENTREGA', [{ codigo: cod, cantidad: q }, { codigo: '200', n_serie: 'GT-1' }].slice(0, 1 + azar(2)), { rut_trabajador: rut });
          else if (op === 2) e.acta('admin', 'DEVOLUCION', [{ codigo: cod, cantidad: q, estado_item: azar(3) ? 'USADO' : 'PARA BAJA' }], { rut_trabajador: rut });
          else if (op === 3) e.acta('admin', 'COMPRA', [{ codigo: cod, cantidad: q }], { rut_trabajador: undefined });
          else if (op === 4) e.api('admin', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN', transportista: 'P', lineas: [{ codigo: cod, cantidad: q }] });
          else if (op === 5) {
            const p = e.api('admin', 'traspaso.pendientes')[0];
            if (p) e.api('admin', 'traspaso.recibir', { n_acta: p.n_acta, lineas: [{ linea: 1, cantidad: 1 }] });
          } else {
            const l = e.api('admin', 'mov.listar', { por_pagina: 1000 }).filas;
            e.api('admin', 'mov.anular', { id: l[azar(l.length)].id, motivo: 'azar' });
          }
          hechas[op] = (hechas[op] || 0) + 1;
        } catch (x) { if (!x.codigo) throw x; }
        const negativos = e.api('admin', 'stock.listar', { semaforo: 'NEGATIVO' }).total;
        if (negativos) throw new Error('stock negativo en el paso ' + i);
      }
      igual(Object.keys(hechas).length >= 6, true, 'variedad de operaciones');
    });
  } finally {
    Archivos = archivosReales;
    Db.usar(almacenReal);
  }
  const ok = casos.filter(function (c) { return c.ok; }).length;
  return { ok: ok, fallas: casos.length - ok, casos: casos };
}

/** Mide las operaciones con n movimientos, en memoria. Sirve para detectar cálculos lentos. */
function medirCarga_(n) {
  const archivosReales = Archivos;
  const almacenReal = Db.usar(null);
  Archivos = { guardar: function () { return 'https://drive.prueba/d/x/view'; }, leer: function () { return []; } };
  try {
    const e = entornoPrueba_();
    const admin = e.usuarios.admin;
    const ruts = [];
    conLock_(5000, function () {
      for (let i = 0; i < 180; i++) {
        const c = 18000000 + i;
        ruts.push(crearTrabajador_({ rut: c + '-' + dvRut(String(c)), nombre: 'Trabajador ' + i, apellido_paterno: 'Prueba' }).rut);
      }
      for (let i = 0; i < 400; i++) productoGuardar_(admin, { codigo: String(1000 + i), descripcion: 'Producto ' + i, tipo: i % 2 ? 'HERRAMIENTAS' : 'ROPA', valor_unitario: 1000 + i });
      for (let i = 0; i < n; i++) {
        registrarMovimiento_({
          sesion: admin, tipo: i < 400 ? MOV.COMPRA : MOV.ENTREGA, producto: productoPorCodigo_(String(1000 + i % 400)), cantidad: i < 400 ? 1000 : 1,
          origen: i < 400 ? '' : 'COELEMU', destino: i < 400 ? 'COELEMU' : '', rut: i < 400 ? '' : ruts[Math.floor(i / 5) % 180],
          // Casi todo es de meses anteriores: el 5 % final es de hoy
          fecha: new Date(Date.now() - (i < n * 0.95 ? 40 + (n - i) / 30 : 0) * 86400000), n_acta: i < 400 ? null : Math.floor(i / 5)
        });
      }
      const lineas = [1, 2, 3, 4, 5].map(function (l) { return { linea: l, codigo: '1000', descripcion: 'Producto de prueba', talla: '', unidad: 'UN', n_serie: '', cantidad: 1 }; });
      for (let i = 80; i < n / 5; i++) {
        Db.insertar('Actas', { n_acta: i, tipo: ACTA.ENTREGA, fecha: new Date(), rut_trabajador: ruts[i % 180], bodega_id: 'COELEMU', usuario: admin.email, id_cliente: 'carga-' + i, estado: ESTADO_ACTA.VIGENTE, datos_json: { lineas: lineas } });
      }
    }, false);
    for (let i = 0; i < 5; i++) {
      e.api('admin', 'traspaso.despachar', { id_cliente: e.id(), bodega_origen: 'COELEMU', bodega_destino: 'CHILLAN', transportista: 'P', lineas: [{ codigo: '1000', cantidad: 1 }] });
    }
    const medir = function (accion, data) {
      e.almacen.lecturas = e.almacen.celdas = 0;
      const t = Date.now();
      const r = e.api('admin', accion, data);
      return { accion: accion, ms: Date.now() - t, total: r.total, lecturas: e.almacen.lecturas, celdas: e.almacen.celdas };
    };
    return [
      medir('stock.listar'), medir('cargos.trabajador', { rut: ruts[7] }), medir('cargos.historial', { rut: ruts[7] }), medir('cargos.resumen'), medir('mov.listar'), medir('mov.listar', { orden: 'trabajador' }),
      medir('dashboard.resumen'), medir('sync.maestros'), medir('sync.saldos', { bodega_id: 'COELEMU' }), medir('traspaso.pendientes'), medir('acta.obtener', { n_acta: 100 }), medir('saldos.verificar'), medir('alertas.listar'),
      medir('reporte.consumo', { agrupar: 'trabajador' }), medir('reporte.costoTrabajador'), medir('reporte.rotacion'), medir('reporte.matrizTallas', { por: 'trabajador' }),
      medir('acta.registrar', { id_cliente: e.id(), tipo: 'ENTREGA', bodega_id: 'COELEMU', rut_trabajador: ruts[3], firma: FIRMA_PRUEBA,
        lineas: [1, 2, 3, 4, 5].map(function (i) { return { codigo: String(1000 + i), cantidad: 1 }; }) })
    ];
  } finally {
    Archivos = archivosReales;
    Db.usar(almacenReal);
  }
}
