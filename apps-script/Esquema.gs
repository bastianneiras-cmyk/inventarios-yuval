/**
 * Esquema.gs — Estructura de la base de datos (Google Sheets) y constantes de negocio.
 *
 * Cada hoja es una lista de columnas [nombre, tipo]. El ORDEN importa: es el orden de las
 * columnas en la hoja. Las columnas nuevas van SIEMPRE al final y después se vuelve a
 * ejecutar "Configurar" desde el menú Inventarios.
 *
 * Tipos de columna:
 *   txt   texto (formato @: Sheets no convierte RUT ni códigos con ceros a la izquierda)
 *   fecha fecha de negocio guardada como texto 'yyyy-MM-dd' (sin problemas de zona horaria)
 *   ts    marca de tiempo (fecha y hora real de Sheets)
 *   num   número
 *   clp   monto en pesos chilenos
 *   bool  verdadero / falso
 *   json  texto JSON
 */

const ESQUEMA = {
  /* ---------- Maestros ---------- */
  Trabajadores: [
    ['rut', 'txt'], ['nombre', 'txt'], ['apellido_paterno', 'txt'], ['apellido_materno', 'txt'],
    ['cargo', 'txt'], ['supervisor_rut', 'txt'], ['sucursal', 'txt'], ['bodega_id', 'txt'],
    ['estado', 'txt'], ['fecha_ingreso', 'fecha'], ['fecha_salida', 'fecha'],
    ['talla_camisa', 'txt'], ['talla_polera', 'txt'], ['talla_pantalon', 'txt'],
    ['talla_calzado', 'txt'], ['talla_geologo', 'txt'], ['talla_polar', 'txt'],
    ['qr_id', 'txt'], ['email', 'txt'], ['creado_en', 'ts'], ['actualizado_en', 'ts']
  ],

  Productos: [
    ['codigo', 'txt'], ['descripcion', 'txt'], ['tipo', 'txt'], ['unidad', 'txt'], ['talla', 'txt'],
    ['controla_serie', 'bool'], ['requiere_devolucion', 'bool'], ['vida_util_dias', 'num'],
    ['stock_minimo', 'num'], ['valor_unitario', 'clp'], ['codigo_barra', 'txt'], ['qr_id', 'txt'],
    ['activo', 'bool'], ['familia', 'txt'], ['creado_en', 'ts'], ['actualizado_en', 'ts']
  ],

  Series: [
    ['n_serie', 'txt'], ['codigo_producto', 'txt'], ['estado', 'txt'],
    ['fecha_vencimiento_certificacion', 'fecha'], ['n_certificado', 'txt'], ['qr_id', 'txt'],
    ['bodega_id', 'txt'], ['rut_trabajador', 'txt'], ['creado_en', 'ts'], ['actualizado_en', 'ts']
  ],

  Bodegas: [
    ['id', 'txt'], ['nombre', 'txt'], ['responsable', 'txt'], ['activa', 'bool'], ['qr_id', 'txt']
  ],

  Usuarios: [
    ['email', 'txt'], ['nombre', 'txt'], ['rol', 'txt'], ['bodegas_permitidas', 'txt'],
    ['rut', 'txt'], ['activo', 'bool'], ['version_sesion', 'num'], ['ultimo_acceso', 'ts'],
    ['creado_en', 'ts'], ['actualizado_en', 'ts']
  ],

  /* ---------- Transaccionales ---------- */

  // El único libro. Stock = suma de delta_stock por bodega_id. Cargos = suma de delta_cargo por
  // rut_trabajador. En tránsito = suma de delta_transito por bodega_destino.
  Movimientos: [
    ['id', 'num'], ['fecha_hora', 'ts'], ['tipo', 'txt'], ['codigo_producto', 'txt'], ['n_serie', 'txt'],
    ['cantidad', 'num'], ['bodega_id', 'txt'], ['delta_stock', 'num'], ['delta_cargo', 'num'], ['delta_transito', 'num'],
    ['bodega_origen', 'txt'], ['bodega_destino', 'txt'], ['rut_trabajador', 'txt'],
    ['n_acta', 'num'], ['linea', 'num'], ['valor_unitario', 'clp'], ['doc_respaldo', 'txt'],
    ['comentario', 'txt'], ['usuario', 'txt'], ['estado_item', 'txt'], ['fecha_devolucion', 'fecha'],
    ['fecha_dispositivo', 'ts'], ['fecha_manual', 'bool'], ['origen', 'txt'],
    ['anulado', 'bool'], ['id_movimiento_anula', 'num'],
    ['ref_origen', 'txt'] // historial migrado: hoja y fila de la planilla antigua
  ],

  Actas: [
    ['n_acta', 'num'], ['tipo', 'txt'], ['fecha', 'ts'], ['rut_trabajador', 'txt'], ['bodega_id', 'txt'],
    ['usuario', 'txt'], ['firma_url', 'txt'], ['foto_url', 'txt'], ['pdf_url', 'txt'],
    ['id_cliente', 'txt'], ['estado', 'txt'], ['bodega_destino', 'txt'], ['transportista', 'txt'],
    ['n_guia', 'txt'], ['estado_traspaso', 'txt'], ['n_formulario_papel', 'txt'],
    ['comentario', 'txt'], ['datos_json', 'json'], ['pdf_sha256', 'txt'], ['token_verificacion', 'txt'],
    ['ids_recepcion', 'txt'] // recepciones ya registradas, para no repetirlas si el móvil las reenvía
  ],

  Saldos: [
    ['bodega_id', 'txt'], ['codigo_producto', 'txt'], ['cantidad', 'num'], ['en_transito', 'num'],
    ['actualizado_en', 'ts']
  ],

  Cargos: [
    ['rut_trabajador', 'txt'], ['codigo_producto', 'txt'], ['n_serie', 'txt'], ['cantidad', 'num'],
    ['fecha_ultima_entrega', 'ts'], ['fecha_devolucion', 'fecha'], ['valor_unitario', 'clp'],
    ['actualizado_en', 'ts']
  ],

  Certificaciones: [
    ['id', 'txt'], ['n_serie', 'txt'], ['fecha_envio', 'fecha'], ['laboratorio', 'txt'],
    ['fecha_retorno', 'fecha'], ['resultado', 'txt'], ['n_certificado', 'txt'],
    ['fecha_vencimiento', 'fecha'], ['usuario', 'txt'], ['comentario', 'txt']
  ],

  Etiquetas: [
    ['id', 'txt'], ['fecha_hora', 'ts'], ['usuario', 'txt'], ['tipo', 'txt'], ['id_item', 'txt'],
    ['cantidad', 'num'], ['formato', 'txt'], ['es_reimpresion', 'bool']
  ],

  /* ---------- Migración desde la planilla antigua ---------- */
  'Revision migracion': [
    ['hoja_origen', 'txt'], ['fila_origen', 'num'], ['motivo', 'txt'], ['datos_originales', 'json'], ['sugerencia', 'json'],
    ['correccion', 'json'], ['estado', 'txt'], ['id', 'txt'], ['usuario', 'txt'], ['actualizado_en', 'ts']
  ],

  'Cuadratura migracion': [
    ['codigo', 'txt'], ['descripcion', 'txt'], ['stock_planilla', 'num']
  ],

  /* ---------- Sistema ---------- */
  Auditoria: [
    ['fecha_hora', 'ts'], ['usuario', 'txt'], ['accion', 'txt'], ['entidad', 'txt'],
    ['id_entidad', 'txt'], ['detalle', 'json']
  ],

  Config: [
    ['clave', 'txt'], ['valor', 'txt'], ['descripcion', 'txt']
  ]
};

