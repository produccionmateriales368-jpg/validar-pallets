// Parte propia de la app instalada: acceso, cámara en vivo e instalación.
// Este archivo es público. Aquí no van claves, enlaces de la planta ni datos de pallets:
// llegan en el enlace que envía el supervisor y quedan solo en cada teléfono.
'use strict';
{
const $ = id => document.getElementById(id);
const GUARDADO = 'validar-pallets';
const FORMA = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/;

function leerEnlace(texto) {
  const p = new URLSearchParams(String(texto).trim().split('#')[1] || '');
  const e = p.get('e') || '', c = p.get('c') || '';
  return FORMA.test(e) && /^[\w-]{20,}$/.test(c) ? { e, c } : null;
}
function acceso() {
  try { return JSON.parse(localStorage.getItem(GUARDADO)); } catch { return null; }
}
function pedirEnlace(mensaje) {
  $('login').hidden = true; $('work').hidden = true; $('side').hidden = true;
  $('setup').hidden = false;
  $('setupErr').textContent = mensaje || ''; $('setupErr').hidden = !mensaje;
}

window.servidor = async (fn, args) => {
  const a = acceso();
  if (!a) { pedirEnlace(); throw new Error('Falta el enlace del supervisor.'); }
  let r;
  const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 45000);
  try {
    // Sin cabeceras propias: Google no responde a las consultas previas del navegador.
    const res = await fetch(a.e, { method: 'POST', body: JSON.stringify({ acceso: a.c, fn, args }), signal: corte.signal });
    r = await res.json();
  } catch { throw new Error('conexión: sin respuesta de Google'); }
  finally { clearTimeout(reloj); }
  if (r.error) {
    if (r.error.startsWith('ACCESO:')) pedirEnlace(r.error.slice(8));
    throw new Error(r.error);
  }
  return r.ok;
};

/* Acceso: el enlace del supervisor trae la dirección y el código después de "#", que el navegador no envía a GitHub. */
const nuevo = leerEnlace(location.hash);
if (location.hash) history.replaceState(null, '', location.pathname);
if (nuevo && !acceso()) localStorage.setItem(GUARDADO, JSON.stringify(nuevo));
else if (nuevo && JSON.stringify(nuevo) !== JSON.stringify(acceso())) {
  // No se cambia solo: alguien podría enviar un enlace falso para pedir las contraseñas.
  $('link').value = location.origin + location.pathname + '#' + new URLSearchParams(nuevo);
  pedirEnlace('Este enlace es distinto del que ya usa este teléfono. Acepta el cambio solo si te lo envió tu supervisor.');
}
if (!acceso()) pedirEnlace();
$('fSetup').addEventListener('submit', ev => {
  ev.preventDefault();
  const a = leerEnlace($('link').value);
  if (!a) { $('setupErr').textContent = 'Ese enlace no está completo. Cópialo otra vez, entero.'; $('setupErr').hidden = false; return; }
  localStorage.setItem(GUARDADO, JSON.stringify(a));
  $('link').value = '';
  location.reload();
});

/* El logo es opcional: si logo.png y marca.png no están en el repositorio, la página funciona igual. */
document.querySelectorAll('img').forEach(i => {
  const quitar = () => { i.style.display = 'none'; };
  i.addEventListener('error', quitar);
  if (i.complete && !i.naturalWidth) quitar();
});

/* Cámara en vivo */
let video = null, turno = 0;
function cerrarCamara() {
  turno++;
  if (video) video.getTracks().forEach(t => t.stop());
  video = null;
  if ($('live').open) $('live').close();
}
async function abrirCamara(campo) {
  window.lector.para(campo);
  const err = window.lector.error(), mio = ++turno;
  const fallo = m => { cerrarCamara(); err.textContent = m; err.hidden = false; };
  err.hidden = true;
  $('live').showModal();
  try {
    const flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (mio !== turno) { flujo.getTracks().forEach(t => t.stop()); return; }
    video = flujo;
  } catch (e) {
    if (mio !== turno) return;
    return fallo(e.name === 'NotAllowedError' ? 'El teléfono no dio permiso para la cámara. Actívalo en los ajustes del navegador o usa Tomar foto del código.'
      : 'No se pudo abrir la cámara. Usa Tomar foto del código.');
  }
  try {
    $('video').srcObject = video;
    await $('video').play();
    await window.lector.cargar();
  } catch {
    if (mio === turno) fallo('No se pudo cargar el lector. Revisa la señal o escribe el código.');
    return;
  }
  // Se acepta un código cuando sale igual dos veces seguidas, para evitar lecturas equivocadas.
  let antes = '';
  while (mio === turno) {
    const v = $('video');
    let codigo = '';
    try { if (v.videoWidth) codigo = await window.lector.leer(v, [1920]); } catch { }
    if (mio !== turno) return;
    if (codigo && codigo === antes) {
      navigator.vibrate?.(80);
      cerrarCamara();
      return window.lector.usar(codigo);
    }
    if (codigo) antes = codigo;
    await new Promise(r => setTimeout(r, 80));
  }
}
if (navigator.mediaDevices?.getUserMedia) {
  [['openLive', 'code'], ['newLive', 'newCode']].forEach(([boton, campo]) => {
    $(boton).hidden = false;
    $(boton).addEventListener('click', () => abrirCamara(campo));
  });
}
$('closeLive').addEventListener('click', cerrarCamara);
$('live').addEventListener('close', cerrarCamara);
document.addEventListener('visibilitychange', () => { if (document.hidden) cerrarCamara(); });

/* Instalación */
let instalar = null;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); instalar = ev; $('install').hidden = false; });
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', async () => {
  if (!instalar) return;
  instalar.prompt();
  await instalar.userChoice;
  instalar = null; $('install').hidden = true;
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
