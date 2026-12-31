// Every sound is synthesised with WebAudio; there are no audio files.
import { G, clamp, rand, myTeam } from './g.js';

export class Audio3D {
  constructor() {
    this.ctx = null;
    this.vol = 0.7;
  }

  // Must be called from a user gesture
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.master = c.createGain();
    this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.16;
    this.duck = c.createBiquadFilter(); // muffles the world after a flash or near blast
    this.duck.type = 'lowpass'; this.duck.frequency.value = 20000;
    this.world = c.createGain();
    this.world.connect(this.duck).connect(comp);
    this.ui = c.createGain();
    this.ui.connect(comp);
    comp.connect(this.master).connect(c.destination);

    const n = c.sampleRate * 2, buf = (this.noise = c.createBuffer(1, n, c.sampleRate)), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;

    const len = c.sampleRate * 1.7, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const o = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - t * 0.45);
        o[i] = lp * Math.pow(1 - t, 3.2);
      }
      for (const [ms, g] of [[23, 0.8], [41, 0.6], [67, 0.45], [103, 0.3]]) o[Math.floor((ms + ch * 5) * 0.001 * c.sampleRate)] += g;
    }
    this.verb = c.createConvolver();
    this.verb.buffer = ir;
    const vg = c.createGain();
    vg.gain.value = 0.5;
    this.verb.connect(vg).connect(this.world);
  }

  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }

  listen(cam, fwd, up) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      const t = this.ctx.currentTime + 0.01;
      for (const [k, v] of [['positionX', cam.x], ['positionY', cam.y], ['positionZ', cam.z], ['forwardX', fwd.x], ['forwardY', fwd.y], ['forwardZ', fwd.z], ['upX', up.x], ['upY', up.y], ['upZ', up.z]]) l[k].linearRampToValueAtTime(v, t);
    } else { l.setPosition(cam.x, cam.y, cam.z); l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z); }
    this.lp = { x: cam.x, y: cam.y, z: cam.z };
  }

  // Output node for a position (or the listener's own sounds when p is null)
  out(p, gain = 1, wet = 0.25, ref = 4) {
    const c = this.ctx, g = c.createGain();
    g.gain.value = gain;
    if (p && this.lp) {
      const d = Math.hypot(p.x - this.lp.x, p.y - this.lp.y, p.z - this.lp.z);
      const pan = c.createPanner();
      pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = 1.1;
      pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      const blocked = G.world && d > 3 && !G.world.los(this.lp.x, this.lp.y, this.lp.z, p.x, p.y + 0.8, p.z);
      f.frequency.value = clamp(18000 - d * 260, 2500, 18000) * (blocked ? 0.3 : 1);
      g.connect(f).connect(pan).connect(this.world);
    } else g.connect(this.world);
    if (wet) { const s = c.createGain(); s.gain.value = wet * (p ? 0.6 : 1); g.connect(s).connect(this.verb); }
    return g;
  }

  nz(out, { t = 0, len = 0.1, type = 'bandpass', f = 1000, f2, q = 1, g = 1, a = 0.001 }) {
    const c = this.ctx, t0 = c.currentTime + t, s = c.createBufferSource(), fl = c.createBiquadFilter(), e = c.createGain();
    s.buffer = this.noise;
    fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t0);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + len);
    e.gain.setValueAtTime(0.0001, t0);
    e.gain.linearRampToValueAtTime(g, t0 + a);
    e.gain.exponentialRampToValueAtTime(0.0001, t0 + a + len);
    s.connect(fl).connect(e).connect(out);
    s.start(t0, rand(1.5)); s.stop(t0 + a + len + 0.02);
  }

  tone(out, { t = 0, len = 0.1, type = 'sine', f = 440, f2, g = 0.5, a = 0.002 }) {
    const c = this.ctx, t0 = c.currentTime + t, o = c.createOscillator(), e = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + len);
    e.gain.setValueAtTime(0.0001, t0);
    e.gain.linearRampToValueAtTime(g, t0 + a);
    e.gain.exponentialRampToValueAtTime(0.0001, t0 + a + len);
    o.connect(e).connect(out);
    o.start(t0); o.stop(t0 + a + len + 0.02);
  }

  shot(a, d) {
    if (!this.ctx) return;
    const s = d.snd, mine = a.isPlayer, v = s.vol * (mine ? 0.62 : 0.95), k = rand(0.95, 1.05);
    const o = this.out(mine ? null : { x: a.pos.x, y: a.eyeY, z: a.pos.z }, v, 0.3 * s.tail + 0.12, 7);
    this.nz(o, { len: 0.022, type: 'highpass', f: 3200 * k, g: 0.9 * s.crack, q: 0.6 });
    this.nz(o, { len: s.len, type: 'lowpass', f: 5200 * s.crack * k, f2: 380, g: 1.15, q: 0.8 });
    this.nz(o, { len: s.len * 0.55, f: 1250 * k, f2: 500, g: 0.9, q: 0.9 });
    this.tone(o, { len: s.len * 0.8, f: s.body * 1.9 * k, f2: s.body * 0.42, g: 1.1 });
    this.nz(o, { t: 0.02, len: 0.3 + s.tail * 0.55, type: 'lowpass', f: 1100, f2: 160, g: 0.24 * s.tail, a: 0.02 });
    if (mine) { this.nz(o, { t: 0.026, len: 0.02, f: 2600, q: 4, g: 0.22 }); this.tone(o, { len: 0.09, f: 70, f2: 38, g: 0.55 }); }
  }

  click(o, t, f = 2200, g = 0.5) {
    this.nz(o, { t, len: 0.022, f, q: 5, g });
    this.nz(o, { t: t + 0.006, len: 0.045, f: f * 0.45, q: 3, g: g * 0.7 });
  }

  reload(a, d) {
    if (!this.ctx) return;
    const o = this.of(a, null, a.isPlayer ? 0.5 : 0.35), r = d.reload;
    this.click(o, r * 0.2, 1700, 0.7);
    this.nz(o, { t: r * 0.24, len: 0.12, f: 900, f2: 500, q: 1.5, g: 0.3 });
    this.click(o, r * 0.6, 1300, 0.95);
    this.tone(o, { t: r * 0.6, len: 0.05, f: 180, f2: 90, g: 0.35 });
    this.click(o, r * 0.8, 2500, 0.65);
    this.click(o, r * 0.86, 1900, 0.8);
  }

  cycle(a, d) {
    if (!this.ctx) return;
    const o = this.of(a, null, a.isPlayer ? 0.5 : 0.4), k = d.mode === 'bolt' ? 1.35 : 1, b = 60 / d.rpm;
    this.click(o, b * 0.35, 1500 * k, 0.9); this.nz(o, { t: b * 0.37, len: 0.08, f: 1500 * k, f2: 800, q: 2, g: 0.35 });
    this.click(o, b * 0.62, 1150 * k, 1); this.nz(o, { t: b * 0.58, len: 0.07, f: 900 * k, f2: 1500, q: 2, g: 0.3 });
  }

  // A named sound coming from an actor. Passing null just returns the output node.
  of(a, name, gain = 1) {
    if (!this.ctx) return null;
    const p = a.isPlayer && a.alive ? null : { x: a.pos.x, y: a.eyeY, z: a.pos.z };
    if (!name) return this.out(p, gain, 0.12, 2.5);
    this.play(name, p, gain * (a.isPlayer ? 0.6 : 0.8));
  }
  at(name, p, gain = 1) {
    if (!this.ctx) return;
    const pl = G.player, own = pl && p === pl.pos;
    this.play(name, own ? null : { x: p.x, y: p.y + 0.2, z: p.z }, gain * (own ? 0.55 : 1));
  }

  play(name, p, g) {
    const o = this.out(p, g, 0.18, 3), n = (x) => this.nz(o, x), t = (x) => this.tone(o, x);
    switch (name) {
      case 'swap': n({ len: 0.09, f: 700, f2: 1300, q: 1, g: 0.35 }); this.click(o, 0.22, 1900, 0.5); break;
      case 'dry': this.click(o, 0, 3000, 0.7); break;
      case 'shell': this.click(o, 0, 1400, 0.8); t({ len: 0.04, f: 260, f2: 150, g: 0.25 }); break;
      case 'pin': this.click(o, 0, 3600, 0.5); t({ t: 0.03, len: 0.12, f: 4200, g: 0.06 }); break;
      case 'throw': n({ len: 0.16, f: 500, f2: 1500, q: 0.9, g: 0.5, a: 0.04 }); break;
      case 'swing': n({ t: 0.05, len: 0.16, f: 600, f2: 2200, q: 1, g: 0.7, a: 0.05 }); break;
      case 'stab': n({ len: 0.08, type: 'lowpass', f: 1800, f2: 300, g: 1.2 }); t({ len: 0.12, f: 130, f2: 50, g: 0.8 }); break;
      case 'stim': n({ len: 0.35, type: 'highpass', f: 4500, g: 0.25, a: 0.02 }); t({ t: 0.1, len: 0.4, f: 320, f2: 640, g: 0.12 }); break;
      case 'stick': n({ len: 0.05, f: 900, q: 2, g: 0.9 }); t({ len: 0.06, f: 300, f2: 120, g: 0.5 }); break;
      case 'bounce': t({ len: 0.06, f: 1500, f2: 900, g: 0.25 }); n({ len: 0.05, f: 1900, q: 3, g: 0.7 }); break;
      case 'casing': t({ len: 0.05, f: rand(4200, 5600), g: 0.14 }); t({ t: 0.07, len: 0.04, f: rand(4200, 5600), g: 0.08 }); break;
      case 'impact': n({ len: 0.05, f: rand(1300, 2600), f2: 600, q: 1.2, g: 0.6 }); break;
      case 'hiss': n({ len: 2.2, type: 'highpass', f: 3000, g: 0.4, a: 0.05 }); n({ len: 0.12, type: 'lowpass', f: 900, g: 1 }); break;
      case 'jump': n({ len: 0.07, f: 420, f2: 800, q: 1, g: 0.4 }); break;
      case 'land': n({ len: 0.09, type: 'lowpass', f: 700, f2: 140, g: 1 }); t({ len: 0.09, f: 95, f2: 45, g: 0.7 }); break;
      case 'slide': n({ len: 0.55, f: 1100, f2: 420, q: 0.7, g: 0.55, a: 0.03 }); break;
      case 'dive': n({ len: 0.2, f: 400, f2: 900, q: 0.8, g: 0.5, a: 0.04 }); n({ t: 0.42, len: 0.16, type: 'lowpass', f: 600, f2: 120, g: 1.1 }); break;
      case 'mantle': n({ len: 0.09, f: 500, q: 1, g: 0.6 }); n({ t: 0.2, len: 0.12, type: 'lowpass', f: 600, g: 0.6 }); break;
      case 'fall': n({ t: 0.35, len: 0.14, type: 'lowpass', f: 420, f2: 90, g: 1.2 }); this.click(o, 0.45, 1400, 0.4); break;
    }
  }

  step(a, loud) {
    if (!this.ctx) return;
    const mine = a.isPlayer, enemy = !mine && G.player && a.team !== G.player.team;
    const o = this.out(mine ? null : { x: a.pos.x, y: a.pos.y, z: a.pos.z }, loud * (mine ? 0.2 : enemy ? 0.95 : 0.4), 0.1, 3), k = rand(0.85, 1.15);
    this.nz(o, { len: 0.055, type: 'lowpass', f: 850 * k, f2: 200, g: 1 });
    this.nz(o, { t: 0.018, len: 0.035, f: 2300 * k, q: 1.2, g: 0.26 });
  }

  explosion(p) {
    if (!this.ctx) return;
    const o = this.out(p, 1.5, 0.7, 9);
    this.nz(o, { len: 0.05, type: 'highpass', f: 1800, g: 1 });
    this.nz(o, { len: 0.9, type: 'lowpass', f: 2600, f2: 70, g: 1.7 });
    this.tone(o, { len: 0.75, f: 105, f2: 24, g: 1.6 });
    this.nz(o, { t: 0.12, len: 1.3, type: 'lowpass', f: 500, f2: 90, g: 0.6, a: 0.05 });
    const d = this.lp ? Math.hypot(p.x - this.lp.x, p.z - this.lp.z) : 99;
    if (d < 6) this.muffle(0.5 + (6 - d) * 0.25);
  }
  flashPop(p) {
    if (!this.ctx) return;
    const o = this.out(p, 1.3, 0.6, 8);
    this.nz(o, { len: 0.16, type: 'highpass', f: 900, g: 1.5 });
    this.tone(o, { len: 0.2, f: 220, f2: 50, g: 1 });
  }
  muffle(sec) {
    const f = this.duck.frequency, t = this.ctx.currentTime;
    f.cancelScheduledValues(t); f.setValueAtTime(520, t); f.exponentialRampToValueAtTime(20000, t + sec);
  }
  ringing(s) {
    if (!this.ctx) return;
    this.muffle(3 * s);
    this.tone(this.ui, { len: 3.2 * s, f: 4100, g: 0.1 * s });
    this.tone(this.ui, { len: 2.6 * s, f: 6230, g: 0.05 * s });
  }

  whiz() {
    if (!this.ctx) return;
    const o = this.out(null, 0.5, 0.1);
    this.nz(o, { len: 0.02, type: 'highpass', f: 4500, g: 1 });
    this.nz(o, { len: 0.11, f: 3400, f2: 900, q: 4, g: 0.6 });
  }
  hit(head, kill) {
    if (!this.ctx) return;
    const o = this.ui;
    this.nz(o, { len: 0.028, f: head ? 3400 : 2300, q: 3, g: 0.55 });
    if (head) this.tone(o, { len: 0.12, f: 2650, g: 0.16 });
    if (kill) { this.tone(o, { t: 0.045, len: 0.14, type: 'triangle', f: 620, f2: 410, g: 0.42 }); this.nz(o, { t: 0.045, len: 0.09, type: 'lowpass', f: 1400, f2: 300, g: 0.5 }); }
  }
  hurt() { if (this.ctx) { this.tone(this.ui, { len: 0.11, f: 150, f2: 60, g: 0.5 }); this.nz(this.ui, { len: 0.06, type: 'lowpass', f: 900, g: 0.35 }); } }

  // ---- interface and music cues
  uiClick() { if (this.ctx) this.click(this.ui, 0, 2400, 0.2); }
  tick() { if (this.ctx) this.tone(this.ui, { len: 0.05, type: 'square', f: 1150, g: 0.05 }); }
  beep(go) { if (this.ctx) { this.tone(this.ui, { len: go ? 0.4 : 0.1, type: 'triangle', f: go ? 880 : 520, g: 0.26 }); if (go) this.tone(this.ui, { len: 0.5, f: 440, g: 0.22 }); } }
  chord(notes, t, len, g) {
    for (const f of notes) { this.tone(this.ui, { t, len, type: 'sawtooth', f, g: g * 0.22, a: 0.02 }); this.tone(this.ui, { t, len: len * 1.2, type: 'triangle', f: f / 2, g: g * 0.5, a: 0.02 }); }
    this.nz(this.ui, { t, len: 0.3, type: 'lowpass', f: 300, f2: 50, g: g * 1.2 });
  }
  overtime() { if (this.ctx) for (const t of [0, 0.32]) this.chord([146.8, 155.6], t, 0.22, 0.34); }
  stinger(winner, final) {
    if (!this.ctx) return;
    const win = winner === myTeam();
    const A = win ? [[146.8, 220], [174.6, 261.6], [220, 293.7, 440]] : [[146.8, 174.6], [130.8, 155.6], [98, 146.8, 116.5]];
    A.forEach((c, i) => this.chord(c, 0.25 + i * 0.2, i === 2 ? (final ? 2.4 : 1.2) : 0.18, 0.3));
  }
}
