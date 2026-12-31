// Map layouts and the builder that turns them into collision boxes and lit meshes.
// Every map is rotationally symmetric (s-prefixed helpers place a 180-degree twin),
// so neither side has a positional advantage.
import * as THREE from 'three';
import { World } from './physics.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { surface } from './textures.js';
import { rand } from './g.js';

export const HALF_X = 20, HALF_Z = 11;

class Builder {
  constructor() {
    this.boxes = [];
    this.barrels = [];
    this.lamps = [];
  }
  // x,z = centre, y = bottom, then size
  b(x, y, z, w, h, d, mat, o = {}) {
    this.boxes.push({ x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h, z0: z - d / 2, z1: z + d / 2, mat, tint: '#ffffff', ...o });
  }
  s(x, y, z, w, h, d, mat, o) {
    this.b(x, y, z, w, h, d, mat, o);
    this.b(-x, y, -z, w, h, d, mat, o);
  }
  decor(x, y, z, w, h, d, mat, o = {}) {
    this.b(x, y, z, w, h, d, mat, { solid: false, shoot: false, see: false, ...o });
  }
  sdecor(x, y, z, w, h, d, mat, o) {
    this.decor(x, y, z, w, h, d, mat, o);
    this.decor(-x, y, -z, w, h, d, mat, o);
  }
  container(x, z, w, d, tint, tint2 = tint) {
    for (const k of [1, -1]) {
      const cx = x * k, cz = z * k, t = k === 1 ? tint : tint2, h = 2.6;
      this.b(cx, 0, cz, w, h, d, 'corr', { tint: t });
      const px = w / 2 - 0.05, pz = d / 2 - 0.05, f = { tint: t };
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) this.decor(cx + sx * px, 0, cz + sz * pz, 0.18, h + 0.03, 0.18, 'metal', f);
        for (const y of [0.0, h - 0.13]) this.decor(cx + sx * px, y, cz, 0.16, 0.16, d - 0.1, 'metal', f);
      }
      for (const sz of [-1, 1]) for (const y of [0.0, h - 0.13]) this.decor(cx, y, cz + sz * pz, w - 0.1, 0.16, 0.16, 'metal', f);
    }
  }
  crate(x, z, s = 1.1, y = 0, h = s) {
    this.s(x, y, z, s, h, s, 'crate', { fit: true, pen: true });
  }
  barrel(x, z, tint = '#8a3b22', y = 0) {
    for (const k of [1, -1]) {
      this.b(x * k, y, z * k, 0.58, 0.92, 0.58, null, { hidden: true });
      this.barrels.push({ x: x * k, y, z: z * k, tint });
    }
  }
  perimeter(mat, h, o = {}) {
    const X = HALF_X, Z = HALF_Z, t = 0.6;
    this.b(0, 0, -Z - t / 2, X * 2 + t * 2, h, t, mat, { nostand: true, ...o });
    this.b(0, 0, Z + t / 2, X * 2 + t * 2, h, t, mat, { nostand: true, ...o });
    this.b(-X - t / 2, 0, 0, t, h, Z * 2, mat, { nostand: true, ...o });
    this.b(X + t / 2, 0, 0, t, h, Z * 2, mat, { nostand: true, ...o });
    // clip so nobody leaves over the top
    for (const [x, z, w, d] of [[0, -Z - 0.3, X * 2 + 2, 0.6], [0, Z + 0.3, X * 2 + 2, 0.6], [-X - 0.3, 0, 0.6, Z * 2], [X + 0.3, 0, 0.6, Z * 2]])
      this.b(x, h, z, w, 12, d, null, { hidden: true, shoot: false, see: false, nostand: true });
  }
  lamp(x, z, h = 4.2, color = '#ffd9a0', power = 40) {
    for (const k of [1, -1]) {
      this.b(x * k, 0, z * k, 0.14, h, 0.14, 'metal', { tint: '#555a5e', nostand: true });
      this.decor(x * k, h, z * k, 0.5, 0.12, 0.26, 'metal', { tint: '#444444' });
      this.lamps.push({ x: x * k, y: h - 0.05, z: z * k, color, power });
    }
  }
}

