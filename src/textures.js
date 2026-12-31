// Procedural surface textures: colour, normal and roughness maps generated at load.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './g.js';

const N = 512;

function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(u, v, f, s) {
  const x = u * f, y = v * f;
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = xi % f, x1 = (xi + 1) % f, y0 = yi % f, y1 = (yi + 1) % f;
  return lerp(lerp(hash(x0, y0, s), hash(x1, y0, s), fx), lerp(hash(x0, y1, s), hash(x1, y1, s), fx), fy);
}
function fbm(u, v, f, oct, s = 1) {
  let a = 0.5, sum = 0, tot = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * noise(u, v, f, s + i);
    tot += a;
    a *= 0.5;
    f *= 2;
  }
  return sum / tot;
}
const crack = (u, v, f, s) => {
  const n = Math.abs(fbm(u, v, f, 4, s) - 0.5);
  return 1 - smooth(0, 0.012, n);
};
const edge = (x, w) => Math.min(smooth(0, w, x), smooth(0, w, 1 - x)); // 0 at tile border, 1 inside

// Each surface returns [r, g, b, height, roughness], all 0..1. `m` = metres per tile.
const SURF = {
  concrete: { m: 4, n: 2.2, f(u, v) {
    const n = fbm(u, v, 6, 5, 3), st = fbm(u, v, 3, 3, 9), fine = noise(u, v, 128, 5);
    const seam = Math.min(edge((u * 2) % 1, 0.012), edge((v * 2) % 1, 0.012));
    const pit = smooth(0.8, 0.9, noise(u, v, 64, 12)) * 0.5;
    const c = 0.5 + (n - 0.5) * 0.3 + (fine - 0.5) * 0.06 - smooth(0.5, 0.8, st) * 0.13 - (1 - seam) * 0.18 - pit * 0.12;
    return [c * 1.0, c * 0.985, c * 0.95, n * 0.35 + seam * 0.5 - pit * 0.35 + fine * 0.06, 0.86 + fine * 0.1];
  } },
  asphalt: { m: 5, n: 2.4, f(u, v) {
    const fine = noise(u, v, 200, 5), n = fbm(u, v, 5, 4, 3), cr = crack(u, v, 5, 21);
    const wet = smooth(0.56, 0.68, fbm(u, v, 3, 3, 40));
    const c = 0.25 + (n - 0.5) * 0.14 + (fine - 0.5) * 0.13 - cr * 0.12 - wet * 0.07;
    return [c, c * 1.0, c * 1.02, fine * 0.5 * (1 - wet * 0.8) - cr * 0.6, lerp(0.95, 0.3, wet)];
  } },
  brick: { m: 2.4, n: 3, f(u, v) {
    const row = Math.floor(v * 20), off = (row % 2) * 0.5;
    const x = (u * 6 + off), col = Math.floor(x) % 6;
    const e = Math.min(edge(x % 1, 0.045), edge((v * 20) % 1, 0.12));
    const id = hash(col, row, 7), n = fbm(u, v, 12, 4, 2);
    const k = 0.75 + id * 0.4 + (n - 0.5) * 0.4;
    const m = 0.42 + (n - 0.5) * 0.25;
    return [lerp(m, 0.5 * k, e), lerp(m * 0.97, 0.33 * k, e), lerp(m * 0.92, 0.27 * k, e), e * 0.8 + n * 0.25, 0.9];
  } },
  corr: { m: 2.4, n: 5, f(u, v) {
    const s = Math.sin(u * Math.PI * 2 * 9);
    const rib = smooth(-0.45, 0.45, s);
    const n = fbm(u, v, 8, 4, 4);
    const rust = smooth(0.6, 0.72, fbm(u, v * 0.999, 10, 4, 33));
    const c = 0.82 + (n - 0.5) * 0.2 - (1 - rib) * 0.1;
    return [lerp(c, 0.45, rust), lerp(c, 0.27, rust), lerp(c, 0.16, rust), rib * 0.9 + rust * 0.06, lerp(0.5, 0.95, rust)];
  } },
  plaster: { m: 4, n: 1.6, f(u, v) {
    const n = fbm(u, v, 5, 5, 6), fine = noise(u, v, 90, 2), cr = crack(u, v, 4, 51);
    const bare = smooth(0.66, 0.69, fbm(u, v, 5, 4, 77));
    const c = 0.8 + (n - 0.5) * 0.2 - cr * 0.2;
    return [lerp(c, 0.55, bare), lerp(c * 0.95, 0.47, bare), lerp(c * 0.86, 0.4, bare), n * 0.3 + fine * 0.12 - cr * 0.3 - bare * 0.35, 0.93];
  } },
  tile: { m: 3, n: 2, f(u, v) {
    const x = u * 5, y = v * 5, id = hash(Math.floor(x), Math.floor(y), 3);
    const e = Math.min(edge(x % 1, 0.03), edge(y % 1, 0.03)), n = fbm(u, v, 8, 5, 6);
    const c = 0.58 + (id - 0.5) * 0.14 + (n - 0.5) * 0.26;
    return [lerp(0.3, c * 1.06, e), lerp(0.27, c * 0.93, e), lerp(0.24, c * 0.78, e), e * 0.6 + n * 0.25 + id * 0.1, lerp(0.95, 0.62 + n * 0.3, e)];
  } },
  crate: { m: 0, n: 3, f(u, v) {
    const frame = u < 0.12 || u > 0.88 || v < 0.12 || v > 0.88;
    const diag = !frame && Math.abs(u - v) < 0.075;
    const t = frame ? (v < 0.12 || v > 0.88 ? v : u) : u;
    const plank = frame || diag ? 1 : edge((u * 5) % 1, 0.04);
    const along = frame && (v < 0.12 || v > 0.88);
    const g = fbm(along ? v : diag ? u - v + 0.5 : u, (along ? u : v) * 0.12, 40, 3, frame ? 8 : 4);
    const id = hash(Math.floor(u * 5), frame ? 9 : 2, 5);
    const c = (0.62 + (g - 0.5) * 0.45 + (id - 0.5) * 0.12) * (0.55 + 0.45 * plank) * (frame || diag ? 1.05 : 0.86);
    const lip = frame ? Math.min(1, Math.min(Math.abs(t - 0.12), Math.abs(t - 0.88)) * 60) : 1;
    return [c, c * 0.82, c * 0.62, (frame || diag ? 0.8 : 0.3) * lip + g * 0.12 + plank * 0.1, 0.82];
  } },
  wood: { m: 2, n: 2.5, f(u, v) {
    const id = hash(Math.floor(u * 8), 1, 5), e = edge((u * 8) % 1, 0.05);
    const g = fbm(u, (v * 0.1 + id) % 1, 48, 3, 4);
    const c = (0.5 + (g - 0.5) * 0.4 + (id - 0.5) * 0.18) * (0.5 + 0.5 * e);
    return [c, c * 0.75, c * 0.52, e * 0.6 + g * 0.3, 0.8];
  } },
  metal: { m: 2, n: 1.8, f(u, v) {
    const n = fbm(u, v, 8, 4, 6), scr = noise(u, (v * 0.03) % 1, 256, 8);
    const x = (u * 2) % 1, y = (v * 2) % 1;
    const seam = Math.min(edge(x, 0.014), edge(y, 0.014));
    const rv = Math.hypot(Math.min(x, 1 - x) - 0.05, ((y * 6) % 1 - 0.5) / 6);
    const rivet = 1 - smooth(0.008, 0.014, rv);
    const c = 0.6 + (n - 0.5) * 0.24 + (scr - 0.5) * 0.08 - (1 - seam) * 0.25;
    return [c, c, c * 1.02, seam * 0.6 + rivet * 0.5 + scr * 0.04, clamp(0.42 + n * 0.35, 0, 1)];
  } },
  hazard: { m: 1.2, n: 1.2, f(u, v) {
    const n = fbm(u, v, 10, 4, 6), s = ((u + v) * 3) % 1 < 0.5, wear = smooth(0.58, 0.66, n);
    const a = s ? [0.86, 0.62, 0.08] : [0.07, 0.07, 0.07];
    return [lerp(a[0], 0.4, wear), lerp(a[1], 0.39, wear), lerp(a[2], 0.37, wear), 0.5 - wear * 0.2 + n * 0.1, 0.65 + wear * 0.25];
  } },
  snow: { m: 6, n: 2.2, f(u, v) {
    const n = fbm(u, v, 5, 5, 11), f = noise(u, v, 170, 4), ice = smooth(0.62, 0.7, fbm(u, v, 4, 4, 70));
    const c = 0.86 + (n - 0.5) * 0.16 + (f - 0.5) * 0.05;
    return [lerp(c * 0.97, 0.56, ice), lerp(c * 0.99, 0.66, ice), lerp(c * 1.03, 0.74, ice), n * 0.8 * (1 - ice) + f * 0.1, lerp(0.92, 0.22, ice)];
  } },
  stone: { m: 3.2, n: 3, f(u, v) {
    const row = Math.floor(v * 6), x = u * 3 + hash(row, 4, 9) * 0.7 + (row % 2) * 0.5, col = Math.floor(x) % 3;
    const n = fbm(u, v, 10, 5, 2), wob = (n - 0.5) * 0.07;
    const e = Math.min(smooth(0, 0.06, (x % 1) + wob) * smooth(0, 0.06, 1 - (x % 1) + wob), smooth(0, 0.1, ((v * 6) % 1) + wob) * smooth(0, 0.1, 1 - ((v * 6) % 1) + wob));
    const id = hash(col, row, 31), moss = smooth(0.5, 0.64, fbm(u, v, 5, 4, 90) + (1 - e) * 0.16);
    const c = (0.44 + id * 0.15 + (n - 0.5) * 0.34) * (0.42 + 0.58 * e);
    return [lerp(c, c * 0.62, moss * 0.85), lerp(c * 0.97, c * 0.76, moss * 0.85), lerp(c * 0.88, c * 0.42, moss * 0.85), e * 0.75 + n * 0.3 + moss * 0.08, 0.93];
  } },
  dirt: { m: 6, n: 2.6, f(u, v) {
    const n = fbm(u, v, 6, 5, 3), f = noise(u, v, 150, 8), g = smooth(0.47, 0.6, fbm(u, v, 5, 4, 60)), leaf = smooth(0.8, 0.86, noise(u, v, 46, 14));
    const c = 0.34 + (n - 0.5) * 0.3 + (f - 0.5) * 0.12, b = 0.3 + (f - 0.5) * 0.22 + (n - 0.5) * 0.2;
    return [lerp(lerp(c, b * 0.72, g), 0.5, leaf * 0.7), lerp(lerp(c * 0.78, b * 0.98, g), 0.36, leaf * 0.7), lerp(lerp(c * 0.54, b * 0.36, g), 0.14, leaf * 0.7), n * 0.6 + f * 0.25 + g * 0.18 + leaf * 0.15, 0.96];
  } },
  subway: { m: 1.8, n: 2.2, f(u, v) {
    const row = Math.floor(v * 12), x = u * 6 + (row % 2) * 0.5, id = hash(Math.floor(x) % 6, row, 5);
    const e = Math.min(edge(x % 1, 0.035), edge((v * 12) % 1, 0.07)), grime = smooth(0.52, 0.75, fbm(u, v, 4, 4, 23));
    const c = (0.84 + (id - 0.5) * 0.09) * (1 - grime * 0.3);
    return [lerp(0.34, c, e), lerp(0.33, c * 0.985, e), lerp(0.3, c * 0.93, e), e * 0.8 + id * 0.08, lerp(0.95, 0.2 + grime * 0.4, e)];
  } },
  granite: { m: 3.6, n: 1.2, f(u, v) {
    const s = noise(u, v, 220, 3), t = noise(u, v, 128, 9), n = fbm(u, v, 4, 4, 5), x = (u * 3) % 1, y = (v * 3) % 1, e = Math.min(edge(x, 0.012), edge(y, 0.012));
    const c = (0.4 + (s - 0.5) * 0.24 + (t - 0.5) * 0.14 + (n - 0.5) * 0.14 + (hash(Math.floor(u * 3), Math.floor(v * 3), 7) - 0.5) * 0.06) * (0.6 + 0.4 * e);
    return [c, c * 0.985, c * 0.96, e * 0.4, 0.34 + n * 0.32];
  } },
  sandbag: { m: 1.6, n: 5, f(u, v) {
    const row = Math.floor(v * 6), x = u * 3 + (row % 2) * 0.5, fx = x % 1, fy = (v * 6) % 1;
    const h = Math.pow(Math.sin(fx * Math.PI), 0.35) * Math.pow(Math.sin(fy * Math.PI), 0.5);
    const weave = (Math.sin(u * 900) + Math.sin(v * 900)) * 0.02, id = hash(Math.floor(x) % 3, row, 2);
    const c = (0.55 + (id - 0.5) * 0.12 + weave + (fbm(u, v, 14, 3, 5) - 0.5) * 0.2) * (0.35 + 0.65 * h);
    return [c, c * 0.88, c * 0.66, h + weave, 0.97];
  } },
};

