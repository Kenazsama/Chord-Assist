/* Cadena de efectos por elemento (chord, seq, scale, bass, drums...).
   Orden: distorsión -> tono -> chorus -> compresor -> EQ 5 bandas -> delay -> master.
   Todo Web Audio, en tiempo real.
*/
(function () {
  'use strict';

  var ctx = null, master = null;
  var chains = {};
  var pending = {};

  var DEFAULTS = {
    dist: 0, drive: 3, tone: 0.7,
    chorus: 0, rate: 1.2, depth: 0.5,
    threshold: -18, ratio: 1,
    eq: [0, 0, 0, 0, 0],
    delay: 0, time: 0.25, feedback: 0.3,
    rev: 0, revSize: 1.8,
    ir: 0
  };

  function makeCurve(amount) {
    var n = 1024, c = new Float32Array(n);
    var k = 1 + amount * 60;
    for (var i = 0; i < n; i++) {
      var x = i * 2 / n - 1;
      c[i] = (1 + k) * x / (1 + k * Math.abs(x));
    }
    return c;
  }

  function makeIR(seconds) {
    var sec = Math.max(0.2, Math.min(6, seconds || 1.8));
    var len = Math.floor(ctx.sampleRate * sec);
    var buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c);
      var last = 0;
      for (var i = 0; i < len; i++) {
        var t = i / len;
        var n = Math.random() * 2 - 1;
        last = last * 0.62 + n * 0.38;        /* ruido un poco coloreado */
        d[i] = last * Math.pow(1 - t, 2.4);   /* cola que decae */
      }
    }
    return buf;
  }

  function build(name) {
    var ch = {};
    ch.input = ctx.createGain();

    /* --- distorsión (dry + wet) --- */
    ch.distDry = ctx.createGain();
    ch.distPre = ctx.createGain();
    ch.shaper = ctx.createWaveShaper();
    ch.shaper.oversample = '2x';
    ch.shaper.curve = makeCurve(0.3);
    ch.distWet = ctx.createGain();
    ch.postDist = ctx.createGain();

    ch.input.connect(ch.distDry); ch.distDry.connect(ch.postDist);
    ch.input.connect(ch.distPre); ch.distPre.connect(ch.shaper);
    ch.shaper.connect(ch.distWet); ch.distWet.connect(ch.postDist);

    /* --- tono (filtro post-distorsión) --- */
    ch.tone = ctx.createBiquadFilter();
    ch.tone.type = 'lowpass';
    ch.postDist.connect(ch.tone);

    /* --- cabina / IR (convolución) --- */
    ch.irDry = ctx.createGain();
    ch.irConv = ctx.createConvolver();
    ch.irWet = ctx.createGain();
    ch.postTone = ctx.createGain();
    ch.tone.connect(ch.irDry); ch.irDry.connect(ch.postTone);
    ch.tone.connect(ch.irConv); ch.irConv.connect(ch.irWet);
    ch.irWet.connect(ch.postTone);

    /* --- chorus (delay modulado) --- */
    ch.chorusDry = ctx.createGain();
    ch.chorusWet = ctx.createGain();
    ch.chorusDelay = ctx.createDelay(0.1);
    ch.chorusDelay.delayTime.value = 0.025;
    ch.lfo = ctx.createOscillator();
    ch.lfoGain = ctx.createGain();
    ch.lfo.connect(ch.lfoGain);
    ch.lfoGain.connect(ch.chorusDelay.delayTime);
    ch.lfo.start();
    ch.postChorus = ctx.createGain();
    ch.postTone.connect(ch.chorusDry); ch.chorusDry.connect(ch.postChorus);
    ch.postTone.connect(ch.chorusDelay); ch.chorusDelay.connect(ch.chorusWet);
    ch.chorusWet.connect(ch.postChorus);

    /* --- compresor --- */
    ch.comp = ctx.createDynamicsCompressor();
    ch.comp.knee.value = 12;
    ch.comp.attack.value = 0.005;
    ch.comp.release.value = 0.2;
    ch.postChorus.connect(ch.comp);

    /* --- EQ de 5 bandas --- */
    var freqs = [100, 300, 1000, 3000, 8000];
    ch.bands = [];
    var prev = ch.comp;
    freqs.forEach(function (f) {
      var b = ctx.createBiquadFilter();
      b.type = 'peaking';
      b.frequency.value = f;
      b.Q.value = 1;
      b.gain.value = 0;
      prev.connect(b);
      prev = b;
      ch.bands.push(b);
    });

    /* --- delay con realimentación --- */
    ch.delayDry = ctx.createGain();
    ch.delayNode = ctx.createDelay(2);
    ch.delayWet = ctx.createGain();
    ch.fb = ctx.createGain();
    ch.postDelay = ctx.createGain();
    prev.connect(ch.delayDry); ch.delayDry.connect(ch.postDelay);
    prev.connect(ch.delayNode); ch.delayNode.connect(ch.delayWet);
    ch.delayWet.connect(ch.postDelay);
    ch.delayNode.connect(ch.fb); ch.fb.connect(ch.delayNode);

    /* --- reverb por elemento (convolución con impulso generado) --- */
    ch.revDry = ctx.createGain();
    ch.revWet = ctx.createGain();
    ch.conv = ctx.createConvolver();
    ch.conv.buffer = makeIR(1.8);
    ch.revSize = 1.8;
    ch.postVerb = ctx.createGain();
    ch.postDelay.connect(ch.revDry); ch.revDry.connect(ch.postVerb);
    ch.postDelay.connect(ch.conv); ch.conv.connect(ch.revWet);
    ch.revWet.connect(ch.postVerb);
    ch.postVerb.connect(master);

    ch.params = JSON.parse(JSON.stringify(DEFAULTS));
    chains[name] = ch;
    return ch;
  }

  function apply(ch) {
    var p = ch.params;
    ch.distDry.gain.value = 1 - p.dist;
    ch.distWet.gain.value = p.dist;
    ch.distPre.gain.value = 1 + p.drive * 3;
    ch.shaper.curve = makeCurve(Math.min(1, p.dist * 0.9 + 0.02));
    ch.tone.frequency.value = 400 + p.tone * 15600;

    ch.chorusDry.gain.value = 1 - p.chorus * 0.5;
    ch.chorusWet.gain.value = p.chorus;
    ch.lfo.frequency.value = p.rate;
    ch.lfoGain.gain.value = 0.001 + p.depth * 0.006;

    ch.comp.threshold.value = p.threshold;
    ch.comp.ratio.value = Math.max(1, p.ratio);

    (p.eq || []).forEach(function (v, i) {
      if (ch.bands[i]) ch.bands[i].gain.value = v;
    });

    ch.delayNode.delayTime.value = Math.max(0.01, p.time);
    ch.delayWet.gain.value = p.delay;
    ch.fb.gain.value = Math.max(0, Math.min(0.9, p.feedback));

    /* cabina / IR */
    ch.irDry.gain.value = 1 - (p.ir || 0) * 0.85;
    ch.irWet.gain.value = p.ir || 0;

    /* reverb */
    ch.revDry.gain.value = 1;
    ch.revWet.gain.value = p.rev;
    if (Math.abs((p.revSize || 1.8) - ch.revSize) > 0.05) {
      ch.revSize = p.revSize || 1.8;
      ch.conv.buffer = makeIR(ch.revSize);
    }
  }

  function input(ctxIn, masterIn, name) {
    if (!ctx) { ctx = ctxIn; master = masterIn; }
    if (!chains[name]) {
      build(name);
      if (pending[name]) { Object.assign(chains[name].params, pending[name]); }
    }
    apply(chains[name]);
    return chains[name].input;
  }

  function set(name, patch) {
    if (!chains[name]) {
      pending[name] = Object.assign(pending[name] || {}, patch || {});
      if (patch && Array.isArray(patch.eq)) pending[name].eq = patch.eq.slice();
      return pending[name];
    }
    Object.assign(chains[name].params, patch || {});
    if (patch && Array.isArray(patch.eq)) chains[name].params.eq = patch.eq.slice();
    apply(chains[name]);
    return chains[name].params;
  }

  function get(name) {
    if (chains[name]) return JSON.parse(JSON.stringify(chains[name].params));
    if (pending[name]) return Object.assign(defaults(), JSON.parse(JSON.stringify(pending[name])));
    return null;
  }
  function defaults() { return JSON.parse(JSON.stringify(DEFAULTS)); }

  function ensure(ctxIn, masterIn, name) {
    if (!ctx) { ctx = ctxIn; master = masterIn; }
    if (!chains[name]) { build(name); if (pending[name]) Object.assign(chains[name].params, pending[name]); }
    apply(chains[name]);
    return chains[name];
  }

  function loadIR(name, arrayBuffer) {
    if (!ctx) return Promise.reject(new Error('Audio no iniciado'));
    var ch = chains[name];
    if (!ch) return Promise.reject(new Error('Cadena no creada'));
    return ctx.decodeAudioData(arrayBuffer).then(function (buf) {
      ch.irConv.buffer = buf;
      ch.params.ir = 1;
      apply(ch);
      return buf.duration;
    });
  }

  function clearIR(name) {
    var ch = chains[name];
    if (!ch) return;
    ch.irConv.buffer = null;
    ch.params.ir = 0;
    apply(ch);
  }

  function hasIR(name) {
    return !!(chains[name] && chains[name].irConv.buffer);
  }

  window.FxBus = {
    input: input,
    set: set,
    get: get,
    ensure: ensure,
    loadIR: loadIR,
    clearIR: clearIR,
    hasIR: hasIR,
    layers: function () { return Object.keys(chains); },
    defaults: defaults
  };
})();
