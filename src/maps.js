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
    this.strips = [];
    this.trees = [];
    this.ferns = [];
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
  // glowing panel, no collision
  strip(x, y, z, w, h, d, color, power) { this.strips.push({ x, y, z, w, h, d, color, power }); }
  // bare light source
  light(x, y, z, color, power) { for (const k of [1, -1]) this.lamps.push({ x: x * k, y: y + 0.4, z: z * k, color, power, bare: true }); }
  tree(x, z, s) { for (const k of [1, -1]) { this.b(x * k, 0, z * k, 0.6 * s, 4, 0.6 * s, null, { hidden: true, nostand: true }); this.trees.push({ x: x * k, z: z * k, s }); } }
  fern(x, z) { this.ferns.push([x, z], [-x, -z]); }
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

  whiteout: {
    name: 'Whiteout',
    blurb: 'Snowbound research post. Fight between the two huts, or climb onto their roofs.',
    sky: { top: '#8fa3b5', horizon: '#d9e2e8', ground: '#c9d2d8', sun: '#ffffff', clouds: 0.95 },
    sun: { dir: [0.55, 0.62, 0.45], color: '#f3f4ff', power: 2.5 },
    hemi: ['#dfe9f3', '#aeb9c4', 1.75],
    fog: ['#cfd9e0', 26, 120], exposure: 0.82, backdrop: 'snow', dust: [0.88, 0.91, 0.95], snowfall: true,
    build(m) {
      m.b(0, -1, 0, 42, 1, 24, 'snow');
      m.perimeter('corr', 4.2, { tint: '#8fa0ab' });
      for (const z of [-11.3, 11.3]) m.decor(0, 4.2, z, 41.4, 0.22, 0.9, 'snow');
      for (const x of [-20.3, 20.3]) m.decor(x, 4.2, 0, 0.9, 0.22, 22, 'snow');
      m.sdecor(0, 0, -10.75, 40, 0.35, 0.5, 'snow'); // drifts against the fence
      // two huts leave a dog-leg alley with the flag in it
      const hut = { tint: '#c4452f' }, trim = { tint: '#e8edf0' };
      m.s(-3.4, 0, -3.5, 7.4, 2.7, 3.2, 'corr', hut);
      m.sdecor(-3.4, 2.7, -3.5, 7.7, 0.1, 3.5, 'metal', trim);
      m.sdecor(-3.4, 2.79, -3.5, 7.5, 0.12, 3.3, 'snow');
      m.sdecor(-3.4, 0, -3.5, 7.5, 0.3, 3.3, 'metal', { tint: '#59636a' });
      for (const x of [-5.6, -1.4]) { m.sdecor(x, 1.25, -1.88, 1.0, 0.75, 0.06, 'metal', { tint: '#1d2a33' }); m.sdecor(x, 1.2, -1.86, 1.15, 0.07, 0.08, 'metal', trim); }
      m.s(-5.4, 2.7, -3.9, 1.3, 1.0, 1.1, 'metal', { tint: '#aab6bd' }); // roof cover
      m.s(-0.9, 2.7, -3.0, 0.5, 0.95, 1.7, 'metal', { tint: '#aab6bd' });
      m.crate(-7.95, -3.2, 1.35);
      m.s(-3.9, 0, 0.55, 0.6, 2.2, 1.9, 'metal', { tint: '#d8a53a' }); // generator breaks the alley
      // spawn wall and yard
      m.s(-13.6, 0, 0, 0.6, 2.9, 7.2, 'corr', { tint: '#5f7888' });
      m.sdecor(-13.6, 2.9, 0, 0.8, 0.14, 7.4, 'snow');
      m.s(-9.6, 0, -8.6, 1.9, 2.5, 4.4, 'metal', { tint: '#4f7f96' }); // fuel tank
      m.sdecor(-9.6, 2.5, -8.6, 1.95, 0.14, 4.5, 'snow');
      m.s(-9.4, 0, 5.4, 0.6, 2.4, 3.4, 'corr', { tint: '#5f7888' });
      m.sdecor(-9.4, 2.4, 5.4, 0.8, 0.12, 3.6, 'snow');
      m.s(1.4, 0, -8.0, 0.8, 2.3, 3.0, 'concrete', { tint: '#c9d3da' });
      m.sdecor(1.4, 2.3, -8.0, 0.9, 0.16, 3.1, 'snow');
      m.s(5.6, 0, -7.0, 2.6, 1.1, 0.8, 'sandbag', { tint: '#e9eef2' });
      m.s(-11.2, 0, 1.6, 0.7, 1.1, 2.4, 'sandbag', { tint: '#e9eef2' });
      m.crate(-5.2, 8.6, 1.15);
      m.crate(-4.0, 8.9, 1.1);
      m.crate(-16.4, -7.4, 1.2);
      m.barrel(-17.6, 8.9, '#c4452f'); m.barrel(-16.9, 9.4, '#4f7f96'); m.barrel(-11.6, -5.4, '#c4452f');
      m.lamp(-12.2, 10.3, 4.6, '#ffe2b0', 24);
      m.b(-19.2, 0, -10.2, 0.16, 7.5, 0.16, 'metal', { tint: '#c4452f', nostand: true }); // radio mast
      m.b(19.2, 0, 10.2, 0.16, 7.5, 0.16, 'metal', { tint: '#c4452f', nostand: true });
      for (const [x, z] of [[-19.2, -10.2], [19.2, 10.2]]) for (let y = 1; y < 7.5; y += 1) m.decor(x, y, z, 0.5, 0.05, 0.5, 'metal', { tint: '#e8edf0' });
    },
  },

  metro: {
    name: 'Metro',
    blurb: 'Closed underground station. Push the platforms, or cut straight through the trains.',
    sky: { top: '#a3adb1', horizon: '#8f9694', ground: '#5d5a54', sun: '#30353a', clouds: 0 }, // never seen, only lights the station
    sun: { dir: [0.2, 0.95, 0.15], color: '#cfe0ea', power: 0.6 },
    hemi: ['#c8d3d6', '#6f6a60', 1.15],
    fog: ['#1b2022', 30, 90], exposure: 1.12, backdrop: 'none', indoor: true, dust: [0.5, 0.5, 0.48],
    build(m) {
      m.b(0, -1, 0, 42, 1, 24, 'asphalt');
      m.perimeter('subway', 5);
      m.b(0, 5, 0, 42, 0.5, 24, 'concrete', { nostand: true, tint: '#8a8d8c' });
      m.sdecor(0, 1.9, -10.96, 40, 0.42, 0.1, 'metal', { tint: '#1f6f5c' }); // colour band
      // platforms and the way up from the concourse
      m.s(0, 0, -6.4, 29, 0.96, 9.2, 'granite');
      m.sdecor(0, 0.9, -1.98, 29, 0.075, 0.42, 'hazard');
      for (const z of [-7.6, -3.6]) for (const k of [1, -1]) {
        m.b(-14.7 * k, 0, z * k, 0.4, 0.64, 2.8, 'granite'); m.b(-15.1 * k, 0, z * k, 0.4, 0.32, 2.8, 'granite');
        m.b(-14.7 * k, 0, -z * k, 0.4, 0.64, 2.8, 'granite'); m.b(-15.1 * k, 0, -z * k, 0.4, 0.32, 2.8, 'granite');
      }
      // rails
      for (const z of [-0.75, 0.75]) m.decor(0, 0, z, 29, 0.13, 0.09, 'metal', { tint: '#8d9296' });
      for (let x = -14; x <= 14; x += 0.8) m.decor(x, 0, 0, 0.24, 0.05, 2.5, 'wood', { tint: '#6f6458' });
      // two hollow train cars with open doors
      const body = { tint: '#c9d2d3' }, band = { tint: '#1f6f5c' };
      for (const k of [1, -1]) {
        const T = (x, y, z, w, h, d, mat, o) => m.b(x * k, y, z * k, w, h, d, mat, o), D = (x, y, z, w, h, d, mat, o) => m.decor(x * k, y, z * k, w, h, d, mat, o);
        T(-8, 0.2, 0, 11, 0.76, 3.1, 'metal', { tint: '#4c5356' });
        T(-8, 3.25, 0, 11, 0.3, 3.2, 'metal', body);
        T(-13.42, 0.96, 0, 0.16, 2.3, 3.1, 'metal', body); // outer end is closed
        T(-2.58, 0.96, -1.05, 0.16, 2.3, 1.0, 'metal', body); T(-2.58, 0.96, 1.05, 0.16, 2.3, 1.0, 'metal', body);
        for (const z of [-1.47, 1.47]) {
          for (const [x, w] of [[-12.3, 2.1], [-8, 3.3], [-3.7, 2.1]]) {
            T(x, 0.96, z, w, 1.02, 0.14, 'metal', body); D(x, 1.5, z * 1.012, w, 0.2, 0.14, 'metal', band);
            T(x, 2.75, z, w, 0.5, 0.14, 'metal', body);
            for (const e of [-1, 1]) T(x + e * (w / 2 - 0.09), 1.98, z, 0.18, 0.77, 0.14, 'metal', body);
          }
          for (const x of [-10.45, -5.55]) { T(x, 0.86, z * 1.14, 1.6, 0.1, 0.42, 'metal', { tint: '#8d9296' }); T(x, 2.95, z, 1.6, 0.3, 0.14, 'metal', body); }
          T(-8, 0.96, z * 0.78, 2.9, 0.44, 0.44, 'metal', { tint: '#b5622d' }); // seats
        }
        for (const x of [-12.2, -8, -3.8]) D(x, 0.96, 0, 0.05, 2.3, 0.05, 'metal', { tint: '#d9c14a' });
        m.strip(-8 * k, 3.2, 0, 9, 0.04, 0.16, '#dff3ff', 2.2);
      }
      // step up out of the gap between the trains
      m.s(0, 0, -1.62, 1.6, 0.48, 0.36, 'metal', { tint: '#8d9296' });
      // pillars, kiosks, benches
      for (const x of [-11, -5.5, 0, 5.5, 11]) { m.s(x, 0.96, -6.3, 0.7, 4.04, 0.7, 'subway'); m.sdecor(x, 0.96, -6.3, 0.78, 0.3, 0.78, 'metal', { tint: '#2b3335' }); }
      m.s(-13.2, 0.96, -6.6, 0.35, 2.7, 2.2, 'metal', { tint: '#1f6f5c' });
      m.s(-13.2, 0.96, 5.6, 0.35, 2.7, 3.2, 'metal', { tint: '#1f6f5c' });
      m.s(-8.2, 0.96, -9.2, 0.5, 2.8, 3.6, 'subway');
      m.s(2.6, 0.96, -8.9, 3.4, 2.5, 1.5, 'metal', { tint: '#3f5a63', nostand: true }); // newsstand
      m.sdecor(2.6, 2.3, -8.1, 3.6, 0.3, 0.3, 'metal', { tint: '#c9a13a' });
      m.s(-3.0, 0.96, -4.2, 2.4, 0.95, 0.6, 'wood');
      m.s(7.9, 0.96, -4.4, 0.6, 2.4, 2.6, 'subway', { nostand: true });
      m.s(5.9, 0.96, -9.4, 0.7, 1.1, 1.6, 'metal', { tint: '#b5622d' }); // vending machine, tipped
      m.crate(-11.6, -9.6, 1.1, 0.96);
      m.s(1.9, 0.96, -3.2, 0.3, 2.5, 2.4, 'metal', { tint: '#1f6f5c' }); // poster wall closes the long platform edge
      m.sdecor(1.9, 1.5, -3.2, 0.36, 1.6, 1.9, 'subway', { tint: '#e0b04a' });
      m.s(-6.7, 0.96, -5.3, 0.3, 2.5, 2.0, 'subway');
      m.crate(-17.6, -8.8, 1.15); m.barrel(-18.6, 9.6, '#c9a13a');
      for (const x of [-12, 0, 12]) for (const z of [-8.3, -3.4]) { m.strip(x, 4.94, z, 3.6, 0.06, 0.22, '#e6f4ff', 2.6); m.strip(-x, 4.94, -z, 3.6, 0.06, 0.22, '#e6f4ff', 2.6); }
      m.strip(-17.6, 4.94, 0, 0.22, 0.06, 6, '#ffe6bd', 2.4); m.strip(17.6, 4.94, 0, 0.22, 0.06, 6, '#ffe6bd', 2.4);
      for (const [x, z, c] of [[-12, -5.6, '#dcefff'], [0, -6.8, '#dcefff'], [-17.2, 1.5, '#ffe2b4']]) m.light(x, 4.3, z, c, 46);
    },
  },

  ruins: {
    name: 'Ruins',
    blurb: 'Overgrown jungle temple. The flag stands on top of the altar, in full view of everyone.',
    sky: { top: '#5f8fa6', horizon: '#e6e3bf', ground: '#3c4a2a', sun: '#fff0c4', clouds: 0.55 },
    sun: { dir: [-0.42, 0.78, -0.46], color: '#ffe9b8', power: 4.2 },
    hemi: ['#c4dcc4', '#6d6a48', 1.5],
    fog: ['#bcc9a4', 24, 105], exposure: 0.95, backdrop: 'forest', dust: [0.42, 0.35, 0.25],
    build(m) {
      m.b(0, -1, 0, 42, 1, 24, 'dirt');
      m.perimeter('stone', 4.4);
      for (let x = -19; x <= 19; x += 2.6) for (const z of [-11.3, 11.3]) m.decor(x, 4.4, z, 1.5, 0.55, 0.75, 'stone');
      // altar: every tier is a step, so you can run straight up
      m.b(0, 0, 0, 9.4, 0.48, 7.4, 'stone', { tint: '#e0dcc6' });
      m.b(0, 0.48, 0, 7, 0.48, 5.2, 'stone', { tint: '#e8e4cf' });
      m.b(0, 0.96, 0, 4.6, 0.48, 3.4, 'stone', { tint: '#f0ecd8' });
      for (const z of [-3.05, 3.05]) { m.s(-4.05, 0.48, z, 0.85, 2.9, 0.85, 'stone', { tint: '#ddd8c0' }); m.sdecor(-4.05, 3.38, z, 1.1, 0.28, 1.1, 'stone'); m.sdecor(-4.05, 0.48, z, 1.05, 0.25, 1.05, 'stone'); }
      m.decor(0, 3.66, -3.05, 9.2, 0.42, 0.9, 'stone', { tint: '#ddd8c0' });
      m.s(-1.95, 1.44, 0.55, 0.45, 0.95, 1.7, 'stone');
      // outer ruins
      m.s(-13.4, 0, 0, 0.8, 3.1, 7.4, 'stone');
      m.s(-8.8, 0, -5.6, 0.8, 3.2, 4.6, 'stone');
      m.sdecor(-8.8, 3.2, -6.6, 0.8, 0.5, 2.0, 'stone');
      m.s(-9.4, 0, 3.6, 0.8, 2.6, 3.0, 'stone');
      m.s(-1.6, 0, -8.6, 0.8, 2.7, 4.8, 'stone');
      m.s(-6.2, 0, 7.2, 3.6, 1.1, 0.8, 'stone');
      m.s(4.6, 0, -6.3, 3.2, 0.95, 0.9, 'stone', { tint: '#ddd8c0' }); // fallen column
      m.s(-6.6, 0, 0, 0.7, 1.1, 2.6, 'stone');
      m.s(-16.0, 0, -6.6, 1.4, 1.15, 1.4, 'stone');
      m.s(-11.6, 0, 9.0, 1.3, 1.15, 1.3, 'stone');
      m.crate(-15.8, 7.6, 1.15);
      m.crate(8.0, -9.7, 1.1);
      for (const [x, z, s] of [[-11.0, -9.4, 1.1], [-17.9, 4.6, 1.0], [-5.4, -9.9, 0.9], [-6.9, 4.9, 0.85]]) m.tree(x, z, s);
      m.fern(-13.9, 4.3); m.fern(-9.5, -3.0); m.fern(-2.4, -6.0); m.fern(-19.3, -9.9); m.fern(-14.4, -10.3); m.fern(-7.4, -10.4); m.fern(1.5, -10.5); m.fern(9.2, -7.6); m.fern(-3.9, -4.1); m.fern(-19.4, 1.2); m.fern(-10.2, 5.3); m.fern(-4.6, 10.4);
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

// ---------------------------------------------------------------- scenery

function skyline(group, def) {
  const cols = def.backdrop.map((c) => new THREE.Color(c));
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), facade(def.night), 90);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 90; i++) {
    const a = rand(Math.PI * 2), r = rand(62, 170), w = rand(8, 20), d = rand(8, 20), h = rand(5, 12) + r * rand(0.02, 0.17);
    Q.setFromAxisAngle(UP, a);
    im.setMatrixAt(i, M.compose(new THREE.Vector3(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r), Q, new THREE.Vector3(w, h, d)));
    im.setColorAt(i, cols[i % 2].clone().multiplyScalar(rand(0.75, 1.15)));
  }
  group.add(im);
}

