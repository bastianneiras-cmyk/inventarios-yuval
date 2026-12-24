/**
 * lector.js — Lectura de códigos con la cámara y con pistolas lectoras.
 *
 * Usa el detector del navegador si existe (Chrome en Android, más rápido) y si no ZXing (iPhone).
 */
import { cargarLibreria } from './dom.js';
import { normalizarLectura } from './codigos.js';

const FORMATOS = ['qr_code', 'ean_13', 'ean_8', 'upc_a', 'code_128'];
const PAUSA_MISMO_CODIGO = 1800;

/* ---------- Aviso al leer ---------- */

let audio = null;

/** Se llama dentro de un toque del usuario: los navegadores no dejan sonar antes de eso. */
export function prepararSonido() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!audio && Audio) audio = new Audio();
  if (audio && audio.state === 'suspended') audio.resume();
}

export function avisarLectura(bien) {
  if (navigator.vibrate) navigator.vibrate(bien ? 60 : [80, 60, 80]);
  if (!audio || audio.state !== 'running') return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = 'square';
  o.frequency.value = bien ? 1400 : 240;
  g.gain.setValueAtTime(0.09, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + (bien ? 0.12 : 0.35));
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + (bien ? 0.12 : 0.35));
}

/* ---------- Decodificar una imagen ---------- */

let detector;

async function prepararDetector() {
  if (detector !== undefined) return;
  detector = null;
  if ('BarcodeDetector' in window) {
    const hay = await BarcodeDetector.getSupportedFormats().catch(() => []);
    const usar = FORMATOS.filter((f) => hay.includes(f));
    if (usar.includes('qr_code') && usar.includes('code_128')) detector = new BarcodeDetector({ formats: usar });
  }
  if (!detector) await cargarLibreria('zxing');
}

let zxing = null;

/** Texto del código presente en el canvas, o ''. */
export async function decodificar(canvas) {
  await prepararDetector();
  if (detector) {
    const r = await detector.detect(canvas).catch(() => []);
    return r.length ? r[0].rawValue : '';
  }
  if (!zxing) {
    const F = ZXing.BarcodeFormat;
    const ayudas = new Map([[ZXing.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.CODE_128]], [ZXing.DecodeHintType.TRY_HARDER, true]]);
    zxing = [[new ZXing.QRCodeReader(), new Map()], [new ZXing.MultiFormatOneDReader(ayudas), ayudas]];
  }
  if (!canvas.width || !canvas.height) return '';
  const imagen = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(canvas)));
  for (const [lectora, ayudas] of zxing) {
    try {
      return lectora.decode(imagen, ayudas).getText();
    } catch {
      // no hay un código de este tipo en el cuadro
    }
  }
  return '';
}

/* ---------- Cámara ---------- */

function mensajeCamara(e) {
  if (e.name === 'NotAllowedError') return 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador para este sitio.';
  if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'Este dispositivo no tiene una cámara disponible.';
  if (e.name === 'NotReadableError') return 'Otra aplicación está usando la cámara. Ciérrala e intenta de nuevo.';
  return 'No se pudo abrir la cámara. Escribe el código a mano.';
}

/** Abre la cámara trasera en el <video> y llama a alLeer(texto) con cada código nuevo. */
export async function abrirCamara(video, alLeer) {
  if (!navigator.mediaDevices) throw new Error('La cámara solo funciona con una dirección segura (https).');
  let flujo;
  try {
    flujo = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
  } catch (e) {
    throw new Error(mensajeCamara(e));
  }
  const pista = flujo.getVideoTracks()[0];
  let activo = true, ultimo = '', visto = 0;
  const cerrar = () => {
    activo = false;
    flujo.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  try {
    video.srcObject = flujo;
    await video.play();
    await prepararDetector();
  } catch (e) {
    cerrar();
    throw new Error(e.message || mensajeCamara(e));
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  (async () => {
    while (activo) {
      const an = video.videoWidth, al = video.videoHeight;
      if (an && !document.hidden) {
        // Solo la franja central: es lo que muestra la guía en pantalla y acelera la lectura
        const lado = Math.min(an, al) * 0.85, ancho = Math.min(an, lado * 1.3);
        canvas.width = Math.min(900, ancho);
        canvas.height = canvas.width * lado / ancho;
        ctx.drawImage(video, (an - ancho) / 2, (al - lado) / 2, ancho, lado, 0, 0, canvas.width, canvas.height);
        const texto = await decodificar(canvas);
        if (texto && activo) {
          const repetido = texto === ultimo && Date.now() - visto < PAUSA_MISMO_CODIGO;
          // Mientras el código siga a la vista no se vuelve a contar
          visto = Date.now();
          if (!repetido) {
            ultimo = texto;
            await alLeer(texto);
            visto = Date.now();
          }
        }
      }
      await new Promise((r) => setTimeout(r, 90));
    }
  })();

  const capacidades = pista.getCapabilities ? pista.getCapabilities() : {};
  return {
    cerrar,
    tieneLinterna: !!capacidades.torch,
    linterna: (encendida) => pista.applyConstraints({ advanced: [{ torch: encendida }] })
  };
}

/* ---------- Pistola lectora (USB o Bluetooth) ---------- */

const MS_ENTRE_TECLAS = 45;

/**
 * Una pistola escribe como un teclado, muy rápido, y termina con Enter. Se detecta por la velocidad,
 * así que funciona sin tocar antes ningún campo. Devuelve una función para dejar de escuchar.
 */
export function escucharPistola(alLeer) {
  let texto = '', ultima = 0;
  const tecla = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.timeStamp - ultima > MS_ENTRE_TECLAS) texto = '';
    ultima = e.timeStamp;
    if (e.key.length === 1) {
      texto += e.key;
      return;
    }
    if (e.key !== 'Enter' || texto.length < 3) return;
    e.preventDefault();
    e.stopPropagation();
    // Si había un campo con foco, se le quita lo que escribió la pistola
    const campo = document.activeElement;
    if (campo && typeof campo.value === 'string' && campo.value.endsWith(texto)) {
      campo.value = campo.value.slice(0, -texto.length);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const leido = normalizarLectura(texto);
    texto = '';
    alLeer(leido);
  };
  window.addEventListener('keydown', tecla, true);
  return () => window.removeEventListener('keydown', tecla, true);
}