export const MAPS = {
  foundry: {
    name: 'Foundry',
    blurb: 'Raised casting platform in the middle, container lanes on the flanks.',
    sky: { top: '#5d87ad', horizon: '#d5dcd9', ground: '#77746c', sun: '#fff1d6', clouds: 0.75 },
    sun: { dir: [-0.5, 0.85, 0.42], color: '#ffeccb', power: 4.6 },
    hemi: ['#dbe6ee', '#a39a8a', 1.9],
    fog: ['#c3cccc', 45, 190], exposure: 1.12, backdrop: ['#7d8587', '#8d8578'],
    build(m) {
      m.b(0, -1, 0, 42, 1, 24, 'concrete', { tint: '#c9c6be' });
      m.perimeter('brick', 4.6);
      m.decor(0, 4.6, -11.3, 41.4, 0.16, 0.8, 'concrete');
      m.decor(0, 4.6, 11.3, 41.4, 0.16, 0.8, 'concrete');
      m.decor(-20.3, 4.6, 0, 0.8, 0.16, 22, 'concrete');
      m.decor(20.3, 4.6, 0, 0.8, 0.16, 22, 'concrete');
      // casting platform
      m.b(0, 0, 0, 6, 1, 5, 'concrete');
      m.decor(0, 0.86, 0, 6.06, 0.145, 5.06, 'hazard');
      m.s(-3.3, 0, 0, 0.6, 0.66, 2.2, 'metal', { tint: '#aab0b2' });
      m.s(-3.9, 0, 0, 0.6, 0.33, 2.2, 'metal', { tint: '#aab0b2' });
      m.s(-1.9, 1, 2.1, 1.9, 0.95, 0.4, 'concrete');
      m.s(-2.6, 1, -1.9, 0.6, 2.7, 0.6, 'metal', { tint: '#c58a3a' });
      m.decor(0, 3.7, -1.9, 6, 0.32, 0.36, 'metal', { tint: '#c58a3a' });
      m.decor(0, 3.7, 1.9, 6, 0.32, 0.36, 'metal', { tint: '#c58a3a' });
      m.decor(0, 3.95, 0, 0.5, 0.34, 4.4, 'metal', { tint: '#8c6a35' });
      // spawn walls
      m.s(-13, 0, 0, 0.5, 3, 7, 'brick');
      m.s(-9.2, 0, -6.1, 0.5, 2.7, 4.2, 'brick');
      m.sdecor(-9.2, 2.7, -6.1, 0.62, 0.12, 4.32, 'concrete');
      m.sdecor(-13, 3, 0, 0.62, 0.12, 7.12, 'concrete');
      m.crate(-15.6, -5.6, 1.15);
      m.crate(-15.4, 6.9, 1.15);
      m.crate(-15.4, 8.1, 1.15);
      m.crate(-15.4, 7.5, 1.0, 1.15);
      // lanes
      m.container(-4.5, -8.1, 6.1, 2.4, '#b4552f', '#3f6f8a');
      m.s(3.9, 0, -8.6, 0.6, 1.15, 2.6, 'concrete');
      m.crate(10.4, -5.2, 1.25);
      m.crate(10.4, -5.2, 1.1, 1.25);
      m.crate(11.7, -5.0, 1.1);
      m.s(-6.9, 0, -2.0, 0.55, 2.4, 3.0, 'concrete');
      m.s(-5.3, 0, 4.7, 1.2, 2.4, 1.2, 'metal', { tint: '#8f9a8a' });
      m.crate(-9.2, 10.25, 1.35);
      m.crate(-9.2, 10.25, 1.2, 1.35);
      m.s(-7.2, 0, 4.2, 2.6, 1.1, 0.7, 'sandbag', { tint: '#ded3b8' });
      m.barrel(-3.5, -4.3);
      m.barrel(-2.8, -4.7, '#4d5d3a');
      m.barrel(-18.9, -9.9, '#8a3b22');
      m.barrel(-18.2, -10.2, '#4d5d3a');
      m.lamp(-19.4, 5.2, 4.4, '#fff', 0);
      // pipes along the wall
      for (const y of [2.6, 3.0]) {
        m.sdecor(0, y, -10.88, 40, 0.16, 0.16, 'metal', { tint: y > 2.8 ? '#8f9a5b' : '#9aa1a3' });
      }
      for (let x = -18; x <= 18; x += 6) m.sdecor(x, 2.5, -10.9, 0.12, 0.8, 0.2, 'metal', { tint: '#555555' });
    },
  },

  drydock: {
    name: 'Drydock',
    blurb: 'Night shift. Climb the containers and hold the bridge, or push underneath it.',
    sky: { top: '#050b16', horizon: '#22344a', ground: '#0d1218', sun: '#9fb9da', clouds: 0.5, stars: true },
    sun: { dir: [0.45, 0.8, 0.5], color: '#9dbbe6', power: 2.3 },
    hemi: ['#6d8cb5', '#3d3a38', 1.9],
    fog: ['#16222f', 25, 130], exposure: 1.5, backdrop: ['#101821', '#18222c'], night: true,
    build(m) {
      m.b(0, -1, 0, 42, 1, 24, 'asphalt');
      m.perimeter('corr', 4.4, { tint: '#566470' });
      m.decor(0, 0, -10.96, 40, 0.5, 0.1, 'hazard');
      m.decor(0, 0, 10.96, 40, 0.5, 0.1, 'hazard');
      // bridge between two containers
      m.container(-4, -3.1, 2.4, 7.8, '#3c7a78', '#b8742c');
      m.b(0, 2.44, 0, 5.6, 0.16, 1.6, 'metal', { tint: '#b9bfc2' });
      m.decor(0, 2.3, -0.74, 5.6, 0.14, 0.08, 'hazard');
      m.decor(0, 2.3, 0.74, 5.6, 0.14, 0.08, 'hazard');
      m.sdecor(0, 3.5, -0.76, 5.6, 0.05, 0.05, 'metal', { tint: '#d0b040' });
      for (const x of [-2.7, 0, 2.7]) m.sdecor(x, 2.6, -0.76, 0.05, 0.9, 0.05, 'metal', { tint: '#d0b040' });
      m.crate(-4, -7.82, 1.4, 0, 1.3);
      m.crate(-5.4, -7.6, 0.95, 0, 0.7);
      // spawn cover
      m.container(-13, 1.5, 2.4, 6.1, '#7b3040', '#4b5f82');
      m.container(-9.3, -8.5, 2.4, 4.6, '#5d6a3c', '#8a4a34');
      m.s(-9.4, 0, 4.9, 1.3, 2.4, 1.3, 'metal', { tint: '#8d9896' });
      m.crate(-16.2, -6.5, 1.15);
      m.crate(-8, -4.8, 1.25);
      m.crate(-8.0, -4.8, 0.9, 1.25);
      m.s(-6.8, 0, 6.9, 3.2, 1.12, 0.6, 'concrete');
      m.s(-1.0, 0, -9.3, 1.3, 2.4, 1.3, 'metal', { tint: '#8d9896' });
      m.crate(1.9, -4.6, 1.15);
      m.s(8.6, 0, -8.3, 0.6, 1.12, 2.8, 'sandbag', { tint: '#c9bfa5' });
      m.barrel(-6.6, 1.9, '#3f6480');
      m.barrel(-16.9, 9.6, '#3f6480');
      m.barrel(-16.2, 9.9, '#a07b2c');
      m.lamp(-15.4, -10.4, 4.6, '#ffc98a', 60);
      m.lamp(-0.0, -10.5, 4.6, '#cfe4ff', 55);
      m.lamp(-7.4, 10.4, 4.6, '#ffc98a', 60);
    },
  },

  terrace: {
    name: 'Terrace',
    blurb: 'Two raised terraces look down on a sunken courtyard and a tight pavilion.',
    sky: { top: '#3d5278', horizon: '#f0a56a', ground: '#6b4a3a', sun: '#ffb469', clouds: 0.6 },
    sun: { dir: [-0.62, 0.5, -0.45], color: '#ffc48a', power: 4.8 },
    hemi: ['#b9bfdc', '#b98a6c', 1.8],
    fog: ['#dca37a', 45, 200], exposure: 1.08, backdrop: ['#9c7259', '#7d5f58'],
    build(m) {
      m.b(0, -1, 0, 42, 1, 24, 'tile');
      m.perimeter('plaster', 4.8, { tint: '#ecd9bd' });
      for (const [x, z, w, d] of [[0, -11.3, 41.6, 0.9], [0, 11.3, 41.6, 0.9], [-20.3, 0, 0.9, 22], [20.3, 0, 0.9, 22]])
        m.decor(x, 4.8, z, w, 0.18, d, 'tile', { tint: '#d99c74' });
      // raised terraces and their steps
      m.s(-15.5, 0, 0, 9, 0.96, 22, 'plaster', { tint: '#e3c9a4' });
      m.sdecor(-15.5, 0.9, 0, 9.08, 0.075, 22, 'tile');
      for (const z of [-6.2, 6.2]) {
        m.s(-10.8, 0, z, 0.4, 0.64, 3, 'tile');
        m.s(-10.4, 0, z, 0.4, 0.32, 3, 'tile');
      }
      m.s(-11.2, 0.96, 0, 0.4, 0.85, 6.4, 'plaster', { tint: '#ecd9bd' });
      m.s(-14.4, 0.96, 0, 0.45, 2.5, 6.4, 'plaster', { tint: '#d98f66' });
      m.sdecor(-14.4, 3.46, 0, 0.62, 0.12, 6.6, 'tile', { tint: '#d99c74' });
      m.s(-15.8, 0.96, -8.2, 1.1, 1.05, 1.9, 'plaster', { tint: '#d98f66' });
      m.crate(-16, 8.4, 1.1, 0.96);
      m.s(-7.7, 0, -4.7, 0.5, 3.3, 3.6, 'plaster', { tint: '#ecd9bd' });
      m.sdecor(-7.7, 3.3, -4.7, 0.7, 0.12, 3.8, 'tile', { tint: '#d99c74' });
      m.s(-8.0, 0, 6.2, 0.5, 3.3, 2.6, 'plaster', { tint: '#d98f66' });
      // pavilion
      const w = { tint: '#e9d3b0' };
      m.s(-3.4, 0, -1.95, 0.4, 2.8, 2.1, 'plaster', w);
      m.s(-3.4, 0, 1.95, 0.4, 2.8, 2.1, 'plaster', w);
      m.s(-2.2, 0, -2.8, 2.0, 2.8, 0.4, 'plaster', w);
      m.s(2.2, 0, -2.8, 2.0, 1.0, 0.4, 'plaster', w);
      m.s(2.2, 2.2, -2.8, 2.0, 0.6, 0.4, 'plaster', w);
      m.b(0, 2.8, 0, 7.8, 0.24, 6.6, 'wood', { nostand: true });
      m.decor(0, 3.04, 0, 8.1, 0.1, 6.9, 'tile', { tint: '#d99c74' });
      m.decor(0, 2.62, 0, 0.2, 0.2, 6.0, 'wood');
      m.sdecor(-1.9, 2.62, 0, 0.2, 0.2, 6.0, 'wood');
      // courtyard cover
      m.s(-5.6, 0, -8.3, 1.2, 1.1, 2.6, 'plaster', { tint: '#d98f66' });
      m.sdecor(-5.6, 1.1, -8.3, 0.95, 0.05, 2.35, 'wood', { tint: '#8a6a4a' });
      m.s(0, 0, -6.9, 3.4, 2.3, 0.5, 'plaster', { tint: '#ecd9bd' });
      m.sdecor(0, 2.3, -6.9, 3.6, 0.12, 0.7, 'tile', { tint: '#d99c74' });
      m.s(5.2, 0, -4.8, 0.7, 1.1, 2.0, 'sandbag', { tint: '#e6d6b4' });
      m.s(-6.2, 0, 0, 0.6, 1.1, 2.6, 'wood', { pen: true });
      m.crate(-1.2, -9.9, 1.1);
      m.s(-2.8, 0, -9.4, 0.5, 3.4, 3.2, 'plaster', { tint: '#d98f66' });
      m.sdecor(-2.8, 3.4, -9.4, 0.7, 0.12, 3.3, 'tile', { tint: '#d99c74' });
      m.barrel(-6.3, 9.8, '#6e7d6a');
      m.barrel(-6.95, 9.3, '#a06a3c');
    },
  },
};