const cache = {};
export function surface(name) {
  if (cache[name]) return cache[name];
  const S = SURF[name];
  const col = new Uint8Array(N * N * 4), nor = new Uint8Array(N * N * 4), rgh = new Uint8Array(N * N * 4);
  const H = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x, o = S.f((x + 0.5) / N, (y + 0.5) / N);
      col[i * 4] = clamp(o[0], 0, 1) * 255;
      col[i * 4 + 1] = clamp(o[1], 0, 1) * 255;
      col[i * 4 + 2] = clamp(o[2], 0, 1) * 255;
      col[i * 4 + 3] = 255;
      H[i] = o[3];
      rgh[i * 4] = 255;
      rgh[i * 4 + 1] = clamp(o[4], 0, 1) * 255;
      rgh[i * 4 + 2] = 255;
      rgh[i * 4 + 3] = 255;
    }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = (H[y * N + ((x + 1) % N)] - H[y * N + ((x + N - 1) % N)]) * S.n;
      const dy = (H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x]) * S.n;
      const l = 1 / Math.hypot(dx, dy, 1);
      nor[i * 4] = (-dx * l * 0.5 + 0.5) * 255;
      nor[i * 4 + 1] = (-dy * l * 0.5 + 0.5) * 255;
      nor[i * 4 + 2] = (l * 0.5 + 0.5) * 255;
      nor[i * 4 + 3] = 255;
    }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const rt = mk(rgh);
  cache[name] = {
    metres: S.m,
    material: new THREE.MeshStandardMaterial({
      map: mk(col, true), normalMap: mk(nor), roughnessMap: rt, roughness: 1,
      metalness: name === 'metal' ? 0.3 : 0,
      vertexColors: true,
    }),
  };
  return cache[name];
}

export function camoTexture(a, b, c) {
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const x = cv.getContext('2d'), im = x.createImageData(S, S);
  const P = [a, b, c].map((h) => new THREE.Color(h).convertLinearToSRGB());
  for (let i = 0; i < S * S; i++) {
    const u = (i % S) / S, v = Math.floor(i / S) / S;
    const n = fbm(u, v, 6, 3, 5), m = fbm(u, v, 7, 3, 60);
    const p = n > 0.56 ? P[1] : m > 0.57 ? P[2] : P[0];
    const w = 0.92 + hash(i % S, Math.floor(i / S), 3) * 0.14;
    im.data[i * 4] = p.r * 255 * w;
    im.data[i * 4 + 1] = p.g * 255 * w;
    im.data[i * 4 + 2] = p.b * 255 * w;
    im.data[i * 4 + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
