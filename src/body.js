// The soldier's shape: body, fitted gear, boots and four heads, all as distance functions.
// Bind pose: standing, arms 40 degrees out. -z is forward, -x is the soldier's left.
import * as THREE from 'three';
import { cap, ell, box, smin, smax, sstep, noise, sculpt, paint } from './sculpt.js';

export const BONES = ['pelvis', 'chest', 'uaL', 'faL', 'uaR', 'faR', 'thL', 'shL', 'thR', 'shR'];
const S = 0.643, C = 0.766;
export const BIND = {
  pelvis: [0, 0.95, 0], chest: [0, 1.45, 0],
  uaL: [-0.185, 1.39, 0], faL: [-0.185 - 0.27 * S, 1.39 - 0.27 * C, 0], uaR: [0.185, 1.39, 0], faR: [0.185 + 0.27 * S, 1.39 - 0.27 * C, 0],
  thL: [-0.095, 0.95, 0], shL: [-0.095, 0.52, 0], thR: [0.095, 0.95, 0], shR: [0.095, 0.52, 0],
};
export const ARM_DIR = { L: [-S, -C, 0], R: [S, -C, 0] };
const EX = 0.185 + 0.27 * S, EY = 1.39 - 0.27 * C, WX = EX + 0.235 * S, WY = EY - 0.235 * C;

const torso = (x, y, z) => {
  const a = Math.abs(x);
  let d = ell(a, y, z, 0.045, 1.285, 0.004, 0.142, 0.19, 0.118);
  d = smin(d, ell(a, y, z, 0.07, 1.33, -0.055, 0.085, 0.075, 0.06), 0.06); // chest
  d = smin(d, ell(x, y, z, 0, 1.09, 0.0, 0.142, 0.17, 0.106), 0.09);
  d = smin(d, ell(x, y, z, 0, 0.955, 0.008, 0.158, 0.105, 0.118), 0.08);
  return d;
};
const traps = (x, y, z) => cap(Math.abs(x), y, z, 0.03, 1.475, 0.012, 0.175, 1.405, 0.008, 0.052, 0.055);
const leg = (a, y, z) => {
  let d = cap(a, y, z, 0.092, 0.93, 0.006, 0.096, 0.54, -0.004, 0.096, 0.066);
  d = smin(d, cap(a, y, z, 0.096, 0.52, -0.004, 0.096, 0.36, 0.014, 0.064, 0.067), 0.05); // calf
  d = smin(d, cap(a, y, z, 0.096, 0.36, 0.014, 0.096, 0.17, 0.004, 0.067, 0.058), 0.05);
  return smin(d, ell(a, y, z, 0.075, 0.915, 0.062, 0.09, 0.095, 0.085), 0.06);
};
const arm = (a, y, z) => {
  const d = cap(a, y, z, 0.18, 1.392, 0.002, EX, EY, 0.004, 0.069, 0.051);
  return smin(d, cap(a, y, z, EX, EY, 0.004, WX, WY, -0.002, 0.053, 0.037), 0.03);
};

function cloth(x, y, z) {
  const a = Math.abs(x);
  let d = smin(torso(x, y, z), traps(x, y, z), 0.05);
  d = smin(d, arm(a, y, z), 0.045);
  const L = leg(a, y, z);
  d = smin(d, L, 0.035);
  d = smin(d, box(a, y, z, 0.183, 0.7, 0.012, 0.022, 0.075, 0.058, 0.014), 0.012); // cargo pocket
  d = smin(d, Math.hypot(Math.hypot(x, z - 0.004) - 0.07, (y - 1.495) * 0.8) - 0.016, 0.02); // collar
  if (Math.abs(d) < 0.03) {
    // cloth bunches up where joints bend
    const w = noise(x * 13 + 5, y * 13, z * 13) * 6.283;
    const knee = Math.exp(-(((y - 0.52) / 0.09) ** 2)), ank = Math.exp(-(((y - 0.21) / 0.06) ** 2)), waist = Math.exp(-(((y - 1.02) / 0.09) ** 2)), groin = Math.exp(-(((y - 0.86) / 0.06) ** 2)) * (a < 0.2 ? 1 : 0);
    const el = Math.exp(-(((a - EX) ** 2 + (y - EY) ** 2) / 0.006)), sh = Math.exp(-(((a - 0.2) ** 2 + (y - 1.36) ** 2) / 0.006));
    const low = a < 0.24 ? 1 : 0;
    d += Math.sin(y * 125 + w + x * 30) * 0.0042 * low * (knee * 0.8 + ank * 1.3 + waist * 0.7) + Math.sin(y * 70 + a * 90 + w) * 0.0038 * groin * low;
    d += Math.sin((a * S - y * C) * 135 + w) * 0.0034 * el + Math.sin(y * 80 - a * 60 + w) * 0.003 * sh;
    d += (noise(x * 24, y * 24, z * 24) - 0.5) * 0.0045;
  }
  return d;
}

