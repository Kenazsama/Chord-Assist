/* Lee las progresiones de "chord assist pruebas/*.json", infiere la tonalidad
   de cada una y cuenta qué grado sigue a qué grado.
   Uso: node tools/learn-weights.mjs
   No modifica nada: imprime un informe para decidir si conviene calibrar. */

import fs from 'node:fs';
import path from 'node:path';

global.window = global;
await import('../js/theory.js');
await import('../js/harmony.js');

const T = global.window.Theory;
const H = global.window.Harmony;

const DIR = path.resolve('chord assist pruebas');
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();

const ROMAN = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii'];

function inferKey(chords) {
  const all = Array.isArray(T.SCALES) ? T.SCALES : Object.values(T.SCALES);
  const scaleIds = ['ionian', 'aeolian'];
  const scales = scaleIds.map((id) => all.find((s) => s.id === id)).filter(Boolean);
  const roots = {};
  chords.forEach((c) => { roots[c.root] = (roots[c.root] || 0) + 1; });
  let mostRoot = null;
  let mostCount = 0;
  Object.keys(roots).forEach((k) => {
    if (roots[k] > mostCount) { mostCount = roots[k]; mostRoot = Number(k); }
  });
  const last = chords[chords.length - 1];
  const lastRoot = last.root;
  const lastIsMajor = last.pcs.indexOf(T.mod12(lastRoot + 4)) !== -1;

  let best = null;
  for (let root = 0; root < 12; root++) {
    for (const sc of scales) {
      const pcs = new Set(T.scaleNotes(root, sc));
      let score = 0;
      chords.forEach((c) => {
        const inside = c.pcs.filter((p) => pcs.has(p)).length;
        score += inside === c.pcs.length ? 1 : -1.2;
      });
      if (root === chords[0].root) score += 0.6;
      if (lastRoot === T.mod12(root)) score += lastIsMajor ? 2.2 : 1.0;
      if (mostRoot === T.mod12(root) && mostCount > 1) score += 0.8;
      if (!best || score > best.score) best = { root, scale: sc, score };
    }
  }
  return best;
}

/* Grado del acorde; si la tríada no coincide (sus2, sus4, add9...),
   se cae a la raíz: así un Bsus2 cuenta como I. */
function degreeFor(ctx, chord) {
  const d = H.degreeOfChord(ctx, chord);
  if (d >= 0) return d;
  for (let i = 0; i < ctx.length; i++) {
    if (ctx[i].root === chord.root) return ctx[i].degree;
  }
  return -1;
}

const counts = Array.from({ length: 7 }, () => new Array(7).fill(0));
const labels = [];
let totalTransitions = 0;

files.forEach((file) => {
  const data = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  const steps = (data.steps || []).filter((s) => s.notes && s.notes.length >= 2);
  const chords = steps.map((s) => ({
    root: s.root != null ? T.mod12(s.root) : T.mod12(s.notes[0]),
    pcs: T.sortPcs(s.notes.map((m) => m % 12)),
    symbol: s.symbol
  }));
  if (chords.length < 2) return;

  const key = inferKey(chords);
  if (!key) return;
  const ctx = H.keyContext(key.root, key.scale, true);

  const degrees = chords.map((c) => {
    const info = {
      root: c.root,
      intervals: [0].concat(c.pcs.map((p) => T.mod12(p - c.root)).filter((v) => v !== 0).sort((a, b) => a - b))
    };
    return degreeFor(ctx, info);
  });

  labels.push(`${file}: ${T.noteName(key.root)} ${key.scale.id} (score ${key.score.toFixed(1)})  ` +
    degrees.map((d) => (d >= 0 ? ROMAN[d] : '?')).join(' '));

  for (let i = 1; i < degrees.length; i++) {
    const a = degrees[i - 1];
    const b = degrees[i];
    if (a < 0 || b < 0) continue;
    counts[a][b]++;
    totalTransitions++;
  }
});

console.log('=== TONALIDAD Y GRADOS ===');
labels.forEach((l) => console.log('  ' + l));

console.log('\n=== TRANSICIONES (fila = desde, columna = hacia) ===');
console.log('       ' + ROMAN.map((r) => r.padStart(5)).join(''));
counts.forEach((row, i) => {
  console.log(ROMAN[i].padEnd(6) + row.map((v) => String(v || '.').padStart(5)).join(''));
});

console.log('\n=== LAS 12 TRANSICIONES MÁS USADAS ===');
const pairs = [];
counts.forEach((row, i) => row.forEach((v, j) => { if (v) pairs.push({ i, j, v }); }));
pairs.sort((a, b) => b.v - a.v).slice(0, 12).forEach((p) => {
  console.log(`  ${ROMAN[p.i]} -> ${ROMAN[p.j]}  ${p.v} veces`);
});

/* Propuesta de matriz 0-4 para el estilo del usuario */
console.log('\n=== MATRIZ PROPUESTA (escala 0-4) ===');
const max = Math.max(1, ...pairs.map((p) => p.v));
counts.forEach((row, i) => {
  console.log(ROMAN[i].padEnd(6) + row.map((v) => (v ? (v / max * 4).toFixed(1).padStart(5) : '  0.0')).join(''));
});
console.log(`\ntransiciones contadas: ${totalTransitions}`);
