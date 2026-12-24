# Inventarios Yuval SpA: diseño previo

Versión 1.5, 21-12-2026. **Confirmado.** Las fases 1 a 5 están construidas; los ajustes que surgieron al programar están en las secciones 8 a 12.

Contiene lo que pide el prompt antes de programar: (1) estructura del repositorio, (2) esquema de hojas y (3) endpoints. Se agregan los ajustes propuestos al prompt, lo que se encontró en la planilla actual y las decisiones que faltan.

---

## 1. Estructura del repositorio

Sigue el patrón de tu app de Rendiciones: backend en Apps Script, simulador local y publicación en GitHub Pages sin necesidad de instalar git ni node.

```
APP INVENTARIOS/
├── index.html                  Detecta el dispositivo y envía a /web/ o /m/
├── README.md                   Despliegue paso a paso
├── .gitignore                  Excluye referencia/ y datos personales
│
├── apps-script/                BACKEND (se copia al editor de Apps Script)
│   ├── appsscript.json         Manifiesto (America/Santiago, Web App)
│   ├── Main.gs                 doPost/doGet, rutas, permisos, LockService
│   ├── Esquema.gs              Hojas, columnas, tipos, estados y roles
│   ├── Db.gs                   Lectura y escritura de hojas por lotes
│   ├── Utils.gs                RUT, fechas, CLP, texto seguro
│   ├── Auth.gs                 Login Google, sesiones, roles y bodegas
│   ├── Maestros.gs             Trabajadores, productos, series, bodegas, usuarios
│   ├── Movimientos.gs          Único lugar que escribe en el libro y en los saldos
│   ├── Actas.gs                Actas, correlativo, PDF en Drive, verificación
│   ├── Traspasos.gs            Despacho, tránsito y recepción
│   ├── Consultas.gs            Dashboard, stock, cargos, trazabilidad
│   ├── Reportes.gs             Reportes (Fase 4)
│   ├── Alertas.gs              Mínimos, vencimientos, certificaciones (Fase 4)
│   ├── Migracion.gs            Importa la planilla actual (Fase 4)
│   ├── Setup.gs                Menú del Sheet: crear hojas, primer ADMIN
│   └── Tests.gs                Pruebas de reglas de negocio
│
├── shared/                     COMÚN A LAS DOS APPS
│   ├── config.js               URL del backend e ID de cliente Google
│   ├── js/                     api, auth, cache (IndexedDB), formato (RUT, CLP,
│   │                           fechas), qr-leer, qr-generar, pdf-acta
│   ├── css/base.css            Colores y tipografía de Yuval
│   ├── img/                    Logo
│   └── lib/                    Librerías guardadas en el repo (sin CDN)
│
├── web/                        ESCRITORIO: menú lateral y tablas densas
│   ├── index.html, app.js, css/web.css
│   ├── verificar.html          Destino del QR impreso en las actas
│   └── modulos/                dashboard, stock, movimientos, actas, cargos,
│                               supervisor, trazabilidad, finiquito, maestros,
│                               etiquetas, reportes, migracion, configuracion
│
├── m/                          MÓVIL: PWA instalable
│   ├── index.html, app.js, css/movil.css
│   ├── manifest.json, sw.js, iconos/
│   ├── cola.js                 Cola sin conexión y sincronización
│   └── pantallas/              inicio, entregar, devolver, traspasar, recibir,
│                               compra, consulta, escaner, firma, pendientes
│
├── dev/                        NO SE PUBLICA
│   ├── servidor.py             Servidor local (solo Python)
│   └── gas-local.js            Ejecuta el mismo backend en el navegador
│
├── docs/                       Este diseño y manuales de uso
└── referencia/                 Planilla actual (nunca se sube a GitHub)
```

**Librerías (todas gratuitas):** jsPDF + autotable (PDF), ZXing (leer y generar QR y Code128, leer EAN-13). Excel y ZIP usan código propio.

