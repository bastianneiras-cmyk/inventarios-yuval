/** ingreso.js — Botón "Iniciar sesión con Google" (o lista de usuarios de prueba en el simulador). */
import { CONFIG } from '../config.js';
import { SIMULADOR, ingresar } from './api.js';
import { h } from './dom.js';

let google = null;

function cargarGoogle() {
  google = google || new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => ok(window.google);
    s.onerror = () => { google = null; mal(new Error('No se pudo cargar el inicio de sesión de Google. Revisa tu conexión.')); };
    document.head.append(s);
  });
  return google;
}

/** Dibuja el ingreso dentro de zona. alEntrar se llama con la sesión lista. */
export async function mostrarIngreso(zona, alEntrar) {
  const aviso = h('p', { class: 'aviso-error', role: 'alert', hidden: true });
  const error = (e) => { aviso.textContent = e.message; aviso.hidden = false; };
  const entrar = async (credencial) => {
    aviso.hidden = true;
    zona.classList.add('ocupado');
    try {
      alEntrar(await ingresar(credencial));
    } catch (e) {
      error(e);
    } finally {
      zona.classList.remove('ocupado');
    }
  };

  if (SIMULADOR) {
    const { USUARIOS_PRUEBA } = await import('../../dev/gas-local.js');
    zona.replaceChildren(h('p', { class: 'nota' }, 'Simulador local: elige un usuario de prueba.'),
      ...USUARIOS_PRUEBA.map((u) => h('button', { type: 'button', class: 'boton', onclick: () => entrar('local:' + u.email) }, `${u.nombre} (${u.rol})`)), aviso);
    return;
  }

  const boton = h('div', { class: 'boton-google' });
  zona.replaceChildren(boton, aviso);
  try {
    if (!CONFIG.GOOGLE_CLIENT_ID) throw new Error('Falta GOOGLE_CLIENT_ID en shared/config.js.');
    const g = await cargarGoogle();
    g.accounts.id.initialize({ client_id: CONFIG.GOOGLE_CLIENT_ID, callback: (r) => entrar(r.credential) });
    g.accounts.id.renderButton(boton, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'es-419', width: 280 });
  } catch (e) {
    error(e);
  }
}
