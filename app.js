{
const $ = id => document.getElementById(id);
const VIEWS = ['scan', 'check', 'result'];
// Primero lo que se cuenta y se mira en el pallet; después, en el orden de la etiqueta de la caja.
const GROUPS = [
  ['En el pallet', [['CAJAS', 'Cajas', 'count'], ['KILOS', 'Kilos del pallet', 'count'], ['LINEA', 'Línea'], ['TIPO_CAJA', 'Tipo de caja'], ['MARCA', 'Marca'], ['PLU', 'Etiqueta PLU'],
    ['CLIENTE', 'Cliente'], ['ESTADO', 'Estado del pallet'], ['SITUACION', 'Situación']]],
  ['En la etiqueta de la caja', [['EXPORTADOR', 'Exportador', 'full'], ['CALIBRE', 'Calibre', 'big'], ['CATEGORIA', 'Categoría', 'big'], ['PESO_CAJA', 'Peso', 'big'],
    ['DESTINO', 'Destino'], ['VARIEDAD', 'Variedad']]]];
const DIFFS = [['CAJAS', 'Cajas'], ['TIPO_CAJA', 'Tipo de caja'], ['MARCA', 'Marca'], ['PLU', 'PLU'], ['CLIENTE', 'Cliente'], ['EXPORTADOR', 'Exportador'],
  ['CALIBRE', 'Calibre'], ['PESO_CAJA', 'Peso'], ['DESTINO', 'Destino'], ['VARIEDAD', 'Variedad'], ['FUC', 'FUC'], ['TRAZABILIDAD', 'Trazabilidad'], ['CLP', 'CLP'],
  ['DANO', 'Con daño'], ['OTRO', 'Otro']];
// Un pallet puede juntar varios lotes, cada uno con su código.
const PER_LOT = [['TRAZABILIDAD', 'Trazabilidad'], ['CLP', 'CLP']];
// Cómo se levanta una observación. Los textos que se guardan los pone el servidor.
const FIXES = [['SISTEMA', 'Se corrigió en el sistema'], ['PALLET', 'Se corrigió el pallet'], ['TARJA', 'Se cambió la tarja, mismo código'], ['ERROR', 'La observación no correspondía'],
  ['OTRO_CODIGO', 'Tiene otro código'], ['NO_EXISTE', 'Ya no existe']];
const OPEN = { CORREGIDO: ['CORREGIDO EN EL SISTEMA', 'k-ok', 'El sistema ya coincide con lo que se contó. Falta que revises el pallet y lo confirmes.'],
  CAMBIO: ['CAMBIÓ EN EL SISTEMA', 'k-wait', 'El sistema cambió. Revisa si ya coincide con el pallet.'],
  NO_FIGURA: ['YA NO FIGURA', 'k-wait', 'Este código ya no figura en el sistema. Puede que el pallet tenga otro código.'],
  PENDIENTE: ['PENDIENTE', 'k-bad', 'El sistema sigue igual que cuando se observó.'] };
// Título de la franja verde en cada sección.
const TITLES = { Validar: ['Control de Pallets', 'Validación de operaciones', 'scan'], Observaciones: ['Observaciones', 'Pallets por levantar', 'clip'], Dia: ['Leídos en el día', 'Según la fecha de proceso', 'book'],
  Revisar: ['Por revisar', 'Lo que falta validar', 'list'], Excel: ['Excel', 'El sistema contra lo validado', 'excel'], Usuarios: ['Usuarios', 'Quién puede entrar a la app', 'users'] };
const TABS = ['Validar', 'Observaciones', 'Dia', 'Revisar', 'Excel', 'Usuarios'];
let fromList = false, people = null, editing = null, session = null, current = null, requestId = null, tab = 'Validar', day = null, filter = '';

// En Google usa el servidor real; en la demostración usa window.demoServer.
const call = (fn, ...args) => new Promise((ok, fail) => {
  if (window.servidor) return window.servidor(fn, args).then(ok, fail);   // app instalada en el teléfono
  if (window.demoServer) return setTimeout(() => { try { ok(window.demoServer[fn](...args)); } catch (e) { fail(e); } }, 150);
  google.script.run.withSuccessHandler(ok).withFailureHandler(fail)[fn](...args);
});
const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
const setText = (id, t) => { $(id).textContent = t; $(id).hidden = !t; };
const isoDay = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = () => isoDay(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return isoDay(d); };
const dmy = t => t.replace(/^(\d+)-(\d+)-(\d+)/, '$3/$2/$1');

function show(view) {
  VIEWS.forEach(v => $(v).hidden = v !== view);
  document.body.classList.toggle('busy', view !== 'scan');   // en el teléfono, el pallet abierto ocupa toda la pantalla
  const focus = { scan: 'code', result: 'next' }[view];
  if (focus) $(focus).focus({ preventScroll: true });
  else if (view === 'check' && $('save').hidden) { $('back').focus({ preventScroll: true }); window.scrollTo(0, 0); }
  if (view !== 'check' || !$('save').hidden) window.scrollTo(0, 0);
}
function logout() {
  session = null;
  ['work', 'side', 'counts', 'who', 'mark', 'tabs', 'hero'].forEach(i => { $(i).hidden = true; });
  openMenu(false);
  TABS.forEach(t => { $('p' + t).hidden = true; });
  document.body.className = 'out';
  $('login').hidden = false;
  // Otra persona puede entrar en el mismo teléfono.
  day = people = editing = null; $('find').value = '';
  document.querySelectorAll('dialog.box[open]').forEach(d => d.close());
  fromList = false; showCounts({ cuenta: { conformes: 0, observados: 0 }, pendientes: 0 });
  ['openList', 'closedList', 'backList', 'usersList', 'log', 'dayList', 'reviewList', 'filters', 'meter'].forEach(i => $(i).replaceChildren());
  ['dayNote', 'reviewNote', 'excelNote', 'alert', 'dayText', 'openText', 'openNote'].forEach(i => setText(i, ''));
  $('user').focus();
}
// Una sola hora de datos para toda la pantalla.
function freshness(r) {
  setText('alert', r.aviso);
  $('sync').hidden = false;
  $('syncText').textContent = !r.excel ? 'Datos de ejemplo' : 'Datos: ' + (r.excel.startsWith(dmy(today())) ? '' : r.excel.slice(0, 5) + ' ') + r.excel.slice(11);
  $('sync').classList.toggle('old', !!r.aviso);
}
function openTab(name) {
  tab = name;
  TABS.forEach(t => { $('p' + t).hidden = t !== name; t === name ? $('t' + t).setAttribute('aria-current', 'page') : $('t' + t).removeAttribute('aria-current'); });
  document.body.dataset.tab = name;
  openMenu(false);
  const [title, sub, icon] = TITLES[name];
  $('title').textContent = title; $('sub').textContent = sub; $('heroIcon').setAttribute('href', '#i-' + icon);
  window.scrollTo(0, 0);
  if (name === 'Validar' && !$('scan').hidden) $('code').focus({ preventScroll: true });
  update();
}
function next() {
  ['fScan', 'fCheck', 'fReturn'].forEach(f => $(f).reset());
  $('fCheck').hidden = false; $('fReturn').hidden = true;
  document.querySelectorAll('.err').forEach(e => e.hidden = true);
  current = requestId = null;
  $('diffs').hidden = $('countBox').hidden = $('how').hidden = true; $('countNote').textContent = '';
  show('scan');
  if (fromList) { fromList = false; openTab('Observaciones'); }   // vuelve a la lista de donde salió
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
        err.textContent = /NetworkError|HTTP|conexi/i.test(msg) ? 'Sin conexión: no se confirmó el cambio. Revisa la señal y vuelve a intentar.' : msg;
        err.hidden = false;
      }
    } finally { btn.disabled = false; }
  });
}

