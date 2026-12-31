// First-person camera and the animated arms + gun drawn over the world.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { G, DEG, clamp, damp, lerp, smooth, rand } from './g.js';
import { makeGun, makeGear } from './guns.js';
import { camoTexture } from './textures.js';
import { sculptMaterial } from './sculpt.js';
import { bootMesh } from './body.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// Gloved hand with curled fingers. Local frame: palm centre at origin, knuckles towards -x (right hand).
export function handGeo(mir) {
  const parts = [], rb = (w, h, d, x, y, z, rx = 0, rz = 0) => {
    let g = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.4);
    if (g.index) g = g.toNonIndexed();
    g.rotateX(rx); g.rotateZ(rz); g.translate(x * mir, y, z);
    parts.push(g);
  };
  rb(0.03, 0.078, 0.07, 0.03, 0, 0.012);
  rb(0.044, 0.08, 0.034, 0.012, 0, 0.044);
  for (let i = 0; i < 4; i++) {
    const y = 0.03 - i * 0.021;
    rb(0.02, 0.0185, 0.056, 0.029, y, -0.032);
    rb(0.05, 0.0185, 0.0195, 0.006, y, -0.054);
    rb(0.018, 0.0175, 0.034, -0.021, y, -0.036);
  }
  rb(0.02, 0.021, 0.062, -0.012, 0.038, 0.012, 0, 0);
  return mergeGeometries(parts);
}

class Arm {
  constructor(side, holder, mats) {
    this.side = side;
    this.hand = new THREE.Mesh(handGeo(side), mats.glove);
    const sleeve = new THREE.CylinderGeometry(0.046, 0.032, 1, 16, 1);
    this.fore = new THREE.Mesh(sleeve, mats.sleeve);
    this.cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.035, 0.045, 16), mats.glove);
    holder.add(this.hand, this.fore, this.cuff);
    this.p = V();
  }
  // wrist runs from the hand to an elbow point off-screen
  pose(p, elbow, tilt) {
    this.p.copy(p);
    this.hand.position.copy(p);
    this.hand.rotation.set(tilt[0], tilt[1], tilt[2]);
    const w = V(0.018 * this.side, 0, 0.055).applyEuler(this.hand.rotation).add(p);
    const d = V().subVectors(elbow, w), l = d.length();
    this.fore.position.copy(w).addScaledVector(d, 0.5);
    this.fore.scale.set(1, l, 1);
    d.normalize();
    this.fore.quaternion.setFromUnitVectors(UP, d);
    this.cuff.position.copy(w).addScaledVector(d, 0.012);
    this.cuff.quaternion.copy(this.fore.quaternion);
  }
}

