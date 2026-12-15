/* Workout Logger — offline-first PWA. Vanilla JS, no dependencies. */
(function () {
  'use strict';

  // ---------- Constants ----------
  const STORAGE_KEY = 'workoutLogger.v1';
  const CUSTOM_VALUE = '__custom__';
  const DAY_MS = 24 * 60 * 60 * 1000;
  const EXPORT_NAG_MS = 3 * DAY_MS;
  const EXERCISES = [
    'pushups',
    'weighted pushups',
    'seated row',
    'chest supported row',
    'pull ups',
    'lat pull down',
    'dumbbell curls',
    'hammer curls',
    'V-bar tricep extension',
    'rope tricep extension',
    'delt cable machine',
    'leg raises'
  ];
  const GYMS = ['MA', 'RHC', 'Stiles Lane'];
  const CSV_HEADER = ['gym', 'date', 'exercise', 'equipment', 'set number', 'weight', 'reps', 'RIR', 'notes'];
  const STEPPERS = {
    weight: { step: 5, min: 0, max: 2000, decimals: 2 },
    reps: { step: 1, min: 0, max: 999, decimals: 0 },
    rir: { step: 0.5, min: 0, max: 5, decimals: 1 }
  };
  const REST_MIN = 15;
  const REST_MAX = 600;
  const REST_STEP = 15;

  // --- pure-helpers:start ---
  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function toISODate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function csvEscape(value) {
    const s = value == null ? '' : String(value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function compareSets(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const at = a.createdAt || 0;
    const bt = b.createdAt || 0;
    return at === bt ? 0 : (at < bt ? -1 : 1);
  }

  function buildCSV(sets) {
    const rows = [CSV_HEADER.map(csvEscape).join(',')];
    const sorted = sets.slice().sort(compareSets);
    for (const s of sorted) {
      rows.push([
        s.gym || '',
        s.date || '',
        s.exercise || '',
        s.equipment || '',
        s.setNumber,
        round2(Number(s.weight) || 0),
        Number(s.reps) || 0,
        round2(Number(s.rir) || 0),
        s.notes || ''
      ].map(csvEscape).join(','));
    }
    return rows.join('\r\n') + '\r\n';
  }

  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    const src = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter(function (r) {
      return r.some(function (c) { return String(c).trim() !== ''; });
    });
  }
  function normalizeHeader(h) {
    return String(h || '').trim().toLowerCase().replace(/[\s_\-]+/g, '');
  }

  const HEADER_ALIASES = {
    gym: 'gym',
    date: 'date',
    exercise: 'exercise',
    equipment: 'equipment',
    equip: 'equipment',
    set: 'setNumber',
    setno: 'setNumber',
    setnumber: 'setNumber',
    weight: 'weight',
    weightlb: 'weight',
    weightlbs: 'weight',
    lbs: 'weight',
    reps: 'reps',
    rep: 'reps',
    rir: 'rir',
    notes: 'notes',
    note: 'notes'
  };

  function normalizeDate(value) {
    const raw = String(value || '').trim();
    let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return m[1] + '-' + pad2(parseInt(m[2], 10)) + '-' + pad2(parseInt(m[3], 10));
    m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return m[3] + '-' + pad2(parseInt(m[1], 10)) + '-' + pad2(parseInt(m[2], 10));
    return raw;
  }

  function csvToRecords(rows) {
    if (!rows.length) return { records: [], error: 'The file is empty.' };
    let headerIndex = -1;
    let map = null;
    const scanLimit = Math.min(rows.length, 5);
    for (let i = 0; i < scanLimit; i++) {
      const candidate = rows[i].map(function (cell) {
        return HEADER_ALIASES[normalizeHeader(cell)] || null;
      });
      if (candidate.indexOf('exercise') !== -1) {
        headerIndex = i;
        map = candidate;
        break;
      }
    }
    if (headerIndex === -1) {
      return { records: [], error: 'No header row with an "exercise" column was found.' };
    }
    const records = [];
    for (let r = headerIndex + 1; r < rows.length; r++) {
      const cells = rows[r];
      const rec = {
        gym: '', date: '', exercise: '', equipment: '',
        setNumber: 1, weight: 0, reps: 0, rir: 0, notes: ''
      };
      let exercise = '';
      for (let c = 0; c < cells.length; c++) {
        const key = map[c];
        if (!key) continue;
        const val = cells[c] == null ? '' : String(cells[c]);
        if (key === 'gym') rec.gym = val.trim();
        else if (key === 'date') rec.date = normalizeDate(val);
        else if (key === 'exercise') exercise = val.trim();
        else if (key === 'equipment') rec.equipment = val.trim();
        else if (key === 'setNumber') rec.setNumber = Math.max(1, parseInt(val, 10) || 1);
        else if (key === 'weight') rec.weight = round2(parseFloat(val) || 0);
        else if (key === 'reps') rec.reps = Math.max(0, Math.round(parseFloat(val) || 0));
        else if (key === 'rir') rec.rir = Math.min(5, Math.max(0, round2(parseFloat(val) || 0)));
        else if (key === 'notes') rec.notes = val.trim();
      }
      if (!exercise) continue;
      rec.exercise = exercise;
      records.push(rec);
    }
    return { records: records, error: null };
  }

  function setKey(s) {
    return [
      String(s.gym || '').trim().toLowerCase(),
      String(s.date || '').trim(),
      String(s.exercise || '').trim().toLowerCase(),
      String(s.setNumber),
      round2(Number(s.weight) || 0),
      Number(s.reps) || 0,
      round2(Number(s.rir) || 0),
      String(s.notes || '').trim()
    ].join('\u0001');
  }
  // --- pure-helpers:end ---

  // ---------- State ----------
  let idCounter = 0;

  function newId() {
    idCounter += 1;
    return Date.now().toString(36) + '-' + idCounter.toString(36) + '-' +
      Math.floor(Math.random() * 1e6).toString(36);
  }

  function todayISO() {
    return toISODate(new Date());
  }

  function defaultState() {
    return {
      sets: [],
      customExercises: [],
      settings: { gym: GYMS[0], restSeconds: 90, lastExportAt: null },
      timerEndAt: null
    };
  }

  function normalizeStoredSet(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    return {
      id: typeof s.id === 'string' && s.id ? s.id : newId(),
      gym: typeof s.gym === 'string' ? s.gym : '',
      date: typeof s.date === 'string' && s.date ? s.date : todayISO(),
      exercise: typeof s.exercise === 'string' ? s.exercise.trim() : '',
      equipment: typeof s.equipment === 'string' ? s.equipment : '',
      setNumber: Math.max(1, parseInt(s.setNumber, 10) || 1),
      weight: Math.max(0, round2(Number(s.weight) || 0)),
      reps: Math.max(0, Math.round(Number(s.reps) || 0)),
      rir: Math.min(5, Math.max(0, round2(Number(s.rir) || 0))),
      notes: typeof s.notes === 'string' ? s.notes : '',
      createdAt: Number(s.createdAt) || Date.now()
    };
  }

  function loadState() {
    const base = defaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return base;
      if (Array.isArray(data.sets)) {
        base.sets = data.sets.map(normalizeStoredSet).filter(function (s) { return s.exercise; });
      }
      if (Array.isArray(data.customExercises)) {
        base.customExercises = data.customExercises
          .filter(function (x) { return typeof x === 'string' && x.trim(); })
          .map(function (x) { return x.trim(); })
          .slice(0, 20);
      }
      if (data.settings && typeof data.settings === 'object') {
        base.settings.gym = GYMS.indexOf(data.settings.gym) !== -1 ? data.settings.gym : GYMS[0];
        const rest = Number(data.settings.restSeconds);
        base.settings.restSeconds = Number.isFinite(rest)
          ? Math.min(REST_MAX, Math.max(REST_MIN, Math.round(rest / REST_STEP) * REST_STEP))
          : 90;
        const lastExport = Number(data.settings.lastExportAt);
        base.settings.lastExportAt = Number.isFinite(lastExport) && lastExport > 0 ? lastExport : null;
      }
      const endAt = Number(data.timerEndAt);
      base.timerEndAt = Number.isFinite(endAt) && endAt > 0 ? endAt : null;
      return base;
    } catch (err) {
      return base;
    }
  }

  const state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      toast('Could not save data. Storage may be full.');
    }
  }

  // ---------- UI state ----------
  let currentExercise = '';
  let isCustom = false;
  let editingId = null;
  let timerHandle = null;
  let toastHandle = null;
  let audioCtx = null;
  let wakeLock = null;

  function $(id) {
    return document.getElementById(id);
  }

  // ---------- Small helpers ----------
  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.remove('hidden');
    if (toastHandle) clearTimeout(toastHandle);
    toastHandle = setTimeout(function () { el.classList.add('hidden'); }, 2400);
  }

  function inputFor(field) {
    if (field === 'weight') return $('weight-input');
    if (field === 'reps') return $('reps-input');
    return $('rir-input');
  }

  function clampStepper(field, value) {
    const cfg = STEPPERS[field];
    let v = Number(value);
    if (!Number.isFinite(v)) v = cfg.min;
    v = Math.min(cfg.max, Math.max(cfg.min, v));
    if (cfg.decimals === 0) return Math.round(v);
    const p = Math.pow(10, cfg.decimals);
    return Math.round(v * p) / p;
  }

  function setStepperValue(field, value) {
    inputFor(field).value = String(clampStepper(field, value));
  }

  function readStepper(field) {
    return clampStepper(field, inputFor(field).value);
  }

  function stepField(field, direction) {
    const input = inputFor(field);
    const cfg = STEPPERS[field];
    const base = Number(input.value);
    const next = clampStepper(field, (Number.isFinite(base) ? base : cfg.min) + cfg.step * direction);
    input.value = String(next);
  }

  function formatDayLabel(iso) {
    try {
      const parts = iso.split('-').map(Number);
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    } catch (err) {
      return iso;
    }
  }

  function formatTimestamp(ts) {
    try {
      return new Date(ts).toLocaleString(undefined, {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
      });
    } catch (err) {
      return String(ts);
    }
  }

  // ---------- Landing / logger screen switching ----------
  function showLanding() {
    $('logger-screen').classList.add('hidden');
    $('bottom-dock').classList.add('hidden');
    $('landing-screen').classList.remove('hidden');
    updateNag();
    renderLastExport();
    window.scrollTo(0, 0);
  }

  function showLogger() {
    $('landing-screen').classList.add('hidden');
    $('logger-screen').classList.remove('hidden');
    $('bottom-dock').classList.remove('hidden');
    $('gym-name').textContent = state.settings.gym;
    renderSetsList();
    updateSetNumberBadge();
    renderLastTime();
    if (state.timerEndAt) tickTimer();
    window.scrollTo(0, 0);
  }

  // ---------- Gym / date / exercise pickers ----------
  function applyGym(gym, persist) {
    state.settings.gym = gym;
    const buttons = document.querySelectorAll('.gym-btn');
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      const active = btn.getAttribute('data-gym') === gym;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    $('gym-name').textContent = gym;
    renderLastTime();
    if (persist) saveState();
  }

  function buildExerciseOptions() {
    const select = $('exercise-select');
    select.innerHTML = '';
    EXERCISES.forEach(function (name) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      select.appendChild(opt);
    });
    const customOpt = document.createElement('option');
    customOpt.value = CUSTOM_VALUE;
    customOpt.textContent = 'Custom workout...';
    select.appendChild(customOpt);
  }

  function resolveExerciseName() {
    if (!isCustom) return currentExercise;
    return $('custom-input').value.trim();
  }

  function selectExercise(value) {
    const customPanel = $('custom-panel');
    if (value === CUSTOM_VALUE) {
      isCustom = true;
      currentExercise = $('custom-input').value.trim();
      customPanel.classList.remove('hidden');
      renderCustomChips();
    } else {
      isCustom = false;
      currentExercise = value;
      customPanel.classList.add('hidden');
    }
    applyPrefill();
    updateSetNumberBadge();
    renderLastTime();
  }

  function findPreviousSet(exercise, upToDate) {
    const key = String(exercise || '').trim().toLowerCase();
    if (!key) return null;
    let best = null;
    for (const s of state.sets) {
      if (s.exercise.trim().toLowerCase() !== key) continue;
      if (upToDate && s.date > upToDate) continue;
      if (!best || compareSets(best, s) < 0) best = s;
    }
    return best;
  }

  function applyPrefill() {
    const date = $('date-input').value || todayISO();
    const prev = findPreviousSet(currentExercise, date);
    if (prev) {
      setStepperValue('weight', prev.weight);
      setStepperValue('reps', prev.reps);
      setStepperValue('rir', prev.rir);
    } else {
      setStepperValue('weight', 0);
      setStepperValue('reps', 10);
      setStepperValue('rir', 2);
    }
  }

  function nextSetNumber(date, name) {
    const key = String(name || '').trim().toLowerCase();
    if (!key) return 1;
    let max = 0;
    for (const s of state.sets) {
      if (s.date !== date) continue;
      if (s.exercise.trim().toLowerCase() !== key) continue;
      if (s.setNumber > max) max = s.setNumber;
    }
    return max + 1;
  }

  function updateSetNumberBadge() {
    const badge = $('set-badge');
    const name = resolveExerciseName();
    if (!name) {
      badge.textContent = 'Set \u2013';
      return;
    }
    badge.textContent = 'Set ' + nextSetNumber($('date-input').value || todayISO(), name);
  }

  function rememberCustom(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const list = state.customExercises.filter(function (x) { return x.toLowerCase() !== key; });
    list.unshift(clean);
    state.customExercises = list.slice(0, 12);
    renderCustomChips();
  }

  function renderCustomChips() {
    const wrap = $('custom-chips');
    wrap.innerHTML = '';
    if (!state.customExercises.length) {
      wrap.classList.add('hidden');
      return;
    }
    state.customExercises.forEach(function (name) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = name;
      chip.setAttribute('data-name', name);
      wrap.appendChild(chip);
    });
    wrap.classList.remove('hidden');
  }

  function pickCustomChip(name) {
    $('custom-input').value = name;
    currentExercise = name;
    applyPrefill();
    updateSetNumberBadge();
    renderLastTime();
  }

  // ---------- Logging / editing sets ----------
  function handleLogSet() {
    unlockAudio();
    const name = resolveExerciseName();
    if (!name) {
      toast('Type the exercise name first.');
      $('custom-input').focus();
      return;
    }
    const date = $('date-input').value || todayISO();
    const set = {
      id: newId(),
      gym: state.settings.gym,
      date: date,
      exercise: name,
      equipment: '',
      setNumber: nextSetNumber(date, name),
      weight: readStepper('weight'),
      reps: readStepper('reps'),
      rir: readStepper('rir'),
      notes: $('notes-input').value.trim(),
      createdAt: Date.now()
    };
    state.sets.push(set);
    if (isCustom) rememberCustom(name);
    saveState();
    $('notes-input').value = '';
    applyPrefill();
    renderSetsList();
    updateSetNumberBadge();
    updateNag();
    renderLastTime();
    startRestTimer(state.settings.restSeconds);
    toast('Set ' + set.setNumber + ' logged');
  }

  function deleteSet(id) {
    if (!window.confirm('Delete this set?')) return;
    state.sets = state.sets.filter(function (s) { return s.id !== id; });
    if (editingId === id) editingId = null;
    saveState();
    renderSetsList();
    updateSetNumberBadge();
    updateNag();
    renderLastTime();
    toast('Set deleted');
  }

  function saveEdit(rowEl, id) {
    const set = state.sets.find(function (s) { return s.id === id; });
    if (!set) return;
    set.weight = clampStepper('weight', rowEl.querySelector('.edit-weight').value);
    set.reps = clampStepper('reps', rowEl.querySelector('.edit-reps').value);
    set.rir = clampStepper('rir', rowEl.querySelector('.edit-rir').value);
    set.notes = rowEl.querySelector('.edit-notes').value.trim();
    editingId = null;
    saveState();
    renderSetsList();
    updateNag();
    renderLastTime();
    toast('Set updated');
  }

  // ---------- Last time panel ----------
  function sameExercise(a, b) {
    return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  }

  function isoDaysBefore(iso, days) {
    const parts = iso.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    d.setDate(d.getDate() - days);
    return toISODate(d);
  }

  function formatShortDay(iso) {
    try {
      const parts = iso.split('-').map(Number);
      const d = new Date(parts[0], parts[1] - 1, parts[2]);
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    } catch (err) {
      return iso;
    }
  }

  function formatSetShort(s) {
    let text = formatWeight(s.weight) + ' x ' + s.reps;
    if (typeof s.rir === 'number' && isFinite(s.rir)) text += ' @ ' + round2(s.rir);
    return text;
  }

  // Sets from the most recent date before cutoffIso for this gym + exercise.
  function lastSessionSets(sets, gym, exercise, cutoffIso) {
    const mine = sets.filter(function (s) {
      return s.gym === gym && s.date < cutoffIso && sameExercise(s.exercise, exercise);
    });
    if (!mine.length) return { date: '', sets: [] };
    let lastDate = '';
    mine.forEach(function (s) { if (s.date > lastDate) lastDate = s.date; });
    const session = mine.filter(function (s) { return s.date === lastDate; });
    session.sort(function (a, b) {
      const an = Number(a.setNumber) || 0;
      const bn = Number(b.setNumber) || 0;
      if (an !== bn) return an - bn;
      return compareSets(a, b);
    });
    return { date: lastDate, sets: session };
  }

  // Heaviest set (then most reps) for this gym + exercise within [fromIso, toIso].
  function bestSetInRange(sets, gym, exercise, fromIso, toIso) {
    let best = null;
    sets.forEach(function (s) {
      if (s.gym !== gym) return;
      if (s.date < fromIso || s.date > toIso) return;
      if (!sameExercise(s.exercise, exercise)) return;
      if (!best ||
          s.weight > best.weight ||
          (s.weight === best.weight && s.reps > best.reps)) {
        best = s;
      }
    });
    return best;
  }

  function renderLastTime() {
    const prevEl = $('last-time-prev');
    const notesEl = $('last-time-notes');
    const bestEl = $('last-time-best');
    const name = resolveExerciseName();
    const cutoff = $('date-input').value || todayISO();

    notesEl.textContent = '';
    notesEl.classList.add('hidden');
    bestEl.textContent = '';
    bestEl.classList.add('hidden');

    if (!name) {
      prevEl.textContent = 'No previous sets';
      return;
    }

    const prev = lastSessionSets(state.sets, state.settings.gym, name, cutoff);
    if (!prev.sets.length) {
      prevEl.textContent = 'No previous sets';
    } else {
      prevEl.textContent = formatShortDay(prev.date) + ': ' +
        prev.sets.map(formatSetShort).join(', ');
      const notes = [];
      prev.sets.forEach(function (s) {
        const note = String(s.notes || '').trim();
        if (note && notes.indexOf(note) === -1) notes.push(note);
      });
      if (notes.length) {
        notesEl.textContent = notes.join(' \u00b7 ');
        notesEl.classList.remove('hidden');
      }
    }

    const best = bestSetInRange(state.sets, state.settings.gym, name, isoDaysBefore(cutoff, 6), cutoff);
    if (best) {
      bestEl.textContent = 'Best last 7 days: ' + formatSetShort(best) + ' \u00b7 ' + formatShortDay(best.date);
      bestEl.classList.remove('hidden');
    }
  }

  // ---------- Rendering the logged sets ----------
  function formatWeight(w) {
    return String(round2(Number(w) || 0));
  }

  function renderSetsList() {
    const date = $('date-input').value || todayISO();
    const list = $('set-list');
    const sets = state.sets.filter(function (s) { return s.date === date; }).sort(compareSets);
    $('set-list-title').textContent = date === todayISO() ? "Today's sets" : 'Sets \u00b7 ' + formatDayLabel(date);
    $('set-count').textContent = sets.length ? sets.length + ' logged' : '';
    $('set-empty').classList.toggle('hidden', sets.length > 0);
    list.innerHTML = '';
    sets.forEach(function (s) {
      list.appendChild(editingId === s.id ? buildEditRow(s) : buildRow(s));
    });
  }

  function buildRow(s) {
    const li = document.createElement('li');
    li.className = 'set-row';
    li.setAttribute('data-id', s.id);

    const main = document.createElement('div');
    main.className = 'row-main';

    const num = document.createElement('span');
    num.className = 'set-num';
    num.textContent = 'Set ' + s.setNumber;
    const ex = document.createElement('span');
    ex.className = 'set-ex';
    ex.textContent = s.exercise;
    main.appendChild(num);
    main.appendChild(ex);

    const detail = document.createElement('div');
    detail.className = 'set-detail';
    detail.textContent = formatWeight(s.weight) + ' lb \u00d7 ' + s.reps + ' reps \u00b7 RIR ' + round2(s.rir);
    main.appendChild(detail);

    if (s.notes) {
      const notes = document.createElement('div');
      notes.className = 'set-notes';
      notes.textContent = s.notes;
      main.appendChild(notes);
    }

    const actions = document.createElement('div');
    actions.className = 'row-actions';
    actions.appendChild(makeRowButton('Edit', 'edit', false));
    actions.appendChild(makeRowButton('Delete', 'delete', true));

    li.appendChild(main);
    li.appendChild(actions);
    return li;
  }

  function makeRowButton(label, action, danger) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row-btn' + (danger ? ' danger' : '');
    btn.textContent = label;
    btn.setAttribute('data-action', action);
    return btn;
  }

  function buildEditRow(s) {
    const li = document.createElement('li');
    li.className = 'set-row editing';
    li.setAttribute('data-id', s.id);

    const grid = document.createElement('div');
    grid.className = 'edit-grid';
    grid.appendChild(makeEditField('Weight', 'edit-weight', s.weight, 'decimal', '5'));
    grid.appendChild(makeEditField('Reps', 'edit-reps', s.reps, 'numeric', '1'));
    grid.appendChild(makeEditField('RIR', 'edit-rir', s.rir, 'decimal', '0.5'));
    li.appendChild(grid);

    const notesLabel = document.createElement('label');
    notesLabel.className = 'edit-field';
    notesLabel.textContent = 'Notes';
    const notesInput = document.createElement('input');
    notesInput.type = 'text';
    notesInput.className = 'edit-input edit-notes';
    notesInput.value = s.notes || '';
    notesInput.autocomplete = 'off';
    notesLabel.appendChild(notesInput);
    li.appendChild(notesLabel);

    const actions = document.createElement('div');
    actions.className = 'edit-actions';
    actions.appendChild(makeRowButton('Cancel', 'cancel', false));
    const save = makeRowButton('Save', 'save', false);
    save.className = 'row-btn';
    actions.appendChild(save);
    li.appendChild(actions);
    return li;
  }

  function makeEditField(labelText, cls, value, inputMode, step) {
    const label = document.createElement('label');
    label.className = 'edit-field';
    label.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'edit-input ' + cls;
    input.value = String(value);
    input.setAttribute('inputmode', inputMode);
    input.setAttribute('step', step);
    input.setAttribute('min', '0');
    label.appendChild(input);
    return label;
  }

  // ---------- Rest timer ----------
  function renderTimerDisplay(seconds) {
    const total = Math.max(0, Math.ceil(seconds));
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    $('timer-time').textContent = mins + ':' + pad2(secs);
    $('timer-panel').classList.toggle('ending', total <= 10);
  }

  function showTimerPanel() {
    $('timer-panel').classList.remove('hidden');
    document.body.classList.add('has-timer');
  }

  function hideTimerPanel() {
    $('timer-panel').classList.add('hidden');
    document.body.classList.remove('has-timer');
    stopTimerTick();
  }

  function ensureTimerTick() {
    if (timerHandle) return;
    timerHandle = setInterval(tickTimer, 200);
  }

  function stopTimerTick() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function tickTimer() {
    if (!state.timerEndAt) {
      hideTimerPanel();
      return;
    }
    const remainMs = state.timerEndAt - Date.now();
    if (remainMs <= 0) {
      finishTimer(-remainMs < 5000);
      return;
    }
    renderTimerDisplay(remainMs / 1000);
  }

  function startRestTimer(seconds) {
    if (!seconds || seconds <= 0) return;
    state.timerEndAt = Date.now() + seconds * 1000;
    saveState();
    showTimerPanel();
    renderTimerDisplay(seconds);
    ensureTimerTick();
  }

  function addRestTime(deltaSeconds) {
    if (!state.timerEndAt) return;
    const next = state.timerEndAt + deltaSeconds * 1000;
    if (next <= Date.now()) {
      finishTimer(true);
      return;
    }
    state.timerEndAt = next;
    saveState();
    tickTimer();
  }

  function finishTimer(withSound) {
    state.timerEndAt = null;
    saveState();
    hideTimerPanel();
    if (withSound) {
      beep();
      vibrate();
      toast('Rest complete');
    }
  }

  function resumeTimerIfNeeded() {
    if (state.timerEndAt && state.timerEndAt > Date.now()) {
      showTimerPanel();
      renderTimerDisplay((state.timerEndAt - Date.now()) / 1000);
      ensureTimerTick();
    } else if (state.timerEndAt) {
      state.timerEndAt = null;
      saveState();
    }
  }

  // ---------- Sound / vibration (best effort) ----------
  function unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') {
        const p = audioCtx.resume();
        if (p && p.catch) p.catch(function () {});
      }
    } catch (err) { /* ignore */ }
  }

  function beep() {
    try {
      unlockAudio();
      if (!audioCtx) return;
      const start = audioCtx.currentTime;
      for (let i = 0; i < 3; i++) {
        const t = start + i * 0.28;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t);
        osc.stop(t + 0.24);
      }
    } catch (err) { /* ignore */ }
  }

  function vibrate() {
    try {
      if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 250]);
    } catch (err) { /* ignore */ }
  }

  // ---------- Screen wake lock (best effort) ----------
  function requestWakeLock() {
    try {
      if (!('wakeLock' in navigator)) return;
      if (document.visibilityState !== 'visible') return;
      if (wakeLock && !wakeLock.released) return;
      navigator.wakeLock.request('screen').then(function (lock) {
        wakeLock = lock;
        lock.addEventListener('release', function () { wakeLock = null; });
      }).catch(function () { wakeLock = null; });
    } catch (err) { /* fail silently */ }
  }

  // ---------- Export nag ----------
  function updateNag() {
    const last = state.settings.lastExportAt;
    const unexported = state.sets.filter(function (s) {
      return !last || (s.createdAt || 0) > last;
    }).length;
    const stale = !last || (Date.now() - last) > EXPORT_NAG_MS;
    const show = state.sets.length > 0 && unexported > 0 && stale;
    $('nag').classList.toggle('hidden', !show);
    if (show) {
      $('nag-text').textContent = unexported + ' set' + (unexported === 1 ? '' : 's') +
        ' not backed up since ' + (last ? formatTimestamp(last) : 'you started') +
        '. iPhone can clear app storage \u2014 export a CSV to keep your log safe.';
    }
  }

  function renderLastExport() {
    const last = state.settings.lastExportAt;
    $('last-export').textContent = last
      ? 'Last export: ' + formatTimestamp(last)
      : 'Last export: never';
  }

  // ---------- Export / import ----------
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function exportCSV() {
    unlockAudio();
    const csv = '\uFEFF' + buildCSV(state.sets);
    const filename = 'workout-log-' + todayISO() + '.csv';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });

    function finish(how) {
      state.settings.lastExportAt = Date.now();
      saveState();
      updateNag();
      renderLastExport();
      toast(how === 'share' ? 'CSV shared' : 'CSV downloaded');
    }

    let file = null;
    try {
      file = new File([blob], filename, { type: 'text/csv' });
    } catch (err) {
      file = null;
    }

    if (file && navigator.share && navigator.canShare) {
      let canShareFiles = false;
      try {
        canShareFiles = navigator.canShare({ files: [file] });
      } catch (err) {
        canShareFiles = false;
      }
      if (canShareFiles) {
        navigator.share({ files: [file], title: 'Workout log' }).then(function () {
          finish('share');
        }).catch(function (err) {
          if (err && err.name === 'AbortError') return; // user cancelled the share sheet
          downloadBlob(blob, filename);
          finish('download');
        });
        return;
      }
    }

    downloadBlob(blob, filename);
    finish('download');
  }

  function importFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const rows = parseCSV(String(reader.result || ''));
        const result = csvToRecords(rows);
        if (result.error) {
          toast(result.error);
          return;
        }
        const seen = {};
        state.sets.forEach(function (s) { seen[setKey(s)] = true; });
        let added = 0;
        let skipped = 0;
        const baseTime = Date.now();
        result.records.forEach(function (rec, idx) {
          const set = normalizeStoredSet({
            id: newId(),
            gym: rec.gym,
            date: rec.date,
            exercise: rec.exercise,
            equipment: rec.equipment,
            setNumber: rec.setNumber,
            weight: rec.weight,
            reps: rec.reps,
            rir: rec.rir,
            notes: rec.notes,
            createdAt: baseTime + idx
          });
          const key = setKey(set);
          if (seen[key]) {
            skipped += 1;
            return;
          }
          seen[key] = true;
          state.sets.push(set);
          added += 1;
        });
        saveState();
        renderSetsList();
        updateSetNumberBadge();
        renderLastTime();
        updateNag();
        if (added > 0) {
          toast('Imported ' + added + ' set' + (added === 1 ? '' : 's') +
            (skipped ? ' (' + skipped + ' duplicate' + (skipped === 1 ? '' : 's') + ' skipped)' : ''));
        } else {
          toast('Nothing new to import \u2014 ' + skipped + ' duplicate' + (skipped === 1 ? '' : 's') + ' skipped');
        }
      } catch (err) {
        toast('Could not read that CSV file.');
      }
    };
    reader.onerror = function () { toast('Could not read that file.'); };
    reader.readAsText(file);
  }

  // ---------- Rest duration setting ----------
  function renderRestSetting() {
    $('rest-value').textContent = state.settings.restSeconds + 's';
  }

  function changeRestSetting(delta) {
    const next = Math.min(REST_MAX, Math.max(REST_MIN, state.settings.restSeconds + delta));
    state.settings.restSeconds = next;
    saveState();
    renderRestSetting();
  }

  // ---------- Service worker ----------
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    } catch (err) { /* ignore */ }
  }

  // ---------- Events ----------
  function bindEvents() {
    // Landing: gym buttons pick the gym and open the logger
    document.querySelectorAll('.gym-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyGym(btn.getAttribute('data-gym'), true);
        showLogger();
      });
    });

    // Logger: back to the landing screen (state and rest timer keep running)
    $('back-btn').addEventListener('click', showLanding);

    // Date
    $('date-input').addEventListener('change', function () {
      if (!$('date-input').value) $('date-input').value = todayISO();
      applyPrefill();
      updateSetNumberBadge();
      renderSetsList();
      renderLastTime();
    });

    // Exercise picker
    $('exercise-select').addEventListener('change', function (e) {
      selectExercise(e.target.value);
      if (e.target.value === CUSTOM_VALUE) {
        setTimeout(function () { $('custom-input').focus(); }, 50);
      }
    });

    // Custom name typing
    $('custom-input').addEventListener('input', function () {
      currentExercise = $('custom-input').value.trim();
      updateSetNumberBadge();
      renderLastTime();
    });
    $('custom-input').addEventListener('change', function () {
      currentExercise = $('custom-input').value.trim();
      applyPrefill();
      updateSetNumberBadge();
      renderLastTime();
    });
    $('custom-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('custom-input').blur();
        $('notes-input').focus();
      }
    });

    // Custom quick picks
    $('custom-chips').addEventListener('click', function (e) {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      pickCustomChip(chip.getAttribute('data-name') || chip.textContent);
    });

    // Stepper buttons
    $('stepper-group').addEventListener('click', function (e) {
      const btn = e.target.closest('.step-btn');
      if (!btn) return;
      stepField(btn.getAttribute('data-field'), Number(btn.getAttribute('data-dir')));
    });

    // Manual number entry: normalise on blur/change
    ['weight', 'reps', 'rir'].forEach(function (field) {
      const input = inputFor(field);
      input.addEventListener('change', function () { setStepperValue(field, input.value); });
      input.addEventListener('blur', function () { setStepperValue(field, input.value); });
    });

    // Notes: Enter moves on, no form submit
    $('notes-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('notes-input').blur();
        $('log-btn').focus();
      }
    });

    // Log set
    $('log-btn').addEventListener('click', handleLogSet);

    // Logged sets list (delegated)
    $('set-list').addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const row = btn.closest('.set-row');
      if (!row) return;
      const id = row.getAttribute('data-id');
      const action = btn.getAttribute('data-action');
      if (action === 'edit') {
        editingId = id;
        renderSetsList();
        const first = document.querySelector('.set-row.editing .edit-weight');
        if (first) first.focus();
      } else if (action === 'delete') {
        deleteSet(id);
      } else if (action === 'save') {
        saveEdit(row, id);
      } else if (action === 'cancel') {
        editingId = null;
        renderSetsList();
      }
    });

    // Timer controls
    $('timer-minus').addEventListener('click', function () { addRestTime(-REST_STEP); });
    $('timer-plus').addEventListener('click', function () { addRestTime(REST_STEP); });
    $('timer-stop').addEventListener('click', function () { finishTimer(false); });

    // Rest default setting
    $('rest-minus').addEventListener('click', function () { changeRestSetting(-REST_STEP); });
    $('rest-plus').addEventListener('click', function () { changeRestSetting(REST_STEP); });

    // Data
    $('export-btn').addEventListener('click', exportCSV);
    $('nag-export').addEventListener('click', exportCSV);
    $('import-btn').addEventListener('click', function () { $('import-file').click(); });
    $('import-file').addEventListener('change', function (e) {
      const file = e.target.files && e.target.files[0];
      importFile(file);
      e.target.value = '';
    });

    // Visibility: re-acquire wake lock, catch up timer/nag
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
        if (state.timerEndAt) tickTimer();
        updateNag();
      }
    });
    window.addEventListener('focus', function () {
      if (state.timerEndAt) tickTimer();
    });
  }

  // ---------- Init ----------
  function init() {
    buildGymOptions();
    buildExerciseOptions();
    $('date-input').value = todayISO();
    applyGym(state.settings.gym, false);
    renderRestSetting();
    renderLastExport();
    bindEvents();

    const first = EXERCISES[0];
    $('exercise-select').value = first;
    selectExercise(first);
    renderSetsList();
    updateNag();
    resumeTimerIfNeeded();
    showLanding();
    requestWakeLock();
    registerServiceWorker();
  }

  function buildGymOptions() {
    // Gym buttons are static in index.html; keep settings in sync with them.
    const buttons = document.querySelectorAll('.gym-btn');
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (GYMS.indexOf(btn.getAttribute('data-gym')) === -1) {
        btn.classList.add('hidden');
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