**PDF: se genera en el cliente con jsPDF.** Convertir un Google Docs por cada entrega es más lento y gasta cuota de Apps Script. Además, con jsPDF el mismo archivo `pdf-acta.js` sirve al móvil, a la web y al formulario en blanco. El PDF se sube a Drive una sola vez y el backend rechaza reemplazarlo.

---

## 2. Esquema de hojas

Convenciones: RUT guardado como `12345678-9`. Códigos guardados como **texto** (`"078"`). `🔑` = clave. `➕` = columna u hoja que el prompt no pedía.

### 2.1 Maestros

**Trabajadores**
`rut` 🔑 · `nombre` · `apellido_paterno` · `apellido_materno` · `cargo` · `supervisor_rut` · `sucursal` · `bodega_id` · `estado` (VIGENTE / NO VIGENTE / LICENCIA) · `fecha_ingreso` · `fecha_salida` · `talla_camisa` · `talla_polera` · `talla_pantalon` · `talla_calzado` · `talla_geologo` · `talla_polar` · `qr_id` (aleatorio, no es el RUT) · ➕`email` · ➕`creado_en` · ➕`actualizado_en`

**Productos**
`codigo` 🔑 · `descripcion` · `tipo` · `unidad` · `talla` · `controla_serie` · `requiere_devolucion` · `vida_util_dias` · `stock_minimo` · `valor_unitario` · `codigo_barra` · `qr_id` · `activo` · ➕`familia` (agrupa tallas, ej. "Camisa mezclilla azul") · ➕`actualizado_en`

> Cada talla tiene su propio código, igual que hoy en la planilla (001 = talla S, 002 = talla M). `familia` permite elegir la prenda y luego la talla.

**Series**
`n_serie` 🔑 · `codigo_producto` · `estado` (DISPONIBLE / A CARGO / EN CERTIFICACIÓN / ➕EN TRÁNSITO / BAJA) · `fecha_vencimiento_certificacion` · `n_certificado` · `qr_id` · ➕`bodega_id` · ➕`rut_trabajador` (quién la tiene hoy) · ➕`actualizado_en`

**Bodegas**
`id` 🔑 (`COELEMU`) · `nombre` · `responsable` · `activa` · `qr_id`

**Usuarios**
`email` 🔑 · `nombre` · `rol` · `bodegas_permitidas` · ➕`rut` (vincula al SUPERVISOR con su equipo) · ➕`activo` · ➕`version_sesion` (permite cerrar sesiones de un celular perdido) · ➕`ultimo_acceso`

### 2.2 Transaccionales

**Movimientos** (el único libro)

| Columna | Detalle |
|---|---|
| `id` 🔑 | Correlativo del servidor |
| `fecha_hora` | Hora del servidor |
| `tipo` | INICIAL, COMPRA, ENTREGA, DEVOLUCION, TRASPASO, CONSUMO, BAJA, AJUSTE |
| `codigo_producto`, `n_serie` | |
| `cantidad` | Siempre positiva; es lo que digita el usuario |
| ➕`bodega_id` | Bodega cuyo stock cambia |
| ➕`delta_stock` | Efecto en esa bodega (+/−), lo calcula el servidor |
| ➕`delta_cargo` | Efecto en el cargo del trabajador (+/−), lo calcula el servidor |
| ➕`delta_transito` | Efecto en lo que viaja hacia `bodega_destino` (+/−), lo calcula el servidor |
| `bodega_origen`, `bodega_destino` | |
| `rut_trabajador` | |
| `n_acta`, ➕`linea` | |
| `valor_unitario` | Valor al momento del movimiento |
| `doc_respaldo`, `comentario`, `usuario` | |
| ➕`estado_item` | NUEVO / USADO / PARA BAJA |
| ➕`fecha_devolucion` | Devolución comprometida |
| ➕`fecha_dispositivo` | Hora real de una entrega hecha sin conexión |
| ➕`fecha_manual` | SÍ cuando un ADMIN registró con fecha pasada |
| ➕`origen` | APP / MIGRACION |
| `anulado`, `id_movimiento_anula` | |

