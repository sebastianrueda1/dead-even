// Third-person soldier: a joint skeleton solved each frame with IK, plus a verlet ragdoll on death.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { G, clamp, damp, lerp, smooth, rand, myTeam } from './g.js';
import { makeGun, makeGear } from './guns.js';
import { camoTexture } from './textures.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const t1 = V(), t2 = V(), t3 = V(), M4 = new THREE.Matrix4(), Q1 = new THREE.Quaternion();

let kits = null;
function materials() {
  if (kits) return kits;
  const mk = (map, color, rough = 0.9) => new THREE.MeshStandardMaterial({ map, color, roughness: rough });
  const A = camoTexture('#5d6b74', '#3f4b55', '#7c8a90'), B = camoTexture('#8a7350', '#5d4a34', '#a08a62');
  return (kits = [
    { cloth: mk(A, '#ffffff'), vest: mk(null, '#2b343b', 0.85), gear: mk(null, '#1d2328', 0.7), skin: mk(null, '#b98463', 0.7), glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.5, 2.2) }) },
    { cloth: mk(B, '#ffffff'), vest: mk(null, '#4a3a27', 0.85), gear: mk(null, '#2a221a', 0.7), skin: mk(null, '#c99a78', 0.7), glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.5, 0.2) }) },
  ]);
}

const flat = (g) => (g.index ? g.toNonIndexed() : g);
const rb = (w, h, d, x = 0, y = 0, z = 0, r = 0.02) => {
  const g = flat(new RoundedBoxGeometry(w, h, d, 2, r));
  g.translate(x, y, z);
  return g;
};
const sph = (r, x, y, z, sx = 1, sy = 1, sz = 1, o = []) => {
  const g = new THREE.SphereGeometry(r, 18, 14, ...o).toNonIndexed();
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
};
// tapered limb of unit length centred on the origin, along +y
const limb = (r0, r1, len) => {
  const pts = [];
  for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r0, -len / 2 - Math.cos(a) * r0 * 0.7)); }
  for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, len / 2 + Math.sin(a) * r1 * 0.7)); }
  return new THREE.LatheGeometry(pts, 12);
};
const L = { ua: 0.27, fa: 0.25, th: 0.43, sh: 0.43 };