// A clump of leaves drawn once, reused on every card of foliage
let leafMat = null;
function leaves() {
  if (leafMat) return leafMat;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  for (let i = 0; i < 120; i++) {
    const a = rand(6.283), r = Math.sqrt(rand(1)) * 100, l = rand(16, 34);
    x.save();
    x.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
    x.rotate(a + rand(-0.9, 0.9));
    const v = rand(120, 235);
    x.fillStyle = `rgb(${v * 0.78},${v},${v * 0.45})`;
    x.beginPath(); x.moveTo(-l / 2, 0); x.quadraticCurveTo(0, -l * 0.34, l / 2, 0); x.quadraticCurveTo(0, l * 0.34, -l / 2, 0); x.fill();
    x.strokeStyle = 'rgba(30,50,15,.4)'; x.beginPath(); x.moveTo(-l / 2, 0); x.lineTo(l / 2, 0); x.stroke();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  leafMat = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 });
  return leafMat;
}

// cards: [x, y, z, size, colour]; normals point up and out so clumps light like volumes
function cards(group, list, shadow) {
  if (!list.length) return;
  const g = new THREE.PlaneGeometry(1, 1);
  g.setAttribute('normal', new THREE.Float32BufferAttribute([-0.35, 0.85, 0.4, 0.35, 0.85, 0.4, -0.35, 0.6, 0.7, 0.35, 0.6, 0.7], 3));
  const im = new THREE.InstancedMesh(g, leaves(), list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  list.forEach(([x, y, z, s, c], i) => {
    im.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rand(-0.7, 0.7), rand(6.283), rand(-0.5, 0.5))), new THREE.Vector3(s, s, s)));
    im.setColorAt(i, c);
  });
  im.castShadow = shadow;
  im.receiveShadow = shadow;
  group.add(im);
}
const GREENS = ['#5d7a35', '#46672e', '#7a8f3e', '#3b5a2c'].map((c) => new THREE.Color(c));
const green = (k = 1) => GREENS[Math.floor(rand(4))].clone().multiplyScalar(rand(0.75, 1.2) * k);