**Actas**
`n_acta` 🔑 · `tipo` · `fecha` · `rut_trabajador` · `bodega` · `usuario` · `firma_url` · `foto_url` · `pdf_url` · ➕`id_cliente` (evita duplicados si se reenvía) · ➕`estado` (VIGENTE / ANULADA) · ➕`bodega_destino` · ➕`transportista` · ➕`n_guia` · ➕`estado_traspaso` (EN TRÁNSITO / PARCIAL / RECIBIDO) · ➕`n_formulario_papel` (ej. `0-2030`) · ➕`datos_json` (copia congelada de los datos impresos) · ➕`pdf_sha256` · ➕`token_verificacion` · ➕`ids_recepcion` (evita contar dos veces una recepción reenviada)

**Saldos** (por bodega)
`bodega_id` 🔑 + `codigo_producto` 🔑 · `cantidad` · ➕`en_transito` · ➕`actualizado_en`

### 2.3 Hojas adicionales propuestas ➕

| Hoja | Columnas | Por qué hace falta |
|---|---|---|
| **Cargos** | `rut_trabajador`, `codigo_producto`, `n_serie`, `cantidad`, `fecha_ultima_entrega`, `fecha_devolucion`, `valor_unitario` | Es el "Saldos" de los trabajadores. Evita recorrer el libro en cada consulta |
| **Certificaciones** | `id`, `n_serie`, `fecha_envio`, `laboratorio`, `fecha_retorno`, `resultado`, `n_certificado`, `fecha_vencimiento`, `usuario` | Historial de certificaciones de cada equipo |
| **Etiquetas** | `id`, `fecha_hora`, `usuario`, `tipo`, `id_item`, `cantidad`, `formato`, `es_reimpresion` | Registro de reimpresiones que pide el prompt |
| **Auditoria** | `fecha_hora`, `usuario`, `accion`, `entidad`, `id_entidad`, `detalle` | Bitácora que pide el prompt |
| **Config** | `clave`, `valor` | Razón social, RUT, texto de declaración, correlativos, duración de sesión |
| **Revision migracion** | `hoja_origen`, `fila_origen`, `motivo`, `datos_originales`, `sugerencia`, `correccion`, `estado`, `id`, `usuario`, `actualizado_en` | Filas para corregir a mano |
| **Cuadratura migracion** | `codigo`, `descripcion`, `stock_planilla` | Stock de la planilla, para compararlo con lo migrado |

### 2.4 Cómo calcula el efecto el servidor

| Tipo | `delta_stock` | `delta_cargo` |
|---|---|---|
| INICIAL, COMPRA | + destino | |
| ENTREGA | − origen | + |
| CONSUMO | − origen | |
| DEVOLUCIÓN | + destino | − |
| TRASPASO, despacho | − origen (queda en tránsito) | |
| TRASPASO, recepción | + destino (sale de tránsito) | |
| BAJA desde bodega | − origen | |
| BAJA desde trabajador | | − |
| AJUSTE (ADMIN, con comentario) | + o − | |
| Anulación | Inverso del original | Inverso del original |

- **Stock de una bodega** = suma de `delta_stock`. **Cargo de un trabajador** = suma de `delta_cargo`. Una función de verificación compara ambos con Saldos y Cargos.
- **ENTREGA o CONSUMO se decide solo**, según `requiere_devolucion` del producto.
- **Devolución "para baja":** sale del cargo del trabajador y no vuelve al stock disponible.

---

## 3. Endpoints de la API

`POST` a la URL `/exec`, con `Content-Type: text/plain` (evita el bloqueo CORS de Apps Script):

```json
{ "action": "acta.registrar", "token": "…", "data": { } }
```

Respuesta: `{ "ok": true, "data": … }` o `{ "ok": false, "error": { "codigo": "STOCK_INSUFICIENTE", "mensaje": "…" } }`

Roles: **A** = ADMIN, **B** = BODEGUERO (solo sus bodegas), **S** = SUPERVISOR (solo su equipo), **C** = CONSULTA.