export class Soldier {
  constructor(actor, scene) {
    this.a = actor;
    this.root = new THREE.Group();
    scene.add(this.root);
    const m = materials()[actor.team === myTeam() ? 0 : 1];
    const mesh = (geos, mat) => {
      const o = new THREE.Mesh(geos.length > 1 ? mergeGeometries(geos) : geos[0], mat);
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      return o;
    };
    const part = (...ms) => { const g = new THREE.Group(); ms.forEach((o) => g.add(o)); this.root.add(g); return g; };

    this.head = part(
      mesh([sph(0.098, 0, 0.01, -0.005, 0.92, 1.12, 1), rb(0.05, 0.05, 0.03, 0, -0.045, -0.085)], m.skin),
      mesh([sph(0.128, 0, 0.045, 0.008, 0.98, 1, 1.1, [0, 6.283, 0, 1.75]), rb(0.2, 0.02, 0.06, 0, 0.05, -0.12, 0.008), rb(0.05, 0.045, 0.02, 0, 0.095, -0.125, 0.006), rb(0.035, 0.08, 0.07, 0.115, -0.01, 0.01, 0.01), rb(0.035, 0.08, 0.07, -0.115, -0.01, 0.01, 0.01)], m.vest),
      mesh([rb(0.17, 0.055, 0.045, 0, 0.008, -0.088, 0.018), sph(0.09, 0, -0.06, 0.012, 1, 0.8, 1)], m.gear),
    );
    // torso: origin at the hip, +y towards the neck, unit height 0.5
    this.torso = part(
      mesh([rb(0.35, 0.3, 0.21, 0, 0.35, 0, 0.07), rb(0.3, 0.26, 0.19, 0, 0.13, 0, 0.06), sph(0.075, 0, 0.51, 0, 1.1, 1, 1)], m.cloth),
      mesh([rb(0.31, 0.3, 0.265, 0, 0.31, 0, 0.04), rb(0.07, 0.1, 0.24, 0.11, 0.47, 0, 0.02), rb(0.07, 0.1, 0.24, -0.11, 0.47, 0, 0.02), rb(0.3, 0.07, 0.23, 0, 0.03, 0, 0.02)], m.vest),
      mesh([rb(0.075, 0.12, 0.045, -0.09, 0.24, -0.145, 0.01), rb(0.075, 0.12, 0.045, 0, 0.24, -0.15, 0.01), rb(0.075, 0.12, 0.045, 0.09, 0.24, -0.145, 0.01), rb(0.055, 0.12, 0.05, 0.12, 0.42, 0.14, 0.01), rb(0.22, 0.25, 0.1, 0, 0.3, 0.17, 0.03), rb(0.06, 0.09, 0.09, 0.17, 0.02, 0, 0.015), rb(0.06, 0.09, 0.09, -0.17, 0.02, 0, 0.015)], m.gear),
      mesh([rb(0.012, 0.06, 0.03, 0.176, 0.42, -0.02, 0.004), rb(0.012, 0.06, 0.03, -0.176, 0.42, -0.02, 0.004), rb(0.09, 0.018, 0.012, 0, 0.4, 0.222, 0.004)], m.glow),
    );
    const mkLimb = (r0, r1, l, mat, extra) => part(mesh([limb(r0, r1, l)], mat), ...(extra ? [extra] : []));
    this.L = {};
    for (const s of ['L', 'R']) {
      this.L['ua' + s] = mkLimb(0.052, 0.066, L.ua, m.cloth);
      this.L['fa' + s] = mkLimb(0.036, 0.05, L.fa, m.cloth, mesh([rb(0.07, 0.1, 0.085, 0, 0.11, 0, 0.03)], m.gear));
      this.L['th' + s] = mkLimb(0.064, 0.09, L.th, m.cloth);
      this.L['sh' + s] = mkLimb(0.045, 0.066, L.sh, m.cloth, mesh([rb(0.105, 0.14, 0.07, 0, 0.2, -0.045, 0.03)], m.gear));
      this.L['ha' + s] = part(mesh([rb(0.065, 0.085, 0.075, 0, 0, 0, 0.022)], m.gear));
      this.L['ft' + s] = part(mesh([rb(0.1, 0.085, 0.25, 0, -0.008, -0.055, 0.03), rb(0.09, 0.12, 0.1, 0, 0.06, 0.01, 0.03)], m.gear));
    }
    this.gunSlot = new THREE.Group();
    this.root.add(this.gunSlot);
    this.guns = {};
    this.J = {};
    for (const k of ['head', 'neck', 'hip', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'hpL', 'hpR', 'knL', 'knR', 'ftL', 'ftR']) this.J[k] = V();
    this.at = { x: 0, y: 0, z: 0 };
    this.sx = this.sz = 0;
    this.footYaw = { L: 0, R: 0 };
    this.rag = null;
    this.kick = 0;
  }

  setWeapon(id) {
    if (this.gunId === id) return;
    this.gunId = id;
    if (!this.guns[id]) {
      this.guns[id] = makeGun(id);
      this.gunSlot.add(this.guns[id].group);
    }
    for (const k in this.guns) this.guns[k].group.visible = k === id;
    this.gun = this.guns[id];
  }

  revive() {
    this.rag = null;
    this.gunSlot.visible = true;
    this.kick = 0;
  }

  set visible(v) { this.root.visible = v; }

  muzzleWorld(out) {
    return this.gunSlot.localToWorld(out.set(...this.gun.muzzle));
  }

  // two-bone IK: elbow/knee position bending towards `pole`
  ik(a, b, l1, l2, pole, out) {
    t1.subVectors(b, a);
    let d = t1.length();
    const max = (l1 + l2) * 0.998;
    if (d > max) { b.copy(a).addScaledVector(t1, max / d); d = max; t1.subVectors(b, a); }
    t1.divideScalar(d || 1);
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    t2.copy(pole).addScaledVector(t1, -pole.dot(t1)).normalize();
    return out.copy(a).addScaledVector(t1, x).addScaledVector(t2, h);
  }