// ---- gear; `gid` remembers which piece was closest
let gid = 0;
function gear(x, y, z) {
  const a = Math.abs(x), t = torso(x, y, z), tt = smin(t, traps(x, y, z), 0.05);
  let best = 9;
  const put = (d, id, k = 0) => { if (d < best) gid = id; best = k ? smin(best, d, k) : Math.min(best, d); };
  // plate carrier follows the torso underneath
  const half = 0.168 - 0.046 * sstep(1.19, 1.38, y);
  const plate = smax(smax(t - 0.03, a - half, 0.025), Math.max(1.045 - y, y - 1.415), 0.025);
  put(plate + (Math.abs(((y * 26) % 1) - 0.5) < 0.17 ? -0.0016 : 0.0008), 1);
  put(smax(t - 0.02, Math.abs(y - 1.13) - 0.055, 0.012), 2); // cummerbund
  put(smax(smax(tt - 0.02, Math.abs(a - 0.098) - 0.027, 0.01), Math.max(1.35 - y, Math.abs(z) - 0.13), 0.01), 3);
  // front pouches
  const p = x > 0.043 ? x - 0.086 : x < -0.043 ? x + 0.086 : x;
  put(box(p, y, z, 0, 1.125, -0.166, 0.037, 0.066, 0.025, 0.01), 4);
  put(box(p, y, z, 0, 1.18, -0.169, 0.039, 0.021, 0.029, 0.008), 5);
  put(box(p, y, z, 0, 1.165, -0.198, 0.009, 0.03, 0.004, 0.003), 3);
  put(box(x, y, z, 0.03, 1.315, -0.168, 0.068, 0.043, 0.017, 0.01), 4);
  put(box(x, y, z, -0.09, 1.31, -0.158, 0.026, 0.05, 0.024, 0.008), 5);
  // radio, pack
  put(box(x, y, z, -0.125, 1.33, 0.135, 0.03, 0.06, 0.024, 0.008), 6);
  put(cap(x, y, z, -0.14, 1.38, 0.14, -0.146, 1.6, 0.146, 0.0095, 0.008), 6);
  put(box(x, y, z, 0.01, 1.245, 0.178, 0.112, 0.135, 0.045, 0.032), 4);
  put(box(x, y, z, 0.01, 1.2, 0.228, 0.075, 0.06, 0.018, 0.014), 5);
  put(cap(x, y, z, -0.1, 1.095, 0.19, 0.12, 1.095, 0.19, 0.042), 5);
  // belt line
  put(smax(t - 0.024, Math.abs(y - 0.985) - 0.024, 0.008), 7);
  put(box(x, y, z, 0, 0.985, -0.142, 0.026, 0.02, 0.008, 0.004), 6);
  put(box(a, y, z, 0.176, 0.952, -0.02, 0.028, 0.056, 0.05, 0.012), 8);
  put(box(x, y, z, -0.08, 0.95, 0.155, 0.055, 0.055, 0.03, 0.014), 8);
  // knee pads hug the leg
  const L = leg(a, y, z);
  put(smax(smax(L - 0.021, Math.hypot(a - 0.096, (y - 0.505) * 0.72) - 0.056, 0.016), z + 0.012, 0.016), 9);
  put(smax(L - 0.009, Math.abs(Math.abs(y - 0.5) - 0.05) - 0.01, 0.004), 10);
  // holster on the right thigh
  put(box(x, y, z, 0.196, 0.765, -0.012, 0.02, 0.085, 0.04, 0.012), 11);
  put(box(x, y, z, 0.198, 0.872, 0.016, 0.014, 0.04, 0.021, 0.008), 6);
  if (x > 0) put(smax(L - 0.008, Math.abs(y - 0.775) - 0.014, 0.004), 12);
  return best;
}