onSubmit('fLogin', async () => {
  const r = await call('entrar', $('user').value, $('pass').value);
  session = r.sesion;
  $('pass').value = ''; $('pass').type = 'password'; $('see').checked = false;
  $('name').textContent = r.nombre; $('myRole').textContent = r.rol || '';
  freshness(r);
  $('login').hidden = true;
  $('work').hidden = $('who').hidden = $('mark').hidden = $('hero').hidden = false;
  const side = r.registrar || !!(r.puede && r.puede.verTodo);
  $('side').hidden = $('counts').hidden = !side;
  // Lo que no puede hacer cada rol lo rechaza el servidor; aquí solo se oculta.
  const can = r.puede || { validar: true, verTodo: r.admin, usuarios: false };
  $('tObservaciones').hidden = $('bell').hidden = $('goObs').hidden = !r.puede;
  $('tabs').hidden = !r.puede && !can.verTodo;
  $('tDia').hidden = $('tRevisar').hidden = $('tExcel').hidden = !can.verTodo;
  $('tUsuarios').hidden = !can.usuarios;
  $('tValidar').querySelector('span').textContent = can.validar ? 'Validar' : 'Buscar';
  document.body.className = 'in' + (side ? '' : ' solo') + ($('scan').hidden ? ' busy' : '');
  ['day', 'from', 'to'].forEach(i => { $(i).value = today(); });
  if (!current) show('scan');   // si la sesión venció a medio llenar, conserva lo escrito
  openTab('Validar');
});