function trunks(group, list, shadow) {
  if (!list.length) return;
  const g = new THREE.CylinderGeometry(0.2, 0.34, 1, 12, 5);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) + 0.5, k = 1 + Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 5) * 0.13 * (1 - y) + (y < 0.05 ? 0.5 : 0); p.setX(i, p.getX(i) * k + Math.sin(y * 3) * 0.07); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals();
  const w = surface('wood').material.clone();
  w.vertexColors = false; w.color.set('#8a765a');
  const im = new THREE.InstancedMesh(g, w, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  list.forEach(([x, z, h, s], i) => im.setMatrixAt(i, M.compose(new THREE.Vector3(x, h / 2 - 0.05, z), q.setFromEuler(e.set(0, rand(6.28), 0)), new THREE.Vector3(s, h, s))));
  im.castShadow = im.receiveShadow = shadow;
  group.add(im);
}

function addPlants(group, trees, ferns) {
  const c = [];
  for (const t of trees) for (let i = 0; i < 70; i++) {
    const a = rand(6.283), r = Math.sqrt(rand(1)) * 2.3 * t.s, y = 5.1 * t.s + rand(-0.8, 1.5) * (1 - r / 4);
    c.push([t.x + Math.cos(a) * r, y, t.z + Math.sin(a) * r, rand(1, 1.7) * t.s, green(0.8 + (y - 4) * 0.14)]);
  }
  for (const [x, z] of ferns) for (let i = 0; i < 9; i++) c.push([x + rand(-0.45, 0.45), rand(0.12, 0.5), z + rand(-0.45, 0.45), rand(0.5, 0.95), green(0.95)]);
  trunks(group, trees.map((t) => [t.x, t.z, 5 * t.s, t.s]), true);
  cards(group, c, true);
}

