// Turns a signed distance function into a smooth mesh (surface nets), with per-vertex
// colour, roughness and bone weights. Used to model the soldiers in code.
import * as THREE from 'three';

export const cap = (x, y, z, ax, ay, az, bx, by, bz, r0, r1 = r0) => {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  let t = (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (r0 + (r1 - r0) * t);
};
export const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => {
  x = (x - cx) / rx; y = (y - cy) / ry; z = (z - cz) / rz;
  const k0 = Math.hypot(x, y, z), k1 = Math.hypot(x / rx, y / ry, z / rz);
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
export const box = (x, y, z, cx, cy, cz, hx, hy, hz, r) => {
  const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const sstep = (a, b, x) => { x = (x - a) / (b - a); x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };

const hash = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
export const noise = (x, y, z) => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash(i, j, k), hash(i + 1, j, k), u), L(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    L(L(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), L(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
};

// f(x,y,z) -> distance; meshes the zero surface inside the box lo..hi at resolution h
export function sculpt(f, lo, hi, h) {
  const n = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / h) + 1), [nx, ny, nz] = n;
  const val = new Float32Array(nx * ny * nz).fill(NaN), cell = new Int32Array(nx * ny * nz).fill(-1);
  const at = (i, j, k) => (i * ny + j) * nz + k;
  const get = (i, j, k) => { const q = at(i, j, k); let v = val[q]; if (v !== v) v = val[q] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); return v; };
  const pos = [], nor = [], cells = [];
  const B = 4, far = (B * h * 0.87 + h) * 1.45, e = h * 0.4;
  const grad = (x, y, z) => {
    const a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(a, b, c) || 1;
    return [a / l, b / l, c / l];
  };
  for (let bi = 0; bi < nx - 1; bi += B) for (let bj = 0; bj < ny - 1; bj += B) for (let bk = 0; bk < nz - 1; bk += B) {
    // skip blocks that are nowhere near the surface
    if (Math.abs(f(lo[0] + (bi + B / 2) * h, lo[1] + (bj + B / 2) * h, lo[2] + (bk + B / 2) * h)) > far) continue;
    for (let i = bi; i < Math.min(bi + B, nx - 1); i++) for (let j = bj; j < Math.min(bj + B, ny - 1); j++) for (let k = bk; k < Math.min(bk + B, nz - 1); k++) {
      const v = [];
      let neg = 0;
      for (let q = 0; q < 8; q++) { const d = get(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2)); v.push(d); if (d < 0) neg++; }
      if (!neg || neg === 8) continue;
      let x = 0, y = 0, z = 0, m = 0;
      for (let q = 0; q < 8; q++) for (const b of [1, 2, 4]) {
        if (q & b) continue;
        const a0 = v[q], a1 = v[q | b];
        if (a0 < 0 === a1 < 0) continue;
        const t = a0 / (a0 - a1);
        x += (q & 1) + (b === 1 ? t : 0); y += ((q >> 1) & 1) + (b === 2 ? t : 0); z += (q >> 2) + (b === 4 ? t : 0); m++;
      }
      x = lo[0] + (i + x / m) * h; y = lo[1] + (j + y / m) * h; z = lo[2] + (k + z / m) * h;
      let g = grad(x, y, z);
      const d = Math.max(-h * 0.6, Math.min(h * 0.6, f(x, y, z)));
      x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
      g = grad(x, y, z);
      cell[at(i, j, k)] = pos.length / 3;
      cells.push(i, j, k);
      pos.push(x, y, z); nor.push(...g);
    }
  }
  const idx = [];
  for (let q = 0; q < cells.length; q += 3) {
    const c = [cells[q], cells[q + 1], cells[q + 2]];
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, d = (a + 2) % 3;
      if (!c[b] || !c[d]) continue;
      const p = c.slice(); p[a]++;
      const s0 = get(...c) < 0, s1 = get(...p) < 0;
      if (s0 === s1) continue;
      const o = (x, y) => { const t = c.slice(); t[b] -= x; t[d] -= y; return cell[at(...t)]; };
      const v0 = o(0, 0), v1 = o(1, 0), v2 = o(1, 1), v3 = o(0, 1);
      if (v1 < 0 || v2 < 0 || v3 < 0) continue;
      if (s0) idx.push(v0, v1, v2, v0, v2, v3); else idx.push(v0, v2, v1, v0, v3, v2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

// Colours a shape. info(x,y,z) -> { c: THREE.Color, r: roughness, w: [[bone, weight], ...] }
// Several painted versions can share one sculpted shape.
export function paint(shape, info) {
  const p = shape.attributes.position.array, n = p.length / 3;
  const col = new Float32Array(n * 3), rgh = new Float32Array(n), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = info(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    col[i * 3] = o.c.r; col[i * 3 + 1] = o.c.g; col[i * 3 + 2] = o.c.b;
    rgh[i] = o.r;
    const w = (o.w || [[0, 1]]).sort((a, b) => b[1] - a[1]).slice(0, 4), s = w.reduce((a, b) => a + b[1], 0);
    w.forEach((q, k) => { si[i * 4 + k] = q[0]; sw[i * 4 + k] = q[1] / s; });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', shape.attributes.position);
  g.setAttribute('normal', shape.attributes.normal);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('rgh', new THREE.BufferAttribute(rgh, 1));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setIndex(shape.index);
  return g;
}

// Vertex colours, per-vertex roughness, and a fine fabric weave on rough surfaces
export function sculptMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float rgh; varying float vR; varying vec3 vB;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = rgh; vB = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vR; varying vec3 vB;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vR, .05, 1.);')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wf = (1. - smoothstep(.5, 2.2, fwidth(vB.y) * 1700.)) * step(.8, vR);
        diffuseColor.rgb *= 1. + .13 * wf * sin((vB.x + vB.z) * 1700.) * sin(vB.y * 1700.);`);
  };
  return m;
}
