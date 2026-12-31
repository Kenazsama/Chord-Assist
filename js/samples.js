/* Motor de samples de Chord Assist.
   Carga una carpeta con manifest.json + audio (wav/mp3/ogg).
   Cada "elemento" (acorde, secuencia, escala, arpegio, bajo...) puede usar
   su propio instrumento: 'synth' (el sintetizador de la app) o una muestra.
*/
(function () {
  'use strict';

  var zones = {};                    // { piano: [{note, buffer}], guitar: [...], ... }
  var cfg = { map: {}, drums: 'synth' };
  var instCfg = {};
  var voices = {};
  var drumRows = {};

  function defaultInstCfg() {
    return { env: { a: 0.01, d: 0.15, s: 0.8, r: 0.35 }, loop: false, poly: 8 };
  }
  function getInstCfg(inst) {
    if (!instCfg[inst]) instCfg[inst] = defaultInstCfg();
    return instCfg[inst];
  }
  function setInstCfg(inst, patch) {
    var c = getInstCfg(inst);
    if (patch.env) c.env = Object.assign({}, c.env, patch.env);
    if (patch.loop != null) c.loop = !!patch.loop;
    if (patch.poly != null) c.poly = Math.max(1, Math.min(64, patch.poly | 0));
  }

  function ctxOf() {
    var A = window.AudioEngine;
    return (A && A.getContext) ? A.getContext() : null;
  }

  function setMap(map) {
    if (!map) return;
    Object.keys(map).forEach(function (k) { cfg.map[k] = map[k]; });
  }
  function getMap() { return JSON.parse(JSON.stringify(cfg.map)); }
  function setDrums(v) { cfg.drums = v || 'synth'; }
  function getDrums() { return cfg.drums; }

  function available(inst) {
    return !!(zones[inst] && zones[inst].length);
  }
  function instruments() {
    return Object.keys(zones).filter(function (k) { return zones[k] && zones[k].length; });
  }

  /* Nota por nombre ("C4", "F#3", "Bb2") o por número MIDI */
  function noteToMidi(v) {
    if (typeof v === 'number') return v;
    var m = /^([A-Ga-g])([#b\u266f\u266d]?)(-?\d+)$/.exec(String(v == null ? '' : v).trim());
    if (!m) return null;
    var pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
    if (m[2] === '#' || m[2] === '\u266f') pc += 1;
    if (m[2] === 'b' || m[2] === '\u266d') pc -= 1;
    return pc + 12 * (parseInt(m[3], 10) + 1);
  }

  /* Sin manifest: deduce los instrumentos de los nombres de archivo.
     piano_C4.wav | guitar-E3.mp3 | bajo/C2.wav */
  function autoManifest(files) {
    var insts = {};
    files.forEach(function (f) {
      var rel = f.webkitRelativePath || f.name;
      var parts = rel.split(/[\\/]/);
      var base = parts[parts.length - 1];
      var m = /^(.+?)[_\- ]([A-Ga-g][#b\u266f\u266d]?-?\d)\.(wav|mp3|ogg|m4a)$/i.exec(base);
      var inst = null, note = null;
      if (m) { inst = m[1].toLowerCase().replace(/[^a-z]/g, ''); note = m[2]; }
      else {
        var nm = /^([A-Ga-g][#b\u266f\u266d]?-?\d)\.(wav|mp3|ogg|m4a)$/i.exec(base);
        if (nm && parts.length >= 2) {
          inst = parts[parts.length - 2].toLowerCase().replace(/[^a-z]/g, '');
          note = nm[1];
        }
      }
      if (!inst || !note) return;
      if (!insts[inst]) insts[inst] = [];
      insts[inst].push({ note: note, file: base });
    });
    return { instruments: insts };
  }

  var packKeys = [];

  function loadFiles(fileList, opts) {
    var merge = !!(opts && opts.merge);
    var files = Array.prototype.slice.call(fileList || []);
    var manifest = null;
    for (var i = 0; i < files.length; i++) {
      if (/manifest\.json$/i.test(files[i].name)) { manifest = files[i]; break; }
    }

    var byName = {};
    files.forEach(function (f) {
      byName[f.name] = f;
      byName[f.name.split(/[\\/]/).pop()] = f;
    });

    var dataP = manifest
      ? manifest.text().then(function (txt) { return JSON.parse(txt); })
      : Promise.resolve(autoManifest(files));

    return dataP.then(function (data) {
      var insts = data.instruments || {};
      var ctx = ctxOf();
      if (!ctx) throw new Error('Audio no iniciado');
      if (!merge) {
        /* Recarga completa: los instrumentos del pack que ya no están se descartan,
           pero los samplers (sampler1..4) se conservan. */
        var keep = {};
        Object.keys(insts).forEach(function (k) { keep[k] = true; });
        packKeys.forEach(function (k) {
          if (!keep[k] && !/^sampler\d+$/i.test(k)) delete zones[k];
        });
        packKeys = Object.keys(insts).filter(function (k) { return !/^sampler\d+$/i.test(k); });
        Object.keys(insts).forEach(function (k) { zones[k] = []; });
      }
      var jobs = [];
      Object.keys(insts).forEach(function (inst) {
        if (!zones[inst]) zones[inst] = [];
        (insts[inst] || []).forEach(function (s) {
          var file = byName[(s.file || '').split(/[\\/]/).pop()] || byName[s.file];
          if (!file) return;   /* en modo parcial se conserva lo que ya había */
          jobs.push(file.arrayBuffer().then(function (buf) {
            return ctx.decodeAudioData(buf).then(function (audio) {
              var n = noteToMidi(s.note);
              if (n == null) n = 60;
              var list = zones[inst];
              var replaced = false;
              for (var q = 0; q < list.length; q++) {
                if (list[q].note === n) { list[q] = { note: n, buffer: audio }; replaced = true; break; }
              }
              if (!replaced) list.push({ note: n, buffer: audio });
            });
          }).catch(function () {}));
        });
      });
      return Promise.all(jobs).then(function () {
        Object.keys(zones).forEach(function (k) {
          zones[k].sort(function (a, b) { return a.note - b.note; });
        });
        var n = 0;
        Object.keys(zones).forEach(function (k) { n += zones[k].length; });
        return { loaded: n, instruments: instruments() };
      });
    });
  }

  function nearest(inst, midi) {
    var list = zones[inst];
    if (!list || !list.length) return null;
    var best = list[0], bestD = Math.abs(best.note - midi);
    for (var i = 1; i < list.length; i++) {
      var d = Math.abs(list[i].note - midi);
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    return best;
  }

  function trigger(inst, midi, when, dur, vel, layer) {
    layer = normLayer(layer);
    var ctx = ctxOf();
    if (!ctx) return false;
    var z = nearest(inst, midi);
    if (!z) return false;
    var ic = getInstCfg(inst);
    var env = ic.env;
    var t = Math.max(when, ctx.currentTime + 0.001);
    var src = ctx.createBufferSource();
    src.buffer = z.buffer;
    src.loop = !!ic.loop;
    src.playbackRate.value = Math.pow(2, (midi - z.note) / 12);
    var g = ctx.createGain();
    var v = (vel == null ? 1 : Math.max(0, Math.min(1, vel)));
    var peak = 0.85 * v;
    var hold = Math.max(0.03, dur - 0.05);
    /* En un sampler, la nota suena hasta que termina la muestra (p.ej. 10 s),
       salvo que esté en loop (ahí manda la duración de la nota). */
    if (!ic.loop && z.buffer && z.buffer.duration) {
      hold = Math.max(hold, z.buffer.duration - 0.05);
    }
    var a = Math.max(0.002, env.a);
    var d = Math.max(0.005, env.d);
    var r = Math.max(0.01, env.r);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, peak * env.s), t + a + d);
    g.gain.setValueAtTime(Math.max(0.001, peak * env.s), t + Math.max(a + d, hold));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + d, hold) + r);

    /* polifonía: si se pasa del límite, se roba la voz más vieja */
    if (!voices[inst]) voices[inst] = [];
    var vs = voices[inst];
    while (vs.length >= ic.poly) {
      var old = vs.shift();
      if (old && old.src) { try { old.src.stop(); } catch (e) {} }
    }
    vs.push({ src: src, gain: g, t0: t });

    src.connect(g);
    var A2 = window.AudioEngine;
    var masterBus = (A2 && A2.getMaster) ? A2.getMaster() : null;
    var out = masterBus || ctx.destination;
    if (masterBus && window.FxBus && window.FxBus.input) {
      try { out = window.FxBus.input(ctx, masterBus, layer || 'chord'); } catch (e) { out = masterBus; }
    }
    g.connect(out || ctx.destination);
    src.start(t);
    src.stop(t + Math.max(0.1, hold) + 0.1);
    return true;
  }

  /* Qué instrumento usa un elemento: 'synth' = sintetizador de Chord Assist */
  /* Secuencia y Preview usan el sonido del Acorde */
  function normLayer(layer) {
    if (layer === 'seq' || layer === 'preview') return 'chord';
    return layer;
  }

  function instFor(layer) {
    var L = normLayer(layer);
    if (L === 'drums') return cfg.drums;
    var v = cfg.map[L];
    return v || 'synth';
  }

  function wants(layer) {
    var inst = instFor(layer);
    if (!inst || inst === 'synth') return false;
    return available(inst);
  }

  function play(layer, midi, when, dur, vel) {
    var inst = instFor(layer);
    if (!inst || inst === 'synth' || !available(inst)) return false;
    return trigger(inst, midi, when, dur, vel, layer);
  }

  var DRUM_NOTES = { kick: 36, snare: 38, hihat: 42, crash: 49 };

  function playDrum(type, when, gain) {
    if (cfg.drums === 'synth' || !available(cfg.drums)) return false;
    var midi = DRUM_NOTES[type] || 36;
    return trigger(cfg.drums, midi, when, 0.35, (gain == null) ? 1 : Math.max(0, Math.min(1, gain)), 'drums');
  }

  function clear() {
    zones = {};
  }

  /* ---------- Sampler: notas cargadas y notas que faltan ---------- */
  function nearestInfo(inst, midi) {
    var list = zones[inst];
    if (!list || !list.length) return null;
    var best = list[0], bestD = Math.abs(best.note - midi);
    for (var i = 1; i < list.length; i++) {
      var d = Math.abs(list[i].note - midi);
      if (d < bestD) { bestD = d; best = list[i]; }
    }
    return { note: best.note, dist: bestD };
  }

  function hasOwn(inst, midi) {
    var list = zones[inst] || [];
    for (var i = 0; i < list.length; i++) if (list[i].note === midi) return true;
    return false;
  }

  function addSamples(inst, items) {
    var ctx = ctxOf();
    if (!ctx) return Promise.reject(new Error('Audio no iniciado'));
    var jobs = (items || []).map(function (it) {
      return it.file.arrayBuffer().then(function (buf) {
        return ctx.decodeAudioData(buf).then(function (audio) {
          if (!zones[inst]) zones[inst] = [];
          zones[inst] = zones[inst].filter(function (z) { return z.note !== it.midi; });
          zones[inst].push({ note: it.midi, buffer: audio });
        });
      });
    });
    return Promise.all(jobs).then(function () {
      zones[inst].sort(function (a, b) { return a.note - b.note; });
      return zones[inst].length;
    });
  }

  function previewNote(inst, midi) {
    return trigger(inst, midi, 0, 0.8, 1, 'preview');
  }

  function waveform(inst, midi, buckets) {
    var z = nearest(inst, midi);
    if (!z) return null;
    var buf = z.buffer;
    var data = buf.getChannelData(0);
    var n = Math.max(1, buckets || 400);
    var out = new Array(n);
    var step = Math.floor(data.length / n) || 1;
    for (var i = 0; i < n; i++) {
      var max = 0;
      var start = i * step;
      for (var j = 0; j < step && start + j < data.length; j++) {
        var v = Math.abs(data[start + j]);
        if (v > max) max = v;
      }
      out[i] = max;
    }
    return { peaks: out, duration: buf.duration, nearest: z.note };
  }

  /* WAV 16 bits mono desde un AudioBuffer (para exportar el instrumento) */
  function bufferToWav(buffer) {
    var ch = buffer.getChannelData(0);
    var n = ch.length;
    var bytes = new Uint8Array(44 + n * 2);
    var dv = new DataView(bytes.buffer);
    function wr(i, str) { for (var j = 0; j < str.length; j++) bytes[i + j] = str.charCodeAt(j); }
    wr(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); wr(8, 'WAVE');
    wr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true); dv.setUint32(24, buffer.sampleRate, true);
    dv.setUint32(28, buffer.sampleRate * 2, true); dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true); wr(36, 'data'); dv.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var v = Math.max(-1, Math.min(1, ch[i]));
      dv.setInt16(44 + i * 2, v < 0 ? v * 32768 : v * 32767, true);
    }
    return bytes;
  }

  function exportInstrument(inst) {
    var out = { name: inst, env: getInstCfg(inst).env, loop: getInstCfg(inst).loop, poly: getInstCfg(inst).poly, notes: {} };
    var list = zones[inst] || [];
    list.forEach(function (z) {
      var wav = bufferToWav(z.buffer);
      var bin = '';
      for (var i = 0; i < wav.length; i++) bin += String.fromCharCode(wav[i]);
      out.notes[z.note] = 'data:audio/wav;base64,' + btoa(bin);
    });
    return out;
  }

  /* ---- Muestras por fila de la drum machine (8 filas) ---- */
  function setDrumRow(row, file) {
    var ctx = ctxOf();
    if (!ctx || !file) return Promise.reject(new Error('Audio no iniciado'));
    return file.arrayBuffer().then(function (buf) {
      return ctx.decodeAudioData(buf);
    }).then(function (audio) {
      drumRows[row] = audio;
      return audio.duration;
    });
  }
  function hasDrumRow(row) { return !!drumRows[row]; }
  function clearDrumRow(row) { delete drumRows[row]; }
  function playDrumRow(row, when, gain) {
    var buf = drumRows[row];
    if (!buf) return false;
    var ctx = ctxOf();
    if (!ctx) return false;
    var t = Math.max(when, ctx.currentTime + 0.001);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var g = ctx.createGain();
    g.gain.value = 0.95 * ((gain == null) ? 1 : Math.max(0, Math.min(1, gain)));
    src.connect(g);
    var A2 = window.AudioEngine;
    var masterBus = (A2 && A2.getMaster) ? A2.getMaster() : null;
    var out = masterBus || ctx.destination;
    if (masterBus && window.FxBus && window.FxBus.input) {
      try { out = window.FxBus.input(ctx, masterBus, 'drums'); } catch (e) { out = masterBus; }
    }
    g.connect(out || ctx.destination);
    src.start(t);
    return true;
  }

  window.SampleEngine = {
    loadFiles: loadFiles,
    clear: clear,
    available: available,
    noteToMidi: noteToMidi,
    nearestInfo: nearestInfo,
    hasOwn: hasOwn,
    setDrumRow: setDrumRow,
    hasDrumRow: hasDrumRow,
    clearDrumRow: clearDrumRow,
    playDrumRow: playDrumRow,
    addSamples: addSamples,
    previewNote: previewNote,
    getInstCfg: getInstCfg,
    setInstCfg: setInstCfg,
    waveform: waveform,
    exportInstrument: exportInstrument,
    instruments: instruments,
    setMap: setMap,
    getMap: getMap,
    setDrums: setDrums,
    getDrums: getDrums,
    instFor: instFor,
    wants: wants,
    play: play,
    playDrum: playDrum
  };
})();