/** Formato de número de Sheets para cada tipo de columna. */
const FORMATOS = {
  txt: '@', fecha: '@', json: '@',
  num: 'General', bool: 'General',
  clp: '"$"#,##0',
  ts: 'dd-mm-yyyy hh:mm:ss'
};

const ROLES = { ADMIN: 'ADMIN', BODEGUERO: 'BODEGUERO', SUPERVISOR: 'SUPERVISOR', CONSULTA: 'CONSULTA' };

const ESTADOS_TRABAJADOR = ['VIGENTE', 'NO VIGENTE', 'LICENCIA'];

const TIPOS_PRODUCTO = ['ROPA', 'EPP', 'CALZADO', 'HERRAMIENTAS', 'EQUIPO', 'REPUESTO', 'SEÑALIZACIÓN'];

const SERIE = {
  DISPONIBLE: 'DISPONIBLE',
  A_CARGO: 'A CARGO',
  CERTIFICACION: 'EN CERTIFICACIÓN',
  TRANSITO: 'EN TRÁNSITO',
  BAJA: 'BAJA'
};

const MOV = {
  INICIAL: 'INICIAL', COMPRA: 'COMPRA', ENTREGA: 'ENTREGA', DEVOLUCION: 'DEVOLUCIÓN',
  TRASPASO: 'TRASPASO', CONSUMO: 'CONSUMO', BAJA: 'BAJA', AJUSTE: 'AJUSTE'
};

const ACTA = {
  COMPRA: 'COMPRA', ENTREGA: 'ENTREGA', DEVOLUCION: 'DEVOLUCIÓN', BAJA: 'BAJA',
  TRASPASO: 'TRASPASO', FINIQUITO: 'FINIQUITO'
};

const ESTADO_ACTA = { VIGENTE: 'VIGENTE', ANULADA: 'ANULADA', PARCIAL: 'ANULADA EN PARTE' };

const TRASPASO = { TRANSITO: 'EN TRÁNSITO', PARCIAL: 'PARCIAL', RECIBIDO: 'RECIBIDO' };

const ESTADOS_ITEM = ['NUEVO', 'USADO', 'PARA BAJA'];

const MAX_LINEAS_ACTA = 60;
const MAX_CANTIDAD = 100000;

const DECLARACION_DEFECTO =
  'El trabajador declara recibir en buen estado y en forma gratuita los elementos detallados en esta acta, ' +
  'se compromete a usarlos y cuidarlos correctamente, y a devolverlos cuando corresponda.';

/** Valores iniciales de la hoja Config: [clave, valor, descripción, editable desde la web]. */
const CONFIG_DEFECTO = [
  ['razon_social', 'Inversiones Yuval SpA', 'Razón social que aparece en las actas.', true],
  ['nombre_empresa', 'Yuval SpA', 'Nombre visible de la empresa.', true],
  ['rut_empresa', '77282915-9', 'RUT de la empresa.', true],
  ['texto_declaracion', DECLARACION_DEFECTO, 'Declaración que firma el trabajador.', true],
  ['firma_obligatoria', 'SI', 'SI: la entrega y la devolución exigen firma en pantalla, o N° de formulario en papel con foto.', true],
  ['google_client_id', '', 'ID de cliente de Google para el inicio de sesión (README, paso 4).', false],
  ['sesion_horas', '168', 'Horas que dura la sesión antes de pedir otra vez la cuenta Google.', true],
  ['ultimo_n_acta', '0', 'Último N° de acta asignado. Lo administra el sistema.', false],
  ['ultimo_id_movimiento', '0', 'Último id de movimiento asignado. Lo administra el sistema.', false],
  ['version_esquema', '1', 'Versión del esquema de hojas.', false]
];

/** Bodegas iniciales. */
const BODEGAS_DEFECTO = ['Coelemu', 'Chillán', 'San Vicente', 'Linares'];
