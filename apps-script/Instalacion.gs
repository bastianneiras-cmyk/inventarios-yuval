/**
 * Instalacion.gs — Datos de la instalación y tareas que se ejecutan desde el editor de Apps Script.
 *
 * El proyecto puede estar dentro del Google Sheet (Extensiones › Apps Script, con menú Inventarios)
 * o aparte, en script.google.com. Aparte no hay menú: se elige la función arriba, junto a
 * "Ejecutar", y el resultado aparece en el "Registro de ejecución".
 *
 * Orden: paso1Configurar, paso2CrearAdministrador, ejecutarPruebas, paso3RevisarInstalacion.
 */
const INSTALACION = {
  // Parte de la dirección del Sheet entre /d/ y /edit. Si el proyecto está dentro del Sheet, puede ir vacío.
  ID_PLANILLA: '',
  // Primer administrador: la cuenta de Google con que va a ingresar.
  CORREO_ADMIN: '',
  NOMBRE_ADMIN: ''
};

/** Crea o actualiza las hojas, la carpeta de Drive y la clave de las sesiones. Se puede repetir. */
function paso1Configurar() { configurar(); }

/** Autoriza al primer administrador (CORREO_ADMIN y NOMBRE_ADMIN, arriba). */
function paso2CrearAdministrador() { crearAdministrador(); }

/** Dice qué falta. No cambia nada. */
function paso3RevisarInstalacion() { menuRevisarInstalacion(); }

/** Compara los saldos con el libro de movimientos. No cambia nada. */
function verificarSaldos() { menuVerificarSaldos(); }

/** Mide las consultas principales con los datos reales. No cambia nada. */
function medirRendimiento() { menuMedirRendimiento(); }