onSubmit('fScan', async () => {
  const r = await call('buscarPallet', session, $('code').value);
  current = r; requestId = newId();
  freshness(r);
  const when = r.excel ? ' Datos recibidos: ' + r.excel + '.' : '';
  const grew = r.falta, split = r.separado, done = !!r.previa && r.previa.resultado === 'CONFORME' && !grew;
  const parts = (r.partes || []).map(p => `${p.operario}: ${p.cajas} cajas, el ${dmy(p.fecha)}`).join('. ');
  const [title, text] = {
    VALIDADO: done ? ['YA VALIDADO', r.partes && r.partes.length > 1 ? parts + '.' : `Por ${r.previa.operario}, el ${r.previa.fecha}.`] : [],
    PARTE: grew ? ['POR VALIDAR COMPLEMENTO', `Faltan validar ${grew.faltan} de las ${grew.total} cajas. Ya validado: ${parts}.`] : [],
    FIGURA: ['LEÍDO', 'Este pallet figura en el sistema.' + when],
    LEIDO: ['LEÍDO', 'Este pallet figura en el sistema.' + when],
    NO_LEIDO: ['NO LEÍDO', 'El lector todavía no ha leído este pallet.' + when],
    ATRASADO: ['SIN CONFIRMAR', 'No figura, pero los datos no están al día. Todavía no se puede saber si ya fue leído.'],
    NO_ENCONTRADO: ['NO FIGURA', 'Revisa el código. Si está bien, puede ser un pallet recién leído: escanéalo otra vez en unos minutos.'
      + (r.dias ? ` También puede ser un pallet de hace más de ${r.dias} días: esos no están en la app.` : '') + when],
  }[done ? 'VALIDADO' : grew ? 'PARTE' : r.estado === 'NO_ENCONTRADO' && r.aviso ? 'ATRASADO' : r.estado];
  const read = r.estado === 'LEIDO' || r.estado === 'FIGURA' || done;
  $('cState').classList.toggle('ok', read && !grew);
  $('cState').classList.toggle('late', title === 'SIN CONFIRMAR' || !!grew);
  $('cTitle').textContent = title; $('cText').textContent = text;
  $('cPallet').textContent = r.pallet;
  $('cData').hidden = !r.datos;
  const lot = PER_LOT.filter(([k]) => (r.porLote || []).includes(k));
  // Un pallet que ya salió de los datos solo conserva lo que se guardó al validarlo.
  const saved = r.lineas.length ? [] : [['FUC', 'FUC'], ...lot].map(([k, name]) => [k, name, 'full']);
  $('cData').replaceChildren(...!r.datos ? [] : GROUPS.flatMap(([title, fields], n) => {
    const cells = [...fields, ...n ? saved : []].filter(f => r.datos[f[0]]).map(([key, name, kind]) => {
      const d = document.createElement('div'), s = document.createElement('small');
      d.className = kind || '';
      s.textContent = key === 'CAJAS' && r.lineas.length > 1 ? 'Cajas en total' : name;
      const shown = key === 'VARIEDAD' && r.datos.PRODUCTO ? r.datos.PRODUCTO + '/' + r.datos.VARIEDAD : r.datos[key];
      d.append(s, shown.replace(/\//g, '/\u200b'));   // permite partir la línea después de "/"
      return d;
    });
    const big = cells.filter(d => d.className === 'big');
    if (big.length < 3) big.forEach(d => { d.className = 'count'; });
    const half = cells.filter(d => !/big|full/.test(d.className));
    if (half.length % 2) half.at(-1).classList.add('full');   // sin hueco al final
    const h = document.createElement('h3');
    h.textContent = title;
    return cells.length ? [h, ...cells] : [];
  }));
  PER_LOT.forEach(([k]) => { $('d_' + k).closest('label').hidden = !lot.some(x => x[0] === k); });
  $('cLines').hidden = !r.lineas.length;
  $('cLines').querySelector('tbody').replaceChildren(...r.lineas.flatMap(l => {
    const tr = document.createElement('tr');
    [l.FUC, l.CALIBRE, l.CAJAS, l.KILOS].forEach(v => tr.insertCell().textContent = v);
    // La línea se repite por lote solo si el pallet junta varias.
    const extra = r.datos.LINEA && r.datos.LINEA.includes(' / ') ? [...lot, ['LINEA', 'Línea']] : lot;
    if (!extra.length) return [tr];
    const codes = document.createElement('tr'), td = codes.insertCell();
    codes.className = 'codes'; td.colSpan = 4;
    td.append(...extra.map(([k, name]) => {
      const d = document.createElement('div'), b = document.createElement('b');
      b.textContent = l[k] || 'sin dato'; d.append(name + ': ', b);
      return d;
    }));
    return [tr, codes];
  }));
  setText('cStale', r.aviso);
  const open = r.pendiente;
  $('cOpen').hidden = !open;
  if (open) {
    $('oWhat').textContent = open.motivo + (open.nota ? `. ${open.nota}` : '');
    $('oWho').textContent = `Observó ${open.operario}, el ${open.fecha.slice(0, 16)}.` + (open.veces > 1 ? ` Se observó ${open.veces} veces, la primera el ${open.desde.slice(0, 16)}.` : '');
    $('oNow').textContent = OPEN[open.estado][2] + (open.cambios ? ` ${open.cambios}.` : '');
  }
  $('giveBack').hidden = !r.devolver || r.devolver.vencido;
  setText('noReturn', r.devolver && r.devolver.vencido ? `Ya no se puede devolver: pasaron más de ${r.devolver.horas} horas desde que se validó.` : r.devuelveOtro ? 'Lo validó otra persona, todo o una parte. Si hay que devolverlo, avisa al inspector o al administrador.' : '');
  if (r.devolver) $('until').textContent = `Se puede devolver hasta el ${dmy(r.devolver.hasta)}.`; $('fReturn').hidden = true;
  if (r.previa && r.previa.resultado === 'DEVUELTO') setText('cPrev', `Lo devolvió ${r.previa.operario}, el ${r.previa.fecha.slice(0, 16)}: ${r.previa.motivo}. Revísalo como si fuera nuevo.`);
  else if (r.previa && r.previa.resultado === 'LEVANTADO') setText('cPrev', `Este código ya se cerró: ${r.previa.motivo}. Lo anotó ${r.previa.operario}, el ${r.previa.fecha.slice(0, 16)}.`);
  else setText('cPrev', !r.previa || done || grew || open ? '' : `Antes quedó ${r.previa.resultado.toLowerCase()}: ${r.previa.motivo}. Revísalo otra vez.`);
  setText('cSplit', split ? `Parece un remonte: tenía ${split.antes} cajas (${dmy(split.desde)}) y nadie las validó. Después se agregaron ${split.agregadas}.` : '');
  const twins = (r.parecidos || []).map(p => `${p.pallet} (${p.cajas} cajas)`).join(', ');
  setText('cTwin', twins && !done ? `Posible lectura doble. ${twins} tiene casi el mismo contenido y nadie lo ha validado. Comprueba que sean pallets distintos.` : '');
  const canSave = r.registrar && !done && (r.lineas.length > 0 || !!open);   // en modo consulta solo se muestran los datos
  const asks = canSave && (read || !!open);
  $('ask').hidden = !asks;
  $('good').required = asks;
  // Si el código ya no figura, solo se puede cerrar.
  $('good').closest('label').hidden = $('harm').closest('label').hidden = !read;
  $('goneBox').hidden = !open;
  const left = grew ? grew.faltan : r.datos ? +r.datos.CAJAS : 0;
  // La elección aparece sola en un remonte. En los demás queda un enlace, por si creció con la computadora apagada.
  const canSplit = !open && read && left > 1;
  $('partBox').hidden = !canSplit || !split; $('partLink').hidden = !canSplit || !!split;
  $('partText').textContent = split ? `Solo lo agregado: ${split.agregadas} cajas` : 'Coincide, pero solo revisé una parte';
  $('good').nextElementSibling.textContent = grew ? `Sí, revisé las ${left} que faltan` : split ? `Sí, todo: ${left} cajas` : 'Sí, todo';
  $('partN').value = split ? split.agregadas : '';
  $('partN').dataset.left = left; partNote();
  if (open && !read) $('gone').checked = true;
  choose();
  $('obsBox').hidden = $('save').hidden = !canSave;
  $('back').textContent = canSave ? 'Volver' : 'Escanear otro pallet';
  $('actions').className = canSave ? 'two' : '';
  show('check');
});

const WHY = ['El lector lo corrigió', 'Cuadre de masas', 'Cambiaron las cajas'];
$('whyQuick').replaceChildren(...WHY.map(t => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'alt'; b.textContent = t;
  b.addEventListener('click', () => { $('why').value = t; $('why').focus(); });
  return b;
}));
function returning(on) {
  $('fReturn').hidden = !on; $('giveBack').hidden = on; $('fCheck').hidden = on;
  if (on) $('why').focus(); else $('giveBack').focus();
}
$('giveBack').addEventListener('click', () => returning(true));
$('keep').addEventListener('click', () => { $('fReturn').reset(); $('fReturn').querySelector('.err').hidden = true; returning(false); });
onSubmit('fReturn', async () => {
  const r = await call('devolverPallet', session, { id: requestId, pallet: current.pallet, registro: current.previa.id, motivo: $('why').value });
  $('result').classList.remove('ok');
  $('rTitle').textContent = r.resultado;
  $('rText').textContent = `${r.pallet}: ${r.motivo}. Quedó sin validar. Cuando esté corregido, escanéalo y valídalo otra vez. Está en Observaciones, en Devueltos.`;
  $('next').textContent = fromList ? 'Volver a Observaciones' : 'Siguiente pallet';
  show('result');
  refresh();
});

onSubmit('fCheck', async () => {
  const diffs = $('harm').checked ? DIFFS.map(d => d[0]).filter(k => $('d_' + k).checked) : [];
  const fix = $('how').hidden ? '' : ($('howList').querySelector(':checked') || {}).value;
  if (!$('how').hidden && !fix) throw new Error('Marca cómo se levantó la observación.');
  if (fix === 'OTRO_CODIGO' && !$('newCode').value.trim()) throw new Error('Escribe el código nuevo del pallet.');
  if ($('harm').checked && !diffs.length) throw new Error('Marca qué es lo que no coincide.');
  if (diffs.includes('CAJAS') && !/^\d+$/.test($('count').value.trim())) throw new Error('Escribe cuántas cajas contaste.');
  const part = $('part').checked ? $('partN').value.trim() : '', left = +$('partN').dataset.left;
  if ($('part').checked && !(/^\d+$/.test(part) && +part >= 1 && +part <= left)) throw new Error(`Escribe cuántas cajas revisaste, de 1 a ${left}.`);
  const r = await call('validarPallet', session, {
    parte: part,
    contadas: diffs.includes('CAJAS') ? $('count').value.trim() : '',
    id: requestId, pallet: current.pallet, huella: current.huella, diferencias: diffs, observacion: $('obs').value,
    solucion: fix, codigoNuevo: fix === 'OTRO_CODIGO' ? $('newCode').value : '',
  });
  const ok = r.resultado === 'CONFORME' || r.resultado === 'LEVANTADO';
  $('result').classList.toggle('ok', ok);
  $('rTitle').textContent = r.resultado;
  $('rText').textContent = r.resultado === 'LEVANTADO' ? `${r.pallet}: ${r.motivo}.` + (r.codigoNuevo ? ' Valida también el código nuevo, si todavía falta.' : '')
      + (r.sigue ? ` ${r.pallet} todavía figura en el sistema: pide que lo revisen, para que no se cuente dos veces.` : '')
    : ok ? `${r.pallet}: ${r.levantada ? 'observación levantada. Quedó conforme.' : 'validado y guardado.'}` + (r.cajas ? ` A tu nombre quedan ${r.cajas} cajas.` : '') + (r.faltan ? ` Las otras ${r.faltan} siguen sin validar.` : '')
    : `${r.pallet}: ${r.motivo}. Sepáralo y avisa al supervisor. Queda en Observaciones hasta que alguien la levante.`;
  $('next').textContent = fromList ? 'Volver a Observaciones' : 'Siguiente pallet';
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
    // La tarja puede tener otros códigos: se prefiere el que tiene forma de pallet, como EJ-10-EX00001 o 10-35-00001.
    const code = found.find(t => /^\*?(([A-Z]-)?[A-Z]{2,}-\w+-\w+|(C-)?\d{1,3}-\d{1,3}-\d{4,})\*?$/i.test(t)) || found[0];
    if (code) return code;
    if (k === 1) break;
  }
  return '';
}
function useCode(code) { $('code').value = code; $('fScan').requestSubmit(); }
// La cámara sirve para dos campos: el pallet que se busca y el código nuevo al levantar una observación.
let scanTo = 'code';
const scanErr = () => $(scanTo === 'code' ? 'fScan' : 'fCheck').querySelector('.err');
function gotCode(code) {
  if (scanTo === 'code') return useCode(code);
  $('newCode').value = code;   // no guarda: falta que la persona lo revise
  $('save').focus();
}
window.lector = { cargar: loadReader, leer: readCode, usar: gotCode, para: id => { scanTo = id; }, error: scanErr };
[['cam', 'code'], ['newCam', 'newCode']].forEach(([id, to]) => $(id).addEventListener('click', () => { scanTo = to; loadReader().catch(() => {}); }));   // se descarga mientras toman la foto
$('photo').addEventListener('change', async () => {
  const file = $('photo').files[0], err = scanErr(), cam = $(scanTo === 'code' ? 'cam' : 'newCam');
  if (!file) return;
  err.hidden = true; $('photo').disabled = true; cam.querySelector('span').textContent = 'Leyendo la foto…';
  let msg = 'No se pudo cargar el lector de fotos. Revisa la señal o escribe el código.';
  try {
    await loadReader();
    msg = 'No se pudo leer la foto. Toma otra o escribe el código.';
    const code = await readCode(await createImageBitmap(file), [2000, 4000]);
    msg = code ? '' : 'No se encontró el código en la foto. Acércate hasta que las barras ocupen casi todo el ancho, sin sombras ni reflejos, y toma otra.';
    if (code) gotCode(code);
  } catch (e) { console.error(e); }
  err.textContent = msg; err.hidden = !msg;
  $('photo').value = ''; $('photo').disabled = false; cam.querySelector('span').textContent = 'Tomar foto';
});

$('diffList').innerHTML = DIFFS.map(([k, n]) => `<label class="opt"><input type="checkbox" id="d_${k}"><span>${n}</span></label>`).join('');
$('howList').innerHTML = FIXES.map(([k, n]) => `<label class="opt"><input type="radio" name="fix" id="f_${k}" value="${k}"><span>${n}</span></label>`).join('');
// Qué se pregunta según la respuesta. Al levantar una observación también se pide cómo.
function choose() {
  const open = current && current.pendiente, gone = $('gone').checked, lifts = !!open && !$('ask').hidden && ($('good').checked || gone);
  $('fCheck').querySelector('.err').hidden = true;
  $('diffs').hidden = !$('harm').checked;
  $('partCount').hidden = !$('part').checked;
  $('how').hidden = !lifts;
  FIXES.forEach(([k], i) => { const hide = i > 3 !== gone; $('f_' + k).closest('label').hidden = hide; if (hide) $('f_' + k).checked = false; });
  if (lifts && !gone && !$('howList').querySelector(':checked') && open.estado === 'CORREGIDO') $('f_SISTEMA').checked = true;
  $('newBox').hidden = !$('f_OTRO_CODIGO').checked;
  $('save').textContent = lifts ? 'Levantar' : 'Guardar';
}
['good', 'harm', 'gone', 'part'].forEach(i => $(i).addEventListener('change', choose));
$('howList').addEventListener('change', () => { choose(); if ($('f_OTRO_CODIGO').checked) $('newCode').focus(); });
// La lectora termina con Enter: en este campo solo escribe el código, no guarda.
$('newCode').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('save').focus(); } });

