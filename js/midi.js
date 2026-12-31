/* =====================================================================
   midi.js — Salida MIDI (Web MIDI API) multicanal.

   Cada capa de la app (acorde, escala, bajo, batería) puede salir por su
   propio canal. Las notas se agrupan por canal para poder detener una
   capa sin cortar las demás.
   ===================================================================== */
(function (global) {
  'use strict';

  let access = null;
  let output = null;
  let enabled = false;
  let sysexOk = false;
  let onStateChange = null;

  const held = new Map();   // "canal:nota" -> { note, ch }
  const timers = new Set();
  const chanTimers = new Map(); // canal -> Set(ids)

  function addTimer(ch, fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      const set = chanTimers.get(ch);
      if (set) set.delete(id);
      fn();
    }, Math.max(0, ms));
    timers.add(id);
    if (ch) {
      let set = chanTimers.get(ch);
      if (!set) { set = new Set(); chanTimers.set(ch, set); }
      set.add(id);
    }
    return id;
  }

  function clearChannelTimers(ch) {
    const set = chanTimers.get(ch);
    if (!set) return;
    set.forEach((id) => {
      clearTimeout(id);
      timers.delete(id);
    });
    set.clear();
    chanTimers.delete(ch);
  }

  const supported = () => typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
  const chMask = (ch) => (Math.max(1, Math.min(16, ch || 1)) - 1) & 0x0f;

  async function enable() {
    if (!supported()) throw new Error('Este navegador no soporta Web MIDI');
    /* MMC viaja como SysEx: hay que pedir ese permiso explícitamente.
       Si el usuario lo niega, se sigue sin SysEx. */
    try {
      access = await navigator.requestMIDIAccess({ sysex: true });
      sysexOk = true;
    } catch (e) {
      access = await navigator.requestMIDIAccess({ sysex: false });
      sysexOk = false;
    }
    enabled = true;
    bindInputs();
    access.onstatechange = () => {
      bindInputs();
      if (onStateChange) onStateChange(outputs());
    };
    const list = outputs();
    if (!output && list.length) output = list[0];
    if (onStateChange) onStateChange(list);
    return list;
  }

  function outputs() {
    if (!access) return [];
    return Array.from(access.outputs.values());
  }

  function select(id) {
    if (!access) return null;
    output = id ? access.outputs.get(id) || null : null;
    return output;
  }

  /* ---------- Entrada: notas que llegan del teclado o del DAW ---------- */
  let inputCb = null;

  function onInput(cb) {
    inputCb = cb;
    bindInputs();
  }

  function bindInputs() {
    if (!access || !access.inputs) return;
    access.inputs.forEach((inp) => { inp.onmidimessage = handleInput; });
  }

  function handleInput(ev) {
    const d = ev && ev.data;
    if (!d || d.length < 1) return;

    /* Transporte del DAW: Start / Continue / Stop (0xFA/0xFB/0xFC) */
    if (d[0] === 0xFA) { if (inputCb) inputCb({ type: 'start' }); return; }
    if (d[0] === 0xFB) { if (inputCb) inputCb({ type: 'continue' }); return; }
    if (d[0] === 0xFC) { if (inputCb) inputCb({ type: 'stop' }); return; }
    if (d[0] === 0xF8 || d[0] === 0xF9 || d[0] === 0xFE) return;   /* clock y sensing */

    /* MMC por SysEx: F0 7F <dev> 06 <cmd> ... F7 */
    if (d[0] === 0xF0) {
      if (d.length >= 6 && d[1] === 0x7F && d[3] === 0x06) {
        const cmd = d[4];
        if (cmd === 0x02) { if (inputCb) inputCb({ type: 'start' }); return; }
        if (cmd === 0x01) { if (inputCb) inputCb({ type: 'stop' }); return; }
        if (cmd === 0x44 && inputCb) inputCb({ type: 'locate' });
      }
      return;
    }

    if (d.length < 2) return;
    const cmd = d[0] & 0xF0;
    const ch = (d[0] & 0x0F) + 1;
    if (cmd === 0x90 && d[2] > 0) {
      if (inputCb) inputCb({ type: 'on', note: d[1], velocity: d[2], channel: ch });
    } else if (cmd === 0x80 || (cmd === 0x90 && d[2] === 0)) {
      if (inputCb) inputCb({ type: 'off', note: d[1], channel: ch });
    }
  }

  function send(data) {
    if (!output || !output.send) return false;
    try {
      output.send(data);
      return true;
    } catch (e) {
      return false;
    }
  }

  function noteOn(note, ch, velocity) {
    send([0x90 | chMask(ch), note & 0x7f, Math.max(1, Math.min(127, velocity || 100))]);
    held.set(chMask(ch) + ':' + note, { note, ch: chMask(ch) + 1 });
  }

  function noteOff(note, ch) {
    send([0x80 | chMask(ch), note & 0x7f, 0]);
    held.delete(chMask(ch) + ':' + note);
  }

  /* Apaga solo las notas de un canal */
  function stopChannel(ch) {
    const c = chMask(ch);
    clearChannelTimers(c + 1);
    const kill = [];
    held.forEach((v, k) => { if ((v.ch - 1) === c) kill.push(k); });
    kill.forEach((k) => {
      const v = held.get(k);
      send([0x80 | c, v.note, 0]);
      held.delete(k);
    });
    /* Sin CC 123: al compartir puerto con un DAW, ese CC puede disparar
       acciones (saltos de marcador). Las notas ya se apagaron arriba. */
    for (let n = 0; n < 128; n++) send([0x80 | c, n, 0]);
  }

  function allNotesOff() {
    timers.forEach((t) => clearTimeout(t));
    timers.clear();
    chanTimers.clear();
    held.forEach((v) => send([0x80 | ((v.ch - 1) & 0x0f), v.note, 0]));
    held.clear();
    for (let ch = 0; ch < 16; ch++) send([0xb0 | ch, 123, 0]);
  }

  function scheduleOff(notes, ch, ms) {
    addTimer(ch, () => notes.forEach((n) => noteOff(n, ch)), Math.max(60, ms || 1200));
  }

  /* notes: array de notas MIDI. channel: 1..16 */
  function sendNotes(notes, durationMs, channel) {
    if (!output || !notes || !notes.length) return;
    const ch = channel || 1;
    stopChannel(ch);
    notes.forEach((n) => noteOn(n, ch, 100));
    scheduleOff(notes, ch, durationMs);
  }

  function sendNote(note, durationMs, channel) {
    if (!output) return;
    const ch = channel || 1;
    noteOn(note, ch, 100);
    scheduleOff([note], ch, durationMs || 500);
  }

  /* Melodía: notas en orden, con pasos parejos */
  function sendSequence(notes, stepMs, durMs, channel) {
    if (!output || !notes || !notes.length) return;
    const ch = channel || 1;
    stopChannel(ch);
    const step = Math.max(40, stepMs || 250);
    const dur = Math.max(60, durMs || step * 0.9);
    notes.forEach((n, i) => {
      addTimer(ch, () => noteOn(n, ch, 95), i * step);
      addTimer(ch, () => noteOff(n, ch), i * step + dur);
    });
  }

  /* Patrón de acordes */
  function sendPattern(notes, strikes, intervalMs, durMs, channel) {
    if (!output || !notes || !notes.length) return;
    const ch = channel || 1;
    stopChannel(ch);
    const step = Math.max(60, intervalMs || 500);
    const dur = Math.max(50, durMs || step * 0.9);
    for (let i = 0; i < Math.max(1, strikes || 1); i++) {
      addTimer(ch, () => notes.forEach((n) => noteOn(n, ch, 95)), i * step);
      addTimer(ch, () => notes.forEach((n) => noteOff(n, ch)), i * step + dur);
    }
  }

  /* Golpe de batería (una nota corta) */
  function sendDrum(note, channel, velocity) {
    if (!output) return;
    const ch = channel || 10;
    noteOn(note, ch, velocity || 110);
    addTimer(ch, () => noteOff(note, ch), 130);
  }

  global.MidiOut = {
    supported,
    enable,
    send,
    onInput,
    outputs,
    select,
    sendNotes,
    sendSequence,
    sendPattern,
    sendDrum,
    sendNote,
    stopChannel,
    allNotesOff,
    get sysex() { return sysexOk; },
    get enabled() { return enabled && !!output; },
    get outputName() { return output ? output.name : null; },
    set onStateChange(fn) { onStateChange = fn; }
  };
})(window);