  update(dt) {
    const a = this.a;
    if (this.rag) { this.ragStep(dt); this.draw(null); return; }
    if (!a.alive) return;
    this.setWeapon(a.wep.def.id);
    const J = this.J, set = (k, p) => J[k].set(p[0], p[1], p[2]);
    // remote players arrive in small bursts; even that out on the host's screen
    const k = a.net && Math.hypot(a.pos.x - this.at.x, a.pos.z - this.at.z) < 1.5 ? 1 - Math.exp(-50 * dt) : 1;
    for (const q of ['x', 'y', 'z']) this.at[q] += (a.pos[q] - this.at[q]) * k;
    this.root.position.set(this.at.x, this.at.y + a.stepOff, this.at.z);
    this.root.rotation.y = a.yaw;
    set('head', a.joint('head')); set('neck', a.joint('neck')); set('hip', a.joint('hip'));
    const foot = a.joint('foot'), up = a.w.stand + a.w.crouch;

    // local velocity drives the stride
    const c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    this.sx = damp(this.sx, a.vel.x * c - a.vel.z * s, 12, dt);
    this.sz = damp(this.sz, a.vel.x * s + a.vel.z * c, 12, dt);
    const sp = Math.hypot(this.sx, this.sz), go = clamp(sp / 4.5, 0, 1.35) * up;
    const bob = Math.abs(Math.sin(a.phase)) * 0.045 * go;
    for (const k of ['head', 'neck', 'hip']) J[k].y += bob * (k === 'head' ? 0.4 : 1);
    // lean into motion
    J.neck.x += clamp(this.sx * 0.014, -0.09, 0.09) * up; J.neck.z += clamp(this.sz * 0.016, -0.14, 0.09) * up;
    J.head.x += clamp(this.sx * 0.014, -0.09, 0.09) * up; J.head.z += clamp(this.sz * 0.018, -0.15, 0.09) * up;

    // shoulders and hips
    const tors = t3.subVectors(J.neck, J.hip).normalize();
    J.shL.set(-0.185, 0, -0.05).add(J.neck).addScaledVector(tors, -0.06);
    J.shR.set(0.185, 0, 0.03).add(J.neck).addScaledVector(tors, -0.06);
    J.hpL.set(-0.095, 0, 0).add(J.hip); J.hpR.set(0.095, 0, 0).add(J.hip);

    // gun: held at the shoulder and pitched with the aim
    this.kick = damp(this.kick, 0, 14, dt);
    if (G.time - a.shotT < dt * 1.5) this.kick = 1;
    const pistol = this.gun.pistol, down = a.sprintT * (1 - a.adsT);
    const rl = a.reloadT > 0 ? smooth(0, 0.25, a.reloadT) : 0;
    const px = lerp(pistol ? 0.04 : 0.1, 0.02, a.adsT), pl = pistol ? 0.46 : 0.27;
    const cp = Math.cos(a.pitch), spi = Math.sin(a.pitch);
    const drop = lerp(0.1, 0.02, a.adsT) + down * 0.16;
    this.gunSlot.position.set(J.neck.x + px, J.neck.y - drop + spi * pl, J.neck.z - 0.02 - cp * pl + this.kick * 0.035);
    this.gunSlot.rotation.set(a.pitch - down * 0.55 - rl * 0.35, down * 0.75 + rl * 0.25, rl * 0.35, 'YXZ');
    this.gunSlot.updateMatrix();
    J.haR.set(...this.gun.grip).applyMatrix4(this.gunSlot.matrix);
    J.haL.set(...this.gun.fore).applyMatrix4(this.gunSlot.matrix);
    if (rl > 0.05) { t1.set(...this.gun.magPos).applyMatrix4(this.gunSlot.matrix); t1.y -= 0.06 + 0.08 * Math.sin(a.reloadT * 6); J.haL.lerp(t1, rl); }
    if (a.throwing) {
      const r = a.throwing.rel < 0 ? 0 : smooth(0, 0.16, a.throwing.rel);
      J.haL.set(-0.28 + r * 0.2, J.neck.y + lerp(0.25, 0.1, r), lerp(0.18, -0.5, r));
    }
    if (a.meleeT > 0.2) { const r = Math.sin(clamp((0.62 - a.meleeT) / 0.4, 0, 1) * Math.PI); J.haL.lerp(t1.set(0.08, J.neck.y - 0.12, -0.62), r); }
    this.ik(J.shR, J.haR, L.ua, L.fa, t3.set(0.55, -1, 0.35), J.elR);
    this.ik(J.shL, J.haL, L.ua, L.fa, t3.set(-0.6, -1, 0.1), J.elL);

    // legs
    const air = a.grounded || a.diveT ? 0 : 1;
    for (const [k, sgn, ph] of [['L', -1, 0], ['R', 1, Math.PI]]) {
      const p = a.phase + ph, sw = Math.sin(p) * 0.36 * go, lift = Math.max(0, Math.cos(p)) * 0.17 * go;
      const f = J['ft' + k], n = sp || 1;
      const spread = 0.11 + a.w.crouch * 0.05;
      f.set(sgn * spread + (this.sx / n) * sw, foot[1] + 0.03 + lift, foot[2] + (this.sz / n) * sw);
      if (up > 0.5) f.z += sgn * (0.09 + a.w.crouch * 0.2) * (1 - clamp(go, 0, 1)); // staggered stance
      if (a.w.slide > 0.2) { f.z += k === 'R' ? 0.35 * a.w.slide : 0; f.x += sgn * 0.03; }
      if (air) f.y += 0.16 + (k === 'L' ? 0.1 : 0);
      this.ik(J['hp' + k], f, L.th, L.sh, t3.set(sgn * (0.12 + a.w.prone * 0.6), 0.25 * a.w.slide, -1 + a.w.prone * 0.6), J['kn' + k]);
    }
    this.draw(a.pitch);
  }