// ---- boots, origin at the ankle
let bid = 0;
function boot(x, y, z) {
  const up = smin(ell(x, y, z, 0, -0.036, -0.062, 0.047, 0.043, 0.128), cap(x, y, z, 0, -0.02, 0.014, 0, 0.14, 0.004, 0.052, 0.054), 0.05);
  const w = 0.042 + 0.012 * sstep(0.03, -0.12, z) - 0.02 * sstep(-0.13, -0.2, z);
  const sole = smax(smax(Math.abs(y + 0.072) - 0.014, Math.abs(x) - w, 0.02), Math.abs(z + 0.056) - 0.136, 0.05) + (y < -0.074 && Math.sin(z * 260) > 0.2 ? 0.003 : 0);
  const lace = box(x, y, z, 0, 0.0, -0.058, 0.02, 0.085, 0.012, 0.008) + (Math.sin(y * 330) > 0 ? 0 : 0.004);
  bid = sole < up - 0.002 ? 1 : lace < up ? 2 : 0;
  return Math.min(smin(up, sole, 0.006), lace);
}

// ---- heads, origin at the middle of the skull. `hid` as above
let hid = 0;
function skull(x, y, z) {
  const a = Math.abs(x);
  let d = ell(x, y, z, 0, 0.032, 0.012, 0.077, 0.092, 0.097);
  d = smin(d, ell(x, y, z, 0, -0.045, -0.03, 0.055, 0.06, 0.062), 0.045);
  d = smin(d, ell(x, y, z, 0, -0.083, -0.062, 0.025, 0.018, 0.02), 0.03); // chin
  d = smin(d, cap(a, y, z, 0.012, 0.026, -0.083, 0.045, 0.024, -0.07, 0.012), 0.02); // brow
  d = smin(d, ell(a, y, z, 0.044, -0.018, -0.06, 0.02, 0.016, 0.02), 0.025); // cheekbone
  d = smax(d, -ell(a, y, z, 0.032, 0.006, -0.092, 0.017, 0.011, 0.016), 0.012); // eye socket
  d = smin(d, cap(x, y, z, 0, 0.012, -0.087, 0, -0.022, -0.106, 0.008, 0.0125), 0.012); // nose
  d = smin(d, ell(a, y, z, 0.01, -0.025, -0.097, 0.009, 0.007, 0.01), 0.008);
  d = smin(d, ell(x, y, z, 0, -0.049, -0.085, 0.022, 0.006, 0.012), 0.008); // lips
  d = smin(d, ell(x, y, z, 0, -0.059, -0.083, 0.019, 0.006, 0.012), 0.006);
  d = smin(d, smax(ell(a, y, z, 0.079, -0.002, 0.014, 0.012, 0.031, 0.019), -ell(a, y, z, 0.09, 0, 0.01, 0.008, 0.02, 0.011), 0.006), 0.01); // ear
  return smin(d, cap(x, y, z, 0, -0.07, 0.022, 0, -0.21, 0.016, 0.056, 0.064), 0.035);
}

