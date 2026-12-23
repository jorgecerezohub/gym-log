'use strict';
/* ===== Gym Log · lógica de la app (Vanilla JS) =====
   - Datos de texto  -> localStorage  (clave gymlog.v1)
   - Imágenes        -> IndexedDB     (base de datos gymlog-img), con respaldo en localStorage
*/
(function () {

  // ---------- Constantes ----------
  const LS_KEY = 'gymlog.v1';
  const IMG_PREFIX = 'gymlog.img.';
  const DAYS = [
    { key: 'mon', short: 'L', label: 'Lunes' },
    { key: 'tue', short: 'M', label: 'Martes' },
    { key: 'wed', short: 'X', label: 'Miércoles' },
    { key: 'thu', short: 'J', label: 'Jueves' },
    { key: 'fri', short: 'V', label: 'Viernes' },
    { key: 'sat', short: 'S', label: 'Sábado' },
    { key: 'sun', short: 'D', label: 'Domingo' }
  ];
  const DAYKEYS = DAYS.map(d => d.key);
  const JS_DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const MUSCLES = {
    pecho:   { label: 'Pecho',   c: '#3B82F6' },
    espalda: { label: 'Espalda', c: '#06B6D4' },
    hombro:  { label: 'Hombro',  c: '#EC4899' },
    biceps:  { label: 'Bíceps',  c: '#22C55E' },
    triceps: { label: 'Tríceps', c: '#8B5CF6' },
    pierna:  { label: 'Pierna',  c: '#F59E0B' },
    core:    { label: 'Core',    c: '#EF4444' },
    cardio:  { label: 'Cardio',  c: '#14B8A6' },
    otro:    { label: 'Otro',    c: '#9CA3AF' }
  };

  const CATALOG_VERSION = 1;
  // Niveles de actividad del perfil. La recomendación se basa en las pautas de la OMS para adultos.
  const ACTIVITY = {
    sedentario: { label: 'Sedentario (poco o nada de ejercicio)', tip: 'Empieza poco a poco: caminar a diario y 2 días de fuerza por semana. El objetivo es llegar a 150 minutos semanales de actividad moderada.' },
    ligero:     { label: 'Ligero (1-2 días por semana)', tip: 'Intenta llegar a 150-300 minutos semanales de actividad moderada y al menos 2 días de fuerza.' },
    moderado:   { label: 'Moderado (3-4 días por semana)', tip: 'Buen ritmo. Mantén al menos 2 días de fuerza y sube cargas de forma progresiva.' },
    intenso:    { label: 'Intenso (5 o más días por semana)', tip: 'Volumen alto: cuida el sueño y reserva al menos un día de descanso.' }
  };

  // ---------- Utilidades ----------
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = o => JSON.parse(JSON.stringify(o));
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? 0 : n; };
  const todayKey = () => JS_DAY[new Date().getDay()];
  const isoDate = (d) => {
    d = d || new Date();
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  };
  const parseIso = iso => { const p = iso.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const fmtDate = iso => parseIso(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtDateLong = iso => parseIso(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const dayLabel = k => DAYS.find(d => d.key === k).label;
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- Estado ----------
  let state = null;
  let db = null;
  const imgs = {};                 // id de ejercicio -> dataURL (caché en memoria)
  const ui = { tab: 'train', open: {}, notes: {}, sess: {}, search: '', group: '' };
  let selDay = todayKey();
  let edit = null;                 // editor de ejercicio en curso
  let sheetKind = null;            // 'edit' | 'day' | 'pick'
  let pickQuery = '';
  let pickGroup = '';

  function defaultState() {
    const ex = {};
    const add = (id, name, muscle) => { ex[id] = { id: id, name: name, muscle: muscle, notes: '' }; };
    add('press-banca', 'Press banca con barra', 'pecho');
    add('press-inclinado', 'Press inclinado con mancuernas', 'pecho');
    add('aperturas', 'Aperturas en polea', 'pecho');
    add('fondos', 'Fondos en paralelas', 'pecho');
    add('triceps-polea', 'Extensión de tríceps en polea', 'triceps');
    add('press-frances', 'Press francés con barra Z', 'triceps');
    add('sentadilla', 'Sentadilla', 'pierna');
    add('prensa', 'Prensa de piernas', 'pierna');
    add('peso-muerto-rumano', 'Peso muerto rumano', 'pierna');
    add('curl-femoral', 'Curl femoral tumbado', 'pierna');
    add('extension-cuad', 'Extensión de cuádriceps', 'pierna');
    add('gemelos', 'Gemelos de pie', 'pierna');
    add('jalon', 'Jalón al pecho', 'espalda');
    add('remo-barra', 'Remo con barra', 'espalda');
    add('remo-polea', 'Remo en polea baja', 'espalda');
    add('curl-barra-z', 'Curl con barra Z', 'biceps');
    add('curl-martillo', 'Curl martillo', 'biceps');
    add('press-militar', 'Press militar con mancuernas', 'hombro');
    add('elev-laterales', 'Elevaciones laterales', 'hombro');
    addCatalog(ex);
    return {
      v: 1,
      catalog: CATALOG_VERSION,
      profile: { height: '', weight: '', activity: '' },
      exercises: ex,
      days: {
        mon: { name: 'Pecho y Tríceps', ex: ['press-banca', 'press-inclinado', 'aperturas', 'fondos', 'triceps-polea', 'press-frances'] },
        tue: { name: 'Pierna', ex: ['sentadilla', 'prensa', 'peso-muerto-rumano', 'curl-femoral', 'extension-cuad', 'gemelos'] },
        wed: { name: 'Espalda y Bíceps', ex: ['jalon', 'remo-barra', 'remo-polea', 'curl-barra-z', 'curl-martillo'] },
        thu: { name: 'Full Body (recordatorio)', ex: ['sentadilla', 'press-banca', 'remo-barra', 'press-militar'] },
        fri: { name: 'Descanso', ex: [] },
        sat: { name: 'Descanso', ex: [] },
        sun: { name: 'Descanso', ex: [] }
      },
      history: [],
      draft: {}
    };
  }

  // Añade los ejercicios del catálogo que aún no existan (compara por nombre)
  function addCatalog(ex) {
    const names = new Set(Object.keys(ex).map(id => norm(ex[id].name)));
    Object.keys(window.GYM_CATALOG || {}).forEach(muscle => {
      window.GYM_CATALOG[muscle].split('|').forEach(name => {
        if (names.has(norm(name))) return;
        const id = 'c-' + norm(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        ex[id] = { id: id, name: name, muscle: muscle, notes: '' };
        names.add(norm(name));
      });
    });
  }

  function normalize(s) {
    const d = defaultState();
    if (!s || typeof s !== 'object') return d;
    if (!s.exercises || typeof s.exercises !== 'object') s.exercises = {};
    Object.keys(s.exercises).forEach(id => {
      const e = s.exercises[id];
      if (!e || typeof e !== 'object') { delete s.exercises[id]; return; }
      e.id = id;
      e.name = String(e.name || 'Ejercicio');
      e.muscle = MUSCLES[e.muscle] ? e.muscle : 'otro';
      e.notes = String(e.notes || '');
    });
    if (!s.days || typeof s.days !== 'object') s.days = {};
    // Se añade una sola vez: lo que borres después no vuelve a aparecer
    if (s.catalog !== CATALOG_VERSION && window.GYM_CATALOG) {
      addCatalog(s.exercises);
      s.catalog = CATALOG_VERSION;
    }
    const p = (s.profile && typeof s.profile === 'object') ? s.profile : {};
    s.profile = {
      height: String(p.height || ''),
      weight: String(p.weight || ''),
      activity: ACTIVITY[p.activity] ? p.activity : ''
    };
    DAYKEYS.forEach(k => {
      const day = s.days[k];
      if (!day || typeof day !== 'object') { s.days[k] = d.days[k]; return; }
      day.name = String(day.name || d.days[k].name);
      day.ex = Array.isArray(day.ex) ? day.ex.filter(id => s.exercises[id]) : [];
    });
    s.history = Array.isArray(s.history) ? s.history : [];
    s.draft = (s.draft && typeof s.draft === 'object') ? s.draft : {};
    s.v = 1;
    return s;
  }

  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { /* datos corruptos: se parte de cero */ }
    return defaultState();
  }

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { toast('No se pudo guardar: almacenamiento lleno'); }
  }

  // ---------- Imágenes (IndexedDB con respaldo en localStorage) ----------
  function openDb() {
    return new Promise(res => {
      if (!('indexedDB' in window)) return res(null);
      try {
        const r = indexedDB.open('gymlog-img', 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('imgs'); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
        r.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
  }
  function idbTx(mode, fn) {
    return new Promise((res, rej) => {
      const tx = db.transaction('imgs', mode);
      const st = tx.objectStore('imgs');
      fn(st);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  }
  async function imgLoadAll() {
    try {
      if (!db) {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(IMG_PREFIX) === 0) imgs[k.slice(IMG_PREFIX.length)] = localStorage.getItem(k);
        }
        return;
      }
      await new Promise((res, rej) => {
        const tx = db.transaction('imgs', 'readonly');
        const req = tx.objectStore('imgs').openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (c) { imgs[c.key] = c.value; c.continue(); } else res();
        };
        req.onerror = () => rej(req.error);
      });
    } catch (e) { /* sin imágenes: se usan los iconos */ }
  }
  async function imgSave(id, data) {
    imgs[id] = data;
    try {
      if (db) await idbTx('readwrite', st => st.put(data, id));
      else localStorage.setItem(IMG_PREFIX + id, data);
    } catch (e) { toast('No se pudo guardar la imagen'); }
  }
  async function imgDelete(id) {
    delete imgs[id];
    try {
      if (db) await idbTx('readwrite', st => st.delete(id));
      else localStorage.removeItem(IMG_PREFIX + id);
    } catch (e) { /* nada */ }
  }

  // Recorta al centro en cuadrado, reduce y comprime a JPEG (Base64)
  function compressImage(file, size, quality) {
    size = size || 640; quality = quality || 0.78;
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        try {
          const side = Math.min(im.naturalWidth, im.naturalHeight);
          const sx = (im.naturalWidth - side) / 2;
          const sy = (im.naturalHeight - side) / 2;
          const out = Math.min(size, side);
          const c = document.createElement('canvas');
          c.width = c.height = out;
          c.getContext('2d').drawImage(im, sx, sy, side, side, 0, 0, out, out);
          URL.revokeObjectURL(url);
          res(c.toDataURL('image/jpeg', quality));
        } catch (e) { URL.revokeObjectURL(url); rej(e); }
      };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
      im.src = url;
    });
  }

  // Icono SVG minimalista por grupo muscular (se usa cuando no hay foto propia)
  const iconCache = {};
  function iconSvg(muscle) {
    const m = MUSCLES[muscle] || MUSCLES.otro;
    if (iconCache[m.label]) return iconCache[m.label];
    const c = m.c;
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'>" +
      "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='" + c + "' stop-opacity='.38'/><stop offset='1' stop-color='#141418'/></linearGradient></defs>" +
      "<rect width='120' height='120' fill='url(#g)'/>" +
      "<g fill='none' stroke='" + c + "' stroke-width='6' stroke-linecap='round' stroke-linejoin='round'>" +
      "<path d='M38 56h44'/><rect x='24' y='40' width='10' height='32' rx='3'/><rect x='86' y='40' width='10' height='32' rx='3'/><path d='M15 48v16M105 48v16'/></g>" +
      "<text x='60' y='100' text-anchor='middle' font-family='-apple-system,Helvetica,Arial,sans-serif' font-size='11' font-weight='700' letter-spacing='2' fill='" + c + "'>" + m.label.toUpperCase() + "</text></svg>";
    return (iconCache[m.label] = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg));
  }
  // Ilustraciones incluidas de serie (carpeta img/, dibujos esquemáticos propios)
  const BUNDLED = ['press-banca', 'press-inclinado', 'aperturas', 'fondos', 'triceps-polea', 'press-frances', 'sentadilla', 'prensa', 'peso-muerto-rumano', 'curl-femoral', 'extension-cuad', 'gemelos', 'jalon', 'remo-barra', 'remo-polea', 'curl-barra-z', 'curl-martillo', 'press-militar', 'elev-laterales'];
  const defaultImg = ex => BUNDLED.indexOf(ex.id) !== -1 ? 'img/' + ex.id + '.svg' : iconSvg(ex.muscle);
  const imgSrc = ex => imgs[ex.id] || defaultImg(ex);
  const thumbHtml = (ex, cls) => '<div class="sq' + (cls ? ' ' + cls : '') + '"><img src="' + esc(imgSrc(ex)) + '" data-fb="' + esc(iconSvg(ex.muscle)) + '" alt="" loading="lazy" decoding="async"><span class="ov"></span></div>';

  // Icono PNG 180x180 para la pantalla de inicio de iOS
  function makeAppleIcon() {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 180;
      const x = c.getContext('2d');
      x.fillStyle = '#0A0A0C';
      x.fillRect(0, 0, 180, 180);
      x.fillStyle = '#3B82F6';
      const rr = (px, py, w, h, r) => {
        x.beginPath();
        x.moveTo(px + r, py);
        x.arcTo(px + w, py, px + w, py + h, r);
        x.arcTo(px + w, py + h, px, py + h, r);
        x.arcTo(px, py + h, px, py, r);
        x.arcTo(px, py, px + w, py, r);
        x.closePath();
        x.fill();
      };
      rr(34, 62, 20, 56, 7);
      rr(126, 62, 20, 56, 7);
      rr(16, 75, 14, 30, 5);
      rr(150, 75, 14, 30, 5);
      rr(54, 84, 72, 12, 6);
      $('#appleIcon').href = c.toDataURL('image/png');
    } catch (e) { /* se queda el SVG */ }
  }

  // ---------- Series / sesión en curso ----------
  const newSet = () => ({ kg: '', reps: '', done: false, drop: false, drops: [] });
  const hasData = s => (s.kg !== '' && s.kg != null) || (s.reps !== '' && s.reps != null);
  const dropsOf = s => (s.drop && Array.isArray(s.drops)) ? s.drops : [];

  function fmtSet(s) {
    let t = (s.kg || '–') + '×' + (s.reps || '–');
    const dd = dropsOf(s).filter(d => d.kg || d.reps).map(d => (d.kg || '–') + '×' + (d.reps || '–'));
    if (dd.length) t += ' ↓' + dd.join(' ↓');
    return t;
  }

  function lastEntry(exId) {
    for (let i = 0; i < state.history.length; i++) {
      const sess = state.history[i];
      const e = sess.entries.find(x => x.exId === exId);
      if (e) {
        const sets = e.sets.filter(hasData);
        if (sets.length) return { date: sess.date, sets: sets };
      }
    }
    return null;
  }

  function bestSet(sets) {
    let best = null;
    sets.forEach(s => {
      if (!best || num(s.kg) > num(best.kg) || (num(s.kg) === num(best.kg) && num(s.reps) > num(best.reps))) best = s;
    });
    return best;
  }

  function draftHasData(dk) {
    const d = state.draft[dk];
    if (!d) return false;
    return state.days[dk].ex.some(id => d.entries[id] && d.entries[id].sets.some(hasData));
  }

  function getDraft(dk, create) {
    let d = state.draft[dk];
    if (d && d.date !== isoDate() && !draftHasData(dk)) d.date = isoDate();
    if (!d && create) d = state.draft[dk] = { date: isoDate(), entries: {} };
    return d || null;
  }

  function getEntry(dk, exId, create) {
    const d = getDraft(dk, create);
    if (!d) return null;
    let e = d.entries[exId];
    if (!e && create) {
      const last = lastEntry(exId);
      const n = last ? Math.max(1, last.sets.length) : 3;
      e = d.entries[exId] = { sets: Array.from({ length: n }, newSet) };
    }
    return e || null;
  }

  function daysOf(exId) { return DAYKEYS.filter(k => state.days[k].ex.indexOf(exId) !== -1); }

  function sessionVolume(sess) {
    let v = 0;
    sess.entries.forEach(e => e.sets.forEach(s => {
      v += num(s.kg) * num(s.reps);
      dropsOf(s).forEach(d => { v += num(d.kg) * num(d.reps); });
    }));
    return Math.round(v);
  }

  // ---------- Render principal ----------
  function render(resetScroll) {
    const view = $('#view');
    const st = resetScroll ? 0 : view.scrollTop;
    let html = '';
    if (ui.tab === 'train') {
      $('#title').textContent = 'Entrenar';
      $('#sub').textContent = cap(new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
      html = renderTrain();
    } else if (ui.tab === 'exercises') {
      $('#title').textContent = 'Ejercicios';
      $('#sub').textContent = plural(Object.keys(state.exercises).length, 'ejercicio', 'ejercicios') + ' en tu biblioteca';
      html = renderExercises();
    } else if (ui.tab === 'profile') {
      $('#title').textContent = 'Perfil';
      $('#sub').textContent = 'Tus datos y tu IMC';
      html = renderProfile();
    } else {
      $('#title').textContent = 'Historial';
      $('#sub').textContent = plural(state.history.length, 'sesión guardada', 'sesiones guardadas');
      html = renderHistory();
    }
    view.innerHTML = html;
    view.scrollTop = st;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
  }

  // ----- Pestaña Entrenar -----
  function renderTrain() {
    const dk = selDay;
    const day = state.days[dk];
    const today = todayKey();
    let h = '<div class="daybar">' + DAYS.map(d =>
      '<button class="daychip' + (d.key === dk ? ' on' : '') + (d.key === today ? ' today' : '') + '" data-act="sel-day" data-day="' + d.key + '" aria-label="' + d.label + '">' + d.short + '</button>'
    ).join('') + '</div>';

    h += '<div class="day-head"><div><h2>' + esc(day.name) + '</h2><p class="muted">' + dayLabel(dk) + ' · ' + plural(day.ex.length, 'ejercicio', 'ejercicios') + '</p></div>' +
      '<button class="btn small ghost" data-act="edit-day">Editar día</button></div>';

    const draft = state.draft[dk];
    if (draft && draft.date !== isoDate() && draftHasData(dk)) {
      h += '<div class="notice">Sesión sin terminar del ' + esc(fmtDate(draft.date)) + '. Al terminarla se guardará con esa fecha.</div>';
    }

    if (!day.ex.length) h += '<div class="empty">Sin ejercicios en este día.</div>';
    h += day.ex.map(id => exCard(dk, id)).join('');
    h += '<button class="btn ghost block" data-act="add-to-day">＋ Añadir ejercicio</button>';

    const has = draftHasData(dk);
    h += '<div class="finish"><button class="btn primary block" data-act="finish"' + (has ? '' : ' disabled') + '>Terminar entrenamiento</button>' +
      (has ? '<button class="linkbtn" data-act="discard">Descartar sesión</button>' : '') + '</div>';
    return h;
  }

  function lastLine(last) {
    if (!last) return '<div class="last none">Sin registro previo</div>';
    let h = '<div class="last"><span>Última · ' + esc(fmtDate(last.date)) + ':</span>' +
      last.sets.map(s => '<span class="pill">' + esc(fmtSet(s)) + '</span>').join('');
    if (last.sets.length > 1) {
      const b = bestSet(last.sets);
      h += '<span class="pill best">Mejor ' + esc((b.kg || '–') + '×' + (b.reps || '–')) + '</span>';
    }
    return h + '</div>';
  }

  function exCard(dk, id) {
    const ex = state.exercises[id];
    if (!ex) return '';
    const entry = getEntry(dk, id, true);
    const last = lastEntry(id);
    const open = !!ui.open[id];
    const done = entry.sets.filter(s => s.done).length;

    let h = '<article class="card ex' + (open ? ' open' : '') + '" data-ex="' + id + '">';
    h += '<div class="ex-head" data-act="toggle-ex">' +
      '<div class="thumb">' + thumbHtml(ex) + '</div>' +
      '<div class="ex-main"><h3>' + esc(ex.name) + '</h3>' + lastLine(last) +
      ((!open && ex.notes) ? '<div class="notepreview">Nota: ' + esc(ex.notes.replace(/\s+/g, ' ')) + '</div>' : '') + '</div>' +
      '<div class="ex-side"><span class="prog' + (done && done === entry.sets.length ? ' ok' : '') + '">' + done + '/' + entry.sets.length + '</span><span class="chev">›</span></div></div>';

    if (open) {
      const notesOpen = !!ui.notes[id];
      h += '<div class="ex-body">';
      h += '<div class="notes"><button class="notes-toggle" data-act="toggle-notes">Notas' + (ex.notes ? ' <i class="dot"></i>' : '') + '<span class="chev">' + (notesOpen ? '▾' : '▸') + '</span></button>' +
        (notesOpen
          ? '<textarea data-f="notes" rows="3" placeholder="Ajustes de máquina, sensaciones, molestias… (ej: sillín al 4, usar muñequeras)">' + esc(ex.notes) + '</textarea>'
          : (ex.notes ? '<p class="note-text">' + esc(ex.notes) + '</p>' : '')) +
        '</div>';
      h += '<div class="sets-head"><span>#</span><span>Peso (kg)</span><span>Reps</span><span>Drop</span><span>OK</span></div>';
      h += entry.sets.map((s, i) => setHtml(s, i, last && last.sets[i])).join('');
      h += '<div class="ex-actions">' +
        '<button class="btn small" data-act="add-set">＋ Serie</button>' +
        '<button class="btn small ghost" data-act="del-set">− Serie</button>' +
        '<span class="spacer"></span>' +
        '<button class="btn small ghost" data-act="edit-ex">Editar</button>' +
        '<button class="btn small danger" data-act="remove-from-day">Quitar</button></div>';
      h += '</div>';
    }
    return h + '</article>';
  }

  function setHtml(s, i, prev) {
    const pk = (prev && prev.kg !== '') ? esc(prev.kg) : 'kg';
    const pr = (prev && prev.reps !== '') ? esc(prev.reps) : 'reps';
    let h = '<div class="setwrap" data-i="' + i + '"><div class="set' + (s.done ? ' done' : '') + '">' +
      '<span class="set-n">' + (i + 1) + '</span>' +
      '<input type="text" class="num" data-f="kg" inputmode="decimal" autocomplete="off" autocorrect="off" placeholder="' + pk + '" value="' + esc(s.kg) + '" aria-label="Peso en kg">' +
      '<input type="text" class="num" data-f="reps" inputmode="decimal" autocomplete="off" autocorrect="off" placeholder="' + pr + '" value="' + esc(s.reps) + '" aria-label="Repeticiones">' +
      '<button class="drop-btn' + (s.drop ? ' on' : '') + '" data-act="toggle-drop" aria-pressed="' + (s.drop ? 'true' : 'false') + '">Drop</button>' +
      '<button class="check' + (s.done ? ' on' : '') + '" data-act="toggle-done" aria-label="Serie completada"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>' +
      '</div>';
    if (s.drop) {
      h += '<div class="drops">' + s.drops.map((d, k) =>
        '<div class="drop-row" data-d="' + k + '"><span class="arrow">↳</span>' +
        '<input type="text" class="num" data-f="kg" inputmode="decimal" autocomplete="off" placeholder="Peso bajado (kg)" value="' + esc(d.kg) + '" aria-label="Peso bajado en kg">' +
        '<input type="text" class="num" data-f="reps" inputmode="decimal" autocomplete="off" placeholder="Reps extra" value="' + esc(d.reps) + '" aria-label="Repeticiones extra">' +
        '<button class="mini" data-act="del-drop" aria-label="Quitar drop">✕</button></div>'
      ).join('') + '<button class="linkbtn" data-act="add-drop">＋ Encadenar otro drop</button></div>';
    }
    return h + '</div>';
  }

  // ----- Pestaña Ejercicios -----
  function renderExercises() {
    return '<div class="search"><input type="search" id="exsearch" placeholder="Buscar ejercicio o grupo" value="' + esc(ui.search) + '" autocomplete="off"></div>' +
      '<button class="btn primary block" data-act="new-ex">＋ Nuevo ejercicio</button>' +
      groupChips(ui.group, 'ex-group') +
      '<div id="exlist">' + exListHtml() + '</div>';
  }

  function groupChips(active, act) {
    return '<div class="chips filter">' + [''].concat(Object.keys(MUSCLES)).map(m =>
      '<button class="chip' + (m === active ? ' on' : '') + '" data-act="' + act + '" data-group="' + m + '">' + (m ? MUSCLES[m].label : 'Todos') + '</button>'
    ).join('') + '</div>';
  }

  function exListHtml() {
    const q = norm(ui.search);
    const ids = Object.keys(state.exercises).filter(id => {
      const e = state.exercises[id];
      if (ui.group && e.muscle !== ui.group) return false;
      return norm(e.name).indexOf(q) !== -1 || norm(MUSCLES[e.muscle].label).indexOf(q) !== -1;
    });
    if (!ids.length) return '<div class="empty">No hay ejercicios que coincidan.</div>';
    let h = '';
    Object.keys(MUSCLES).forEach(m => {
      const group = ids.filter(id => state.exercises[id].muscle === m)
        .sort((a, b) => state.exercises[a].name.localeCompare(state.exercises[b].name, 'es'));
      if (!group.length) return;
      h += '<h4 class="grp">' + MUSCLES[m].label + '</h4>';
      h += group.map(id => {
        const e = state.exercises[id];
        const dd = daysOf(id);
        return '<button class="card row" data-act="edit-ex" data-ex="' + id + '">' + thumbHtml(e) +
          '<div class="grow"><b>' + esc(e.name) + '</b><div class="dayrow">' +
          (dd.length ? dd.map(k => '<i class="dchip">' + DAYS.find(d => d.key === k).short + '</i>').join('') : 'Sin día asignado') +
          '</div></div><span class="chev">›</span></button>';
      }).join('');
    });
    return h;
  }

  // ----- Pestaña Historial -----
  function renderHistory() {
    let h = '';
    if (!state.history.length) {
      h += '<div class="empty">Aún no hay sesiones. Registra series en «Entrenar» y pulsa «Terminar entrenamiento».</div>';
    } else {
      h += state.history.map(sess => {
        const open = !!ui.sess[sess.id];
        let c = '<article class="card sess' + (open ? ' open' : '') + '" data-sess="' + sess.id + '">' +
          '<div class="sess-head" data-act="toggle-sess"><div class="grow"><h3>' + esc(cap(fmtDateLong(sess.date))) + '</h3>' +
          '<p>' + esc(sess.dayName) + ' · ' + plural(sess.entries.length, 'ejercicio', 'ejercicios') + ' · ' + sessionVolume(sess).toLocaleString('es-ES') + ' kg</p></div>' +
          '<span class="chev">›</span></div>';
        if (open) {
          c += sess.entries.map(e =>
            '<div class="sess-ex"><b>' + esc(e.name) + '</b><div class="last">' +
            e.sets.map(s => '<span class="pill">' + esc(fmtSet(s)) + (s.done ? ' ✓' : '') + '</span>').join('') + '</div></div>'
          ).join('');
          c += '<button class="btn small danger" data-act="del-sess" style="margin-top:10px">Eliminar sesión</button>';
        }
        return c + '</article>';
      }).join('');
    }
    h += '<section class="card settings"><h3>Copia de seguridad</h3>' +
      '<p>Todo se guarda solo en este iPhone. Exporta una copia (incluye fotos) para guardarla en Archivos o pasar tus datos a otro móvil.</p>' +
      '<div class="btnrow"><button class="btn" data-act="export">Exportar copia (JSON)</button>' +
      '<label class="btn" for="importFile">Importar copia (JSON)</label></div>' +
      '<input type="file" id="importFile" class="vh" accept="application/json,.json"></section>';
    h += '<section class="card settings"><h3>Zona de peligro</h3><p>Borra rutina, historial, notas, fotos y perfil de este dispositivo.</p>' +
      '<button class="btn danger block" data-act="wipe">Borrar todos los datos</button></section>';
    return h;
  }

  // ----- Pestaña Perfil -----
  function bmiHtml() {
    const cm = num(state.profile.height);
    const kg = num(state.profile.weight);
    if (cm < 100 || cm > 250 || kg < 30 || kg > 300) {
      return '<div class="empty">Introduce una altura (100-250 cm) y un peso (30-300 kg) para calcular tu IMC.</div>';
    }
    // Se clasifica el valor ya redondeado para que coincida con lo que se ve
    const bmi = Math.round(kg / Math.pow(cm / 100, 2) * 10) / 10;
    const cat = bmi < 18.5 ? ['Bajo peso', '#06B6D4'] : bmi < 25 ? ['Peso normal', '#22C55E'] : bmi < 30 ? ['Sobrepeso', '#F59E0B'] : ['Obesidad', '#EF4444'];
    const fmt = n => n.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const m2 = Math.pow(cm / 100, 2);
    const act = ACTIVITY[state.profile.activity];
    return '<section class="card bmi"><p>Tu IMC</p><b style="color:' + cat[1] + '">' + fmt(bmi) + '</b><h3 style="color:' + cat[1] + '">' + cat[0] + '</h3>' +
      '<p>Peso normal para tu altura: ' + fmt(18.5 * m2) + ' a ' + fmt(24.9 * m2) + ' kg</p></section>' +
      '<section class="card settings"><h3>Recomendación</h3><p>' + (act ? esc(act.tip) : 'Elige tu nivel de actividad para ver una recomendación.') + '</p></section>' +
      '<p class="muted small-note">El IMC es orientativo, para adultos, y no distingue músculo de grasa. No sustituye a un profesional sanitario.</p>';
  }

  function renderProfile() {
    const p = state.profile;
    const field = (id, key, label, ph) => '<div class="fld"><label for="' + id + '">' + label + '</label><input type="text" id="' + id + '" data-profile="' + key + '" inputmode="decimal" autocomplete="off" maxlength="5" placeholder="' + ph + '" value="' + esc(p[key]) + '"></div>';
    return '<section class="card">' +
      field('pfHeight', 'height', 'Altura (cm)', 'Ej: 175') +
      field('pfWeight', 'weight', 'Peso (kg)', 'Ej: 72,5') +
      '<div class="fld"><label for="pfActivity">Nivel de actividad</label><select id="pfActivity" data-profile="activity"><option value="">Selecciona…</option>' +
      Object.keys(ACTIVITY).map(k => '<option value="' + k + '"' + (k === p.activity ? ' selected' : '') + '>' + ACTIVITY[k].label + '</option>').join('') +
      '</select></div></section><div id="bmiOut">' + bmiHtml() + '</div>';
  }

  // ---------- Hojas modales ----------
  function openSheet(kind) {
    sheetKind = kind;
    renderSheet();
    $('#sheetWrap').hidden = false;
    $('#sheet').scrollTop = 0;
  }
  function closeSheet() {
    sheetKind = null;
    edit = null;
    $('#sheetWrap').hidden = true;
    $('#sheet').innerHTML = '';
    render();
  }
  function renderSheet() {
    const s = $('#sheet');
    if (sheetKind === 'edit') s.innerHTML = editorHtml();
    else if (sheetKind === 'day') s.innerHTML = daySheetHtml();
    else if (sheetKind === 'pick') s.innerHTML = pickHtml();
  }

  // --- Editor de ejercicio ---
  function openExEditor(id, presetDays) {
    const ex = id ? state.exercises[id] : null;
    edit = {
      id: id || null,
      name: ex ? ex.name : '',
      muscle: ex ? ex.muscle : 'otro',
      notes: ex ? ex.notes : '',
      days: id ? daysOf(id) : (presetDays || []).slice(),
      img: undefined // undefined = sin cambios, null = quitar, string = nueva foto
    };
    openSheet('edit');
  }
  function editorImgSrc() {
    if (typeof edit.img === 'string') return edit.img;
    if (edit.img !== null && edit.id && imgs[edit.id]) return imgs[edit.id];
    if (edit.id && state.exercises[edit.id]) return defaultImg(state.exercises[edit.id]);
    return iconSvg(edit.muscle);
  }
  function editorHtml() {
    return '<div class="sheet-h"><h3>' + (edit.id ? 'Editar ejercicio' : 'Nuevo ejercicio') + '</h3><button class="x" data-act="close-sheet" aria-label="Cerrar">✕</button></div>' +
      '<div class="ed-img"><div class="sq big"><img id="edImg" src="' + esc(editorImgSrc()) + '" alt=""><span class="ov"></span></div>' +
      '<div class="ed-img-btns"><label class="btn small" for="fileImg">Subir / reemplazar foto</label>' +
      '<input type="file" id="fileImg" class="vh" accept="image/*">' +
      '<button class="btn small ghost" data-act="ed-img-clear">Quitar mi foto</button></div></div>' +
      '<div class="fld"><label for="edName">Nombre</label><input type="text" id="edName" value="' + esc(edit.name) + '" maxlength="60" autocomplete="off" placeholder="Ej: Press banca con barra"></div>' +
      '<div class="fld"><label for="edMuscle">Grupo muscular</label><select id="edMuscle">' +
      Object.keys(MUSCLES).map(m => '<option value="' + m + '"' + (m === edit.muscle ? ' selected' : '') + '>' + MUSCLES[m].label + '</option>').join('') + '</select></div>' +
      '<div class="fld"><span>Días de la rutina</span><div class="chips">' +
      DAYS.map(d => '<button class="chip' + (edit.days.indexOf(d.key) !== -1 ? ' on' : '') + '" data-act="ed-day" data-day="' + d.key + '">' + d.label.slice(0, 3) + '</button>').join('') + '</div></div>' +
      '<div class="fld"><label for="edNotes">Notas (ajustes, sensaciones, molestias)</label><textarea id="edNotes" rows="3" placeholder="Ej: sillín al 4, usar muñequeras">' + esc(edit.notes) + '</textarea></div>' +
      '<button class="btn primary block" data-act="ed-save">Guardar</button>' +
      (edit.id ? '<button class="btn danger block" data-act="ed-delete">Eliminar ejercicio</button>' : '') +
      '<button class="btn ghost block" data-act="close-sheet">Cancelar</button>';
  }
  async function saveEditor() {
    const name = $('#edName').value.trim();
    if (!name) { toast('Ponle un nombre al ejercicio'); return; }
    edit.name = name;
    edit.notes = $('#edNotes').value;
    let id = edit.id;
    if (!id) {
      id = uid();
      state.exercises[id] = { id: id, name: name, muscle: edit.muscle, notes: edit.notes };
    } else {
      Object.assign(state.exercises[id], { name: name, muscle: edit.muscle, notes: edit.notes });
    }
    DAYKEYS.forEach(k => {
      const list = state.days[k].ex;
      const has = list.indexOf(id) !== -1;
      const want = edit.days.indexOf(k) !== -1;
      if (want && !has) list.push(id);
      if (!want && has) state.days[k].ex = list.filter(x => x !== id);
    });
    if (edit.img === null) await imgDelete(id);
    else if (typeof edit.img === 'string') await imgSave(id, edit.img);
    save();
    toast('Ejercicio guardado');
    closeSheet();
  }
  async function deleteExercise() {
    const id = edit.id;
    if (!id || !confirm('¿Eliminar «' + state.exercises[id].name + '» de la app? El historial se conserva.')) return;
    DAYKEYS.forEach(k => {
      state.days[k].ex = state.days[k].ex.filter(x => x !== id);
      const d = state.draft[k];
      if (d) delete d.entries[id];
    });
    delete state.exercises[id];
    await imgDelete(id);
    save();
    closeSheet();
  }

  // --- Editor de día ---
  function daySheetHtml() {
    const day = state.days[selDay];
    return '<div class="sheet-h"><h3>Editar ' + dayLabel(selDay).toLowerCase() + '</h3><button class="x" data-act="close-sheet" aria-label="Cerrar">✕</button></div>' +
      '<div class="fld"><label for="dayName">Nombre del día</label><input type="text" id="dayName" value="' + esc(day.name) + '" maxlength="40" autocomplete="off"></div>' +
      '<div class="fld"><span>Ejercicios (orden de la sesión)</span>' +
      (day.ex.length ? day.ex.map((id, k) => {
        const e = state.exercises[id];
        return '<div class="row card2" data-ex="' + id + '">' + thumbHtml(e, 'xs') + '<b class="grow">' + esc(e.name) + '</b>' +
          '<button class="mini" data-act="day-up"' + (k === 0 ? ' disabled' : '') + ' aria-label="Subir">↑</button>' +
          '<button class="mini" data-act="day-down"' + (k === day.ex.length - 1 ? ' disabled' : '') + ' aria-label="Bajar">↓</button>' +
          '<button class="mini" data-act="remove-from-day" aria-label="Quitar">✕</button></div>';
      }).join('') : '<div class="empty">Sin ejercicios</div>') + '</div>' +
      '<button class="btn ghost block" data-act="add-to-day">＋ Añadir ejercicio</button>' +
      '<button class="btn primary block" data-act="close-sheet">Listo</button>';
  }

  // --- Selector para añadir ejercicios a un día ---
  function pickHtml() {
    return '<div class="sheet-h"><h3>Añadir a ' + esc(dayLabel(selDay).toLowerCase()) + '</h3><button class="x" data-act="close-sheet" aria-label="Cerrar">✕</button></div>' +
      '<div class="search"><input type="search" id="pickq" placeholder="Buscar…" value="' + esc(pickQuery) + '" autocomplete="off"></div>' +
      groupChips(pickGroup, 'pick-group') +
      '<div id="picklist">' + pickListHtml() + '</div>' +
      '<button class="btn ghost block" data-act="new-ex-for-day">＋ Crear ejercicio nuevo</button>' +
      '<button class="btn primary block" data-act="close-sheet">Listo</button>';
  }
  function pickListHtml() {
    const q = norm(pickQuery);
    const inDay = state.days[selDay].ex;
    const ids = Object.keys(state.exercises)
      .filter(id => inDay.indexOf(id) === -1 && (!pickGroup || state.exercises[id].muscle === pickGroup) && (norm(state.exercises[id].name).indexOf(q) !== -1 || norm(MUSCLES[state.exercises[id].muscle].label).indexOf(q) !== -1))
      .sort((a, b) => state.exercises[a].name.localeCompare(state.exercises[b].name, 'es'));
    if (!ids.length) return '<div class="empty">No hay más ejercicios disponibles.</div>';
    return ids.map(id => {
      const e = state.exercises[id];
      return '<button class="card row" data-act="pick-ex" data-ex="' + id + '">' + thumbHtml(e) +
        '<div class="grow"><b>' + esc(e.name) + '</b><div class="dayrow">' + MUSCLES[e.muscle].label + '</div></div><span class="chev">＋</span></button>';
    }).join('');
  }

  // ---------- Terminar / descartar sesión ----------
  function finishSession() {
    const dk = selDay;
    const d = getDraft(dk, false);
    if (!d) return;
    const entries = [];
    state.days[dk].ex.forEach(id => {
      const e = d.entries[id];
      if (!e) return;
      const sets = e.sets.filter(hasData).map(s => ({
        kg: String(s.kg), reps: String(s.reps), done: !!s.done, drop: !!s.drop,
        drops: dropsOf(s).filter(x => x.kg || x.reps).map(x => ({ kg: String(x.kg), reps: String(x.reps) }))
      }));
      sets.forEach(s => { if (!s.drops.length) s.drop = false; });
      if (sets.length) entries.push({ exId: id, name: state.exercises[id].name, sets: sets });
    });
    if (!entries.length) { toast('No hay series con datos'); return; }
    state.history.push({ id: uid(), ts: Date.now(), date: d.date, dayKey: dk, dayName: state.days[dk].name, entries: entries });
    state.history.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0)));
    delete state.draft[dk];
    ui.open = {};
    save();
    toast('Entrenamiento guardado');
    render(true);
  }

  // ---------- Copia de seguridad ----------
  async function exportData() {
    const payload = { app: 'gymlog', version: 1, exportedAt: new Date().toISOString(), data: state, images: imgs };
    const json = JSON.stringify(payload);
    const name = 'gymlog-copia-' + isoDate() + '.json';
    try {
      const file = new File([json], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Copia de Gym Log' });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Copia exportada');
  }

  async function importData(file) {
    try {
      const txt = await file.text();
      const p = JSON.parse(txt);
      const data = (p && p.data) ? p.data : p;
      if (!data || typeof data !== 'object' || !data.exercises || !data.days) throw new Error('formato');
      if (!confirm('Esto reemplazará TODOS los datos actuales por los de la copia. ¿Continuar?')) return;
      const newImgs = (p && p.images && typeof p.images === 'object') ? p.images : {};
      for (const id of Object.keys(imgs)) await imgDelete(id);
      state = normalize(data);
      for (const id of Object.keys(newImgs)) {
        const d = newImgs[id];
        if (state.exercises[id] && typeof d === 'string' && d.indexOf('data:image/') === 0) await imgSave(id, d);
      }
      save();
      selDay = todayKey();
      ui.open = {}; ui.notes = {}; ui.sess = {};
      toast('Copia importada');
      render(true);
    } catch (e) {
      toast('Archivo no válido');
    }
  }

  async function wipeAll() {
    if (!confirm('¿Borrar TODOS los datos de la app en este dispositivo? No se puede deshacer.')) return;
    if (!confirm('Última confirmación: se perderán rutina, historial, notas, fotos y perfil.')) return;
    for (const id of Object.keys(imgs)) await imgDelete(id);
    state = defaultState();
    save();
    selDay = todayKey();
    ui.open = {}; ui.notes = {}; ui.sess = {};
    toast('Datos borrados');
    render(true);
  }

  // ---------- Eventos ----------
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const card = el.closest('[data-ex]');
    const exId = el.dataset.ex || (card && card.dataset.ex);
    const row = el.closest('[data-i]');
    const i = row ? +row.dataset.i : -1;
    const drow = el.closest('[data-d]');
    const di = drow ? +drow.dataset.d : -1;
    const dk = selDay;

    switch (act) {
      case 'tab':
        ui.tab = el.dataset.tab;
        render(true);
        break;
      case 'sel-day':
        selDay = el.dataset.day;
        render(true);
        break;
      case 'toggle-ex':
        ui.open[exId] = !ui.open[exId];
        render();
        break;
      case 'toggle-notes':
        ui.notes[exId] = !ui.notes[exId];
        render();
        break;
      case 'add-set': {
        getEntry(dk, exId, true).sets.push(newSet());
        save(); render();
        break;
      }
      case 'del-set': {
        const en = getEntry(dk, exId, true);
        if (en.sets.length <= 1) { toast('Debe quedar al menos una serie'); break; }
        const lastSet = en.sets[en.sets.length - 1];
        if (hasData(lastSet) && !confirm('Quitar la última serie con sus datos?')) break;
        en.sets.pop();
        save(); render();
        break;
      }
      case 'toggle-drop': {
        const s = getEntry(dk, exId, true).sets[i];
        s.drop = !s.drop;
        if (s.drop && !s.drops.length) s.drops.push({ kg: '', reps: '' });
        save(); render();
        break;
      }
      case 'add-drop': {
        getEntry(dk, exId, true).sets[i].drops.push({ kg: '', reps: '' });
        save(); render();
        break;
      }
      case 'del-drop': {
        const s = getEntry(dk, exId, true).sets[i];
        s.drops.splice(di, 1);
        if (!s.drops.length) s.drop = false;
        save(); render();
        break;
      }
      case 'toggle-done': {
        const s = getEntry(dk, exId, true).sets[i];
        s.done = !s.done;
        save(); render();
        break;
      }
      case 'edit-ex':
        openExEditor(exId);
        break;
      case 'new-ex':
        openExEditor(null, []);
        break;
      case 'new-ex-for-day':
        openExEditor(null, [selDay]);
        break;
      case 'remove-from-day': {
        if (!confirm('¿Quitar «' + state.exercises[exId].name + '» de este día? Sigue disponible en Ejercicios.')) break;
        state.days[dk].ex = state.days[dk].ex.filter(x => x !== exId);
        if (state.draft[dk]) delete state.draft[dk].entries[exId];
        save();
        if (sheetKind === 'day') renderSheet();
        render();
        break;
      }
      case 'edit-day':
        openSheet('day');
        break;
      case 'day-up':
      case 'day-down': {
        const list = state.days[dk].ex;
        const k = list.indexOf(exId);
        const t = act === 'day-up' ? k - 1 : k + 1;
        if (k < 0 || t < 0 || t >= list.length) break;
        const tmp = list[k]; list[k] = list[t]; list[t] = tmp;
        save(); renderSheet();
        break;
      }
      case 'add-to-day':
        pickQuery = '';
        pickGroup = '';
        openSheet('pick');
        break;
      case 'ex-group':
        ui.group = el.dataset.group;
        const x = el.parentNode.scrollLeft;
        render();
        $('.chips.filter').scrollLeft = x;
        break;
      case 'pick-group':
        pickGroup = el.dataset.group;
        el.parentNode.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === el));
        $('#picklist').innerHTML = pickListHtml();
        break;
      case 'pick-ex':
        if (state.days[dk].ex.indexOf(exId) === -1) state.days[dk].ex.push(exId);
        save();
        $('#picklist').innerHTML = pickListHtml();
        toast('Añadido');
        break;
      case 'finish':
        finishSession();
        break;
      case 'discard':
        if (confirm('¿Descartar los datos de esta sesión sin guardarla?')) {
          delete state.draft[dk];
          save(); render();
        }
        break;
      case 'toggle-sess': {
        const sid = el.closest('[data-sess]').dataset.sess;
        ui.sess[sid] = !ui.sess[sid];
        render();
        break;
      }
      case 'del-sess': {
        const sid = el.closest('[data-sess]').dataset.sess;
        if (confirm('¿Eliminar esta sesión del historial?')) {
          state.history = state.history.filter(s => s.id !== sid);
          save(); render();
        }
        break;
      }
      case 'export':
        exportData();
        break;
      case 'wipe':
        wipeAll();
        break;
      case 'close-sheet':
        closeSheet();
        break;
      case 'ed-day': {
        const k = el.dataset.day;
        const p = edit.days.indexOf(k);
        if (p === -1) edit.days.push(k); else edit.days.splice(p, 1);
        el.classList.toggle('on', p === -1);
        break;
      }
      case 'ed-img-clear':
        edit.img = null;
        $('#edImg').src = editorImgSrc();
        break;
      case 'ed-save':
        saveEditor();
        break;
      case 'ed-delete':
        deleteExercise();
        break;
    }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.profile) {
      state.profile[t.dataset.profile] = t.value;
      save();
      $('#bmiOut').innerHTML = bmiHtml();
      return;
    }
    if (t.id === 'exsearch') { ui.search = t.value; $('#exlist').innerHTML = exListHtml(); return; }
    if (t.id === 'pickq') { pickQuery = t.value; $('#picklist').innerHTML = pickListHtml(); return; }
    if (t.id === 'dayName') { state.days[selDay].name = t.value.trim() ? t.value : state.days[selDay].name; save(); return; }
    if (t.id === 'edName') { if (edit) edit.name = t.value; return; }
    if (t.id === 'edNotes') { if (edit) edit.notes = t.value; return; }

    const f = t.dataset.f;
    if (!f) return;
    const card = t.closest('[data-ex]');
    if (!card) return;
    const exId = card.dataset.ex;
    if (f === 'notes') {
      state.exercises[exId].notes = t.value;
      save();
      return;
    }
    const wrap = t.closest('[data-i]');
    if (!wrap) return;
    const s = getEntry(selDay, exId, true).sets[+wrap.dataset.i];
    const dr = t.closest('[data-d]');
    if (dr) s.drops[+dr.dataset.d][f] = t.value;
    else s[f] = t.value;
    save();
    const fin = $('[data-act="finish"]');
    if (fin) fin.disabled = !draftHasData(selDay);
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'edMuscle' && edit) {
      edit.muscle = t.value;
      const hasCustom = typeof edit.img === 'string' || (edit.img !== null && edit.id && imgs[edit.id]);
      if (!hasCustom) $('#edImg').src = editorImgSrc();
    } else if (t.id === 'fileImg' && edit) {
      const f = t.files && t.files[0];
      if (f) {
        compressImage(f).then(d => { edit.img = d; $('#edImg').src = d; })
          .catch(() => toast('No se pudo leer la imagen'));
      }
      t.value = '';
    } else if (t.id === 'importFile') {
      const f = t.files && t.files[0];
      if (f) importData(f);
      t.value = '';
    }
  });

  // Si una foto no carga (por ejemplo sin conexión la primera vez), se usa el icono
  document.addEventListener('error', e => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.dataset.fb && t.src !== t.dataset.fb) t.src = t.dataset.fb;
  }, true);

  // Oculta la barra inferior mientras el teclado está abierto
  document.addEventListener('focusin', e => {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) document.body.classList.add('kb');
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) document.body.classList.remove('kb');
    }, 60);
  });

  // ---------- Arranque ----------
  async function init() {
    db = await openDb();
    await imgLoadAll();
    state = load();
    save();
    makeAppleIcon();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    render(true);
  }
  init();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
