/* Chord Assist — motor de armonía funcional.
   Sin DOM: se puede probar con node (ver tests/harmony.test.js).
   Modela grados, funciones (tónica / subdominante / dominante), conducción de
   voces y transiciones por estilo, con tres niveles de sabor. */
(function (root) {
  'use strict';

  const T = root.Theory;
  const mod12 = (n) => ((n % 12) + 12) % 12;

  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

  /* ---------------------------------------------------------------- */
  /* Acordes                                                          */
  /* ---------------------------------------------------------------- */
  function chordFromIntervals(rootPc, intervals) {
    const ivs = Array.from(new Set(intervals.map((i) => mod12(i)))).sort((a, b) => a - b);
    const pcs = ivs.map((i) => mod12(rootPc + i));
    let chord = null;
    for (let i = 0; i < T.CHORD_TYPES.length; i++) {
      if (T.sameIntervals(T.CHORD_TYPES[i].intervals, ivs)) { chord = T.CHORD_TYPES[i]; break; }
    }
    return {
      root: mod12(rootPc),
      intervals: ivs,
      pcs,
      typeId: chord ? chord.id : null,
      symbol: chord
        ? T.chordSymbol(mod12(rootPc), chord)
        : T.enName(mod12(rootPc)) + '?' + ivs.join(','),
      quality: chord ? chord.label : '',
      qualityEs: chord ? chord.es : ''
    };
  }

  /* Acorde diatónico en un grado de la escala, apilando terceras */
  function degreeChord(rootPc, scale, degree, seventh) {
    const ivs = scale.intervals;
    const n = ivs.length;
    const at = (k) => {
      const idx = degree + k;
      const oct = Math.floor(idx / n);
      return ivs[((idx % n) + n) % n] + oct * 12;
    };
    const rel = [at(0), at(2), at(4)];
    if (seventh && n >= 6) rel.push(at(6));
    const base = rel[0];
    const chord = chordFromIntervals(mod12(rootPc + base), rel.map((iv) => iv - base));
    return {
      degree,
      root: chord.root,
      chord,
      seventh: !!seventh && rel.length === 4
    };
  }

  function isMinorish(chord) {
    const ivs = chord.intervals;
    return ivs.length >= 2 && ivs[1] === 3;
  }

  function isDiminished(chord) {
    const ivs = chord.intervals;
    return ivs.length >= 2 && ivs[1] === 3 && ivs[2] === 6;
  }

  function isAugmented(chord) {
    const ivs = chord.intervals;
    return ivs.length >= 2 && ivs[1] === 4 && ivs[2] === 8;
  }

  /* Número romano a partir de la calidad del acorde */
  function romanFor(degree, chord, seventh) {
    const base = ROMAN[degree % 7];
    let out;
    if (isDiminished(chord)) out = base.toLowerCase() + '\u00B0';
    else if (isAugmented(chord)) out = base + '+';
    else if (isMinorish(chord)) out = base.toLowerCase();
    else out = base;
    if (seventh) out += '7';
    return out;
  }

  /* Función armónica por grado (0 = tónica) */
  const FUNC_BY_DEGREE = ['T', 'S', 'T', 'S', 'D', 'T', 'D'];

  function functionOf(degree) {
    return FUNC_BY_DEGREE[((degree % 7) + 7) % 7];
  }

  /* Contexto tonal: los 7 grados con su acorde, romano y función */
  function keyContext(rootPc, scale, seventh) {
    const out = [];
    const n = Math.min(7, scale.intervals.length);
    for (let d = 0; d < n; d++) {
      const dc = degreeChord(rootPc, scale, d, seventh);
      out.push({
        degree: d,
        root: dc.root,
        chord: dc.chord,
        roman: romanFor(d, dc.chord, dc.seventh),
        func: functionOf(d),
        tension: functionOf(d) === 'D' ? 3 : (functionOf(d) === 'S' ? 2 : 0)
      });
    }
    return out;
  }

  /* Grado de un acorde dentro del contexto (o -1).
     Compara la tríada (raíz, tercera y quinta): así un Do mayor y un Do maj7
     se reconocen como el mismo grado. */
  function degreeOfChord(ctx, chord) {
    if (!chord || !chord.intervals) return -1;
    const triad = (ivs) => [ivs[0], ivs[1], ivs[2]].join(',');
    for (let i = 0; i < ctx.length; i++) {
      if (ctx[i].root !== chord.root) continue;
      if (triad(ctx[i].chord.intervals) === triad(chord.intervals)) return ctx[i].degree;
    }
    return -1;
  }

  /* ---------------------------------------------------------------- */
  /* Transiciones por estilo                                          */
  /* Base: pesos desde cada grado (0..6) hacia cada grado             */
  /* ---------------------------------------------------------------- */
  const BASE = [
    /* I   */ [0.0, 1.6, 0.9, 3.2, 3.6, 2.6, 0.7],
    /* ii  */ [1.4, 0.0, 0.6, 1.2, 4.2, 0.8, 0.6],
    /* iii */ [1.0, 0.5, 0.0, 1.6, 0.9, 2.4, 0.5],
    /* IV  */ [3.0, 2.6, 1.0, 0.0, 2.8, 1.4, 0.6],
    /* V   */ [4.4, 1.2, 0.8, 1.0, 0.0, 2.2, 0.5],
    /* vi  */ [1.2, 3.4, 0.9, 2.6, 1.6, 0.0, 0.6],
    /* vii */ [2.2, 0.8, 1.4, 1.0, 1.2, 1.0, 0.0]
  ];

  /* Perfil medido sobre las progresiones de referencia del usuario
     (tools/learn-weights.mjs): prefiere el movimiento por terceras
     (I<->iii, IV->iii) y bastante menos el dominante directo. */
  const STYLE_BIAS = {
    oido: {
      0: { 2: +0.9, 4: -1.1, 5: -0.5 },
      2: { 0: +1.4, 4: +0.5 },
      3: { 2: +1.0, 4: -0.4 },
      5: { 3: +0.6 }
    },
    pop: {},
    jazz: { 1: { 4: +1.6 }, 4: { 0: +1.0, 5: +0.8 }, 5: { 1: +1.2 }, 2: { 5: +1.0 } },
    blues: { 0: { 3: +2.0, 4: +1.0 }, 3: { 0: +2.0 }, 4: { 3: +1.0, 0: +1.0 } },
    bossa: { 1: { 4: +1.4 }, 4: { 0: +0.8 }, 5: { 1: +1.0 }, 0: { 5: +1.0, 1: +0.8 } }
  };

  function weight(fromDeg, toDeg, style) {
    const base = BASE[fromDeg] ? BASE[fromDeg][toDeg] : 1;
    const extra = (STYLE_BIAS[style] || {})[fromDeg];
    return (base || 0) + (extra && extra[toDeg] ? extra[toDeg] : 0);
  }

  /* ---------------------------------------------------------------- */
  /* Candidatos con color                                             */
  /* ---------------------------------------------------------------- */
  function secondaryDominant(ctx, degree) {
    const target = ctx[degree];
    if (!target) return null;
    const chord = chordFromIntervals(mod12(target.root + 7), [0, 4, 7, 10]);
    return {
      chord,
      roman: 'V7/' + target.roman.replace('7', ''),
      func: 'D',
      tension: 3,
      reason: { k: 'secondary', p: { target: target.roman.replace('7', '') } },
      targetDegree: degree
    };
  }

  function tritoneSub(ctx, degree) {
    const target = ctx[degree];
    if (!target) return null;
    /* El sustituto de tritono está a una quinta disminuida del dominante:
       G7 (sol) -> Db7 (re bemol), que es el bII de la tonalidad. */
    const chord = chordFromIntervals(mod12(target.root + 6), [0, 4, 7, 10]);
    return {
      chord,
      roman: 'bII7/' + target.roman.replace('7', ''),
      func: 'D',
      tension: 3,
      reason: { k: 'tritone', p: { target: target.roman.replace('7', '') } },
      targetDegree: degree
    };
  }

  /* Préstamo del modo paralelo: iv, bVII, bVI */
  function borrowed(rootPc, scale, degreeWanted) {
    const majorish = scale.intervals.length === 7 && scale.intervals[4] === 7;
    if (!majorish) return null;
    if (degreeWanted === 'iv') {
      const chord = chordFromIntervals(mod12(rootPc + 5), [0, 3, 7]);
      return { chord, roman: 'iv', func: 'S', tension: 2, reason: { k: 'borrowed' } };
    }
    if (degreeWanted === 'bVII') {
      const chord = chordFromIntervals(mod12(rootPc + 10), [0, 4, 7]);
      return { chord, roman: 'bVII', func: 'S', tension: 2, reason: { k: 'borrowed' } };
    }
    if (degreeWanted === 'bVI') {
      const chord = chordFromIntervals(mod12(rootPc + 8), [0, 4, 7]);
      return { chord, roman: 'bVI', func: 'S', tension: 2, reason: { k: 'borrowed' } };
    }
    return null;
  }

  /* Variantes de un mismo grado, armadas con las notas de la escala.
     Devuelve [{ intervals, w }] con un peso relativo de color. */
  function diatonicVariants(rootPc, scale, degree, level) {
    const ivs = scale.intervals;
    const n = ivs.length;
    const at = (k) => {
      const idx = degree + k;
      const oct = Math.floor(idx / n);
      return ivs[((idx % n) + n) % n] + oct * 12;
    };
    const base = at(0);
    const rel = (ks) => ks.map((k) => at(k) - base);

    const out = [{ intervals: rel([0, 2, 4]), w: 0 }];
    if (level !== 'simple' && n >= 6) {
      out.push({ intervals: rel([0, 2, 4, 6]), w: 0.7 });
    }
    if (level !== 'simple') {
      out.push({ intervals: rel([0, 2, 4, 5]), w: -0.3 });
      out.push({ intervals: rel([0, 2, 4, 1]), w: -0.6 });
      out.push({ intervals: rel([0, 3, 4]), w: -0.9 });
    }
    if (level === 'advanced' && n >= 6) {
      out.push({ intervals: rel([0, 2, 4, 6, 1]), w: 0.1 });
      out.push({ intervals: rel([0, 3, 4, 6]), w: -0.2 });
    }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Sugerencias                                                      */
  /* ---------------------------------------------------------------- */
  /* ctx = { root, scale, level, style, atEnd, history: [chord], used: Set } */
  /* ¿En qué escalas entran TODOS estos acordes?
     Devuelve candidatos ordenados: { root, scale, ctx, extras } */
  const ANALYSIS_SCALES = ['ionian', 'aeolian', 'dorian', 'mixolydian', 'lydian', 'phrygian'];

  function analyzeChords(chords) {
    const list = (chords || []).filter((c) => c && c.root != null);
    if (!list.length) return [];

    const out = [];
    for (let root = 0; root < 12; root++) {
      ANALYSIS_SCALES.forEach((id) => {
        const sc = T.SCALES.filter((x) => x.id === id)[0];
        if (!sc) return;
        const pcs = new Set(T.scaleNotes(root, sc));
        let hits = 0;
        const fuera = [];
        list.forEach((c) => {
          const ok = (c.intervals || [0, 4, 7]).every((iv) => pcs.has(T.mod12(c.root + iv)));
          if (ok) hits++; else fuera.push(c);
        });

        /* Se tolera que algunos acordes queden afuera: una canción puede
           modular. Igual se devuelven los que más se acercan. */
        if (hits < Math.ceil(list.length * 0.6)) return;

        const ctx = keyContext(root, sc, true);
        const usados = new Set();
        list.forEach((c) => {
          const d = degreeOfChord(ctx, c);
          if (d >= 0) usados.add(d);
        });
        const extras = ctx.filter((e) => !usados.has(e.degree));
        out.push({ root: root, scale: sc, ctx: ctx, extras: extras, hits: hits, total: list.length, fuera: fuera });
      });
    }

    /* Menos "extras" = explicación más ajustada; se ordenan así */
    out.sort((a, b) => (b.hits - a.hits) || (a.extras.length - b.extras.length));
    return out;
  }

  function suggest(input) {
    const level = input.level || 'intermediate';
    const style = input.style || 'pop';
    const ctx7 = keyContext(input.root, input.scale, level !== 'simple');
    const history = input.history || [];
    const last = history.length ? history[history.length - 1] : null;
    const fromDeg = last ? degreeOfChord(ctx7, last) : -1;
    const usedRoots = new Set(history.map((c) => c.root));

    const items = [];

    ctx7.forEach((entry) => {
      let baseScore = fromDeg >= 0 ? weight(fromDeg, entry.degree, style) : (entry.func === 'T' ? 2.4 : 1.6);
      if (fromDeg < 0 && entry.degree === 0) baseScore += 1.2;
      if (input.atEnd) {
        if (entry.degree === 0) baseScore += 3.4;
        if (entry.degree === 4) baseScore += 3.0;
        if (entry.degree === 3) baseScore += 1.8;
      }
      if (usedRoots.has(entry.root)) baseScore -= 0.4;

      let reason = { k: entry.func === 'D' ? 'dom' : (entry.func === 'S' ? 'sub' : 'tonic') };
      if (input.atEnd && entry.degree === 0) reason = { k: 'cadence' };

      diatonicVariants(input.root, input.scale, entry.degree, level).forEach((v) => {
        const chord = chordFromIntervals(entry.root, v.intervals);
        const hasSeventh = chord.intervals.indexOf(10) !== -1 || chord.intervals.indexOf(11) !== -1;
        items.push({
          chord: chord,
          roman: romanFor(entry.degree, chord, hasSeventh),
          func: entry.func,
          tension: entry.tension,
          score: baseScore + v.w,
          reason: reason,
          source: 'scale'
        });
      });
    });

    if (level !== 'simple') {
      [1, 4, 5, 2].forEach((d) => {
        const sd = secondaryDominant(ctx7, d);
        if (!sd) return;
        let score = 2.2 + (input.atEnd ? 0 : 0.4);
        if (d === 4) score += 0.8;
        items.push({
          chord: sd.chord, roman: sd.roman, func: 'D', tension: 3,
          score, reason: sd.reason, source: 'secondary'
        });
      });

      ['iv', 'bVII', 'bVI'].forEach((name) => {
        const b = borrowed(input.root, input.scale, name);
        if (!b) return;
        items.push({
          chord: b.chord, roman: b.roman, func: b.func, tension: b.tension,
          score: 1.9, reason: b.reason, source: 'borrowed'
        });
      });
    }

    /* Acorde disminuido de paso: si el siguiente acorde está a un tono,
       un dim7 a medio tono del actual conecta los dos. */
    if (level !== 'simple' && last) {
      const upTwo = ctx7.filter((e) => T.mod12(e.root - last.root) === 2);
      if (upTwo.length) {
        const pasRoot = T.mod12(last.root + 1);
        const pas = chordFromIntervals(pasRoot, [0, 3, 6, 9]);
        items.push({
          chord: pas,
          roman: '°paso',
          func: 'D',
          tension: 3,
          score: 1.6,
          reason: { k: 'passing' },
          source: 'passing'
        });
      }
    }

    if (level === 'advanced') {
      const t = tritoneSub(ctx7, 4);
      if (t) {
        items.push({
          chord: t.chord, roman: t.roman, func: 'D', tension: 3,
          score: 2.4, reason: t.reason, source: 'tritone'
        });
      }
    }

    /* dedupe por raíz + intervalos, conservando el de mayor puntaje */
    const seen = new Map();
    items.forEach((it) => {
      const key = it.chord.root + ':' + it.chord.intervals.join(',');
      const prev = seen.get(key);
      if (!prev || it.score > prev.score) seen.set(key, it);
    });

    return Array.from(seen.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, input.limit || 40);
  }

  /* ---------------------------------------------------------------- */
  /* Generación de progresión                                         */
  /* ---------------------------------------------------------------- */
  function lcg(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function pickWeighted(list, rnd) {
    const total = list.reduce((acc, x) => acc + x.score, 0);
    if (total <= 0) return list[0];
    let r = rnd() * total;
    for (let i = 0; i < list.length; i++) {
      r -= list[i].score;
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  /* Devuelve `bars` acordes con cadencia final, del nivel pedido. */
  function generateProgression(opts) {
    const bars = Math.max(2, opts.bars || 8);
    const level = opts.level || 'intermediate';
    const style = opts.style || 'pop';
    const rnd = lcg(opts.seed != null ? opts.seed : (bars * 7919 + style.length * 104729));

    const ctx7 = keyContext(opts.root, opts.scale, level !== 'simple');
    const out = [];
    let prev = null;

    for (let i = 0; i < bars; i++) {
      const remaining = bars - 1 - i;
      const atEnd = remaining <= 1;

      let chosen;

      /* Cadencia obligatoria: penúltimo V (o IV), último I */
      if (remaining === 1) {
        chosen = rnd() < 0.8 ? ctx7[4] : ctx7[3];
      } else if (remaining === 0) {
        chosen = ctx7[0];
      } else {
        const pool = ctx7.map((e) => ({ entry: e, score: 0 }));
        pool.forEach((c) => {
          const fromDeg = prev ? prev.degree : -1;
          const s = fromDeg >= 0
            ? weight(fromDeg, c.entry.degree, style)
            : (c.entry.degree === 0 ? 3 : 1);
          c.score = Math.max(0.05, s);
        });
        chosen = pickWeighted(pool, rnd).entry;
      }
      out.push({
        root: chosen.root,
        chord: chosen.chord,
        roman: chosen.roman,
        degree: chosen.degree,
        func: chosen.func
      });
      prev = chosen;
    }

    /* asegurar cierre V–I cuando el último no es tónica */
    const lastIdx = out.length - 1;
    if (out[lastIdx].degree !== 0) {
      out[lastIdx] = Object.assign({}, ctx7[0], { chord: ctx7[0].chord });
      out[lastIdx - 1] = Object.assign({}, ctx7[4], { chord: ctx7[4].chord });
    }

    return out;
  }

  root.Harmony = {
    chordFromIntervals,
    degreeChord,
    keyContext,
    degreeOfChord,
    romanFor,
    functionOf,
    suggest,
    analyzeChords,
    generateProgression,
    weight
  };
})(typeof window !== 'undefined' ? window : global);
