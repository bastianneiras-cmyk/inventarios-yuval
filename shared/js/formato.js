/** formato.js — RUT, CLP, fechas y textos. Mismas reglas que apps-script/Utils.gs. */

export function normalizarRut(rut) {
  const s = String(rut ?? '').toUpperCase().replace(/[^0-9K]/g, '');
  return s.length < 2 ? '' : s.slice(0, -1).replace(/^0+/, '') + '-' + s.slice(-1);
}

export function dvRut(cuerpo) {
  let suma = 0, mul = 2;
  for (const c of String(cuerpo).split('').reverse()) {
    suma += Number(c) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (suma % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

export function validarRut(rut) {
  const m = /^(\d{1,8})-([\dK])$/.exec(normalizarRut(rut));
  return !!m && dvRut(m[1]) === m[2];
}

export function formatoRut(rut) {
  const n = normalizarRut(rut);
  if (!n) return '';
  const [cuerpo, dv] = n.split('-');
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}

export function formatoClp(n) {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-' : '') + '$' + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatoNumero(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** 'yyyy-MM-dd' → 'dd-mm-aaaa'. */
export function formatoFecha(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

/** Marca de tiempo ISO → 'dd-mm-aaaa hh:mm' en hora de Chile. */
export function formatoFechaHora(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d)) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

export function hoyIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
}

export function normalizarCodigo(c) {
  const s = String(c ?? '').trim().toUpperCase();
  return /^\d{1,2}$/.test(s) ? s.padStart(3, '0') : s;
}

/** Para buscar sin importar mayúsculas ni tildes. */
export function paraBuscar(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function plural(n, uno, varios) {
  return `${formatoNumero(n)} ${n === 1 ? uno : varios}`;
}

/** Hace cuánto, en palabras cortas. */
export function haceCuanto(iso) {
  const min = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (!iso || isNaN(min)) return 'nunca';
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  return min < 1440 ? `hace ${Math.floor(min / 60)} h` : `hace ${Math.floor(min / 1440)} d`;
}
