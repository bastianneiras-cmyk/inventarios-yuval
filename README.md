# Inventarios Yuval SpA

Plataforma de inventarios con dos frontends (web de escritorio y móvil) sobre un backend en Google Apps Script y Google Sheets.

**Estado:** las cinco fases están construidas y probadas en el simulador. Falta probar con Google, con teléfonos reales y con etiquetas impresas: ver [Primera prueba real](#8-primera-prueba-real).

**Manuales para imprimir** (se abren con doble clic):
- [docs/Manual_bodeguero.html](docs/Manual_bodeguero.html)
- [docs/Manual_administrador.html](docs/Manual_administrador.html)

Diseño completo, hojas y endpoints: [docs/01_Diseno_previo.md](docs/01_Diseno_previo.md)

| Carpeta | Contenido |
|---|---|
| `apps-script/` | Backend, por módulos |
| `instalar/` | El mismo backend en un solo archivo, para pegarlo en Apps Script. No se publica |
| `m/` | Versión móvil. Se publica |
| `web/` | Versión de escritorio y verificación de actas. Se publica |
| `shared/` | Lo común a las dos: configuración, librerías y logo. Se publica |
| `index.html` | Envía al móvil o al escritorio según el dispositivo. Se publica |
| `dev/` | Banco de pruebas local. No se publica |
| `docs/` | Diseño y manuales |
| `referencia/` | Planilla original. **Nunca se sube a GitHub** (tiene datos personales) |

---

## Probar en el computador (sin Google)

Haz doble clic en **Abrir simulador.bat**. Se abre una ventana negra y el navegador. Deja la ventana abierta mientras pruebas: si la cierras, los enlaces dejan de funcionar.

Requiere Python 3. También puedes iniciarlo desde esta carpeta con:

```powershell
python dev/servidor.py
```

Abre <http://localhost:8090/dev/>. Ahí puedes:

1. **Ejecutar pruebas:** revisa todas las reglas de negocio.
2. **Probar operaciones:** elige un perfil y un ejemplo, cambia los datos y envía.
3. **Ver las hojas:** muestra cómo quedan los datos en el Google Sheet.

Usa el mismo código de `apps-script/`, con datos ficticios guardados en tu navegador.

### Recorrido sugerido para el móvil

Abre <http://localhost:8090/m/> y elige **Bodeguero Coelemu**. Para verlo como teléfono en Chrome: F12 y luego Ctrl+Shift+M.

1. **Entregar:** busca "liniero", agrega "casco" y "camisa", revisa, firma con el mouse y confirma. Descarga el PDF.
2. **Recibir o devolver › Devuelve un trabajador:** elige a la misma persona y marca lo que devuelve.
3. **Traspasar** hacia Chillán. Luego cierra sesión, entra como **Bodeguero Chillán** y confirma la llegada con menos unidades.
4. **Sin señal:** entra a **Pendientes** y toca **Simulador: cortar la señal**. Haz una entrega, vuelve a Pendientes y recupera la señal: se envía sola.
5. **Escanear:** en <http://localhost:8090/web/> imprime etiquetas de prueba y léelas con la cámara del computador.

### Recorrido sugerido para el escritorio

Abre <http://localhost:8090/web/> y elige **Administrador**. Los trabajadores de prueba empiezan sin nada a cargo: haz antes una entrega con el móvil, en el mismo navegador.

1. **Stock:** filtra por bodega, abre un producto y usa **Ajustar stock**. Exporta a Excel.
2. **Movimientos:** busca lo que hiciste con el móvil. Abre una fila para ver el detalle o anularla.
3. **Actas:** abre una y usa **Imprimir** o **Descargar PDF**. **Formulario en papel** imprime hojas en blanco o con los datos del trabajador.
4. **Cargos:** entra a una persona y descarga su PDF. En la lista, marca a varias y usa **Descargar ZIP**. El simulador no envía correos de verdad.
5. **Maestros › Productos › Importar:** descarga la planilla de ejemplo, complétala y súbela. Muestra los errores antes de guardar.
6. **Finiquito:** elige a alguien con cosas a cargo, marca lo que devuelve, firma y cierra.
7. **Alertas:** productos bajo el mínimo, devoluciones vencidas y certificaciones a 30, 60 y 90 días.
8. **Reportes:** consumo, costo por trabajador, rotación y ropa por talla. Cambia las fechas y exporta a Excel.
9. Cierra sesión y entra con los otros perfiles: cada uno ve solo lo que le corresponde.

Una pistola lectora conectada por USB funciona en cualquier pantalla, sin hacer clic en un campo.

---

## Instalar en Google

### 1. Crear el Google Sheet
Con la cuenta que será dueña del sistema, crea un Sheet en blanco, por ejemplo "Inventarios Yuval - BD". No lo compartas con los bodegueros: entran por la aplicación.

### 2. Copiar el código
El proyecto se crea aparte, en Apps Script, y se conecta al Sheet por su ID. Así funciona aunque haya varias cuentas abiertas en Chrome: Extensiones › Apps Script falla en ese caso.

1. Crea `instalar/instalacion.json` con el ID del Sheet (la parte de su dirección entre `/d/` y `/edit`) y el primer administrador:
   ```json
   { "ID_PLANILLA": "…", "CORREO_ADMIN": "nombre@yuval.cl", "NOMBRE_ADMIN": "Nombre Apellido" }
   ```
2. Ejecuta `python dev/unir_backend.py`. Genera `instalar/Codigo.gs`: todo el backend en un solo archivo, con esos datos al inicio.
3. Entra a <https://script.google.com/> con la cuenta dueña del Sheet y crea un **Nuevo proyecto**. Llámalo "Inventarios Yuval - backend".
4. En **Configuración del proyecto** (el engranaje), revisa que la zona horaria sea **Santiago de Chile**.
5. En el **Editor**, borra lo que trae `Código.gs`, pega el contenido de `instalar/Codigo.gs` y guarda.

`instalar/` no se sube a GitHub. Si cambias algún `.gs`, ejecuta otra vez `python dev/unir_backend.py` y vuelve a pegarlo.

### 3. Configurar
En el editor, elige cada función en la lista que está junto a **Ejecutar** y aprieta **Ejecutar**. El resultado aparece abajo, en el **Registro de ejecución**.

1. **paso1Configurar.** Crea las hojas y la carpeta de Drive. La primera vez Google pide autorizar: Sheets, Drive, enviar correos y conectarse a servicios externos. Como es tu propio código, avisa que Google no lo ha verificado: entra a **Configuración avanzada › Ir a Inventarios Yuval - backend**.
2. **paso2CrearAdministrador.** Autoriza el correo de `CORREO_ADMIN`.
3. **ejecutarPruebas.** Deben quedar todas OK. No tocan tus datos.
4. En la hoja `Config` del Sheet, revisa la razón social, el RUT y el texto de declaración.

Si el proyecto está dentro del Sheet (Extensiones › Apps Script), `ID_PLANILLA` puede ir vacío y aparece el menú **Inventarios** con las mismas tareas.

### 4. Crear el ID de cliente de Google
Se usa para el botón "Iniciar sesión con Google".

1. Entra a <https://console.cloud.google.com/> y crea un proyecto. La cuenta necesita la verificación en 2 pasos. No hace falta tarjeta: descarta la oferta de prueba gratuita.
2. En **Google Auth Platform**, configura la pantalla de consentimiento con **usuarios externos**. Solo se usa el correo y el nombre.
3. **Clientes › Crear cliente › Aplicación web.**
4. En "Orígenes autorizados de JavaScript" agrega la dirección de GitHub Pages, por ejemplo `https://<usuario>.github.io`. Va sin el nombre del repositorio y sin `/` al final.
5. Copia el ID en la hoja `Config`, en `google_client_id`, y también en `shared/config.js`, en `GOOGLE_CLIENT_ID`.
6. La app parte en modo **Prueba**: solo entran los correos de **Público › Usuarios de prueba** (hasta 100). Para que entre cualquier correo autorizado en la hoja `Usuarios`, publícala ("Publicar app"). Google lo permite cuando **Información de la marca** tiene la página principal y la política de privacidad, ambas publicadas en GitHub Pages, y el dominio `<usuario>.github.io` autorizado.

### 5. Publicar el backend
1. En Apps Script: **Implementar › Nueva implementación › Aplicación web**.
2. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier usuario**.
3. Copia la URL que termina en `/exec`. Al abrirla debe responder `{"ok":true,"app":"Inventarios Yuval SpA",...}`.
4. Ejecuta **paso3RevisarInstalacion**. Dice qué falta y cómo resolverlo.

"Cualquier usuario" permite llegar a la dirección, no a los datos: cada solicitud exige una sesión de un correo autorizado en la hoja `Usuarios`.

### 6. Publicar la aplicación en GitHub Pages
1. En `shared/config.js` pega la URL del paso 5 en `API_URL` y el ID del paso 4 en `GOOGLE_CLIENT_ID`. Ninguno es una clave.
2. Crea un repositorio en GitHub. Con una cuenta gratuita, GitHub Pages exige que sea público.
3. Sube **solo** `index.html`, `shared/`, `m/` y `web/`. **Nunca subas `referencia/`** y no hace falta subir `dev/`, `docs/`, `instalar/` ni `apps-script/`.
4. **Settings › Pages › Deploy from a branch › main › / (root).**
5. Abre `https://<usuario>.github.io/<repositorio>/` e ingresa con un correo registrado en la hoja `Usuarios`.

### 7. Instalar en los teléfonos
- **Android (Chrome):** abre la dirección, menú ⋮ › **Agregar a la pantalla principal**.
- **iPhone (Safari):** abre la dirección, **Compartir › Agregar a inicio**. Ingresa desde ese ícono: los datos de Safari y los de la aplicación instalada son distintos.
- Ábrela una vez con señal. Desde ahí también abre sin señal.
- La cámara pide permiso la primera vez que se escanea.

### 8. Primera prueba real
Hazla antes de migrar, con un trabajador y tres productos inventados. En el simulador ya funciona; esto comprueba lo que solo existe en Google y en el teléfono.

1. Entra desde un Android, un iPhone y Chrome de escritorio.
2. Imprime una hoja de etiquetas y léelas con los dos teléfonos.
3. Haz una entrega con firma y foto. Revisa que el PDF quede en la carpeta de Drive y que llegue por correo.
4. Pon el teléfono en modo avión, registra otra entrega y vuelve a conectarte. Debe enviarse sola.
5. Imprime un acta y lee su QR: debe abrir la página que la verifica.
6. Mide con cronómetro una entrega de 5 productos. La meta es menos de 1 minuto.
7. En Apps Script, ejecuta **medirRendimiento**. La meta es menos de 3 segundos.

Los movimientos no se eliminan. Para partir limpio, crea un Sheet nuevo, repite los pasos 1, 2, 3 y 5, copia el mismo ID de cliente en su hoja `Config` y cambia `API_URL` en `shared/config.js`.

### Al actualizar el código
1. Ejecuta `python dev/unir_backend.py`, pega `instalar/Codigo.gs` en Apps Script, guarda y ejecuta otra vez **1. Configurar hojas y carpetas**.
2. **Implementar › Gestionar implementaciones › Editar › Versión: Nueva versión.** Así se mantiene la misma URL.
3. Si cambió `m/`, `web/` o `shared/`, sube esos archivos a GitHub. Los teléfonos bajan la versión nueva al abrir con señal y la usan en la siguiente apertura. Si agregas un archivo al móvil, súmalo a la lista de `m/sw.js`.

### Problemas comunes

| Qué pasa | Causa y solución |
|---|---|
| Al abrir `/exec` pide iniciar sesión | El acceso no quedó en "Cualquier usuario". Edita la implementación |
| El botón de Google no aparece o dice `origin_mismatch` | La dirección no está en "Orígenes autorizados" (paso 4). Un cambio ahí puede demorar en aplicarse |
| "Falta configurar google_client_id" | Falta copiar el ID en la hoja `Config` |
| "El servidor no reconoce la acción" | Se actualizó la aplicación pero no el backend. Publica una versión nueva |
| Una cuenta no puede entrar | Agrégala en **Maestros › Usuarios** o revisa que esté activa |
| No salen correos | Google limita los envíos diarios de cada cuenta. Se restablecen al día siguiente |
| El teléfono sigue con la versión anterior | Ábrelo con señal, ciérralo por completo y ábrelo otra vez |

### Respaldo
- Google guarda el **historial de versiones** del Sheet: Archivo › Historial de versiones.
- Una vez al mes, usa **Archivo › Hacer una copia** y guárdala en otra carpeta. No publiques esa copia como aplicación.
- Después de restaurar una versión anterior, ejecuta **verificarSaldos** en Apps Script.

---

## Migrar la planilla antigua

En la versión de escritorio, como administrador: **Configuración › Migrar planilla**. Se hace una sola vez.

**Antes de empezar**
- Usa la versión más nueva de la planilla, con sus cinco hojas: Base de Datos, STOCK, ENTRADAS Y SALIDA, Entrega EPP y Entrega ROPA.
- Completa los RUT que falten en Base de Datos. Sin RUT, la persona y todo su historial quedan en revisión.
- Registra todas las bodegas en **Maestros**. Así los envíos a cada una se reconocen como traspasos.
- Ensaya primero en el simulador de tu computador. Con Google, hazlo antes en una copia del Sheet.

**Pasos**
1. Elige la bodega y la planilla. Aparece el resultado completo y todavía no se guarda nada.
2. En **Descripciones sin código**, indica a qué producto corresponde cada texto, empezando por los que tienen más filas. Lo que elijas queda guardado en ese navegador.
3. Aprieta **Migrar**. Si se corta, elige la misma planilla y sigue desde donde quedó.
4. Corrige o descarta las filas de **Por revisar**. Si falta una persona, créala en Maestros y usa **Revisar de nuevo**.
5. Carga el stock: cuenta cada bodega y usa **Stock › Cargar saldo inicial**. También puedes marcar "Usar la hoja STOCK como saldo inicial" antes de migrar.

**Qué hace con los datos**
- El historial queda para consulta y no cambia el stock.
- Quedan a cargo del trabajador solo las cosas que se devuelven, y solo si sigue vigente.
- **Cuadratura con STOCK** compara la hoja STOCK con sus movimientos, producto por producto.
- Una fila que no se entiende nunca se pierde: queda en la hoja `Revision migracion` con el motivo.

Para borrar del simulador los datos reales con que ensayaste, abre <http://localhost:8090/web/?reiniciar-local>. Vuelve a quedar con los datos ficticios.

---

## Etiquetas

En la versión de escritorio, **Etiquetas** imprime códigos de productos, series, bodegas y trabajadores.

- Imprime siempre a **tamaño real (100 %)**, sin "ajustar a la página".
- Prueba primero en papel común y compáralo con la hoja adhesiva a contraluz. Si no calza, corrige en **Ajustar medidas**: queda guardado en ese computador.
- Usa QR. El código de barras sirve para lectoras que no leen QR y necesita etiquetas más anchas.
- La credencial del trabajador lleva un código al azar, nunca el RUT.

## Reglas para quien administre el Sheet

- **No edites a mano** `Movimientos`, `Saldos`, `Cargos`, `Actas` ni `Series`. Usa ajustes o anulaciones.
- No cambies el orden ni el nombre de las columnas.
- Si sospechas de un saldo, ejecuta **verificarSaldos** en Apps Script.
- Para revisar la velocidad con tus datos, ejecuta **medirRendimiento**.

## Cómo protege los datos

- **Todo o nada:** una operación se valida completa antes de escribir.
- **Una a la vez:** toda escritura usa `LockService`, así no se repiten correlativos.
- **Cortes:** si Google falla a mitad de una escritura, la siguiente operación revierte lo incompleto.
- **Reenvíos:** si se pierde la respuesta, la operación se puede reenviar sin duplicarla. Las actas se reconocen siempre (`id_cliente`); lo demás, durante 6 horas (`id_op`).
- **Ajustes:** si el stock cambió mientras se escribía el conteo, el ajuste se rechaza y muestra el valor nuevo.
- **Sesiones:** si se pierde un celular, el administrador cierra las sesiones de ese usuario.

`SESION_SECRETO`, en las propiedades del script, firma las sesiones. No lo compartas.