function head(v, x, y, z) {
  const a = Math.abs(x), s = skull(x, y, z);
  let best = s;
  hid = 0;
  const put = (d, id) => { if (d < best) { best = d; hid = id; } };
  const fold = Math.sin(y * 210 + noise(x * 22, y * 9, z * 22) * 9) * 0.0022;
  if (v.mask === 'gaiter') put(smax(s - 0.007 + fold * 0.7, y + 0.024 + Math.max(0, z) * 0.35, 0.006), 1);
  if (v.mask === 'balaclava') put(smax(s - 0.007 + fold * 0.4, -ell(x, y, z, 0, 0.007, -0.1, 0.064, 0.02, 0.05), 0.006), 1);
  if (v.scarf) put(Math.hypot(Math.hypot(x, z - 0.012) - 0.078, (y + 0.15) * 0.75) - 0.034 + fold * 2.2 + Math.sin(Math.atan2(x, z) * 9 + y * 60) * 0.002, 7);
  if (v.hat === 'helmet') {
    const edge = 0.047 - 0.04 * sstep(-0.02, 0.09, z) + (v.cut ? 0.006 * sstep(0.05, 0, Math.abs(z - 0.01)) : -0.022 * sstep(0.07, 0.0, Math.abs(z - 0.015)));
    const shell = ell(x, y, z, 0, 0.036, 0.012, 0.113, 0.121, 0.132);
    put(smax(shell, edge - y, 0.008), 2);
    put(smax(shell - 0.004, Math.abs(y - edge - 0.004) - 0.005, 0.003), 3);
    put(box(x, y, z, 0, 0.098, -0.108, 0.02, 0.022, 0.012, 0.005), 3); // night-vision mount
    put(box(x, y, z, 0, 0.108, -0.122, 0.011, 0.01, 0.01, 0.003), 3);
    put(box(a, y, z, 0.111, 0.066, 0.014, 0.007, 0.011, 0.05, 0.004), 3); // side rail
    put(box(x, y, z, 0, 0.052, 0.14, 0.032, 0.026, 0.012, 0.008), 6);
    put(cap(a, y, z, 0.088, 0.04, -0.02, 0.05, -0.084, -0.03, 0.005), 3); // chin strap
    if (v.goggles === 'up') { put(smax(shell - 0.017, box(x, y, z, 0, 0.088, -0.09, 0.076, 0.026, 0.07, 0.02), 0.006) , 4); put(smax(shell - 0.007, Math.abs(y - 0.082) - 0.011, 0.003), 6); }
  } else if (v.hat === 'cap') {
    put(smax(smax(ell(x, y, z, 0, 0.034, 0.012, 0.09, 0.099, 0.109), 0.044 - 0.02 * sstep(0, 0.1, z) - y, 0.006), -0.2, 0.01), 2);
    put(smax(Math.max(Math.abs(y - 0.049 + 9 * x * x + (z + 0.09) * 0.22 * (z < -0.09 ? -1 : 0)) - 0.0045, Math.hypot(x * 1.05, (z + 0.085) * 0.95) - 0.079), z + 0.07, 0.006), 8);
    put(ell(x, y, z, 0, 0.133, 0.012, 0.007, 0.004, 0.007), 3);
  } else if (v.hat === 'beanie') {
    put(smax(ell(x, y, z, 0, 0.034, 0.016, 0.091, 0.106, 0.112) + Math.sin(Math.atan2(x, z - 0.016) * 46) * 0.0009, 0.034 - 0.024 * sstep(-0.03, 0.08, z) - y, 0.006), 2);
    put(smax(ell(x, y, z, 0, 0.034, 0.016, 0.096, 0.108, 0.117), Math.abs(y - 0.05 + 0.024 * sstep(-0.03, 0.08, z)) - 0.015, 0.006), 2);
  }
  if (v.headset) {
    put(ell(a, y, z, 0.093, -0.004, 0.014, 0.026, 0.043, 0.036), 5);
    put(smax(ell(a, y, z, 0.093, -0.004, 0.014, 0.031, 0.036, 0.029), 0.108 - a, 0.004), 3);
    put(cap(x, y, z, -0.1, -0.03, -0.01, -0.066, -0.062, -0.09, 0.0045), 3);
    put(cap(x, y, z, -0.066, -0.062, -0.09, -0.028, -0.06, -0.108, 0.0045, 0.0065), 3);
    if (v.hat !== 'helmet') put(smax(Math.abs(Math.hypot(x, y - 0.03) - 0.112) - 0.006, Math.max(Math.abs(z - 0.014) - 0.012, 0.0 - y), 0.004), 5);
  }
  if (v.eyes === 'glasses') {
    put(smax(smax(s - 0.012, Math.abs(y - 0.006 + a * 0.1) - 0.0175, 0.008), z + 0.044, 0.006), 4);
    put(smax(smax(s - 0.0145, Math.abs(y - 0.022 + a * 0.08) - 0.0035, 0.002), z - 0.02, 0.004), 3);
  } else if (v.eyes === 'goggles') {
    const face = smax(s - 0.026, box(x, y, z, 0, 0.007, -0.08, 0.079, 0.034, 0.06, 0.026), 0.008);
    put(face, 3);
    put(smax(s - 0.0285, box(x, y, z, 0, 0.008, -0.09, 0.067, 0.024, 0.06, 0.02), 0.004), 4);
    put(smax(s - 0.012, Math.max(Math.abs(y - 0.012) - 0.012, -0.05 - z), 0.003), 6);
  }
  return best;
}