| Acción | Qué hace | Roles |
|---|---|---|
| **Sesión** | | |
| `GET /exec` | Estado del servicio | Público |
| `auth.google` | Valida la cuenta Google y entrega una sesión | Público |
| `auth.yo`, `auth.salir` | Usuario actual; cerrar sesión | Todos |
| **Sincronización** | | |
| `sync.maestros` | Maestros cambiados desde una fecha, para la caché | A B S C |
| `sync.saldos` | Stock de la bodega activa | A B |
| **Maestros** | | |
| `trabajadores.listar`, `trabajadores.obtener` | | A B S C |
| `trabajadores.guardar` | Crear o editar | A |
| `trabajadores.cambiarEstado` | Bloquea NO VIGENTE si tiene cargos | A |
| `productos.listar`, `productos.obtener` | | A B S C |
| `productos.guardar` | | A |
| `series.listar`, `series.obtener` | | A B S C |
| `series.guardar` | | A B |
| `series.enviarCertificacion`, `series.recibirCertificacion` | | A B |
| `bodegas.listar` | | A B S C |
| `bodegas.guardar` | | A |
| `usuarios.listar`, `usuarios.guardar`, `usuarios.cerrarSesiones` | | A |
| `maestros.importar` | Carga masiva; primero muestra una vista previa | A |
| **Movimientos y actas** | | |
| `acta.registrar` | Compra, entrega, devolución o baja: todas las líneas o ninguna | A B |
| `acta.adjuntarPdf` | Guarda el PDF definitivo, una sola vez | A B |
| `acta.obtener`, `acta.listar`, `acta.pdf` | Ficha, búsqueda y descarga | A B S C |
| `acta.enviarCorreo` | Envía el PDF | A B |
| `acta.verificar` | Valida el QR del acta, sin mostrar datos personales | Público |
| `traspaso.despachar`, `traspaso.recibir`, `traspaso.pendientes` | Permite recepción parcial | A B |
| `traspaso.resolverFaltante` | Lo que no llegó: vuelve al origen o se da de baja | A |
| `mov.listar` | Libro con filtros y paginación | A B S C |
| `mov.anular`, `acta.anular` | Contramovimiento con motivo | A; B solo los suyos del día |
| `mov.ajustar`, `mov.inicial` | Comentario obligatorio | A |
| **Consultas** | | |
| `dashboard.resumen` | | A B S C |
| `stock.listar`, `stock.producto` | Por bodega y consolidado | A B S C |
| `cargos.trabajador`, `cargos.historial` | Kardex | A B S C |
| `cargos.supervisor` | Consolidado del equipo | A S |
| `cargos.resumen` | Trabajadores con lo que tienen a cargo | A B S C |
| `cargos.enviarCorreo` | Envía el PDF de cargos al trabajador | A B |
| `cargos.lote` | Datos de varios trabajadores para el ZIP | A |
| `traza.producto`, `traza.serie` | | A B S C |
| `qr.resolver` | Interpreta `P:`, `S:`, `B:`, `T:` o un código de fábrica | A B S C |
| `etiquetas.registrar` | Deja registro de la impresión | A B |
| **Finiquito** | | |
| `finiquito.preparar`, `finiquito.cerrar` | Lista de cargos; cierre con acta y NO VIGENTE | A |
| **Reportes y alertas (Fase 4)** | | |
| `reporte.consumo`, `reporte.costoTrabajador`, `reporte.rotacion`, `reporte.matrizTallas` | | A C |
| `alertas.listar` | Mínimos, devoluciones y certificaciones | A B S C |
| **Administración** | | |
| `config.leer`, `config.guardar`, `auditoria.listar` | | A |
| `saldos.verificar`, `saldos.reconstruir` | Cuadratura contra el libro | A |
| `migracion.analizar`, `migracion.ejecutar`, `migracion.revision`, `migracion.corregir`, `migracion.reporte` | `analizar` no escribe nada | A |

El trabajo sin conexión no necesita endpoints propios: la cola reenvía `acta.registrar` con el mismo `id_cliente`, y el servidor no lo registra dos veces.

---

## 4. Ajustes propuestos al prompt