function partNote() {
  const n = $('partN').value.trim(), left = +$('partN').dataset.left;
  $('partNote').textContent = /^\d+$/.test(n) && +n >= 1 && +n < left ? `Las otras ${left - n} quedan sin validar.` : `Faltan validar ${left} cajas.`;
}
$('partN').addEventListener('input', partNote);
$('part').addEventListener('change', () => { $('partN').focus(); });
$('partLink').addEventListener('click', () => { $('partLink').hidden = true; $('partBox').hidden = false; $('part').checked = true; choose(); $('partN').focus(); });
$('d_CAJAS').addEventListener('change', () => { $('countBox').hidden = !$('d_CAJAS').checked; if ($('d_CAJAS').checked) $('count').focus(); });
$('count').addEventListener('input', () => {
  const aviso = $('fCheck').querySelector('.err'); if (aviso) aviso.hidden = true;
  const n = $('count').value.trim(), total = current && current.datos ? current.datos.CAJAS : '';
  const d = /^\d+$/.test(n) && /^\d+$/.test(total) ? n - total : null;
  $('countNote').textContent = d === null ? '' : `El sistema dice ${total}. ` + (d ? `${d < 0 ? 'Faltan' : 'Sobran'} ${Math.abs(d)}.` : 'Es la misma cantidad.');
});
// ---------- Administrador. El permiso se comprueba en el servidor en cada pedido.
const KIND = { DEVUELTO: 'k-wait', 'POR VALIDAR COMPLEMENTO': 'k-wait', ACTIVO: 'k-ok', CONFORME: 'k-ok', LEVANTADO: 'k-all', LEVANTADA: 'k-ok', OBSERVADO: 'k-bad', 'NO LEIDO': 'k-bad' };
const plain = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const message = e => String(e.message || e).replace(/^(Error: )+/, '');
const clock = () => new Date().toTimeString().slice(0, 5);
// rows: por cada fila, sus celdas. Una celda es un texto o [texto, clase, título que se muestra en el teléfono].
function fill(id, rows) {
  $(id).replaceChildren(...rows.map(cells => {
    const tr = document.createElement('tr');
    cells.forEach(cell => {
      const [t, kind, label] = [].concat(cell), td = tr.insertCell();
      if (t instanceof Node) { td.append(t); return; }
      if (/^k-/.test(kind)) { const s = document.createElement('span'); s.className = 'tag ' + kind; s.textContent = t; td.append(s); return; }
      td.textContent = t;
      if (kind) td.className = kind;
      if (label && t !== '') td.dataset.l = label;
    });
    return tr;
  }));
  $(id).closest('table').hidden = !rows.length;
}
const icon = name => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + name); s.append(u);
  return s;
};
const MONTHS = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'set.', 'oct.', 'nov.', 'dic.'];
// "23/12/2026 08:10:05" pasa a "23 dic. 2026 · 08:10".
const longDate = t => t.replace(/^(\d+)\/(\d+)\/(\d+) (\d+:\d+).*/, (_, d, m, y, h) => `${+d} ${MONTHS[m - 1]} ${y} · ${h}`);
function record(u) {
  const el = (tag, kind, ...inside) => { const x = document.createElement(tag); x.className = kind; x.append(...inside); return x; };
  const kind = KIND[u.resultado] || 'k-wait', more = [u.motivo, u.operario].filter(Boolean).join(' · '), end = icon('next');
  end.classList.add('end');
  const b = el('button', '', el('span', 'pic', icon('bars')), el('span', '', el('b', '', u.pallet), el('small', '', icon('cal'), longDate(u.fecha)), ...more ? [el('small', '', more)] : []), el('span', 'tag', u.resultado), end);
  b.type = 'button';
  b.addEventListener('click', () => useCode(u.pallet));
  return el('li', kind, b);
}
function showCounts(r) {
  const open = (r.pendientes || 0) + (r.devueltos || 0);   // también esperan a alguien los devueltos
  setText('pending', open || ''); $('dot').hidden = !open;
  $('nOpen').textContent = open; $('nOpen').classList.toggle('zero', !open);
  $('nOk').textContent = r.cuenta.conformes; $('nBad').textContent = r.cuenta.observados;
  // Solo llegan para quien puede ver lo de todos.
  $('goRevisar').hidden = r.porRevisar === undefined; $('nRev').textContent = r.porRevisar || 0;
  $('goDia').hidden = r.leidosHoy === undefined; $('nDay').textContent = r.leidosHoy || 0;
}