function forest(group) {
  const t = [], c = [];
  for (let i = 0; i < 90; i++) {
    const a = rand(6.283), r = rand(1, 1.0 + (i / 90) * 1.3), x = Math.cos(a) * (25.5 * r), z = Math.sin(a) * (17.5 * r), h = rand(6, 11), s = rand(1, 1.8);
    t.push([x, z, h, s]);
    for (let n = 0; n < 16; n++) c.push([x + rand(-3, 3), h + rand(-2.6, 2), z + rand(-3, 3), rand(3, 5), green(0.7 + r * 0.12)]);
    for (let n = 0; n < 2; n++) c.push([x + rand(-2, 2), rand(1, 4.5), z + rand(-2, 2), rand(3, 4.5), green(0.6)]);
  }
  trunks(group, t, false);
  cards(group, c, false);
}

function pines(group) {
  const pos = [], nor = [], col = [], dark = new THREE.Color('#2c4038'), snow = new THREE.Color('#e4ebf0');
  for (let k = 0; k < 5; k++) {
    const g = new THREE.ConeGeometry(1.5 - k * 0.24, 1.9, 9, 1).toNonIndexed(), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0; pos.push(p.getX(i), p.getY(i) + 1.6 + k * 1.05, p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); const q = top ? snow : dark; col.push(q.r, q.g, q.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 170), M = new THREE.Matrix4(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 170; i++) { const a = rand(6.283), r = 1 + Math.pow(rand(1), 1.5) * 2.6, s = rand(1.1, 2.3); im.setMatrixAt(i, M.compose(new THREE.Vector3(Math.cos(a) * 27 * r, -1, Math.sin(a) * 19 * r), q.setFromAxisAngle(UP, rand(6)), new THREE.Vector3(s, s * rand(0.9, 1.3), s))); }
  group.add(im);
  const peaks = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7, 1), new THREE.MeshStandardMaterial({ color: '#dfe7ee', roughness: 1, flatShading: true }), 22);
  for (let i = 0; i < 22; i++) { const a = (i / 22) * 6.283 + rand(0.2), r = rand(120, 170), h = rand(24, 62), w = rand(36, 62); peaks.setMatrixAt(i, M.compose(new THREE.Vector3(Math.cos(a) * r, h / 2 - 3, Math.sin(a) * r), q.setFromAxisAngle(UP, rand(6)), new THREE.Vector3(w, h, w))); }
  group.add(peaks);
}