1. **Login.** `Session.getActiveUser()` no sirve desde GitHub Pages. Se usa el botón oficial "Iniciar sesión con Google": el backend valida la credencial y solo deja entrar a los correos de la hoja Usuarios. Es gratis, pero hay que crear un ID de cliente en Google Cloud.
2. **Signo de la cantidad.** Una sola columna con signo no alcanza, porque una entrega resta en bodega y suma al trabajador. Por eso hay dos columnas calculadas.
3. **Actas sin conexión.** El correlativo lo entrega el servidor, así que sin señal no existe todavía. El acta queda como "Pendiente de sincronizar" y el PDF definitivo sale al recuperar la conexión.
4. **Repositorio público.** GitHub Pages gratis exige que el código sea público. Nunca se subirán la planilla, nombres ni RUT.
5. **iPhone.** Safari no permite vibrar desde una web: ahí la lectura avisa con sonido y color. La linterna depende del modelo.
6. **QR del acta.** Lleva un enlace con un código aleatorio. La página pública solo indica número, tipo, fecha y si está vigente o anulada.

---

## 5. Lo que se encontró en la planilla actual

Archivo analizado: `Bodega_Registros Ropa - EPP - COELEMU.xlsx`, guardado el 26-06-2026. Se trabajó sobre una copia; el original no se modificó.

| Hoja | Contenido |
|---|---|
| Base de Datos | 246 filas de trabajadores |
| STOCK | 405 productos; 89 con stock cero y ninguno negativo |
| ENTRADAS Y SALIDA | 2.279 movimientos reales |
| Entrega EPP | 1.466 entregas con producto |
| Entrega ROPA | 554 filas, 190 trabajadores |

**Puntos que afectan la migración:**

1. **El signo no se puede corregir automáticamente.** Hay 9 filas de ENTREGA o ENVÍO en positivo. Si solo se invierte el signo, 6 productos quedan con stock negativo (022, 023, 078, 358, 359 y 360).
   - 4 dicen "INVENTARIO": parecen ingresos con el tipo mal puesto.
   - 1 es una devolución escrita como entrega (producto 212).
   - 4 parecen salidas con el signo errado, pero 2 de ellas dejarían stock negativo. Se propone llevar las 9 a revisión.
2. **No existe el tipo COMPRA.** Las 608 filas INICIAL cubren solo 400 productos y tienen fechas muy distintas. Varias son compras con número de documento y 34 son devoluciones.
3. **La columna DELEGACIÓN casi no se usa.** De 487 envíos, solo 27 la tienen. El destino suele estar en TRABAJADOR o Comentarios.
4. **Unas 309 filas irían a revisión** (14 %), sobre todo por trabajador o destino sin identificar. Es una estimación con un cruce simple de nombres.
5. **20 trabajadores no tienen RUT**, 14 de ellos en Luz Linares. Sin RUT no se pueden crear.
6. **2 RUT están repetidos:** una fila duplicada y un trabajador en dos sucursales.
7. **326 de los 405 productos no tienen valor.** El stock valorizado saldrá incompleto hasta cargarlos.
8. **Las descripciones de Entrega EPP son texto libre:** 497 variantes, y solo 289 de 1.466 filas coinciden con un producto de STOCK. Se necesita una tabla de equivalencias.
9. **No hay datos de supervisor ni fecha de ingreso.** Hacen falta para "Cargos por supervisor".
10. **Solo está el stock de Coelemu.** No hay saldos de Chillán, San Vicente ni Linares.

**Propuesta de saldo inicial:** tomar el stock de un conteo físico en cada bodega como INICIAL, e importar todo lo anterior como historial que **no mueve el stock**. Si el historial también sumara, el inventario quedaría contado dos veces.

Para eso, los movimientos migrados llevan `origen = MIGRACION` y `delta_stock = 0`.

---

## 6. Decisiones pendientes