async function loadOpen() {
  const r = await call('observaciones', session);
  setText('openText', r.total ? `${r.total} ${r.total === 1 ? 'pallet espera' : 'pallets esperan'} que alguien levante su observación.` + (r.listas ? ` ${r.listas} ya se ${r.listas === 1 ? 'corrigió' : 'corrigieron'} en el sistema.` : '') : 'No hay observaciones pendientes.');
  setText('openNote', r.total > r.lista.length ? `Se muestran ${r.lista.length} de ${r.total}.` : '');
  fill('openList', r.lista.map(p => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Revisar'; b.setAttribute('aria-label', 'Revisar ' + p.pallet);
    b.addEventListener('click', () => { next(); openTab('Validar'); fromList = true; useCode(p.pallet); });
    return [p.pallet, OPEN[p.estado].slice(0, 2), [p.motivo, p.nota, p.cambios && 'Ahora: ' + p.cambios].filter(Boolean).join('\n'), [p.operario + ', ' + p.fecha.slice(0, 16), '', 'Observó'], [p.linea, '', 'Línea:'], [b]];
  }));
  $('openTable').closest('.label').hidden = !r.total;
  $('backBox').hidden = !r.totalDevueltos;
  fill('backList', (r.devueltos || []).map(p => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Revisar'; b.setAttribute('aria-label', 'Revisar ' + p.pallet);
    b.addEventListener('click', () => { next(); openTab('Validar'); fromList = true; useCode(p.pallet); });
    return [p.pallet, ['DEVUELTO', 'k-wait'], p.motivo + (p.validaron ? `\nLo había validado ${p.validaron}` : ''), [p.operario + ', ' + dmy(p.fecha), '', 'Devolvió'], [p.linea, '', 'Línea:'], [b]];
  }));
  $('closedBox').hidden = !r.hoy;
  fill('closedList', r.levantadas.map(p => [p.pallet, [p.codigoNuevo ? 'OTRO CÓDIGO' : p.solucion.includes('no existe') ? 'YA NO EXISTE' : 'CONFORME', p.codigoNuevo || p.solucion.includes('no existe') ? 'k-all' : 'k-ok'], p.motivo,
    [p.operario + ', ' + dmy(p.fecha), '', 'Observó'], [[p.levanto + ', ' + dmy(p.cuando), p.solucion + (p.codigoNuevo ? ': ' + p.codigoNuevo : ''), p.notaFinal].filter(Boolean).join('\n'), '', 'Levantó']]));
}
async function loadDay() {
  const asked = $('day').value;
  if (!asked) return;
  if (!day || day.dia !== asked) { day = null; setText('dayText', 'Buscando…'); }
  const r = await call('delDia', session, asked);
  if ($('day').value !== asked) return;   // mientras tanto eligió otra fecha
  day = r;
  drawDay();
}
function drawDay() {
  const r = day;
  const closed = r.levantados || 0;   // códigos que se cerraron
  const groups = [['', 'Leídos', r.total, 'k-all'], ['CONFORME', 'Conformes', r.conformes, 'k-ok'], ['OBSERVADO', 'Observados', r.observados, 'k-bad'], ['SIN VALIDAR', 'Sin validar', r.sinValidar, 'k-wait'], ...r.devueltos ? [['DEVUELTO', 'Devueltos', r.devueltos, 'k-wait']] : [], ...r.partes ? [['POR VALIDAR COMPLEMENTO', 'Por validar complemento', r.partes, 'k-wait']] : [], ...closed ? [['LEVANTADO', 'Con código cerrado', closed, 'k-all']] : []];
  const done = r.total - r.sinValidar - (r.partes || 0) - (r.devueltos || 0);
  setText('dayText', (r.total ? `${done} de ${r.total} pallets revisados.` : 'No hay pallets de ese día.') + ` Se actualiza sola cada minuto; última vez, ${clock()}.`);
  $('meter').replaceChildren(...groups.slice(1).filter(g => g[2]).map(g => { const i = document.createElement('i'); i.className = g[3]; i.style.width = 100 * g[2] / r.total + '%'; return i; }));
  const focused = document.activeElement?.dataset?.f;
  $('filters').replaceChildren(...groups.map(([key, name, n, kind]) => {
    const b = document.createElement('button'), x = document.createElement('span');
    b.type = 'button'; b.className = kind; b.dataset.f = key; b.setAttribute('aria-pressed', filter === key);
    x.className = 'num'; x.textContent = n;
    b.append(x, name);
    b.addEventListener('click', () => { filter = key; if (day) drawDay(); });
    return b;
  }));
  if (focused !== undefined) [...$('filters').children].find(b => b.dataset.f === focused).focus();
  const words = plain($('find').value.trim());
  const rows = r.lista.filter(p => (!filter || (filter === 'OBSERVADO' ? KIND[p.resultado] === 'k-bad' : p.resultado === filter))
    && (!words || plain([p.pallet, p.operario, p.motivo, p.linea].join(' ')).includes(words)));
  setText('dayNote', r.total > r.lista.length ? `Se muestran ${r.lista.length} de ${r.total}. Descarga el Excel para verlos todos.` : r.total && !rows.length ? 'Ningún pallet coincide con lo que buscas.' : '');
  fill('dayList', rows.map(p => [p.pallet, [p.resultado, KIND[p.resultado] || 'k-wait'], [p.cajas, 'n', 'Cajas:'], [p.linea || '', '', 'Línea:'], p.operario,
    [p.faltan && `Faltan validar ${p.faltan} cajas`, p.motivo, p.aparecio && p.aparecio.slice(0, 10) > r.dia && 'Apareció en la app el ' + dmy(p.aparecio)].filter(Boolean).join('. ')]));
}
async function loadReview() {
  const r = await call('porRevisar', session);
  setText('reviewText', r.total ? `${r.total - (r.partes || 0) - (r.devueltos || 0)} pallets sin validar después de ${r.horas} horas.` + (r.dobles ? ` ${r.dobles} con posible lectura doble, al inicio de la lista.` : '') + (r.partes ? ` En ${r.partes} falta validar el complemento.` : '') + (r.devueltos ? ` ${r.devueltos} ${r.devueltos === 1 ? 'se devolvió' : 'se devolvieron'}.` : '') : 'No hay pallets pendientes de revisar.');
  setText('reviewNote', r.total > r.lista.length ? `Se muestran los primeros ${r.lista.length}.` : '');
  fill('reviewList', r.lista.map(p => [p.pallet, p.gemelos.length ? ['POSIBLE DOBLE', 'k-bad'] : [p.devuelto ? 'DEVUELTO' : p.falta ? 'POR VALIDAR COMPLEMENTO' : 'SIN VALIDAR', 'k-wait'],
    p.devuelto && !p.gemelos.length ? `${p.devuelto.motivo}. Lo devolvió ${p.devuelto.operario}, el ${dmy(p.devuelto.fecha)}` : p.falta ? `Faltan ${p.falta.faltan} cajas. Ya validado: ${p.partes}` : [p.gemelos.length ? p.gemelos.join(', ') + ', ya validado' : '', '', 'Se parece a'], [p.cajas, 'n', 'Cajas:'], p.caja, [p.fuc, '', 'FUC'], [p.linea || '', '', 'Línea:'], [dmy(p.desde), '', 'Desde']]));
}
async function loadUsers() {
  people = await call('usuarios', session);
  const on = people.lista.filter(u => u.activo).length;
  setText('usersText', `${on} ${on === 1 ? 'persona puede' : 'personas pueden'} entrar a la app.`);
  fill('usersList', people.lista.map(u => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'alt'; b.textContent = 'Editar'; b.setAttribute('aria-label', 'Editar a ' + u.nombre);
    b.addEventListener('click', () => editUser(u));
    return [u.nombre + (u.usuario === people.yo ? ' (tú)' : ''), u.activo ? ['ACTIVO', 'k-ok'] : ['SIN ACCESO', 'k-wait'], [u.usuario, '', 'Usuario:'], people.roles.find(r => r.id === u.rol).nombre, [b]];
  }));
}
function openBox(form, done) {
  $(form).reset(); $(form).querySelector('.err').hidden = true;
  $(form).hidden = false; $(done).hidden = true;
  $(form).closest('dialog').showModal();
}
function editUser(u) {
  if (!people) return;
  editing = u;
  const me = !!u && u.usuario === people.yo;
  openBox('fUser', 'uDone');
  $('uTitle').textContent = u ? 'Editar a ' + u.usuario : 'Crear usuario';
  $('uRoles').replaceChildren(...people.roles.map(r => {
    const l = document.createElement('label'), i = document.createElement('input'), n = document.createElement('span'), d = document.createElement('small');
    l.className = 'role'; n.textContent = r.nombre; d.textContent = r.detalle;
    Object.assign(i, { type: 'radio', name: 'rol', value: r.id, required: true, disabled: me, checked: !!u && u.rol === r.id });
    l.append(i, n, d);
    return l;
  }));
  $('uName').value = u ? u.nombre : ''; $('uAuto').hidden = !!u; setText('uCopied', '');
  $('uActive').checked = !u || u.activo; $('uActiveBox').hidden = !u || me;
  $('uChangeBox').hidden = !u;
  $('uName').focus();
}
$('newUser').addEventListener('click', () => editUser(null));
onSubmit('fUser', async () => {
  const r = await call('cambiarUsuario', session, {
    nuevo: !editing, usuario: editing ? editing.usuario : '', nombre: $('uName').value, rol: $('uRoles').querySelector(':checked').value,
    activo: $('uActive').checked, cambiarClave: $('uChange').checked,
  });
  if (editing && editing.usuario === people.yo) $('name').textContent = r.nombre;
  if (r.clave) {
    $('uDoneName').textContent = r.nombre; $('uDoneUser').textContent = r.usuario; $('uDonePass').textContent = r.clave;
    $('fUser').hidden = true; $('uDone').hidden = false; $('uDone').querySelector('button').focus();
  } else $('userBox').close();
  update();
});
// La contraseña no se queda en la pantalla.
$('userBox').addEventListener('close', () => { $('uDonePass').textContent = ''; });
$('uCopy').addEventListener('click', async () => {
  const text = `Validar pallets\nUsuario: ${$('uDoneUser').textContent}\nContraseña: ${$('uDonePass').textContent}`;
  let ok = true;
  try { await navigator.clipboard.writeText(text); }
  catch {   // dentro de la página de Google el navegador puede negar el portapapeles
    const t = document.createElement('textarea');
    t.value = text; $('uDone').append(t); t.select();
    ok = document.execCommand('copy'); t.remove();
  }
  setText('uCopied', ok ? 'Copiado. Pégalo en un mensaje solo para esa persona.' : 'No se pudo copiar. Anótalos antes de cerrar.');
});
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

