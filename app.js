{
const $ = id => document.getElementById(id);
const VIEWS = ['scan', 'check', 'result'];
const FIELDS = [['TIPO_CAJA', 'Tipo de caja'], ['DESTINO', 'Destino'], ['MARCA', 'Marca'], ['CLIENTE', 'Cliente'],
  ['EXPORTADOR', 'Exportador'], ['VARIEDAD', 'Variedad'], ['CALIBRE', 'Calibre', 1], ['PESO_CAJA', 'Peso caja', 1],
  ['CAJAS', 'Cajas', 1], ['KILOS', 'Kilos del pallet'], ['PLU', 'Etiqueta PLU'], ['CATEGORIA', 'Categoría'], ['ESTADO', 'Estado del pallet'], ['SITUACION', 'Situación']];
const DIFFS = [['TIPO_CAJA', 'Tipo de caja'], ['DESTINO', 'Destino'], ['MARCA', 'Marca'], ['EXPORTADOR', 'Exportador'], ['CLIENTE', 'Cliente'],
  ['VARIEDAD', 'Variedad'], ['CALIBRE', 'Calibre'], ['CAJAS', 'Cajas'], ['PESO_CAJA', 'Peso'], ['FUC', 'FUC'], ['PLU', 'PLU'], ['DANO', 'Con daño'], ['OTRO', 'Otro']];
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
  $('work').hidden = $('side').hidden = $('admin').hidden = $('who').hidden = $('mark').hidden = true;
  $('login').hidden = false;
  // Otra persona puede entrar en el mismo teléfono.
  ['log', 'dayList', 'reviewList'].forEach(i => $(i).replaceChildren());
  ['dayNote', 'reviewNote', 'excelNote'].forEach(i => setText(i, ''));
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
  $('diffs').hidden = $('countBox').hidden = true; $('countNote').textContent = '';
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
  $('admin').hidden = !r.admin;
  if (r.admin) {
    const now = new Date(), today = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    ['day', 'from', 'to'].forEach(i => { $(i).value = today; });
    $('seeDay').click();
  }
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
  const twins = (r.parecidos || []).map(p => `${p.pallet} (${p.cajas} cajas)`).join(', ');
  setText('cTwin', twins && !done ? `Posible lectura doble. ${twins} tiene casi el mismo contenido y nadie lo ha validado. Comprueba que sean pallets distintos.` : '');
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
  if (diffs.includes('CAJAS') && !/^\d+$/.test($('count').value.trim())) throw new Error('Escribe cuántas cajas contaste.');
  const r = await call('validarPallet', session, {
    contadas: diffs.includes('CAJAS') ? $('count').value.trim() : '',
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

$('d_CAJAS').addEventListener('change', () => { $('countBox').hidden = !$('d_CAJAS').checked; if ($('d_CAJAS').checked) $('count').focus(); });
$('count').addEventListener('input', () => {
  const aviso = $('fCheck').querySelector('.err'); if (aviso) aviso.hidden = true;
  const n = $('count').value.trim(), total = current && current.datos ? current.datos.CAJAS : '';
  const d = /^\d+$/.test(n) && /^\d+$/.test(total) ? n - total : null;
  $('countNote').textContent = d === null ? '' : `El sistema dice ${total}. ` + (d ? `${d < 0 ? 'Faltan' : 'Sobran'} ${Math.abs(d)}.` : 'Es la misma cantidad.');
});
// Botones del administrador: el permiso se comprueba en el servidor en cada pedido.
function onAdmin(id, note, busy, work) {
  const btn = $(id), label = btn.textContent;
  btn.addEventListener('click', async () => {
    btn.disabled = true; btn.textContent = busy;
    try { await work(); }
    catch (e) {
      const msg = String(e.message || e).replace(/^(Error: )+/, '');
      if (msg.includes('SESION:')) logout();
      else setText(note, /NetworkError|HTTP|conexi/i.test(msg) ? 'Sin conexión. Intenta otra vez.' : msg);
    } finally { btn.disabled = false; btn.textContent = label; }
  });
}
function item(left, right, detail) {
  const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('small');
  [left, right].forEach(t => { const x = document.createElement('span'); x.textContent = t; b.append(x); });
  s.textContent = detail.filter(Boolean).join(' · ');
  li.append(b, s);
  return li;
}
const dmy = t => t.replace(/^(\d+)-(\d+)-(\d+)/, '$3/$2/$1');

onAdmin('seeDay', 'dayNote', 'Buscando…', async () => {
  const r = await call('delDia', session, $('day').value);
  $('dAll').textContent = r.total; $('dOk').textContent = r.conformes; $('dBad').textContent = r.observados; $('dNone').textContent = r.sinValidar;
  setText('dayNote', [r.aviso, r.total ? '' : 'No hay pallets de ese día.', r.total > r.lista.length ? `Se muestran ${r.lista.length} de ${r.total}. Descarga el Excel para verlos todos.` : ''].filter(Boolean).join(' '));
  $('dayList').replaceChildren(...r.lista.map(p => item(p.pallet, p.resultado, [p.cajas === '' ? '' : p.cajas + ' cajas', p.aparecio && p.aparecio.slice(0, 10) > r.dia && 'apareció en la app el ' + dmy(p.aparecio), p.operario, p.motivo])));
});
onAdmin('review', 'reviewNote', 'Buscando…', async () => {
  const r = await call('porRevisar', session);
  setText('reviewNote', r.total ? `${r.total} sin validar después de ${r.horas} horas.` + (r.dobles ? ` ${r.dobles} con posible lectura doble, al inicio de la lista.` : '')
    + (r.total > r.lista.length ? ` Se muestran ${r.lista.length}.` : '') + (r.aviso ? ' ' + r.aviso : '') : 'No hay pallets pendientes de revisar.');
  $('reviewList').replaceChildren(...r.lista.map(p => item(p.pallet, p.gemelos.length ? 'POSIBLE DOBLE' : 'SIN VALIDAR',
    [p.gemelos.length && 'Se parece a ' + p.gemelos.join(', ') + ', ya validado', p.cajas + ' cajas', p.caja, p.fuc && 'FUC ' + p.fuc, 'desde ' + dmy(p.desde)])));
});

const COLUMNS = [['pallet', 'Pallet', 18], ['resultado', 'Resultado', 14], ['dia', 'Fecha de proceso', 17], ['aparecio', 'Apareció en la app', 18], ['validado', 'Validado', 17], ['operario', 'Validado por', 20],
  ['cajas', 'Cajas sistema', 13], ['validadas', 'Cajas validadas', 14], ['diferencia', 'Diferencia', 11], ['motivo', 'Qué no coincide', 40], ['observacion', 'Observación', 28],
  ['dobles', 'Posible doble de', 22], ['cambios', 'Cambió en el sistema después de validar', 40], ['enSistema', 'Figura en el sistema', 18], ['estado', 'Estado del pallet', 16],
  ['caja', 'Tipo de caja', 24], ['marca', 'Marca', 24], ['plu', 'Etiqueta PLU', 14], ['exportador', 'Exportador', 24], ['cliente', 'Cliente', 20], ['destino', 'Destino', 18],
  ['variedad', 'Variedad', 12], ['calibre', 'Calibre', 10], ['categoria', 'Categoría', 11], ['kilos', 'Kilos', 10], ['fuc', 'FUC', 24]];
onAdmin('excel', 'excelNote', 'Preparando…', async () => {
  setText('excelNote', '');
  const r = await call('comparar', session, $('from').value, $('to').value);
  if (!r.filas.length) return setText('excelNote', ['No hay pallets en esas fechas.', r.aviso].filter(Boolean).join(' '));
  const rows = r.filas.map(f => COLUMNS.map(([k]) => ['dia', 'aparecio', 'validado'].includes(k) ? dmy(f[k]) : f[k]));
  const count = x => r.filas.filter(f => f.resultado === x).length, sum = k => r.filas.reduce((a, f) => a + (f[k] || 0), 0);
  const both = r.filas.filter(f => f.diferencia !== '');
  const ok = count('CONFORME'), none = count('SIN VALIDAR');
  const summary = [['Comparación del sistema con lo validado', ''], ['Desde', dmy(r.desde)], ['Hasta', dmy(r.hasta)], ['Creado', r.creado], ['Datos del sistema recibidos', r.excel], ['', ''],
    ['Pallets', r.filas.length], ['Conformes', ok], ['Observados', r.filas.length - ok - none], ['Sin validar', none], ['Con posible lectura doble', r.filas.filter(f => f.dobles).length], ['', ''],
    ['Cajas en el sistema, todos los pallets', sum('cajas')], ['Cajas en el sistema, solo pallets con cajas validadas', both.reduce((a, f) => a + f.cajas, 0)],
    ['Cajas validadas', both.reduce((a, f) => a + f.validadas, 0)], ['Diferencia', both.reduce((a, f) => a + f.diferencia, 0)], ['', ''],
    ['Incluye los pallets procesados o validados en esas fechas.', ''], ['Apareció en la app no es la hora exacta de lectura: puede ser más tarde si la computadora estaba apagada.', ''], [r.aviso, '']];
  const file = xlsx([['Resumen', summary, [58, 22]], ['Pallets', [COLUMNS.map(c => c[1]), ...rows], COLUMNS.map(c => c[2]), true]]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = `Comparacion_${r.desde}_a_${r.hasta}.xlsx`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  setText('excelNote', [`Listo: ${r.filas.length} pallets en el Excel.`, r.aviso].filter(Boolean).join(' '));
});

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
    if (!u) { const li = document.createElement('li'); li.textContent = 'Aún no hay pallets verificados.'; return li; }
    return item(u.pallet, u.resultado, [u.motivo, u.operario, u.fecha]);
  }));
}

document.querySelectorAll('[data-next]').forEach(b => b.addEventListener('click', next));
$('exit').addEventListener('click', () => { next(); logout(); });
setInterval(refresh, 60000);
$('see').addEventListener('change', () => { $('pass').type = $('see').checked ? 'text' : 'password'; });
$('user').focus();
}