| # | Decisión | Propuesta |
|---|---|---|
| 1 | ¿Los usuarios tienen correo de empresa en Google Workspace o Gmail personal? | Funciona con ambos, con lista de correos autorizados |
| 2 | ¿El saldo inicial sale de un conteo físico o de la hoja STOCK? | Conteo físico, al menos en Coelemu |
| 3 | ¿Las entregas antiguas quedan "a cargo" del trabajador? | Sí, solo de productos que se devuelven y de trabajadores vigentes. El resto, solo historial |
| 4 | ¿Qué productos exigen devolución? | HERRAMIENTAS, EQUIPO y EPP certificado: sí. ROPA, CALZADO y EPP desechable: no |
| 5 | ¿Qué valor se usa para valorizar? | Último precio de compra |

**Solo se necesita para la Fase 4:** planilla al día (la analizada tiene casi 6 meses), nómina con RUT, supervisor y fecha de ingreso, y conteo por bodega.

**Para las actas (Fase 2):** RUT de la empresa, razón social exacta y texto de declaración.

**Colores tomados del logo Yuval Inventarios (24-12-2026):** rojo `#C8102E`, carbón `#2A2E33`, gris acero `#8A949C`, amarillo `#FEC215`, fondo `#F2F4F5`. Logos e íconos se generan con `dev/marca/generar_logos.py`.

---

## 7. Qué incluye la Fase 1

Hojas, API de maestros y movimientos, reglas, saldos, cargos, anulación, permisos, simulador local y pruebas automáticas. Podrás probarla en tu computador sin tocar Google y, después, desplegarla con el README.

Los endpoints marcados como Fase 4 y los de migración se construyen en su fase.

---

## 8. Ajustes hechos al construir la Fase 1

- **Tránsito en el libro.** Lo que viaja entre bodegas tiene su propia columna, `delta_transito`. Así también cuadra con el libro.
- **Serie "EN TRÁNSITO".** Evita entregar un equipo que va en camino.
- **Ropa devuelta.** Como la ropa no queda a cargo, su devolución suma al stock sin exigir un cargo previo.
- **Productos con serie.** Siempre quedan a cargo, aunque el tipo sea EPP.
- **Saldo inicial.** Solo se admite uno por producto y bodega. La planilla tenía 608 filas INICIAL para 400 productos.
- **Formulario en papel.** Reemplaza la firma en pantalla solo si trae el N° y la foto del documento firmado.
- **Anulación por el bodeguero.** Solo lo que registró él mismo, el mismo día. Lo demás lo anula el administrador.
- **Certificación rechazada.** Da de baja la serie automáticamente.

---

## 9. Ajustes hechos al construir la Fase 2

- **Una librería menos.** ZXing también genera QR y Code128, así que no hacen falta qrcode ni bwip-js.
- **Todo pasa por la cola.** Una entrega se guarda en el teléfono antes de enviarse, aunque haya señal. Un corte a mitad del envío no la pierde ni la duplica.
- **Recepción de traspasos.** Reenviarla ya no suma dos veces.
- **Conflictos.** Si el servidor rechaza algo hecho sin señal, queda en Pendientes con el motivo. Al corregir una entrega se pide otra firma, porque cambió lo que se firma.
- **Un solo PDF.** El que se comparte y el que queda en Drive son el mismo archivo. La página de verificación permite comprobarlo.
- **Al cerrar sesión** se borran del teléfono trabajadores, stock y cargos. Lo pendiente de enviar se conserva.
- **Barras angostas.** La aplicación avisa si un código de barras queda demasiado fino para una térmica de 203 dpi.

---

## 10. Ajustes hechos al construir la Fase 3

- **Dos librerías menos.** Leer y crear Excel, CSV y ZIP se resuelve en `web/excel.js`, sin SheetJS ni JSZip.
- **Endpoints nuevos.** `cargos.resumen` (A B S C) lista a los trabajadores con lo que tienen a cargo. `cargos.enviarCorreo` (A B) envía el PDF de cargos al correo registrado del trabajador.
- **Orden y búsqueda en el servidor.** El libro se ordena por cualquier columna y las actas se buscan por texto. Así funciona igual con miles de filas.
- **Importación masiva.** Muestra los errores con el número de fila del archivo. Se guardan solo las filas correctas, con confirmación. El saldo inicial se carga de la misma forma, por bodega.
- **Finiquito.** Con ítems sin resolver solo cierra el administrador y debe indicar el motivo.
- **Traspaso con faltante.** Se resuelve desde la ficha del acta: vuelve al origen o se da de baja.
- **PDF pendiente.** Los perfiles Supervisor y Consulta no pueden crear el PDF de un acta. Si aún no existe, la ficha pide que la abra la bodega.
- **Pistola lectora.** Funciona en toda la aplicación. En Finiquito marca el ítem como devuelto.

