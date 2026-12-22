{
const $ = id => document.getElementById(id);
const VIEWS = ['scan', 'check', 'result'];
const FIELDS = [['TIPO_CAJA', 'Tipo de caja'], ['DESTINO', 'Destino'], ['MARCA', 'Marca'], ['CLIENTE', 'Cliente'],
  ['EXPORTADOR', 'Exportador'], ['VARIEDAD', 'Variedad'], ['CALIBRE', 'Calibre', 1], ['PESO_CAJA', 'Peso caja', 1],
  ['CAJAS', 'Cajas', 1], ['KILOS', 'Kilos del pallet'], ['CATEGORIA', 'Categoría'], ['ESTADO', 'Estado del pallet'], ['SITUACION', 'Situación']];
const DIFFS = [['TIPO_CAJA', 'Tipo de caja'], ['DESTINO', 'Destino'], ['MARCA', 'Marca'], ['EXPORTADOR', 'Exportador'], ['CLIENTE', 'Cliente'],
  ['VARIEDAD', 'Variedad'], ['CALIBRE', 'Calibre'], ['CAJAS', 'Cajas'], ['PESO_CAJA', 'Peso'], ['FUC', 'FUC'], ['DANO', 'Con daño'], ['OTRO', 'Otro']];
let session = null, current = null, requestId = null;

// En Google usa el servidor real; en la demostración usa window.demoServer.
const call = (fn, ...args) => new Promise((ok, fail) => {
  if (window.servidor) return window.servidor(fn, args).then(ok, fail);   // app instalada en el teléfono
  if (window.demoServer) return setTimeout(() => { try { ok(window.demoServer[fn](...args)); } catch (e) { fail(e); } }, 150);
  google.script.run.withSuccessHandler(ok).withFailureHandler(fail)[fn](...args);
});
const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
const setText = (id, t) => { $(id).textContent = t; $(id).hidden = !t; };

function show(view) {
  VIEWS.forEach(v => $(v).hidden = v !== view);
  const focus = { scan: 'code', result: 'next' }[view];
  if (focus) $(focus).focus();
  else if (view === 'check' && $('save').hidden) { $('back').focus({ preventScroll: true }); window.scrollTo(0, 0); }
  else window.scrollTo(0, 0);
}
function logout() {
  session = null;
  $('work').hidden = $('side').hidden = $('who').hidden = $('mark').hidden = true;
  $('login').hidden = false;
  $('user').focus();
}
function freshness(r) {
  setText('scanStale', r.aviso);
  setText('scanFresh', !r.aviso && r.excel ? 'Datos recibidos: ' + r.excel : '');
}
function next() {
  ['fScan', 'fCheck'].forEach(f => $(f).reset());
  document.querySelectorAll('.err').forEach(e => e.hidden = true);
  current = requestId = null;
  $('diffs').hidden = true;
  show('scan');
}
// Bloquea el botón mientras guarda y muestra el error sin borrar lo escrito.
function onSubmit(id, work) {
  $(id).addEventListener('submit', async ev => {
    ev.preventDefault();
    const btn = $(id).querySelector('button:not([type=button])'), err = $(id).querySelector('.err');
    if (btn.disabled) return;
    btn.disabled = true; err.hidden = true;
    try { await work(); }
    catch (e) {
      const msg = String(e.message || e).replace(/^(Error: )+/, '');
      if (msg.includes('SESION:')) {
        logout();
        const le = $('fLogin').querySelector('.err');
        le.textContent = 'Tu sesión terminó. Entra otra vez para continuar.'; le.hidden = false;
      } else {
        err.textContent = /NetworkError|HTTP|conexi/i.test(msg) ? 'Sin conexión: no se confirmó el registro. Revisa la señal y vuelve a intentar.' : msg;
        err.hidden = false;
      }
    } finally { btn.disabled = false; }
  });
}

onSubmit('fLogin', async () => {
  const r = await call('entrar', $('user').value, $('pass').value);
  session = r.sesion;
  $('pass').value = ''; $('pass').type = 'password'; $('see').checked = false;
  $('name').textContent = r.nombre;
  freshness(r);
  $('login').hidden = true;
  $('work').hidden = $('who').hidden = $('mark').hidden = false;
  $('side').hidden = !r.registrar;
  document.body.classList.toggle('solo', !r.registrar);
  if (!current) show('scan');   // si la sesión venció a medio llenar, conserva lo escrito
  refresh();
});

onSubmit('fScan', async () => {
  const r = await call('buscarPallet', session, $('code').value);
  current = r; requestId = newId();
  freshness(r);
  const when = r.excel ? ' Datos recibidos: ' + r.excel + '.' : '';
  const done = !!r.previa && r.previa.resultado === 'CONFORME';
  const [title, text] = {
    VALIDADO: done ? ['YA VALIDADO', `Por ${r.previa.operario}, el ${r.previa.fecha}.`] : [],
    FIGURA: ['LEÍDO', 'Este pallet figura en el sistema.' + when],
    LEIDO: ['LEÍDO', 'Este pallet figura en el sistema.' + when],
    NO_LEIDO: ['NO LEÍDO', 'El lector todavía no ha leído este pallet.' + when],
    ATRASADO: ['SIN CONFIRMAR', 'No figura, pero los datos no están al día. Todavía no se puede saber si ya fue leído.'],
    NO_ENCONTRADO: ['NO FIGURA', 'Revisa el código. Si está bien, puede ser un pallet recién leído: escanéalo otra vez en unos minutos.'
      + (r.dias ? ` También puede ser un pallet de hace más de ${r.dias} días: esos no están en la app.` : '') + when],
  }[done ? 'VALIDADO' : r.estado === 'NO_ENCONTRADO' && r.aviso ? 'ATRASADO' : r.estado];
  const read = r.estado === 'LEIDO' || r.estado === 'FIGURA' || done;
  $('cState').classList.toggle('ok', read);
  $('cState').classList.toggle('late', title === 'SIN CONFIRMAR');
  $('cTitle').textContent = title; $('cText').textContent = text;
  $('cPallet').textContent = r.pallet;
  $('cData').hidden = !r.datos;
  $('cData').replaceChildren(...FIELDS.filter(f => r.datos && r.datos[f[0]]).map(([key, name, big]) => {
    const d = document.createElement('div'), s = document.createElement('small');
    if (big) d.className = 'big';
    s.textContent = key === 'CAJAS' && r.lineas.length > 1 ? 'Cajas en total' : name;
    const shown = key === 'VARIEDAD' && r.datos.PRODUCTO ? r.datos.PRODUCTO + '/' + r.datos.VARIEDAD : r.datos[key];
    d.append(s, shown.replace(/\//g, '/\u200b'));   // permite partir la línea después de "/"
    return d;
  }));
  $('cLines').hidden = !r.lineas.length;
  $('cLines').querySelector('tbody').replaceChildren(...r.lineas.map(l => {
    const tr = document.createElement('tr');
    [l.FUC, l.CALIBRE, l.CAJAS, l.KILOS].forEach(v => tr.insertCell().textContent = v);
    return tr;
  }));
  setText('cStale', r.aviso);
  setText('cPrev', !r.previa || done ? '' : `Antes quedó ${r.previa.resultado.toLowerCase()}: ${r.previa.motivo}. Revísalo otra vez.`);
  const canSave = r.registrar && !done && r.lineas.length > 0;   // en modo consulta solo se muestran los datos
  $('ask').hidden = !read || !canSave;
  $('good').required = read && canSave;
  $('obsBox').hidden = $('save').hidden = !canSave;
  $('back').textContent = canSave ? 'Volver' : 'Escanear otro pallet';
  $('actions').className = canSave ? 'two' : '';
  $('save').textContent = 'Guardar';
  show('check');
});

onSubmit('fCheck', async () => {
  const diffs = $('harm').checked ? DIFFS.map(d => d[0]).filter(k => $('d_' + k).checked) : [];
  if ($('harm').checked && !diffs.length) throw new Error('Marca qué es lo que no coincide.');
  const r = await call('validarPallet', session, {
    id: requestId, pallet: current.pallet, huella: current.huella, diferencias: diffs, observacion: $('obs').value,
  });
  const ok = r.resultado === 'CONFORME';
  $('result').classList.toggle('ok', ok);
  $('rTitle').textContent = r.resultado;
  $('rText').textContent = ok ? `${r.pallet}: validado y guardado.`
    : `${r.pallet}: ${r.motivo}. Sepáralo y avisa al supervisor.`;
  show('result');
  refresh();
});

// Lee el código de barras en una foto. La foto se procesa en el teléfono y no se envía a ningún lado.
// Se usa una foto porque Google puede bloquear la cámara en vivo dentro de la app.
let reader = null;
function loadReader() {
  reader ||= (async () => {
    const wasm = fetch('zxing_reader.wasm', { integrity: 'sha384-e1dVFHrX4R8BrSuqYyKC65taezRJ6znlrUR+y30+08/evqUQM6lF441rMNJmrBbu' });
    await Promise.all([wasm, new Promise((ok, fail) => {
      const s = document.createElement('script');
      Object.assign(s, { src: 'zxing.js', integrity: 'sha384-4bgR7L4gLLFj4JAqkIitb1UdvY6YljSWi2e40joYsNNWINRFTKQuWvMBMVIeFOgh', crossOrigin: 'anonymous', onload: ok, onerror: fail });
      document.head.append(s);
    })]);
    const res = await wasm;
    if (!res.ok) throw new Error('HTTP ' + res.status);
    ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: await res.arrayBuffer() } });
  })();
  reader.catch(() => { reader = null; });   // si falló la descarga, la próxima foto lo intenta otra vez
  return reader;
}
// img: foto o cuadro de video. Prueba primero en pequeño, que es más rápido.
async function readCode(img, sizes) {
  const w = img.videoWidth || img.width, h = img.videoHeight || img.height;
  for (const max of sizes) {
    const k = Math.min(1, max / Math.max(w, h));
    const c = readCode.canvas ||= document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, c.width, c.height);
    const found = (await ZXingWASM.readBarcodes(x.getImageData(0, 0, c.width, c.height), { formats: ['Code39', 'Code128', 'QRCode'], tryHarder: true }))
      .filter(r => r.isValid).map(r => r.text.trim());
    // La tarja puede tener otros códigos: se prefiere el que tiene forma de pallet, como EJ-10-EX00001.
    const code = found.find(t => /^\*?([A-Z]-)?[A-Z]{2,}-\w+-\w+\*?$/i.test(t)) || found[0];
    if (code) return code;
    if (k === 1) break;
  }
  return '';
}
function useCode(code) { $('code').value = code; $('fScan').querySelector('button').click(); }
window.lector = { cargar: loadReader, leer: readCode, usar: useCode };
$('cam').addEventListener('click', () => loadReader().catch(() => {}));   // se descarga mientras toman la foto
$('photo').addEventListener('change', async () => {
  const file = $('photo').files[0], err = $('fScan').querySelector('.err');
  if (!file) return;
  err.hidden = true; $('photo').disabled = true; $('cam').textContent = 'Leyendo la foto…';
  let msg = 'No se pudo cargar el lector de fotos. Revisa la señal o escribe el código.';
  try {
    await loadReader();
    msg = 'No se pudo leer la foto. Toma otra o escribe el código.';
    const code = await readCode(await createImageBitmap(file), [2000, 4000]);
    msg = code ? '' : 'No se encontró el código en la foto. Acércate hasta que las barras ocupen casi todo el ancho, sin sombras ni reflejos, y toma otra.';
    if (code) useCode(code);
  } catch (e) { console.error(e); }
  err.textContent = msg; err.hidden = !msg;
  $('photo').value = ''; $('photo').disabled = false; $('cam').textContent = 'Tomar foto del código';
});