  place(o, a, b) { // stretch a limb group from a to b
    t1.subVectors(b, a);
    o.position.addVectors(a, b).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(UP, t1.normalize());
  }

  // orient a group with its +y along `up` and -z as close as possible to `fwd`
  orient(o, up, fwd) {
    t1.copy(up).normalize();
    t2.crossVectors(t1, t3.copy(fwd).negate()).normalize();
    t3.crossVectors(t2, t1);
    M4.makeBasis(t2, t1, t3);
    o.quaternion.setFromRotationMatrix(M4);
  }

  draw(pitch) {
    const J = this.J, P = this.L;
    const up = V().subVectors(J.neck, J.hip), right = V().subVectors(J.shR, J.shL), fwd = V().crossVectors(up, right).normalize();
    this.torso.position.copy(J.hip);
    this.orient(this.torso, up, fwd);
    this.torso.scale.y = clamp(up.length() / 0.5, 0.8, 1.1);
    this.head.position.copy(J.head);
    if (pitch !== null) this.head.rotation.set(pitch * 0.8, 0, 0);
    else this.orient(this.head, V().subVectors(J.head, J.neck), fwd);
    for (const s of ['L', 'R']) {
      this.place(P['ua' + s], J['el' + s], J['sh' + s]);
      this.place(P['fa' + s], J['ha' + s], J['el' + s]);
      this.place(P['th' + s], J['kn' + s], J['hp' + s]);
      this.place(P['sh' + s], J['ft' + s], J['kn' + s]);
      P['ha' + s].position.copy(J['ha' + s]);
      P['ha' + s].quaternion.copy(P['fa' + s].quaternion);
      const f = P['ft' + s];
      f.position.copy(J['ft' + s]);
      if (pitch !== null) f.rotation.set(-clamp((J['ft' + s].y - 0.1) * 2, 0, 0.8) - this.a.w.prone * 1.2 + this.a.w.slide * 0.7, 0, 0);
      else this.orient(f, V().subVectors(J['kn' + s], J['ft' + s]), fwd);
    }
  }

  // ---------------------------------------------------------------- ragdoll

  die(dir, force) {
    this.update(0.0001);
    this.root.updateMatrixWorld(true);
    const J = this.J, pts = {}, a = this.a;
    const d = V(dir?.[0] || 0, (dir?.[1] || 0) * 0.4 + 0.12, dir?.[2] || 0);
    for (const k in J) {
      const p = this.root.localToWorld(J[k].clone());
      const upper = k === 'head' || k === 'neck' || k.startsWith('sh') ? 1 : k === 'hip' || k.startsWith('hp') ? 0.65 : 0.35;
      const v = V(a.vel.x, a.vel.y, a.vel.z).addScaledVector(d, force * upper * rand(0.8, 1.2));
      pts[k] = { p, o: p.clone().addScaledVector(v, -1 / 60), r: k === 'head' ? 0.11 : k === 'hip' || k === 'neck' ? 0.12 : 0.06 };
    }
    const links = [];
    const link = (x, y, k = 1, len) => links.push([pts[x], pts[y], len ?? pts[x].p.distanceTo(pts[y].p), k]);
    link('head', 'neck', 1, 0.21); link('neck', 'hip', 1, 0.5); link('neck', 'shL', 1, 0.19); link('neck', 'shR', 1, 0.19); link('shL', 'shR', 1, 0.36);
    link('hip', 'shL', 1, 0.49); link('hip', 'shR', 1, 0.49); link('hip', 'hpL', 1, 0.1); link('hip', 'hpR', 1, 0.1); link('hpL', 'hpR', 1, 0.19);
    link('shL', 'hpL', 1, 0.46); link('shR', 'hpR', 1, 0.46); link('shL', 'hpR', 1, 0.53); link('shR', 'hpL', 1, 0.53);
    link('head', 'shL', 0.5, 0.27); link('head', 'shR', 0.5, 0.27);
    for (const s of ['L', 'R']) { link('sh' + s, 'el' + s, 1, L.ua); link('el' + s, 'ha' + s, 1, L.fa); link('hp' + s, 'kn' + s, 1, L.th); link('kn' + s, 'ft' + s, 1, L.sh); }
    // keep some separation so it doesn't fold flat
    this.mins = [[pts.head, pts.hip, 0.55], [pts.hip, pts.ftL, 0.4], [pts.hip, pts.ftR, 0.4], [pts.knL, pts.knR, 0.14], [pts.ftL, pts.ftR, 0.14], [pts.neck, pts.knL, 0.45], [pts.neck, pts.knR, 0.45], [pts.shL, pts.haL, 0.2], [pts.shR, pts.haR, 0.2]];
    this.gunSlot.getWorldPosition(t1); this.gunSlot.getWorldQuaternion(Q1);
    this.rag = { pts, links, acc: 0, age: 0, gun: { p: t1.clone(), v: V(a.vel.x, 1.4, a.vel.z).addScaledVector(d, 1.2), q: Q1.clone(), done: false } };
    this.root.position.set(0, 0, 0);
    this.root.rotation.y = 0;
  }