// ---------------------------------------------------------------- mesh building

const HEMI = [];
for (let i = 0; i < 18; i++) {
  const z = (i + 0.5) / 18, a = i * 2.39996, r = Math.sqrt(1 - z * z);
  HEMI.push([Math.cos(a) * r, Math.sin(a) * r, z]);
}
const AO_DIST = 2.0;

function anyHit(list, ox, oy, oz, dx, dy, dz) {
  const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
  let best = AO_DIST;
  for (const b of list) {
    const a1 = (b.x0 - ox) * ix, a2 = (b.x1 - ox) * ix, b1 = (b.y0 - oy) * iy, b2 = (b.y1 - oy) * iy;
    const c1 = (b.z0 - oz) * iz, c2 = (b.z1 - oz) * iz;
    const near = Math.max(Math.min(a1, a2), Math.min(b1, b2), Math.min(c1, c2));
    const far = Math.min(Math.max(a1, a2), Math.max(b1, b2), Math.max(c1, c2));
    if (far < 0 || near > far || near > best) continue;
    best = Math.max(near, 0);
  }
  return best;
}

// Faces: normal, tangent u, tangent v
const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];

function emitBox(b, out, blockers) {
  const near = blockers.filter((o) => o !== b && o.x0 < b.x1 + AO_DIST && o.x1 > b.x0 - AO_DIST &&
    o.y0 < b.y1 + AO_DIST && o.y1 > b.y0 - AO_DIST && o.z0 < b.z1 + AO_DIST && o.z1 > b.z0 - AO_DIST);
  const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2];
  const h = [(b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2];
  const tint = new THREE.Color(b.tint);
  const metres = surface(b.mat).metres || 1;
  const small = b.solid === false;
  for (const [n, u, v] of FACES) {
    if (n[1] === -1 && b.y0 <= 0.01) continue; // never seen
    const hu = Math.abs(u[0]) * h[0] + Math.abs(u[1]) * h[1] + Math.abs(u[2]) * h[2];
    const hv = Math.abs(v[0]) * h[0] + Math.abs(v[1]) * h[1] + Math.abs(v[2]) * h[2];
    const hn = Math.abs(n[0]) * h[0] + Math.abs(n[1]) * h[1] + Math.abs(n[2]) * h[2];
    const nu = small ? 1 : Math.max(1, Math.ceil((hu * 2) / 0.6)), nv = small ? 1 : Math.max(1, Math.ceil((hv * 2) / 0.6));
    const base = out.pos.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const a = (i / nu) * 2 - 1, d = (j / nv) * 2 - 1;
        const p = [0, 1, 2].map((k) => c[k] + n[k] * hn + u[k] * a * hu + v[k] * d * hv);
        out.pos.push(...p);
        out.nor.push(...n);
        if (b.fit) out.uv.push((a + 1) / 2, (d + 1) / 2);
        else out.uv.push((p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) / metres, (p[0] * v[0] + p[1] * v[1] + p[2] * v[2]) / metres);
        let ao = 1;
        if (!small && near.length) {
          // pull samples slightly inside the face so corners don't start in a neighbour
          const q = [0, 1, 2].map((k) => p[k] + n[k] * 0.03 - u[k] * a * Math.min(0.06, hu * 0.2) - v[k] * d * Math.min(0.06, hv * 0.2));
          let occ = 0;
          for (const s of HEMI) {
            const t = anyHit(near, q[0], q[1], q[2],
              n[0] * s[2] + u[0] * s[0] + v[0] * s[1], n[1] * s[2] + u[1] * s[0] + v[1] * s[1], n[2] * s[2] + u[2] * s[0] + v[2] * s[1]);
            occ += 1 - t / AO_DIST;
          }
          ao = Math.max(0.28, 1 - (occ / HEMI.length) * 1.15);
        }
        out.col.push(tint.r * ao, tint.g * ao, tint.b * ao);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const q = base + j * (nu + 1) + i;
        out.idx.push(q, q + 1, q + nu + 2, q, q + nu + 2, q + nu + 1);
      }
  }
}