$('diffList').innerHTML = DIFFS.map(([k, n]) => `<label class="opt"><input type="checkbox" id="d_${k}"><span>${n}</span></label>`).join('');
['good', 'harm'].forEach(i => $(i).addEventListener('change', () => $('diffs').hidden = !$('harm').checked));

async function refresh() {
  if (!session || $('side').hidden) return;
  let r;
  try { r = await call('resumen', session); }
  catch (e) { return setText('alert', 'No se pudieron actualizar los últimos registros.'); }
  const c = r.cuenta;
  $('nOk').textContent = c.conformes; $('nBad').textContent = c.observados;
  $('nAll').textContent = c.total;
  setText('alert', r.aviso);
  $('fresh').textContent = r.excel ? 'Datos recibidos: ' + r.excel : 'Usando datos de ejemplo';
  $('log').replaceChildren(...(r.ultimos.length ? r.ultimos : [null]).map(u => {
    const li = document.createElement('li');
    if (!u) { li.textContent = 'Aún no hay pallets verificados.'; return li; }
    const b = document.createElement('b'), s = document.createElement('small');
    [u.pallet, u.resultado].forEach(t => { const x = document.createElement('span'); x.textContent = t; b.append(x); });
    s.textContent = [u.motivo, u.operario, u.fecha].filter(Boolean).join(' · ');
    li.append(b, s);
    return li;
  }));
}

document.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', next));
$('exit').addEventListener('click', () => { next(); logout(); });
setInterval(refresh, 60000);
$('see').addEventListener('change', () => { $('pass').type = $('see').checked ? 'text' : 'password'; });
$('user').focus();
}
