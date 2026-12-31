global.window = global;
require('../js/theory.js');
require('../js/harmony.js');

const T = global.window.Theory;
const H = global.window.Harmony;

let fails = 0;
function ok(cond, name) {
  if (cond) console.log('  ok  ' + name);
  else { fails++; console.error('FAIL  ' + name); }
}

const all = Array.isArray(T.SCALES) ? T.SCALES : Object.values(T.SCALES);
const ionian = all.find((s) => s.id === 'ionian');
const aeolian = all.find((s) => s.id === 'aeolian');
ok(!!ionian, 'existe la escala jónica');

/* 1. Tríadas diatónicas de Do mayor */
const triad = H.keyContext(0, ionian, false);
const symbols = triad.map((x) => x.chord.symbol);
ok(symbols.join(' ') === 'C Dm Em F G Am Bdim', 'tríadas de Do mayor: ' + symbols.join(' '));

const romans = triad.map((x) => x.roman);
ok(romans.join(' ') === 'I ii iii IV V vi vii\u00B0', 'números romanos: ' + romans.join(' '));

/* 2. Funciones */
ok(triad[0].func === 'T' && triad[4].func === 'D' && triad[3].func === 'S',
  'funciones T / S / D en I, IV, V');

/* 3. Séptimas */
const sev = H.keyContext(0, ionian, true);
ok(sev[4].chord.symbol === 'G7', 'V7 es G7: ' + sev[4].chord.symbol);
ok(sev[0].chord.symbol === 'Cmaj7', 'Imaj7 es Cmaj7: ' + sev[0].chord.symbol);

/* 4. Sugerencias al inicio: todas dentro de la escala */
const pcsC = new Set(T.scaleNotes(0, ionian));
const first = H.suggest({ root: 0, scale: ionian, level: 'simple', history: [], limit: 6 });
ok(first.length >= 5, 'devuelve al menos 5 sugerencias');
ok(first.every((s) => s.chord.pcs.every((p) => pcsC.has(p))), 'nivel simple: todo diatónico');

/* 5. Al final de la frase prioriza V y I */
const end = H.suggest({
  root: 0, scale: ionian, level: 'simple', atEnd: true,
  history: [H.chordFromIntervals(0, [0, 4, 7, 11])]
});
ok(['G7', 'Cmaj7', 'G', 'C'].indexOf(end[0].chord.symbol) !== -1,
  'cierre: la primera sugerencia es V o I (' + end[0].chord.symbol + ')');

/* 6. Nivel intermedio agrega dominantes secundarias */
const mid = H.suggest({
  root: 0, scale: ionian, level: 'intermediate',
  history: [H.chordFromIntervals(0, [0, 4, 7])], limit: 40
});
ok(mid.some((s) => s.roman.indexOf('V7/') === 0), 'intermedio: hay dominantes secundarias');
ok(mid.some((s) => s.source === 'borrowed'), 'intermedio: hay préstamo modal');

/* 7. Nivel avanzado agrega sustitución de tritono */
const adv = H.suggest({
  root: 0, scale: ionian, level: 'advanced',
  history: [H.chordFromIntervals(0, [0, 4, 7])], limit: 40
});
const tri = adv.find((s) => s.source === 'tritone');
ok(!!tri, 'avanzado: hay sustitución de tritono');
ok(tri && tri.chord.root === 1, 'el sustituto de G7 es Db7 (root 1): ' + (tri ? tri.chord.symbol : '-'));

/* 8. Progresión generada: cierra en V–I */
for (let seed = 1; seed <= 20; seed++) {
  const prog = H.generateProgression({ root: 0, scale: ionian, bars: 8, level: 'intermediate', seed });
  if (prog.length !== 8) { ok(false, 'progresión de 8 compases (seed ' + seed + ')'); break; }
  const a = prog[6], b = prog[7];
  if (!(b.degree === 0 && (a.degree === 4 || a.degree === 3))) {
    ok(false, 'cadencia final en seed ' + seed + ': ' + a.roman + ' ' + b.roman);
    break;
  }
  if (seed === 20) ok(true, '20 progresiones cierran con cadencia V–I o IV–I');
}

/* 9. Menor natural: i, iv, v */
const min = H.keyContext(9, aeolian, false);
ok(min[0].chord.symbol === 'Am', 'La menor empieza en Am: ' + min[0].chord.symbol);
ok(min[0].roman === 'i', 'grado i en menor: ' + min[0].roman);

process.exit(fails ? 1 : 0);