function snowfall(group) {
  const n = 1500, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) p.set([rand(-22, 22), rand(0, 12), rand(-13, 13)], i * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: 'uniform float t; varying float a; void main(){ vec3 p=position; float s=fract(p.x*7.31+p.z*3.17); p.y=mod(p.y-t*(1.1+s*.9),12.); p.x+=sin(t*.7+s*40.)*.5+mod(t*.8,44.); p.x=mod(p.x+22.,44.)-22.; p.z+=cos(t*.5+s*30.)*.4; vec4 m=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; gl_PointSize=clamp((26.+s*26.)/-m.z,1.,9.); a=.85*smoothstep(.4,1.5,-m.z); }',
    fragmentShader: 'varying float a; void main(){ float d=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(1.,1.,1.,a*(1.-smoothstep(.3,1.,d))); }',
  });
  const o = new THREE.Points(g, mat);
  o.frustumCulled = false;
  group.add(o);
  return (time) => { mat.uniforms.t.value = time; };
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
    if (!l.bare) {
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(l.color).multiplyScalar(5) }));
    bulb.position.set(l.x, l.y, l.z);
    group.add(bulb);
    }
    const p = new THREE.PointLight(l.color, l.power, 16, 1.7);
    p.position.set(l.x * 0.97, l.y - 0.4, l.z * 0.93);
    group.add(p);
  }

  for (const q of m.strips) {
    const o = new THREE.Mesh(new THREE.BoxGeometry(q.w, q.h, q.d), new THREE.MeshBasicMaterial({ color: new THREE.Color(q.color).multiplyScalar(q.power) }));
    o.position.set(q.x, q.y, q.z);
    group.add(o);
  }
  const anim = [];
  addPlants(group, m.trees, m.ferns);
  if (def.backdrop === 'forest') forest(group);
  else if (def.backdrop === 'snow') pines(group);
  else if (def.backdrop !== 'none') skyline(group, def);
  if (def.snowfall) anim.push(snowfall(group));
  if (def.backdrop !== 'none') {
    const plane = new THREE.Mesh(new THREE.CircleGeometry(260, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: def.sky.ground, roughness: 1 }));
    plane.position.y = -1.05;
    group.add(plane);
  }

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

  return { id, def, world, group, env, sunDir, anim, spawns: [[-18.2, -1.5], [-18.2, 1.5]] };
}