// Window grid for the distant skyline
function facade(night) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d'), e = document.createElement('canvas');
  e.width = e.height = 256;
  const y = e.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256);
  y.fillStyle = '#000'; y.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 10; j++) {
      x.fillStyle = `rgba(30,36,42,${rand(0.35, 0.7)})`;
      x.fillRect(i * 32 + 8, j * 25.6 + 7, 17, 13);
      if (Math.random() < 0.3) { y.fillStyle = Math.random() < 0.7 ? '#ffc06a' : '#cfe2ff'; y.fillRect(i * 32 + 8, j * 25.6 + 7, 17, 13); }
    }
  const map = new THREE.CanvasTexture(c), em = new THREE.CanvasTexture(e);
  map.colorSpace = em.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 1, ...(night ? { emissive: '#fff', emissiveMap: em, emissiveIntensity: 1.3 } : {}) });
}

function skyMaterial(s, sunDir) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(s.top) }, hor: { value: new THREE.Color(s.horizon) },
      gnd: { value: new THREE.Color(s.ground) }, sunC: { value: new THREE.Color(s.sun) },
      sunD: { value: sunDir }, cl: { value: s.clouds }, stars: { value: s.stars ? 1 : 0 },
    },
    vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec3 d; uniform vec3 top,hor,gnd,sunC,sunD; uniform float cl,stars;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p*=2.03;a*=.5;}return s;}
      void main(){
        vec3 v=normalize(d); float y=v.y;
        vec3 c=y>0.?mix(hor,top,pow(smoothstep(0.,.75,y),.6)):mix(hor,gnd,smoothstep(0.,-.12,y));
        float s=max(dot(v,sunD),0.);
        c+=sunC*(pow(s,900.)*(stars>.5?1.5:7.)+pow(s,30.)*.25+pow(s,5.)*.12);
        if(y>.02){
          vec2 p=v.xz/(y+.18)*1.3; float f=smoothstep(.45,.85,fb(p)+.12*fb(p*4.));
          vec3 cc=mix(hor*1.1,sunC,.35+.4*pow(s,4.));
          c=mix(c,cc*(stars>.5?.35:1.),f*cl*smoothstep(.02,.2,y));
          if(stars>.5){vec2 q=floor(v.xz/(y+.3)*170.);c+=vec3(step(.9975,h(q)))*(1.-f)*.6*h(q+3.);}
        }
        gl_FragColor=vec4(c,1.);
      }`,
  });
}

// Builds a map into a fresh THREE.Group. Returns { world, group, ... }.
export function buildMap(id, renderer) {
  const def = MAPS[id];
  const m = new Builder();
  def.build(m);
  const world = new World();
  m.boxes.forEach((b) => { if (!(b.solid === false && b.shoot === false)) world.add(b); });

  const group = new THREE.Group();
  const blockers = m.boxes.filter((b) => b.solid !== false && !b.hidden);
  const byMat = {};
  for (const b of m.boxes) {
    if (b.hidden || (b.mat === 'sandbag' && b.solid !== false)) continue;
    emitBox(b, (byMat[b.mat] ||= { pos: [], nor: [], uv: [], col: [], idx: [] }), blockers);
  }
  for (const [mat, o] of Object.entries(byMat)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(o.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
    g.setIndex(o.idx);
    const mesh = new THREE.Mesh(g, surface(mat).material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (m.barrels.length) {
    const prof = [[0, 0], [0.27, 0], [0.29, 0.03], [0.275, 0.06], [0.275, 0.29], [0.295, 0.31], [0.275, 0.33], [0.275, 0.59], [0.295, 0.61], [0.275, 0.63], [0.275, 0.86], [0.29, 0.89], [0.275, 0.92], [0.25, 0.9], [0, 0.9]];
    const g = new THREE.LatheGeometry(prof.map((p) => new THREE.Vector2(p[0], p[1])), 22);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.45 }), m.barrels.length);
    const M = new THREE.Matrix4();
    m.barrels.forEach((b, i) => {
      im.setMatrixAt(i, M.makeTranslation(b.x, b.y, b.z));
      im.setColorAt(i, new THREE.Color(b.tint));
    });
    im.castShadow = im.receiveShadow = true;
    group.add(im);
  }

  // sandbag walls are stacked from individual bags over their collision box
  const bags = [];
  for (const b of m.boxes) {
    if (b.mat !== 'sandbag' || b.solid === false) continue;
    const w = b.x1 - b.x0, d = b.z1 - b.z0, long = Math.max(w, d), rows = Math.round((b.y1 - b.y0) / 0.185), n = Math.round(long / 0.52);
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < n + (r % 2); i++)
        for (const s of [-1, 1]) {
          const u = THREE.MathUtils.clamp(((i + (r % 2 ? 0 : 0.5)) / n - 0.5) * long, -long / 2 + 0.2, long / 2 - 0.2), v = s * (Math.min(w, d) / 2 - 0.14);
          const p = w > d ? [u, v] : [v, u];
          bags.push([(b.x0 + b.x1) / 2 + p[0], b.y0 + (r + 0.5) * 0.185, (b.z0 + b.z1) / 2 + p[1], (w > d ? 0 : Math.PI / 2) + rand(-0.07, 0.07), long / n, b.tint]);
        }
  }
  if (bags.length) {
    const im = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 0.2, 0.34, 3, 0.085), new THREE.MeshStandardMaterial({ roughness: 1 }), bags.length);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    bags.forEach((b, i) => {
      im.setMatrixAt(i, M.compose(new THREE.Vector3(b[0], b[1], b[2]), q.setFromEuler(e.set(rand(-0.05, 0.05), b[3], rand(-0.03, 0.03))), new THREE.Vector3(b[4] * 1.02, 1, 1)));
      im.setColorAt(i, new THREE.Color(b[5]).multiply(new THREE.Color('#b8a583')).multiplyScalar(rand(0.55, 0.8) * (b[1] < 0.3 ? 0.7 : 1)));
    });
    im.castShadow = im.receiveShadow = true;
    group.add(im);
  }

  for (const l of m.lamps) {
    if (!l.power) continue;
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(l.color).multiplyScalar(5) }));
    bulb.position.set(l.x, l.y, l.z);
    group.add(bulb);
    const p = new THREE.PointLight(l.color, l.power, 16, 1.7);
    p.position.set(l.x * 0.97, l.y - 0.4, l.z * 0.93);
    group.add(p);
  }

  // distant skyline
  const bg = new THREE.BoxGeometry(1, 1, 1), cols = def.backdrop.map((c) => new THREE.Color(c));
  const sky2 = new THREE.InstancedMesh(bg, facade(def.night), 90);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 90; i++) {
    const a = rand(Math.PI * 2), r = rand(62, 170), w = rand(8, 20), d = rand(8, 20), h = rand(5, 12) + r * rand(0.02, 0.17);
    Q.setFromAxisAngle(UP, a);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    sky2.setMatrixAt(i, M.compose(new THREE.Vector3(x, h / 2 - 1, z), Q, new THREE.Vector3(w, h, d)));
    sky2.setColorAt(i, cols[i % 2].clone().multiplyScalar(rand(0.75, 1.15)));
  }
  group.add(sky2);
  const plane = new THREE.Mesh(new THREE.CircleGeometry(260, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: def.sky.ground, roughness: 1 }));
  plane.position.y = -1.05;
  group.add(plane);

  // sky dome, reflections, sun
  const sunDir = new THREE.Vector3(...def.sun.dir).normalize();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 40, 24), skyMaterial(def.sky, sunDir));
  dome.frustumCulled = false;
  const envScene = new THREE.Scene();
  envScene.add(dome);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(envScene, 0, 1, 1000).texture;
  pm.dispose();
  group.add(dome);

  const sun = new THREE.DirectionalLight(def.sun.color, def.sun.power);
  sun.position.copy(sunDir).multiplyScalar(45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 24, bottom: -24, near: 5, far: 90 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  group.add(sun, sun.target);
  group.add(new THREE.HemisphereLight(def.hemi[0], def.hemi[1], def.hemi[2]));

  return { id, def, world, group, env, sunDir, spawns: [[-18.2, -1.5], [-18.2, 1.5]] };
}