// ---------------------------------------------------------------- colours
const c = (h) => new THREE.Color(h);
const TEAM = [
  { camo: ['#5f6d76', '#3b464e', '#7c888c', '#545952'], gear: '#2f373c', gear2: '#3a444a', strap: '#1f2529', hard: '#17191b', helmet: '#4b565d', mask: '#2b3237', scarf: '#4a5a66', glove: '#23272a' },
  { camo: ['#94815c', '#604f36', '#b19e74', '#6b6641'], gear: '#4a3d2a', gear2: '#5a4b33', strap: '#30271a', hard: '#191715', helmet: '#7a6846', mask: '#2c241d', scarf: '#7a3527', glove: '#2b2620' },
].map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Array.isArray(v) ? v.map(c) : c(v)])));
export const GLOVE = TEAM.map((t) => t.glove);

export const LOOKS = [
  [{ skin: '#c08a68', stubble: 0.35, hat: 'helmet', cut: true, headset: true, eyes: 'glasses', goggles: 'up', mask: 'gaiter' }, { skin: '#7a4e36', stubble: 0.5, hat: 'cap', headset: true, eyes: 'glasses' }],
  [{ skin: '#c79a7a', stubble: 0, hat: 'helmet', eyes: 'goggles', mask: 'balaclava', scarf: true }, { skin: '#b98260', stubble: 0.3, hat: 'beanie', headset: true, eyes: 'glasses', mask: 'balaclava', scarf: true }],
];

const tmp = new THREE.Color();
const camo = (p, x, y, z) => {
  const q = (k, s) => noise(x * k + s, y * k * 1.25 + s, z * k) * 0.65 + noise(x * k * 2.3 + s, y * k * 2.3, z * k * 2.3 + s) * 0.35;
  const k = q(11, 20) > 0.57 ? p[1] : q(12, 50) > 0.585 ? p[2] : q(9, 80) > 0.6 ? p[3] : p[0];
  return tmp.copy(k).multiplyScalar(0.92 + noise(x * 60, y * 60, z * 60) * 0.16);
};

const seg = (x, y, z, a, b, r) => Math.max(0, cap(x, y, z, ...a, ...b, 0)) / r;
const HAND = { L: [-WX, WY, 0], R: [WX, WY, 0] };
function weights(x, y, z) {
  const s = x < 0 ? 'L' : 'R', i = x < 0 ? 0 : 2, a = Math.abs(x), out = [];
  const add = (bone, k, m = 1) => { const w = Math.exp(-5.5 * k) * m; if (w * m > 1e-7) out.push([bone, w]); };
  const inn = 1 - sstep(0.185, 0.26, a), low = sstep(0.79, 0.93, y);
  if (y > 0.7) {
    add(1, seg(x, y, z, [0, 1.16, 0], [0, 1.45, 0], 0.17), inn * low);
    add(0, seg(x, y, z, [0, 0.93, 0], [0, 1.03, 0], 0.16), inn * low);
  }
  if (y > 0.88 || a > 0.3) if (a > 0.12) {
    const m = sstep(0.12, 0.2, a);
    add(2 + i, seg(x, y, z, BIND['ua' + s], BIND['fa' + s], 0.06), m);
    add(3 + i, seg(x, y, z, BIND['fa' + s], HAND[s], 0.05), m);
  }
  if (a < 0.3 && y < 1.02) {
    const sx = x < 0 ? -0.095 : 0.095, up = 1 - sstep(0.9, 1.02, y), mid = sstep(0.0, 0.03, a) * 0.5 + 0.5;
    add(6 + i, seg(x, y, z, [sx, 0.9, 0], [sx, 0.52, 0], 0.09), up * mid);
    add(7 + i, seg(x, y, z, [sx, 0.52, 0], [sx, 0.09, 0], 0.07), up * mid);
  }
  return out.length ? out : [[a > 0.3 ? 3 + i : 1, 1]];
}

const cache = {};
const once = (k, f) => (cache[k] ||= f());

export const clothMesh = (team) => once('cloth' + team, () => {
  const p = TEAM[team].camo;
  return paint(once('clothShape', () => sculpt(cloth, [-0.6, 0.12, -0.2], [0.6, 1.56, 0.2], 0.0125)), (x, y, z) => ({ c: camo(p, x, y, z).clone(), r: 0.95, w: weights(x, y, z) }));
});