export class View {
  constructor(camera) {
    this.cam = camera;
    this.scene = new THREE.Scene();
    this.vcam = new THREE.PerspectiveCamera(52, 1, 0.01, 6);
    this.key = new THREE.DirectionalLight('#fff', 2.5);
    this.hemi = new THREE.HemisphereLight('#fff', '#555', 1);
    this.flashL = new THREE.PointLight('#ffb765', 0, 3, 1.6);
    this.scene.add(this.key, this.hemi, this.flashL);
    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    const mats = (this.mats = {
      glove: new THREE.MeshStandardMaterial({ color: '#23272a', roughness: 0.82 }),
      sleeve: new THREE.MeshStandardMaterial({ map: camoTexture('#5d6b74', '#3f4b55', '#7c8a90'), color: '#8d979c', roughness: 0.95 }),
    });
    this.R = new Arm(1, this.holder, mats);
    this.Lf = new Arm(-1, this.holder, mats);
    this.guns = {};
    this.gear = {};

    // muzzle flash: crossed star planes
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    x.translate(64, 64);
    for (let i = 0; i < 9; i++) {
      x.rotate((Math.PI * 2) / 9 + rand(-0.15, 0.15));
      const l = i % 2 ? 34 : 60, g = x.createLinearGradient(0, 0, l, 0);
      g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(0.4, 'rgba(255,170,70,.75)'); g.addColorStop(1, 'rgba(255,90,20,0)');
      x.fillStyle = g; x.beginPath(); x.moveTo(0, -8); x.quadraticCurveTo(l * 0.5, -5, l, 0); x.quadraticCurveTo(l * 0.5, 5, 0, 8); x.fill();
    }
    const rg = x.createRadialGradient(0, 0, 0, 0, 0, 30);
    rg.addColorStop(0, 'rgba(255,255,240,1)'); rg.addColorStop(1, 'rgba(255,180,80,0)');
    x.fillStyle = rg; x.fillRect(-64, -64, 128, 128);
    const fm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: new THREE.Color(4, 3, 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Group();
    const a = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), fm), b = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.13), fm);
    b.rotation.y = Math.PI / 2; b.position.z = -0.12;
    this.flash.add(a, b);
    this.scene.add(this.flash);
    this.reset();
  }

  reset() {
    Object.assign(this, { swayX: 0, swayY: 0, lagX: 0, lagY: 0, kz: 0, kr: 0, kzV: 0, krV: 0, bobA: 0, roll: 0, shake: 0, shakeT: rand(100), flT: 0, punchP: 0, punchR: 0, spectate: 0, lift: 0, vy: 0, firstPerson: true, shade: 1, off: { x: 0, y: 0, z: 0 } });
    this.lastYaw = G.player?.yaw || 0;
    this.lastPitch = 0;
  }

  setMap(map) {
    this.scene.environment = map.env;
    this.scene.environmentIntensity = 0.9;
    this.key.color.set(map.def.sun.color);
    this.keyPower = map.def.sun.power;
    this.hemi.color.set(map.def.hemi[0]); this.hemi.groundColor.set(map.def.hemi[1]);
    this.hemi.intensity = map.def.hemi[2] * 1.1;
    this.sunDir = map.sunDir;
  }

  gunFor(id) {
    if (!this.guns[id]) {
      this.guns[id] = makeGun(id);
      this.holder.add(this.guns[id].group);
    }
    return this.guns[id];
  }

  fired(d) {
    const k = d.pellets ? 2.4 : d.mode === 'bolt' ? 2.8 : d.mode === 'semi' ? 1.5 : 1;
    this.kzV += 1.15 * k;
    this.krV += 2.4 * k * (d.pistol ? 1.8 : 1);
    this.roll += rand(-0.004, 0.004) * k;
    this.flT = 0.045;
    this.flash.rotation.z = rand(6.28);
    this.flash.scale.setScalar((d.pellets ? 1.5 : d.pistol ? 0.75 : 1) * rand(0.8, 1.2));
    this.shake = Math.min(1, this.shake + 0.05 * k);
  }
  // hide a network correction by easing the camera over to the new position
  nudge(d) { this.off.x += d.x; this.off.y += d.y; this.off.z += d.z; }
  flinch(amount) { this.punchP += rand(-0.5, 1) * amount * 0.0011; this.punchR += rand(-1, 1) * amount * 0.0022; }
  shakeFrom(p) {
    const d = Math.hypot(p.x - this.cam.position.x, p.y - this.cam.position.y, p.z - this.cam.position.z);
    this.shake = Math.min(1.6, this.shake + clamp(1.5 - d / 11, 0, 1.4));
  }

  // Muzzle position mapped from the gun layer into the world
  muzzleWorld(out) {
    const g = this.gun;
    if (!g) return out.copy(this.cam.position);
    out.set(...g.muzzle).applyMatrix4(g.group.matrixWorld);
    const k = Math.tan(this.vcam.fov * DEG / 2) / Math.tan(this.cam.fov * DEG / 2);
    out.x /= k; out.y /= k; // match on-screen position despite the different FOV
    return out.applyMatrix4(this.cam.matrixWorld);
  }

  update(dt, actor, hfov) {
    const a = actor, cam = this.cam;
    // ---- death / spectate camera
    if (!a.alive) {
      this.firstPerson = false;
      this.holder.visible = this.flash.visible = false;
      if (this.leg) this.leg.visible = false;
      this.spectate += dt;
      const mate = G.actors.find((q) => q.team === a.team && q !== a && q.alive);
      let tx, ty, tz, yaw, pitch, dist;
      if (mate && this.spectate > 1.6) { tx = mate.pos.x; ty = mate.eyeY + 0.18; tz = mate.pos.z; yaw = mate.yaw; pitch = clamp(mate.pitch, -0.5, 0.4) - 0.08; dist = 2.4; this.watching = mate; }
      else { const h = a.rig?.J.hip || a.pos; tx = h.x; ty = h.y + 0.5; tz = h.z; yaw = a.yaw; pitch = -0.55; dist = 3; this.watching = null; }
      this.sYaw = this.sYaw === undefined || this.spectate < 0.05 ? yaw : this.sYaw + Math.atan2(Math.sin(yaw - this.sYaw), Math.cos(yaw - this.sYaw)) * (1 - Math.exp(-9 * dt));
      this.sPitch = damp(this.sPitch ?? pitch, pitch, 8, dt);
      const bx = Math.sin(this.sYaw) * Math.cos(this.sPitch), by = -Math.sin(this.sPitch), bz = Math.cos(this.sYaw) * Math.cos(this.sPitch);
      const rx = Math.cos(this.sYaw) * 0.45, rz = -Math.sin(this.sYaw) * 0.45;
      const hit = G.world.ray(tx, ty, tz, bx, by, bz, dist + 0.2, 'solid'), dd = hit ? Math.max(0.2, hit.t - 0.2) : dist;
      const side = this.watching && dd > 1.2 && !G.world.ray(tx, ty, tz, rx / 0.45, 0, rz / 0.45, 0.7, 'solid') ? 1 : 0;
      cam.position.set(tx + bx * dd + rx * side, ty + by * dd, tz + bz * dd + rz * side);
      cam.rotation.set(this.sPitch, this.sYaw, 0, 'YXZ');
      this.setFov(hfov, 1);
      this.scoped = false;
      return;
    }
    this.watching = null;
    this.spectate = 0;
    this.firstPerson = true;

    const w = a.wep, d = w.def, ads = smooth(0, 1, a.adsT);
    // ---- camera
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.shakeT += dt * 32;
    this.punchP = damp(this.punchP, 0, 9, dt); this.punchR = damp(this.punchR, 0, 9, dt);
    const sk = this.shake * this.shake * 0.028, st = this.shakeT;
    const c = Math.cos(a.yaw), s = Math.sin(a.yaw), lat = a.vel.x * c - a.vel.z * s;
    this.roll = damp(this.roll, -lat * 0.0022 * (1 - ads) + (a.slideT > 0 ? 0.045 : 0) + (a.mantle ? -0.05 : 0), 9, dt);
    const sp = a.grounded ? clamp(a.speed() / 6.5, 0, 1.2) : 0;
    this.bobA = damp(this.bobA, a.slideT > 0 || a.diveT ? 0 : sp, 9, dt);
    const bob = this.bobA * (1 - ads * 0.85), ph = a.phase;
    for (const k in this.off) this.off[k] = damp(this.off[k], 0, 14, dt);
    cam.position.set(a.pos.x + this.off.x, a.eyeY + this.off.y + a.stepOff - a.landDip + Math.abs(Math.sin(ph)) * 0.028 * bob, a.pos.z + this.off.z);
    cam.rotation.set(a.pitch + this.punchP + Math.sin(st) * sk - a.landDip * 0.25, a.yaw + Math.sin(st * 1.3) * sk, this.roll + this.punchR + Math.sin(st * 0.8) * sk, 'YXZ');
    this.zoomed = damp(this.zoomed || 1, lerp(1, d.zoom, ads) * lerp(1, 0.94 - 0.05 * a.tacT, a.sprintT * (a.sprinting ? 1 : 0)), 30, dt);
    this.setFov(hfov, this.zoomed);

    // ---- gun
    for (const k in this.guns) this.guns[k].group.visible = k === d.id;
    const g = (this.gun = this.gunFor(d.id));
    g.group.visible = true;
    this.scoped = !!g.scope && a.adsT > 0.92;
    this.holder.visible = !this.scoped;

    // look sway
    const dy = Math.atan2(Math.sin(a.yaw - this.lastYaw), Math.cos(a.yaw - this.lastYaw)), dp = a.pitch - this.lastPitch;
    this.lastYaw = a.yaw; this.lastPitch = a.pitch;
    const inv = dt > 0 ? 1 / dt : 0;
    this.swayX = damp(this.swayX, clamp(dy * inv * 0.012, -0.075, 0.075), 11, dt);
    this.swayY = damp(this.swayY, clamp(dp * inv * 0.012, -0.06, 0.06), 11, dt);
    this.lift = damp(this.lift, a.grounded ? 0 : clamp(-a.vel.y * 0.006, -0.03, 0.04), 9, dt);

    // recoil springs
    for (let n = 0; n < 2; n++) {
      const h = dt / 2;
      this.kzV += (-this.kz * 520 - this.kzV * 30) * h; this.kz += this.kzV * h;
      this.krV += (-this.kr * 420 - this.krV * 26) * h; this.kr += this.krV * h;
    }

    const pis = g.pistol;
    const hip = pis ? [0.115, -0.135, -0.44] : [0.13, -0.168, -0.4];
    const eye = pis ? 0.4 : g.scope ? 0.12 : d.optic === 'iron' ? 0.24 : 0.2;
    const aim = [-g.sight[0], -g.sight[1], -eye - g.sight[2]];
    const sw = 1 - ads * 0.86;
    let px = lerp(hip[0], aim[0], ads), py = lerp(hip[1], aim[1], ads), pz = lerp(hip[2], aim[2], ads);
    let rx = 0, ry = lerp(0.03, 0, ads), rz = 0;
    px += Math.cos(ph) * 0.011 * bob + this.swayX * 0.35 * sw; py += -Math.abs(Math.sin(ph)) * 0.012 * bob + this.swayY * 0.25 * sw + this.lift * sw - a.landDip * 0.25 * sw;
    ry += this.swayX * 0.9 * sw; rx += -this.swayY * 0.9 * sw; rz += this.swayX * 0.7 * sw + Math.cos(ph) * 0.012 * bob;
    const br = G.time * 1.6;
    py += Math.sin(br) * 0.0016 * (1 - ads * 0.93); px += Math.cos(br * 0.6) * 0.0012 * (1 - ads * 0.93);

    // sprint carry
    const all = smooth(0, 1, a.sprintT) * (1 - ads), tac = all * smooth(0, 1, a.tacT), spr = all - tac;
    // tactical run: gun swung upright next to the shoulder
    if (tac > 0.001) { px += tac * (pis ? 0.02 : -0.03); py -= tac * (pis ? 0.09 : 0.13); pz += tac * 0.06; rx += tac * 1.12; ry += tac * 0.18; rz += tac * 0.16; px += Math.sin(ph) * 0.03 * bob * tac; py += Math.abs(Math.cos(ph)) * 0.024 * bob * tac; }
    if (pis) { py -= spr * 0.05; rx += spr * 0.5; rz += spr * 0.12; pz += spr * 0.06; }
    else { px += spr * -0.015; py -= spr * 0.035; pz += spr * 0.05; ry += spr * 0.72; rx -= spr * 0.24; rz += spr * 0.22; }
    px += Math.sin(ph) * 0.026 * bob * spr; py += Math.cos(ph * 2) * 0.01 * bob * spr;
    // slide, dive, mantle, melee, swap
    const sl = (this.sl = damp(this.sl || 0, a.slideT > 0 ? 1 : 0, 12, dt)) * (1 - ads);
    rz += sl * 0.32; px -= sl * 0.03; py -= sl * 0.012;
    const mn = (this.mn = damp(this.mn || 0, a.mantle || a.diveT ? 1 : 0, 16, dt));
    py -= mn * 0.12; rx -= mn * 0.5;
    if (a.swapT > 0) { const t = a.swapT > 0.22 ? smooth(0.42, 0.22, a.swapT) : smooth(0, 0.22, a.swapT); py -= t * 0.24; rx -= t * 0.75; rz += t * 0.25; }
    const cyc = d.mode === 'pump' || d.mode === 'bolt' ? clamp(1 - a.cycleT / (60 / d.rpm), 0, 1) : 1;
    let pull = 0;
    if (cyc < 1) {
      pull = smooth(0.32, 0.48, cyc) * (1 - smooth(0.52, 0.72, cyc));
      const tl = smooth(0.22, 0.4, cyc) * (1 - smooth(0.7, 0.95, cyc));
      if (d.mode === 'bolt') { rz -= tl * 0.22; rx += tl * 0.05; py -= tl * 0.02; } else { rx += tl * 0.07; rz += tl * 0.05; pz += pull * 0.018; }
    }

    // reload timeline
    const RL = d.reload, rt = a.reloadT > 0 ? 1 - a.reloadT / RL : -1;
    let magOff = 0, magHide = false, lhMag = 0, lhDown = 0, bolt = 0;
    if (a.reloadT > 0) {
      if (d.shell) {
        const t = clamp(1 - a.reloadT / RL, 0, 1);
        this.shT = damp(this.shT || 0, 1, 12, dt);
        lhMag = 1; lhDown = Math.sin(t * Math.PI * 2 + 0.6) * 0.5 + 0.5;
      } else {
        const e = smooth(0, 0.13, rt) * (1 - smooth(0.88, 1, rt));
        rx += e * (pis ? 0.4 : 0.2) + Math.sin(rt * 20) * 0.008 * e; rz += e * (pis ? 0.25 : 0.42); py += e * (pis ? 0.045 : 0.075); px -= e * 0.05; ry += e * 0.12;
        lhMag = smooth(0.08, 0.2, rt) * (1 - smooth(0.68, 0.8, rt));
        const out = smooth(0.2, 0.33, rt), back = smooth(0.46, 0.6, rt);
        magOff = out - back; lhDown = magOff;
        magHide = rt > 0.33 && rt < 0.45;
        rx += (smooth(0.585, 0.605, rt) - smooth(0.605, 0.68, rt)) * 0.07;
        bolt = smooth(0.76, 0.82, rt) - smooth(0.84, 0.88, rt);
      }
    }
    this.shT = d.shell && a.reloadT > 0 ? this.shT : damp(this.shT || 0, 0, 12, dt);
    rz += this.shT * 0.5; rx += this.shT * 0.24; py += this.shT * 0.02;

    pz += this.kz * (1 - ads * 0.45); rx += this.kr * (1 - ads * 0.82); py += this.kr * 0.05 * (1 - ads);
    if (a.meleeT > 0) { const q = Math.sin(clamp((0.62 - a.meleeT) / 0.5, 0, 1) * Math.PI); py -= q * 0.13; rx -= q * 0.35; px += q * 0.05; }
    let hide = 0;
    if (a.throwing || a.stimT > 0) hide = 1;
    this.hide = damp(this.hide || 0, hide, 16, dt);
    rz -= this.hide * 0.35; px += this.hide * 0.05; py -= this.hide * 0.06;

    this.holder.position.set(0, 0, 0); this.holder.rotation.set(0, 0, 0);
    g.group.position.set(px, py, pz);
    g.group.rotation.set(rx, ry, rz, 'YXZ');
    g.group.updateMatrix();

    // moving parts
    g.mag.position.set(0, -magOff * 0.2, magOff * 0.03);
    g.mag.visible = !magHide;
    if (g.revolver) g.mag.position.set(-magOff * 0.035, 0, 0);
    const auto = G.time - a.shotT < 0.04 ? 1 : 0;
    g.bolt.position.z = g.pump ? pull * 0.085 : d.mode === 'bolt' ? pull * 0.07 : g.pistol && !g.revolver ? Math.max(auto * 0.03, bolt * 0.03, w.mag === 0 && a.reloadT <= 0 ? 0.03 : 0) : g.revolver ? 0 : Math.max(auto * 0.03, bolt * 0.045);
    if (g.reticle) g.reticle.visible = a.adsT > 0.35;

    // ---- arms
    const m = g.group.matrix, twist = [rx, ry, rz];
    const rh = V(...g.grip);
    if (d.mode === 'bolt' && cyc < 1) rh.lerp(V(0.05, 0.05, 0.08 + pull * 0.07), smooth(0.2, 0.32, cyc) * (1 - smooth(0.72, 0.88, cyc)));
    rh.applyMatrix4(m);
    this.R.pose(rh, V(0.27, -0.44, 0.06), [twist[0] + 0.28, twist[1] + 0.1, twist[2] - 0.06]);
    const lh = V(...g.fore);
    if (g.pump) lh.z += pull * 0.085;
    lh.applyMatrix4(m);
    let lt = pis ? [twist[0] + 0.25, twist[1] - 0.35, twist[2] + 0.15] : g.scope || !this.vert(d.id) ? [twist[0] + 0.1, twist[1] - 0.2, twist[2] + 1.25] : [twist[0] + 0.15, twist[1] - 0.12, twist[2] + 0.1];
    if (lhMag > 0) {
      const mp = V(...g.magPos);
      mp.y -= lhDown * 0.2 + 0.035; mp.z += lhDown * 0.05;
      lh.lerp(mp.applyMatrix4(m), lhMag);
      lt = lt.map((q, i) => lerp(q, [twist[0] + 0.1, twist[1] - 0.3, twist[2] + 0.5][i], lhMag));
    }

    // left hand does throws, stims and the knife
    for (const k in this.gear) this.gear[k].visible = false;
    if (this.hide > 0.02 || a.meleeT > 0.15) {
      let tp = V(-0.13, -0.09, -0.36), rot = [0.3, -0.5, 0.5], item = null;
      if (a.stimT > 0) { const t = 1 - a.stimT / 0.8; tp = V(-0.06 + smooth(0.2, 0.4, t) * 0.1, -0.12, -0.3 + smooth(0.2, 0.4, t) * 0.06); item = 'stim'; }
      else if (a.throwing) {
        const r = a.throwing.rel;
        if (r < 0) { const q = smooth(0, 0.2, a.throwing.t); tp = V(lerp(-0.1, -0.2, q), lerp(-0.26, -0.1, q), -0.46); rot = [0.7, -0.4, 0.3]; }
        else { const q = smooth(0, 0.14, r), e = smooth(0.18, 0.34, r); tp = V(lerp(-0.2, 0.02, q), lerp(-0.1, 0.0, q) - e * 0.3, lerp(-0.46, -0.64, q)); rot = [lerp(0.7, -0.5, q), -0.2, 0.2]; }
        item = r < 0.09 ? a.throwing.type : null;
      }
      let kk = this.hide;
      if (a.meleeT > 0) {
        const t = clamp((0.62 - a.meleeT) / 0.46, 0, 1), q = Math.sin(t * Math.PI);
        tp = V(lerp(-0.32, 0.1, smooth(0.1, 0.7, t)), -0.05 - 0.04 * t, -0.34 - q * 0.24); rot = [-0.25, -0.9 + t * 1.2, 0.5]; item = 'knife'; kk = smooth(0, 0.14, t) * (1 - smooth(0.8, 1, t));
      }
      lh.lerp(tp, kk);
      lt = lt.map((q, i) => lerp(q, rot[i], kk));
      if (item) {
        const it = (this.gear[item] ||= this.holder.add(makeGear(item)) && this.holder.children.at(-1));
        it.visible = true;
        it.position.copy(lh).add(V(0.004, 0.02, -0.028).applyEuler(new THREE.Euler(...lt)));
        it.rotation.set(lt[0] + (item === 'knife' ? 0.35 : 0), lt[1] + (a.meleeT > 0 ? 0.9 : 0), lt[2]);
      }
    }
    this.Lf.pose(lh, V(-0.2, -0.44, 0.02), lt);

    this.slideLeg(a, dt);

    // ---- lighting: dim the gun when the player stands in shadow
    const lit = G.world.ray(cam.position.x, cam.position.y, cam.position.z, this.sunDir.x, this.sunDir.y, this.sunDir.z, 60, 'see') ? 0.12 : 1;
    this.shade = damp(this.shade, lit, 9, dt);
    this.key.intensity = this.keyPower * this.shade;
    this.key.position.copy(this.sunDir).applyQuaternion(cam.quaternion.clone().invert());
    this.hemi.position.set(0, 1, 0).applyQuaternion(cam.quaternion.clone().invert());

    this.flT -= dt;
    this.flash.visible = this.flT > 0 && !this.scoped;
    g.group.updateMatrixWorld(true);
    if (this.flash.visible) this.flash.position.set(...g.muzzle).applyMatrix4(g.group.matrixWorld);
    this.flash.scale.multiplyScalar(this.flash.visible ? 1 - ads * 0.03 : 1);
    this.flashL.position.copy(this.flash.position); this.flashL.position.z += 0.1; this.flashL.position.y += 0.06;
    this.flashL.intensity = this.flT > 0 ? 1.3 : 0;
  }

  // Your own leg stretched out in front while sliding
  slideLeg(a, dt) {
    this.lg = damp(this.lg || 0, a.slideT > 0 ? 1 : 0, 14, dt);
    if (this.lg < 0.02) { if (this.leg) this.leg.visible = false; return; }
    if (!this.leg) {
      this.leg = new THREE.Group();
      const limb = (r0, r1, p, q) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, p.distanceTo(q), 18), this.mats.sleeve);
        m.position.copy(p).add(q).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(UP, V().subVectors(q, p).normalize());
        this.leg.add(m);
      };
      const boot = (x, y, z, rx) => { const m = new THREE.Mesh(bootMesh(0), (this.mats.boot ||= sculptMaterial())); m.position.set(x, y, z); m.rotation.x = rx; this.leg.add(m); };
      limb(0.085, 0.066, V(0.13, -0.6, -0.15), V(0.16, -0.47, -0.62)); limb(0.066, 0.054, V(0.16, -0.47, -0.6), V(0.14, -0.5, -1.0)); boot(0.14, -0.5, -1.03, 1.15);
      limb(0.085, 0.066, V(-0.12, -0.62, -0.15), V(-0.17, -0.42, -0.52)); limb(0.066, 0.054, V(-0.17, -0.42, -0.5), V(-0.15, -0.72, -0.72));
      this.scene.add(this.leg);
    }
    this.leg.visible = true;
    // stays level with the ground and points along the slide, wherever you look
    this.leg.rotation.set(-a.pitch, Math.atan2(-a.vel.x, -a.vel.z) - a.yaw, 0, 'XYZ');
    this.leg.position.set(-0.17, 0.13 + (this.lg - 1) * 0.5, -0.05);
  }

  vert(id) { return id === 'kestrel' || id === 'hornet'; }

  setFov(hfov, zoom) {
    const v = Math.atan(Math.tan((hfov * DEG) / 2) / (16 / 9) / zoom) * 2;
    this.cam.fov = v / DEG;
    this.cam.updateProjectionMatrix();
  }
}