$('mine').addEventListener('click', () => { openMenu(false); openBox('fMine', 'mDone'); showMine(); $('mOld').focus(); });
const showMine = () => ['mOld', 'mNew', 'mAgain'].forEach(i => { $(i).type = $('mSee').checked ? 'text' : 'password'; });
$('mSee').addEventListener('change', showMine);
$('mineBox').addEventListener('close', () => $('fMine').reset());
onSubmit('fMine', async () => {
  if ($('mNew').value !== $('mAgain').value) throw new Error('Las contraseñas nuevas no son iguales.');
  await call('cambiarMiClave', session, $('mOld').value, $('mNew').value);
  $('fMine').hidden = true; $('mDone').hidden = false; $('mDone').querySelector('button').focus();
});

// Trae lo que se está viendo. Se llama al abrir una sección, después de guardar y cada minuto.
async function update() {
  if (!session || document.hidden) return;
  const mine = session, [note, load] = { Observaciones: ['openText', loadOpen], Dia: ['dayText', loadDay], Revisar: ['reviewText', loadReview], Usuarios: ['usersText', loadUsers] }[tab] || [];
  await Promise.all([refresh(), load && load().catch(e => {
    if (session !== mine) return;
    if (message(e).includes('SESION:')) logout();
    else setText(note, /NetworkError|HTTP|conexi/i.test(message(e)) ? 'Sin conexión. Se intentará otra vez en un minuto.' : message(e));
  })]);
}
TABS.forEach(t => $('t' + t).addEventListener('click', () => openTab(t)));
$('day').addEventListener('change', update);
$('find').addEventListener('input', () => { if (day) drawDay(); });
[['before', -1], ['after', 1]].forEach(([id, n]) => $(id).addEventListener('click', () => { $('day').value = addDays($('day').value || today(), n); update(); }));
$('quick').replaceChildren(...[['Hoy', 0, 0], ['Ayer', -1, -1], ['Últimos 7 días', -6, 0], ['Últimos 30 días', -29, 0]].map(([name, a, b]) => {
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'alt'; x.textContent = name;
  x.addEventListener('click', () => { $('from').value = addDays(today(), a); $('to').value = addDays(today(), b); });
  return x;
}));

