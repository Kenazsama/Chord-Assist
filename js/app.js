/* =====================================================================
   app.js — Chord Assist

   Acorde actual = conjunto de notas MIDI. De ahí salen el cifrado, el
   piano, la guitarra, la escala elegida y la secuencia.
   ===================================================================== */
(function () {
  'use strict';

  const APP_VERSION = '2026-12-31 · b37';

  const T = window.Theory;
  const H = window.Harmony;
  const I = window.I18N;
  const A = window.AudioEngine;
  const MIDI = window.MidiOut;

  const t = (key, vars) => I.t(key, vars);
  const lang = () => I.getLang();
  const $ = (id) => document.getElementById(id);

  const NS = 'http://www.w3.org/2000/svg';
  const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
  const STANDARD_TUNING = [64, 59, 55, 50, 45, 40];
  const MIN_STRINGS = 4;
  const MAX_STRINGS = 8;
  const TUNING_KEY = 'chord-assist.tuning';
  const LANG_KEY = 'chord-assist.lang';
  const METER_KEY = 'chord-assist.meter';
  const FREE_KEY = 'chord-assist.free';
  const PRO_KEY = 'chord-assist.pro';
  /* Sin llave maestra pública: las licencias de soporte se emiten en el VPS
     con: sudo -u paypal npm run issue -- --email ... */
  const PRO_CODE = '';
  /* URL del bot de licencias (VPS). Dejar vacío para validar sólo con la llave maestra. */
  const LICENSE_API = 'https://mqtt.domoticargentina.com/paypal';
  /* Link de pago de PayPal (Payment Link o botón). Vacío = oculta el botón de compra. */
  const PAYPAL_LINK = 'buy.html';
  /* Cada 5 minutos se recuerda la donación con un modal dentro de la app.
     Si prefieres una ventana aparte, cambia openModal() por:
       window.open('donate.html', 'chordAssistDonate', 'width=560,height=760')
     Ojo: los navegadores bloquean las ventanas que no nacen de un clic. */
  const DONATE_EVERY_MS = 5 * 60 * 1000;

  const PIANO_START = 36;   // C2
  const PIANO_OCTAVES = 3;  // hasta B4
  const PICKER_BASE = 48;   // C3

  const TERC = 4 / 3;      /* tresillo: 3 golpes por compás */
  const SEXT = 2 / 3;      /* seisillo: 6 golpes por compás */
  const BEATS_CYCLE = [4, 2, 1, TERC, 0.5, SEXT];
  const BARS_CYCLE = [1, 2, 4, 8, 0.5, 0.25];
  const BEATS_LABEL = { 0.5: '1/8', 1: '1/4', 2: '1/2', 4: '1/1' };

  /* Etiqueta de la figura, con tolerancia para los valores ternarios */
  function figureLabel(v) {
    const val = Number(v) || 4;
    if (Math.abs(val - 4) < 0.01) return '1/1';
    if (Math.abs(val - 2) < 0.01) return '1/2';
    if (Math.abs(val - 1) < 0.01) return '1/4';
    if (Math.abs(val - 0.5) < 0.01) return '1/8';
    if (Math.abs(val - TERC) < 0.01) return '1/4 T';
    if (Math.abs(val - SEXT) < 0.01) return '1/8 T';
    return String(val);
  }

  const INTERVAL_EN = [
    'unison', 'minor second', 'major second', 'minor third', 'major third',
    'perfect fourth', 'tritone', 'perfect fifth', 'augmented fifth',
    'major sixth', 'minor seventh', 'major seventh'
  ];

  const mod12 = (n) => ((n % 12) + 12) % 12;
  const round = (v) => Math.round(v * 10) / 10;
  const octaveOf = (m) => Math.floor(m / 12) - 1;

  const svgEl = (name, attrs) => {
    const el = document.createElementNS(NS, name);
    if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  };

  function emptyDrums() {
    return {
      rows: [
        new Array(16).fill(0),
        new Array(16).fill(0),
        new Array(16).fill(0),
        new Array(16).fill(0),
        new Array(16).fill(0),
        new Array(16).fill(0),
        new Array(16).fill(0),
        new Array(16).fill(0)
      ],
      length: 16,
      speed: 1,
      notes: [46, 51, 39, 37, 49, 42, 38, 36],
      vols: [100, 100, 100, 100, 100, 100, 100, 100]
    };
  }

  function cloneDrums(d) {
    if (!d || !Array.isArray(d.rows)) return emptyDrums();
    let rows = d.rows;
    if (rows.length === 4) {
      rows = [new Array(16).fill(0), new Array(16).fill(0), new Array(16).fill(0), new Array(16).fill(0)].concat(rows);
    }
    if (rows.length !== 8) return emptyDrums();

    let notes;
    if (Array.isArray(d.notes) && d.notes.length === 8) notes = d.notes.slice();
    else if (Array.isArray(d.notes) && d.notes.length === 4) notes = [46, 51, 39, 37].concat(d.notes);
    else notes = [46, 51, 39, 37, 49, 42, 38, 36];

    /* La longitud puede ser 16 o 32 pasos: se respeta al copiar */
    const len = (Number(d.length) === 32) ? 32 : 16;

    return {
      rows: rows.map((r) => {
        const src = Array.isArray(r) ? r : [];
        const out = new Array(len).fill(0);
        for (let i = 0; i < Math.min(len, src.length); i++) out[i] = src[i] ? 1 : 0;
        return out;
      }),
      length: len,
      speed: d.speed === 2 ? 2 : 1,
      notes: notes.map((n) => Math.max(0, Math.min(127, n | 0))),
      vols: (function () {
        const src = Array.isArray(d.vols) ? d.vols : [];
        const out = [];
        for (let i = 0; i < 8; i++) {
          const v = Number(src[i]);
          out.push(isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 100);
        }
        return out;
      })()
    };
  }

  function hasDrumHits(d) {
    if (!d) return false;
    for (let c = 0; c < d.length; c++) {
      for (let r = 0; r < d.rows.length; r++) if (d.rows[r][c]) return true;
    }
    return false;
  }

  const state = {
    notes: new Set(),
    root: 0,
    explicitType: null,
    flat: false,
    chordPlaying: false,
    lastAdded: null,
    scaleSpeed: 1,
    scaleLoop: false,
    scaleOctave: 0,
    sequence: [],
    seqPlaying: false,
    seqIndex: 0,
    seqLoop: false,
    activeStep: -1,
    info: null,
    scaleSuggestions: [],
    scaleId: null,
    scaleRoot: 0,
    scaleManual: false,
    scalePcs: new Set(),
    scalePlaying: false,
    searchMode: 'scales',
    chordLoop: false,
    metronome: 'off',
    metroHalf: false,
    metroMidi: false,
    metroNote: 76,
    beatsPerBar: 4,
    countInMeter: 4,
    free: {},
    freeFrets: {},
    freeOct: 0,
    freeLoop: false,
    chordChannel: 1,
    scaleChannel: 2,
    bassChannel: 3,
    drumChannel: 10,
    bassOut: false,
    scaleAutoplay: false,
    bass: {
      enabled: false,
      waveform: 'triangle',
      volume: 0.8,
      figure: 2,
      length: 1,
      octave: 0
    },
    drumVolume: 0.9,
    drumMuted: false,
    editingIndex: null,
    drumClock: null,
    chordVolume: 1,
    seqName: 'Untitled',
    arp: null,
    arpSpeed: 1,
    arpPlaying: false,
    arpLoop: false,
    arpAuto: false,
    arpOctave: 0,
    seqArp: { cols: 16, speed: 1, volume: 0.8, auto: false, cells: {} },
    seqArpPlaying: false,
    scalePattern: 'upDown',
    scaleSeed: 20260101,
    scaleProbe: new Set(),
    scaleBase: 'chord',
    scaleOmit: new Set(),
    scalePicked: false,
    gtrLabels: 'deg',
    gtrZoom: 1,
    kbPiano: false,
    kbOctave: 4,
    gtrFrets: 19,
    triad: null,
    triadPlaying: false,
    triadLoop: false,
    triadAuto: false,
    triadOctave: 0,
    triadSpeed: 1,
    sections: [],
    suggAuto: true,
    suggLevel: 'intermediate',
    sectionColors: {},
    focusSection: null,
    rollChannel: 5,
    countIn: true,
    mmc: false,
    mmcPlayOn: 'both',
    mmcRecOn: 'off',
    mmcOffsetMs: -40,
    webRemote: false,
    webRemoteUrl: 'http://127.0.0.1:8080',
    remoteRec: false,
    circleSel: null,
    midiInNotes: {},
    midiInListen: false,
    followDaw: false,
    audioMuted: false,
    audioBoost: 1,
    drumClip: null,
    capture: null,
    audio: null,
    loopA: -1,
    loopB: -1,
    abLoop: false,
    suggRoot: 0,
    suggScaleId: 'ionian',
    bassOut: false,
    drums: emptyDrums(),
    drumAudition: false,
    guitarTuning: STANDARD_TUNING.slice()
  };

  let seqTimer = null;
  let chordMidiTimer = null;
  let metroTimer = null;
  let metroOrigin = 0;
  let metroIndex = 0;
  let seqOrigin = 0;
  let seqStepStart = 0;
  let hintTimer = null;
  let modalTimer = null;

  /* ---------------------------------------------------------------- */
  /* Derivados                                                         */
  /* ---------------------------------------------------------------- */
  const notesSorted = () => Array.from(state.notes).sort((a, b) => a - b);
  const pcsOf = () => T.sortPcs(notesSorted().map((m) => m % 12));
  const scaleSearchPcs = () => {
    /* "con estas notas": manda solo lo elegido, sin el acorde */
    if (state.scaleBase === 'notes') {
      return T.sortPcs(Array.from(state.scaleProbe || []).map((m) => mod12(m)));
    }
    /* "sobre acorde": se pueden omitir notas sin cambiar el acorde */
    const base = pcsOf().filter((pc) => !(state.scaleOmit && state.scaleOmit.has(pc)));
    if (state.searchMode !== 'scales' || !state.scaleProbe || !state.scaleProbe.size) return base;
    const set = new Set(base);
    state.scaleProbe.forEach((m) => set.add(mod12(m)));
    return T.sortPcs(Array.from(set));
  };
  const bassMidi = () => (state.notes.size ? notesSorted()[0] : null);
  const bassPc = () => (state.notes.size ? mod12(bassMidi()) : null);

  /* Cifrado: siempre C, C#, D… */
  function nameOf(pc) {
    return state.flat ? T.noteName(pc, { lang: 'en', flat: true }) : T.enName(pc);
  }

  /* Nombre de la nota en el idioma de la interfaz */
  function localNote(pc) {
    return lang() === 'en' ? nameOf(pc) : T.noteName(pc, { flat: state.flat });
  }

  function intervalName(semis) {
    return lang() === 'en' ? INTERVAL_EN[mod12(semis)] : T.intervalName(semis);
  }

  function chordQuality(chord) {
    return lang() === 'en' ? chord.label : chord.es;
  }

  function scaleLabel(sc) {
    return I.scaleName(sc);
  }

  function currentInfo() {
    const notes = notesSorted();
    if (!notes.length) return null;

    const pcs = T.sortPcs(notes.map((m) => m % 12));
    const bass = mod12(notes[0]);

    let root = null;
    let chord = null;
    if (state.explicitType && T.CHORDS[state.explicitType]) {
      chord = T.CHORDS[state.explicitType];
      root = state.root;
    } else {
      const found = T.best(pcs, bass);
      if (found) { root = found.root; chord = found.chord; }
    }

    let symbol = '';
    let name = '';
    if (chord) {
      symbol = nameOf(root) + chord.symbol;
      if (bass !== root) symbol += '/' + nameOf(bass);
      name = localNote(root) + ' ' + chordQuality(chord);
      if (bass !== root) name += t('chord.bass', { note: localNote(bass) + octaveOf(notes[0]) });
    } else {
      root = bass;
      /* Sin acorde reconocido no dejamos el símbolo vacío: mostramos las notas
         en orden de altura (sin repetir), así el usuario ve qué está sonando. */
      const seen = [];
      notes.forEach((m) => {
        const pc = T.mod12(m);
        if (seen.indexOf(pc) === -1) seen.push(pc);
      });
      symbol = seen.map((pc) => nameOf(pc)).join(' ');
      name = t('chord.free');
    }

    return { notes, pcs, bass, root, chord, symbol, name };
  }

  /* ---------------------------------------------------------------- */
  /* Acciones sobre el acorde                                          */
  /* ---------------------------------------------------------------- */
  function toggleNote(midi, fromChordView, surface) {
    const enAcorde = pcsOf().indexOf(mod12(midi)) !== -1;

    if (!fromChordView && state.searchMode === 'scales') {
      state.scalePicked = false;
      if (state.scaleBase === 'notes') {
        /* libre: solo el sondeo */
        if (state.scaleProbe.has(midi)) state.scaleProbe.delete(midi);
        else {
          state.scaleProbe.add(midi);
          A.preview(midi, surface || 'chord');
          if (isPro() && MIDI.enabled) MIDI.sendNote(midi, 350, state.scaleChannel);
        }
        if (state.scalePlaying) stopScale();
        render();
        return;
      }

      if (enAcorde) {
        /* el acorde no se toca: se omite esa nota de la búsqueda */
        const pc = mod12(midi);
        if (state.scaleOmit.has(pc)) state.scaleOmit.delete(pc);
        else state.scaleOmit.add(pc);
        if (state.scalePlaying) stopScale();
        render();
        return;
      }

      if (state.scaleProbe.has(midi)) state.scaleProbe.delete(midi);
      else {
        state.scaleProbe.add(midi);
        A.preview(midi, surface || 'chord');
        if (isPro() && MIDI.enabled) MIDI.sendNote(midi, 350, state.scaleChannel);
      }
      if (state.scalePlaying) stopScale();
      render();
      return;
    }

    if (state.seqPlaying) stopSequence();
    if (state.scalePlaying) stopScale();
    if (state.arpPlaying) stopArp();
    if (state.seqArpPlaying) stopSeqArp();
    if (state.triadPlaying) stopTriad();
    state.scaleManual = false;

    if (state.notes.has(midi)) {
      state.notes.delete(midi);
    } else {
      state.notes.add(midi);
      A.preview(midi, surface || 'chord');
      if (isPro() && MIDI.enabled) MIDI.sendNote(midi, 350);
    }
    state.explicitType = null;
    if (state.chordPlaying) A.setNotes(notesSorted());
    render();

    const added = mod12(midi);
    if (state.notes.has(midi)) {
      state.lastAdded = added;
      setTimeout(() => {
        state.lastAdded = null;
        document.querySelectorAll('.pill.is-new').forEach((el) => el.classList.remove('is-new'));
      }, 750);
    }
  }

  function transpose(delta) {
    if (!state.notes.size) return;
    const next = new Set();
    state.notes.forEach((m) => {
      const n = m + delta;
      if (n > 0 && n < 128) next.add(n);
    });
    if (!next.size) return;
    state.notes = next;
    if (state.explicitType) state.root = mod12(state.root + delta);
    state.scaleManual = false;
    render();
    if (state.chordPlaying) A.setNotes(notesSorted());
  }

  function clearNotes() {
    if (state.seqPlaying) stopSequence();
    if (state.scalePlaying) stopScale();
    state.scaleManual = false;
    state.notes.clear();
    state.explicitType = null;
    if (state.chordPlaying) A.setNotes(notesSorted());
    render();
  }

  function applyPicker() {
    if (state.scalePlaying) stopScale();
    state.scaleManual = false;
    const root = parseInt($('rootSel').value, 10);
    const typeId = $('typeSel').value;
    const chord = T.CHORDS[typeId];
    if (!chord || Number.isNaN(root)) return;

    const voicing = T.voicingOf(chord);
    const base = PICKER_BASE + root;
    state.notes = new Set(voicing.map((iv) => base + iv));
    state.root = root;
    state.explicitType = typeId;
    render();
    if (state.activeStep >= 0 && state.sequence[state.activeStep]) playCurrent();
    else previewChord();
  }

  /* Cuadrícula completa de acordes: filas por tipo, columnas por tónica */
  function renderChordGrid() {
    const grid = $('chordGrid');
    if (!grid) return;
    grid.textContent = '';

    const corner = document.createElement('div');
    corner.className = 'cg-corner';
    grid.appendChild(corner);

    for (let root = 0; root < 12; root++) {
      const h = document.createElement('div');
      h.className = 'cg-root';
      h.textContent = T.noteName(root, { flat: root === 6 || root === 1 || root === 8 || root === 3 || root === 10 });
      grid.appendChild(h);
    }

    T.GROUPS.forEach((group) => {
      const g = document.createElement('div');
      g.className = 'cg-group';
      g.textContent = group.title;
      grid.appendChild(g);

      group.items.forEach((id) => {
        const type = T.CHORDS[id];
        if (!type) return;

        const lab = document.createElement('div');
        lab.className = 'cg-type';
        lab.textContent = type.es || type.label || id;
        grid.appendChild(lab);

        for (let root = 0; root < 12; root++) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cg-cell';
          b.setAttribute('data-root', String(root));
          b.setAttribute('data-type', id);
          b.textContent = T.chordSymbol(root, type).replace('b', '♭').replace('#', '♯');
          b.addEventListener('click', () => {
            $('rootSel').value = String(root);
            $('typeSel').value = id;
            applyPicker();
            syncGridSelection();
          });
          grid.appendChild(b);
        }
      });
    });

    syncGridSelection();
  }

  function syncGridSelection() {
    const grid = $('chordGrid');
    if (!grid) return;
    const r = $('rootSel') ? $('rootSel').value : '';
    const t = $('typeSel') ? $('typeSel').value : '';
    grid.querySelectorAll('.cg-cell').forEach((b) => {
      b.classList.toggle('is-sel', b.getAttribute('data-root') === r && b.getAttribute('data-type') === t);
    });
    grid.querySelectorAll('.cg-root').forEach((h, i) => {
      h.classList.toggle('is-sel', String(i) === r);
    });
  }

  function syncPickerFromChord() {
    if (state.explicitType && T.CHORDS[state.explicitType]) {
      $('rootSel').value = String(state.root);
      $('typeSel').value = state.explicitType;
      syncGridSelection();
      return;
    }
    const info = currentInfo();
    if (!info || !info.chord) return;
    $('rootSel').value = String(info.root);
    $('typeSel').value = info.chord.id;
    syncGridSelection();
  }

  /* ---------------------------------------------------------------- */
  /* Sonido                                                           */
  /* ---------------------------------------------------------------- */
  function syncBassOptions() {
    A.setLayerOptions('bass', {
      waveform: state.bass.waveform,
      gain: 0.9 * state.bass.volume
    });
  }

  function syncBassUI() {
    const b = state.bass;
    const on = $('bassOn');
    const wav = $('bassWave');
    const vol = $('bassVol');
    const fig = $('bassFigure');
    const len = $('bassLength');
    const dn = $('bassOctDown');
    const up = $('bassOctUp');
    if (on) on.checked = !!b.enabled;
    if (wav) wav.value = b.waveform;
    if (vol) vol.value = String(b.volume);
    if (fig) fig.value = String(b.figure);
    if (len) len.value = String(b.length);
    if (dn) dn.classList.toggle('is-active', (b.octave || 0) < 0);
    if (up) up.classList.toggle('is-active', (b.octave || 0) > 0);
    syncBassOptions();
  }

  function startBass(startTime, totalDur) {
    const b = state.bass;
    if (!b.enabled) return;
    if (!state.info || state.info.root == null) return;

    const note = Math.max(0, Math.min(127, 36 + state.info.root + (b.octave || 0) * 12));
    const beat = 60 / A.Settings.bpm;
    const interval = Math.max(0.05, b.figure * beat);
    const dur = Math.max(0.04, b.length * beat);
    const strikes = totalDur ? Math.max(1, Math.round(totalDur / interval)) : 1;

    A.setLayerOptions('bass', { waveform: b.waveform, gain: 0.9 * b.volume });
    A.pattern([note], {
      layer: 'bass',
      startTime: startTime,
      strikes: strikes,
      intervalMs: interval * 1000,
      durMs: dur * 1000,
      repeat: !totalDur
    });

    if (isPro() && MIDI.enabled) {
      const n = totalDur ? strikes : Math.max(1, Math.round((4 * beat) / interval));
      midiLater(startTime, () => MIDI.sendPattern([note], n, interval * 1000, dur * 1000, state.bassChannel));
    }
  }

  function midiLater(targetTime, fn) {
    const delay = targetTime ? Math.max(0, (targetTime - A.now()) * 1000) : 0;
    if (delay < 20) fn();
    else setTimeout(fn, delay);
  }

  function stopBass() {
    A.stopLayer('bass');
    if (isPro() && MIDI.enabled) MIDI.stopChannel(state.bassChannel);
  }

  function syncChordNotes() {
    if (state.chordPlaying) A.setNotes(notesSorted());
  }

  /* Audición rápida (una sola vez) del acorde actual, por la capa Preview */
  function previewChord(notes) {
    const list = (notes && notes.length ? notes.slice() : notesSorted());
    if (!list.length) return;
    if (state.seqPlaying) stopSequence();
    if (state.chordPlaying) stopPlay();
    A.ensure();
    A.setLayerOptions('preview', { gain: state.chordVolume });
    const at = A.now() + 0.03;
    list.forEach((m, i) => A.spawn(m, at + i * 0.012, 0.9, 0.8, 'preview'));
    if (isPro() && MIDI.enabled) {
      try { MIDI.sendNotes(list, 800, state.chordChannel || 1); } catch (e) { /* sin salida */ }
    }
  }

  /* Play de acorde: una sola vez, por la capa Acorde */
  function playChordOnce(layer) {
    const L = layer || 'chord';
    const notes = notesSorted();
    if (!notes.length) { flash(t('msg.firstNote')); return; }
    A.ensure();
    A.setLayerOptions(L, { gain: state.chordVolume });
    const at = A.now() + 0.03;
    notes.forEach((m, i) => A.spawn(m, at + i * 0.012, 1.2, 0.85, L));
    if (isPro() && MIDI.enabled) {
      try { MIDI.sendNotes(notes, 1000, state.chordChannel || 1); } catch (e) { /* sin salida */ }
    }
  }

  /* Teclado de PC para tocar en tiempo real (botón Keyboard Piano) */
  const KB_MAP = { z: 0, s: 1, x: 2, d: 3, c: 4, v: 5, g: 6, b: 7, h: 8, n: 9, j: 10, m: 11 };
  const KB_MAP_ALT = { 'z': 0, 's': 1, 'x': 2, 'd': 3, 'c': 4, 'v': 5, 'g': 6, 'b': 7, 'h': 8, 'n': 9, 'j': 10, 'm': 11 };

  function updateKbPianoBtn() {
    const b = $('kbPianoBtn');
    if (!b) return;
    b.classList.toggle('is-active', state.kbPiano);
    b.setAttribute('aria-pressed', state.kbPiano ? 'true' : 'false');
    b.textContent = 'Keyboard Piano · C' + state.kbOctave;
  }

  function playKbNote(offset) {
    const midi = 12 * (state.kbOctave + 1) + offset;
    A.ensure();
    A.setLayerOptions('chord', { gain: state.chordVolume });
    A.spawn(midi, A.now() + 0.01, 0.65, 0.85, 'chord');
    if (isPro() && MIDI.enabled) {
      try { MIDI.sendNotes([midi], 500, state.chordChannel || 1); } catch (e) { /* sin salida */ }
    }
  }

  function shiftKbOctave(dir) {
    state.kbOctave = Math.max(1, Math.min(6, state.kbOctave + dir));
    updateKbPianoBtn();
    flash('Octava C' + state.kbOctave);
  }

  function playCurrent() {
    const notes = notesSorted();
    if (!notes.length) {
      flash(t('msg.firstNote'));
      return;
    }
    state.chordPlaying = true;
    rollPlaying = true;
    rollPlayStart = A.now() + 0.06;
    startTimelineCursor();
    mmcSchedule(rollPlayStart, state.activeStep, 'chord');
    if (rollCurTimer) { /* ya corriendo */ }
    startRollCursorTimer();
    A.setLayerOptions('chord', { gain: state.chordVolume });

    const st = (state.activeStep >= 0 && state.activeStep < state.sequence.length)
      ? state.sequence[state.activeStep] : null;

    if (st) {
      scheduleChordBlock(st, A.now() + 0.06, 'chord');
      /* La pista de audio también arranca en el acorde elegido */
      startAudioTrack(A.now() + 0.06, state.activeStep);
    } else {
      A.start(notes, { mode: 'block', repeat: state.chordLoop, bpm: A.Settings.bpm });
      startChordMidiLoop();
    }

    updatePlayBtn();

    if (state.scaleAutoplay && selectedScale()) {
      startScaleAt(A.now() + 0.06);
      state.scalePlaying = true;
      updateScaleBtn();
    }

    if (state.bass.enabled) {
      const beat = 60 / A.Settings.bpm;
      startBass(A.now() + 0.05, state.chordLoop ? null : beat * 2);
    }

    if (state.arpAuto && state.arp) {
      startArpAt(A.now() + 0.06);
    }

    playRollAt(A.now() + 0.06, state.activeStep);

    if (state.triadAuto && state.triad) {
      startTriadAt(A.now() + 0.06);
    }

    if (state.seqArp.auto) {
      const cols = state.seqArp.cols;
      const stepSec = ((60 / A.Settings.bpm) / 4) / (state.seqArp.speed || 1);
      startSeqArpAt(A.now() + 0.06, cols * stepSec);
    }

    if (!state.drumMuted && hasDrumHits(state.drums)) {
      const beat = 60 / A.Settings.bpm;
      const colDur = (beat / 4) / (state.drums.speed || 1);
      const at = A.now() + 0.05;
      A.drumStart(
        { rows: state.drums.rows, length: state.drums.length, colDur: colDur },
        { startTime: at, totalDur: state.drums.length * colDur }
      );
      state.drumClock = { start: at, colDur: colDur, length: state.drums.length };
      startCursorLoop();
    }
  }

  function midiChord(notes, durMs) {
    if (!isPro() || !MIDI.enabled) return;
    MIDI.sendNotes(notes, durMs, state.chordChannel);
    if (state.bass.enabled && state.info && state.info.root != null) {
      MIDI.sendNotes([36 + state.info.root + (state.bass.octave || 0) * 12], durMs, state.bassChannel);
    }
  }

  function midiBassBar() {
    if (!state.bass.enabled || !isPro() || !MIDI.enabled) return;
    if (!state.info || state.info.root == null) return;
    const beat = 60 / A.Settings.bpm;
    const interval = Math.max(0.05, state.bass.figure * beat);
    const dur = Math.max(0.04, state.bass.length * beat);
    const n = Math.max(1, Math.round((4 * beat) / interval));
    const note = Math.max(0, Math.min(127, 36 + state.info.root + (state.bass.octave || 0) * 12));
    MIDI.sendPattern([note], n, interval * 1000, dur * 1000, state.bassChannel);
  }

  let chordStrikeTimers = [];
  let chordClickTimers = [];

  function clearChordClicks() {
    chordClickTimers.forEach((id) => clearTimeout(id));
    chordClickTimers = [];
    stopMetro();
  }
  let chordLoopTimer = null;
  let rollLoopTimer = null;
  let rollLoopOn = false;

  function clearRollLoop() {
    if (rollLoopTimer) { clearTimeout(rollLoopTimer); rollLoopTimer = null; }
  }

  function clearChordLoopTimer() {
    if (chordLoopTimer) { clearTimeout(chordLoopTimer); chordLoopTimer = null; }
  }

  /* Programa un bloque del acorde respetando compases y figura.
     Si el loop está activo, se vuelve a llamar al terminar. */
  function scheduleChordBlock(st, start, layer) {
    if (!st) return;
    const playLayer = layer || 'seq';

    const beat = 60 / (st.bpm || A.Settings.bpm);
    const bpb = st.beatsPerBar || 4;
    const bars = Math.max(0.25, st.bars || 1);
    const stepDur = bars * bpb * beat;
    const figure = st.beats || 4;
    const interval = Math.max(0.06, (figure / 4) * bpb * beat);
    const strikes = Math.max(1, Math.round(stepDur / interval));

    A.pattern(notesSorted(), {
      startTime: start,
      strikes: strikes,
      intervalMs: interval * 1000,
      durMs: interval * 920,
      layer: playLayer
    });

    /* El piano roll del paso se toca junto con el acorde (y en cada vuelta) */
    playRollAt(start, state.activeStep);

    /* Metrónomo en modo "chord": clics mientras suena el acorde,
       programados con timers para poder cortarlos con ESC. */
    if (state.metronome === 'chord' || state.metronome === 'on') {
      const period = state.metroHalf ? beat * 2 : beat;
      const nClicks = Math.max(1, Math.round(stepDur / period));
      clearChordClicks();
      for (let k = 0; k < nClicks; k++) {
        const at = start + k * period;
        const id = setTimeout(() => {
          if (!state.chordPlaying) return;
          clickBoth(A.now() + 0.01);
        }, Math.max(0, (at - A.now()) * 1000));
        chordClickTimers.push(id);
      }
    }

    clearChordStrikes();
    for (let k = 0; k < strikes; k++) {
      const at = start + k * interval;
      const id = setTimeout(() => {
        if (!state.chordPlaying || state.seqPlaying) return;
        if (isPro() && MIDI.enabled) midiChord(notesSorted(), interval * 950);
      }, Math.max(0, (at - A.now()) * 1000));
      chordStrikeTimers.push(id);
    }

    clearChordLoopTimer();
    const totalMs = Math.max(150, strikes * interval * 1000);
    chordLoopTimer = setTimeout(() => {
      if (!state.chordPlaying || state.seqPlaying) return;
      if (state.chordLoop) {
        scheduleChordBlock(st, A.now() + 0.02, layer);
        playRollAt(A.now() + 0.02, state.activeStep);
        /* La pista vuelve al punto de ese acorde en cada vuelta */
        startAudioTrack(A.now() + 0.02, state.activeStep);
      } else {
        stopPlay();
      }
    }, totalMs);
  }

  function clearChordStrikes() {
    chordStrikeTimers.forEach((id) => clearTimeout(id));
    chordStrikeTimers = [];
  }

  function startChordMidiLoop() {
    clearChordMidiLoop();
    if (!isPro() || !MIDI.enabled) return;
    const notes = notesSorted();
    if (!notes.length) return;
    const step = (60000 / A.Settings.bpm) * 2;
    midiChord(notes, step * 0.95);
    if (state.chordLoop) {
      chordMidiTimer = setInterval(() => {
        if (!state.chordPlaying) { clearChordMidiLoop(); return; }
        midiChord(notesSorted(), step * 0.95);
        midiBassBar();
      }, step);
    }
  }

  function clearChordMidiLoop() {
    if (chordMidiTimer) { clearInterval(chordMidiTimer); chordMidiTimer = null; }
  }

  function midiBusy() {
    return state.chordPlaying || state.seqPlaying || state.scalePlaying;
  }

  function stopAllSound() {
    if (state.seqPlaying) stopSequence();
    if (state.chordPlaying) stopPlay();
    if (state.scalePlaying) stopScale();
    if (state.drumAudition) {
      A.stopDrum();
      state.drumAudition = false;
      updateDrumControls();
    }
    state.drumClock = null;
    A.stop();
    if (isPro() && MIDI.enabled) MIDI.allNotesOff();
  }

  function stopPlay() {
    mmcStop();
    A.stopLayer('chord');
    A.stopTrack();
    clearChordClicks();
    clearChordStrikes();
    clearChordLoopTimer();
    rollPlaying = false;
    clearRollTimers();
    if (!state.seqPlaying) stopRollCursorTimer();
    stopBass();
    clearChordMidiLoop();
    state.chordPlaying = false;
    updatePlayBtn();
    if (isPro() && MIDI.enabled) {
      MIDI.stopChannel(state.chordChannel);
      if (state.bass.enabled) MIDI.stopChannel(state.bassChannel);
    }
  }

  function togglePlay() {
    if (state.chordPlaying) stopPlay(); else playCurrent();
  }

  A.onEnd = function (layer) {
    if (layer === 'chord') {
      state.chordPlaying = false;
      A.stopLayer('bass');
      updatePlayBtn();
    } else if (layer === 'scale') {
      state.scalePlaying = false;
      updateScaleBtn();
    } else if (layer === 'arp') {
      state.arpPlaying = false;
      updateArpBtn();
    }
  };

  /* ---------------------------------------------------------------- */
  function addCurrent() {
    const info = currentInfo();
    const drumsOnly = hasDrumHits(state.drums);
    if ((!info || !info.notes.length) && !drumsOnly) {
      flash(t('msg.buildChord'));
      return;
    }
    const editing = state.editingIndex != null && !!state.sequence[state.editingIndex];
    const prev = editing ? state.sequence[state.editingIndex] : null;
    const sc = selectedScale();
    const entry = {
      notes: info ? info.notes.slice() : [],
      symbol: info ? (info.symbol || info.pcs.map(localNote).join(' ')) : '—',
      name: info ? info.name : t('chord.rest'),
      root: info ? info.root : null,
      typeId: info ? state.explicitType : null,
      beatsPerBar: state.beatsPerBar,
      free: {
        frets: Object.assign({}, state.freeFrets || {}),
        notes: Object.assign({}, state.free || {})
      },
      bars: prev ? (prev.bars || 1) : 1,
      beats: prev ? (prev.beats || 4) : 4,
      scaleId: sc ? sc.id : null,
      scaleRoot: sc ? state.scaleRoot : null,
      scaleName: sc ? scaleLabel(sc) : null,
      drums: cloneDrums(state.drums),
      section: prev ? (prev.section || null) : null,
      bass: Object.assign({}, state.bass),
      scaleAuto: state.scaleAutoplay,
      arpAuto: state.arpAuto,
      arpKey: state.arp ? state.arp.key : null,
      triadAuto: state.triadAuto,
      seqarp: cloneSeqArp(state.seqArp)
    };

    if (editing) {
      state.sequence[state.editingIndex] = Object.assign({}, prev, entry);
      state.editingIndex = null;
    } else {
      state.sequence.push(entry);
    }

    renderSteps();
    updateEditUI();
    flash(editing ? t('msg.updated') : t('msg.added', { sym: info.symbol || '' }));
    playCurrent();
  }

  function editStep(i) {
    const step = state.sequence[i];
    if (!step) return;
    const info = currentInfo();
    if (!info || !info.notes.length) {
      flash(t('msg.buildChord'));
      return;
    }
    const sc = selectedScale();
    state.sequence[i] = Object.assign({}, step, {
      notes: info.notes.slice(),
      symbol: info.symbol || info.pcs.map(localNote).join(' '),
      name: info.name,
      root: info.root,
      typeId: state.explicitType,
      free: {
        frets: Object.assign({}, state.freeFrets || {}),
        notes: Object.assign({}, state.free || {})
      },
      scaleId: sc ? sc.id : null,
      scaleRoot: sc ? state.scaleRoot : null,
      scaleName: sc ? scaleLabel(sc) : null,
      drums: cloneDrums(state.drums),
      bass: Object.assign({}, state.bass),
      scaleAuto: state.scaleAutoplay,
      arpAuto: state.arpAuto,
      arpKey: state.arp ? state.arp.key : null,
      triadAuto: state.triadAuto,
      seqarp: cloneSeqArp(state.seqArp)
    });
    state.activeStep = i;
    renderStepEditor();
    if (play) requestAnimationFrame(() => focusStepRow(i));
    state.editingIndex = null;
    renderSteps();
    updateEditUI();
    flash(t('msg.savedStep'));
  }

  function cancelEdit() {
    if (state.editingIndex == null) return;
    state.editingIndex = null;
    renderSteps();
    updateEditUI();
  }

  function updateEditUI() {
    const add = $('addBtn');
    const cancel = $('cancelEdit');
    const editing = state.editingIndex != null;
    if (add) add.textContent = editing ? t('chord.saveEdit') : t('chord.add');
    if (cancel) cancel.hidden = !editing;
  }

  function cycleStepMeter(i) {
    const step = state.sequence[i];
    if (!step) return;
    const cur = step.beatsPerBar || 4;
    step.beatsPerBar = cur === 4 ? 3 : (cur === 3 ? 2 : 4);
    if (i === state.activeStep) setMeter(step.beatsPerBar);
    renderSteps();
  }

  function cycleBars(i) {
    const step = state.sequence[i];
    if (!step) return;
    const cur = step.bars || 1;
    const idx = BARS_CYCLE.indexOf(cur);
    step.bars = BARS_CYCLE[(idx === -1 ? 0 : idx + 1) % BARS_CYCLE.length];
    renderSteps();
  }

  function cycleBeats(i) {
    const step = state.sequence[i];
    if (!step) return;
    const cur = step.beats || 4;
    let idx = -1;
    for (let k = 0; k < BEATS_CYCLE.length; k++) {
      if (Math.abs(BEATS_CYCLE[k] - cur) < 0.02) { idx = k; break; }
    }
    step.beats = BEATS_CYCLE[(idx + 1) % BEATS_CYCLE.length];
    renderSteps();
  }

  function moveStep(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= state.sequence.length) return;
    const tmp = state.sequence[i];
    state.sequence[i] = state.sequence[j];
    state.sequence[j] = tmp;
    if (state.activeStep === i) state.activeStep = j;
    else if (state.activeStep === j) state.activeStep = i;
    renderSteps();
  }

  function copyStepFree(step) {
    if (!step || !step.free) return { frets: {}, notes: {} };
    return {
      frets: Object.assign({}, step.free.frets || {}),
      notes: Object.assign({}, step.free.notes || {})
    };
  }

  function copyStep(i) {
    const step = state.sequence[i];
    if (!step) return;
    state.sequence.splice(i + 1, 0, {
      notes: step.notes.slice(),
      symbol: step.symbol,
      name: step.name,
      root: step.root,
      typeId: step.typeId,
      bars: step.bars || 1,
      beats: step.beats || 4,
      scaleId: step.scaleId,
      scaleRoot: step.scaleRoot,
      scaleName: step.scaleName,
      drums: cloneDrums(step.drums),
      section: step.section || null,
      bass: Object.assign({}, step.bass || state.bass),
      scaleAuto: !!step.scaleAuto,
      arpAuto: !!step.arpAuto,
      arpKey: step.arpKey || null,
      seqarp: cloneSeqArp(step.seqarp),
      beatsPerBar: step.beatsPerBar || 4,
      bpm: step.bpm || null,
      roll: (step.roll && step.roll.notes && step.roll.notes.length)
        ? { grid: step.roll.grid || 4, notes: step.roll.notes.map((n) => ({ p: n.p, s: n.s, l: n.l, v: n.v || 100, str: n.str, fret: n.fret })) }
        : null,
      triadAuto: !!step.triadAuto,
      free: copyStepFree(step)
    });
    renderSteps();
    renderStructure();
    flash(t('msg.copied', { sym: step.symbol }));
  }

  function removeStep(i) {
    state.sequence.splice(i, 1);
    if (state.activeStep >= state.sequence.length) state.activeStep = -1;
    renderSteps();
  }

  function genChord(rootPc, typeId) {
    const chord = T.CHORDS[typeId];
    if (!chord) return null;
    const r = T.mod12(rootPc);
    return {
      root: r,
      typeId: typeId,
      notes: T.voicingOf(chord).map((iv) => PICKER_BASE + r + iv),
      symbol: T.chordSymbol(r, chord),
      name: T.esName(r) + ' ' + chord.es
    };
  }

  function genDiatonic(rootPc, minor, degree) {
    const majorTypes = ['maj', 'min', 'min', 'maj', 'maj', 'min', 'dim'];
    const minorTypes = ['min', 'dim', 'maj', 'min', 'min', 'maj', 'maj'];
    const majorScale = [0, 2, 4, 5, 7, 9, 11];
    const minorScale = [0, 2, 3, 5, 7, 8, 10];
    const scale = minor ? minorScale : majorScale;
    const types = minor ? minorTypes : majorTypes;
    return genChord(rootPc + scale[degree], types[degree]);
  }

  function generateSong(skipConfirm) {
    if (!skipConfirm && !window.confirm(t('gen.confirm'))) return;
    stopSequence();

    const minor = Math.random() < 0.45;
    const root = Math.floor(Math.random() * 12);
    const majorProgs = [[0, 4, 5, 3], [0, 5, 3, 4], [5, 3, 0, 4], [0, 3, 0, 4], [1, 4, 0, 5]];
    const minorProgs = [[0, 5, 2, 6], [0, 3, 4, 0], [0, 6, 5, 6], [0, 3, 5, 6]];
    const progs = minor ? minorProgs : majorProgs;
    const pick = () => progs[Math.floor(Math.random() * progs.length)];

    const verse = pick();
    const chorus = pick();
    const bridge = pick();

    const plan = [
      { name: 'intro', prog: [verse[0], verse[1]] },
      { name: 'verse', prog: verse },
      { name: 'chorus', prog: chorus },
      { name: 'bridge', prog: bridge },
      { name: 'interlude', prog: [chorus[0], chorus[1]] },
      { name: 'verse', prog: verse },
      { name: 'chorus', prog: chorus },
      { name: 'outro', prog: [chorus[0], chorus[1]] }
    ];

    const steps = [];
    const sections = [];

    const seen = {};
    plan.forEach((part) => {
      seen[part.name] = (seen[part.name] || 0) + 1;
      const secName = seen[part.name] === 1 ? part.name : part.name + '-' + seen[part.name];
      sections.push(secName);
      part.prog.forEach((deg) => {
        const ch = genDiatonic(root, minor, deg);
        if (!ch) return;
        steps.push({
          notes: ch.notes,
          symbol: ch.symbol,
          name: ch.name,
          root: ch.root,
          typeId: ch.typeId,
          bars: 1,
          beats: 4,
          scaleId: null,
          scaleRoot: null,
          scaleName: null,
          drums: emptyDrums(),
          section: secName,
          bass: { enabled: false, waveform: 'triangle', volume: 0.8, figure: 2, length: 1, octave: 0 },
          scaleAuto: false,
          arpAuto: false,
          arpKey: null,
          seqarp: cloneSeqArp(null)
        });
      });
    });

    state.sequence = steps;
    state.sections = sections;
    state.activeStep = -1;
    state.editingIndex = null;
    renderSteps();
    updateEditUI();
    flash(t('gen.done') + ' · ' + localNote(root) + (minor ? ' menor' : ' mayor'));
  }

  function updateSeqFile() {
    const el = $('seqFileName');
    if (el) el.textContent = state.seqName || t('seq.untitled');
  }

  function clearSequence() {
    stopSequence();
    state.sequence = [];
    state.sections = [];
    state.seqName = t('seq.untitled');
    updateSeqFile();
    state.activeStep = -1;
    state.editingIndex = null;
    renderSteps();
    updateEditUI();
  }

  /* Lleva la lista de acordes hasta el paso indicado, centrándolo
     si está fuera del área visible. */
  function focusStepRow(i) {
    const list = $('steps');
    if (!list) return;
    const row = list.querySelector('.step[data-index="' + i + '"]');
    if (!row) return;

    const lr = list.getBoundingClientRect();

    if (list.scrollHeight > list.clientHeight + 4) {
      const rr = row.getBoundingClientRect();
      if (rr.top < lr.top || rr.bottom > lr.bottom) {
        list.scrollTop += (rr.top - lr.top) - Math.max(0, (lr.height - rr.height) / 2);
      }
      return;
    }

    /* Si la lista no tiene scroll propio, acercamos la página a la tarjeta */
    if (lr.bottom < 80 || lr.top > window.innerHeight - 80) {
      try {
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch (e) {
        window.scrollTo(0, Math.max(0, lr.top + window.scrollY - 120));
      }
    }
  }

  function loadStep(i, play) {
    const step = state.sequence[i];
    if (!step) return;
    if (state.scalePlaying) stopScale();
    state.notes = new Set(step.notes);
    state.root = step.root;
    state.explicitType = step.typeId || null;
    if (step.scaleId) {
      state.scaleId = step.scaleId;
      state.scaleRoot = step.scaleRoot != null ? step.scaleRoot : step.root;
      state.scaleManual = true;
    } else {
      state.scaleManual = false;
    }
    state.activeStep = i;
    state.freeFrets = (step.free && step.free.frets) ? Object.assign({}, step.free.frets) : {};

    /* Limpieza: si el diapasón Free tiene exactamente la forma que genera el
       piano roll (versiones anteriores la volcaban), se descarta. */
    if (step.roll && step.roll.notes && step.roll.notes.length
        && Object.keys(state.freeFrets).length) {
      const auto = assignShape(step.roll.notes);
      const a = Object.keys(auto).sort().join(',');
      const b = Object.keys(state.freeFrets).sort().join(',');
      if (a && a === b) {
        step.free = step.free || {};
        step.free.frets = {};
        state.freeFrets = {};
      }
    }
    state.free = (step.free && step.free.notes) ? Object.assign({}, step.free.notes) : {};
    renderFreeGrid();
    renderFreeInfo();
    if (step.beatsPerBar) setMeter(step.beatsPerBar);
    state.scaleProbe = new Set();
    state.scaleOmit = new Set();
    state.drums = cloneDrums(step.drums);
    state.scaleAutoplay = !!step.scaleAuto;
    state.arpAuto = !!step.arpAuto;
    state.triadAuto = !!step.triadAuto;
    if (step.seqarp) {
      state.seqArp = cloneSeqArp(step.seqarp);
      seqArpSig = '';
    }
    state.arpKeyPending = step.arpKey || null;
    updateScaleControls();
    updateArpBtn();
    updateTriadBtn();
    updateSeqArpBtn();
    if (step.bass) {
      state.bass = Object.assign({
        enabled: false,
        waveform: 'triangle',
        volume: 0.8,
        figure: 2,
        length: 1,
        octave: 0
      }, step.bass);
      syncBassUI();
    }
    if (state.chordPlaying) A.setNotes(notesSorted());
    render();
    syncDrums();
    if (play) {
      playCurrent();
      requestAnimationFrame(() => focusStepRow(i));
    }
  }

  function playSequence(opts) {
    const fast = !!(opts && opts.fast);
    if (!state.sequence.length) return;
    if (state.seqPlaying) { stopSequence(); return; }
    A.ensure();
    state.seqPlaying = true;
    state.seqIndex = (state.abLoop && state.loopA >= 0 && state.loopA < state.sequence.length)
      ? state.loopA
      : ((state.activeStep >= 0 && state.activeStep < state.sequence.length)
        ? state.activeStep
        : 0);
    if (state.editingIndex != null) cancelEdit();

    /* Cuenta de entrada: un compás de clics siempre, aunque el metrónomo esté apagado */
    const firstStep = state.sequence[state.seqIndex] || {};
    const beat = 60 / (firstStep.bpm || A.Settings.bpm);
    const countBeats = state.countIn
      ? Math.max(2, state.countInMeter || firstStep.beatsPerBar || state.beatsPerBar || 4)
      : 0;
    const countStart = A.now() + (fast ? 0.03 : 0.25);
    for (let k = 0; k < countBeats; k++) {
      clickBoth(countStart + k * beat);
    }

    seqOrigin = countStart + countBeats * beat;
    seqStepStart = seqOrigin;
    updateSeqPlay();
    /* Los clics de la secuencia los programa cada paso, con su tempo.
       El metrónomo suelto se detiene para no cruzarse. */
    stopMetro();
    tlWindows = [];
    startTimelineCursor();
    startRollCursorTimer();
    mmcSchedule(seqOrigin, state.seqIndex, 'seq');
    startAudioTrack(seqOrigin, state.seqIndex);
    scheduleStep();
  }

  function scheduleStep() {
    if (!state.seqPlaying) return;
    if (state.seqIndex >= state.sequence.length) {
      if (state.seqLoop) state.seqIndex = 0;
      else { stopSequence(); return; }
    }

    const i = state.seqIndex;
    const step = state.sequence[i];
    loadStep(i, false);

    const nextIdx = (i + 1 < state.sequence.length) ? (i + 1) : (state.seqLoop ? 0 : -1);
    renderNextChord(nextIdx >= 0 ? state.sequence[nextIdx] : null);

    const beat = 60 / (step.bpm || A.Settings.bpm);
    const bars = Math.max(0.25, step.bars || 1);
    const figure = step.beats || 4;
    const stepDur = bars * (step.beatsPerBar || 4) * beat;
    seqCurrentStart = seqStepStart;

    /* Ventana de tiempo de este paso, para el cursor de la línea de tiempo */
    {
      const b0 = beatsBefore(i);
      tlWindows.push({
        t0: seqStepStart,
        t1: seqStepStart + stepDur,
        b0: b0,
        b1: b0 + (stepDur / beat)
      });
      if (tlWindows.length > 64) tlWindows.shift();
    }

    /* Un clic por pulso del paso, con SU tempo y su compás. */
    if (state.metronome !== 'off') {
      const period = state.metroHalf ? beat * 2 : beat;
      const nClicks = Math.max(1, Math.round(stepDur / period));
      for (let k = 0; k < nClicks; k++) clickBoth(seqStepStart + k * period);
    }
    const bpbNow = step.beatsPerBar || 4;
    const interval = Math.max(0.06, (figure / 4) * bpbNow * beat);
    const strikes = Math.max(1, Math.round(stepDur / interval));
    const notes = notesSorted();

    if (notes.length) {
      A.pattern(notes, {
        startTime: seqStepStart,
        strikes: strikes,
        intervalMs: interval * 1000,
        durMs: interval * 920,
        keepTail: true
      });
    }
    if (isPro() && MIDI.enabled && notes.length) {
      const bassRoot = (state.bassOut && state.info && state.info.root != null) ? state.info.root : null;
      const sendMidi = () => {
        MIDI.sendPattern(notes, strikes, interval * 1000, interval * 900, state.chordChannel);
        if (bassRoot != null) {
          MIDI.sendNotes([36 + bassRoot], stepDur * 0.9, state.bassChannel);
        }
      };
      const waitMs = Math.max(0, (seqStepStart - A.now()) * 1000);
      if (waitMs < 25) sendMidi();
      else setTimeout(sendMidi, waitMs);
    }

    if (!state.drumMuted && hasDrumHits(step.drums)) {
      const colDur = (beat / 4) / (step.drums.speed || 1);
      A.drumStart(
        { rows: step.drums.rows, length: step.drums.length, colDur: colDur },
        { startTime: seqStepStart, totalDur: stepDur }
      );
      state.drumClock = { start: seqStepStart, colDur: colDur, length: step.drums.length };
      startCursorLoop();
    } else {
      state.drumClock = null;
    }

    if (state.scaleAutoplay && selectedScale()) {
      startScaleAt(seqStepStart, stepDur);
      state.scalePlaying = true;
      updateScaleBtn();
    }

    if (state.arpAuto && state.arp) {
      startArpAt(seqStepStart, stepDur);
    }

    if (state.seqArp.auto) startSeqArpAt(seqStepStart, stepDur);
    if (state.triadAuto && state.triad) startTriadAt(seqStepStart, stepDur);

    /* Notas del piano roll de este paso */
    if (step.roll && step.roll.notes && step.roll.notes.length) {
      step.roll.notes.forEach((n) => {
        const at = seqStepStart + n.s * beat;
        const durSec = Math.max(0.08, n.l * beat * 0.92);
        const delay = Math.max(0, (at - A.now()) * 1000);
        const id = setTimeout(() => {
          A.spawn(n.p, A.now() + 0.01, durSec, 0.85, 'roll');
          if (isPro() && MIDI.enabled) {
            MIDI.sendNotes([n.p], durSec * 1000, state.rollChannel);
          }
        }, delay);
        rollTimers.push(id);
      });
    }

    if (state.bass.enabled) startBass(seqStepStart, stepDur);

    seqStepStart += stepDur;
    const lastIndex = state.sequence.length - 1;
    if (state.abLoop && state.loopB >= 0 && state.loopA >= 0 && state.seqIndex >= state.loopB) {
      state.seqIndex = state.loopA;
      startAudioTrack(seqStepStart, state.seqIndex);
    } else if (state.seqIndex >= lastIndex && state.seqLoop) {
      state.seqIndex = 0;
      startAudioTrack(seqStepStart, 0);
    } else {
      state.seqIndex++;
    }
    const waitMs = Math.max(60, (seqStepStart - A.now()) * 1000 - 40);
    seqTimer = setTimeout(scheduleStep, waitMs);
  }

  function renderNextChord(step) {
    const box = $('chordNextBox');
    const svg = $('nextChord');
    if (!box || !svg) return;

    if (!step || !step.notes || !step.notes.length) {
      svg.textContent = '';
      const msg = svgEl('text', { x: 80, y: 100, class: 'oc-empty', 'text-anchor': 'middle' });
      msg.textContent = '—';
      svg.appendChild(msg);
      if ($('nextName')) $('nextName').textContent = '';
      return;
    }

    const pcs = step.notes.map((n) => T.mod12(n));
    const info = { pcs: pcs, root: step.root, symbol: step.symbol || '' };
    if ($('nextName')) {
      $('nextName').textContent = lang() === 'en' ? (step.symbol || '') : (step.name || step.symbol || '');
    }
    drawOpenChord(svg, info);
  }

  function stopSequence() {
    state.seqPlaying = false;
    mmcStop();
    clearRollTimers();
    A.stopTrack();
    stopRollCursorTimer();
    renderNextChord(null);
    if (tlRaf) { cancelAnimationFrame(tlRaf); tlRaf = null; }
    const ph = document.querySelector('.tl-playhead');
    if (ph) ph.style.display = 'none';
    if (seqTimer) { clearTimeout(seqTimer); seqTimer = null; }
    state.activeStep = -1;
    if (state.metronome === 'auto') stopMetro();
    else if (state.metronome === 'on') startMetro();
    A.stopLayer('seq');
    A.stopLayer('bass');
    A.stopDrum();
    state.drumClock = null;
    if (isPro() && MIDI.enabled) {
      MIDI.stopChannel(state.chordChannel);
      if (state.bassOut) MIDI.stopChannel(state.bassChannel);
    }
    updateSeqPlay();
    renderSteps();
  }

  /* ---------------------------------------------------------------- */
  function scaleById(id) {
    if (!id) return null;
    for (let i = 0; i < T.SCALES.length; i++) if (T.SCALES[i].id === id) return T.SCALES[i];
    return null;
  }

  function buildScaleSuggestions() {
    if (state.searchMode === 'scales') {
      const pcs = scaleSearchPcs();
      if (pcs.length < 2) return [];
      const todas = T.scalesForNotes(pcs);
      /* Modo "sobre acorde": solo escalas de SU tónica.
         El buscador libre ("con estas notas") sí muestra todas. */
      if (state.scaleBase !== 'notes' && state.info && state.info.root != null) {
        const R = T.mod12(state.info.root);
        return todas.filter((x) => T.mod12(x.root) === R);
      }
      return todas;
    }
    if (!state.info || !state.info.chord) return [];
    const lista = T.scalesForChord(state.info.pcs, state.info.root)
      .map((sc) => ({ root: state.info.root, scale: sc }));
    /* Power chord: sin tercera no hay modo. Se ofrecen las escalas de SU tónica,
       que es lo que suena bien en metal y punk. */
    const pcsAc = state.info.pcs.map((m) => m % 12);
    const hay = (iv) => pcsAc.indexOf(T.mod12(state.info.root + iv)) !== -1;
    const acMaj = hay(4) && !hay(3);
    const acMin = hay(3) && !hay(4);
    const pocas = new Set(pcsAc).size <= 2;

    /* La tercera manda: sobre un acorde mayor no va una escala menor (y al revés).
       El oído tiene razón: la escala tiene que ser consonante con el acorde. */
    const consonantes = lista.filter((x) => {
      const iv = x.scale.intervals;
      if (acMaj && iv.indexOf(3) !== -1 && iv.indexOf(4) === -1) return false;
      if (acMin && iv.indexOf(4) !== -1 && iv.indexOf(3) === -1) return false;
      return true;
    });

    const filtrada = pocas ? consonantes.filter((x) => x.root === state.info.root) : consonantes;

    /* Curaduría: primero las de la tónica del acorde y las escalas más usadas.
       Sobre un acorde no hace falta el catálogo completo: alcanza con las buenas. */
    const rank = (x) => (x.root === state.info.root ? 0 : 1) * 1000 + (x.scale.rank || 500);
    return filtrada.slice().sort((a, b) => rank(a) - rank(b)).slice(0, 12);
  }

  function updateScales() {
    state.scaleSuggestions = buildScaleSuggestions();

    if (state.scaleManual && scaleById(state.scaleId)) {
      /* se respeta la elección manual */
    } else if (state.scaleSuggestions.length && state.scalePicked) {
      state.scaleId = state.scaleSuggestions[0].scale.id;
      state.scaleRoot = state.scaleSuggestions[0].root;
    } else {
      state.scaleId = null;
    }

    state.scalePcs = new Set();
    const sc = selectedScale();
    if (sc) T.scaleNotes(state.scaleRoot, sc).forEach((pc) => state.scalePcs.add(pc));
  }

  function selectedScale() {
    return scaleById(state.scaleId);
  }

  function selectScale(root, id) {
    if (state.scalePlaying) stopScale();
    state.scaleRoot = mod12(root);
    state.scaleId = id;
    state.scaleManual = true;
    state.scalePicked = true;
    render();
  }

  function renderScales() {
    const sub = $('scaleSub');
    const chips = $('scaleChips');
    const notesEl = $('scaleNotes');
    const playBtn = $('scalePlay');
    if (!chips) return;

    chips.textContent = '';
    notesEl.textContent = '';

    const hasNotes = state.notes.size > 0;
    const searching = state.searchMode === 'scales';

    if (searching) sub.textContent = hasNotes ? t('scale.withNotes') : '';
    else sub.textContent = state.info && state.info.chord
      ? t('scale.over', { root: localNote(state.info.root) })
      : '';

    if (!state.scaleSuggestions.length) {
      const p = document.createElement('span');
      p.className = 'scale-empty';
      if (searching) {
        p.textContent = !hasNotes
          ? t('scale.emptyNoNotes')
          : (pcsOf().length < 3 ? t('scale.emptyFewNotes') : t('scale.emptyNone'));
      } else {
        p.textContent = hasNotes ? t('scale.emptyNoScale') : t('scale.emptyNoChord');
      }
      chips.appendChild(p);
    } else {
      state.scaleSuggestions.forEach((item) => {
        const active = item.scale.id === state.scaleId && item.root === state.scaleRoot;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'scale-chip' + (active ? ' is-active' : '');
        b.textContent = searching
          ? nameOf(item.root) + ' ' + scaleLabel(item.scale)
          : scaleLabel(item.scale);
        b.title = scaleLabel(item.scale) + ' · ' +
          item.scale.intervals.map((i) => T.intervalLabel(i)).join(' ');
        b.addEventListener('click', () => selectScale(item.root, item.scale.id));
        chips.appendChild(b);
      });
    }

    syncScaleBrowser();

    const sc = selectedScale();
    if (sc) {
      const label = document.createElement('span');
      label.className = 'scale-notes-label';
      label.textContent = nameOf(state.scaleRoot) + ' ' + scaleLabel(sc) + ':';
      notesEl.appendChild(label);

      T.scaleNotes(state.scaleRoot, sc).forEach((pc) => {
        const inChord = state.info ? state.info.pcs.indexOf(pc) !== -1 : false;
        const span = document.createElement('span');
        span.className = 'scale-note' + (inChord ? ' is-chord' : '');
        span.textContent = localNote(pc);
        notesEl.appendChild(span);
      });
    }

    if (playBtn) playBtn.disabled = !sc;
  }

  function syncScaleBrowser() {
    const rootSel = $('scaleRootSel');
    const scSel = $('scaleSel');
    if (!rootSel || !scSel) return;
    rootSel.value = String(state.scaleRoot == null ? 0 : state.scaleRoot);
    scSel.value = state.scaleId || '';
  }

  function applyScaleFromBrowser() {
    const rootSel = $('scaleRootSel');
    const scSel = $('scaleSel');
    if (!rootSel || !scSel) return;
    const root = parseInt(rootSel.value, 10);
    const id = scSel.value;
    if (!scaleById(id) || Number.isNaN(root)) return;
    selectScale(root, id);
  }

  function setScaleOctave(dir) {
    state.scaleOctave = Math.max(-1, Math.min(1, (state.scaleOctave || 0) + dir));
    updateScaleControls();
    if (state.scalePlaying) { stopScale(); playScale(); }
  }

  function updateScaleControls() {
    const sp = $('scaleSpeed');
    const lp = $('scaleLoop');
    const dn = $('scaleOctDown');
    const up = $('scaleOctUp');
    if (sp) sp.textContent = '×' + (state.scaleSpeed || 1);
    if (lp) {
      lp.classList.toggle('is-active', state.scaleLoop);
      lp.setAttribute('aria-pressed', state.scaleLoop ? 'true' : 'false');
    }
    if (dn) dn.classList.toggle('is-active', state.scaleOctave < 0);
    if (up) up.classList.toggle('is-active', state.scaleOctave > 0);
    const auto = $('scaleAuto');
    if (auto) {
      auto.classList.toggle('is-active', state.scaleAutoplay);
      auto.setAttribute('aria-pressed', state.scaleAutoplay ? 'true' : 'false');
    }
  }

  function updateScaleBtn() {
    const b = $('scalePlay');
    if (!b) return;
    b.textContent = state.scalePlaying ? t('scale.stop') : t('scale.play');
    b.classList.toggle('is-active', state.scalePlaying);
    b.disabled = !selectedScale();
  }

  function lcg(seed) {
    let st = (seed >>> 0) || 1;
    return function () {
      st = (st * 1664525 + 1013904223) >>> 0;
      return st / 4294967296;
    };
  }

  function applyScalePattern(up, pattern, seed) {
    const n = up.length;
    const out = [];
    if (pattern === 'up') return up.slice();
    if (pattern === 'down') return up.slice().reverse();
    if (pattern === 'thirds') {
      for (let i = 0; i + 2 < n; i++) out.push(up[i], up[i + 2]);
      out.push(up[n - 1]);
      return out;
    }
    if (pattern === 'fourths') {
      for (let i = 0; i + 3 < n; i++) out.push(up[i], up[i + 3]);
      out.push(up[n - 1]);
      return out;
    }
    if (pattern === 'up2down1') {
      for (let i = 0; i + 2 < n; i++) out.push(up[i], up[i + 1], up[i + 2], up[i + 1]);
      out.push(up[n - 1]);
      return out;
    }
    if (pattern === 'random') {
      const rnd = lcg(seed || 1);
      let idx = 1 + Math.floor(rnd() * Math.max(1, n - 2));
      out.push(up[idx]);
      for (let k = 1; k < 14; k++) {
        const jump = 1 + Math.floor(rnd() * 3);
        idx += (rnd() < 0.5 ? -1 : 1) * jump;
        if (idx < 0) idx = -idx;
        if (idx > n - 1) idx = 2 * (n - 1) - idx;
        if (idx < 0) idx = 0;
        if (idx > n - 1) idx = n - 1;
        out.push(up[idx]);
      }
      return out;
    }
    return up.concat(up.slice(0, -1).reverse());
  }

  function scaleSequence() {
    const sc = selectedScale();
    if (!sc) return null;
    const oct = state.scaleOctave || 0;
    const rootMidi = PICKER_BASE + state.scaleRoot + oct * 12;
    const up = sc.intervals.map((iv) => rootMidi + iv);
    up.push(rootMidi + 12);
    return applyScalePattern(up, state.scalePattern, state.scaleSeed);
  }

  function scaleStepMs() {
    return ((60000 / A.Settings.bpm) / 2) / (state.scaleSpeed || 1);
  }

  function startScaleAt(startTime, totalDur) {
    const seq = scaleSequence();
    if (!seq) return false;
    const stepMs = scaleStepMs();
    A.melody(seq, {
      stepMs: stepMs,
      repeat: totalDur ? true : state.scaleLoop,
      startTime: startTime,
      totalDur: totalDur || null
    });
    if (isPro() && MIDI.enabled) {
      let midiSeq = seq;
      if (totalDur) {
        const reps = Math.max(1, Math.ceil(totalDur / ((seq.length * stepMs) / 1000)));
        if (reps > 1) {
          midiSeq = [];
          for (let r = 0; r < reps; r++) midiSeq = midiSeq.concat(seq);
        }
      }
      midiLater(startTime, () => MIDI.sendSequence(midiSeq, stepMs, stepMs * 0.9, state.scaleChannel));
    }
    return true;
  }

  function playScale() {
    if (state.scalePlaying) { stopScale(); return; }
    A.ensure();
    if (!startScaleAt(A.now() + 0.06)) return;
    state.scalePlaying = true;
    updateScaleBtn();
    updateScaleControls();
  }

  function stopScale() {
    A.stopLayer('scale');
    state.scalePlaying = false;
    updateScaleBtn();
    updateScaleControls();
    if (isPro() && MIDI.enabled) MIDI.stopChannel(state.scaleChannel);
  }

  /* ---------------------------------------------------------------- */
  function render() {
    const ver = $('appVer');
    if (ver && !ver.textContent.startsWith('v2')) ver.textContent = 'v' + APP_VERSION;
    state.info = currentInfo();
    updateScales();
    maybeRenderArp();
    maybeRenderSeqArp();
    renderPiano();
    renderGuitar();
    renderChord();
    renderOpenChord();
    renderScales();
    renderSteps();
    renderCircle();
    maybeRenderSuggestions();
    syncSearchButtons();
    syncPickerFromChord();
    updatePlayBtn();
    updateScaleBtn();
  }

  /* ---------- Piano ---------- */
  function renderPiano() {
    const svg = $('piano');
    svg.textContent = '';

    const W = 900;
    const H = 134;
    const PADX = 6;
    const octaves = PIANO_OCTAVES;
    const total = octaves * 12;
    const whites = octaves * 7;
    const ww = (W - PADX * 2) / whites;
    const keyH = 108;
    const blackW = ww * 0.62;
    const blackH = keyH * 0.62;

    const active = state.notes;
    const rootPc = state.info && state.info.chord ? state.info.root : null;

    let wi = 0;
    for (let m = PIANO_START; m < PIANO_START + total; m++) {
      const pc = mod12(m);
      if (WHITE_PCS.indexOf(pc) === -1) continue;
      const x = PADX + wi * ww;
      const on = active.has(m);
      const probe = state.searchMode === 'scales' && state.scaleProbe.has(m);
      const isRoot = on && rootPc != null && pc === rootPc;

      const rect = svgEl('rect', {
        x: round(x), y: 4, width: round(ww - 1), height: keyH,
        rx: 3,
        class: 'pk-white' + (on ? ' is-on' : '') + (probe ? ' is-probe' : ''),
        'data-midi': m,
        'aria-label': nameOf(pc) + octaveOf(m)
      });
      rect.addEventListener('click', () => toggleNote(m, true, 'piano'));
      svg.appendChild(rect);

      if (!on && state.scalePcs.has(pc)) {
        svg.appendChild(svgEl('circle', { cx: round(x + ww / 2), cy: 16, r: 2.8, class: 'pk-scale' + (state.searchMode === 'scales' ? ' is-blue' : '') }));
      }

      if (on) {
        const label = svgEl('text', {
          x: round(x + ww / 2), y: 4 + keyH - 12,
          class: 'pk-label', 'text-anchor': 'middle'
        });
        label.textContent = nameOf(pc) + octaveOf(m);
        svg.appendChild(label);
      } else if (pc === 0) {
        const cmark = svgEl('text', {
          x: round(x + ww / 2), y: 4 + keyH - 12,
          class: 'pk-cmark', 'text-anchor': 'middle'
        });
        cmark.textContent = nameOf(0) + octaveOf(m);
        svg.appendChild(cmark);
      }

      if (isRoot && on) {
        svg.appendChild(svgEl('circle', { cx: round(x + ww / 2), cy: 16, r: 3, class: 'pk-root' }));
      }
      wi++;
    }

    for (let m = PIANO_START; m < PIANO_START + total; m++) {
      const pc = mod12(m);
      if (WHITE_PCS.indexOf(pc) !== -1) continue;
      let before = 0;
      for (let x = PIANO_START; x < m; x++) if (WHITE_PCS.indexOf(mod12(x)) !== -1) before++;
      const x = PADX + before * ww - blackW / 2;
      const on = active.has(m);

      const rect = svgEl('rect', {
        x: round(x), y: 4, width: round(blackW), height: round(blackH),
        rx: 2,
        class: 'pk-black' + (on ? ' is-on' : ''),
        'data-midi': m,
        'aria-label': nameOf(pc) + octaveOf(m)
      });
      rect.addEventListener('click', () => toggleNote(m, true, 'piano'));
      svg.appendChild(rect);

      if (!on && state.scalePcs.has(pc)) {
        svg.appendChild(svgEl('circle', {
          cx: round(x + blackW / 2), cy: round(4 + blackH - 9), r: 2.2, class: 'pk-scale pk-scale--dark'
        }));
      }
    }

    const range = $('pianoRange');
    if (range) {
      range.textContent = nameOf(0) + octaveOf(PIANO_START) + ' – ' + nameOf(11) + octaveOf(PIANO_START + total - 1);
    }
  }

  /* ---------- Guitarra ---------- */
  /* Notas del piano roll activas en este instante, ubicadas en el mástil.
     Cuando la secuencia suena, el tiempo sale del reloj de audio; si no,
     del cursor del piano roll. */
  /* Pulso actual del piano roll: secuencia, acorde solo o cursor */
  function currentRollBeat(step) {
    const beat = 60 / (step.bpm || A.Settings.bpm);
    const beats = Math.max(1, (step.bars || 1) * (step.beatsPerBar || 4));

    if (state.seqPlaying) {
      const g = timelineBeatAt(A.now());
      if (g != null) return Math.min(beats, Math.max(0, g - beatsBefore(state.activeStep)));
      return 0;
    }

    if (rollPlaying || state.chordPlaying) {
      const el = Math.max(0, (A.now() - rollPlayStart) / beat);
      return state.chordLoop ? (el % beats) : Math.min(beats, el);
    }

    return rollCursor;
  }

  /* Ubica las notas en el mástil respetando la cuerda/traste elegidos.
     Si una nota no tiene posición guardada, se calcula automáticamente. */
  function rollMarksFor(notes) {
    const out = {};
    const resto = [];
    notes.forEach((n) => {
      if (typeof n.str === 'number' && typeof n.fret === 'number' && n.fret >= 0) {
        out[n.str + '-' + n.fret] = 1;
      } else {
        resto.push(n);
      }
    });
    const auto = assignShape(resto);
    Object.keys(auto).forEach((k) => { if (!out[k]) out[k] = auto[k]; });
    return out;
  }

  function rollMarksNow() {
    const step = (state.activeStep >= 0) ? state.sequence[state.activeStep] : null;
    if (!step || !step.roll || !step.roll.notes || !step.roll.notes.length) return {};

    const t = currentRollBeat(step);

    const active = [];
    step.roll.notes.forEach((n) => {
      if (t >= n.s - 0.001 && t < n.s + n.l) active.push(n);
    });
    return rollMarksFor(active);
  }

  /* Clic en el mástil (solapa Piano roll): agrega o quita la nota en el
     tiempo del cursor. La cuerda elegida queda como posición. */
  function toggleRollFromFret(str, fret, midi) {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;

    const roll = stepRoll(step);
    const idx = roll.notes.findIndex((n) => n.p === midi && Math.abs(n.s - rollCursor) < 0.001);
    if (idx !== -1) {
      roll.notes.splice(idx, 1);
    } else {
      const len = Number($('rollLen') ? $('rollLen').value : 1) || 1;
      roll.notes.push({ p: midi, s: rollCursor, l: len / (roll.grid || 4), v: 100, str: str, fret: fret });
    }

    renderRoll();
    renderTimeline();
    renderGuitar();

    A.ensure();
    A.spawn(midi, A.now() + 0.01, 0.3, 0.7, 'roll');
    if (isPro() && MIDI.enabled) MIDI.sendNotes([midi], 300, state.rollChannel);
  }

  /* Dibuja un diapasón. mode: chords | scales | arpeggios | free | roll */
  function drawGuitar(svgId, mode) {
    const svg = $(svgId);
    if (!svg) return;
    /* El diapasón de arriba es el único que edita el acorde */
    if (svgId !== 'guitarChord' && mode === 'chords') mode = 'scales';
    svg.textContent = '';

    const tuning = state.guitarTuning;
    const n = tuning.length;
    const frets = state.gtrFrets || 19;
    const left = 88;
    const right = 816;
    const top = 34;
    const gap = 26;
    const fw = (right - left) / frets;
    const bottom = top + (n - 1) * gap;
    const H = bottom + 48;
    svg.setAttribute('viewBox', '0 0 900 ' + H);

    const root = state.info && state.info.chord ? state.info.root : null;
    const bass = state.info && state.info.chord ? state.info.bass : null;
    const hasChord = state.notes.size > 0 && root != null;
    const chordObj = state.info ? state.info.chord : null;
    const pcsSet = new Set(pcsOf());
    const ghostDegrees = pcsSet.size <= 4;
    const showNames = mode === 'scales';
    /* En la solapa de escalas no se mezclan los acordes: solo la escala */
    const theScale = selectedScale();
    const scaleSet = new Set(showNames && state.scalePicked && state.scaleId && theScale
      ? T.scaleNotes(state.scaleRoot, theScale).map((p) => mod12(p))
      : []);
    const scaleRootPc = state.scaleId ? state.scaleRoot : null;
    const arpMode = mode === 'arpeggios';
    const freeMode = mode === 'free';
    const rollMode = mode === 'roll';
    const marks = rollMode
      ? rollMarksNow()
      : (freeMode ? (state.freeFrets || {}) : {});

    /* En la solapa Piano roll, con la secuencia detenida, se dibujan
       también todas las notas del roll en gris (mapa de posiciones). */
    const rollAll = {};
    const arpSet = new Set(arpMode ? arpeggioPositions() : []);
    const triadSet = new Set(arpMode && state.triad ? triadPcs(state.triad.root, state.triad.type) : []);

    for (let f = 0; f <= frets; f++) {
      const x = left + f * fw;
      svg.appendChild(svgEl('line', {
        x1: round(x), y1: top - 14, x2: round(x), y2: bottom + 14,
        class: f === 0 ? 'gt-nut' : 'gt-fret'
      }));
    }

    for (let f = 1; f <= frets; f++) {
      const num = svgEl('text', {
        x: round(left + fw * (f - 0.5)), y: H - 10, class: 'gt-fretnum', 'text-anchor': 'middle'
      });
      num.textContent = f;
      svg.appendChild(num);
    }

    tuning.forEach((open, i) => {
      const y = top + i * gap;

      svg.appendChild(svgEl('line', { x1: 62, y1: y, x2: right, y2: y, class: 'gt-string' }));

      svg.appendChild(tuneButton(i, -1, 6, y));
      const lbl = svgEl('text', { x: 47, y: round(y + 3.5), class: 'gt-string-note', 'text-anchor': 'middle' });
      lbl.textContent = nameOf(mod12(open)) + octaveOf(open);
      svg.appendChild(lbl);
      svg.appendChild(tuneButton(i, 1, 824, y));

      for (let f = 0; f <= frets; f++) {
        const midi = open + f;
        const pc = mod12(midi);
        const on = showNames
          ? (scaleSet.has(pc) || state.scaleProbe.has(midi))
          : state.notes.has(midi);
        const probeNote = showNames && state.scaleProbe.has(midi);
        const omitNote = showNames && state.scaleBase !== 'notes' && state.scaleOmit.has(pc);
        const x = f === 0 ? 74 : left + fw * (f - 0.5);

        const freeMark = marks[i + '-' + f] || 0;
        if (freeMark === 1 || freeMark === 3) {
          svg.appendChild(svgEl('circle', {
            cx: round(x), cy: y, r: rollMode ? 5.5 : 5,
            class: rollMode ? 'gt-roll-on' : 'gt-free-dot'
          }));
        }
        if (freeMark === 2 || freeMark === 3) {
          svg.appendChild(svgEl('circle', { cx: round(x), cy: y, r: 9, class: 'gt-free-ring' }));
        }
        if (omitNote) {
          const ox = round(x);
          const og = svgEl('g', { class: 'gt-omit-x' });
          og.appendChild(svgEl('line', { x1: ox - 6, y1: y - 6, x2: ox + 6, y2: y + 6, class: 'gt-omit-line' }));
          og.appendChild(svgEl('line', { x1: ox + 6, y1: y - 6, x2: ox - 6, y2: y + 6, class: 'gt-omit-line' }));
          svg.appendChild(og);
        }

        if (rollMode) {
          if (rollAll[i + '-' + f] && !marks[i + '-' + f]) {
            svg.appendChild(svgEl('circle', {
              cx: round(x), cy: y, r: 3.5, class: 'gt-roll-dim'
            }));
          }
          const rhit = svgEl('circle', {
            cx: round(x), cy: y, r: 11, class: 'gt-hit', 'pointer-events': 'all',
            'aria-label': nameOf(pc) + octaveOf(midi)
          });
          rhit.addEventListener('click', () => toggleRollFromFret(i, f, midi));
          svg.appendChild(rhit);
          continue;
        }

        if (freeMode) {
          const fhit = svgEl('circle', {
            cx: round(x), cy: y, r: 12, class: 'gt-hit', 'pointer-events': 'all',
            'aria-label': nameOf(pc) + octaveOf(midi)
          });
          fhit.addEventListener('click', () => toggleFreeFret(i, f, midi));
          svg.appendChild(fhit);
          continue;
        }

        if (arpMode) {
          if (triadSet.has(pc)) {
            svg.appendChild(svgEl('circle', {
              cx: round(x), cy: y, r: 5.5,
              class: i < 3 ? 'gt-triad' : 'gt-triad is-dim'
            }));
          } else if (arpSet.has(midi)) {
            const isArpRoot = state.arp && pc === state.arp.root;
            svg.appendChild(svgEl('circle', {
              cx: round(x),
              cy: y,
              r: 5.5,
              class: isArpRoot ? 'gt-arp-root' : 'gt-arp'
            }));
          }
          continue;
        }

        if (!on && !(hasChord && pcsSet.has(pc))) {
          if (state.scalePcs.has(pc)) {
            svg.appendChild(svgEl('circle', { cx: round(x), cy: y, r: 4, class: 'gt-scale' + (showNames ? ' is-blue' : '') }));
          } else {
            svg.appendChild(svgEl('circle', { cx: round(x), cy: y, r: 2.4, class: 'gt-spot' }));
          }
        } else if (!on) {
          /* En escalas no se muestran los grados del acorde: es información de más */
          if (ghostDegrees && !showNames) {
            const g = svgEl('g', { class: 'gt-dot is-ghost' + (showNames ? ' is-soft' : '') });
            g.appendChild(svgEl('circle', { cx: round(x), cy: y, r: 8.5, class: 'gt-dot-bg' }));
            const deg = svgEl('text', { x: round(x), y: round(y + 3), class: 'gt-degree', 'text-anchor': 'middle' });
            deg.textContent = showNames
              ? nameOf(pc)
              : (state.gtrLabels === 'notes'
                ? nameOf(pc)
                : T.degreeOf(chordObj, mod12(pc - root)));
            g.appendChild(deg);
            if (showNames && scaleRootPc != null && pc === scaleRootPc) {
              g.appendChild(svgEl('circle', { cx: round(x + 6), cy: round(y - 6), r: 2.6, class: 'gt-scaleroot' }));
            }
            svg.appendChild(g);
          } else {
            svg.appendChild(svgEl('circle', { cx: round(x), cy: y, r: 4.5, class: 'gt-ghostdot' }));
          }
        } else {
          const isRoot = hasChord && pc === root;
          const isBass = bass != null && pc === bass && pc !== root;
          let cls = 'gt-dot';
          if (probeNote) cls += ' is-probe';
          else if (isBass) cls += ' is-bass';
          else if (isRoot) cls += ' is-root';

          const g = svgEl('g', { class: cls });
          g.appendChild(svgEl('circle', { cx: round(x), cy: y, r: 10, class: 'gt-dot-bg' }));
          const deg = svgEl('text', { x: round(x), y: round(y + 3.2), class: 'gt-degree', 'text-anchor': 'middle' });
          deg.textContent = showNames ? nameOf(pc) : (hasChord ? T.degreeOf(chordObj, mod12(pc - root)) : '');
          g.appendChild(deg);
          if (showNames && scaleRootPc != null && pc === scaleRootPc) {
            g.appendChild(svgEl('circle', { cx: round(x + 6), cy: round(y - 6), r: 2.6, class: 'gt-scaleroot' }));
          }
          svg.appendChild(g);
        }

        const hit = svgEl('circle', {
          cx: round(x), cy: y, r: 12, class: 'gt-hit', 'pointer-events': 'all',
          'aria-label': nameOf(pc) + octaveOf(midi)
        });
        hit.addEventListener('click', () => toggleNote(midi, svgId === 'guitarChord', 'guitar'));
        svg.appendChild(hit);
      }
    });

    if (svgId === 'guitarChord') {
      const ci = $('guitarChordInfo');
      if (ci) {
        const sym = (state.info && state.info.symbol) ? state.info.symbol : '—';
        ci.textContent = sym;
      }
    }

    const modeChord = $('scaleModeChord');
    if (modeChord) {
      const sym = (state.info && state.info.symbol) ? state.info.symbol : '';
      modeChord.textContent = t('scale.modeChord') + (sym ? ' (' + sym + ')' : '');
    }

    const clearProbe = $('scaleClearProbe');
    if (clearProbe) clearProbe.hidden = !showNames;

    updateGuitarInfo();
  }

  function renderGuitar() {
    drawGuitar('guitarChord', 'chords');
    drawGuitar('guitar', state.searchMode);
  }

  function tuneButton(i, dir, x, y) {
    const g = svgEl('g', { class: 'gt-tbtn' });
    g.appendChild(svgEl('rect', { x, y: round(y - 10), width: 26, height: 20, rx: 5, class: 'gt-tbtn-bg' }));
    const txt = svgEl('text', { x: x + 13, y: round(y + 4), class: 'gt-tbtn-txt', 'text-anchor': 'middle' });
    txt.textContent = dir < 0 ? '\u2212' : '+';
    g.appendChild(txt);
    g.addEventListener('click', () => tuneString(i, dir));
    return g;
  }

  /* ---------------- Afinación ---------------- */
  function updateGuitarInfo() {
    const el = $('guitarInfo');
    if (!el) return;
    const n = state.guitarTuning.length;
    const std = state.guitarTuning.join(',') === STANDARD_TUNING.join(',');
    el.textContent = t('guitar.info', { n }) + (std ? '' : t('guitar.custom'));
    const add = $('strAdd');
    const rem = $('strRemove');
    if (add) add.disabled = n >= MAX_STRINGS;
    if (rem) rem.disabled = n <= MIN_STRINGS;
  }

  function applyTuning(next) {
    state.guitarTuning = next;
    saveTuning();
    renderGuitar();
  }

  function tuneString(i, delta) {
    const next = state.guitarTuning.slice();
    const v = Math.max(24, Math.min(96, next[i] + delta));
    if (v === next[i]) return;
    next[i] = v;
    applyTuning(next);
  }

  function tuneAll(delta) {
    applyTuning(state.guitarTuning.map((v) => Math.max(24, Math.min(96, v + delta))));
  }

  function addString() {
    if (state.guitarTuning.length >= MAX_STRINGS) return;
    const next = state.guitarTuning.slice();
    const lowest = Math.min.apply(null, next);
    next.push(Math.max(24, lowest - 5));
    applyTuning(next);
  }

  function removeString() {
    if (state.guitarTuning.length <= MIN_STRINGS) return;
    const next = state.guitarTuning.slice();
    next.pop();
    applyTuning(next);
  }

  function resetTuning() {
    applyTuning(STANDARD_TUNING.slice());
  }

  function saveTuning() {
    try { localStorage.setItem(TUNING_KEY, JSON.stringify(state.guitarTuning)); } catch (e) { /* noop */ }
  }

  function loadTuning() {
    try {
      const raw = localStorage.getItem(TUNING_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length >= MIN_STRINGS && arr.length <= MAX_STRINGS &&
          arr.every((v) => Number.isInteger(v) && v >= 24 && v <= 96)) {
        state.guitarTuning = arr.slice();
      }
    } catch (e) { /* noop */ }
  }

  /* ---------- Acorde actual ---------- */
  function renderChord() {
    const info = state.info;
    const symEl = $('chordSymbol');
    const nameEl = $('chordName');
    const notesEl = $('chordNotes');
    const degEl = $('chordDegrees');
    const addBtn = $('addBtn');

    notesEl.textContent = '';
    degEl.textContent = '';

    if (!info) {
      symEl.textContent = '—';
      symEl.classList.add('is-empty');
      nameEl.textContent = t('chord.emptyPick');
      addBtn.disabled = true;
      return;
    }

    symEl.classList.remove('is-empty');
    const symText = info.symbol || '—';
    symEl.textContent = symText;
    symEl.classList.toggle('is-long', symText.length > 5 && symText.length <= 8);
    symEl.classList.toggle('is-xlong', symText.length > 8);
    nameEl.textContent = info.name;
    addBtn.disabled = false;

    const seen = new Set();
    info.notes.forEach((m) => {
      const pc = mod12(m);
      if (seen.has(pc)) return;
      seen.add(pc);
      const pill = document.createElement('span');
      pill.className = 'pill'
        + (pc === info.root ? ' is-root' : '')
        + (pc === info.bass && info.bass !== info.root ? ' is-bass' : '')
        + (pc === state.lastAdded ? ' is-new' : '');
      pill.textContent = localNote(pc);
      notesEl.appendChild(pill);
    });

    if (info.chord) {
      info.pcs
        .slice()
        .sort((a, b) => mod12(a - info.root) - mod12(b - info.root))
        .forEach((pc) => {
          const d = document.createElement('span');
          d.className = 'degree';
          d.textContent = T.degreeOf(info.chord, mod12(pc - info.root));
          degEl.appendChild(d);
        });
    }
  }

  /* ---------- Secuencia (UI) ---------- */
  /* Inspector del paso seleccionado: compás, tempo y duración.
     Todo lo que antes solo se podía poner desde la línea de comandos. */
  function renderStepEditor() {
    const box = $('stepEdit');
    if (!box) return;

    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) { box.hidden = true; return; }

    box.hidden = false;
    const title = $('stepEditTitle');
    if (title) title.textContent = t('step.title', { n: i + 1, sym: step.symbol || '—' });

    const meter = $('stepMeter');
    if (meter) meter.value = String(step.beatsPerBar || 4);

    const bpm = $('stepBpm');
    if (bpm) {
      bpm.value = String(step.bpm || Math.round(A.Settings.bpm) || 96);
      bpm.placeholder = String(Math.round(A.Settings.bpm) || 96);
    }

    const abBtn = $('abLoop');
    if (abBtn) {
      abBtn.classList.toggle('is-active', !!state.abLoop);
      abBtn.setAttribute('aria-pressed', state.abLoop ? 'true' : 'false');
    }

    const dur = $('stepDur');
    if (dur) {
      const v = String(step.bars || 1);
      const has = Array.from(dur.options).some((o) => o.value === v);
      if (!has) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = v + ' compases';
        dur.appendChild(o);
      }
      dur.value = v;
    }
  }

  function applyStepEdit() {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;

    const meter = $('stepMeter');
    if (meter) step.beatsPerBar = Number(meter.value) || 4;

    const bpm = $('stepBpm');
    if (bpm) {
      const n = Math.max(40, Math.min(300, Math.round(Number(bpm.value) || 0)));
      const global = Math.round(A.Settings.bpm);
      step.bpm = (n && n !== global) ? n : null;
      bpm.value = String(n || global);
    }

    const dur = $('stepDur');
    if (dur) step.bars = Math.max(0.25, parseFloat(dur.value) || 1);

    renderSteps();
    renderStructure();
  }

  /* Línea de tiempo: bloques proporcionales a la duración, con divisiones
     de compás, numeración y los cambios de tempo/compás marcados arriba. */
  const TL_PX = 22;          /* píxeles por pulso (compartido con el cursor) */
  let tlRaf = null;
  let tlWindows = [];        /* ventanas de tiempo por paso, para ubicar el cursor */

  function beatsBefore(i) {
    let b = 0;
    for (let k = 0; k < i; k++) {
      const st = state.sequence[k];
      if (!st) break;
      b += Math.max(0.25, st.bars || 1) * (st.beatsPerBar || 4);
    }
    return b;
  }

  function timelineBeatAt(now) {
    for (let k = tlWindows.length - 1; k >= 0; k--) {
      const w = tlWindows[k];
      if (now >= w.t0 && now <= w.t1) {
        const f = (now - w.t0) / Math.max(0.001, w.t1 - w.t0);
        return w.b0 + f * (w.b1 - w.b0);
      }
    }
    return null;
  }

  let lastRollSig = '';

  function paintRollCursor() {
    if (state.searchMode === 'roll') {
      const sig = Object.keys(rollMarksNow()).join(',');
      if (sig !== lastRollSig) { lastRollSig = sig; renderGuitar(); }
    }

    const cur = document.querySelector('.roll-cursor');
    const canvas = $('rollCanvas');
    const step = (state.activeStep >= 0) ? state.sequence[state.activeStep] : null;
    if (!cur || !canvas || !step) return;

    const t = currentRollBeat(step);

    const grid = step.roll ? (step.roll.grid || 4) : 4;
    const colW = Number(canvas.dataset.colw) || 40;
    const cols = Number(canvas.dataset.cols) || 16;
    const left = 40 + Math.min(cols, t * grid) * colW;
    cur.style.display = 'block';
    cur.style.left = left + 'px';

    /* Seguir el cursor con la barra de desplazamiento */
    const w = canvas.clientWidth;
    const vis0 = canvas.scrollLeft;
    if (canvas.scrollWidth <= w + 4) return;
    if (left > vis0 + w * 0.8) canvas.scrollLeft = Math.max(0, left - w * 0.2);
    else if (left < vis0 + 16) canvas.scrollLeft = Math.max(0, left - 16);
  }

  function startRollCursorTimer() {
    if (rollCurTimer) return;
    rollCurTimer = setInterval(paintRollCursor, 50);
  }

  function stopRollCursorTimer() {
    /* El temporizador queda vivo: solo se oculta el cursor si no hay nada */
    const cur = document.querySelector('.roll-cursor');
    if (cur && !state.seqPlaying && !rollPlaying) cur.style.display = 'none';
    paintRollCursor();
  }

  function rollTick() {
    if (state.searchMode !== 'roll') return;
    const marks = rollMarksNow();
    const sig = Object.keys(marks).join(',');
    if (sig === lastRollSig) return;
    lastRollSig = sig;
    renderGuitar();
  }

  function tickTimeline() {
    const inner = document.querySelector('.tl-inner');
    if (inner) {
      let ph = inner.querySelector('.tl-playhead');

      /* Acorde solo: recorrer el bloque del paso activo */
      if (!state.seqPlaying && (rollPlaying || state.chordPlaying)) {
        const st = (state.activeStep >= 0) ? state.sequence[state.activeStep] : null;
        if (st) {
          if (!ph) {
            ph = document.createElement('div');
            ph.className = 'tl-playhead';
            inner.appendChild(ph);
          }
          const beat = 60 / (st.bpm || A.Settings.bpm);
          const beats = Math.max(1, (st.bars || 1) * (st.beatsPerBar || 4));
          const el = Math.max(0, (A.now() - rollPlayStart) / beat);
          const local = state.chordLoop ? (el % beats) : Math.min(beats, el);
          const x = (beatsBefore(state.activeStep) + Math.max(0, local)) * TL_PX;
          ph.style.display = 'block';
          ph.style.left = x + 'px';
          const wrap = $('timeline');
          if (wrap) {
            const vis0 = wrap.scrollLeft;
            if (x < vis0 + 24 || x > vis0 + wrap.clientWidth - 56) {
              wrap.scrollLeft = Math.max(0, x - wrap.clientWidth * 0.35);
            }
          }
        }
        tlRaf = requestAnimationFrame(tickTimeline);
        return;
      }

      if (state.seqPlaying) {
        if (!ph) {
          ph = document.createElement('div');
          ph.className = 'tl-playhead';
          inner.appendChild(ph);
        }
        const beat = timelineBeatAt(A.now());
        if (beat != null) {
          const x = beat * TL_PX;
          ph.style.display = 'block';
          ph.style.left = x + 'px';

          /* Seguir el cursor con la barra de desplazamiento */
          const wrap = $('timeline');
          if (wrap) {
            const vis0 = wrap.scrollLeft;
            const vis1 = vis0 + wrap.clientWidth;
            if (x < vis0 + 24 || x > vis1 - 56) {
              wrap.scrollLeft = Math.max(0, x - wrap.clientWidth * 0.35);
            }
          }
        }
      } else if (ph) {
        ph.style.display = 'none';
      }
    }
    if (state.seqPlaying) rollTick();
    tlRaf = state.seqPlaying ? requestAnimationFrame(tickTimeline) : null;
  }

  function goToSequenceStart() {
    if (state.seqPlaying) stopSequence();
    state.seqIndex = 0;
    state.activeStep = -1;
    const ph = document.querySelector('.tl-playhead');
    if (ph) { ph.style.display = 'none'; ph.style.left = '0px'; }
    const wrap = $('timeline');
    if (wrap) wrap.scrollLeft = 0;
    renderSteps();
    render();
  }

  function startTimelineCursor() {
    if (tlRaf) return;
    tlRaf = requestAnimationFrame(tickTimeline);
  }

  /* ---------------------------------------------------------------- */
  /* Pista de audio local (backing track para transcribir)             */
  /* ---------------------------------------------------------------- */
  const AUDIO_BLOCK = 380;   /* muestras por bloque de picos */

  function audioPeaks(buffer) {
    const data = buffer.getChannelData(0);
    const n = Math.max(1, Math.floor(data.length / AUDIO_BLOCK));
    const mins = new Float32Array(n);
    const maxs = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let lo = 1;
      let hi = -1;
      const from = i * AUDIO_BLOCK;
      const to = Math.min(data.length, from + AUDIO_BLOCK);
      for (let j = from; j < to; j++) {
        const v = data[j];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      mins[i] = lo;
      maxs[i] = hi;
    }
    return { mins: mins, maxs: maxs, n: n };
  }

  /* Guardado de la pista en el navegador (sobrevive a recargar la página) */
  const AUDIO_DB = 'chord-assist';
  const AUDIO_STORE = 'audio';

  function idbOpen() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('sin indexedDB')); return; }
      const req = indexedDB.open(AUDIO_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(AUDIO_STORE)) {
          req.result.createObjectStore(AUDIO_STORE);
        }
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }

  function idbSet(key, value) {
    return idbOpen().then((db) => new Promise((res, rej) => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).put(value, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    }));
  }

  function idbGet(key) {
    return idbOpen().then((db) => new Promise((res, rej) => {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const rq = tx.objectStore(AUDIO_STORE).get(key);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    }));
  }

  function idbDel(key) {
    return idbOpen().then((db) => new Promise((res) => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).delete(key);
      tx.oncomplete = () => res(true);
    })).catch(() => {});
  }

  /* Restaura la pista guardada al abrir la app */
  function restoreAudio() {
    idbGet('track').then((saved) => {
      if (!saved || !saved.bytes) return;
      A.ensure();
      return A.decodeTrack(saved.bytes.slice(0)).then((buffer) => {
        state.audio = {
          buffer: buffer,
          peaks: audioPeaks(buffer),
          sampleRate: buffer.sampleRate,
          duration: buffer.duration,
          name: saved.name || 'pista',
          offset: saved.offset || 0,
          volume: (saved.volume != null) ? saved.volume : 0.8
        };
        const nameEl = $('audioName');
        if (nameEl) nameEl.textContent = state.audio.name;
        const clearBtn = $('audioClear');
        if (clearBtn) clearBtn.hidden = false;
        const off = $('audioOffset');
        if (off) off.value = String(state.audio.offset || 0);
        const vol = $('audioVol');
        if (vol) vol.value = String(Math.round((state.audio.volume || 0.8) * 100));
        renderTimeline();
      });
    }).catch(() => { /* sin persistencia disponible */ });
  }

  function loadAudioFile(file) {
    if (!isPro()) { openModal(); return; }
    if (!file) return;

    A.ensure();
    flash(t('audio.loading'));

    file.arrayBuffer().then((buf) => A.decodeTrack(buf)).then((buffer) => {
      const peaks = audioPeaks(buffer);
      state.audio = {
        buffer: buffer,
        peaks: peaks,
        sampleRate: buffer.sampleRate,
        duration: buffer.duration,
        name: file.name,
        offset: Number($('audioOffset').value) || 0,
        volume: (Number($('audioVol').value) || 80) / 100
      };
      const nameEl = $('audioName');
      if (nameEl) nameEl.textContent = file.name;
      const clearBtn = $('audioClear');
      if (clearBtn) clearBtn.hidden = false;
      renderTimeline();
      flash(t('audio.loaded', { name: file.name }));

      /* Persistir para la próxima apertura */
      file.arrayBuffer().then((bytes) => idbSet('track', {
        name: file.name,
        bytes: bytes,
        offset: state.audio.offset,
        volume: state.audio.volume
      })).catch(() => {});
    }).catch(() => {
      flash(t('audio.error'));
    });
  }

  function clearAudio() {
    state.audio = null;
    idbDel('track');
    const nameEl = $('audioName');
    if (nameEl) nameEl.textContent = t('audio.none');
    const clearBtn = $('audioClear');
    if (clearBtn) clearBtn.hidden = true;
    renderTimeline();
  }

  /* Dibuja la forma de onda en coordenadas de la grilla: cada pulso
     ocupa TL_PX píxeles, así se ve dónde cae cada acorde en la música. */
  /* Segundos de grilla (tiempo real de la secuencia) hasta un pulso.
     La pista se dibuja con este mapa: el audio manda, la grilla se adapta. */
  function gridSecondsAtBeat(beat) {
    let acc = 0;
    let b = 0;
    for (let i = 0; i < state.sequence.length; i++) {
      const st = state.sequence[i];
      const bpb = st.beatsPerBar || 4;
      const bars = Math.max(0.25, st.bars || 1);
      const beats = bars * bpb;
      const bpm = st.bpm || A.Settings.bpm;
      if (beat <= b + beats) return acc + ((beat - b) * 60) / bpm;
      acc += (beats * 60) / bpm;
      b += beats;
    }
    return acc;
  }

  function drawAudioWave(inner, totalBeats) {
    if (!state.audio) return;
    const a = state.audio;
    const width = Math.max(60, Math.round(totalBeats * TL_PX));
    const height = 34;

    const cv = document.createElement('canvas');
    cv.className = 'tl-wave';
    cv.width = width;
    cv.height = height;
    cv.style.width = width + 'px';
    cv.style.height = height + 'px';
    cv.style.top = '128px';

    const g = cv.getContext('2d');
    if (!g) return;

    g.clearRect(0, 0, width, height);
    g.fillStyle = 'rgba(126, 231, 255, 0.55)';

    for (let x = 0; x < width; x++) {
      const t = a.offset + gridSecondsAtBeat(x / TL_PX);
      if (t < 0 || t > a.duration) continue;
      const idx = Math.floor((t * a.sampleRate) / AUDIO_BLOCK);
      if (idx < 0 || idx >= a.peaks.n) continue;
      const lo = a.peaks.mins[idx];
      const hi = a.peaks.maxs[idx];
      const y1 = height / 2 - hi * (height / 2 - 1);
      const y2 = height / 2 - lo * (height / 2 - 1);
      g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }

    inner.appendChild(cv);
  }

  /* Arranca el audio en la posición que corresponde al paso desde el que
     se reproduce: si empezás en el acorde 10, salta hasta ese segundo. */
  function startAudioTrack(when, startIndex) {
    const a = state.audio;
    if (!a) return;
    const skipSec = gridSecondsAtBeat(beatsBefore(startIndex || 0));
    const vol = state.audioMuted ? 0 : (a.volume || 0.8) * (state.audioBoost || 1);
    A.playTrack(a.buffer, {
      when: when,
      offset: a.offset + skipSec,
      rate: 1,
      volume: Math.min(4, vol)
    });
  }

  /* ---------------------------------------------------------------- */
  /* Piano roll por acorde (estilo FL Studio)                          */
  /* ---------------------------------------------------------------- */
  const ROLL_ROW = 13;
  const ROLL_COL = 18;
  let rollCursor = 0;          /* posición del cursor en pulsos */
  let seqCurrentStart = 0;     /* inicio del paso que suena ahora */
  let rollCurTimer = null;
  let rollPlaying = false;
  let rollPlayStart = 0;

  function stepRoll(step) {
    if (!step) return null;
    if (!step.roll || typeof step.roll !== 'object') step.roll = { grid: 4, notes: [] };
    if (!Array.isArray(step.roll.notes)) step.roll.notes = [];
    if (!step.roll.grid || step.roll.grid <= 0) step.roll.grid = 4;

    /* Sanea notas venidas de archivos viejos */
    step.roll.notes = step.roll.notes.filter((n) => n && typeof n.p === 'number' && isFinite(n.p));
    step.roll.notes.forEach((n) => {
      n.s = Math.max(0, Number(n.s) || 0);
      n.l = Math.max(0.0625, Number(n.l) || 0.25);
      n.p = Math.round(n.p);
    });
    return step.roll;
  }

  function rollBeats(step) {
    return Math.max(1, (step.bars || 1) * (step.beatsPerBar || 4));
  }

  function pitchToFret(pitch) {
    const tuning = state.guitarTuning || STANDARD_TUNING;
    for (let f = 0; f <= 15; f++) {
      for (let i = tuning.length - 1; i >= 0; i--) {
        if (tuning[i] + f === pitch) return { s: i, f: f };
      }
    }
    return null;
  }

  /* Reparte las notas en cuerdas distintas, buscando el traste más cómodo
     para que el dibujo sea una forma tocable y no tres notas en la misma cuerda. */
  function assignShape(notes) {
    const tuning = state.guitarTuning || STANDARD_TUNING;
    const used = {};
    const out = {};
    const sorted = notes.slice().sort((a, b) => a.p - b.p);

    sorted.forEach((n) => {
      let best = null;
      for (let i = tuning.length - 1; i >= 0; i--) {
        const f = n.p - tuning[i];
        if (f < 0 || f > 15) continue;
        const score = Math.abs(f - 4) + (used[i] ? 40 : 0);
        if (!best || score < best.score) best = { s: i, f: f, score: score };
      }
      if (best) {
        used[best.s] = true;
        out[best.s + '-' + best.f] = 1;
      }
    });
    return out;
  }

  function renderRoll() {
    const wrap = $('rollCanvas');
    const info = $('rollInfo');
    const empty = $('rollEmpty');
    if (!wrap) return;

    if (state.activeStep < 0 && state.sequence.length) state.activeStep = 0;
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;

    if (info) info.textContent = step ? t('roll.info', { n: i + 1, sym: step.symbol || '—' }) : '';
    if (!step) { wrap.hidden = true; if (empty) empty.hidden = false; return; }

    wrap.hidden = false;
    if (empty) empty.hidden = true;

    const roll = stepRoll(step);
    const gridSel = $('rollGrid');
    if (gridSel) roll.grid = Number(gridSel.value) || roll.grid || 4;
    const grid = roll.grid;
    const beats = rollBeats(step);
    const cols = Math.max(1, Math.round(beats * grid));

    /* Ancho de celda: se estira para llenar la tarjeta */
    const host = wrap.parentElement;
    const avail = Math.max(260, ((host ? host.clientWidth : 900) - 44) * 0.95);
    const colW = Math.max(6, Math.min(110, Math.floor(avail / cols)));

    let lo = Infinity;
    let hi = -Infinity;
    (step.notes || []).forEach((q) => { if (q < lo) lo = q; if (q > hi) hi = q; });
    roll.notes.forEach((n) => { if (n.p < lo) lo = n.p; if (n.p > hi) hi = n.p; });
    if (!isFinite(lo)) { lo = 48; hi = 72; }
    lo = Math.min(lo - 2, 43);
    hi = Math.max(hi + 2, 79);

    const rows = hi - lo + 1;
    const fullW = cols * colW + 40;
    wrap.style.width = (fullW + 2) + 'px';
    wrap.style.height = Math.min(330, rows * ROLL_ROW) + 'px';
    wrap.textContent = '';

    const inner = document.createElement('div');
    inner.className = 'roll-inner';
    inner.style.width = fullW + 'px';
    inner.style.height = (rows * ROLL_ROW) + 'px';
    inner.style.backgroundSize = colW + 'px ' + ROLL_ROW + 'px';

    for (let r = 0; r < rows; r++) {
      const pitch = hi - r;
      const raw = T.noteName(pitch);              /* ya viene localizado: Do, Re♯… */
      const sharp = raw.indexOf('♯') !== -1 || raw.indexOf('#') !== -1;
      const base = raw.replace('♯', '').replace('#', '').replace('♭', '').replace('b', '');
      const oct = Math.floor(pitch / 12) - 1;
      const lab = document.createElement('span');
      lab.className = 'roll-label' + (T.mod12(pitch) === 0 ? ' is-c' : '');
      lab.style.top = (r * ROLL_ROW) + 'px';
      /* Los sostenidos no se escriben: se sobreentienden por la posición.
         La octava aparece solo en el Do. */
      lab.textContent = sharp ? '' : ((base === 'Do' || base === 'C') ? base + oct : base);
      inner.appendChild(lab);
    }

    const perBar = Math.max(1, Math.round((step.beatsPerBar || 4) * grid));
    for (let c = 0; c <= cols; c += perBar) {
      const v = document.createElement('div');
      v.className = 'roll-barline';
      v.style.left = (40 + c * colW) + 'px';
      inner.appendChild(v);
    }

    roll.notes.forEach((n, idx) => {
      if (n.p > hi || n.p < lo) return;
      const v = document.createElement('div');
      v.className = 'roll-note';
      v.style.left = (40 + (n.s * grid) * colW + 1) + 'px';
      v.style.top = ((hi - n.p) * ROLL_ROW + 1) + 'px';
      v.style.width = Math.max(4, (n.l * grid) * colW - 2) + 'px';
      v.style.height = (ROLL_ROW - 2) + 'px';
      v.title = T.noteName(n.p) + ' — ' + n.s + ' pulsos';
      v.setAttribute('data-note', String(idx));
      inner.appendChild(v);
    });

    /* Cursor: si hay reproducción lo maneja el temporizador; si no,
       se dibuja en la posición elegida por el usuario. */
    const playing = state.seqPlaying || rollPlaying;
    const cursorCol = Math.min(cols, Math.round(rollCursor * grid));
    const cur = document.createElement('div');
    cur.className = 'roll-cursor';
    cur.style.left = (40 + cursorCol * colW) + 'px';
    if (playing) cur.style.display = 'none';
    inner.appendChild(cur);

    const curInfo = $('rollCursorInfo');
    if (curInfo) curInfo.textContent = t('roll.at', { b: rollCursor.toFixed(2) });

    wrap.appendChild(inner);
    wrap.dataset.hi = String(hi);
    wrap.dataset.cols = String(cols);
    wrap.dataset.grid = String(grid);
    wrap.dataset.colw = String(colW);
  }

  function rollCellFromEvent(e) {
    const wrap = $('rollCanvas');
    if (!wrap) return null;
    const rect = wrap.getBoundingClientRect();
    const x = e.clientX - rect.left + wrap.scrollLeft - 40;
    const y = e.clientY - rect.top + wrap.scrollTop;
    if (x < 0) return null;
    const grid = Number(wrap.dataset.grid) || 4;
    const cols = Number(wrap.dataset.cols) || 16;
    const hi = Number(wrap.dataset.hi) || 72;
    const colW = Number(wrap.dataset.colw) || ROLL_COL;
    const col = Math.floor(x / colW);
    const row = Math.floor(y / ROLL_ROW);
    if (col < 0 || col >= cols || row < 0) return null;
    return { col: col, pitch: hi - row, beat: col / grid, grid: grid };
  }

  /* Suena todo lo marcado en el instante del cursor */
  function previewAtCursor() {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step || !step.roll || !step.roll.notes.length) return;

    const beat = 60 / (step.bpm || A.Settings.bpm);
    const vol = (Number($('rollVol') ? $('rollVol').value : 80) || 80) / 100;

    A.ensure();
    step.roll.notes.forEach((n) => {
      if (rollCursor >= n.s - 0.001 && rollCursor < n.s + n.l) {
        A.spawn(n.p, A.now() + 0.01, Math.max(0.15, n.l * beat * 0.9), 0.75 * vol, 'roll');
        if (isPro() && MIDI.enabled) {
          MIDI.sendNotes([n.p], Math.max(150, n.l * beat * 900), state.rollChannel);
        }
      }
    });
  }

  /* Clic derecho: coloca el cursor en ese tiempo y suena lo que hay ahí */
  function rollSetCursorFromEvent(e) {
    const cell = rollCellFromEvent(e);
    if (!cell) return;
    e.preventDefault();
    rollCursor = cell.beat;
    renderRoll();
    previewAtCursor();
    if (state.searchMode === 'roll') renderGuitar();
  }

  function rollToggle(e) {
    if (!isPro()) { openModal(); return; }
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;

    const cell = rollCellFromEvent(e);
    if (!cell) return;

    const roll = stepRoll(step);
    const lenCells = Math.max(1, Number($('rollLen').value) || 1);
    const hit = roll.notes.findIndex((n) =>
      n.p === cell.pitch && cell.beat >= n.s && cell.beat < n.s + n.l);

    rollCursor = cell.beat;

    if (hit !== -1) {
      roll.notes.splice(hit, 1);
    } else {
      roll.notes.push({ p: cell.pitch, s: cell.beat, l: lenCells / cell.grid, v: 100 });
      /* Suena al dibujar: sintetizador + MIDI */
      A.ensure();
      A.spawn(cell.pitch, A.now() + 0.01, 0.35, 0.8, 'roll');
      if (isPro() && MIDI.enabled) {
        MIDI.sendNotes([cell.pitch], 350, state.rollChannel);
      }
    }

    renderRoll();
    if (state.searchMode === 'roll') renderGuitar();
    renderSteps();
    renderTimeline();
    previewAtCursor();
  }

  /* Timers de las notas del roll: permiten cancelar audio y MIDI juntos */
  let rollTimers = [];

  function clearRollTimers() {
    rollTimers.forEach((id) => clearTimeout(id));
    rollTimers = [];
    clearRollLoop();
    A.stopRollVoices();
    if (isPro() && MIDI.enabled) {
      try { MIDI.stopChannel(state.rollChannel); } catch (e) { /* noop */ }
    }
  }

  /* Toca las notas del piano roll de un paso a partir de un instante.
     Cada nota se programa con un timer propio, así se puede cancelar. */
  function playRollAt(when, stepIndex, vol) {
    const step = (stepIndex >= 0 && stepIndex < state.sequence.length) ? state.sequence[stepIndex] : null;
    if (!step || !step.roll || !step.roll.notes || !step.roll.notes.length) return;

    const beat = 60 / (step.bpm || A.Settings.bpm);
    step.roll.notes.forEach((n) => {
      const at = when + n.s * beat;
      const durSec = Math.max(0.08, n.l * beat * 0.92);
      const delay = Math.max(0, (at - A.now()) * 1000);
      const v = (vol == null) ? 0.85 : vol;
      const id = setTimeout(() => {
        A.spawn(n.p, A.now() + 0.01, durSec, v, 'roll');
        if (isPro() && MIDI.enabled) {
          MIDI.sendNotes([n.p], durSec * 1000, state.rollChannel);
        }
      }, delay);
      rollTimers.push(id);
    });
  }

  function scheduleRollLoop() {
    clearRollLoop();
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step || !rollLoopOn) return;

    const beat = 60 / (step.bpm || A.Settings.bpm);
    const beats = Math.max(1, (step.bars || 1) * (step.beatsPerBar || 4));
    const totalMs = Math.max(150, beats * beat * 1000);

    rollLoopTimer = setTimeout(() => {
      if (!rollPlaying || state.seqPlaying) return;
      rollPlayStart = A.now() + 0.02;
      playRollAt(rollPlayStart, i);
      scheduleRollLoop();
    }, totalMs);
  }

  function rollPlay() {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;

    const roll = stepRoll(step);
    if (!roll.notes.length) { flash(t('roll.none')); return; }

    if (rollPlaying) {           /* segundo toque: detener */
      clearRollTimers();
      clearRollLoop();
      rollPlaying = false;
      paintRollCursor();
      return;
    }

    A.ensure();
    clearRollTimers();

    const vol = (Number($('rollVol') ? $('rollVol').value : 80) || 80) / 100;
    rollPlaying = true;
    rollPlayStart = A.now() + 0.06;
    startRollCursorTimer();
    playRollAt(rollPlayStart, i, vol * 0.85);
    scheduleRollLoop();
  }

  function copyDrums() {
    state.drumClip = cloneDrums(state.drums);
    flash(t('drum.copied'));
  }

  function pasteDrumsToStep() {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;
    if (!state.drumClip) { flash(t('drum.noClip')); return; }
    step.drums = cloneDrums(state.drumClip);
    state.drums = cloneDrums(state.drumClip);
    renderDrums();
    renderCircle();
    syncDrums();
    renderSteps();
    flash(t('drum.pasted'));
  }

  function rollClear() {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;
    stepRoll(step).notes = [];
    renderRoll();
  }

  /* Vuelca las notas del roll al diapasón del paso, sin botón. */
  function syncRollToFree(step) {
    if (!step) return;
    const roll = stepRoll(step);
    const frets = assignShape(roll.notes);
    step.free = step.free || {};
    step.free.frets = frets;
    if (state.activeStep >= 0 && state.sequence[state.activeStep] === step) {
      state.freeFrets = Object.assign({}, frets);
      renderGuitar();
      renderFreeInfo();
    }
  }

  function rollToFree() {
    const i = state.activeStep;
    const step = (i >= 0 && i < state.sequence.length) ? state.sequence[i] : null;
    if (!step) return;

    const roll = stepRoll(step);
    if (!roll.notes.length) { flash(t('roll.none')); return; }

    syncRollToFree(step);
    renderFreeGrid();
    render();
    flash(t('roll.applied', { n: Object.keys(step.free.frets).length }));
  }

  function updateRollLock() {
    const pro = isPro();
    const lock = $('rollLock');
    if (lock) lock.hidden = pro;
    ['rollClear', 'rollToFree', 'rollPlay'].forEach((id) => {
      const b = $(id);
      if (b) b.disabled = !pro;
    });
    const cv = $('rollCanvas');
    if (cv) cv.classList.toggle('is-locked', !pro);
  }

  function renderTimeline() {
    const wrap = $('timeline');
    if (!wrap) return;
    wrap.textContent = '';

    const empty = $('tlEmpty');
    if (!state.sequence.length) {
      wrap.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }
    wrap.hidden = false;
    if (empty) empty.hidden = true;

    const PX = TL_PX;
    const H = state.audio ? 168 : 132;

    const layout = [];
    let total = 0;
    state.sequence.forEach((st, i) => {
      const bpb = st.beatsPerBar || 4;
      const bars = Math.max(0.25, st.bars || 1);
      const beats = bars * bpb;
      layout.push({ i: i, st: st, start: total, beats: beats, bpb: bpb, bars: bars });
      total += beats;
    });

    const inner = document.createElement('div');
    inner.className = 'tl-inner';
    inner.style.width = Math.max(140, total * PX) + 'px';
    inner.style.height = H + 'px';

    let barNo = 1;
    layout.forEach((L) => {
      const nBars = Math.max(1, Math.round(L.beats / L.bpb));
      for (let b = 0; b < nBars; b++) {
        const x = (L.start + b * L.bpb) * PX;
        const line = document.createElement('div');
        line.className = 'tl-bar';
        line.style.left = x + 'px';
        inner.appendChild(line);

        const num = document.createElement('span');
        num.className = 'tl-barnum';
        num.style.left = (x + 3) + 'px';
        num.textContent = String(barNo++);
        inner.appendChild(num);
      }
    });

    /* Grilla de pulsos debajo de los bloques: una línea por pulso,
       más marcada en el inicio de cada compás. */
    layout.forEach((L) => {
      const beats = Math.round(L.beats);
      for (let b = 0; b <= beats; b++) {
        const x = (L.start + b) * PX;
        const line = document.createElement('div');
        line.className = 'tl-beat' + (b % L.bpb === 0 ? ' is-bar' : '');
        line.style.left = x + 'px';
        inner.appendChild(line);
      }
    });
    const endLine = document.createElement('div');
    endLine.className = 'tl-bar';
    endLine.style.left = (total * PX) + 'px';
    inner.appendChild(endLine);

    layout.forEach((L) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tl-block' +
        (L.i === state.activeStep ? ' is-active' : '') +
        (state.abLoop && state.loopA >= 0 && state.loopB >= 0
          && L.i >= state.loopA && L.i <= state.loopB ? ' is-inloop' : '');
      b.style.left = (L.start * PX + 1) + 'px';
      b.style.width = Math.max(10, L.beats * PX - 2) + 'px';
      b.textContent = L.st.symbol || '—';
      b.title = (L.st.symbol || '') + ' · ' + (L.st.bars || 1) + ' compases · ' +
        (L.st.bpm || Math.round(A.Settings.bpm)) + ' BPM · ' + L.bpb + '/4';
      b.addEventListener('click', () => {
        if (state.seqPlaying) stopSequence();
        if (state.editingIndex != null) cancelEdit();
        state.focusSection = null;
        loadStep(L.i, true);
      });
      inner.appendChild(b);
    });

    let prevKey = null;
    layout.forEach((L) => {
      const bpm = L.st.bpm || Math.round(A.Settings.bpm);
      const key = bpm + '/' + L.bpb;
      if (key === prevKey) return;
      prevKey = key;
      const lab = document.createElement('span');
      lab.className = 'tl-tempo';
      lab.style.left = (L.start * PX + 2) + 'px';
      lab.textContent = bpm + ' · ' + L.bpb + '/4';
      inner.appendChild(lab);
    });

    /* Marcas A y B como líneas verticales sobre los bloques */
    const mark = (x, label) => {
      const line = document.createElement('div');
      line.className = 'tl-mark';
      line.style.left = x + 'px';
      inner.appendChild(line);

      const tag = document.createElement('span');
      tag.className = 'tl-mark-label';
      tag.style.left = x + 'px';
      if (x < 10) tag.style.transform = 'none';
      tag.textContent = label;
      inner.appendChild(tag);
    };

    if (state.loopA >= 0 && layout[state.loopA]) {
      mark(layout[state.loopA].start * PX, 'A');
    }
    if (state.loopB >= 0 && layout[state.loopB]) {
      const B = layout[state.loopB];
      mark((B.start + B.beats) * PX, 'B');
    }

    drawAudioWave(inner, total);

    const hint = $('audioHint');
    if (hint) {
      if (!state.audio) {
        hint.hidden = true;
      } else {
        hint.hidden = false;
        const first = state.sequence[0] || {};
        const gridBpm = Math.round(first.bpm || A.Settings.bpm);
        const end = state.audio.offset + total / (TL_PX);
        hint.textContent = t('audio.hint', { bpm: gridBpm });
      }
    }

    const info = $('tlInfo');
    if (info) {
      const bars = layout.reduce((acc, L) => acc + Math.max(1, Math.round(L.beats / L.bpb)), 0);
      info.textContent = t('tl.info', { bars: bars, chords: layout.length });
    }

    wrap.appendChild(inner);
  }

  function renderSteps() {
    const list = $('steps');
    list.textContent = '';
    renderStepEditor();
    renderTimeline();
    renderRoll();

    const playBtn = $('seqPlay');
    const clearBtn = $('seqClear');

    if (!state.sequence.length) {
      const p = document.createElement('p');
      p.className = 'steps-empty';
      p.textContent = t('seq.empty');
      list.appendChild(p);
      if (playBtn) playBtn.disabled = true;
      if (clearBtn) clearBtn.disabled = true;
      updateSeqPlay();
      renderStructure();
      return;
    }

    if (playBtn) playBtn.disabled = false;
    if (clearBtn) clearBtn.disabled = false;

    renderStepEditor();

    const ci = document.createElement('div');
    ci.className = 'step step-countin';
    ci.title = t('seq.countInHint');
    const ciNum = document.createElement('span');
    ciNum.className = 'step-num';
    ciNum.textContent = '⟲';
    const ciMain = document.createElement('span');
    ciMain.className = 'step-main';
    const ciSym = document.createElement('span');
    ciSym.className = 'step-sym';
    ciSym.textContent = t('seq.countIn');
    const ciMeta = document.createElement('span');
    ciMeta.className = 'step-meta';
    [2, 3, 4].forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'step-meter' + (n === (state.countInMeter || 4) ? ' is-on' : '');
      b.textContent = n + '/4';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        state.countInMeter = n;
        saveMeter();
        renderSteps();
      });
      ciMeta.appendChild(b);
    });
    ciMain.appendChild(ciSym);
    ciMain.appendChild(ciMeta);
    ci.appendChild(ciNum);
    ci.appendChild(ciMain);
    ci.addEventListener('click', () => {
      if (state.seqPlaying) stopSequence();
      if (state.editingIndex != null) cancelEdit();
      state.activeStep = -1;
      state.seqIndex = 0;
      renderSteps();
      render();
      flash(t('seq.toStart'));
    });
    list.appendChild(ci);

    state.sequence.forEach((step, i) => {
      const row = document.createElement('div');
      row.dataset.index = String(i);
      row.className = 'step' + (i === state.activeStep ? ' is-active' : '')
        + (i === state.loopA ? ' is-loop-a' : '')
        + (i === state.loopB ? ' is-loop-b' : '') +
        (i === state.editingIndex ? ' is-editing' : '');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.setAttribute('aria-label', t('seq.step', { n: i + 1, sym: step.symbol }));

      const num = document.createElement('span');
      num.className = 'step-num';
      num.textContent = i + 1;

      const main = document.createElement('span');
      main.className = 'step-main';

      const sym = document.createElement('span');
      sym.className = 'step-sym';
      sym.textContent = step.symbol;
      main.appendChild(sym);

      const meta = document.createElement('span');
      meta.className = 'step-meta';

      if (step.scaleName) {
        const scn = document.createElement('span');
        scn.className = 'step-scale';
        scn.textContent = step.scaleName;
        meta.appendChild(scn);
      }

      const bars = document.createElement('button');
      bars.type = 'button';
      bars.className = 'step-reps' + ((step.bars || 1) !== 1 ? ' is-on' : '');
      bars.textContent = '×' + (step.bars || 1);
      bars.title = t('seq.bars');
      bars.setAttribute('aria-label', t('seq.bars'));
      bars.addEventListener('click', (e) => { e.stopPropagation(); cycleBars(i); });
      meta.appendChild(bars);

      const meter = document.createElement('button');
      meter.type = 'button';
      meter.className = 'step-meter' + ((step.beatsPerBar || 4) !== 4 ? ' is-on' : '');
      meter.textContent = (step.beatsPerBar || 4) + '/4';
      meter.title = t('meter.label');
      meter.setAttribute('aria-label', t('meter.label'));
      meter.addEventListener('click', (e) => { e.stopPropagation(); cycleStepMeter(i); });
      meta.appendChild(meter);

      if (step.bpm && step.bpm !== A.Settings.bpm && step.bpm !== Math.round(A.Settings.bpm)) {
        const bpmBadge = document.createElement('span');
        bpmBadge.className = 'step-bpm';
        bpmBadge.textContent = step.bpm + 'bpm';
        bpmBadge.title = t('seq.tempo');
        meta.appendChild(bpmBadge);
      }

      const dur = document.createElement('button');
      dur.type = 'button';
      dur.className = 'step-dur' + ((step.beats || 4) < 4 ? ' is-on' : '');
      dur.textContent = figureLabel(step.beats || 4);
      dur.title = t('seq.note');
      dur.setAttribute('aria-label', t('seq.note'));
      dur.addEventListener('click', (e) => { e.stopPropagation(); cycleBeats(i); });
      meta.appendChild(dur);

      main.appendChild(meta);

      const tools = document.createElement('span');
      tools.className = 'step-tools';

      const mk = (label, title, fn, cls) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'step-tool' + (cls ? ' ' + cls : '');
        b.textContent = label;
        b.title = title;
        b.setAttribute('aria-label', title);
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
        return b;
      };

      const editingThis = i === state.editingIndex;
      tools.appendChild(mk(
        editingThis ? '💾' : '✎',
        editingThis ? t('seq.saveEdit') : t('seq.edit'),
        () => { if (editingThis) addCurrent(); else editStep(i); },
        editingThis ? 'is-save' : ''
      ));
      tools.appendChild(mk('↑', t('seq.moveBack'), () => moveStep(i, -1)));
      tools.appendChild(mk('↓', t('seq.moveFwd'), () => moveStep(i, 1)));
      tools.appendChild(mk('⧉', t('seq.copy'), () => copyStep(i)));
      tools.appendChild(mk('×', t('seq.delete'), () => removeStep(i), 'danger'));

      row.appendChild(num);
      row.appendChild(main);
      row.appendChild(tools);

      row.addEventListener('click', () => {
        if (state.seqPlaying) stopSequence();
        if (state.editingIndex != null) cancelEdit();
        loadStep(i, true);
      });
      row.addEventListener('keydown', (e) => {
        if (e.target !== row) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); row.click(); }
      });

      list.appendChild(row);
    });

    updateSeqPlay();
    renderStructure();
  }

  /* ---------------------------------------------------------------- */
  /* Botones y estado                                                 */
  /* ---------------------------------------------------------------- */
  /* ---------------------------------------------------------------- */
  /* Batería (UI)                                                      */
  /* ---------------------------------------------------------------- */
  const DRUM_ROWS = ['custom', 'custom', 'custom', 'custom', 'crash', 'hihat', 'snare', 'kick'];

  function drumRowLabel(i) {
    return i < 4 ? t('drum.midiRow', { n: i + 1 }) : t('drum.' + DRUM_ROWS[i]);
  }

  function drumCellClass(r, c) {
    return 'drum-cell row-' + r
      + (c < state.drums.length ? '' : ' is-muted')
      + (state.drums.rows[r][c] ? ' is-on' : '')
      + (c % 4 === 0 ? ' is-beat' : '');
  }

  function setDrumLength(n) {
    const permitidos = [8, 16, 32];
    const len = permitidos.indexOf(Number(n)) !== -1 ? Number(n) : 16;

    /* Redimensiona cada fila conservando lo que había dentro */
    state.drums.rows = state.drums.rows.map((row) => {
      const src = Array.isArray(row) ? row : [];
      const out = new Array(len).fill(0);
      for (let i = 0; i < Math.min(len, src.length); i++) out[i] = src[i] ? 1 : 0;
      return out;
    });
    state.drums.length = len;

    const sel = $('drumLen');
    if (sel) sel.value = String(len);

    renderDrums();
    syncDrums();
  }

  function renderDrums() {
    const grid = $('drumGrid');
    if (!grid) return;
    grid.textContent = '';

    /* Cabecera de columnas */
    const head = document.createElement('div');
    head.className = 'drum-row drum-headrow';
    head.appendChild(document.createElement('span'));
    head.appendChild(document.createElement('span'));
    const hv = document.createElement('span');
    hv.className = 'drum-colhead'; hv.textContent = 'Vol';
    const hm = document.createElement('span');
    hm.className = 'drum-colhead'; hm.textContent = 'MIDI';
    head.appendChild(hv);
    head.appendChild(hm);
    head.appendChild(document.createElement('span'));
    grid.appendChild(head);

    for (let r = 0; r < 8; r++) {
      const row = document.createElement('div');
      row.className = 'drum-row';

      const lab = document.createElement('span');
      lab.className = 'drum-label row-' + r;
      lab.textContent = drumRowLabel(r);

      const note = document.createElement('input');
      note.type = 'number';
      note.min = '0';
      note.max = '127';
      note.className = 'drum-note';
      note.value = state.drums.notes[r];
      note.setAttribute('aria-label', drumRowLabel(r) + ' MIDI');
      note.addEventListener('change', (e) => {
        const v = Math.max(0, Math.min(127, parseInt(e.target.value, 10) || 0));
        state.drums.notes[r] = v;
        e.target.value = v;
      });

      const cells = document.createElement('div');
      cells.className = 'drum-cells';
      /* La cantidad de columnas sigue a la longitud del ritmo */
      cells.style.gridTemplateColumns = 'repeat(' + state.drums.length + ', minmax(0, 1fr))';
      cells.style.gap = state.drums.length >= 24 ? '2px' : '3px';
      for (let c = 0; c < state.drums.length; c++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = drumCellClass(r, c);
        b.dataset.row = r;
        b.dataset.col = c;
        b.addEventListener('click', () => toggleDrumCell(r, c));
        cells.appendChild(b);
      }

      const vol = document.createElement('input');
      vol.type = 'number';
      vol.min = '0';
      vol.max = '100';
      vol.className = 'drum-vol';
      const volsArr = state.drums.vols || (state.drums.vols = [100, 100, 100, 100, 100, 100, 100, 100]);
      vol.value = volsArr[r] != null ? volsArr[r] : 100;
      vol.setAttribute('aria-label', 'Volumen fila ' + (r + 1));
      vol.addEventListener('change', (e) => {
        const v = Math.max(0, Math.min(100, parseInt(e.target.value, 10)));
        state.drums.vols[r] = isFinite(v) ? v : 100;
        e.target.value = state.drums.vols[r];
        pushDrumVolumes();
      });

      const load = document.createElement('button');
      load.type = 'button';
      load.className = 'drum-load';
      const hasSample = !!(window.SampleEngine && window.SampleEngine.hasDrumRow && window.SampleEngine.hasDrumRow(r));
      load.classList.toggle('is-loaded', hasSample);
      load.textContent = hasSample ? '\u266a' : '\u266a';
      load.title = (hasSample ? 'Reemplazar' : 'Cargar') + ' muestra para esta fila';
      load.setAttribute('aria-label', load.title);
      load.addEventListener('click', () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = 'audio/*';
        inp.addEventListener('change', () => {
          const f = inp.files && inp.files[0];
          if (!f) return;
          if (!window.SampleEngine || !SampleEngine.setDrumRow) return;
          SampleEngine.setDrumRow(r, f).then(() => {
            const btns = document.querySelectorAll('.drum-load');
            if (btns[r]) {
              btns[r].classList.add('is-loaded');
              btns[r].title = 'Muestra: ' + f.name + ' (clic para reemplazar)';
            }
            flash('Muestra en fila ' + (r + 1) + ' · ' + f.name);
          }).catch(() => flash('No se pudo cargar la muestra'));
        });
        inp.click();
      });

      row.appendChild(lab);
      row.appendChild(load);
      row.appendChild(vol);
      row.appendChild(note);
      row.appendChild(cells);
      grid.appendChild(row);
    }

    const cursor = document.createElement('div');
    cursor.className = 'drum-row drum-cursor';
    cursor.appendChild(document.createElement('span'));
    cursor.appendChild(document.createElement('span'));
    cursor.appendChild(document.createElement('span'));
    cursor.appendChild(document.createElement('span'));
    const dots = document.createElement('div');
    dots.className = 'drum-cells drum-dots';
    for (let c = 0; c < 16; c++) {
      const dot = document.createElement('span');
      dot.className = 'drum-dot';
      dots.appendChild(dot);
    }
    cursor.appendChild(dots);
    grid.appendChild(cursor);

    syncDrums();
  }

  function pushDrumVolumes() {
    if (!window.AudioEngine || !AudioEngine.setDrumVolumes) return;
    const vols = state.drums.vols || [];
    AudioEngine.setDrumVolumes(vols.map((v) => (Number(v) || 0) / 100));
  }

  function syncDrums() {
    const grid = $('drumGrid');
    if (!grid) return;
    grid.querySelectorAll('.drum-cell').forEach((b) => {
      b.className = drumCellClass(Number(b.dataset.row), Number(b.dataset.col));
    });
    grid.querySelectorAll('.drum-note').forEach((inp, i) => {
      inp.value = state.drums.notes[i];
    });
    grid.querySelectorAll('.drum-vol').forEach((inp, i) => {
      inp.value = (state.drums.vols && state.drums.vols[i] != null) ? state.drums.vols[i] : 100;
    });
    pushDrumVolumes();
    const len = $('drumLen');
    if (len) len.value = String(state.drums.length);
    updateDrumControls();
  }

  function toggleDrumCell(r, c) {
    if (c >= state.drums.length) return;
    state.drums.rows[r][c] = state.drums.rows[r][c] ? 0 : 1;
    const btn = document.querySelector('.drum-cell[data-row="' + r + '"][data-col="' + c + '"]');
    if (btn) btn.classList.toggle('is-on', !!state.drums.rows[r][c]);
  }

  function updateDrumControls() {
    const sp = $('drumSpeed');
    if (sp) sp.textContent = '×' + (state.drums.speed || 1);
    const pl = $('drumPlay');
    if (pl) pl.classList.toggle('is-active', state.drumAudition);
  }

  function toggleDrumAudition() {
    if (!state.drumAudition && state.drumMuted) return;
    if (state.drumAudition) {
      A.stopDrum();
      state.drumClock = null;
      state.drumAudition = false;
    } else {
      A.ensure();
      const colDur = (60 / A.Settings.bpm) / 4 / (state.drums.speed || 1);
      A.drumStart(
        { rows: state.drums.rows, length: state.drums.length, colDur: colDur },
        { startTime: A.now() + 0.1 }
      );
      state.drumAudition = true;
      state.drumClock = { start: A.now() + 0.1, colDur: colDur, length: state.drums.length };
      startCursorLoop();
    }
    updateDrumControls();
  }

  function populateChannels() {
    const map = [
      ['chChord', 'chordChannel', 1],
      ['chScale', 'scaleChannel', 2],
      ['chBass', 'bassChannel', 3],
      ['chDrum', 'drumChannel', 10],
      ['chRoll', 'rollChannel', 5]
    ];
    map.forEach((item) => {
      const sel = $(item[0]);
      if (!sel) return;
      sel.textContent = '';
      for (let ch = 1; ch <= 16; ch++) {
        const o = document.createElement('option');
        o.value = String(ch);
        o.textContent = String(ch);
        sel.appendChild(o);
      }
      sel.value = String(state[item[1]] || item[2]);
      sel.addEventListener('change', (e) => {
        state[item[1]] = parseInt(e.target.value, 10) || item[2];
      });
    });
  }

  A.onStepsTick = function (notes, when, dur) {
    if (!isPro() || !MIDI.enabled) return;
    const delay = Math.max(0, (when - A.now()) * 1000);
    const durMs = Math.max(60, dur * 900);
    setTimeout(() => MIDI.sendNotes(notes, durMs, state.scaleChannel), delay);
  };

  A.onDrumHit = function (row, when) {
    if (!isPro() || !MIDI.enabled) return;
    const note = state.drums.notes[row];
    const delay = Math.max(0, (when - A.now()) * 1000);
    const vv = (state.drums.vols && state.drums.vols[row] != null) ? state.drums.vols[row] : 100;
    const vel = Math.max(1, Math.min(127, Math.round(vv * 1.27)));
    setTimeout(() => MIDI.sendDrum(note, state.drumChannel, vel), delay);
  };

  let cursorRaf = null;

  function updateDrumCursor() {
    const dots = document.querySelectorAll('.drum-dot');
    if (!dots.length) return;
    const clock = state.drumClock;
    if (!clock) {
      dots.forEach((d) => d.classList.remove('is-on'));
      return;
    }
    const col = Math.floor((A.now() - clock.start) / clock.colDur) % clock.length;
    dots.forEach((d, i) => d.classList.toggle('is-on', i === col && i < clock.length));
  }

  function tickCursor() {
    updateDrumCursor();
    cursorRaf = state.drumClock ? requestAnimationFrame(tickCursor) : null;
  }

  function startCursorLoop() {
    if (cursorRaf) return;
    cursorRaf = requestAnimationFrame(tickCursor);
  }

  /* ---------------------------------------------------------------- */
  /* Sugerencias de acordes                                            */
  /* ---------------------------------------------------------------- */
  function srcChords() {
    const list = state.sequence.length
      ? state.sequence.map((st) => ({ root: st.root, pcs: T.sortPcs((st.notes || []).map((m) => m % 12)) }))
      : (state.info ? [{ root: state.info.root, pcs: state.info.pcs }] : []);
    return list.filter((c) => c.pcs.length > 1);
  }

  function inferKey(chords) {
    if (!chords.length) return null;

    /* La tonalidad se decide por el contexto, no solo por las notas:
       - el último acorde suele ser la tónica (aunque esté invertida)
       - la raíz más repetida también suele serlo
       Eso desambigua mayor/menor relativa (Do mayor vs La menor). */
    const roots = {};
    chords.forEach((c) => { roots[c.root] = (roots[c.root] || 0) + 1; });
    let mostRoot = null;
    let mostCount = 0;
    Object.keys(roots).forEach((k) => {
      if (roots[k] > mostCount) { mostCount = roots[k]; mostRoot = Number(k); }
    });
    const last = chords[chords.length - 1];
    const lastRoot = last.root;
    /* Un final en acorde mayor sugiere fuertemente que esa raíz es la tónica;
       un final menor suele ser una resolución engañosa hacia la relativa. */
    const lastIsMajor = last.pcs.indexOf(T.mod12(lastRoot + 4)) !== -1;

    let best = null;
    for (let root = 0; root < 12; root++) {
      for (let i = 0; i < T.SCALES.length; i++) {
        const sc = T.SCALES[i];
        const set = new Set(T.scaleNotes(root, sc));
        let score = sc.rank / 500;
        chords.forEach((c, idx) => {
          let hits = 0;
          c.pcs.forEach((p) => { if (set.has(p)) hits++; });
          score += (hits / c.pcs.length) * 2;
          if (c.root === T.mod12(root) && hits === c.pcs.length) {
            score += idx === 0 ? 1.7 : 0.3;
          }
        });
        if (lastRoot === T.mod12(root)) score += lastIsMajor ? 1.1 : 0.8;
        /* Empezar en la tónica y terminar en su dominante es una vuelta
           completa: refuerza esa tonalidad. */
        const firstRoot = chords[0].root;
        if (firstRoot === T.mod12(root) && T.mod12(lastRoot - firstRoot) === 7) score += 0.9;
        if (mostRoot != null && mostRoot === T.mod12(root) && mostCount > 1) score += 0.9;
        if (!best || score > best.score) best = { root, scale: sc, score };
      }
    }
    return best;
  }

  function makeChord(root, intervals) {
    const ivs = Array.from(new Set(intervals.map((i) => T.mod12(i)))).sort((a, b) => a - b);
    const pcs = ivs.map((i) => T.mod12(root + i));
    let chord = null;
    for (let i = 0; i < T.CHORD_TYPES.length; i++) {
      if (T.sameIntervals(T.CHORD_TYPES[i].intervals, ivs)) { chord = T.CHORD_TYPES[i]; break; }
    }
    if (!chord) {
      const cand = T.identify(pcs).filter((c) => c.root === T.mod12(root))[0];
      if (cand) chord = cand.chord;
    }
    return {
      root: T.mod12(root),
      intervals: ivs,
      pcs: pcs,
      typeId: chord ? chord.id : null,
      symbol: chord
        ? T.chordSymbol(T.mod12(root), chord)
        : T.enName(T.mod12(root)) + '(' + ivs.map((i) => T.intervalLabel(i)).join('') + ')',
      quality: chord ? (lang() === 'en' ? chord.label : chord.es) : ''
    };
  }

  function scaleDegreeChord(keyRoot, scale, d, seventh) {
    const ivs = scale.intervals;
    const n = ivs.length;
    const at = (k) => {
      const idx = d + k;
      const oct = Math.floor(idx / n);
      return ivs[((idx % n) + n) % n] + oct * 12;
    };
    const rel = [at(0), at(2), at(4)];
    if (seventh && n >= 6) rel.push(at(6));
    const base = rel[0];
    return makeChord(T.mod12(keyRoot + base), rel.map((x) => x - base));
  }

  /* Alcance del análisis: si hay un acorde seleccionado, se mira su sección
     hasta ese acorde; si no hay nada seleccionado, los últimos acordes. */
  /* Alcance del análisis:
     - sección enfocada  -> todos sus acordes (últimos 4 para el historial)
     - acorde seleccionado -> SOLO ese acorde
     - nada seleccionado -> últimos acordes de la canción */
  function suggestionScope() {
    const seq = state.sequence;
    if (!seq.length) return { steps: [], section: null, index: -1, mode: 'all' };

    if (state.focusSection && state.sections.indexOf(state.focusSection) !== -1) {
      const inSec = [];
      seq.forEach((st, k) => { if (st.section === state.focusSection) inSec.push({ st: st, k: k }); });
      if (inSec.length) {
        const tail = inSec.slice(-4).map((x) => x.st);
        return {
          steps: tail,
          section: state.focusSection,
          index: inSec[inSec.length - 1].k,
          mode: 'section'
        };
      }
    }

    if (state.activeStep >= 0 && state.activeStep < seq.length) {
      const st = seq[state.activeStep];
      return { steps: [st], section: st.section || null, index: state.activeStep, mode: 'chord' };
    }

    return { steps: seq.slice(-4), section: null, index: seq.length - 1, mode: 'all' };
  }

  function suggestionHistory() {
    const out = [];
    const scope = suggestionScope();
    if (scope.steps.length) {
      scope.steps.forEach((st) => {
        const notes = (st.notes || []).slice();
        if (notes.length < 2) return;
        const type = st.typeId ? T.CHORDS[st.typeId] : null;
        const pcs = notes.map((m) => T.mod12(m));
        out.push({
          root: st.root != null ? T.mod12(st.root) : T.mod12(pcs[0]),
          intervals: type ? type.intervals.slice() : pcs.map((pc) => T.mod12(pc - (st.root || pcs[0]))).sort((a, b) => a - b),
          pcs: pcs,
          symbol: st.symbol || ''
        });
      });
      return out;
    } else if (state.info) {
      const info = state.info;
      const pcsIn = (info.pcs || []).slice();
      const ivs = (info.chord && info.chord.intervals)
        ? info.chord.intervals.slice()
        : (info.intervals ? info.intervals.slice()
          : pcsIn.map((pc) => T.mod12(pc - info.root)).sort((a, b) => a - b));
      out.push({
        root: info.root,
        intervals: ivs,
        pcs: pcsIn,
        symbol: info.symbol || ''
      });
    }
    return out;
  }

  function suggestionKey() {
    if (!state.suggAuto) {
      return { root: state.suggRoot, scale: scaleById(state.suggScaleId) || T.SCALES[0] };
    }

    /* Con una sección enfocada se usa su tonalidad; con un acorde suelto se
       mantiene la de la canción (un acorde no alcanza para fijar la tonalidad). */
    const scope = suggestionScope();
    if (scope.mode === 'section' && scope.steps.length >= 3) {
      const roots = new Set(scope.steps.map((st) => st.root));
      if (roots.size >= 2) {
        const local = inferKey(scope.steps.map((st) => ({
          root: st.root,
          pcs: T.sortPcs((st.notes || []).map((m) => m % 12))
        })).filter((c) => c.pcs.length > 1));
        if (local) return local;
      }
    }
    return inferKey(srcChords());
  }

  function parallelScale(key) {
    const minorIds = ['aeolian', 'dorian', 'phrygian'];
    const isMinor = minorIds.indexOf(key.scale.id) !== -1;
    return scaleById(isMinor ? 'ionian' : 'aeolian');
  }

  function modulationTargets(key) {
    const minorIds = ['aeolian', 'dorian', 'phrygian'];
    const isMinor = minorIds.indexOf(key.scale.id) !== -1;
    return [
      { root: T.mod12(key.root + 7), scale: key.scale },
      { root: T.mod12(key.root + 5), scale: key.scale },
      { root: T.mod12(key.root + 9), scale: scaleById(isMinor ? 'ionian' : 'aeolian') },
      { root: T.mod12(key.root + 2), scale: key.scale }
    ];
  }

  function keyLabel(k) {
    return localNote(k.root) + ' ' + scaleLabel(k.scale);
  }

  function buildSuggestions() {
    const key = suggestionKey();
    if (!key || typeof H === 'undefined') return { empty: true, rows: [] };

    const hist = suggestionHistory();
    const level = state.suggLevel || 'intermediate';
    const all = H.suggest({
      root: key.root,
      scale: key.scale,
      level: level,
      style: 'oido',
      history: hist,
      atEnd: false,
      limit: 40
    });

    if (!all.length) return { empty: true, rows: [] };

    const rows = [
      { id: 'flow', items: all.filter((x) => x.source === 'scale').slice(0, 6) },
      { id: 'cadence', items: all.filter((x) => x.func === 'D').slice(0, 5) },
      {
        id: 'color',
        items: all.filter((x) => x.source === 'borrowed' || x.source === 'tritone' || x.source === 'secondary' || x.source === 'passing').slice(0, 6)
      }
    ];

    return { empty: false, rows: rows.filter((r) => r.items.length) };
  }

  function applySuggestion(chord) {
    if (state.seqPlaying) stopSequence();
    if (state.scalePlaying) stopScale();
    const base = PICKER_BASE + chord.root;
    state.notes = new Set(chord.intervals.map((iv) => base + iv));
    state.root = chord.root;
    state.explicitType = chord.typeId || null;
    state.scaleManual = false;
    render();
    playCurrent();
  }

  let suggSig = '';

  /* Analiza los acordes escritos: en qué escalas entran y qué habilitan */
  function runHarmonyAnalysis() {
    const out = $('anOut');
    if (!out) return;
    out.textContent = '';

    const usados = [];
    const vistos = {};
    const fromN = Number($('anFrom') ? $('anFrom').value : 0) || 0;
    const toN = Number($('anTo') ? $('anTo').value : 0) || 0;

    /* Mismo criterio que las sugerencias: si hay una sección enfocada,
       se analiza solo esa; después se aplica el rango (1-based, 0 = extremo). */
    let base = state.sequence.filter((st) => st && st.notes && st.notes.length);
    const useRange = (fromN > 0 || toN > 0);
    const a = (fromN > 0) ? (fromN - 1) : 0;
    const b = (toN > 0) ? toN : base.length;
    base = base.slice(a, Math.max(a + 1, b));

    if (useRange) {
      const info = document.createElement('div');
      info.className = 'an-scope';
      info.textContent = t('an.range', { a: fromN || 1, b: (toN || base.length), n: base.length });
      out.appendChild(info);
    }

    base.forEach((st) => {
      if (!st || !st.notes || !st.notes.length) return;
      const key = st.root + ':' + st.notes.slice().sort().join(',');
      if (vistos[key]) return;
      vistos[key] = true;
      const intervals = Array.from(new Set(st.notes
        .map((m) => T.mod12(m - st.root))
        .filter((v) => v !== 0))).sort((a, b) => a - b);
      usados.push({ root: st.root, intervals: [0].concat(intervals) });
    });

    if (!usados.length) { out.textContent = t('an.few'); return; }

    const cands = H.analyzeChords(usados);
    if (!cands.length) { out.textContent = t('an.none'); return; }

    cands.slice(0, 8).forEach((c) => {
      const row = document.createElement('div');
      row.className = 'an-row';

      const head = document.createElement('div');
      head.className = 'an-scale';
      head.textContent = T.noteName(c.root) + ' ' + t('an.mode.' + c.scale.id);
      row.appendChild(head);

      if (c.total && c.hits < c.total) {
        const miss = document.createElement('div');
        miss.className = 'an-miss';
        miss.textContent = t('an.covers', { h: c.hits, t: c.total }) + ' · ' +
          t('an.outside') + ': ' + c.fuera.slice(0, 5).map((f) => {
            return T.chordSymbol(f.root, f.intervals) || '';
          }).join(', ');
        row.appendChild(miss);
      }

      if (usados.length === 1) {
        const d = H.degreeOfChord(c.ctx, usados[0]);
        const deg = document.createElement('div');
        deg.className = 'an-degree';
        deg.textContent = d >= 0
          ? t('an.oneIs', { r: H.romanFor(d, usados[0], false) })
          : t('an.oneNo');
        row.appendChild(deg);
      }

      const ex = document.createElement('div');
      ex.className = 'an-extras';
      if (c.extras.length) {
        ex.textContent = '· ' + t('an.extras') + ': ' + c.extras.slice(0, 6).map((e) => {
          const sym = (e.chord && e.chord.symbol)
            ? e.chord.symbol
            : (T.noteName(e.root) + ((e.chord && e.chord.symbol) || ''));
          return sym + ' (' + H.romanFor(e.degree, e.chord, false) + ')';
        }).join(' · ');
      } else {
        ex.textContent = t('an.exact');
      }
      row.appendChild(ex);
      out.appendChild(row);
    });

    /* Mapa melódico: por compás, el modo que le toca a su grado */
    const MODOS = ['Jónico', 'Dórico', 'Frigio', 'Lidio', 'Mixolidio', 'Eólico', 'Locrio'];
    const top = cands[0];
    if (top && top.ctx && top.scale.intervals.length === 7 && base.length) {
      const map = document.createElement('div');
      map.className = 'an-map';

      const title = document.createElement('div');
      title.className = 'an-map-title';
      title.textContent = t('an.mapTitle') + ' · ' + T.noteName(top.root) + ' ' + t('an.mode.' + top.scale.id);
      map.appendChild(title);

      /* Un renglón por grado, con los acordes que lo comparten */
      const porGrado = {};
      const orden = [];
      const fuera = [];

      base.forEach((st) => {
        const ivs = Array.from(new Set(st.notes.map((m) => T.mod12(m - st.root)))).sort((a, b) => a - b);
        const chord = { root: st.root, intervals: ivs };
        const d = H.degreeOfChord(top.ctx, chord);
        const sym = st.symbol || T.chordSymbol(st.root, { symbols: '' });

        if (d < 0) { fuera.push(sym); return; }
        if (!porGrado[d]) {
          porGrado[d] = { rom: H.romanFor(d, chord, false), chords: [] };
          orden.push(d);
        }
        if (porGrado[d].chords.indexOf(sym) === -1) porGrado[d].chords.push(sym);
      });

      orden.forEach((d) => {
        const g = porGrado[d];
        const line = document.createElement('div');
        line.className = 'an-map-row';

        const rom = document.createElement('span');
        rom.className = 'an-map-deg';
        rom.textContent = g.rom;

        const mode = document.createElement('span');
        mode.className = 'an-map-mode';
        mode.textContent = '→ ' + (MODOS[d] || '');

        const syms = document.createElement('span');
        syms.className = 'an-map-chord';
        syms.textContent = g.chords.join(' · ');

        line.appendChild(rom);
        line.appendChild(mode);
        line.appendChild(syms);
        map.appendChild(line);
      });

      if (fuera.length) {
        const line = document.createElement('div');
        line.className = 'an-map-row an-map-out';
        const tag = document.createElement('span');
        tag.className = 'an-map-deg';
        tag.textContent = '—';
        const txt = document.createElement('span');
        txt.className = 'an-map-mode';
        txt.textContent = fuera.join(' · ') + ' · ' + t('an.outOfKey');
        line.appendChild(tag);
        line.appendChild(txt);
        map.appendChild(line);
      }

      out.appendChild(map);
    }
  }

  function renderSuggestions() {
    const wrap = $('suggRows');
    if (!wrap) return;
    syncSuggControls();

    const scope = suggestionScope();
    const scopeEl = $('suggScope');
    if (scopeEl) {
      const cur = scope.steps.length ? scope.steps[scope.steps.length - 1] : null;
      const sym = cur ? (cur.symbol || '—') : '';
      if (scope.mode === 'section') {
        scopeEl.textContent = t('sugg.scopeSection', { name: scope.section, sym: sym });
      } else if (scope.mode === 'chord') {
        scopeEl.textContent = t('sugg.scopeChord', { sym: sym });
      } else {
        scopeEl.textContent = t('sugg.scopeAll');
      }
    }

    const keyInfo = suggestionKey();
    if (scopeEl && keyInfo) {
      const modeKey = 'an.mode.' + keyInfo.scale.id;
      const modeName = (t(modeKey) !== modeKey) ? t(modeKey) : (keyInfo.scale.label || '');
      scopeEl.textContent += ' · ' + T.noteName(keyInfo.root) + ' ' + modeName;
    }

    const data = buildSuggestions();
    wrap.textContent = '';

    if (data.empty) {
      const p = document.createElement('p');
      p.className = 'sugg-empty';
      p.textContent = t('sugg.empty');
      wrap.appendChild(p);
      return;
    }

    data.rows.forEach((row) => {
      const line = document.createElement('div');
      line.className = 'sugg-row';
      const lab = document.createElement('span');
      lab.className = 'sugg-label';
      lab.textContent = t('sugg.row.' + row.id);
      line.appendChild(lab);

      const chips = document.createElement('span');
      chips.className = 'sugg-chips';
      row.items.forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sugg-chip' +
          (item.func === 'D' ? ' is-d' : (item.func === 'S' ? ' is-s' : ' is-t'));

        const sym = document.createElement('span');
        sym.className = 'sugg-sym';
        sym.textContent = item.chord.symbol;
        b.appendChild(sym);

        if (item.roman) {
          const r = document.createElement('span');
          r.className = 'sugg-roman';
          r.textContent = item.roman;
          b.appendChild(r);
        }

        const why = item.reason
          ? t('sugg.why.' + item.reason.k, item.reason.p || {})
          : '';
        b.title = item.chord.symbol + (why ? ' — ' + why : '');
        b.setAttribute('aria-label', item.chord.symbol + '. ' + why);
        b.addEventListener('click', () => applySuggestion(item.chord));
        chips.appendChild(b);
      });
      line.appendChild(chips);
      wrap.appendChild(line);
    });
  }

  function syncSuggControls() {
    const rootSel = $('suggRoot');
    const scSel = $('suggScale');
    const auto = $('suggAuto');
    if (!rootSel || !scSel) return;
    rootSel.disabled = state.suggAuto;
    scSel.disabled = state.suggAuto;
    if (auto) {
      auto.classList.toggle('is-active', state.suggAuto);
      auto.setAttribute('aria-pressed', state.suggAuto ? 'true' : 'false');
    }
    const key = suggestionKey();
    if (key) {
      rootSel.value = String(key.root);
      scSel.value = key.scale.id;
    }
  }

  function maybeRenderSuggestions() {
    const sig = [
      state.suggAuto ? '1' : '0',
      state.suggRoot,
      state.suggScaleId,
      lang(),
      state.sequence.map((st) => (st.notes || []).join('.')).join('|'),
      'a' + state.activeStep + 's' + (state.focusSection || ''),
      state.sequence.length ? '' : notesSorted().join('.')
    ].join('~');
    if (sig === suggSig) return;
    suggSig = sig;
    renderSuggestions();
  }

  function populateSuggSelects() {
    const rootSel = $('suggRoot');
    const scSel = $('suggScale');
    if (!rootSel || !scSel) return;
    rootSel.textContent = '';
    for (let pc = 0; pc < 12; pc++) {
      const o = document.createElement('option');
      o.value = String(pc);
      o.textContent = T.enName(pc);
      rootSel.appendChild(o);
    }
    scSel.textContent = '';
    const families = [];
    T.SCALES.forEach((sc) => {
      let f = families.filter((x) => x.name === sc.family)[0];
      if (!f) { f = { name: sc.family, items: [] }; families.push(f); }
      f.items.push(sc);
    });
    families.forEach((fam) => {
      const og = document.createElement('optgroup');
      og.label = fam.name;
      fam.items.forEach((sc) => {
        const o = document.createElement('option');
        o.value = sc.id;
        o.textContent = scaleLabel(sc);
        og.appendChild(o);
      });
      scSel.appendChild(og);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Layout: colapsar y mover cajas                                    */
  /* ---------------------------------------------------------------- */
  const LAYOUT_KEY = 'chord-assist.layout';

  const CARD_TITLES = {
    picker: 'card.picker',
    piano: 'card.piano',
    guitar: 'card.guitar',
    open: 'card.open',
    chord: 'card.chord',
    struct: 'card.struct',
    scale: 'card.scale',
    bass: 'card.bass',
    drum: 'card.drum',
    seq: 'card.seq',
    timeline: 'card.timeline',
    roll: 'card.roll',
    arp: 'card.arp',
    triad: 'card.triad',
    circle: 'card.circle',
    free: 'card.free',
    sound: 'card.sound',
    samples: 'card.samples',
    fx: 'card.fx',
    sampler: 'card.sampler',
    escac: 'card.escac',
    input: 'card.input',
    midi: 'card.midi',
    seqarp: 'card.seqarp',
    sugg: 'card.sugg'
  };

  function cardTitle(id) {
    return t(CARD_TITLES[id] || 'card.picker');
  }

  function refreshCardTitles() {
    document.querySelectorAll('.workspace > .card').forEach((card) => {
      const mini = card.querySelector('.card-mini-title');
      if (mini) mini.textContent = cardTitle(card.dataset.card);
    });
  }

  function saveLayout() {
    const cards = Array.from(document.querySelectorAll('.workspace > .card'));
    const data = {
      ids: cards.map((c) => c.dataset.card).filter(Boolean),
      collapsed: cards.filter((c) => c.classList.contains('is-collapsed')).map((c) => c.dataset.card)
    };
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(data)); } catch (e) { /* noop */ }
  }

  function moveCardUp(card) {
    const parent = card.parentNode;
    const prev = card.previousElementSibling;
    if (prev) parent.insertBefore(card, prev);
    else parent.appendChild(card);
    saveLayout();
  }

  function moveCardDown(card) {
    const parent = card.parentNode;
    const next = card.nextElementSibling;
    if (next) parent.insertBefore(next, card);
    else parent.insertBefore(card, parent.firstElementChild);
    saveLayout();
  }

  function toggleCardCollapse(card) {
    const collapsed = card.classList.toggle('is-collapsed');
    const btn = card.querySelector('.card-tool.col');
    if (btn) btn.textContent = collapsed ? '+' : '–';
    saveLayout();
  }

  function ensureCardTools(card) {
    if (!card || !card.dataset.card) return;
    if (card.querySelector('.card-tools')) return;
    card.classList.add('has-tools');

    const tools = document.createElement('div');
    tools.className = 'card-tools';

    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'card-tool up';
    up.title = t('card.up');
    up.textContent = '▲';
    up.addEventListener('click', () => moveCardUp(card));

    const down = document.createElement('button');
    down.type = 'button';
    down.className = 'card-tool down';
    down.title = t('card.down');
    down.textContent = '▼';
    down.addEventListener('click', () => moveCardDown(card));

    const col = document.createElement('button');
    col.type = 'button';
    col.className = 'card-tool col';
    col.title = t('card.collapse');
    col.textContent = '–';
    col.addEventListener('click', () => toggleCardCollapse(card));

    tools.appendChild(up);
    tools.appendChild(down);
    tools.appendChild(col);
    card.appendChild(tools);

    const mini = document.createElement('span');
    mini.className = 'card-mini-title';
    mini.textContent = cardTitle(card.dataset.card);
    card.appendChild(mini);
  }

  const SEQ_DOCK_KEY = 'chord-assist.seqdock';

  function applySeqDock(mode) {
    const card = document.querySelector('.seq-card');
    const workspace = document.querySelector('.workspace');
    const aside = document.querySelector('.side');
    const main = document.querySelector('main');
    if (!card || !workspace || !aside || !main) return;

    state.seqDock = mode === 'top' ? 'top' : 'side';
    try { localStorage.setItem(SEQ_DOCK_KEY, state.seqDock); } catch (e) { /* noop */ }

    if (state.seqDock === 'top') {
      ensureCardTools(card);
      workspace.insertBefore(card, workspace.firstChild);
      main.classList.add('is-wide');
    } else {
      aside.insertBefore(card, aside.firstChild);
      main.classList.remove('is-wide');
    }

    const btn = $('seqDock');
    if (btn) {
      btn.textContent = state.seqDock === 'top' ? '→' : '←';
      btn.setAttribute('aria-pressed', state.seqDock === 'top' ? 'true' : 'false');
    }

    buildCardNav();
    bindCommandBar();
    startRollCursorTimer();
    restoreAudio();
  }

  /* ---------------------------------------------------------------- */
  /* Barra de navegación: trae una tarjeta al frente                   */
  /* ---------------------------------------------------------------- */
  function cardElement(id) {
    return document.querySelector('.card[data-card="' + id + '"]');
  }

  function bringCardToFront(id) {
    const card = cardElement(id);
    const workspace = document.querySelector('.workspace');
    if (!card || !workspace) return;

    if (card.classList.contains('seq-card') && state.seqDock !== 'top') {
      applySeqDock('top');
    } else if (card.parentElement !== workspace || workspace.firstElementChild !== card) {
      workspace.insertBefore(card, workspace.firstElementChild);
    }

    try {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      window.scrollTo(0, 0);
    }
    updateCardNav(id);
  }

  function updateCardNav(activeId) {
    const nav = $('cardNav');
    if (!nav) return;
    const btns = nav.querySelectorAll('button[data-target]');
    for (let i = 0; i < btns.length; i++) {
      const b = btns[i];
      b.classList.toggle('is-active', b.getAttribute('data-target') === activeId);
    }
  }

  function buildCardNav() {
    const nav = $('cardNav');
    if (!nav) return;

    const cards = document.querySelectorAll('.card[data-card]');
    const seen = {};
    const order = [];
    for (let i = 0; i < cards.length; i++) {
      const id = cards[i].getAttribute('data-card');
      if (!id || seen[id]) continue;
      seen[id] = true;
      order.push(id);
    }

    /* Orden lógico de uso, con las tarjetas que existen */
    const preferred = ['seq', 'timeline', 'picker', 'chord', 'struct', 'sugg', 'circle', 'scale',
      'arp', 'triad', 'free', 'seqarp', 'bass', 'drum', 'sound', 'samples', 'sampler', 'input', 'escac', 'midi', 'piano', 'guitar'];
    const ids = preferred.filter((id) => seen[id]);
    order.forEach((id) => { if (ids.indexOf(id) === -1) ids.push(id); });

    nav.textContent = '';
    ids.forEach((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-pill';
      b.setAttribute('data-target', id);
      b.textContent = cardTitle(id);
      b.addEventListener('click', () => bringCardToFront(id));
      nav.appendChild(b);
    });

    updateCardNav(null);
  }

  /* ---------- MMC: control de transporte para Reaper ---------- */
  const MMC_HEAD = [0xF0, 0x7F, 0x7F, 0x06];

  function timecodeBytes(secs) {
    const t = (isFinite(secs) && secs > 0) ? secs : 0;
    const hh = Math.floor(t / 3600) % 24;
    const mm = Math.floor(t / 60) % 60;
    const ss = Math.floor(t) % 60;
    const ff = Math.min(24, Math.round((t - Math.floor(t)) * 25));
    return [hh, mm, ss, ff];
  }

  function handleMidiIn(msg) {
    /* Transporte que llega del DAW: play / stop */
    if (msg.type === 'start' || msg.type === 'continue') {
      if (state.followDaw && !state.seqPlaying) {
        state.countIn = false;            /* Reaper ya marcó el tiempo */
        if (state.sequence.length >= 2) playSequence({ fast: true });
        else playCurrent();
      }
      return;
    }
    if (msg.type === 'stop') {
      if (state.followDaw) {
        if (state.seqPlaying) stopSequence();
        if (state.chordPlaying) stopPlay();
      }
      return;
    }
    if (msg.type === 'locate') return;

    if (!state.midiInListen) return;

    /* Eco: si estamos mandando notas al mismo puerto virtual, las
       escuchamos de vuelta. Se ignoran mientras la app está sonando. */
    if ((msg.type === 'on' || msg.type === 'off') &&
        (state.chordPlaying || state.seqPlaying || state.scalePlaying) &&
        msg.channel === (state.chordChannel || 1)) {
      return;
    }

    const el = $('midiInInfo');
    const notes = state.midiInNotes;

    if (msg.type === 'on') notes[msg.note] = true;
    else if (msg.type === 'off') delete notes[msg.note];
    else return;

    const list = Object.keys(notes).map(Number).sort((a, b) => a - b);
    if (!el) return;

    if (!list.length) {
      el.textContent = t('midi.inIdle');
      el.classList.remove('is-live');
      return;
    }

    const nombres = list.map((m) => T.noteName(T.mod12(m)));
    const candidatos = T.identify(list.map((m) => T.mod12(m)));
    const mejor = candidatos[0];
    el.classList.add('is-live');

    if (mejor) {
      el.textContent = nombres.join(' · ') + '  →  ' +
        T.chordSymbol(mejor.root, mejor.chord) + ' (' + T.noteName(mejor.root) + ' ' + (mejor.chord.name || mejor.chord.label || '') + ')';
    } else {
      el.textContent = nombres.join(' · ');
    }
  }

  function mmcSend(cmd, timecode) {
    if (!state.mmc || !isPro() || !MIDI.enabled) return;
    if (!MIDI.sysex) { flash(t('midi.noSysex')); return; }
    if (MIDI.send) {
      /* Locate: 44 + hr + mn + sc + fr + ff (5 bytes, sin extras) */
      if (cmd === 0x44 && timecode) {
        MIDI.send(MMC_HEAD.concat([0x44], timecode, [0xF7]));
        return;
      }
      /* Play / Stop / Record: solo el comando */
      MIDI.send(MMC_HEAD.concat([cmd], [0xF7]));
    }
  }

  /* ---------- Reaper Web Remote (HTTP) ---------- */
  function remoteBase() {
    return String(state.webRemoteUrl || '').trim().replace(/\/+$/, '');
  }

  function webStatus(text, ok) {
    const el = $('webStatus');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('is-ok', !!ok);
    el.classList.toggle('is-fail', ok === false);
  }

  function remoteSend(path) {
    if (!state.webRemote) return;
    const base = remoteBase();
    if (!base) return;
    try {
      fetch(base + path, { mode: 'no-cors', cache: 'no-store' })
        .then(() => webStatus(t('midi.webOk'), true))
        .catch(() => webStatus(t('midi.webFail'), false));
    } catch (e) {
      webStatus(t('midi.webFail'), false);
    }
  }

  function remotePosition(secs) {
    remoteSend('/_/SET/POS/' + Math.max(0, secs).toFixed(3));
  }

  /* Posición + transporte en un solo pedido.
     1007 = Play, 1013 = Record, 1016 = Stop (acciones de REAPER) */
  function songSeconds() {
    let total = 0;
    state.sequence.forEach((st) => {
      const bpb = st.beatsPerBar || 4;
      const beats = Math.max(0.25, st.bars || 1) * bpb;
      total += (beats * 60) / (st.bpm || A.Settings.bpm);
    });
    return total;
  }

  function remotePlay(secs, rec, startIndex) {
    if (!isFinite(secs) || secs < 0) secs = 0;
    const tope = songSeconds();
    if (tope > 0 && secs > tope) secs = tope;
    const pos = Math.max(0, secs).toFixed(3);

    /* Posición por compás: Reaper la interpreta con SU mapa de compases,
       así un 3/4 no lo descoloca como sí pasa con los segundos. */
    let barsBefore = 0;
    for (let i = 0; i < (startIndex || 0) && i < state.sequence.length; i++) {
      barsBefore += Math.max(1, Math.round(state.sequence[i].bars || 1));
    }
    const compas = (barsBefore + 1) + '.1.00';

    const info = $('tlPos');
    if (info) info.textContent = 'Reaper · compás ' + compas + '  (' + pos + ' s)';

    /* 1013 alterna la grabación: si ya estamos grabando, solo se
       reposiciona el cursor para no apagarla sin querer. */
    if (rec && !state.remoteRec) {
      remoteSend('/_/SET/POS_STR/' + compas + ';1013');
      state.remoteRec = true;
    } else if (rec && state.remoteRec) {
      remoteSend('/_/SET/POS_STR/' + compas);
    } else {
      remoteSend('/_/SET/POS_STR/' + compas + ';1007');
    }
  }

  function remoteStop() {
    remoteSend('/_/1016');
    state.remoteRec = false;
  }

  function mmcPlay(startIndex) {
    const beats = beatsBefore(startIndex || 0);
    const secs = gridSecondsAtBeat(beats);
    mmcSend(0x44, timecodeBytes(secs));

    mmcSend(0x02, timecodeBytes(secs));   /* locate + play */
  }

  /* Manda el control en el momento en que la app arranca a sonar,
     con un pequeño retardo para compensar la latencia del arranque. */
  function mmcSchedule(when, startIndex, origen) {
    if (state.followDaw) return;   /* si seguimos al DAW, no le mandamos órdenes */
    if (!state.mmc || !isPro() || !MIDI.enabled) return;
    const modo = (origen === 'seq') ? state.mmcPlayOn : state.mmcPlayOn;
    if (modo === 'off') return;
    if (modo === 'chord' && origen === 'seq') return;
    if (modo === 'seq' && origen === 'chord') return;

    const recModo = state.mmcRecOn;
    let rec = false;
    if (recModo === 'both') rec = true;
    else if (recModo === 'chord' && origen === 'chord') rec = true;
    else if (recModo === 'seq' && origen === 'seq') rec = true;

    const delay = Math.max(0, (when - A.now()) * 1000 + (state.mmcOffsetMs || 0));
    setTimeout(() => {
      const secs = gridSecondsAtBeat(beatsBefore(startIndex || 0));

      if (state.webRemote) remotePlay(secs, rec, startIndex);

      /* Con Web Remote activo no hace falta el MMC: se duplicarían
         las órdenes de transporte. */
      if (!state.webRemote) {
        if (rec) {
          mmcSend(0x44, timecodeBytes(secs));
        mmcSend(0x06, null);
        } else {
          mmcPlay(startIndex);
        }
      }
    }, delay);
  }

  function mmcStop() {
    if (state.followDaw) return;
    if (state.webRemote) remoteStop();
    else mmcSend(0x01, null);
  }

  function stopEverything() {
    mmcStop();
    clearChordClicks();
    clearRollTimers();
    rollPlaying = false;
    A.stopTrack();
    A.stop();
    stopMetro();
    if (state.seqPlaying) stopSequence();
    if (state.chordPlaying) stopPlay();
    updateCmdInfo();
  }

  function updateCmdInfo() {
    const el = $('cmdInfo');
    if (!el) return;
    const st = (state.activeStep >= 0) ? state.sequence[state.activeStep] : null;
    const partes = [];
    if (st) partes.push(st.symbol || '—');
    if (state.chordLoop) partes.push(t('cmd.loop'));
    if (state.loopA >= 0 && state.loopB >= 0) partes.push('A:' + (state.loopA + 1) + ' B:' + (state.loopB + 1));
    el.textContent = partes.join(' · ');
  }

  function bindCommandBar() {
    if ($('cmdChord')) $('cmdChord').addEventListener('click', () => { playCurrent(); updateCmdInfo(); });
    if ($('cmdSeq')) $('cmdSeq').addEventListener('click', () => { playSequence(); updateCmdInfo(); });
    if ($('cmdStop')) $('cmdStop').addEventListener('click', stopEverything);

    const toggleLoop = () => {
      state.chordLoop = !state.chordLoop;
      if ($('cmdLoop')) {
        $('cmdLoop').classList.toggle('is-active', state.chordLoop);
        $('cmdLoop').setAttribute('aria-pressed', state.chordLoop ? 'true' : 'false');
      }
      const lb = $('chordLoop');
      if (lb) {
        lb.classList.toggle('is-active', state.chordLoop);
        lb.setAttribute('aria-pressed', state.chordLoop ? 'true' : 'false');
      }
      updateCmdInfo();
    };
    if ($('cmdLoop')) $('cmdLoop').addEventListener('click', toggleLoop);

    if ($('cmdA')) $('cmdA').addEventListener('click', () => {
      if (state.activeStep >= 0) { state.loopA = state.activeStep; renderSteps(); updateCmdInfo(); }
    });
    if ($('cmdB')) $('cmdB').addEventListener('click', () => {
      if (state.activeStep >= 0) {
        state.loopB = state.activeStep;
        if (state.loopA < 0 || state.loopA > state.loopB) state.loopA = state.loopB;
        state.abLoop = true;
        renderSteps();
        updateCmdInfo();
      }
    });

    if ($('audioMute')) {
      $('audioMute').addEventListener('click', () => {
        state.audioMuted = !state.audioMuted;
        $('audioMute').classList.toggle('is-active', state.audioMuted);
        $('audioMute').setAttribute('aria-pressed', state.audioMuted ? 'true' : 'false');
      });
    }
    if ($('audioBoost')) {
      $('audioBoost').addEventListener('click', () => {
        state.audioBoost = (state.audioBoost > 1) ? 1 : 10;
        $('audioBoost').classList.toggle('is-active', state.audioBoost > 1);
        $('audioBoost').setAttribute('aria-pressed', state.audioBoost > 1 ? 'true' : 'false');
      });
    }
  }

  function initCardLayout() {
    const workspace = document.querySelector('.workspace');
    if (!workspace) return;
    const cards = Array.from(workspace.querySelectorAll(':scope > .card'));
    cards.forEach(ensureCardTools);


    let data = null;
    try { data = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'); } catch (e) { data = null; }
    if (data && Array.isArray(data.ids)) {
      const idx = (c) => {
        const i = data.ids.indexOf(c.dataset.card);
        return i === -1 ? 999 : i;
      };
      Array.from(workspace.querySelectorAll(':scope > .card'))
        .sort((a, b) => idx(a) - idx(b))
        .forEach((c) => workspace.appendChild(c));
      (data.collapsed || []).forEach((id) => {
        const c = Array.from(workspace.querySelectorAll(':scope > .card')).filter((x) => x.dataset.card === id)[0];
        if (c) {
          c.classList.add('is-collapsed');
          const b = c.querySelector('.card-tool.col');
          if (b) b.textContent = '+';
        }
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Estructura de la canción                                         */
  /* ---------------------------------------------------------------- */
  const SECTION_NAMES = ['intro', 'verse', 'chorus', 'bridge', 'interlude', 'solo', 'outro', 'section'];
  const SECTION_COLORS = {
    intro: '#6aa9ff',
    verse: '#5eead4',
    chorus: '#ffb454',
    bridge: '#b98cff',
    interlude: '#7dd3fc',
    solo: '#ff7ab6',
    outro: '#9aa4b2',
    section: '#8a94a6'
  };

  let structSig = '';

  function sectionParts(sec) {
    const m = /^([a-z]+)(?:-(\d+))?$/.exec(sec || '');
    if (!m || SECTION_NAMES.indexOf(m[1]) === -1) return { base: 'section', num: null };
    return { base: m[1], num: m[2] ? parseInt(m[2], 10) : null };
  }

  function sectionName(sec) {
    const p = sectionParts(sec);
    const base = t('section.' + p.base);
    return p.num ? t('section.copy', { name: base, n: p.num }) : base;
  }

  /* Colores disponibles para las secciones (el usuario elige uno por grupo) */
  const SECTION_PALETTE = [
    { id: 'auto', hex: null, es: 'Auto', en: 'Auto' },
    { id: 'azul', hex: '#5b8def', es: 'Azul', en: 'Blue' },
    { id: 'verde', hex: '#2ec4a6', es: 'Verde', en: 'Green' },
    { id: 'ambar', hex: '#f2a33c', es: 'Ambar', en: 'Amber' },
    { id: 'rosa', hex: '#e2719b', es: 'Rosa', en: 'Pink' },
    { id: 'violeta', hex: '#9d7bf0', es: 'Violeta', en: 'Violet' },
    { id: 'celeste', hex: '#4fc3f7', es: 'Celeste', en: 'Sky' },
    { id: 'gris', hex: '#9aa4b2', es: 'Gris', en: 'Gray' }
  ];

  function sectionColor(sec) {
    const custom = state.sectionColors && state.sectionColors[sec];
    if (custom) return custom;
    return SECTION_COLORS[sectionParts(sec).base] || SECTION_COLORS.section;
  }

  function hexA(hex, alpha) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const bl = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + bl + ',' + alpha + ')';
  }

  /* Deja state.sections sin nombres repetidos ni vacíos.
     Un nombre duplicado hacía que normalizeSequence copiara el grupo entero
     una vez por cada duplicado: el bug de secciones que se multiplicaban. */
  function uniqueSections() {
    const out = [];
    (state.sections || []).forEach((n) => {
      if (typeof n === 'string' && n && out.indexOf(n) === -1) out.push(n);
    });
    state.sections = out;
    return out;
  }

  function syncSections() {
    const seen = [];
    state.sequence.forEach((st) => {
      if (st.section && seen.indexOf(st.section) === -1) seen.push(st.section);
    });
    uniqueSections();
    seen.forEach((n) => {
      if (state.sections.indexOf(n) === -1) state.sections.push(n);
    });
  }

  function normalizeSequence() {
    const by = {};
    const loose = [];
    state.sequence.forEach((st) => {
      if (st.section) (by[st.section] = by[st.section] || []).push(st);
      else loose.push(st);
    });
    const out = [];
    const emitted = {};
    uniqueSections().forEach((n) => {
      if (emitted[n]) return;
      emitted[n] = true;
      (by[n] || []).forEach((st) => out.push(st));
    });
    Object.keys(by).forEach((n) => {
      if (state.sections.indexOf(n) === -1) by[n].forEach((st) => out.push(st));
    });
    loose.forEach((st) => out.push(st));
    state.sequence = out;
  }

  function nextSectionName(base) {
    const b = SECTION_NAMES.indexOf(base) !== -1 ? base : 'section';
    const names = state.sections.slice();
    state.sequence.forEach((st) => { if (st.section) names.push(st.section); });
    let max = 0;
    names.forEach((n) => {
      const p = sectionParts(n);
      if (p.base !== b) return;
      max = Math.max(max, p.num || 1);
    });
    return max === 0 ? b : b + '-' + (max + 1);
  }

  /* ---------- Círculo de quintas ---------- */
  const CIRCLE_ORDER = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];

  function chordNotesOf(root, typeId) {
    const type = T.CHORDS[typeId] || T.CHORDS.maj;
    const base = 48 + T.mod12(root);
    return type.intervals.map((iv) => base + iv).sort((a, b) => a - b);
  }

  function circlePreview(root, typeId) {
    A.ensure();
    const notes = chordNotesOf(root, typeId);
    const at = A.now() + 0.03;
    notes.forEach((m, i) => A.spawn(m, at + i * 0.014, 0.9, 0.8, 'preview'));

    /* Mismo canal que los acordes */
    if (typeof MIDI !== 'undefined' && MIDI.enabled) {
      try { MIDI.sendNotes(notes, 800, state.chordChannel || 1); } catch (e) { /* sin salida */ }
    }
    state.circleSel = { root: T.mod12(root), typeId: typeId };
    const sel = $('circleSel');
    if (sel) {
      const type = T.CHORDS[typeId] || T.CHORDS.maj;
      sel.textContent = T.noteName(T.mod12(root)) + (type.symbol || '');
    }
    const svg = $('circleSvg');
    if (svg) {
      svg.querySelectorAll('.is-sel').forEach((n) => n.classList.remove('is-sel'));
      const g = svg.querySelector('.cq-key[data-root="' + T.mod12(root) + '"][data-type="' + typeId + '"]');
      if (g) g.classList.add('is-sel');
    }

    /* El disminuido de la tonalidad: siempre a mano, sin apiñar el círculo */
    const box = $('circleDim');
    if (box) {
      box.textContent = '';
      let dimRoot = null;
      if (typeId === 'maj') dimRoot = T.mod12(root + 11);
      else if (typeId === 'min') dimRoot = T.mod12(root + 2);
      if (dimRoot != null) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'circle-dim-btn';
        b.textContent = T.enName(dimRoot) + '°';
        b.title = t('circle.dimTitle');
        b.addEventListener('click', () => circlePreview(dimRoot, 'dim'));
        const lab = document.createElement('span');
        lab.className = 'circle-dim-label';
        lab.textContent = t('circle.dim') + ':';
        box.appendChild(lab);
        box.appendChild(b);
      }
    }
  }

  function circleAddChord() {
    const sel = state.circleSel;
    if (!sel) { flash(t('circle.pick')); return; }
    const type = T.CHORDS[sel.typeId] || T.CHORDS.maj;
    const notes = chordNotesOf(sel.root, sel.typeId);
    const sc = selectedScale();

    state.sequence.push({
      notes: notes,
      symbol: T.chordSymbol(sel.root, type),
      name: type.name || type.symbol || '',
      root: T.mod12(sel.root),
      typeId: sel.typeId,
      bars: 1,
      beats: 4,
      beatsPerBar: state.beatsPerBar || 4,
      bpm: null,
      scaleId: sc ? sc.id : null,
      scaleRoot: sc ? state.scaleRoot : null,
      scaleName: sc ? scaleLabel(sc) : null,
      drums: cloneDrums(state.drums),
      section: null,
      bass: Object.assign({}, state.bass),
      scaleAuto: false,
      arpAuto: false,
      arpKey: null,
      seqarp: cloneSeqArp(state.seqArp),
      free: { frets: {}, notes: {} },
      roll: { grid: 4, notes: [] }
    });

    renderSteps();
    renderStructure();
    render();
    flash(t('circle.added', { sym: T.chordSymbol(sel.root, type) }));
  }

  /* Círculo izquierdo: las mismas cajitas, pero con grados */
  function renderCircleKeys() {
    const svg = $('circleKeySvg');
    if (!svg) return;
    svg.textContent = '';
    const NS = 'http://www.w3.org/2000/svg';

    [84, 58].forEach((r) => {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('r', String(r));
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', 'rgba(255,255,255,0.08)');
      c.setAttribute('stroke-width', '1');
      svg.appendChild(c);
    });

    const rings = [
      { r: 84, typeId: 'maj', cls: 'is-maj', w: 34, h: 21, font: 10, dy: 3.4 },
      { r: 58, typeId: 'min', cls: 'is-min', w: 28, h: 18, font: 8.5, dy: 3.1 }
    ];

    CIRCLE_ORDER.forEach((majorRoot, i) => {
      const ang = (-90 + i * 30) * Math.PI / 180;

      rings.forEach((ring) => {
        const root = (ring.typeId === 'maj') ? majorRoot : T.mod12(majorRoot + 9);
        const x = Math.cos(ang) * ring.r;
        const y = Math.sin(ang) * ring.r;

        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', 'cq-key cq-degkey ' + ring.cls);
        g.setAttribute('data-root', String(root));
        g.setAttribute('data-type', ring.typeId);
        g.setAttribute('transform', 'translate(' + x.toFixed(2) + ',' + y.toFixed(2) + ')');

        const rect = document.createElementNS(NS, 'rect');
        rect.setAttribute('x', String(-ring.w / 2));
        rect.setAttribute('y', String(-ring.h / 2));
        rect.setAttribute('width', String(ring.w));
        rect.setAttribute('height', String(ring.h));
        rect.setAttribute('rx', '5');
        g.appendChild(rect);

        const txt = document.createElementNS(NS, 'text');
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('y', String(ring.dy));
        txt.setAttribute('font-size', String(ring.font));
        g.appendChild(txt);

        svg.appendChild(g);
      });
    });

    /* Centro: el vii° de la tonalidad */
    const dim = document.createElementNS(NS, 'g');
    dim.setAttribute('id', 'circleKeyDim');
    dim.setAttribute('class', 'cq-key is-dim');
    dim.setAttribute('data-root', '11');
    dim.setAttribute('data-type', 'dim');

    const drect = document.createElementNS(NS, 'rect');
    drect.setAttribute('x', '-21');
    drect.setAttribute('y', '-13');
    drect.setAttribute('width', '42');
    drect.setAttribute('height', '26');
    drect.setAttribute('rx', '6');
    dim.appendChild(drect);

    const dtxt = document.createElementNS(NS, 'text');
    dtxt.setAttribute('text-anchor', 'middle');
    dtxt.setAttribute('y', '1');
    dtxt.setAttribute('font-size', '9.5');
    dtxt.textContent = 'vii°';
    dim.appendChild(dtxt);

    const dsub = document.createElementNS(NS, 'text');
    dsub.setAttribute('text-anchor', 'middle');
    dsub.setAttribute('y', '10');
    dsub.setAttribute('font-size', '6');
    dsub.setAttribute('class', 'cq-deg-txt');
    dsub.textContent = '';
    dim.appendChild(dsub);

    svg.appendChild(dim);
  }

  function applyCircleKey(root) {
    if (root == null) return;
    const ROOT = T.mod12(root);
    state.circleKey = ROOT;

    /* Grados reales: mayores I, IV, V · menores ii, iii, vi · vii° el disminuido */
    const MAJ_DEG = { 0: 'I', 5: 'IV', 7: 'V' };
    const MIN_DEG = { 2: 'ii', 4: 'iii', 9: 'vi' };

    const left = $('circleKeySvg');
    if (left) {
      left.querySelectorAll('.cq-degkey').forEach((g) => {
        const r = Number(g.getAttribute('data-root'));
        const ty = g.getAttribute('data-type');
        const d = T.mod12(r - ROOT);
        const label = (ty === 'maj') ? (MAJ_DEG[d] || '') : (MIN_DEG[d] || '');
        const txt = g.querySelector('text');
        if (txt) txt.textContent = label;
        g.classList.toggle('is-dia', !!label);
        g.classList.toggle('is-tonic', ty === 'maj' && d === 0);
      });

      const dimRoot = T.mod12(ROOT + 11);
      const dim = left.querySelector('#circleKeyDim');
      if (dim) {
        dim.setAttribute('data-root', String(dimRoot));
        const t1 = dim.querySelector('text');
        const t2 = dim.querySelector('.cq-deg-txt');
        if (t2) t2.textContent = T.enName(dimRoot) + '°';
      }
    }

    /* Derecha: los acordes de esa tonalidad */
    const right = $('circleSvg');
    if (right) {
      const want = { 0: 'maj', 5: 'maj', 7: 'maj', 2: 'min', 4: 'min', 9: 'min', 11: 'dim' };
      right.querySelectorAll('.cq-key').forEach((g) => {
        const r = Number(g.getAttribute('data-root'));
        const ty = g.getAttribute('data-type');
        g.classList.toggle('is-dia', want[T.mod12(r - ROOT)] === ty);
      });

      const dimRoot = T.mod12(ROOT + 11);
      const dimG = right.querySelector('#circleDimKey');
      if (dimG) {
        dimG.setAttribute('data-root', String(dimRoot));
        const txt = dimG.querySelector('text');
        if (txt) txt.textContent = T.enName(dimRoot) + '°';
        const di = CIRCLE_ORDER.indexOf(dimRoot);
        const ang = ((-90 + (di < 0 ? 0 : di) * 30) * Math.PI) / 180;
        dimG.setAttribute('transform', 'translate(' +
          (Math.cos(ang) * 32).toFixed(2) + ',' + (Math.sin(ang) * 32).toFixed(2) + ')');
      }
    }

    const info = $('circleKeyInfo');
    if (info) {
      const nombres = [0, 2, 4, 5, 7, 9, 11].map((d) => {
        const r = T.mod12(ROOT + d);
        const type = T.CHORDS[want2(d)];
        const sym = (type && type.symbol === 'dim') ? '°' : (type ? type.symbol : '');
        return T.enName(r) + sym;
      });
      info.textContent = T.noteName(ROOT) + ' ' + t('circle.major') + ': ' + nombres.join(' · ');
    }

    const sel = $('circleSel');
    if (sel) sel.textContent = t('circle.key') + ': ' + T.noteName(ROOT);
  }

  function want2(d) {
    const map = { 0: 'maj', 2: 'min', 4: 'min', 5: 'maj', 7: 'maj', 9: 'min', 11: 'dim' };
    return map[d] || 'maj';
  }

  function circleKeyOf(root, typeId) {
    if (typeId === 'min') return T.mod12(root + 3);
    if (typeId === 'dim') return T.mod12(root + 1);
    return T.mod12(root);
  }

  function renderCircle() {
    const svg = $('circleSvg');
    if (!svg) return;
    svg.textContent = '';

    const NS = 'http://www.w3.org/2000/svg';

    [84, 58].forEach((r) => {
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('r', String(r));
      c.setAttribute('fill', 'none');
      c.setAttribute('stroke', 'rgba(255,255,255,0.08)');
      c.setAttribute('stroke-width', '1');
      svg.appendChild(c);
    });

    /* Cada acorde es una cajita: el área de click es exactamente lo que se ve */
    const rings = [
      { r: 84, typeId: 'maj', cls: 'is-maj', w: 34, h: 21, font: 10, dy: 3.4 },
      { r: 58, typeId: 'min', cls: 'is-min', w: 28, h: 18, font: 8.5, dy: 3.1 }
    ];

    CIRCLE_ORDER.forEach((majorRoot, i) => {
      const ang = (-90 + i * 30) * Math.PI / 180;

      rings.forEach((ring) => {
        const root = (ring.typeId === 'maj') ? majorRoot : T.mod12(majorRoot + 9);
        const type = T.CHORDS[ring.typeId];
        const x = Math.cos(ang) * ring.r;
        const y = Math.sin(ang) * ring.r;

        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', 'cq-key ' + ring.cls);
        g.setAttribute('data-root', String(root));
        g.setAttribute('data-type', ring.typeId);
        g.setAttribute('transform', 'translate(' + x.toFixed(2) + ',' + y.toFixed(2) + ')');

        const rect = document.createElementNS(NS, 'rect');
        rect.setAttribute('x', String(-ring.w / 2));
        rect.setAttribute('y', String(-ring.h / 2));
        rect.setAttribute('width', String(ring.w));
        rect.setAttribute('height', String(ring.h));
        rect.setAttribute('rx', '5');
        g.appendChild(rect);

        const txt = document.createElementNS(NS, 'text');
        txt.setAttribute('text-anchor', 'middle');
        txt.setAttribute('y', String(ring.dy));
        txt.setAttribute('font-size', String(ring.font));
        txt.textContent = T.enName(root) + ((type && type.symbol === 'dim') ? '°' : (type ? type.symbol : ''));
        g.appendChild(txt);

        svg.appendChild(g);
      });
    });

    /* El vii° de la tonalidad, en el centro del círculo de acordes */
    const dimG = document.createElementNS(NS, 'g');
    dimG.setAttribute('id', 'circleDimKey');
    dimG.setAttribute('class', 'cq-key is-dim is-dia');
    dimG.setAttribute('data-root', '11');
    dimG.setAttribute('data-type', 'dim');
    dimG.setAttribute('transform', 'translate(0,-34)');

    const dimRect = document.createElementNS(NS, 'rect');
    dimRect.setAttribute('x', '-19');
    dimRect.setAttribute('y', '-11');
    dimRect.setAttribute('width', '38');
    dimRect.setAttribute('height', '22');
    dimRect.setAttribute('rx', '6');
    dimG.appendChild(dimRect);

    const dimTxt = document.createElementNS(NS, 'text');
    dimTxt.setAttribute('text-anchor', 'middle');
    dimTxt.setAttribute('y', '0');
    dimTxt.setAttribute('font-size', '9');
    dimTxt.textContent = 'B°';
    dimG.appendChild(dimTxt);

    const dimDeg = document.createElementNS(NS, 'text');
    dimDeg.setAttribute('text-anchor', 'middle');
    dimDeg.setAttribute('y', '9');
    dimDeg.setAttribute('font-size', '5.5');
    dimDeg.setAttribute('class', 'cq-deg-txt');
    dimDeg.textContent = 'vii°';
    dimG.appendChild(dimDeg);

    svg.appendChild(dimG);

    renderCircleKeys();
    if (state.circleKey != null) applyCircleKey(state.circleKey);
  }

  /* Agrega un paso de silencio: sin notas, pero con compás y batería */
  function addRest() {
    const sc = selectedScale();
    state.sequence.push({
      notes: [],
      symbol: '·',
      name: t('seq.restName'),
      root: 0,
      typeId: null,
      bars: 1,
      beats: 4,
      beatsPerBar: state.beatsPerBar || 4,
      bpm: null,
      scaleId: sc ? sc.id : null,
      scaleRoot: sc ? state.scaleRoot : null,
      scaleName: sc ? scaleLabel(sc) : null,
      drums: cloneDrums(state.drums),
      section: null,
      bass: Object.assign({}, state.bass),
      scaleAuto: false,
      arpAuto: false,
      arpKey: null,
      seqarp: cloneSeqArp(state.seqArp),
      free: { frets: {}, notes: {} },
      roll: { grid: 4, notes: [] }
    });
    renderSteps();
    renderStructure();
    render();
    flash(t('seq.restAdded'));
  }

  function renderStructure() {
    const body = $('structBody');
    if (!body) return;
    syncSections();

    const pb = $('structPlay');
    if (pb) {
      pb.classList.toggle('is-active', state.seqPlaying);
      pb.textContent = state.seqPlaying ? '■' : '▶';
    }

    const sig = state.sections.join(',') + '|' +
      JSON.stringify(state.sectionColors || {}) + '|' + (state.focusSection || '') + '|' +
      state.sequence.map((st) => (st.symbol || '') + ':' + (st.section || '')).join('|');
    if (sig === structSig) {
      updateStructActive();
      return;
    }
    structSig = sig;
    body.textContent = '';

    const loose = state.sequence.filter((st) => !st.section || state.sections.indexOf(st.section) === -1);

    if (!state.sections.length && !loose.length) {
      const p = document.createElement('p');
      p.className = 'struct-empty';
      p.textContent = t('struct.empty');
      body.appendChild(p);
      return;
    }

    state.sections.forEach((name) => body.appendChild(sectionGroup(name)));

    if (loose.length) {
      const group = document.createElement('div');
      group.className = 'struct-group';
      group.style.setProperty('--sec', 'rgba(255,255,255,0.12)');
      group.style.setProperty('--sec-bg', 'rgba(255,255,255,0.025)');
      const chips = document.createElement('div');
      chips.className = 'struct-chips';
      loose.forEach((st) => chips.appendChild(structChip(state.sequence.indexOf(st), null)));
      group.appendChild(chips);
      body.appendChild(group);
    }

    updateStructActive();
  }

  function updateStructActive() {
    document.querySelectorAll('.struct-chip').forEach((c) => {
      c.classList.toggle('is-active', Number(c.dataset.i) === state.activeStep);
    });
  }

  function structChip(k, sec) {
    const step = state.sequence[k];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'struct-chip' + (k === state.activeStep ? ' is-active' : '');
    b.dataset.i = String(k);

    if (sec) {
      const c = sectionColor(sec);
      b.style.setProperty('--chip-bg', hexA(c, 0.28));
      b.style.setProperty('--chip-line', hexA(c, 0.62));
      b.style.setProperty('--chip-glow', hexA(c, 0.30));
    }

    const num = document.createElement('span');
    num.className = 'struct-num';
    num.textContent = String(k + 1);

    const sym = document.createElement('span');
    sym.className = 'struct-sym';
    sym.textContent = step.symbol || '—';

    b.appendChild(num);
    b.appendChild(sym);
    b.addEventListener('click', () => {
      if (state.seqPlaying) stopSequence();
      if (state.editingIndex != null) cancelEdit();
      state.focusSection = null;
      loadStep(k, true);
    });
    return b;
  }

  function sectionGroup(name) {
    const color = sectionColor(name);
    const group = document.createElement('div');
    group.className = 'struct-group';
    group.style.setProperty('--sec', color);
    group.style.setProperty('--sec-bg', hexA(color, 0.12));

    group.appendChild(sectionHeader(name));

    /* Tocar el cuerpo del grupo lo enfoca para las sugerencias. */
    group.addEventListener('click', (e) => {
      if (e.target.closest('input, select, button')) return;
      state.focusSection = state.focusSection === name ? null : name;
      structSig = '';
      renderStructure();
      maybeRenderSuggestions();
    });
    if (state.focusSection === name) group.classList.add('is-focus');

    const chips = document.createElement('div');
    chips.className = 'struct-chips';
    const idxs = [];
    state.sequence.forEach((st, i) => { if (st.section === name) idxs.push(i); });

    if (!idxs.length) {
      const p = document.createElement('span');
      p.className = 'struct-empty-chips';
      p.textContent = t('struct.noChords');
      chips.appendChild(p);
    } else {
      idxs.forEach((i) => chips.appendChild(structChip(i, name)));
    }
    group.appendChild(chips);
    return group;
  }

  function sectionHeader(name) {
    const head = document.createElement('div');
    head.className = 'struct-section';

    const dot = document.createElement('span');
    dot.className = 'struct-dot';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'struct-name-input';
    input.value = name;
    input.maxLength = 40;
    input.title = t('struct.rename');
    input.setAttribute('aria-label', t('struct.rename'));
    input.addEventListener('change', () => renameSection(name, input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
      if (e.key === 'Escape') { input.value = name; input.blur(); }
    });

    const colorSel = document.createElement('select');
    colorSel.className = 'struct-color';
    colorSel.title = t('struct.color');
    colorSel.setAttribute('aria-label', t('struct.color'));
    const cur = (state.sectionColors && state.sectionColors[name]) || '';
    SECTION_PALETTE.forEach((c) => {
      const o = document.createElement('option');
      o.value = c.hex || '';
      o.textContent = lang() === 'en' ? c.en : c.es;
      if ((c.hex || '') === cur) o.selected = true;
      colorSel.appendChild(o);
    });
    colorSel.style.borderColor = cur || '';
    colorSel.style.color = cur || '';
    colorSel.addEventListener('change', () => {
      if (!state.sectionColors) state.sectionColors = {};
      if (colorSel.value) state.sectionColors[name] = colorSel.value;
      else delete state.sectionColors[name];
      renderStructure();
    });

    head.appendChild(dot);
    head.appendChild(input);
    head.appendChild(colorSel);
    head.appendChild(structBtn('⧉', t('struct.dup'), () => duplicateSection(name)));
    head.appendChild(structBtn('←', t('struct.stepLeft'), () => moveChordStep(-1)));
    head.appendChild(structBtn('→', t('struct.stepRight'), () => moveChordStep(1)));
    head.appendChild(structBtn('↑', t('struct.sectionUp'), () => moveSection(name, -1)));
    head.appendChild(structBtn('↓', t('struct.sectionDown'), () => moveSection(name, 1)));
    head.appendChild(structBtn('＋', t('struct.addChord'), () => addChordToSection(name)));
    head.appendChild(structBtn('−', t('struct.removeChord'), () => removeChordFromSection(name)));
    head.appendChild(structBtn('×', t('struct.remove'), () => dissolveSection(name)));
    return head;
  }

  function structBtn(text, title, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'struct-tool';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  }

  /* Renombrar cambia SOLO la etiqueta del grupo: sus acordes siguen siendo suyos.
     Si el nombre ya existe en otra sección, no se hace nada (no se fusiona). */
  function renameSection(oldName, raw) {
    const nextName = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!nextName || nextName === oldName) {
      renderStructure();
      return;
    }
    if (state.sections.indexOf(nextName) !== -1) {
      flash(t('struct.nameTaken'));
      renderStructure();
      return;
    }

    state.sections = state.sections.map((n) => (n === oldName ? nextName : n));
    state.sequence.forEach((st) => { if (st.section === oldName) st.section = nextName; });

    if (state.sectionColors && state.sectionColors[oldName]) {
      state.sectionColors[nextName] = state.sectionColors[oldName];
      delete state.sectionColors[oldName];
    }

    uniqueSections();
    normalizeSequence();
    renderSteps();
    renderStructure();
  }

  function duplicateSection(name) {
    const copyName = nextSectionName(sectionParts(name).base);
    const idx = state.sections.indexOf(name);
    if (idx === -1) state.sections.push(copyName);
    else state.sections.splice(idx + 1, 0, copyName);

    state.sequence.forEach((st) => {
      if (st.section !== name) return;
      state.sequence.push(Object.assign({}, st, {
        notes: (st.notes || []).slice(),
        drums: cloneDrums(st.drums),
        seqarp: cloneSeqArp(st.seqarp),
        arpKey: st.arpKey || null,
        free: copyStepFree(st),
        section: copyName
      }));
    });

    normalizeSequence();
    renderSteps();
    renderStructure();
  }

  function moveChordStep(dir) {
    const i = state.activeStep;
    if (i < 0 || !state.sequence[i]) {
      flash(t('struct.selectChord'));
      return;
    }
    const j = i + dir;
    if (j < 0 || j >= state.sequence.length) return;
    if ((state.sequence[i].section || null) !== (state.sequence[j].section || null)) return;
    const tmp = state.sequence[i];
    state.sequence[i] = state.sequence[j];
    state.sequence[j] = tmp;
    state.activeStep = j;
    renderSteps();
    renderStructure();
  }

  function moveSection(name, dir) {
    const idx = state.sections.indexOf(name);
    if (idx === -1) return;
    const j = idx + dir;
    if (j < 0 || j >= state.sections.length) return;
    const arr = state.sections.slice();
    const tmp = arr[idx];
    arr[idx] = arr[j];
    arr[j] = tmp;
    state.sections = arr;
    normalizeSequence();
    renderSteps();
    renderStructure();
  }

  function addChordToSection(name) {
    const info = currentInfo();
    if (!info || !info.notes.length) {
      flash(t('msg.buildChord'));
      return;
    }
    const sc = selectedScale();

    /* Hereda compás, tempo y duración del acorde activo de esa sección,
       o del último acorde de la sección. Antes se perdían. */
    let ref = null;
    if (state.activeStep >= 0 && state.sequence[state.activeStep]
        && state.sequence[state.activeStep].section === name) {
      ref = state.sequence[state.activeStep];
    } else {
      state.sequence.forEach((st) => { if (st.section === name) ref = st; });
    }

    const nuevo = {
      notes: info.notes.slice(),
      symbol: info.symbol || info.pcs.map(localNote).join(' '),
      name: info.name,
      root: info.root,
      typeId: state.explicitType,
      bars: ref ? (ref.bars || 1) : 1,
      bpm: ref ? (ref.bpm || null) : null,
      beatsPerBar: ref ? (ref.beatsPerBar || 4) : (state.beatsPerBar || 4),
      beats: 4,
      scaleId: sc ? sc.id : null,
      scaleRoot: sc ? state.scaleRoot : null,
      scaleName: sc ? scaleLabel(sc) : null,
      drums: cloneDrums(state.drums),
      section: name,
      bass: Object.assign({}, state.bass),
      scaleAuto: state.scaleAutoplay,
      arpAuto: state.arpAuto,
      arpKey: state.arp ? state.arp.key : null,
      seqarp: cloneSeqArp(state.seqArp)
    };
    state.sequence.push(nuevo);
    if (state.sections.indexOf(name) === -1) state.sections.push(name);
    normalizeSequence();
    state.activeStep = state.sequence.indexOf(nuevo);
    renderSteps();
    renderStructure();
    flash(t('struct.added', { sym: info.symbol || '' }));
  }

  function removeChordFromSection(name) {
    let idx = -1;
    if (state.activeStep >= 0 &&
        state.sequence[state.activeStep] &&
        state.sequence[state.activeStep].section === name) {
      idx = state.activeStep;
    }
    if (idx === -1) {
      for (let i = state.sequence.length - 1; i >= 0; i--) {
        if (state.sequence[i].section === name) { idx = i; break; }
      }
    }
    if (idx === -1) {
      flash(t('struct.noChords'));
      return;
    }
    state.sequence.splice(idx, 1);
    if (state.activeStep === idx) state.activeStep = -1;
    else if (state.activeStep > idx) state.activeStep -= 1;
    renderSteps();
    renderStructure();
    flash(t('struct.removedChord'));
  }

  function dissolveSection(name) {
    state.sections = state.sections.filter((n) => n !== name);
    state.sequence.forEach((st) => { if (st.section === name) st.section = null; });
    renderSteps();
    renderStructure();
  }

  /* ---------------------------------------------------------------- */
  /* Pegar acordes en texto (cancioneros)                             */
  /* ---------------------------------------------------------------- */
  const CHORD_ALIASES = {
    '': 'maj', 'maj': 'maj', 'M': 'maj', 'may': 'maj',
    'm': 'min', 'min': 'min', '-': 'min',
    '°': 'dim', 'o': 'dim', 'dim': 'dim',
    'ø': 'm7b5', 'm7b5': 'm7b5',
    '+': 'aug', 'aug': 'aug',
    '7': 'dom7', 'maj7': 'maj7', 'M7': 'maj7', 'm7': 'm7',
    '6': 'six', 'm6': 'm6', '9': '9', 'm9': 'm9',
    'sus': 'sus4', 'sus4': 'sus4', 'sus2': 'sus2',
    'add9': 'add9', 'maj9': 'maj9', '11': '11', '13': '13',
    'dim7': 'dim7', '7sus4': '7sus4'
  };

  function letterPc(ch) {
    const map = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    return map[String(ch).toUpperCase()];
  }

  /* Lee una raíz tipo C, C#, Db, C♯, D♭. Devuelve { pc, rest } o null. */
  function parseRootPc(str) {
    const m = String(str).match(/^([A-Ga-g])\s*([#b\u266F\u266D]?)\s*(.*)$/);
    if (!m) return null;
    let pc = letterPc(m[1]);
    if (pc == null) return null;
    if (m[2] === '#' || m[2] === '\u266F') pc += 1;
    if (m[2] === 'b' || m[2] === '\u266D') pc -= 1;
    return { pc: T.mod12(pc), rest: m[3] || '' };
  }

  function findChordType(suffix) {
    const raw = String(suffix || '').replace(/\s+/g, '');
    const key = raw.replace(/\u266F/g, '#').replace(/\u266D/g, 'b');
    if (Object.prototype.hasOwnProperty.call(CHORD_ALIASES, key)) {
      const id = CHORD_ALIASES[key];
      const found = T.CHORD_TYPES.filter((c) => c.id === id)[0];
      if (found) return found;
    }
    const lower = key.toLowerCase();
    for (let i = 0; i < T.CHORD_TYPES.length; i++) {
      const c = T.CHORD_TYPES[i];
      if (c.symbol && c.symbol.toLowerCase() === lower) return c;
    }
    for (let i = 0; i < T.CHORD_TYPES.length; i++) {
      const c = T.CHORD_TYPES[i];
      if (c.symbol && lower.indexOf(c.symbol.toLowerCase()) === 0 && c.symbol) return c;
    }
    return T.CHORDS.maj;
  }

  /* Convierte "A7 x2" en un paso de la secuencia. */
  function parseChordToken(raw) {
    let tok = String(raw || '').trim().replace(/[|;]+/g, ' ').trim();
    if (!tok) return null;

    let bars = 1;
    const times = tok.match(/^(.*?)\s*[xX×]\s*(\d+(?:[.,]\d+)?)\s*$/);
    if (times) {
      tok = times[1].trim();
      bars = Math.max(0.25, parseFloat(times[2].replace(',', '.')) || 1);
    }
    if (!tok) return null;

    let bassPc = null;
    const parts = tok.split('/');
    if (parts.length === 2) {
      const b = parseRootPc(parts[1].trim());
      if (b) { bassPc = b.pc; tok = parts[0].trim(); }
    }

    const root = parseRootPc(tok);
    if (!root) return null;

    const type = findChordType(root.rest);
    const baseNote = 48 + root.pc;
    const notes = type.intervals.map((iv) => baseNote + iv);
    if (bassPc != null && bassPc !== root.pc) notes.unshift(36 + bassPc);

    const symbol = T.chordSymbol(root.pc, type) + (bassPc != null && bassPc !== root.pc ? '/' + T.noteName(bassPc) : '');

    return {
      notes: Array.from(new Set(notes)).sort((a, b) => a - b),
      symbol: symbol,
      name: T.esName(root.pc) + ' ' + type.es,
      root: root.pc,
      typeId: type.id,
      bars: bars,
      beats: 4,
      beatsPerBar: state.beatsPerBar || 4,
      drums: cloneDrums(state.drums),
      bass: Object.assign({}, state.bass),
      section: null
    };
  }

  /* Directivas con estado modal, como el G-code:
     - 3/4, 4/4, 2/4      -> compás que persiste
     - 120, T120, 120bpm  -> tempo que persiste
     - [Intro], [Coro]    -> sección que persiste
     Un acorde puede llevar xN al final (duración en compases). */
  function parseDirective(tok, st) {
    const t = String(tok || '').trim();
    if (!t) return true;

    let m = t.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n === 2 || n === 3 || n === 4) { st.beatsPerBar = n; return true; }
      return false;
    }

    m = t.match(/^(?:T|BPM|@)?\s*=?\s*(\d{2,3})\s*(?:BPM)?$/i);
    if (m) {
      const bpm = parseInt(m[1], 10);
      if (bpm >= 40 && bpm <= 300) { st.bpm = bpm; return true; }
      return false;
    }

    m = t.match(/^\[([^\]]{1,40})\]$/);
    if (m) {
      const name = m[1].trim();
      if (name) { st.section = name; return true; }
      return false;
    }

    return false;
  }

  /* mode: 'replace' (todo), 'append' (al final) o 'chords' (solo acordes,
     conservando estructura, batería, secciones, escalas y notas libres). */
  function importChordText(text, mode) {
    if (typeof mode === 'boolean') mode = mode ? 'append' : 'replace';
    if (!isPro()) { openModal(); return; }
    const tokens = String(text || '')
      .split(/[,\n;]+/)
      .map((x) => x.trim())
      .filter(Boolean);

    const steps = [];
    const bad = [];
    const st = {
      bpm: null,
      beatsPerBar: state.beatsPerBar || 4,
      section: null
    };
    let firstBpm = null;

    tokens.forEach((tok) => {
      if (parseDirective(tok, st)) {
        if (st.bpm && firstBpm == null && !steps.length) firstBpm = st.bpm;
        return;
      }
      const parsed = parseChordToken(tok);
      if (!parsed) { bad.push(tok); return; }
      parsed.beatsPerBar = st.beatsPerBar;
      if (st.bpm) parsed.bpm = st.bpm;
      if (st.section) parsed.section = st.section;
      steps.push(parsed);
    });

    /* El tempo inicial del texto pasa a ser el global, para el metrónomo. */
    if (firstBpm) setBpm(firstBpm);

    const newSections = [];
    steps.forEach((x) => {
      if (x.section && newSections.indexOf(x.section) === -1) newSections.push(x.section);
    });

    if (!steps.length) {
      flash(t('paste.none'));
      return;
    }

    if (mode === 'chords' && state.sequence.length) {
      /* Reemplazo posicional: cada acorde nuevo ocupa el lugar del viejo,
         pero conserva TODO lo demás del paso (compás, tempo, batería,
         sección, escala, notas libres, bajo). */
      const n = Math.min(steps.length, state.sequence.length);
      for (let i = 0; i < n; i++) {
        const src = steps[i];
        const dst = state.sequence[i];
        dst.notes = src.notes.slice();
        dst.symbol = src.symbol;
        dst.name = src.name;
        dst.root = src.root;
        dst.typeId = src.typeId;
      }
      /* Si pegaron más acordes que los que había, se agregan al final. */
      for (let i = n; i < steps.length; i++) state.sequence.push(steps[i]);
      flash(t('paste.chordsDone', { n: n }));
      renderSteps();
      renderStructure();
      render();
      return;
    }

    if (mode !== 'append') state.sequence = [];
    steps.forEach((x) => state.sequence.push(x));
    newSections.forEach((name) => {
      if (state.sections.indexOf(name) === -1) state.sections.push(name);
    });
    normalizeSequence();
    renderSteps();
    renderStructure();
    render();

    flash(t('paste.done', { n: steps.length, bad: bad.length }) +
      (newSections.length ? ' · ' + newSections.length + ' secciones' : ''));
    if (bad.length) console.warn('No se pudieron leer: ' + bad.join(', '));
  }

  /* ---------------------------------------------------------------- */
  /* Captura por golpe                                               */
  /* ---------------------------------------------------------------- */
  let capTimer = null;
  let capBeat = 0;
  let capT0 = 0;

  /* Devuelve la lista de acordes del texto pegado, sin tocar la secuencia. */
  function parseChordList(text) {
    const tokens = String(text || '')
      .split(/[,\n;]+/)
      .map((x) => x.trim())
      .filter(Boolean);

    const st = { bpm: null, beatsPerBar: state.beatsPerBar || 4, section: null };
    const out = [];
    tokens.forEach((tok) => {
      if (parseDirective(tok, st)) return;
      const parsed = parseChordToken(tok);
      if (!parsed) return;
      parsed.beatsPerBar = st.beatsPerBar;
      if (st.bpm) parsed.bpm = st.bpm;
      if (st.section) parsed.section = st.section;
      out.push(parsed);
    });
    return out;
  }

  function captureClicks() {
    if (!state.capture || !state.capture.active) return;
    const beat = 60 / state.capture.bpm;
    const horizon = A.now() + 0.35;
    let guard = 0;
    while (capT0 + capBeat * beat < horizon && guard++ < 64) {
      clickBoth(capT0 + capBeat * beat);
      capBeat++;
    }
  }

  function updateCaptureUI() {
    const st = $('capStatus');
    const startBtn = $('capStart');
    const stopBtn = $('capStop');
    const cap = state.capture;

    if (startBtn) startBtn.disabled = !!(cap && cap.active);
    if (stopBtn) stopBtn.disabled = !(cap && cap.active);

    if (!st) return;
    if (!cap || !cap.active) {
      st.textContent = '';
      return;
    }
    const n = cap.taps.length;
    const total = cap.chords.length;
    const next = cap.chords[Math.min(n, total - 1)];
    st.textContent = t('cap.status', {
      n: n,
      total: total,
      sym: next ? (next.symbol || '—') : '—'
    });
  }

  function startCapture() {
    const chords = parseChordList($('chordPaste') ? $('chordPaste').value : '');
    if (!chords.length) {
      flash(t('cap.needChords'));
      return;
    }

    A.ensure();
    const bpm = Math.max(40, Math.min(300, Number($('capBpm').value) || Math.round(A.Settings.bpm) || 96));
    const bpb = Number($('capMeter').value) || 4;
    const res = Number($('capRes').value) || 1;

    if (capTimer) { clearInterval(capTimer); capTimer = null; }

    state.capture = {
      active: true,
      chords: chords,
      taps: [],
      bpm: bpm,
      beatsPerBar: bpb,
      res: res
    };

    const beat = 60 / bpm;
    const start = A.now() + 0.3;
    for (let k = 0; k < 4; k++) clickBoth(start + k * beat);
    capT0 = start + 4 * beat;
    capBeat = 0;

    state.capture.t0 = capT0;
    capTimer = setInterval(captureClicks, 40);
    captureClicks();
    updateCaptureUI();
    flash(t('cap.started', { bpm: bpm }));
  }

  function onCaptureTap() {
    const cap = state.capture;
    if (!cap || !cap.active) return;
    const t = A.now();
    if (t < capT0 - 0.08) return;
    if (cap.taps.length >= cap.chords.length) return;

    cap.taps.push(t);
    updateCaptureUI();
  }

  function stopCapture() {
    const cap = state.capture;
    if (!cap || !cap.active) return;

    if (capTimer) { clearInterval(capTimer); capTimer = null; }
    cap.active = false;

    const beat = 60 / cap.bpm;
    const stepBeats = cap.beatsPerBar;
    const t0 = (cap.t0 != null) ? cap.t0 : capT0;

    const pos = cap.taps.map((t) => {
      const raw = (t - t0) / beat;
      return Math.max(0, Math.round(raw * cap.res) / cap.res);
    });

    const steps = [];
    const n = cap.taps.length;

    for (let i = 0; i < n; i++) {
      const chord = cap.chords[i];
      const from = pos[i];
      const to = (i + 1 < n) ? pos[i + 1] : (from + stepBeats);
      const durBeats = Math.max(0.5, to - from);
      let bars = durBeats / stepBeats;
      bars = Math.round(bars * 4) / 4;
      if (bars < 0.25) bars = 0.25;
      if (bars > 8) bars = 8;

      steps.push(Object.assign({}, chord, {
        bars: bars,
        beatsPerBar: cap.beatsPerBar,
        bpm: (cap.bpm !== Math.round(A.Settings.bpm)) ? cap.bpm : null
      }));
    }

    for (let i = n; i < cap.chords.length; i++) {
      steps.push(Object.assign({}, cap.chords[i], {
        bars: 1,
        beatsPerBar: cap.beatsPerBar,
        bpm: (cap.bpm !== Math.round(A.Settings.bpm)) ? cap.bpm : null
      }));
    }

    state.capture = { active: false, chords: [], taps: [] };

    if (steps.length) {
      steps.forEach((x) => state.sequence.push(x));
      renderSteps();
      renderStructure();
      render();
      flash(t('cap.done', { n: steps.length }));
    }

    updateCaptureUI();
  }

  function addSection() {
    const base = $('structNewName') ? $('structNewName').value : 'section';
    const name = nextSectionName(base);
    if (state.sections.indexOf(name) === -1) state.sections.push(name);
    renderSteps();
    renderStructure();
    flash(t('struct.addedSection', { name: sectionName(name) }));
  }

  /* ---------------------------------------------------------------- */
  /* Arpegios                                                          */
  /* ---------------------------------------------------------------- */
  function arpSymbol(pcs, rootPc) {
    const cands = T.identify(pcs);
    const pick = cands.filter((c) => c.root === T.mod12(rootPc))[0] || cands[0];
    if (!pick) return pcs.map((p) => nameOf(p)).join(' ');
    return T.chordSymbol(pick.root, pick.chord);
  }

  function makeArp(label, root, pcs) {
    const set = Array.from(new Set(pcs.map((p) => T.mod12(p)))).sort((a, b) => a - b);
    return {
      key: T.mod12(root) + '|' + set.join(','),
      label: label,
      root: T.mod12(root),
      pcs: set,
      symbol: arpSymbol(set, root)
    };
  }

  function arpProposals() {
    const info = state.info;
    const out = [];
    if (!info || !info.chord || !info.pcs.length) return out;
    const root = info.root;
    const ivs = info.chord.intervals;

    out.push(Object.assign(
      makeArp(t('arp.chordTriad'), root, ivs.slice(0, 3).map((iv) => root + iv)),
      { group: 'chord' }
    ));
    if (ivs.length > 3) {
      out.push(Object.assign(
        makeArp(t('arp.chordSeventh'), root, ivs.map((iv) => root + iv)),
        { group: 'chord' }
      ));
    }

    const scales = T.scalesForNotes(info.pcs)
      .filter((x) => x.scale.intervals.length >= 7 && T.mod12(x.root) !== T.mod12(root))
      .map((x) => {
        const n = x.scale.intervals.length;
        const r = T.mod12(x.root);
        const triad = [0, 2, 4].map((k) => r + x.scale.intervals[k % n]);
        const overlap = triad
          .map((pc) => T.mod12(pc))
          .filter((pc) => info.pcs.indexOf(pc) !== -1).length;
        return { item: x, root: r, triad: triad, overlap: overlap };
      })
      .sort((a, b) => b.overlap - a.overlap ||
        a.item.extra - b.item.extra ||
        b.item.scale.rank - a.item.scale.rank)
      .slice(0, 2);

    scales.forEach((entry) => {
      out.push(Object.assign(makeArp(
        t('arp.fromScale', { name: localNote(entry.root) + ' ' + scaleLabel(entry.item.scale) }),
        entry.root,
        entry.triad
      ), { group: 'scale' }));
    });

    return out;
  }

  let arpSig = '';

  function maybeRenderArp() {
    const sig = [
      pcsOf().join('.'),
      state.info ? state.info.root : '',
      state.arp ? state.arp.key : '',
      state.arpKeyPending || '',
      lang()
    ].join('~');
    if (sig === arpSig) return;
    arpSig = sig;
    renderArp();
  }

  function renderArp() {
    const body = $('arpBody');
    if (!body) return;
    const props = arpProposals();

    if (state.arpKeyPending) {
      const found = props.filter((x) => x.key === state.arpKeyPending)[0];
      if (found) state.arp = found;
      state.arpKeyPending = null;
    }
    if (state.arp && !props.some((x) => x.key === state.arp.key)) state.arp = null;
    if (!state.arp && props.length) state.arp = props[0];

    body.textContent = '';

    if (!props.length) {
      const p = document.createElement('p');
      p.className = 'arp-empty';
      p.textContent = t('arp.empty');
      body.appendChild(p);
      updateArpBtn();
      return;
    }

    const rows = [
      { label: t('arp.row.chord'), items: props.filter((x) => x.group === 'chord') },
      { label: t('arp.row.scale'), items: props.filter((x) => x.group === 'scale') }
    ];

    rows.forEach((row) => {
      if (!row.items.length) return;
      const line = document.createElement('div');
      line.className = 'arp-row';

      const lab = document.createElement('span');
      lab.className = 'arp-label';
      lab.textContent = row.label;
      line.appendChild(lab);

      const chips = document.createElement('span');
      chips.className = 'arp-chips';
      row.items.forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'arp-chip' + (state.arp && state.arp.key === item.key ? ' is-active' : '');
        const sym = document.createElement('span');
        sym.className = 'arp-sym';
        sym.textContent = item.symbol;
        const hint = document.createElement('span');
        hint.className = 'arp-hint';
        hint.textContent = item.label;
        b.appendChild(sym);
        b.appendChild(hint);
        b.addEventListener('click', () => {
          if (state.arp && state.arp.key === item.key) {
            state.arp = null;
          } else {
            state.arp = item;
            state.searchMode = 'arpeggios';
            syncSearchButtons();
          }
          renderGuitar();
          renderArp();
        });
        chips.appendChild(b);
      });
      line.appendChild(chips);
      body.appendChild(line);
    });

    renderTriads();
    updateArpBtn();
  }

  const TRIADS = [
    { id: 'maj', i18n: 'triad.maj' },
    { id: 'min', i18n: 'triad.min' },
    { id: 'aug', i18n: 'triad.aug' },
    { id: 'dim', i18n: 'triad.dim' }
  ];

  function triadPcs(root, type) {
    const ivs = type === 'maj' ? [0, 4, 7]
      : type === 'min' ? [0, 3, 7]
        : type === 'aug' ? [0, 4, 8] : [0, 3, 6];
    return ivs.map((iv) => T.mod12(root + iv));
  }

  function renderTriads() {
    const wrap = $('arpTriads');
    if (!wrap) return;
    wrap.textContent = '';
    const info = state.info;
    if (!info || !info.chord) return;

    TRIADS.forEach((tri) => {
      const active = state.triad && state.triad.type === tri.id && state.triad.root === T.mod12(info.root);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'arp-chip triad-chip' + (active ? ' is-active' : '');

      const sym = document.createElement('span');
      sym.className = 'arp-sym triad-sym';
      sym.textContent = T.chordSymbol(T.mod12(info.root), T.CHORDS[tri.id]);

      const hint = document.createElement('span');
      hint.className = 'arp-hint';
      hint.textContent = t(tri.i18n);

      b.appendChild(sym);
      b.appendChild(hint);
      b.addEventListener('click', () => {
        if (active) {
          state.triad = null;
        } else {
          state.triad = { root: T.mod12(info.root), type: tri.id };
          state.searchMode = 'arpeggios';
          syncSearchButtons();
        }
        renderGuitar();
        renderArp();
        updateTriadBtn();
      });
      wrap.appendChild(b);
    });
  }

  function triadSequence() {
    if (!state.triad) return null;
    const rootMidi = 48 + state.triad.root + (state.triadOctave || 0) * 12;
    const ivs = triadPcs(state.triad.root, state.triad.type)
      .map((pc) => T.mod12(pc - state.triad.root)).sort((a, b) => a - b);
    const up = [];
    for (let o = 0; o <= 12; o += 12) ivs.forEach((iv) => up.push(rootMidi + iv + o));
    up.push(rootMidi + 24);
    return up.concat(up.slice(0, -1).reverse());
  }

  function updateTriadBtn() {
    const pb = $('triadPlay');
    if (pb) {
      pb.classList.toggle('is-active', state.triadPlaying);
      pb.textContent = state.triadPlaying ? '■' : '▶';
    }
    const sp = $('triadSpeed');
    if (sp) sp.textContent = '×' + (state.triadSpeed || 1);
    const au = $('triadAuto');
    if (au) {
      au.classList.toggle('is-active', state.triadAuto);
      au.setAttribute('aria-pressed', state.triadAuto ? 'true' : 'false');
    }
    const lp = $('triadLoop');
    if (lp) {
      lp.classList.toggle('is-active', state.triadLoop);
      lp.setAttribute('aria-pressed', state.triadLoop ? 'true' : 'false');
    }
    const dn = $('triadOctDown');
    const upBtn = $('triadOctUp');
    if (dn) dn.classList.toggle('is-active', (state.triadOctave || 0) < 0);
    if (upBtn) upBtn.classList.toggle('is-active', (state.triadOctave || 0) > 0);
  }

  function stopTriad() {
    A.stopLayer('triad');
    state.triadPlaying = false;
    updateTriadBtn();
  }

  function startTriadAt(startTime, totalDur) {
    const seq = triadSequence();
    if (!seq) return false;
    const stepMs = (60000 / A.Settings.bpm) / 2 / (state.triadSpeed || 1);
    const wave = $('triadWave') ? $('triadWave').value : 'sine';
    const gain = $('triadVol') ? parseFloat($('triadVol').value) : 0.65;

    A.setLayerOptions('triad', { waveform: wave, gain: gain });
    A.ensure();
    A.melody(seq, {
      stepMs: stepMs,
      repeat: totalDur ? true : state.triadLoop,
      startTime: startTime,
      totalDur: totalDur || null,
      layer: 'triad'
    });
    state.triadPlaying = true;
    updateTriadBtn();

    if (isPro() && MIDI.enabled) {
      let midiSeq = seq;
      if (totalDur) {
        const reps = Math.max(1, Math.ceil(totalDur / ((seq.length * stepMs) / 1000)));
        if (reps > 1) {
          midiSeq = [];
          for (let r = 0; r < reps; r++) midiSeq = midiSeq.concat(seq);
        }
      }
      midiLater(startTime, () => MIDI.sendSequence(midiSeq, stepMs, stepMs * 0.9, state.scaleChannel));
    }
    return true;
  }

  function playTriad() {
    if (state.triadPlaying) { stopTriad(); return; }
    if (!state.triad) { flash(t('triad.pick')); return; }
    startTriadAt(A.now() + 0.05);
  }

  function arpeggioPositions() {
    const pcs = new Set(state.arp ? state.arp.pcs : []);
    if (!pcs.size) return [];
    const out = [];
    state.guitarTuning.forEach((open) => {
      for (let f = 0; f <= 12; f++) {
        if (pcs.has(T.mod12(open + f))) out.push(open + f);
      }
    });
    return out;
  }

  function updateArpBtn() {
    const pb = $('arpPlay');
    if (pb) {
      pb.classList.toggle('is-active', state.arpPlaying);
      pb.textContent = state.arpPlaying ? '■' : '▶';
    }
    const sp = $('arpSpeed');
    if (sp) sp.textContent = '×' + (state.arpSpeed || 1);
    const lp = $('arpLoop');
    if (lp) {
      lp.classList.toggle('is-active', state.arpLoop);
      lp.setAttribute('aria-pressed', state.arpLoop ? 'true' : 'false');
    }
    const au = $('arpAuto');
    if (au) {
      au.classList.toggle('is-active', state.arpAuto);
      au.setAttribute('aria-pressed', state.arpAuto ? 'true' : 'false');
    }
    const dn = $('arpOctDown');
    const up = $('arpOctUp');
    if (dn) dn.classList.toggle('is-active', (state.arpOctave || 0) < 0);
    if (up) up.classList.toggle('is-active', (state.arpOctave || 0) > 0);
  }

  function stopArp() {
    A.stopLayer('arp');
    state.arpPlaying = false;
    updateArpBtn();
    if (isPro() && MIDI.enabled && !state.scalePlaying) MIDI.stopChannel(state.scaleChannel);
  }

  function arpSequence() {
    if (!state.arp) return null;
    const rootMidi = 48 + state.arp.root + (state.arpOctave || 0) * 12;
    const ivs = state.arp.pcs.map((pc) => T.mod12(pc - state.arp.root)).sort((a, b) => a - b);
    const up = [];
    for (let o = 0; o <= 12; o += 12) {
      ivs.forEach((iv) => up.push(rootMidi + iv + o));
    }
    up.push(rootMidi + 24);
    return up.concat(up.slice(0, -1).reverse());
  }

  function startArpAt(startTime, totalDur) {
    const seq = arpSequence();
    if (!seq) return false;
    const stepMs = (60000 / A.Settings.bpm) / 2 / (state.arpSpeed || 1);
    const wave = $('arpWave') ? $('arpWave').value : 'sine';
    const gain = $('arpVol') ? parseFloat($('arpVol').value) : 0.65;

    A.setLayerOptions('arp', { waveform: wave, gain: gain });
    A.ensure();
    A.melody(seq, {
      stepMs: stepMs,
      repeat: totalDur ? true : state.arpLoop,
      startTime: startTime,
      totalDur: totalDur || null,
      layer: 'arp'
    });
    state.arpPlaying = true;
    updateArpBtn();

    if (isPro() && MIDI.enabled) {
      let midiSeq = seq;
      if (totalDur) {
        const reps = Math.max(1, Math.ceil(totalDur / ((seq.length * stepMs) / 1000)));
        if (reps > 1) {
          midiSeq = [];
          for (let r = 0; r < reps; r++) midiSeq = midiSeq.concat(seq);
        }
      }
      midiLater(startTime, () => MIDI.sendSequence(midiSeq, stepMs, stepMs * 0.9, state.scaleChannel));
    }
    return true;
  }

  function playArp() {
    if (state.arpPlaying) { stopArp(); return; }
    if (!state.arp) return;
    startArpAt(A.now() + 0.05);
  }

  /* ---------------------------------------------------------------- */
  /* Arpegiador (piano roll)                                           */
  /* ---------------------------------------------------------------- */
  const SEQARP_BASE = 36;

  function seqArpKey(sem, col) { return sem + ':' + col; }

  function cloneSeqArp(d) {
    const src = d || {};
    return {
      cols: src.cols === 32 ? 32 : 16,
      speed: [1, 2, 4].indexOf(src.speed) !== -1 ? src.speed : 1,
      volume: typeof src.volume === 'number' ? src.volume : 0.8,
      auto: !!src.auto,
      cells: Object.assign({}, src.cells || {})
    };
  }

  function renderSeqArp() {
    const piano = $('seqarpPiano');
    const grid = $('seqarpGrid');
    if (!piano || !grid) return;

    const cols = state.seqArp.cols;
    const pcs = state.scalePcs || new Set();
    const blackPcs = [1, 3, 6, 8, 10];

    Object.keys(state.seqArp.cells).forEach((k) => {
      const sem = parseInt(k.split(':')[0], 10);
      if (!pcs.has(T.mod12(SEQARP_BASE + sem))) delete state.seqArp.cells[k];
    });

    piano.textContent = '';
    grid.textContent = '';
    grid.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';

    for (let d = 0; d < 12; d++) {
      const sem = 11 - d;
      const pc = T.mod12(SEQARP_BASE + sem);
      const off = !pcs.has(pc);

      const key = document.createElement('div');
      key.className = 'seqarp-key' + (blackPcs.indexOf(pc) !== -1 ? ' is-black' : '');
      key.textContent = T.enName(pc);
      piano.appendChild(key);

      for (let c = 0; c < cols; c++) {
        const b = document.createElement('button');
        b.type = 'button';
        const oct = state.seqArp.cells[seqArpKey(sem, c)] || 0;
        b.className = 'seqarp-cell' + (off ? ' is-off' : '') + (oct ? ' oct-' + oct : '');
        b.dataset.sem = String(sem);
        b.dataset.col = String(c);
        b.textContent = oct ? String(oct) : '';
        b.addEventListener('click', () => cycleSeqArpCell(sem, c, b));
        grid.appendChild(b);
      }
    }
    updateSeqArpBtn();
  }

  function cycleSeqArpCell(sem, col, btn) {
    const pc = T.mod12(SEQARP_BASE + sem);
    if (!(state.scalePcs && state.scalePcs.has(pc))) return;
    const k = seqArpKey(sem, col);
    const cur = state.seqArp.cells[k] || 0;
    const next = cur === 0 ? 1 : (cur >= 4 ? 0 : cur + 1);
    if (next) state.seqArp.cells[k] = next;
    else delete state.seqArp.cells[k];
    btn.className = 'seqarp-cell' + (next ? ' oct-' + next : '');
    btn.textContent = next ? String(next) : '';
  }

  let seqArpSig = '';

  function maybeRenderSeqArp() {
    const sig = [
      state.seqArp.cols,
      state.seqArp.speed,
      Array.from(state.scalePcs || []).sort((a, b) => a - b).join('.'),
      Object.keys(state.seqArp.cells).sort().map((k) => k + '=' + state.seqArp.cells[k]).join(',')
    ].join('~');
    if (sig === seqArpSig) return;
    seqArpSig = sig;
    renderSeqArp();
  }

  function seqArpSteps() {
    const cols = state.seqArp.cols;
    const out = [];
    for (let c = 0; c < cols; c++) {
      const notes = [];
      for (let sem = 0; sem < 12; sem++) {
        const oct = state.seqArp.cells[seqArpKey(sem, c)] || 0;
        if (oct) notes.push(SEQARP_BASE + sem + (oct - 1) * 12);
      }
      out.push(notes);
    }
    return out;
  }

  function updateSeqArpBtn() {
    const pb = $('seqarpPlay');
    if (pb) {
      pb.classList.toggle('is-active', state.seqArpPlaying);
      pb.textContent = state.seqArpPlaying ? '■' : '▶';
    }
    const sp = $('seqarpSpeed');
    if (sp) sp.textContent = '×' + (state.seqArp.speed || 1);
    const au = $('seqarpAuto');
    if (au) {
      au.classList.toggle('is-active', !!state.seqArp.auto);
      au.setAttribute('aria-pressed', state.seqArp.auto ? 'true' : 'false');
    }
    const vol = $('seqarpVol');
    if (vol && parseFloat(vol.value) !== state.seqArp.volume) {
      vol.value = String(state.seqArp.volume);
    }
    const cols = $('seqarpCols');
    if (cols && parseInt(cols.value, 10) !== state.seqArp.cols) {
      cols.value = String(state.seqArp.cols);
    }
  }

  function stopSeqArp() {
    A.stopSteps();
    state.seqArpPlaying = false;
    updateSeqArpBtn();
  }

  function startSeqArpAt(startTime, totalDur) {
    const steps = seqArpSteps();
    if (!steps.some((x) => x.length)) return false;
    const stepMs = ((60000 / A.Settings.bpm) / 4) / (state.seqArp.speed || 1);
    const wave = $('scaleWave') ? $('scaleWave').value : 'sine';
    A.setLayerOptions('seqarp', { waveform: wave, gain: state.seqArp.volume });
    A.ensure();
    A.playSteps(steps, {
      stepMs: stepMs,
      layer: 'seqarp',
      startTime: startTime,
      totalDur: totalDur || null
    });
    state.seqArpPlaying = true;
    updateSeqArpBtn();
    return true;
  }

  function playSeqArp() {
    if (state.seqArpPlaying) { stopSeqArp(); return; }
    if (!startSeqArpAt(A.now() + 0.05)) flash(t('seqarp.empty'));
  }

  /* ---------------------------------------------------------------- */
  /* Acorde abierto (primeros 4 trastes)                               */
  /* ---------------------------------------------------------------- */
  const OPEN_SHAPES = {
    C: [-1, 3, 2, 0, 1, 0],
    C7: [-1, 3, 2, 3, 1, 0],
    Cmaj7: [-1, 3, 2, 0, 0, 0],
    Cadd9: [-1, 3, 2, 0, 3, 0],
    D: [-1, -1, 0, 2, 3, 2],
    Dm: [-1, -1, 0, 2, 3, 1],
    D7: [-1, -1, 0, 2, 1, 2],
    Dm7: [-1, -1, 0, 2, 1, 1],
    E: [0, 2, 2, 1, 0, 0],
    Em: [0, 2, 2, 0, 0, 0],
    E7: [0, 2, 0, 1, 0, 0],
    Em7: [0, 2, 0, 0, 0, 0],
    G: [3, 2, 0, 0, 0, 3],
    G7: [3, 2, 0, 0, 0, 1],
    A: [-1, 0, 2, 2, 2, 0],
    Am: [-1, 0, 2, 2, 1, 0],
    A7: [-1, 0, 2, 0, 2, 0],
    Am7: [-1, 0, 2, 0, 1, 0],
    B7: [-1, 2, 1, 2, 0, 2],
    Fmaj7: [-1, -1, 3, 2, 1, 0]
  };

  function openChordShape(pcs, root, symbol) {
    if (symbol && OPEN_SHAPES[symbol]) return OPEN_SHAPES[symbol].slice();

    const tuning = [40, 45, 50, 55, 59, 64];
    const cand = tuning.map((open) => {
      const list = [{ f: -1, midi: null }];
      for (let f = 0; f <= 4; f++) {
        if (pcs.has(T.mod12(open + f))) list.push({ f: f, midi: open + f });
      }
      return list;
    });

    let best = null;
    const pick = [];

    const rec = (i) => {
      if (i === tuning.length) {
        const sounding = pick.filter((x) => x.f >= 0);
        if (sounding.length < 4) return;
        if (!pick.some((x) => x.f === 0)) return;

        const bassPc = T.mod12(sounding[0].midi);
        const frets = sounding.filter((x) => x.f > 0).map((x) => x.f);
        const maxF = frets.length ? Math.max.apply(null, frets) : 0;
        const minF = frets.length ? Math.min.apply(null, frets) : 0;
        if (maxF - minF > 3) return;

        let score = sounding.length * 10;
        score += bassPc === T.mod12(root) ? 10 : (pcs.has(bassPc) ? 2 : -8);
        score += pick.filter((x) => x.f === 0).length * 2;
        score -= maxF * 1.5;
        score -= pick.filter((x) => x.f === -1).length * 1.5;
        if (!best || score > best.score) best = { score: score, shape: pick.slice() };
        return;
      }
      cand[i].forEach((c) => {
        pick.push(c);
        rec(i + 1);
        pick.pop();
      });
    };

    rec(0);
    if (!best) return null;
    return best.shape.map((x) => x.f);
  }

  /* Digitación aproximada cuando el acorde no está en el catálogo:
     toma la primera posición de cada cuerda (trastes 0-4) que pertenezca al
     acorde y fuerza la nota del bajo en la cuerda más grave. */
  function freeOpenShape(pcs, bassPc) {
    const tuning = [40, 45, 50, 55, 59, 64];
    const out = [];
    for (let i = 0; i < tuning.length; i++) {
      let choice = -1;
      for (let f = 0; f <= 4; f++) {
        if (pcs.has(T.mod12(tuning[i] + f))) { choice = f; break; }
      }
      out.push(choice);
    }
    if (bassPc != null) {
      for (let f = 0; f <= 4; f++) {
        if (T.mod12(tuning[0] + f) === bassPc) { out[0] = f; break; }
      }
    }
    const sounding = out.filter((f) => f >= 0).length;
    return sounding >= 2 ? out : null;
  }

  function notesLabel(info) {
    const seen = [];
    info.notes.forEach((m) => {
      const pc = T.mod12(m);
      if (seen.indexOf(pc) === -1) seen.push(pc);
    });
    return seen.map((pc) => localNote(pc)).join(' · ');
  }

  function renderOpenChord() {
    const svg = $('openChord');
    if (!svg) return;
    const nameEl = $('openName');
    const info = currentInfo();
    if (nameEl) {
      nameEl.textContent = !info ? '' : (lang() === 'en' ? info.symbol : info.name);
    }

    const box = svg.closest ? svg.closest('.chord-open') : null;
    const cap = box ? box.querySelector('.open-tuning') : null;
    if (cap) {
      cap.textContent = (info && !info.chord)
        ? t('open.notes', { notes: notesLabel(info) })
        : t('open.tuning');
    }

    drawOpenChord(svg, info);
  }

  function drawOpenChord(svg, info) {
    if (!svg) return;
    svg.textContent = '';

    if (!info) {
      const msg = svgEl('text', { x: 80, y: 100, class: 'oc-empty', 'text-anchor': 'middle' });
      msg.textContent = t('open.empty');
      svg.appendChild(msg);
      return;
    }

    let shape = openChordShape(new Set(info.pcs), info.root, info.symbol);
    if (!shape) shape = freeOpenShape(new Set(info.pcs), info.bass != null ? info.bass : info.root);
    if (!shape) {
      const l1 = svgEl('text', { x: 80, y: 84, class: 'oc-empty', 'text-anchor': 'middle' });
      l1.textContent = notesLabel(info);
      svg.appendChild(l1);
      const l2 = svgEl('text', { x: 80, y: 108, class: 'oc-empty', 'text-anchor': 'middle' });
      l2.textContent = t('open.none');
      svg.appendChild(l2);
      return;
    }

    const left = 24;
    const gap = 22;
    const top = 44;
    const fh = 30;

    for (let f = 0; f <= 4; f++) {
      const y = top + f * fh;
      svg.appendChild(svgEl('line', {
        x1: left - 8, y1: y, x2: left + gap * 5 + 8, y2: y,
        class: f === 0 ? 'oc-nut' : 'oc-fret'
      }));
    }

    for (let i = 0; i < 6; i++) {
      const x = left + i * gap;
      svg.appendChild(svgEl('line', {
        x1: x, y1: top, x2: x, y2: top + 4 * fh, class: 'oc-string'
      }));

      const f = shape[i];
      const tx = svgEl('text', { x: x, y: 30, class: 'oc-mark', 'text-anchor': 'middle' });
      if (f === -1) {
        tx.textContent = '×';
        tx.setAttribute('class', 'oc-mark is-mute');
      } else if (f === 0) {
        tx.textContent = '○';
        tx.setAttribute('class', 'oc-mark is-open');
      }
      if (f === -1 || f === 0) svg.appendChild(tx);

      if (f > 0) {
        const cy = top + (f - 0.5) * fh;
        svg.appendChild(svgEl('circle', { cx: x, cy: round(cy), r: 8.5, class: 'oc-dot' }));
        const num = svgEl('text', { x: x, y: round(cy + 3.5), class: 'oc-num', 'text-anchor': 'middle' });
        num.textContent = String(f);
        svg.appendChild(num);
      }
    }
  }

  function updatePlayBtn() {
    const icon = $('playIcon');
    const label = $('playLabel');
    const btn = $('playBtn');
    if (!btn) return;
    btn.classList.toggle('is-playing', state.chordPlaying);
    icon.textContent = state.chordPlaying ? '■' : '▶';
    label.textContent = state.chordPlaying ? t('chord.stop') : t('chord.play');
  }

  function updateSeqPlay() {
    const tlBtn = $('tlPlay');
    if (tlBtn) {
      tlBtn.textContent = state.seqPlaying ? t('tl.stop') : t('tl.play');
      tlBtn.classList.toggle('is-active', !!state.seqPlaying);
      tlBtn.setAttribute('aria-pressed', state.seqPlaying ? 'true' : 'false');
    }

    const btn = $('seqPlay');
    if (!btn) return;
    btn.textContent = state.seqPlaying ? t('seq.stop') : t('seq.play');
    btn.classList.toggle('is-playing', state.seqPlaying);
  }

  function flash(text) {
    const el = $('chordName');
    if (!el) return;
    if (hintTimer) clearTimeout(hintTimer);
    el.textContent = text;
    el.classList.add('is-flash');
    hintTimer = setTimeout(() => {
      el.classList.remove('is-flash');
      renderChord();
    }, 1800);
  }

  /* ---------------------------------------------------------------- */
  /* Desbloqueo / donaciones                                          */
  /* ---------------------------------------------------------------- */
  function isPro() {
    try {
      const v = localStorage.getItem(PRO_KEY);
      return !!v && v !== '0';
    } catch (e) { return false; }
  }

  function setPro(code) {
    try {
      const v = code ? 'code:' + String(code).trim() : '1';
      localStorage.setItem(PRO_KEY, v);
    } catch (e) { /* noop */ }
    updateLockUI();
  }

  function updateAudioLock() {
    const pro = isPro();
    const ids = ['audioLoad', 'audioClear'];
    ids.forEach((id) => { const b = $(id); if (b) b.disabled = !pro; });
    ['audioOffset', 'audioVol'].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = !pro;
    });
    const lock = $('audioLock');
    if (lock) lock.hidden = pro;
    const file = $('audioFile');
    if (file) file.disabled = !pro;
  }

  function updatePasteLock() {
    const pro = isPro();
    updateRollLock();
    const box = document.querySelector('.chord-paste');
    const lock = $('chordPasteLock');
    const ids = ['chordPasteLoad', 'chordPasteReplace', 'chordPasteAppend'];
    ids.forEach((id) => { const b = $(id); if (b) b.disabled = !pro; });
    const ta = $('chordPaste');
    if (ta) ta.disabled = !pro;
    if (lock) lock.hidden = pro;
    if (box) box.classList.toggle('is-locked', !pro);
    updateAudioLock();
  }

  function updateLockUI() {
    const pro = isPro();
    const lock = $('midiLock');
    const hint = $('midiLockedHint');
    if (lock) lock.hidden = pro;
    if (hint) hint.hidden = pro;
    const midiBtn = $('midiEnable');
    if (midiBtn) midiBtn.classList.toggle('is-locked', !pro);
    updatePasteLock();
  }

  function openModal() {
    const modal = $('modal');
    if (!modal) return;
    modal.hidden = false;
    const input = $('unlockInput');
    if (input) { input.value = ''; setTimeout(() => input.focus(), 50); }
    const msg = $('unlockMsg');
    if (msg) msg.textContent = '';
  }

  function closeModal() {
    const modal = $('modal');
    if (modal) modal.hidden = true;
  }

  function unlockMsg(text, ok) {
    const msg = $('unlockMsg');
    if (!msg) return;
    msg.textContent = text;
    msg.className = 'unlock-msg ' + (ok ? 'is-ok' : 'is-bad');
  }

  async function tryUnlock(code) {
    const clean = String(code || '').trim();
    if (!clean) return false;

    /* Llave maestra histórica (soporte) */
    if (PRO_CODE && clean.toLowerCase() === PRO_CODE.toLowerCase()) {
      setPro();
      unlockMsg(t('modal.unlockOk'), true);
      setTimeout(closeModal, 1200);
      return true;
    }

    /* Validación online contra el bot */
    if (!LICENSE_API) {
      unlockMsg(t('modal.unlockBad'), false);
      return false;
    }

    const btn = document.querySelector('#unlockForm button[type="submit"]');
    if (btn) btn.disabled = true;
    unlockMsg(t('modal.unlockChecking'), true);

    try {
      const res = await fetch(LICENSE_API.replace(/\/$/, '') + '/api/license/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: clean })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data && data.valid) {
        setPro(clean);
        unlockMsg(t('modal.unlockOk'), true);
        setTimeout(closeModal, 1200);
        return true;
      }
      unlockMsg(t('modal.unlockBad'), false);
      return false;
    } catch (e) {
      unlockMsg(t('modal.unlockOffline'), false);
      return false;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* Si el código guardado fue anulado (reembolso), se vuelve a bloquear.
     Sin conexión NO se bloquea: sólo si el servidor dice explícitamente que no vale. */
  async function revalidateLicense() {
    if (!LICENSE_API) return;
    let stored = '';
    try { stored = localStorage.getItem(PRO_KEY) || ''; } catch (e) { return; }
    if (!stored.startsWith('code:')) return;

    const code = stored.slice(5);
    try {
      const res = await fetch(LICENSE_API.replace(/\/$/, '') + '/api/license/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data && data.valid === false) {
        try { localStorage.removeItem(PRO_KEY); } catch (e) { /* noop */ }
        updateLockUI();
      }
    } catch (e) {
      /* sin red o servidor caído: se mantiene la licencia */
    }
  }

  function startDonateTimer() {
    if (modalTimer) clearInterval(modalTimer);
    modalTimer = setInterval(() => {
      if (isPro()) return;
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      openModal();
    }, DONATE_EVERY_MS);
  }

  /* ---------------------------------------------------------------- */
  /* Compás y metrónomo MIDI                                          */
  /* ---------------------------------------------------------------- */
  function saveMeter() {
    try {
      localStorage.setItem(METER_KEY, JSON.stringify({
        beatsPerBar: state.beatsPerBar,
        countInMeter: state.countInMeter,
        metroMidi: state.metroMidi,
        metroNote: state.metroNote
      }));
    } catch (e) { /* noop */ }
  }

  function updateMetroMidiUI() {
    const btn = $('metroMidiBtn');
    const note = $('metroNote');
    if (btn) {
      btn.classList.toggle('is-active', state.metroMidi);
      btn.setAttribute('aria-pressed', state.metroMidi ? 'true' : 'false');
    }
    if (note) {
      note.disabled = !state.metroMidi;
      note.value = String(state.metroNote);
    }
  }

  function setMeter(n) {
    state.beatsPerBar = (n === 2 || n === 3) ? n : 4;
    saveMeter();
  }

  function loadMeter() {
    try {
      const d = JSON.parse(localStorage.getItem(METER_KEY) || 'null');
      if (!d) return;
      if (d.beatsPerBar === 2 || d.beatsPerBar === 3 || d.beatsPerBar === 4) state.beatsPerBar = d.beatsPerBar;
      if (d.countInMeter === 2 || d.countInMeter === 3 || d.countInMeter === 4) state.countInMeter = d.countInMeter;
      state.metroMidi = !!d.metroMidi;
      if (d.metroNote) state.metroNote = Number(d.metroNote) || 76;
    } catch (e) { /* noop */ }
  }

  /* ---------------------------------------------------------------- */
  /* Metrónomo                                                        */
  /* ---------------------------------------------------------------- */
  function updateMetroBtn() {
    const btn = $('metroBtn');
    const half = $('metroHalf');
    if (btn) {
      btn.textContent = t('metro.' + state.metronome);
      btn.classList.toggle('is-active', state.metronome !== 'off');
    }
    if (half) {
      half.classList.toggle('is-active', state.metroHalf);
      half.setAttribute('aria-pressed', state.metroHalf ? 'true' : 'false');
    }
  }

  function clickBoth(when) {
    A.clickAt(when);
    if (!state.metroMidi || !isPro() || !MIDI.enabled) return;
    const delay = Math.max(0, (when - A.now()) * 1000);
    setTimeout(() => MIDI.sendDrum(state.metroNote, 10), delay);
  }

  function tickMetro() {
    if (!metroTimer) return;
    const bpm = state.metroHalf ? A.Settings.bpm / 2 : A.Settings.bpm;
    const period = 60 / Math.max(20, bpm);
    const t = A.now();
    if (metroOrigin + metroIndex * period < t - 0.05) {
      metroIndex = Math.ceil((t - metroOrigin) / period);
    }
    const horizon = t + 0.2;
    let guard = 0;
    while (metroOrigin + metroIndex * period < horizon && guard++ < 64) {
      clickBoth(metroOrigin + metroIndex * period);
      metroIndex++;
    }
  }

  function startMetro(origin) {
    stopMetro();
    if (state.metronome === 'off') return;
    A.ensure();
    metroOrigin = origin != null ? origin : A.now() + 0.1;
    metroIndex = 0;
    metroTimer = setInterval(tickMetro, 25);
    tickMetro();
  }

  function stopMetro() {
    if (metroTimer) { clearInterval(metroTimer); metroTimer = null; }
  }

  function cycleMetronome() {
    const orden = ['off', 'auto', 'chord', 'on'];
    const idx = orden.indexOf(state.metronome);
    state.metronome = orden[(idx + 1) % orden.length];
    updateMetroBtn();
    /* Con la secuencia sonando, los clics los maneja el secuenciador:
       no hay que arrancar el metrónomo suelto o se duplicarían. */
    if (state.metronome === 'off') stopMetro();
    else if (state.metronome === 'on') { if (!state.seqPlaying) startMetro(); }
    else if (!state.seqPlaying) stopMetro();
  }

  function toggleMetroHalf() {
    state.metroHalf = !state.metroHalf;
    updateMetroBtn();
    if (metroTimer) startMetro();
  }

  /* ---------------------------------------------------------------- */
  /* Tarjeta Free: notas libres                                       */
  /* ---------------------------------------------------------------- */
  function freePcs() {
    const set = new Set(
      Object.keys(state.free).filter((k) => state.free[k]).map(Number)
    );
    Object.keys(state.freeFrets || {}).forEach((key) => {
      if (!state.freeFrets[key]) return;
      const parts = key.split('-');
      const str = Number(parts[0]);
      const fret = Number(parts[1]);
      const open = state.guitarTuning[str];
      if (open == null) return;
      set.add(mod12(open + fret));
    });
    return Array.from(set).sort((a, b) => a - b);
  }

  function toggleFreeFret(str, fret, midi) {
    const key = str + '-' + fret;
    const cur = (state.freeFrets || {})[key] || 0;
    const next = (cur + 1) % 4;
    if (next) state.freeFrets[key] = next;
    else delete state.freeFrets[key];


    saveFree();
    renderGuitar();
    renderFreeInfo();

    if (!next) return;
    A.ensure();
    A.setLayerOptions('scale', freeLayerOptions());
    A.melody([midi], { stepMs: 200, repeat: false, layer: 'scale' });
    if (isPro() && MIDI.enabled) MIDI.sendNotes([midi], 400, state.scaleChannel);
  }

  function freeLayerOptions() {
    return {
      waveform: $('freeWave') ? $('freeWave').value : 'sine',
      gain: $('freeVol') ? parseFloat($('freeVol').value) : 0.65
    };
  }

  function renderFreeGrid() {
    const grid = $('freeGrid');
    if (!grid) return;
    grid.textContent = '';
    const chosen = new Set(freePcs());

    for (let pc = 0; pc < 12; pc++) {
      const on = chosen.has(pc);
      const cell = document.createElement('span');
      cell.className = 'free-note' + (on ? ' is-on' : '');
      cell.textContent = localNote(pc);
      grid.appendChild(cell);
    }
  }

  function saveFree() {
    try {
      localStorage.setItem(FREE_KEY, JSON.stringify({
        notes: state.free,
        frets: state.freeFrets || {},
        oct: state.freeOct || 0
      }));
    } catch (e) { /* noop */ }
  }

  function loadFree() {
    try {
      const d = JSON.parse(localStorage.getItem(FREE_KEY) || 'null');
      if (!d || !d.notes) return;
      const clean = {};
      Object.keys(d.notes).forEach((k) => {
        const pc = Number(k);
        const v = Number(d.notes[k]);
        if (pc >= 0 && pc < 12 && v >= 1 && v <= 3) clean[pc] = v;
      });
      state.free = clean;
      state.freeFrets = {};
      if (d.frets && typeof d.frets === 'object') {
        Object.keys(d.frets).forEach((k) => {
          const v = Number(d.frets[k]);
          if (/^\d+-\d+$/.test(k) && v >= 1 && v <= 3) state.freeFrets[k] = v;
        });
      }
      if (typeof d.oct === 'number') state.freeOct = d.oct;
    } catch (e) { /* noop */ }
  }

  function renderFreeInfo() {
    const box = $('freeInfo');
    if (!box) return;
    box.textContent = '';

    const pcs = freePcs();
    if (!pcs.length) {
      box.textContent = t('free.empty');
      return;
    }

    const addLine = (label, items) => {
      if (!items.length) return;
      const p = document.createElement('p');
      p.className = 'free-line';
      const strong = document.createElement('strong');
      strong.textContent = label + ': ';
      p.appendChild(strong);
      p.appendChild(document.createTextNode(items.join(' · ')));
      box.appendChild(p);
    };

    addLine(t('free.scales'), T.scalesForNotes(pcs)
      .slice(0, 3)
      .map((x) => localNote(x.root) + ' ' + scaleLabel(x.scale)));

    addLine(t('free.chords'), T.identify(pcs)
      .slice(0, 3)
      .map((c) => T.chordSymbol(c.root, c.chord)));
  }

  function playFree() {
    const pcs = freePcs();
    if (!pcs.length) { flash(t('free.empty')); return; }

    A.ensure();
    A.setLayerOptions('scale', freeLayerOptions());
    const seq = pcs.map((pc) => 60 + pc + (state.freeOct || 0) * 12);
    A.melody(seq, { stepMs: 280, repeat: !!state.freeLoop, layer: 'scale' });
    if (isPro() && MIDI.enabled) MIDI.sendSequence(seq, 280, 260, state.scaleChannel);
  }

  function clearFree() {
    state.free = {};
    state.freeFrets = {};
    saveFree();
    renderFreeGrid();
    renderFreeInfo();
  }

  /* ---------------------------------------------------------------- */
  /* Exportar / importar secuencia                                    */
  /* ---------------------------------------------------------------- */
  function exportSequence() {
    if (!isPro()) { openModal(); return; }
    if (!state.sequence.length) { flash(t('seq.empty')); return; }

    const data = {
      app: 'Chord Assist',
      version: 1,
      exportedAt: new Date().toISOString(),
      bpm: A.Settings.bpm,
      beatsPerBar: state.beatsPerBar,
      tuning: state.guitarTuning.slice(),
      steps: state.sequence.map((s) => ({
        symbol: s.symbol,
        root: s.root,
        typeId: s.typeId,
        notes: s.notes.slice(),
        bars: s.bars || 1,
        beats: s.beats || 4,
        beatsPerBar: s.beatsPerBar || 4,
        bpm: s.bpm || null,
        roll: (s.roll && s.roll.notes && s.roll.notes.length)
          ? { grid: s.roll.grid || 4, notes: s.roll.notes.map((n) => ({ p: n.p, s: n.s, l: n.l, v: n.v || 100, str: n.str, fret: n.fret })) }
          : null,
        free: s.free || null,
        scaleId: s.scaleId || null,
        scaleRoot: s.scaleRoot != null ? s.scaleRoot : null,
        drums: s.drums ? {
          rows: s.drums.rows,
          length: s.drums.length,
          speed: s.drums.speed,
          notes: s.drums.notes
        } : null,
        section: s.section || null,
        bass: s.bass || null,
        scaleAuto: !!s.scaleAuto,
        arpAuto: !!s.arpAuto,
        arpKey: typeof s.arpKey === 'string' ? s.arpKey : null,
        triadAuto: !!s.triadAuto,
        seqarp: s.seqarp || null
      })),
      sections: state.sections.slice(),
      sectionColors: state.sectionColors ? Object.assign({}, state.sectionColors) : {}
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (state.seqName || 'Untitled') + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash(t('msg.exported'));
  }

  function importSequence(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.steps)) throw new Error('bad file');

        if (typeof data.bpm === 'number') setBpm(data.bpm);
        if (data.beatsPerBar === 2 || data.beatsPerBar === 3 || data.beatsPerBar === 4) {
          setMeter(data.beatsPerBar);
        }
        if (Array.isArray(data.tuning) && data.tuning.length >= MIN_STRINGS && data.tuning.length <= MAX_STRINGS) {
          applyTuning(data.tuning.slice());
        }

        state.sections = Array.isArray(data.sections) ? data.sections.slice() : [];
        uniqueSections();
        state.sectionColors = {};
        if (data.sectionColors && typeof data.sectionColors === 'object') {
          Object.keys(data.sectionColors).forEach((k) => {
            const v = data.sectionColors[k];
            if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) state.sectionColors[k] = v;
          });
        }

        state.sequence = data.steps.map((s) => {
          const chord = T.CHORDS[s.typeId] || null;
          const root = typeof s.root === 'number' ? mod12(s.root) : 0;
          const sc = scaleById(s.scaleId);
          return {
            notes: Array.isArray(s.notes) ? s.notes.slice() : [],
            symbol: s.symbol || (chord ? T.chordSymbol(root, chord) : '—'),
            name: chord ? T.esName(root) + ' ' + chord.es : '',
            root,
            typeId: chord ? chord.id : null,
            bars: BARS_CYCLE.indexOf(parseFloat(s.bars || s.reps)) !== -1 ? parseFloat(s.bars || s.reps) : 1,
            beats: BEATS_CYCLE.indexOf(s.beats) !== -1 ? s.beats : 4,
            beatsPerBar: (s.beatsPerBar === 2 || s.beatsPerBar === 3 || s.beatsPerBar === 4)
              ? s.beatsPerBar : 4,
            bpm: (typeof s.bpm === 'number' && s.bpm >= 40 && s.bpm <= 300) ? s.bpm : null,
            free: (s.free && s.free.frets)
              ? {
                frets: Object.assign({}, s.free.frets),
                notes: Object.assign({}, s.free.notes || {})
              }
              : { frets: {}, notes: {} },
            scaleId: sc ? sc.id : null,
            scaleRoot: sc && typeof s.scaleRoot === 'number' ? mod12(s.scaleRoot) : (sc ? root : null),
            scaleName: sc ? scaleLabel(sc) : null,
            drums: s.drums ? cloneDrums(s.drums) : emptyDrums(),
            section: typeof s.section === 'string' ? s.section : null,
            bass: s.bass && typeof s.bass === 'object' ? Object.assign({}, s.bass) : null,
            scaleAuto: !!s.scaleAuto,
            arpAuto: !!s.arpAuto,
            arpKey: typeof s.arpKey === 'string' ? s.arpKey : null,
            triadAuto: !!s.triadAuto,
            seqarp: s.seqarp ? cloneSeqArp(s.seqarp) : null
          };
        });
        state.sections = Array.isArray(data.sections)
          ? data.sections.filter((n) => typeof n === 'string' && n)
          : [];
        state.seqName = (file.name || 'Untitled').replace(/\.json$/i, '');
        updateSeqFile();
        renderSteps();
        flash(t('msg.imported'));
      } catch (err) {
        flash(t('msg.importError'));
      }
    };
    reader.readAsText(file);
  }

  /* ---------------------------------------------------------------- */
  /* Selectores                                                       */
  /* ---------------------------------------------------------------- */
  function buildPickers() {
    const rootSel = $('rootSel');
    rootSel.textContent = '';
    for (let pc = 0; pc < 12; pc++) {
      const opt = document.createElement('option');
      opt.value = String(pc);
      opt.textContent = T.enName(pc);
      rootSel.appendChild(opt);
    }

    const typeSel = $('typeSel');
    typeSel.textContent = '';
    T.GROUPS.forEach((group) => {
      const og = document.createElement('optgroup');
      og.label = group.title;
      group.items.forEach((id) => {
        const c = T.CHORDS[id];
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = (lang() === 'en' ? c.label : c.es) + '  ·  ' + (c.symbol || 'maj');
        og.appendChild(opt);
      });
      typeSel.appendChild(og);
    });

    rootSel.value = '0';
    typeSel.value = 'maj';
  }

  function buildScaleSelects() {
    const rootSel = $('scaleRootSel');
    rootSel.textContent = '';
    for (let pc = 0; pc < 12; pc++) {
      const opt = document.createElement('option');
      opt.value = String(pc);
      opt.textContent = T.enName(pc);
      rootSel.appendChild(opt);
    }

    const scSel = $('scaleSel');
    scSel.textContent = '';
    const families = [];
    T.SCALES.forEach((sc) => {
      let f = families.filter((x) => x.name === sc.family)[0];
      if (!f) { f = { name: sc.family, items: [] }; families.push(f); }
      f.items.push(sc);
    });
    families.forEach((fam) => {
      const og = document.createElement('optgroup');
      og.label = fam.name;
      fam.items.forEach((sc) => {
        const opt = document.createElement('option');
        opt.value = sc.id;
        opt.textContent = scaleLabel(sc);
        og.appendChild(opt);
      });
      scSel.appendChild(og);
    });

    rootSel.value = '0';
    scSel.value = 'ionian';
  }

  /* ---------------------------------------------------------------- */
  /* Tempo                                                            */
  /* ---------------------------------------------------------------- */
  function setBpm(value) {
    const bpm = Math.max(40, Math.min(300, Math.round(Number(value)) || 96));
    A.configure({ bpm });
    const range = $('bpm');
    const num = $('bpmNum');
    if (range) range.value = String(bpm);
    if (num) num.value = String(bpm);
  }

  /* ---------------------------------------------------------------- */
  /* Idioma                                                           */
  /* ---------------------------------------------------------------- */
  function setLang(next) {
    I.setLang(next);
    try { localStorage.setItem(LANG_KEY, next); } catch (e) { /* noop */ }
    document.querySelectorAll('.lang-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.lang === next);
    });
    I.apply();
    buildPickers();
    buildScaleSelects();
    render();
    updateLockUI();
    updateMidiPill();
    updateGuitarInfo();
    updateMetroBtn();
    updateEditUI();
    suggSig = '';
    renderSuggestions();
    const upBtn = document.querySelector('.card-tool.up');
    if (upBtn) upBtn.title = t('card.up');
    document.querySelectorAll('.card-tool.col').forEach((b) => {
      b.title = t('card.collapse');
    });
    refreshCardTitles();
    structSig = '';
    renderStructure();
    document.title = 'Chord Assist';
  }

  /* ---------------------------------------------------------------- */
  /* MIDI                                                             */
  /* ---------------------------------------------------------------- */
  function fillMidiOutputs(list) {
    const sel = $('midiOut');
    sel.innerHTML = '';
    if (!list || !list.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '—';
      sel.appendChild(opt);
      sel.disabled = true;
      return;
    }
    list.forEach((out) => {
      const opt = document.createElement('option');
      opt.value = out.id;
      opt.textContent = out.name || 'MIDI';
      sel.appendChild(opt);
    });
    sel.disabled = false;
    sel.value = list[0].id;
    MIDI.select(list[0].id);
  }

  function updateMidiPill() {
    const pill = $('midiPill');
    if (!pill) return;
    const on = MIDI.enabled && isPro();
    pill.dataset.on = on ? 'true' : 'false';
    pill.textContent = on ? 'MIDI · ' + (MIDI.outputName || 'on') : (isPro() ? t('midi.off') : t('midi.locked'));
  }

  /* ---------------------------------------------------------------- */
  /* Controles                                                        */
  /* ---------------------------------------------------------------- */
  function bindControls() {
    $('playBtn').addEventListener('click', togglePlay);
    if ($('previewBtn')) {
      $('previewBtn').addEventListener('click', () => previewChord());
    }
    if ($('kbPianoBtn')) {
      $('kbPianoBtn').addEventListener('click', () => {
        state.kbPiano = !state.kbPiano;
        updateKbPianoBtn();
        flash(state.kbPiano ? 'Keyboard Piano ON' : 'Keyboard Piano OFF');
      });
      updateKbPianoBtn();
    }
    if ($('pianoPlay')) $('pianoPlay').addEventListener('click', () => playChordOnce('piano'));
    if ($('guitarChordPlay')) $('guitarChordPlay').addEventListener('click', () => playChordOnce('guitar'));
    if ($('guitarScalePlay')) $('guitarScalePlay').addEventListener('click', () => playScale());
    $('addBtn').addEventListener('click', addCurrent);
    $('genSong').addEventListener('click', generateSong);
    $('clearBtn').addEventListener('click', clearNotes);

    $('flatBtn').addEventListener('click', () => {
      state.flat = !state.flat;
      $('flatBtn').classList.toggle('is-active', state.flat);
      render();
    });

    if ($('cgToggle')) {
      $('cgToggle').addEventListener('click', () => {
        const wrap = $('cgWrap');
        const open = wrap.hidden;
        wrap.hidden = !open;
        $('cgToggle').setAttribute('aria-expanded', open ? 'true' : 'false');
        $('cgToggle').textContent = open ? t('picker.gridHide') : t('picker.gridShow');
        if (open && !$('chordGrid').children.length) renderChordGrid();
        if (open) syncGridSelection();
      });
    }
    renderChordGrid();

    $('rootSel').addEventListener('change', applyPicker);
    $('typeSel').addEventListener('change', applyPicker);

    $('scaleRootSel').addEventListener('change', applyScaleFromBrowser);
    $('scaleSel').addEventListener('change', applyScaleFromBrowser);

    document.querySelectorAll('.mini-btn[data-search]').forEach((b) => {
      b.addEventListener('click', () => {
        state.searchMode = b.dataset.search;
        syncSearchButtons();
        render();
      });
    });

    document.querySelectorAll('.lang-btn').forEach((b) => {
      b.addEventListener('click', () => setLang(b.dataset.lang));
    });

    $('chordLoop').addEventListener('click', () => {
      state.chordLoop = !state.chordLoop;
      $('chordLoop').classList.toggle('is-active', state.chordLoop);
      $('chordLoop').setAttribute('aria-pressed', state.chordLoop ? 'true' : 'false');
      if (state.chordPlaying) { stopPlay(); playCurrent(); }
    });

    $('strAdd').addEventListener('click', addString);
    $('strRemove').addEventListener('click', removeString);
    $('tuneDownAll').addEventListener('click', () => tuneAll(-1));
    $('tuneUpAll').addEventListener('click', () => tuneAll(1));
    $('tuneReset').addEventListener('click', resetTuning);

    $('scalePlay').addEventListener('click', playScale);

    $('scaleLoop').addEventListener('click', () => {
      state.scaleLoop = !state.scaleLoop;
      updateScaleControls();
      if (state.scalePlaying) { stopScale(); playScale(); }
    });

    $('scaleSpeed').addEventListener('click', () => {
      state.scaleSpeed = state.scaleSpeed === 1 ? 2 : 1;
      updateScaleControls();
      if (state.scalePlaying) { stopScale(); playScale(); }
    });

    $('scaleOctDown').addEventListener('click', () => setScaleOctave(-1));
    $('scaleOctUp').addEventListener('click', () => setScaleOctave(1));

    $('scaleWave').addEventListener('change', (e) => A.setLayerOptions('scale', { waveform: e.target.value }));
    $('scaleVol').addEventListener('input', (e) => A.setLayerOptions('scale', { gain: parseFloat(e.target.value) }));
    $('seqPlay').addEventListener('click', playSequence);

    $('seqAdd').addEventListener('click', addCurrent);
    $('structPlay').addEventListener('click', playSequence);
    $('structAdd').addEventListener('click', addSection);
    $('seqClear').addEventListener('click', clearSequence);
    if ($('freePlay')) $('freePlay').addEventListener('click', playFree);
    if ($('freeLoop')) {
      $('freeLoop').addEventListener('click', () => {
        state.freeLoop = !state.freeLoop;
        $('freeLoop').classList.toggle('is-active', state.freeLoop);
        $('freeLoop').setAttribute('aria-pressed', state.freeLoop ? 'true' : 'false');
      });
    }
    if ($('freeClear')) $('freeClear').addEventListener('click', clearFree);
    if ($('freeOctUp')) {
      $('freeOctUp').addEventListener('click', () => {
        state.freeOct = Math.min(2, (state.freeOct || 0) + 1);
      });
    }
    if ($('freeOctDown')) {
      $('freeOctDown').addEventListener('click', () => {
        state.freeOct = Math.max(-2, (state.freeOct || 0) - 1);
      });
    }

    if ($('anRun')) $('anRun').addEventListener('click', runHarmonyAnalysis);
    if ($('seqRest')) $('seqRest').addEventListener('click', addRest);
    if ($('circleAdd')) $('circleAdd').addEventListener('click', circleAddChord);
    if ($('circleSvg')) {
      $('circleSvg').addEventListener('click', (e) => {
        const g = e.target.closest ? e.target.closest('.cq-key') : null;
        if (!g) return;
        circlePreview(Number(g.getAttribute('data-root')), g.getAttribute('data-type'));
      });
      if ($('circleKeySvg')) {
        $('circleKeySvg').addEventListener('click', (e) => {
          const g = e.target.closest ? e.target.closest('.cq-key') : null;
          if (!g) return;
          const root = Number(g.getAttribute('data-root'));
          const type = g.getAttribute('data-type');
          applyCircleKey(circleKeyOf(root, type || 'maj'));
        });
      }
      $('circleSvg').addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const g = e.target.closest ? e.target.closest('.cq-key') : null;
        if (!g) return;
        e.preventDefault();
        circlePreview(Number(g.getAttribute('data-root')), g.getAttribute('data-type'));
      });
    }

    ['pickerAdd', 'pianoAdd', 'guitarAdd', 'suggAdd'].forEach((id) => {
      const btn = $(id);
      if (btn) btn.addEventListener('click', addCurrent);
    });

    if ($('stepSetA')) {
      $('stepSetA').addEventListener('click', () => {
        if (state.activeStep < 0) return;
        state.loopA = state.activeStep;
        if (state.loopB >= 0 && state.loopB < state.loopA) state.loopB = state.loopA;
        flash(t('ab.markedA', { n: state.loopA + 1 }));
        renderSteps();
      });
    }
    if ($('stepSetB')) {
      $('stepSetB').addEventListener('click', () => {
        if (state.activeStep < 0) return;
        state.loopB = state.activeStep;
        if (state.loopA < 0 || state.loopA > state.loopB) state.loopA = state.loopB;
        state.abLoop = true;
        flash(t('ab.markedB', { n: state.loopB + 1 }));
        renderSteps();
      });
    }
    if ($('abLoop')) {
      $('abLoop').addEventListener('click', () => {
        if (state.loopA < 0 || state.loopB < 0) {
          flash(t('ab.needMarks'));
          return;
        }
        state.abLoop = !state.abLoop;
        renderSteps();
      });
    }

    if ($('rollCanvas')) $('rollCanvas').addEventListener('click', rollToggle);
    if ($('rollCanvas')) $('rollCanvas').addEventListener('contextmenu', rollSetCursorFromEvent);
    if ($('rollClear')) $('rollClear').addEventListener('click', rollClear);
    if ($('mmcEnable')) {
      $('mmcEnable').addEventListener('change', (e) => {
        state.mmc = !!e.target.checked;
        if (state.mmc && !MIDI.enabled) {
          flash(t('midi.needEnable'));
        }
      });
    }

    if ($('followDaw')) {
      $('followDaw').addEventListener('change', (e) => {
        state.followDaw = !!e.target.checked;
        if (state.followDaw) {
          state.midiInListen = true;
          if ($('midiInListen')) $('midiInListen').checked = true;
          MIDI.onInput(handleMidiIn);
          flash(t('midi.followOn'));
        }
      });
    }

    if ($('samplePackLoad')) {
      /* Sonido por defecto de cada tarjeta (se aplica cuando el pack esté cargado) */
      if (window.SampleEngine) {
        SampleEngine.setMap({ chord: 'piano', bass: 'bass', scale: 'lead', arp: 'lead', triad: 'lead', seqarp: 'lead', roll: 'lead', piano: 'piano', guitar: 'guitar' });
        SampleEngine.setDrums('drums');
      }

      $('samplePackLoad').addEventListener('click', () => $('samplePackInput').click());
      $('samplePackInput').addEventListener('change', (e) => {
        const files = e.target.files;
        if (!files || !files.length) return;
        const st = $('sampleStatus');
        if (st) st.textContent = 'Cargando…';
        SampleEngine.loadFiles(files).then((info) => {
          if (st) st.textContent = t('samples.loaded') + ' · ' + info.loaded + ' ' + t('samples.files') +
            (info.instruments && info.instruments.length ? ' · ' + info.instruments.join(', ') : '');
          refreshInstSoundSelectors();
        }).catch((err) => {
          if (st) st.textContent = (err && err.message) ? err.message : t('samples.error');
        });
      });
      if ($('samplePackFilesBtn') && $('samplePackFiles')) {
        $('samplePackFilesBtn').addEventListener('click', () => $('samplePackFiles').click());
        $('samplePackFiles').addEventListener('change', (e) => {
          const files = e.target.files;
          if (!files || !files.length) return;
          const st = $('sampleStatus');
          if (st) st.textContent = 'Cargando archivos…';
          SampleEngine.loadFiles(files, { merge: true }).then((info) => {
            if (st) st.textContent = t('samples.loaded') + ' · ' + info.loaded + ' ' + t('samples.files') +
              (info.instruments && info.instruments.length ? ' · ' + info.instruments.join(', ') : '');
            refreshInstSoundSelectors();
          }).catch((err) => {
            if (st) st.textContent = (err && err.message) ? err.message : t('samples.error');
          });
          e.target.value = '';
        });
      }
      $('samplePackClear').addEventListener('click', () => {
        SampleEngine.clear();
        const st = $('sampleStatus');
        if (st) st.textContent = '';
        refreshInstSoundSelectors();
      });
    }

    /* ---------- Sonido + FX por tarjeta de instrumento ---------- */
    const INST_SOUND = [
      { card: 'chord', layer: 'chord', def: 'piano' },
      { card: 'bass', layer: 'bass', def: 'bass' },
      { card: 'scale', layer: 'scale', def: 'lead' },
      { card: 'arp', layer: 'arp', def: 'lead' },
      { card: 'triad', layer: 'triad', def: 'lead' },
      { card: 'seqarp', layer: 'seqarp', def: 'lead' },
      { card: 'roll', layer: 'roll', def: 'lead' },
      { card: 'piano', layer: 'piano', def: 'piano' },
      { card: 'guitar', layer: 'guitar', def: 'guitar' },
      { card: 'drum', layer: 'drums', def: 'drums' }
    ];
    const LAYER_TITLE = {
      chord: 'Acorde', bass: 'Bajo', scale: 'Escala', arp: 'Arpegio', triad: 'Tríada',
      seqarp: 'Arpegiador', roll: 'Piano roll', drums: 'Batería', piano: 'Piano', guitar: 'Guitarra'
    };
    const INST_NAME = {
      piano: 'Piano (pack)', guitar: 'Guitarra (pack)', bass: 'Bajo (pack)',
      lead: 'Lead (pack)', drums: 'Batería (pack)',
      sampler1: 'Sampler 1', sampler2: 'Sampler 2', sampler3: 'Sampler 3', sampler4: 'Sampler 4'
    };

    function instApplySound(conf, value) {
      if (!window.SampleEngine) return;
      if (conf.layer === 'drums') SampleEngine.setDrums(value);
      else {
        const m = {};
        m[conf.layer] = value;
        SampleEngine.setMap(m);
      }
    }

    function refreshInstSoundSelectors() {
      if (!window.SampleEngine) return;
      document.querySelectorAll('.inst-sound-sel').forEach((sel) => {
        const layer = sel.dataset.layer;
        const def = sel.dataset.def || 'synth';
        const auto = sel.dataset.auto !== '0';
        const prev = sel.value;
        const avail = (SampleEngine.instruments ? SampleEngine.instruments() : []);
        sel.textContent = '';
        const mk = (v, n) => {
          const o = document.createElement('option');
          o.value = v; o.textContent = n;
          sel.appendChild(o);
        };
        mk('synth', 'Sintetizador');
        avail.forEach((id) => {
          if (layer === 'drums') {
            if (id === 'drums') mk(id, INST_NAME[id] || id);
          } else if (id !== 'drums') {
            mk(id, INST_NAME[id] || id);
          }
        });
        const list = Array.from(sel.options).map((o) => o.value);
        const want = auto ? def : prev;
        sel.value = (list.indexOf(want) !== -1) ? want : 'synth';
        const conf = INST_SOUND.filter((c) => c.layer === layer)[0] || { layer: layer };
        instApplySound(conf, sel.value);
      });
    }

    function openFxModal(layer) {
      const wrap = $('fxModal-wrap');
      const fl = $('fxLayer');
      if (fl) {
        fl.value = layer;
        fl.dispatchEvent(new Event('change'));
      }
      const tt = $('fxModalTitle');
      if (tt) tt.textContent = 'Efectos · ' + (LAYER_TITLE[layer] || INST_NAME[layer] || layer);
      if (wrap) wrap.classList.add('is-open');
    }

    function closeFxModal() {
      const wrap = $('fxModal-wrap');
      if (wrap) wrap.classList.remove('is-open');
    }

    (function setupInstBars() {
      INST_SOUND.forEach((conf) => {
        const card = document.querySelector('[data-card="' + conf.card + '"]');
        if (!card || card.querySelector('.inst-sound-bar')) return;
        const bar = document.createElement('div');
        bar.className = 'inst-sound-bar';
        const lab = document.createElement('span');
        lab.className = 'inst-sound-label';
        lab.textContent = 'Sonido';
        const sel = document.createElement('select');
        sel.className = 'inst-sound-sel';
        sel.dataset.layer = conf.layer;
        sel.dataset.def = conf.def;
        sel.dataset.auto = '1';
        sel.setAttribute('aria-label', 'Sonido');
        sel.addEventListener('change', () => {
          sel.dataset.auto = '0';
          instApplySound(conf, sel.value);
        });
        const fx = document.createElement('button');
        fx.type = 'button';
        fx.className = 'ghost-btn sm inst-fx-btn';
        fx.textContent = 'FX';
        fx.title = 'Efectos de este instrumento';
        fx.addEventListener('click', () => openFxModal(conf.layer));
        bar.appendChild(lab);
        bar.appendChild(sel);
        bar.appendChild(fx);
        card.insertBefore(bar, card.firstChild);
      });

      /* La tarjeta de efectos pasa a ser una ventana emergente */
      const fxCard = $('fxCard');
      if (fxCard && !$('fxModal-wrap')) {
        const wrap = document.createElement('div');
        wrap.id = 'fxModal-wrap';
        wrap.className = 'fx-modal';
        fxCard.parentNode.insertBefore(wrap, fxCard);
        wrap.appendChild(fxCard);
        document.body.appendChild(wrap);
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'ghost-btn sm fx-modal-close';
        close.textContent = 'Cerrar';
        fxCard.appendChild(close);
        close.addEventListener('click', closeFxModal);
        wrap.addEventListener('click', (e) => { if (e.target === wrap) closeFxModal(); });
        const fl = $('fxLayer');
        if (fl) {
          const box = fl.closest('label') || fl;
          box.style.display = 'none';
        }
        const head = fxCard.querySelector('.card-head-simple');
        if (head) {
          const title = document.createElement('span');
          title.id = 'fxModalTitle';
          title.className = 'fx-modal-title';
          head.appendChild(title);
        }
      }

      refreshInstSoundSelectors();
    })();

    if ($('samplerKeys') && window.SampleEngine) {
      const SAMP = ['sampler1', 'sampler2', 'sampler3', 'sampler4'];
      const S_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      const sNm = (m) => S_NOTES[m % 12] + (Math.floor(m / 12) - 1);
      const BLACK = [1, 3, 6, 8, 10];
      let cur = 0, selNote = 60;
      const inst = () => SAMP[cur];

      function renderTabs() {
        const wrap = $('samplerTabs');
        wrap.textContent = '';
        SAMP.forEach((id, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'mini-btn' + (i === cur ? ' is-active' : '');
          b.textContent = 'Sampler ' + (i + 1);
          b.addEventListener('click', () => { cur = i; renderTabs(); loadCfg(); renderKeys(); drawWave(); });
          wrap.appendChild(b);
        });
      }

      function drawEnv() {
        const cv = $('samplerEnv');
        const c = cv.getContext('2d');
        const W = cv.width, H = cv.height;
        c.clearRect(0, 0, W, H);

        /* onda de la nota seleccionada, de fondo */
        const w = SampleEngine.waveform(inst(), selNote, 220);
        if (w && w.peaks) {
          const n = w.peaks.length;
          c.fillStyle = 'rgba(124,199,255,0.20)';
          for (let i = 0; i < n; i++) {
            const hh = Math.max(1, w.peaks[i] * (H - 10));
            c.fillRect(i * (W / n), (H - hh) / 2, Math.max(1, (W / n) - 1), hh);
          }
        }

        /* envolvente sobre una ventana de 10 s */
        const TOTAL = 10;
        const a = Math.min(TOTAL, +$('envA').value);
        const d = Math.min(TOTAL - a, +$('envD').value);
        const su = +$('envS').value;
        const r = Math.min(TOTAL - a - d, +$('envR').value);
        const holdEnd = Math.max(a + d, TOTAL - r);
        const x = (t) => (t / TOTAL) * (W - 10) + 5;
        const y = (v) => H - 8 - v * (H - 18);
        c.strokeStyle = 'rgba(255,180,84,.95)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x(0), y(0));
        c.lineTo(x(a), y(1));
        c.lineTo(x(a + d), y(su));
        c.lineTo(x(holdEnd), y(su));
        c.lineTo(x(Math.min(TOTAL, holdEnd + r)), y(0));
        c.stroke();

        c.fillStyle = 'rgba(255,255,255,.45)';
        c.font = '10px sans-serif';
        c.fillText('0 s', 4, H - 2);
        c.fillText('10 s', W - 30, H - 2);
      }

      function drawWave() { drawEnv(); }

      function renderKeys() {
        const wrap = $('samplerKeys');
        wrap.textContent = '';
        wrap.className = 'samp-keys';
        const lo = 36, hi = 84;
        const black = [1, 3, 6, 8, 10];
        const notes = [];
        for (let n = lo; n <= hi; n++) notes.push(n);
        const whites = notes.filter((n) => black.indexOf(n % 12) === -1);
        const ww = 100 / whites.length;
        const whitePos = {};
        let wi = 0;
        whites.forEach((n) => { whitePos[n] = wi++; });

        function makeKey(n, isBlack) {
          const own = SampleEngine.hasOwn(inst(), n);
          const info = SampleEngine.nearestInfo(inst(), n);
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'samp-key ' + (isBlack ? 'is-black' : 'is-white') +
            (own ? ' is-own' : ' is-missing') + (n === selNote ? ' is-sel' : '');
          b.textContent = isBlack ? '' : sNm(n);
          b.title = own ? 'Muestra propia' : (info ? 'Usa ' + sNm(info.note) + ' ±' + info.dist : 'Sin muestras');
          b.addEventListener('click', () => {
            selNote = n;
            SampleEngine.previewNote(inst(), n);
            renderKeys();
            drawEnv();
            const sel = $('samplerSel');
            if (sel) sel.textContent = 'Nota: ' + sNm(n) + (own ? '' : (info ? ' · usa ' + sNm(info.note) + ' ±' + info.dist : ''));
          });
          return b;
        }

        whites.forEach((n) => {
          const k = makeKey(n, false);
          k.style.flex = '1 1 0';
          wrap.appendChild(k);
        });
        notes.filter((n) => black.indexOf(n % 12) !== -1).forEach((n) => {
          const k = makeKey(n, true);
          let prev = n - 1;
          while (black.indexOf(prev % 12) !== -1) prev--;
          const idx = whitePos[prev] || 0;
          k.style.left = (idx * ww + ww * 0.62) + '%';
          k.style.width = (ww * 0.62) + '%';
          wrap.appendChild(k);
        });

        const st = $('samplerInfo');
        if (st) {
          const cnt = SAMP.map((id, i) => {
            let c = 0;
            for (let nn = 36; nn <= 84; nn++) if (SampleEngine.hasOwn(id, nn)) c++;
            return (i + 1) + ':' + c;
          }).join(' · ');
          st.textContent = 'notas con muestra · ' + cnt;
        }
      }

      function loadCfg() {
        const c = SampleEngine.getInstCfg(inst());
        $('envA').value = c.env.a; $('envD').value = c.env.d;
        $('envS').value = c.env.s; $('envR').value = c.env.r;
        $('envAOut').textContent = (+c.env.a).toFixed(2);
        $('envDOut').textContent = (+c.env.d).toFixed(2);
        $('envSOut').textContent = (+c.env.s).toFixed(2);
        $('envROut').textContent = (+c.env.r).toFixed(2);
        $('samplerLoop').checked = !!c.loop;
        $('samplerPoly').value = c.poly;
        drawEnv();
      }

      function pushCfg() {
        SampleEngine.setInstCfg(inst(), {
          env: { a: +$('envA').value, d: +$('envD').value, s: +$('envS').value, r: +$('envR').value },
          loop: $('samplerLoop').checked,
          poly: +$('samplerPoly').value || 8
        });
        $('envAOut').textContent = (+$('envA').value).toFixed(2);
        $('envDOut').textContent = (+$('envD').value).toFixed(2);
        $('envSOut').textContent = (+$('envS').value).toFixed(2);
        $('envROut').textContent = (+$('envR').value).toFixed(2);
        drawEnv();
      }

      ['envA', 'envD', 'envS', 'envR'].forEach((id) => $(id).addEventListener('input', pushCfg));
      $('samplerLoop').addEventListener('change', pushCfg);
      $('samplerPoly').addEventListener('change', pushCfg);

      $('samplerLoad').addEventListener('click', () => $('samplerFiles').click());
      $('samplerFiles').addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        const items = files.map((f) => {
          const m = /([A-G][#b]?\d)/i.exec(f.name.replace(/\.[^.]+$/, ''));
          const midi = m ? SampleEngine.noteToMidi(m[1].toUpperCase()) : selNote;
          return { midi: midi == null ? selNote : midi, file: f };
        });
        SampleEngine.addSamples(inst(), items).then(() => { renderKeys(); drawWave(); refreshInstSoundSelectors(); }).catch(() => {});
        e.target.value = '';
      });

      $('samplerSave').addEventListener('click', () => {
        const data = SampleEngine.exportInstrument(inst());
        const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = inst() + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      });

      $('samplerOpen').addEventListener('click', () => $('samplerOpenFile').click());
      $('samplerOpenFile').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        f.text().then((txt) => {
          const data = JSON.parse(txt);
          if (data.env) SampleEngine.setInstCfg(inst(), { env: data.env, loop: data.loop, poly: data.poly });
          const items = [];
          Object.keys(data.notes || {}).forEach((k) => {
            const dataUrl = data.notes[k];
            items.push(fetch(dataUrl).then((r) => r.arrayBuffer()).then((buf) => {
              const blob = new Blob([buf], { type: 'audio/wav' });
              const midi = SampleEngine.noteToMidi(k);
              return SampleEngine.addSamples(inst(), [{ midi: midi, file: blob }]);
            }));
          });
          return Promise.all(items).then(() => { loadCfg(); renderKeys(); drawWave(); refreshInstSoundSelectors(); });
        }).catch(() => {});
        e.target.value = '';
      });

      renderTabs();
      loadCfg();
      renderKeys();
      drawWave();
    }

    if ($('fxLayer') && window.FxBus) {
      const FX_LAYERS = [
        ['chord', 'Acorde'], ['seq', 'Secuencia'], ['scale', 'Escala'],
        ['arp', 'Arpegio'], ['seqarp', 'Arpegiador'], ['triad', 'Tríada'],
        ['roll', 'Piano roll'], ['bass', 'Bajo'], ['preview', 'Preview'],
        ['drums', 'Batería']
      ];
      const FX_GROUPS = [
        ['Distorsión', [
          ['dist', 'Mezcla', 0, 1, 0.01],
          ['drive', 'Ganancia', 0, 10, 0.1],
          ['tone', 'Tono', 0, 1, 0.01]
        ]],
        ['Chorus', [
          ['chorus', 'Mezcla', 0, 1, 0.01],
          ['rate', 'Velocidad', 0.1, 4, 0.05],
          ['depth', 'Profundidad', 0, 1, 0.01]
        ]],
        ['Compresor', [
          ['threshold', 'Umbral (dB)', -60, 0, 1],
          ['ratio', 'Ratio', 1, 20, 0.5]
        ]],
        ['Delay', [
          ['delay', 'Mezcla', 0, 1, 0.01],
          ['time', 'Tiempo (s)', 0.02, 1, 0.01],
          ['feedback', 'Repetición', 0, 0.9, 0.01]
        ]],
        ['Reverb', [
          ['rev', 'Mezcla', 0, 1, 0.01],
          ['revSize', 'Tamaño (s)', 0.3, 5, 0.05]
        ]]
      ];
      const FX_EQ = [100, 300, 1000, 3000, 8000];

      function readFx() {
        const p = {};
        document.querySelectorAll('#fxControls input[data-key]').forEach((inp) => {
          p[inp.dataset.key] = Number(inp.value);
        });
        const eq = [];
        document.querySelectorAll('#fxControls input[data-eq]').forEach((inp) => {
          eq.push(Number(inp.value));
        });
        p.eq = eq;
        return p;
      }

      function writeFx() {
        const layer = $('fxLayer').value;
        FxBus.set(layer, readFx());
      }

      function buildFx() {
        const wrap = $('fxControls');
        wrap.textContent = '';
        FX_GROUPS.forEach((g) => {
          const box = document.createElement('div');
          box.className = 'fx-group';
          const h = document.createElement('h3');
          h.textContent = g[0];
          box.appendChild(h);
          g[1].forEach((it) => {
            const lab = document.createElement('label');
            lab.className = 'fx-row';
            const sp = document.createElement('span');
            sp.textContent = it[1];
            const inp = document.createElement('input');
            inp.type = 'range'; inp.min = it[2]; inp.max = it[3]; inp.step = it[4];
            inp.dataset.key = it[0];
            const val = document.createElement('output');
            val.textContent = inp.value;
            inp.addEventListener('input', () => { val.textContent = inp.value; writeFx(); });
            lab.appendChild(sp); lab.appendChild(inp); lab.appendChild(val);
            box.appendChild(lab);
          });
          wrap.appendChild(box);
        });

        const eqBox = document.createElement('div');
        eqBox.className = 'fx-group';
        const eh = document.createElement('h3');
        eh.textContent = 'Ecualizador (dB)';
        eqBox.appendChild(eh);
        FX_EQ.forEach((f, i) => {
          const lab = document.createElement('label');
          lab.className = 'fx-row';
          const sp = document.createElement('span');
          sp.textContent = f + ' Hz';
          const inp = document.createElement('input');
          inp.type = 'range'; inp.min = -12; inp.max = 12; inp.step = 0.5;
          inp.dataset.eq = String(i);
          const val = document.createElement('output');
          val.textContent = '0';
          inp.addEventListener('input', () => { val.textContent = inp.value; writeFx(); });
          lab.appendChild(sp); lab.appendChild(inp); lab.appendChild(val);
          eqBox.appendChild(lab);
        });
        wrap.appendChild(eqBox);

        const irBox = document.createElement('div');
        irBox.className = 'fx-group';
        const irh = document.createElement('h3');
        irh.textContent = 'Cabinete (IR)';
        irBox.appendChild(irh);
        const irRow = document.createElement('div');
        irRow.className = 'row';
        const irInput = document.createElement('input');
        irInput.type = 'file'; irInput.accept = 'audio/*'; irInput.hidden = true;
        irInput.id = 'fxIrFile';
        const irBtn = document.createElement('button');
        irBtn.type = 'button'; irBtn.className = 'ghost-btn sm'; irBtn.textContent = 'Cargar IR';
        const irClear = document.createElement('button');
        irClear.type = 'button'; irClear.className = 'ghost-btn sm'; irClear.textContent = 'Quitar';
        const irInfo = document.createElement('span');
        irInfo.className = 'hint'; irInfo.id = 'fxIrInfo';
        irRow.appendChild(irInput); irRow.appendChild(irBtn); irRow.appendChild(irClear); irRow.appendChild(irInfo);
        irBox.appendChild(irRow);
        wrap.appendChild(irBox);

        irBtn.addEventListener('click', () => irInput.click());
        irClear.addEventListener('click', () => {
          const layer = $('fxLayer').value;
          if (window.AudioEngine && AudioEngine.ensure) AudioEngine.ensure();
          if (FxBus.ensure) FxBus.ensure(AudioEngine.getContext(), AudioEngine.getMaster(), layer);
          FxBus.clearIR(layer);
          irInfo.textContent = 'sin IR';
        });
        irInput.addEventListener('change', (e) => {
          const f = e.target.files && e.target.files[0];
          if (!f) return;
          const layer = $('fxLayer').value;
          if (window.AudioEngine) { AudioEngine.ensure(); FxBus.ensure(AudioEngine.getContext(), AudioEngine.getMaster(), layer); }
          f.arrayBuffer().then((buf) => FxBus.loadIR(layer, buf)).then((dur) => {
            irInfo.textContent = 'IR cargado · ' + (dur ? dur.toFixed(2) + ' s' : 'ok');
          }).catch(() => { irInfo.textContent = 'no se pudo cargar'; });
          e.target.value = '';
        });
      }

      function loadFx() {
        const layer = $('fxLayer').value;
        const p = FxBus.get(layer) || FxBus.defaults();
        document.querySelectorAll('#fxControls input[data-key]').forEach((inp) => {
          const v = p[inp.dataset.key];
          if (v != null) { inp.value = String(v); inp.nextElementSibling.textContent = inp.value; }
        });
        const irInfo = $('fxIrInfo');
        if (irInfo) irInfo.textContent = (FxBus.hasIR && FxBus.hasIR(layer)) ? 'IR cargado' : 'sin IR';
        document.querySelectorAll('#fxControls input[data-eq]').forEach((inp, i) => {
          const v = (p.eq && p.eq[i] != null) ? p.eq[i] : 0;
          inp.value = String(v);
          inp.nextElementSibling.textContent = inp.value;
        });
      }

      FX_LAYERS.forEach((L) => {
        const o = document.createElement('option');
        o.value = L[0]; o.textContent = L[1];
        $('fxLayer').appendChild(o);
      });
      $('fxLayer').addEventListener('change', loadFx);
      $('fxReset').addEventListener('click', () => {
        const layer = $('fxLayer').value;
        FxBus.set(layer, FxBus.defaults());
        loadFx();
      });
      buildFx();
      loadFx();
    }

    if ($('inDevice')) {
      let inStream = null, inSrc = null, inGain = null, inActive = false;

      function fillInLayers() {
        const src = $('fxLayer');
        if (!src) return;
        const dst = $('inLayer');
        Array.from(src.options).forEach((o) => {
          const n = document.createElement('option');
          n.value = o.value; n.textContent = o.textContent;
          dst.appendChild(n);
        });
        dst.value = 'guitar';
      }

      function inStop() {
        if (inSrc) { try { inSrc.disconnect(); } catch (e) {} inSrc = null; }
        if (inGain) { try { inGain.disconnect(); } catch (e) {} inGain = null; }
        if (inStream) { inStream.getTracks().forEach((t) => t.stop()); inStream = null; }
        inActive = false;
        $('inToggle').textContent = 'Activar';
        $('inStatus').textContent = 'detenida';
      }

      async function inStart() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          $('inStatus').textContent = 'Este navegador no permite entrada de audio';
          return;
        }
        const A = window.AudioEngine;
        if (!A) { $('inStatus').textContent = 'Audio no iniciado'; return; }
        const ctx = A.getContext();
        const master = A.getMaster();
        const layer = $('inLayer').value || 'guitar';
        const devId = $('inDevice').value;
        const cons = { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, latency: { ideal: 0.01 }, sampleRate: 48000 } };
        if (devId) cons.audio.deviceId = { exact: devId };
        inStream = await navigator.mediaDevices.getUserMedia(cons);
        inSrc = ctx.createMediaStreamSource(inStream);
        inGain = ctx.createGain();
        inGain.gain.value = Number($('inGain').value) || 1;
        inSrc.connect(inGain);
        let dest = master;
        if (window.FxBus && FxBus.input) {
          try { dest = FxBus.input(ctx, master, layer); } catch (e) { dest = master; }
        }
        inGain.connect(dest);
        inActive = true;
        $('inToggle').textContent = 'Detener';
        const lat = ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000;
        $('inStatus').textContent = 'activa · ' + layer + (lat > 0.5 ? ' · latencia de audio ≈ ' + lat.toFixed(0) + ' ms' : '');
      }

      function inRefresh() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
        navigator.mediaDevices.enumerateDevices().then((devs) => {
          const sel = $('inDevice');
          const cur = sel.value;
          sel.textContent = '';
          const list = devs.filter((d) => d.kind === 'audioinput');
          list.forEach((d, i) => {
            const o = document.createElement('option');
            o.value = d.deviceId;
            o.textContent = d.label || ('Entrada ' + (i + 1));
            sel.appendChild(o);
          });
          if (!list.length) {
            const o = document.createElement('option');
            o.value = ''; o.textContent = 'Sin entradas';
            sel.appendChild(o);
          }
          if (cur) sel.value = cur;
        }).catch(() => {});
      }

      $('inToggle').addEventListener('click', () => {
        if (inActive) inStop();
        else inStart().catch((err) => {
          $('inStatus').textContent = (err && err.name === 'NotAllowedError')
            ? 'Permiso denegado' : ((err && err.message) || 'No se pudo abrir');
          $('inToggle').textContent = 'Activar';
        });
      });
      $('inRefresh').addEventListener('click', inRefresh);
      $('inGain').addEventListener('input', (e) => {
        if (inGain) inGain.gain.value = Number(e.target.value) || 0;
      });
      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', inRefresh);
      }
      fillInLayers();
      inRefresh();
      $('inStatus').textContent = 'detenida';
    }

    if ($('midiInListen')) {
      $('midiInListen').addEventListener('change', (e) => {
        state.midiInListen = !!e.target.checked;
        state.midiInNotes = {};
        if (state.midiInListen) {
          MIDI.onInput(handleMidiIn);
          if (!MIDI.enabled) flash(t('midi.inNeedEnable'));
        }
        const el = $('midiInInfo');
        if (el) el.textContent = t('midi.inIdle');
      });
    }

    if ($('webRemote')) {
      $('webRemote').addEventListener('change', (e) => { state.webRemote = !!e.target.checked; });
    }
    if ($('webRemoteUrl')) {
      $('webRemoteUrl').value = state.webRemoteUrl;
      $('webRemoteUrl').addEventListener('change', (e) => {
        state.webRemoteUrl = e.target.value.trim();
      });
    }
    if ($('webTest')) {
      $('webTest').addEventListener('click', () => {
        if (!state.webRemote) { flash(t('midi.needWeb')); return; }
        remotePlay(0, false);
        flash(t('midi.webSent'));
      });
    }

    if ($('mmcOffset')) {
      $('mmcOffset').value = String(state.mmcOffsetMs);
      $('mmcOffset').addEventListener('change', (e) => {
        const v = Number(e.target.value);
        state.mmcOffsetMs = isFinite(v) ? v : 0;
      });
    }

    if ($('mmcPlayOn')) {
      $('mmcPlayOn').addEventListener('change', (e) => { state.mmcPlayOn = e.target.value; });
      $('mmcPlayOn').value = state.mmcPlayOn;
    }
    if ($('mmcRecOn')) {
      $('mmcRecOn').addEventListener('change', (e) => { state.mmcRecOn = e.target.value; });
      $('mmcRecOn').value = state.mmcRecOn;
    }

    if ($('mmcTest')) {
      $('mmcTest').addEventListener('click', () => {
        if (!MIDI.enabled) { flash(t('midi.needEnable')); return; }
        if (!MIDI.sysex) { flash(t('midi.noSysex')); return; }
        if (MIDI.send) {
          MIDI.send([0xF0, 0x7F, 0x7F, 0x06, 0x02, 0x01, 0x00, 0x00, 0x00, 0x00, 0xF7]);
          flash(t('midi.mmcSent'));
        }
      });
    }

    if ($('rollPlay')) $('rollPlay').addEventListener('click', rollPlay);
    if ($('rollLoop')) {
      $('rollLoop').addEventListener('click', () => {
        rollLoopOn = !rollLoopOn;
        state.rollLoop = rollLoopOn;
        $('rollLoop').classList.toggle('is-active', rollLoopOn);
        $('rollLoop').setAttribute('aria-pressed', rollLoopOn ? 'true' : 'false');
        if (rollLoopOn && rollPlaying) scheduleRollLoop();
        else clearRollLoop();
      });
    }
    if ($('rollToFree')) $('rollToFree').addEventListener('click', rollToFree);
    ['rollCanvas', 'rollLen'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('change', renderRoll);
    });

    if ($('audioLoad')) $('audioLoad').addEventListener('click', () => {
      if (!isPro()) { openModal(); return; }
      const inp = $('audioFile');
      if (inp) inp.click();
    });
    if ($('audioFile')) $('audioFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) loadAudioFile(f);
    });
    if ($('audioClear')) $('audioClear').addEventListener('click', clearAudio);
    ['audioOffset', 'audioVol'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener('input', () => {
        if (!state.audio) return;
        if (id === 'audioOffset') state.audio.offset = Number(el.value) || 0;
        if (id === 'audioVol') state.audio.volume = (Number(el.value) || 0) / 100;
        idbGet('track').then((saved) => {
          if (!saved) return;
          saved.offset = state.audio.offset;
          saved.volume = state.audio.volume;
          return idbSet('track', saved);
        }).catch(() => {});
        renderTimeline();
      });
    });

    if ($('tlPlay')) $('tlPlay').addEventListener('click', playSequence);
    if ($('tlHome')) $('tlHome').addEventListener('click', goToSequenceStart);

    if ($('capStart')) $('capStart').addEventListener('click', startCapture);
    if ($('capStop')) $('capStop').addEventListener('click', stopCapture);
    if ($('capBpm')) $('capBpm').value = String(Math.round(A.Settings.bpm) || 96);
    if ($('capMeter')) $('capMeter').value = String(state.beatsPerBar || 4);

    ['stepMeter', 'stepBpm', 'stepDur'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('change', applyStepEdit);
    });

    if ($('chordPasteLoad')) {
      $('chordPasteLoad').addEventListener('click', () => {
        importChordText($('chordPaste').value, 'replace');
      });
    }
    if ($('chordPasteReplace')) {
      $('chordPasteReplace').addEventListener('click', () => {
        importChordText($('chordPaste').value, 'chords');
      });
    }
    if ($('chordPasteAppend')) {
      $('chordPasteAppend').addEventListener('click', () => {
        importChordText($('chordPaste').value, 'append');
      });
    }
    const pasteBox = document.querySelector('.chord-paste');
    if (pasteBox) {
      pasteBox.addEventListener('click', (e) => {
        if (!isPro() && e.target.closest('summary')) {
          e.preventDefault();
          openModal();
        }
      });
    }

    $('seqDock').addEventListener('click', () => {
      applySeqDock(state.seqDock === 'top' ? 'side' : 'top');
    });
    $('seqLoop').addEventListener('click', () => {
      state.seqLoop = !state.seqLoop;
      $('seqLoop').classList.toggle('is-active', state.seqLoop);
      $('seqLoop').setAttribute('aria-pressed', state.seqLoop ? 'true' : 'false');
    });

    $('drumLen').addEventListener('change', (e) => {
      setDrumLength(parseInt(e.target.value, 10) || 16);
    });
    $('drumSpeed').addEventListener('click', () => {
      state.drums.speed = state.drums.speed === 1 ? 2 : 1;
      updateDrumControls();
      if (state.drumAudition) { toggleDrumAudition(); toggleDrumAudition(); }
    });
    $('drumPlay').addEventListener('click', toggleDrumAudition);
    if ($('drumCopy')) $('drumCopy').addEventListener('click', copyDrums);
    if ($('stepPasteDrum')) $('stepPasteDrum').addEventListener('click', pasteDrumsToStep);
    if ($('escacRun')) {
      const ESC_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
      const ESC_TOK = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      const ESC_ES = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11 };

      function escacTokenPc(tok) {
        const t = String(tok || '').trim().replace(/\u266f/g, '#').replace(/\u266d/g, 'b');
        if (!t) return null;
        let m = /^(do|re|mi|fa|sol|la|si)([#b]?)(-?\d+)?$/i.exec(t);
        if (m) {
          let pc = ESC_ES[m[1].toLowerCase()];
          if (m[2] === '#') pc += 1; else if (m[2] === 'b') pc -= 1;
          return T.mod12(pc);
        }
        m = /^([A-Ga-g])([#b]?)(-?\d+)?$/.exec(t);
        if (m) {
          let pc = ESC_PC[m[1].toUpperCase()];
          if (m[2] === '#') pc += 1; else if (m[2] === 'b') pc -= 1;
          return T.mod12(pc);
        }
        return null;
      }

      function escacPcs(text) {
        const pcs = [];
        String(text || '').split(/[\s,]+/).forEach((tok) => {
          const pc = escacTokenPc(tok);
          if (pc != null) pcs.push(pc);
        });
        return T.sortPcs(pcs);
      }

      function escacFill(pcs) {
        $('escacNotes').value = pcs.map((p) => ESC_TOK[p]).join(' ');
      }

      function escacApply(root, type) {
        if (state.seqPlaying) stopSequence();
        const base = PICKER_BASE + root;
        state.notes = new Set(type.intervals.map((iv) => base + iv));
        state.root = root;
        state.explicitType = type.id;
        state.scaleManual = false;
        render();
        previewChord();
      }

      function escacRun() {
        const pcs = escacPcs($('escacNotes').value);
        const out = $('escacOut');
        out.textContent = '';
        if (!pcs.length) {
          out.textContent = 'Escribí notas (C E G, A C E...) o usá los botones de arriba.';
          return;
        }
        const sc = selectedScale();
        const keyPcs = sc ? new Set(T.scaleNotes(state.scaleRoot, sc)) : null;
        const inKey = $('escacInKey').checked && !!keyPcs;
        const keyCtx = (sc && keyPcs) ? H.keyContext(state.scaleRoot, sc, true) : null;

        const cands = [];
        for (let root = 0; root < 12; root++) {
          T.CHORD_TYPES.forEach((type) => {
            const cp = type.intervals.map((iv) => T.mod12(root + iv));
            const set = new Set(cp);
            let covered = 0;
            pcs.forEach((p) => { if (set.has(p)) covered++; });
            if (!covered) return;
            if (inKey && !cp.every((p) => keyPcs.has(p))) return;
            const extras = cp.filter((p) => pcs.indexOf(p) === -1).length;
            let degree = -1, roman = '', func = '';
            if (keyCtx) {
              const ch = H.chordFromIntervals(root, type.intervals);
              degree = H.degreeOfChord(keyCtx, ch);
              if (degree >= 0) {
                roman = H.romanFor(degree, ch, type.intervals.length > 3);
                func = H.functionOf(degree);
              }
            }
            cands.push({ root: root, type: type, covered: covered, extras: extras, degree: degree, roman: roman, func: func });
          });
        }
        cands.sort((a, b) => {
          if (b.covered !== a.covered) return b.covered - a.covered;
          if (a.extras !== b.extras) return a.extras - b.extras;
          const ka = a.type.intervals.length, kb = b.type.intervals.length;
          if (ka !== kb) return ka - kb;
          return a.root - b.root;
        });

        const top = cands.slice(0, 24);
        if (!top.length) {
          out.textContent = 'Ningún acorde contiene esas notas en esta tonalidad. Probá desmarcar "Solo en la tonalidad".';
          $('escacInfo').textContent = pcs.length + ' notas';
          return;
        }
        $('escacInfo').textContent = pcs.length + ' notas · ' + cands.length + ' acordes';

        top.forEach((c) => {
          const row = document.createElement('div');
          row.className = 'escac-row';
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'escac-pick';
          const sym = document.createElement('strong');
          sym.textContent = T.chordSymbol(c.root, c.type);
          const meta = document.createElement('span');
          meta.className = 'escac-meta';
          meta.textContent = c.covered + '/' + pcs.length + ' notas' + (c.extras ? ' · +' + c.extras : '') +
            (c.roman ? ' · ' + c.roman + (c.func ? ' (' + c.func + ')' : '') : '');
          b.appendChild(sym);
          b.appendChild(meta);
          b.addEventListener('click', () => escacApply(c.root, c.type));
          row.appendChild(b);
          out.appendChild(row);
        });
      }

      $('escacRun').addEventListener('click', escacRun);
      $('escacNotes').addEventListener('keydown', (e) => { if (e.key === 'Enter') escacRun(); });
      $('escacFromStep').addEventListener('click', () => {
        const pcs = T.sortPcs(notesSorted().map((m) => T.mod12(m)));
        escacFill(pcs);
        escacRun();
      });
      $('escacFromScale').addEventListener('click', () => {
        const sc = selectedScale();
        if (!sc) {
          if ($('escacOut')) $('escacOut').textContent = 'No hay una escala seleccionada en la tarjeta Escala.';
          return;
        }
        const pcs = T.sortPcs(T.scaleNotes(state.scaleRoot, sc));
        escacFill(pcs);
        escacRun();
      });
      if (notesSorted().length) {
        escacFill(T.sortPcs(notesSorted().map((m) => T.mod12(m))));
      }
    }

    if ($('seqCountIn')) {
      $('seqCountIn').addEventListener('click', () => {
        state.countIn = !state.countIn;
        $('seqCountIn').classList.toggle('is-active', state.countIn);
        $('seqCountIn').setAttribute('aria-pressed', state.countIn ? 'true' : 'false');
        /* La cuenta de entrada también quita la selección del paso:
           sin paso activo, la tarjeta Acorde y la grilla vuelven a "preview". */
        if (state.activeStep >= 0) {
          state.activeStep = -1;
          renderSteps();
          renderStepEditor();
          updateEditUI();
          flash(t('chord.deselected'));
        }
      });
    }

    $('drumClear').addEventListener('click', () => {
      state.drums.rows.forEach((row) => row.fill(0));
      syncDrums();
    });

    $('drumVol').addEventListener('input', (e) => {
      state.drumVolume = parseFloat(e.target.value);
      A.setDrumVolume(state.drumVolume);
    });

    $('drumMute').addEventListener('click', () => {
      state.drumMuted = !state.drumMuted;
      $('drumMute').classList.toggle('is-active', state.drumMuted);
      $('drumMute').setAttribute('aria-pressed', state.drumMuted ? 'true' : 'false');
      if (state.drumMuted && state.drumAudition) toggleDrumAudition();
    });

    $('metroVol').addEventListener('input', (e) => {
      A.configure({ clickVolume: parseFloat(e.target.value) * 0.35 });
    });

    $('bassOn').addEventListener('change', (e) => {
      state.bass.enabled = e.target.checked;
      if (!state.bass.enabled) stopBass();
    });
    $('bassWave').addEventListener('change', (e) => {
      state.bass.waveform = e.target.value;
      syncBassOptions();
    });
    $('bassVol').addEventListener('input', (e) => {
      state.bass.volume = parseFloat(e.target.value);
      syncBassOptions();
    });
    $('bassFigure').addEventListener('change', (e) => {
      state.bass.figure = parseFloat(e.target.value) || 1;
    });
    $('bassLength').addEventListener('change', (e) => {
      state.bass.length = parseFloat(e.target.value) || 1;
    });

    $('cancelEdit').addEventListener('click', cancelEdit);

    function setScaleBase(base) {
      state.scaleBase = base;
      state.scaleOmit = new Set();
      if (base === 'notes') {
        /* arranca con las notas del acorde, pero todas son libres */
        state.scaleProbe = new Set(notesSorted().slice());
      } else {
        state.scaleProbe = new Set();
      }
      $('scaleModeChord').classList.toggle('is-active', base === 'chord');
      $('scaleModeNotes').classList.toggle('is-active', base === 'notes');
      render();
    }

    if ($('scaleModeChord')) $('scaleModeChord').addEventListener('click', () => setScaleBase('chord'));
    if ($('scaleModeNotes')) $('scaleModeNotes').addEventListener('click', () => setScaleBase('notes'));

    /* Zoom de los diapasones: chico (más trastes) / normal / grande */
    (function () {
      const ZOOM = [
        { cls: 'gtr-z0', frets: 24 },
        { cls: 'gtr-z1', frets: 19 },
        { cls: 'gtr-z2', frets: 15 }
      ];
      function applyZoom() {
        const card = document.querySelector('[data-card="guitar"]');
        if (!card) return;
        ZOOM.forEach((z) => card.classList.remove(z.cls));
        const z = ZOOM[Math.max(0, Math.min(ZOOM.length - 1, state.gtrZoom))];
        card.classList.add(z.cls);
        state.gtrFrets = z.frets;
        renderGuitar();
        const out = $('gtrZoomOut'), inn = $('gtrZoomIn');
        if (out) out.disabled = state.gtrZoom <= 0;
        if (inn) inn.disabled = state.gtrZoom >= ZOOM.length - 1;
      }
      if ($('gtrZoomOut')) $('gtrZoomOut').addEventListener('click', () => {
        state.gtrZoom = Math.max(0, state.gtrZoom - 1);
        applyZoom();
      });
      if ($('gtrZoomIn')) $('gtrZoomIn').addEventListener('click', () => {
        state.gtrZoom = Math.min(2, state.gtrZoom + 1);
        applyZoom();
      });
      applyZoom();
    })();

    if ($('gtrLabels')) {
      $('gtrLabels').addEventListener('click', () => {
        state.gtrLabels = state.gtrLabels === 'notes' ? 'deg' : 'notes';
        $('gtrLabels').textContent = state.gtrLabels === 'notes' ? t('guitar.notes') : t('guitar.labels');
        render();
      });
    }

    $('scaleClearProbe').addEventListener('click', () => {
      state.scaleProbe = new Set();
      state.scaleOmit = new Set();
      state.scalePicked = false;
      state.scaleManual = false;
      state.scaleId = null;
      state.scaleRoot = 0;
      state.scalePcs = new Set();
      if (state.scalePlaying) stopScale();
      if (state.scaleAuto) state.scaleAuto = false;
      render();
      syncScaleBrowser();
    });

    $('chordVol').addEventListener('input', (e) => {
      state.chordVolume = parseFloat(e.target.value);
      A.setLayerOptions('chord', { gain: state.chordVolume });
    });

    $('scalePattern').addEventListener('change', (e) => {
      state.scalePattern = e.target.value;
      if (state.scalePlaying) { stopScale(); playScale(); }
    });

    $('arpPlay').addEventListener('click', playArp);
    $('seqarpPlay').addEventListener('click', playSeqArp);
    $('seqarpClear').addEventListener('click', () => {
      state.seqArp.cells = {};
      seqArpSig = '';
      maybeRenderSeqArp();
      if (state.seqArpPlaying) stopSeqArp();
    });
    $('seqarpVol').addEventListener('input', (e) => {
      state.seqArp.volume = parseFloat(e.target.value);
      A.setLayerOptions('seqarp', { gain: state.seqArp.volume });
    });

    $('seqarpAuto').addEventListener('click', () => {
      state.seqArp.auto = !state.seqArp.auto;
      updateSeqArpBtn();
    });

    $('seqarpSpeed').addEventListener('click', () => {
      const idx = [1, 2, 4].indexOf(state.seqArp.speed);
      state.seqArp.speed = [1, 2, 4][(idx + 1) % 3];
      updateSeqArpBtn();
      if (state.seqArpPlaying) { stopSeqArp(); playSeqArp(); }
    });
    $('seqarpCols').addEventListener('change', (e) => {
      state.seqArp.cols = parseInt(e.target.value, 10) || 16;
      seqArpSig = '';
      maybeRenderSeqArp();
      if (state.seqArpPlaying) { stopSeqArp(); playSeqArp(); }
    });
    $('selClear').addEventListener('click', () => {
      state.arp = null;
      state.triad = null;
      state.scaleManual = false;
      state.scaleProbe = new Set();
      state.scaleOmit = new Set();
      state.scalePicked = false;
      state.scaleId = null;
      state.scalePcs = new Set();
      if (state.scalePlaying) stopScale();
      render();
      updateTriadBtn();
    });

    $('triadPlay').addEventListener('click', playTriad);
    $('triadSpeed').addEventListener('click', () => {
      const idx = [1, 2, 4].indexOf(state.triadSpeed);
      state.triadSpeed = [1, 2, 4][(idx + 1) % 3];
      updateTriadBtn();
      if (state.triadPlaying) { stopTriad(); playTriad(); }
    });
    $('triadLoop').addEventListener('click', () => {
      state.triadLoop = !state.triadLoop;
      updateTriadBtn();
    });
    $('triadAuto').addEventListener('click', () => {
      state.triadAuto = !state.triadAuto;
      updateTriadBtn();
    });
    $('triadOctDown').addEventListener('click', () => {
      state.triadOctave = Math.max(-1, Math.min(1, (state.triadOctave || 0) - 1));
      updateTriadBtn();
      if (state.triadPlaying) { stopTriad(); playTriad(); }
    });
    $('triadOctUp').addEventListener('click', () => {
      state.triadOctave = Math.max(-1, Math.min(1, (state.triadOctave || 0) + 1));
      updateTriadBtn();
      if (state.triadPlaying) { stopTriad(); playTriad(); }
    });

    $('arpLoop').addEventListener('click', () => {
      state.arpLoop = !state.arpLoop;
      updateArpBtn();
    });

    $('arpAuto').addEventListener('click', () => {
      state.arpAuto = !state.arpAuto;
      updateArpBtn();
    });

    $('arpOctDown').addEventListener('click', () => {
      state.arpOctave = Math.max(-1, Math.min(1, (state.arpOctave || 0) - 1));
      updateArpBtn();
      if (state.arpPlaying) { stopArp(); playArp(); }
    });

    $('arpOctUp').addEventListener('click', () => {
      state.arpOctave = Math.max(-1, Math.min(1, (state.arpOctave || 0) + 1));
      updateArpBtn();
      if (state.arpPlaying) { stopArp(); playArp(); }
    });

    $('arpSpeed').addEventListener('click', () => {
      const idx = [1, 2, 4].indexOf(state.arpSpeed);
      state.arpSpeed = [1, 2, 4][(idx + 1) % 3];
      updateArpBtn();
      if (state.arpPlaying) { stopArp(); playArp(); }
    });

    $('scaleSeed').addEventListener('click', () => {
      state.scaleSeed = Math.floor(Math.random() * 1000000);
      if (state.scalePlaying) { stopScale(); playScale(); }
    });

    $('bassOctDown').addEventListener('click', () => {
      state.bass.octave = Math.max(-1, Math.min(1, (state.bass.octave || 0) - 1));
      $('bassOctDown').classList.toggle('is-active', state.bass.octave < 0);
      $('bassOctUp').classList.toggle('is-active', state.bass.octave > 0);
    });
    $('bassOctUp').addEventListener('click', () => {
      state.bass.octave = Math.max(-1, Math.min(1, (state.bass.octave || 0) + 1));
      $('bassOctDown').classList.toggle('is-active', state.bass.octave < 0);
      $('bassOctUp').classList.toggle('is-active', state.bass.octave > 0);
    });

    if ($('suggLevel')) {
      $('suggLevel').value = state.suggLevel || 'intermediate';
      $('suggLevel').addEventListener('change', (e) => {
        state.suggLevel = e.target.value;
        renderSuggestions();
      });
    }

    $('suggAuto').addEventListener('click', () => {
      if (state.suggAuto) {
        const key = suggestionKey();
        if (key) { state.suggRoot = key.root; state.suggScaleId = key.scale.id; }
        state.suggAuto = false;
      } else {
        state.suggAuto = true;
      }
      suggSig = '';
      render();
    });
    $('suggRoot').addEventListener('change', (e) => {
      state.suggAuto = false;
      state.suggRoot = parseInt(e.target.value, 10) || 0;
      suggSig = '';
      render();
    });
    $('suggScale').addEventListener('change', (e) => {
      state.suggAuto = false;
      state.suggScaleId = e.target.value;
      suggSig = '';
      render();
    });

    $('scaleAuto').addEventListener('click', () => {
      state.scaleAutoplay = !state.scaleAutoplay;
      updateScaleControls();
    });

    $('metroBtn').addEventListener('click', cycleMetronome);
    $('metroMidiBtn').addEventListener('click', () => {
      state.metroMidi = !state.metroMidi;
      updateMetroMidiUI();
      saveMeter();
    });
    $('metroNote').addEventListener('change', (e) => {
      const n = Math.max(0, Math.min(127, Math.round(Number(e.target.value) || 0)));
      state.metroNote = n;
      e.target.value = String(n);
      saveMeter();
    });
    $('metroHalf').addEventListener('click', toggleMetroHalf);

    $('exportBtn').addEventListener('click', exportSequence);
    $('importBtn').addEventListener('click', () => $('importFile').click());
    $('importFile').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importSequence(file);
      e.target.value = '';
    });

    $('bpm').addEventListener('input', (e) => setBpm(e.target.value));
    $('bpmNum').addEventListener('change', (e) => setBpm(e.target.value));

    $('waveform').addEventListener('change', (e) => A.configure({ waveform: e.target.value }));
    $('volume').addEventListener('input', (e) => A.configure({ volume: parseFloat(e.target.value) }));

    $('attack').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      A.configure({ attack: v });
      $('attackOut').textContent = Math.round(v * 1000) + ' ms';
    });
    $('decay').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      A.configure({ decay: v });
      $('decayOut').textContent = Math.round(v * 1000) + ' ms';
    });
    $('sustain').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      A.configure({ sustain: v });
      $('sustainOut').textContent = Math.round(v * 100) + '%';
    });
    $('release').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      A.configure({ release: v });
      $('releaseOut').textContent = Math.round(v * 1000) + ' ms';
    });
    $('strum').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      A.configure({ strum: v });
      $('strumOut').textContent = Math.round(v * 1000) + ' ms';
    });

    /* ---------- Modal / desbloqueo ---------- */
    $('donateBtn').addEventListener('click', openModal);
    $('modalClose').addEventListener('click', closeModal);
    $('modalLater').addEventListener('click', closeModal);
    document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeModal));
    $('unlockForm').addEventListener('submit', (e) => {
      e.preventDefault();
      tryUnlock($('unlockInput').value);
    });

    const buy = $('buyLink');
    if (buy) {
      if (PAYPAL_LINK) {
        buy.href = PAYPAL_LINK;
        buy.hidden = false;
      } else {
        buy.hidden = true;
      }
    }

    /* ---------- MIDI ---------- */
    $('midiEnable').addEventListener('click', async () => {
      if (!isPro()) { openModal(); return; }
      const status = $('midiStatus');
      try {
        const list = await MIDI.enable();
        fillMidiOutputs(list);
        status.textContent = list.length ? t('midi.statusActive', { n: list.length }) : t('midi.statusNoDevices');
        updateMidiPill();
      } catch (err) {
        status.textContent = t('midi.statusError', { err: err && err.message ? err.message : err });
      }
    });

    $('midiOut').addEventListener('change', (e) => {
      MIDI.select(e.target.value);
      updateMidiPill();
    });

    MIDI.onStateChange = (list) => {
      fillMidiOutputs(list);
      updateMidiPill();
    };

    /* ---------- Teclado ---------- */
    window.addEventListener('keydown', (e) => {
      /* Piano por teclado de PC (solo si el botón está activo) */
      if (state.kbPiano && !(state.capture && state.capture.active)) {
        const tagK = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const typingK = tagK === 'input' || tagK === 'textarea' || tagK === 'select'
          || (e.target && e.target.isContentEditable);
        if (!typingK && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const k = String(e.key || '').toLowerCase();
          if (k === 'a') { e.preventDefault(); shiftKbOctave(-1); return; }
          if (k === 'k') { e.preventDefault(); shiftKbOctave(1); return; }
          if (KB_MAP[k] != null) {
            e.preventDefault();
            if (e.repeat) return;
            playKbNote(KB_MAP[k]);
            return;
          }
        }
      }

      /* Atajos de duración sobre el acorde seleccionado */
      if (!state.capture || !state.capture.active) {
        const tag2 = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const typing2 = tag2 === 'input' || tag2 === 'textarea' || tag2 === 'select'
          || (e.target && e.target.isContentEditable);
        if (!typing2 && !e.ctrlKey && !e.metaKey && !e.altKey
            && state.activeStep >= 0 && state.sequence[state.activeStep]) {
          const map = { '1': 1, '2': 0.5, '3': 0.75, '4': 0.25, '0': 2 };
          if (map[e.key] != null) {
            e.preventDefault();
            state.sequence[state.activeStep].bars = map[e.key];
            renderSteps();
            flash(t('step.barsSet', { n: map[e.key] }));
            return;
          }
        }
      }

      /* Teclas C (acorde) y S (escala): play rápido; Home: inicio de la secuencia */
      if (!state.capture || !state.capture.active) {
        const tagC = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const typingC = tagC === 'input' || tagC === 'textarea' || tagC === 'select'
          || (e.target && e.target.isContentEditable);
        if (!typingC && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === 'c' || e.key === 'C') { e.preventDefault(); playChordOnce(); return; }
          if (e.key === 's' || e.key === 'S') { e.preventDefault(); playScale(); return; }
          if (e.key === 'Home') { e.preventDefault(); goToSequenceStart(); return; }
        }
      }

      if ((e.key === 'c' || e.key === 'C') && state.capture && state.capture.active) {
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const typing = tag === 'input' || tag === 'textarea' || tag === 'select'
          || (e.target && e.target.isContentEditable);
        if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          onCaptureTap();
          return;
        }
      }

      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (tag === 'button' && (e.key === ' ' || e.key === 'Enter')) return;

      if (e.key === ' ') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'p' || e.key === 'P') { e.preventDefault(); playSequence(); }
      else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        state.chordLoop = !state.chordLoop;
        const lb = $('chordLoop');
        if (lb) {
          lb.classList.toggle('is-active', state.chordLoop);
          lb.setAttribute('aria-pressed', state.chordLoop ? 'true' : 'false');
        }
        flash(state.chordLoop ? t('msg.loopOn') : t('msg.loopOff'));
      }
      else if (e.key === 'Enter') { e.preventDefault(); addCurrent(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); transpose(1); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); transpose(-1); }
      else if (e.key === 'Escape') {
        if (state.editingIndex != null) cancelEdit();
        mmcStop();
        clearChordClicks();
        clearRollTimers();
        rollPlaying = false;
        if (!state.seqPlaying) stopRollCursorTimer();
        stopAllSound();
        closeModal();
      }
    });
  }

  function syncSearchButtons() {
    document.querySelectorAll('.mini-btn[data-search]').forEach((x) => {
      x.classList.toggle('is-active', x.dataset.search === state.searchMode);
    });
  }

  /* ---------------------------------------------------------------- */
  /* Arranque                                                         */
  /* ---------------------------------------------------------------- */
  function loadFromHash() {
    const hash = location.hash.replace(/^#/, '');
    if (!hash) return false;
    const params = new URLSearchParams(hash);

    if (params.has('lang')) {
      const l = params.get('lang');
      if (l === 'en' || l === 'es') I.setLang(l);
    }

    if (params.has('tune')) {
      const arr = params.get('tune').split(',').map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n));
      if (arr.length >= MIN_STRINGS && arr.length <= MAX_STRINGS) state.guitarTuning = arr.slice();
    }

    if (params.has('modal')) setTimeout(openModal, 400);

    if (params.has('search') && params.get('search') === 'arpeggios') {
      state.searchMode = 'arpeggios';
      syncSearchButtons();
    } else if (params.has('search') && params.get('search') === 'scales') {
      state.searchMode = 'scales';
      syncSearchButtons();
    }

    if (params.has('sections')) {
      state.sections = params.get('sections').split(',').filter((n) => n);
    }

    if (params.has('seq')) {
      params.get('seq').split('|').forEach((part) => {
        const bits = part.split(':');
        const root = parseInt(bits[0], 10);
        const chord = T.CHORDS[bits[1]];
        if (!chord || Number.isNaN(root)) return;
        const rawBars = parseFloat(bits[2]);
        const bars = BARS_CYCLE.indexOf(rawBars) !== -1 ? rawBars : 1;
        const sc = scaleById(bits[3]);
        const fig = parseFloat(bits[4]);
        const beats = BEATS_CYCLE.indexOf(fig) !== -1 ? fig : 4;
        state.sequence.push({
          notes: T.voicingOf(chord).map((iv) => PICKER_BASE + mod12(root) + iv),
          symbol: T.chordSymbol(mod12(root), chord),
          name: T.esName(mod12(root)) + ' ' + chord.es,
          root: mod12(root),
          typeId: chord.id,
          bars: bars,
          beats: beats,
          scaleId: sc ? sc.id : null,
          scaleRoot: sc ? mod12(root) : null,
          scaleName: sc ? scaleLabel(sc) : null,
          section: bits[5] || null
        });
      });
      renderSteps();
    }

    if (params.has('gen')) generateSong(true);


    if (params.has('type') && T.CHORDS[params.get('type')]) {
      const root = parseInt(params.get('root'), 10);
      $('rootSel').value = String(Number.isNaN(root) ? 0 : mod12(root));
      $('typeSel').value = params.get('type');
      applyPicker();
      return true;
    }

    if (params.has('notes')) {
      const notes = params.get('notes').split(',')
        .map((n) => parseInt(n, 10))
        .filter((n) => !Number.isNaN(n) && n > 0 && n < 128);
      if (notes.length) {
        state.notes = new Set(notes);
        state.explicitType = null;
        render();
        return true;
      }
    }
    return false;
  }

  function init() {
    /* idioma guardado (o el de la URL) */
    let savedLang = 'es';
    try { savedLang = localStorage.getItem(LANG_KEY) || 'es'; } catch (e) { /* noop */ }
    const hashLang = (location.hash.match(/lang=(en|es)/) || [])[1];
    if (hashLang) savedLang = hashLang;
    I.setLang(savedLang);

    buildPickers();
    buildScaleSelects();
    populateSuggSelects();
    populateChannels();
    bindControls();
    loadTuning();
    updateLockUI();
    updateMidiPill();

    setBpm(A.Settings.bpm);

    loadFromHash();

    if (!state.notes.size) {
      state.notes = new Set([48, 52, 55]);
      state.root = 0;
      state.explicitType = 'maj';
    }

    document.querySelectorAll('.lang-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.lang === I.getLang());
    });
    I.apply();
    syncSearchButtons();
    updateMetroBtn();
    updateScaleControls();
    renderDrums();
    A.setDrumVolume(state.drumVolume);
    A.configure({ clickVolume: 0.45 * 0.35 });
    A.setLayerOptions('chord', { gain: state.chordVolume });
    updateArpBtn();
    updateTriadBtn();
    syncBassOptions();
    render();
    updateEditUI();
    updateSeqFile();
    loadFree();
    renderFreeGrid();
    renderFreeInfo();
    loadMeter();
    setMeter(state.beatsPerBar);
    updateMetroMidiUI();
    buildCardNav();

    applySeqDock((() => {
      try { return localStorage.getItem(SEQ_DOCK_KEY) || 'side'; } catch (e) { return 'side'; }
    })());
    setTimeout(() => { revalidateLicense(); }, 1500);
    initCardLayout();
    updateGuitarInfo();
    startDonateTimer();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