export const gearMesh = (team) => once('gear' + team, () => {
  const t = TEAM[team];
  const col = [null, t.gear, t.strap, t.strap, t.gear2, t.gear, t.hard, t.strap, t.gear2, t.hard, t.strap, t.hard, t.strap];
  const rg = [0, 0.88, 0.85, 0.82, 0.88, 0.86, 0.45, 0.8, 0.88, 0.5, 0.85, 0.5, 0.85];
  return paint(once('gearShape', () => sculpt(gear, [-0.25, 0.4, -0.23], [0.25, 1.66, 0.27], 0.0102)), (x, y, z) => {
    gear(x, y, z);
    const id = gid, L = x < 0;
    const w = id >= 9 ? (id === 9 || id === 10 ? [[L ? 7 : 9, 0.65], [L ? 6 : 8, 0.35]] : [[8, 1]]) : id === 7 || id === 8 || (id === 6 && y < 1.02 && y > 0.94) ? [[0, 1]] : id === 6 && y < 0.94 ? [[8, 1]] : [[1, 1]];
    return { c: col[id].clone().multiplyScalar(0.88 + noise(x * 70, y * 70, z * 70) * 0.24), r: rg[id], w };
  });
});

export const bootMesh = (team) => once('boot' + team, () => {
  const b = c(team ? '#4c3b27' : '#2a2a29'), sole = c('#141414'), lace = c(team ? '#2a2118' : '#161616');
  return paint(once('bootShape', () => sculpt(boot, [-0.075, -0.095, -0.22], [0.075, 0.16, 0.1], 0.0085)), (x, y, z) => {
    boot(x, y, z);
    return { c: (bid === 1 ? sole : bid === 2 ? lace : b).clone().multiplyScalar(0.85 + noise(x * 40, y * 40, z * 40) * 0.3), r: bid === 1 ? 0.75 : 0.62 };
  });
});

export const headMesh = (team, look) => once('head' + team + look, () => {
  const v = LOOKS[team][look], t = TEAM[team], skin = c(v.skin), dark = c('#2a1d17'), lens = c(team ? '#2a1608' : '#0c1a20'), lip = c('#8a4a3c');
  const f = (x, y, z) => head(v, x, y, z);
  return paint(sculpt(f, [-0.135, -0.215, -0.19], [0.135, 0.17, 0.17], 0.006), (x, y, z) => ({ ...shade(x, y, z), w: [[0, sstep(-0.2, -0.09, y)], [1, 1 - sstep(-0.2, -0.09, y)]] }));
  function shade(x, y, z) {
    f(x, y, z);
    const g = 0.9 + noise(x * 80, y * 80, z * 80) * 0.2;
    if (hid === 0) {
      const k = tmp.copy(skin), jaw = sstep(-0.012, -0.045, y) * sstep(0.05, -0.02, z) * v.stubble;
      k.lerp(dark, jaw * (0.65 + noise(x * 300, y * 300, z * 300) * 0.5));
      if (Math.abs(y + 0.054) < 0.01 && Math.abs(x) < 0.024 && z < -0.07) k.lerp(lip, 0.45);
      if (y > 0.05 || (z > 0.02 && y > -0.04)) k.lerp(dark, 0.8);
      return { c: k.clone().multiplyScalar(g), r: 0.6 };
    }
    if (hid === 1) return { c: t.mask.clone().multiplyScalar(g), r: 0.95 };
    if (hid === 2) return v.hat === 'helmet' ? { c: camo(t.camo, x * 1.6, y * 1.6, z * 1.6).clone().lerp(t.helmet, 0.45), r: 0.78 } : { c: (v.hat === 'cap' ? t.gear2 : t.mask).clone().multiplyScalar(g), r: 0.95 };
    if (hid === 8) return { c: t.gear2.clone().multiplyScalar(g * 0.85), r: 0.9 };
    if (hid === 3) return { c: t.hard.clone(), r: 0.45 };
    if (hid === 4) return { c: lens.clone(), r: 0.06 };
    if (hid === 5) return { c: t.gear2.clone().multiplyScalar(0.8), r: 0.55 };
    if (hid === 6) return { c: t.strap.clone().multiplyScalar(g), r: 0.85 };
    return { c: t.scarf.clone().multiplyScalar(0.8 + 0.4 * noise(x * 50, y * 90, z * 50)), r: 0.97 };
  }
});