const COLUMNS = [['pallet', 'Pallet', 18], ['resultado', 'Resultado', 14], ['dia', 'Fecha de proceso', 20], ['validado', 'Validado', 17], ['operario', 'Validado por', 20], ['partes', 'Quién validó cada parte', 34],
  ['cajas', 'Cajas sistema', 17], ['validadas', 'Cajas validadas', 19], ['diferencia', 'Diferencia', 14], ['motivo', 'Qué no coincide', 40], ['observacion', 'Observación', 28],
  ['dobles', 'Posible doble de', 22], ['cambios', 'Cambió en el sistema después de validar', 40], ['enSistema', 'Figura en el sistema', 18], ['estado', 'Estado del pallet', 16],
  ['linea', 'Línea', 14], ['caja', 'Tipo de caja', 24], ['marca', 'Marca', 24], ['plu', 'Etiqueta PLU', 14], ['exportador', 'Exportador', 24], ['cliente', 'Cliente', 20], ['destino', 'Destino', 18],
  ['variedad', 'Variedad', 12], ['calibre', 'Calibre', 10], ['categoria', 'Categoría', 11], ['kilos', 'Kilos', 10], ['fuc', 'FUC', 24], ['trazabilidad', 'Trazabilidad', 24], ['clp', 'CLP', 24]];
const PARTS = [['pallet', 'Pallet', 18], ['parte', 'Qué validó', 20], ['cajas', 'Cajas que validó', 18], ['total', 'Cajas del pallet al validar', 26], ['operario', 'Validado por', 24], ['fecha', 'Fecha', 17]];
const RETURNS = [['pallet', 'Pallet', 18], ['motivo', 'Motivo', 40], ['operario', 'Devolvió', 24], ['fecha', 'Devuelto', 17], ['validaron', 'Lo había validado', 34], ['cuando', 'Validado', 17], ['cajas', 'Cajas antes', 12],
  ['resultado', 'Cómo quedó después', 20], ['despues', 'Registró', 24], ['fechaDespues', 'Registrado', 17], ['cajasDespues', 'Cajas después', 14]];
const NOTES = [['pallet', 'Pallet', 18], ['estado', 'Estado', 14], ['motivo', 'Qué se observó', 50], ['nota', 'Nota al observar', 30], ['operario', 'Observó', 22], ['fecha', 'Observada', 17],
  ['levanto', 'Levantó', 22], ['cuando', 'Levantada', 17], ['solucion', 'Cómo se levantó', 34], ['codigoNuevo', 'Código nuevo', 18], ['notaFinal', 'Nota al levantar', 30]];