  ragStep(dt) {
    const R = this.rag, w = G.world;
    R.age += dt;
    R.acc = Math.min(R.acc + dt, 0.05);
    const h = 1 / 60;
    while (R.acc >= h) {
      R.acc -= h;
      if (R.age > 5) continue;
      for (const k in R.pts) {
        const q = R.pts[k], fr = q.hit ? 0.8 : 0.992;
        const vx = (q.p.x - q.o.x) * fr, vy = (q.p.y - q.o.y) * 0.992, vz = (q.p.z - q.o.z) * fr;
        q.o.copy(q.p);
        q.p.x += vx; q.p.y += vy - 16 * h * h; q.p.z += vz;
        q.hit = false;
      }
      for (let it = 0; it < 8; it++) {
        for (const [x, y, len, k] of R.links) {
          t1.subVectors(y.p, x.p);
          const d = t1.length() || 1e-4, f = ((d - len) / d) * 0.5 * k;
          x.p.addScaledVector(t1, f); y.p.addScaledVector(t1, -f);
        }
        for (const [x, y, len] of this.mins) {
          t1.subVectors(y.p, x.p);
          const d = t1.length() || 1e-4;
          if (d >= len) continue;
          const f = ((d - len) / d) * 0.25;
          x.p.addScaledVector(t1, f); y.p.addScaledVector(t1, -f);
        }
        for (const k in R.pts) {
          const q = R.pts[k], r = q.r, p = q.p;
          const b = w.overlap(p.x - r, p.y - r, p.z - r, p.x + r, p.y + r, p.z + r);
          if (!b) continue;
          // push out along the shallowest axis
          const c = [[p.x + r - b.x0, 'x', -1], [b.x1 - p.x + r, 'x', 1], [b.y1 - p.y + r, 'y', 1], [p.z + r - b.z0, 'z', -1], [b.z1 - p.z + r, 'z', 1]];
          let m = c[0];
          for (const e of c) if (e[0] < m[0]) m = e;
          p[m[1]] += m[0] * m[2];
          q.hit = true;
        }
      }
    }
    for (const k in R.pts) this.J[k].copy(R.pts[k].p);
    const g = R.gun;
    if (!g.done) {
      g.v.y -= 15 * dt;
      const ground = w.groundBelow(g.p.x, g.p.y + 0.3, g.p.z);
      if (w.overlap(g.p.x + g.v.x * dt - 0.05, g.p.y, g.p.z + g.v.z * dt - 0.05, g.p.x + g.v.x * dt + 0.05, g.p.y + 0.1, g.p.z + g.v.z * dt + 0.05)) g.v.x = g.v.z = 0;
      g.p.addScaledVector(g.v, dt);
      if (g.p.y < ground + 0.03) { g.p.y = ground + 0.03; g.done = true; }
      const e = new THREE.Euler().setFromQuaternion(g.q, 'YXZ');
      e.x = damp(e.x, 0, 9, dt); e.z = g.done ? Math.PI / 2 : damp(e.z, Math.PI / 2, 9, dt);
      if (g.done) e.x = 0;
      g.q.setFromEuler(e);
    }
    this.gunSlot.position.copy(g.p);
    this.gunSlot.quaternion.copy(g.q);
  }
}
export { makeGear };