---

## 11. Ajustes hechos al construir la Fase 4

- **La planilla se lee en el navegador.** No hace falta convertirla a Google Sheets ni compartirla. El servidor recibe las hojas y las interpreta.
- **Por etapas.** Trabajadores, productos, movimientos, EPP y ropa se guardan por separado, cada una completa o nada. Una etapa hecha no se repite.
- **Columna nueva.** `ref_origen`, al final de Movimientos, dice de qué hoja y fila vino cada registro.
- **Nombres escritos a mano.** Se aceptan solos si suenan igual o tienen un error de tipeo que no coincide con otra persona de la nómina. Si hay duda, van a revisión con sugerencias.
- **Productos históricos.** La ropa y el EPP antiguos sin código usan productos inactivos que empiezan con `H-`. Conservan el texto original y no aparecen al registrar.
- **Ropa con SI o NO.** Geólogo, polar, casaca, zapatos y traje de agua no traen cantidad: SI vale una unidad.
- **Filas INICIAL.** Con número de documento se guardan como COMPRA; si dicen devolución, como DEVOLUCIÓN.
- **Posibles repetidas.** Desde diciembre de 2025 algunas entregas están en dos hojas. Van a revisión para no contarlas dos veces.
- **Correcciones agrupadas.** Al indicar quién es una persona, se corrigen todas las filas con el mismo nombre escrito.

**Ensayo con la planilla del 26-06-2026** (en el simulador, sin guardar los datos):

| Hoja | Filas leídas | Migradas | A revisión | Omitidas |
|---|---|---|---|---|
| Base de Datos | 246 | 224 | 21 | 1 |
| STOCK | 405 | 404 | 1 | 0 |
| ENTRADAS Y SALIDA | 2.279 | 2.003 | 276 | 0 |
| Entrega EPP | 1.471 | 1.195 | 276 | 0 |
| Entrega ROPA (por prenda) | 1.228 | 1.127 | 101 | 0 |

- Los 405 productos cuadran con la hoja STOCK, contando lo que está en revisión.
- Al dar un RUT a las 20 personas que no lo tienen y resolver un nombre repetido, los pendientes bajan de 675 a 337.

---

## 12. Ajustes hechos al construir la Fase 5

- **Menos lectura.** Las búsquedas leen una columna y después solo las filas que coinciden, en pocas lecturas. En Google eso pesa más que el cálculo.
- **Apertura inmediata.** La versión de escritorio abre con los datos guardados y se pone al día por detrás.
- **`id_op` en cada solicitud.** Si una escritura se reenvía con el mismo identificador, el servidor devuelve la respuesta anterior en vez de registrar otra vez. Lo recuerda 6 horas.
- **`stock_visto` en `mov.ajustar`.** Si el stock cambió, responde `STOCK_CAMBIO` con el valor actual.
- **Formularios.** Escape no cierra una ventana donde ya se escribió algo.
- **Menú del Sheet.** Se agregó "3. Revisar la instalación".

**Lectura con 10.000 movimientos y 2.000 actas** (celdas leídas en el simulador):

| Consulta | Antes | Ahora |
|---|---|---|
| Stock | 8.489 | 8.489 |
| Cargos de un trabajador | 39.148 | 39.148 |
| Dashboard | 201.739 | 59.334 |
| Traspasos pendientes | 90.631 en 11 lecturas | 12.176 en 4 lecturas |

Stock y cargos ya leían sus hojas de saldos, sin recorrer el libro. El tiempo real depende de Google y se mide con **Inventarios › Medir rendimiento**.