$('excel').addEventListener('click', async () => {
  const btn = $('excel');
  btn.disabled = true; btn.textContent = 'Preparando…'; setText('excelNote', '');
  try { await makeExcel(); }
  catch (e) {
    if (message(e).includes('SESION:')) logout();
    else setText('excelNote', /NetworkError|HTTP|conexi/i.test(message(e)) ? 'Sin conexión. Intenta otra vez.' : message(e));
  } finally { btn.disabled = false; btn.textContent = 'Descargar Excel'; }
});
async function makeExcel() {
  const r = await call('comparar', session, $('from').value, $('to').value);
  if (!r.filas.length && !(r.observaciones || []).length && !(r.devoluciones || []).length) return setText('excelNote', ['No hay pallets en esas fechas.', r.aviso].filter(Boolean).join(' '));
  // Trazabilidad, CLP y línea solo salen si algún pallet los trae.
  const cols = COLUMNS.filter(([k]) => !['clp', 'trazabilidad', 'linea'].includes(k) || r.filas.some(f => f[k]));
  const rows = r.filas.map(f => cols.map(([k]) => ['dia', 'validado'].includes(k) ? dmy(f[k]) : f[k]));
  const count = x => r.filas.filter(f => f.resultado === x).length, sum = k => r.filas.reduce((a, f) => a + (f[k] || 0), 0);
  const both = r.filas.filter(f => f.diferencia !== '');
  const ok = count('CONFORME'), none = count('SIN VALIDAR'), closed = count('LEVANTADO'), notes = r.observaciones || [];
  const summary = [['Comparación del sistema con lo validado', ''], ['Desde', dmy(r.desde)], ['Hasta', dmy(r.hasta)], ['Creado', r.creado], ['Datos del sistema recibidos', r.excel], ['', ''],
    ['Pallets', r.filas.length], ['Conformes', ok], ['Observados', r.filas.length - ok - none - closed - count('POR VALIDAR COMPLEMENTO') - count('DEVUELTO')], ['Con código cerrado', closed], ['Sin validar', none], ['Devueltos, sin validar otra vez', count('DEVUELTO')], ['Por validar complemento', count('POR VALIDAR COMPLEMENTO')], ['Con posible lectura doble', r.filas.filter(f => f.dobles).length], ['', ''],
    ['Observaciones de esas fechas', notes.length], ['Levantadas', notes.filter(n => n.cuando).length], ['Pendientes de levantar', notes.filter(n => !n.cuando).length], ['Devoluciones de esas fechas', (r.devoluciones || []).length], ['', ''],
    ['Cajas en el sistema, todos los pallets', sum('cajas')], ['Cajas en el sistema, solo pallets con cajas validadas', both.reduce((a, f) => a + f.cajas, 0)],
    ['Cajas validadas', both.reduce((a, f) => a + f.validadas, 0)], ['Diferencia', both.reduce((a, f) => a + f.diferencia, 0)], ['', ''],
    ['Incluye los pallets procesados o validados en esas fechas.', ''], [r.aviso, '']];
  const file = xlsx([['Resumen', summary, [58, 22]], ['Pallets', [cols.map(c => c[1]), ...rows], cols.map(c => c[2]), true],
    ['Observaciones', [NOTES.map(c => c[1]), ...notes.map(n => NOTES.map(([k]) => ['fecha', 'cuando'].includes(k) ? dmy(n[k]) : n[k]))], NOTES.map(c => c[2]), true],
    ['Quién validó', [PARTS.map(c => c[1]), ...(r.partes || []).map(p => PARTS.map(([k]) => k === 'fecha' ? dmy(p[k]) : p[k]))], PARTS.map(c => c[2]), true],
    ['Devoluciones', [RETURNS.map(c => c[1]), ...(r.devoluciones || []).map(d => RETURNS.map(([k]) => /fecha|cuando/.test(k) ? dmy(d[k]) : k === 'resultado' ? d[k] || 'FALTA VALIDAR' : /cajas/.test(k) && d[k] ? +d[k] || d[k] : d[k]))], RETURNS.map(c => c[2]), true]]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = `Comparacion_${r.desde}_a_${r.hasta}.xlsx`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  setText('excelNote', [`Listo: ${r.filas.length} pallets en el Excel.`, r.aviso].filter(Boolean).join(' '));
}

// Arma un .xlsx en el teléfono o la computadora: es un zip sin comprimir con hojas XML. Todo va como texto o número, nunca como fórmula.
function xlsx(sheets) {
  const esc = v => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const col = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26);
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006';
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const files = sheets.map(([, rows, widths, table], n) => [`xl/worksheets/sheet${n + 1}.xml`, `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0">`
    + (table ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : '') + '</sheetView></sheetViews><cols>'
    + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>'
    + rows.map((f, y) => `<row r="${y + 1}">` + f.map((v, x) => v === '' || v == null ? '' : typeof v === 'number' ? `<c r="${col(x)}${y + 1}"><v>${v}</v></c>`
      : `<c r="${col(x)}${y + 1}" t="inlineStr"${y ? '' : ' s="1"'}><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('') + '</row>').join('')
    + '</sheetData>' + (table ? `<autoFilter ref="A1:${col(rows[0].length - 1)}${rows.length}"/>` : '') + '</worksheet>']);
  files.push(['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}styles+xml"/>`
      + sheets.map((s, n) => `<Override PartName="/xl/worksheets/sheet${n + 1}.xml" ContentType="${T}worksheet+xml"/>`).join('') + '</Types>'],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((s, n) => `<sheet name="${esc(s[0])}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships">${sheets.map((s, n) => `<Relationship Id="rId${n + 1}" Type="${R}/worksheet" Target="worksheets/sheet${n + 1}.xml"/>`).join('')}<Relationship Id="rId9" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF41651F"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const enc = new TextEncoder(), parts = [], index = [];
  let at = 0;
  const bytes = (...f) => { const b = new DataView(new ArrayBuffer(f.reduce((a, x) => a + x[0], 0))); let o = 0; f.forEach(([n, v]) => { n === 2 ? b.setUint16(o, v, true) : b.setUint32(o, v, true); o += n; }); return b.buffer; };
  files.forEach(([name, text]) => {
    const n = enc.encode(name), d = enc.encode(text);
    let crc = -1;
    for (const x of d) crc = crcs[(crc ^ x) & 255] ^ (crc >>> 8);
    const meta = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, ~crc >>> 0], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
    parts.push(bytes([4, 0x04034b50], ...meta), n, d);
    index.push(bytes([4, 0x02014b50], [2, 20], ...meta, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), n);
    at += 30 + n.length + d.length;
  });
  const size = index.reduce((a, x) => a + x.byteLength, 0);
  return new Blob([...parts, ...index, bytes([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function refresh() {
  if (!session) return;
  const mine = session;
  let r;
  try { r = await call('resumen', session); }
  catch (e) {
    if (session === mine) setText('alert', 'No se pudo actualizar. Lo que ves puede no estar al día.');
    return;
  }
  if (session !== mine) return;
  freshness(r);
  showCounts(r);
  $('all').hidden = r.ultimos.length < 4;
  const focused = [...$('log').children].findIndex(li => li.contains(document.activeElement));
  $('log').replaceChildren(...r.ultimos.map(record));
  $('noLog').hidden = r.ultimos.length > 0;
  if (focused >= 0) $('log').children[focused]?.firstChild.focus({ preventScroll: true });
}

function openMenu(on) { $('menu').hidden = !on; $('me').setAttribute('aria-expanded', on); }
$('me').addEventListener('click', () => openMenu($('menu').hidden));
document.addEventListener('click', ev => { if (!$('menu').contains(ev.target) && !$('me').contains(ev.target)) openMenu(false); });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('menu').hidden) { openMenu(false); $('me').focus(); } });
[['bell', 'Observaciones'], ['goObs', 'Observaciones'], ['goRevisar', 'Revisar']].forEach(([id, name]) => $(id).addEventListener('click', () => openTab(name)));
$('goDia').addEventListener('click', () => { $('day').value = today(); filter = ''; openTab('Dia'); });
$('all').addEventListener('click', () => {
  const few = $('log').classList.toggle('few');
  $('all').firstChild.textContent = few ? 'Ver todos' : 'Ver menos'; $('all').setAttribute('aria-expanded', !few);
});
// El ícono del campo abre la cámara en vivo; si no está disponible, la foto.
$('scanNow').addEventListener('click', () => ($('openLive').hidden ? $('photo') : $('openLive')).click());
$('scanNow').hidden = !matchMedia('(any-pointer:coarse)').matches;
document.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', next));
$('code').addEventListener('input', () => { fromList = false; });
$('exit').addEventListener('click', () => { fromList = false; next(); logout(); });
setInterval(update, 60000);
document.addEventListener('visibilitychange', update);   // al volver a la app, se pone al día
$('see').addEventListener('change', () => { $('pass').type = $('see').checked ? 'text' : 'password'; });
$('user').focus();
}
