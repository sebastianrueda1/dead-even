// Particles, tracers, bullet holes, shell casings, explosions, thrown gear and the overtime flag.
import * as THREE from 'three';
import { G, clamp, rand, lerp, myTeam } from './g.js';
import { makeGear, MAT } from './guns.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tmp = V(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), ONE = V(1, 1, 1), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const DUST = { snow: [0.9, 0.93, 0.97], stone: [0.42, 0.42, 0.36], dirt: [0.34, 0.27, 0.19], subway: [0.75, 0.74, 0.7], granite: [0.5, 0.5, 0.49], brick: [0.5, 0.33, 0.26], crate: [0.55, 0.42, 0.28], wood: [0.55, 0.42, 0.28], corr: [0.4, 0.4, 0.4], metal: [0.4, 0.4, 0.4], hazard: [0.4, 0.4, 0.4], asphalt: [0.25, 0.25, 0.26], sandbag: [0.62, 0.54, 0.38], plaster: [0.8, 0.72, 0.62], tile: [0.62, 0.52, 0.42], concrete: [0.6, 0.59, 0.56] };

class Particles {
  constructor(scene, n, additive) {
    this.n = n; this.i = 0; this.p = new Array(n).fill(null);
    const g = (this.g = new THREE.BufferGeometry());
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.siz = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('siz', new THREE.BufferAttribute(this.siz, 2));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { k: { value: 500 }, hard: { value: additive ? 1 : 0 } },
      vertexShader: 'attribute vec4 tint; attribute vec2 siz; varying vec4 c; varying float r; uniform float k; void main(){ c=tint; r=siz.y; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=min(siz.x*k/max(-m.z,.05),900.); if(tint.a<=0.) gl_Position=vec4(2.,2.,2.,1.); }',
      fragmentShader: `varying vec4 c; varying float r; uniform float hard;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){ vec2 p=gl_PointCoord-.5; float d=length(p)*2.; if(d>1.) discard; float a;
          if(hard>.5) a=pow(1.-d,1.6);
          else { float cs=cos(r),sn=sin(r); vec2 q=mat2(cs,-sn,sn,cs)*p; float f=n(q*4.+r*7.)*.6+n(q*9.+r*3.)*.4; a=smoothstep(1.,.25,d+f*.55-.15)*(.55+f*.6); }
          gl_FragColor=vec4(c.rgb,c.a*a); }`,
    });
    this.o = new THREE.Points(g, this.mat);
    this.o.frustumCulled = false;
    this.o.renderOrder = additive ? 6 : 5;
    scene.add(this.o);
  }
  add(o) { // {p:[x,y,z], v:[..], life, s0, s1, c:[r,g,b], a, g, drag, spin, floor}
    o.t = 0; o.r = rand(6.28);
    this.p[this.i] = o;
    this.i = (this.i + 1) % this.n;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      const o = this.p[i];
      if (!o) { this.col[i * 4 + 3] = 0; continue; }
      o.t += dt;
      if (o.t >= o.life) { this.p[i] = null; this.col[i * 4 + 3] = 0; continue; }
      const k = o.t / o.life, dr = Math.exp(-(o.drag || 0) * dt);
      o.v[1] -= (o.g || 0) * dt;
      for (let a = 0; a < 3; a++) { o.v[a] *= dr; o.p[a] += o.v[a] * dt; }
      if (o.floor !== undefined && o.p[1] < o.floor) { o.p[1] = o.floor; o.v[1] *= -0.35; o.v[0] *= 0.6; o.v[2] *= 0.6; }
      this.pos.set(o.p, i * 3);
      this.col[i * 4] = o.c[0]; this.col[i * 4 + 1] = o.c[1]; this.col[i * 4 + 2] = o.c[2];
      this.col[i * 4 + 3] = o.a * Math.min(1, k * (o.in || 20)) * (1 - k ** (o.hold || 1.5));
      this.siz[i * 2] = lerp(o.s0, o.s1, 1 - (1 - k) ** 2);
      this.siz[i * 2 + 1] = o.r + (o.spin || 0) * o.t;
    }
    for (const k of ['position', 'tint', 'siz']) this.g.attributes[k].needsUpdate = true;
  }
  clear() { this.p.fill(null); }
}

function holeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(5,5,5,1)'); g.addColorStop(0.2, 'rgba(12,11,10,.95)'); g.addColorStop(0.32, 'rgba(60,56,50,.6)'); g.addColorStop(0.6, 'rgba(40,38,35,.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = 'rgba(15,14,13,.55)';
  for (let i = 0; i < 7; i++) { const a = rand(6.28), r = rand(12, 24); x.lineWidth = rand(0.5, 1.6); x.beginPath(); x.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6); x.lineTo(32 + Math.cos(a + 0.2) * r, 32 + Math.sin(a + 0.2) * r); x.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new Particles(scene, 700, false);
    this.fire = new Particles(scene, 900, true);

    const tg = new THREE.BoxGeometry(0.018, 0.018, 1);
    this.tracers = Array.from({ length: 48 }, () => {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.2, 1.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.frustumCulled = false;
      scene.add(m);
      return { m, t: 9 };
    });
    this.ti = 0;

    const hg = new THREE.PlaneGeometry(1, 1);
    this.holes = new THREE.InstancedMesh(hg, new THREE.MeshStandardMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 1 }), 260);
    this.holes.frustumCulled = false;
    scene.add(this.holes);

    const cg = new THREE.CylinderGeometry(0.0055, 0.0055, 0.026, 8);
    this.shells = new THREE.InstancedMesh(cg, MAT.brass, 90);
    this.shells.frustumCulled = false;
    this.shells.castShadow = false;
    scene.add(this.shells);
    this.sh = []; this.si = 0;

    // fixed pool of lights so shaders never recompile mid-fight
    this.lights = Array.from({ length: 3 }, () => { const l = new THREE.PointLight('#ffb765', 0, 12, 1.8); scene.add(l); return { l, k: 0, d: 20 }; });
    this.li = 0;

    this.flagG = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 2.5, 10), MAT.steel);
    pole.position.y = 1.25; pole.castShadow = true;
    this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.58, 14, 6), new THREE.MeshStandardMaterial({ color: '#e9e4d6', side: THREE.DoubleSide, roughness: 0.9 }));
    this.cloth.position.set(0.49, 2.14, 0); this.cloth.castShadow = true;
    this.clothBase = this.cloth.geometry.attributes.position.array.slice();
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.7, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e9e4d6', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    this.fill = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e9e4d6', transparent: true, opacity: 0.14, depthWrite: false }));
    this.ring.position.y = 0.03; this.fill.position.y = 0.025;
    this.flagG.add(pole, this.cloth, this.ring, this.fill);
    this.flagG.visible = false;
    scene.add(this.flagG);
    this.proj = new Map();
    this.clearRound();
  }

  light(x, y, z, power, decay, color = '#ffb765') {
    const o = this.lights[this.li];
    this.li = (this.li + 1) % this.lights.length;
    o.l.position.set(x, y, z); o.l.color.set(color); o.k = power; o.d = decay;
  }

  clearRound() {
    this.smoke.clear(); this.fire.clear();
    for (let i = 0; i < 260; i++) this.holes.setMatrixAt(i, ZERO);
    for (let i = 0; i < 90; i++) this.shells.setMatrixAt(i, ZERO);
    this.holes.instanceMatrix.needsUpdate = this.shells.instanceMatrix.needsUpdate = true;
    this.hi = 0; this.sh.length = 0; this.si = 0;
    for (const t of this.tracers) { t.t = 9; t.m.visible = false; }
    this.hideFlag();
  }

  muzzlePos(a, out) {
    if (a.isPlayer && G.view?.firstPerson) return G.view.muzzleWorld(out);
    if (a.rig && !a.rig.rag) { a.rig.root.updateMatrixWorld(true); return a.rig.muzzleWorld(out); }
    return out.set(a.pos.x, a.eyeY, a.pos.z);
  }

  muzzle(a, d) {
    const p = this.muzzlePos(a, V()), mine = a.isPlayer && G.view?.firstPerson, k = d.pellets ? 1.6 : d.pistol ? 0.8 : 1;
    const f = tmp.set(-Math.sin(a.yaw) * Math.cos(a.pitch), Math.sin(a.pitch), -Math.cos(a.yaw) * Math.cos(a.pitch)).clone();
    this.light(p.x + f.x * 0.2, p.y + f.y * 0.2, p.z + f.z * 0.2, 14 * k, 26);
    if (!mine) {
      this.fire.add({ p: [p.x, p.y, p.z], v: [f.x, f.y, f.z], life: 0.055, s0: 0.35 * k, s1: 0.5 * k, c: [5, 2.8, 1], a: 1, hold: 3 });
      for (let i = 0; i < 3; i++) this.fire.add({ p: [p.x + f.x * 0.09 * i, p.y + f.y * 0.09 * i, p.z + f.z * 0.09 * i], v: [f.x * 3, f.y * 3, f.z * 3], life: 0.05, s0: 0.2 * k, s1: 0.1, c: [6, 3.6, 1.6], a: 1 });
    }
    if (Math.random() < 0.5 || d.pellets) this.smoke.add({ p: [p.x, p.y, p.z], v: [f.x * 1.4 + rand(-0.2, 0.2), f.y + 0.35, f.z * 1.4 + rand(-0.2, 0.2)], life: rand(0.4, 0.8), s0: 0.06, s1: 0.4 * k, c: [0.62, 0.62, 0.62], a: mine ? 0.1 : 0.2, drag: 3 });
    // casing
    if (d.mode !== 'bolt' && d.mode !== 'pump' && d.id !== 'judge') {
      const rx = Math.cos(a.yaw), rz = -Math.sin(a.yaw), y = p.y;
      this.sh[this.si] = { p: V(lerp(a.pos.x, p.x, 0.45) + rx * 0.06, y, lerp(a.pos.z, p.z, 0.45) + rz * 0.06), v: V(rx * rand(1.4, 2.4) + a.vel.x, rand(1.3, 2.3), rz * rand(1.4, 2.4) + a.vel.z), r: new THREE.Euler(rand(6), rand(6), rand(6)), w: rand(10, 24), t: 0, ping: false };
      this.si = (this.si + 1) % 90;
    }
  }

  die(b, dir, force) { b.rig?.die(dir, force); }

  // Crack of a bullet passing close to this player's head
  nearMiss(a, end) {
    const p = G.player;
    if (!p?.alive || a.team === p.team) return;
    const dx = end[0] - a.pos.x, dy = end[1] - a.eyeY, dz = end[2] - a.pos.z, len = Math.hypot(dx, dy, dz) || 1;
    const vx = p.pos.x - a.pos.x, vy = p.eyeY - a.eyeY, vz = p.pos.z - a.pos.z, s = (vx * dx + vy * dy + vz * dz) / len;
    if (s > 2 && s < len - 0.5 && Math.hypot(vx - (dx / len) * s, vy - (dy / len) * s, vz - (dz / len) * s) < 1.3) G.audio?.whiz();
  }

  tracer(a, end, idx) {
    if (idx === 0) this.nearMiss(a, end);
    if (a.wep.def.pellets ? idx % 2 : false) return;
    const s = this.muzzlePos(a, V()), e = V(...end), len = s.distanceTo(e);
    if (len < 2.5) return;
    const o = this.tracers[this.ti];
    this.ti = (this.ti + 1) % this.tracers.length;
    o.s = s; o.d = e.sub(s).normalize(); o.len = len; o.t = 0; o.at = a.isPlayer ? 1.2 : 0;
    o.m.quaternion.setFromUnitVectors(tmp.set(0, 0, 1), o.d);
    o.m.material.opacity = a.isPlayer ? 0.35 : 0.75;
  }

  impact(h, dir, idx) {
    const c = DUST[h.box.mat] || DUST.concrete, metal = ['corr', 'metal', 'hazard'].includes(h.box.mat) || !h.box.mat;
    const n = [h.nx, h.ny, h.nz], P = [h.x + n[0] * 0.02, h.y + n[1] * 0.02, h.z + n[2] * 0.02];
    for (let i = 0; i < (idx > 2 ? 1 : 3); i++)
      this.smoke.add({ p: P.slice(), v: n.map((q) => q * rand(0.8, 2.2) + rand(-0.5, 0.5)), life: rand(0.4, 0.95), s0: 0.05, s1: rand(0.3, 0.6), c, a: 0.5, drag: 4, g: -0.2 });
    for (let i = 0; i < (metal ? 6 : 2); i++)
      this.fire.add({ p: P.slice(), v: n.map((q) => q * rand(1, 4.5) + rand(-2, 2)), life: rand(0.1, 0.34), s0: 0.035, s1: 0.01, c: [4, 2.2, 0.8], a: 1, g: 9 });
    if (!metal) for (let i = 0; i < 3; i++)
      this.smoke.add({ p: P.slice(), v: n.map((q) => q * rand(1, 3) + rand(-1.3, 1.3)), life: rand(0.35, 0.7), s0: 0.04, s1: 0.03, c: c.map((q) => q * 0.6), a: 1, g: 11, hold: 6 });
    if (!h.box.mat) return;
    Q.setFromUnitVectors(tmp.set(0, 0, 1), V(...n));
    Q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), rand(6.28)));
    const s = rand(0.09, 0.14);
    this.holes.setMatrixAt(this.hi, M.compose(V(h.x + n[0] * 0.006, h.y + n[1] * 0.006, h.z + n[2] * 0.006), Q, V(s, s, s)));
    this.holes.instanceMatrix.needsUpdate = true;
    this.hi = (this.hi + 1) % 260;
  }

  blood(p, dir) {
    for (let i = 0; i < 5; i++)
      this.smoke.add({ p: p.slice ? p.slice() : [...p], v: [dir[0] * rand(0.4, 2) + rand(-0.6, 0.6), rand(-0.2, 0.9), dir[2] * rand(0.4, 2) + rand(-0.6, 0.6)], life: rand(0.2, 0.45), s0: 0.06, s1: rand(0.2, 0.34), c: [0.34, 0.03, 0.02], a: 0.6, drag: 4, g: 2 });
  }

  explosion(p) {
    this.light(p.x, p.y + 0.5, p.z, 260, 7, '#ff9a4a');
    const P = () => [p.x + rand(-0.3, 0.3), p.y + rand(0.1, 0.5), p.z + rand(-0.3, 0.3)];
    this.fire.add({ p: [p.x, p.y + 0.4, p.z], v: [0, 0, 0], life: 0.12, s0: 3, s1: 5, c: [5, 3, 1.4], a: 1 });
    for (let i = 0; i < 18; i++) this.fire.add({ p: P(), v: [rand(-5, 5), rand(0.5, 5), rand(-5, 5)], life: rand(0.18, 0.42), s0: 0.7, s1: rand(1.2, 2), c: [3, 1.15, 0.28], a: 0.8, drag: 5 });
    for (let i = 0; i < 46; i++) this.fire.add({ p: P(), v: [rand(-13, 13), rand(1, 11), rand(-13, 13)], life: rand(0.3, 0.9), s0: 0.07, s1: 0.02, c: [6, 2.8, 0.8], a: 1, g: 13, drag: 1, floor: p.y + 0.02 });
    for (let i = 0; i < 30; i++) this.smoke.add({ p: P(), v: [rand(-4, 4), rand(0.4, 3.6), rand(-4, 4)], life: rand(1, 2.6), s0: 0.7, s1: rand(2, 3.6), c: Array(3).fill(rand(0.1, 0.26)), a: 0.6, drag: 3, g: -0.3, spin: rand(-0.4, 0.4) });
    for (let i = 0; i < 18; i++) this.smoke.add({ p: P(), v: [rand(-6, 6), rand(3, 9), rand(-6, 6)], life: rand(0.7, 1.4), s0: 0.09, s1: 0.06, c: [0.2, 0.18, 0.16], a: 1, g: 15, hold: 6, floor: p.y + 0.03 });
    G.view?.shakeFrom(p);
  }

  flashPop(p) {
    this.light(p.x, p.y + 0.5, p.z, 420, 9, '#ffffff');
    this.fire.add({ p: [p.x, p.y + 0.2, p.z], v: [0, 0, 0], life: 0.16, s0: 2, s1: 6, c: [7, 7, 7.5], a: 1 });
    for (let i = 0; i < 20; i++) this.fire.add({ p: [p.x, p.y + 0.1, p.z], v: [rand(-6, 6), rand(0, 6), rand(-6, 6)], life: rand(0.2, 0.5), s0: 0.06, s1: 0.02, c: [6, 6, 6], a: 1, g: 10 });
    this.smoke.add({ p: [p.x, p.y + 0.3, p.z], v: [0, 0.5, 0], life: 1.6, s0: 0.5, s1: 2, c: [0.8, 0.8, 0.8], a: 0.4 });
  }

  smokeCloud(p) {
    const lum = G.map.def.night ? 0.17 : 0.42;
    for (let i = 0; i < 74; i++) {
      const a = rand(6.28), r = Math.sqrt(rand(1)) * 2.7, y = rand(0.1, 2.9), l = lum * rand(0.85, 1.1);
      this.smoke.add({ p: [p.x, p.y + 0.3, p.z], v: [Math.cos(a) * r * 1.9, (y - 0.3) * 1.9, Math.sin(a) * r * 1.9], life: rand(8.4, 9.8), s0: 0.5, s1: rand(2.4, 3.4), c: [l, l, l * 1.02], a: 0.85, drag: 1.9, spin: rand(-0.16, 0.16), hold: 9 });
    }
  }

  addProjectile(q) {
    const g = makeGear(q.type);
    this.scene.add(g);
    this.proj.set(q, g);
  }
  removeProjectile(q) {
    const g = this.proj.get(q);
    if (g) this.scene.remove(g);
    this.proj.delete(q);
  }

  showFlag(f) { this.flagG.position.set(f.x, f.y, f.z); this.flagG.visible = true; }
  hideFlag() { this.flagG.visible = false; }

  update(dt, camera, height) {
    // dust kicked up by sliding soldiers
    this.dustT = (this.dustT || 0) + dt;
    if (this.dustT > 0.03) {
      this.dustT = 0;
      for (const a of G.actors) if (a.alive && a.slideT > 0 && a.grounded)
        this.smoke.add({ p: [a.pos.x + rand(-0.2, 0.2), a.pos.y + 0.06, a.pos.z + rand(-0.2, 0.2)], v: [a.vel.x * 0.25 + rand(-0.5, 0.5), rand(0.2, 0.7), a.vel.z * 0.25 + rand(-0.5, 0.5)], life: rand(0.4, 0.9), s0: 0.12, s1: rand(0.5, 0.9), c: G.map.def.dust || [0.5, 0.48, 0.44], a: 0.3, drag: 3, g: -0.1 });
    }
    const k = (height * camera.projectionMatrix.elements[5]) / 2;
    this.smoke.mat.uniforms.k.value = this.fire.mat.uniforms.k.value = k;
    this.smoke.update(dt); this.fire.update(dt);
    for (const o of this.lights) { o.k *= Math.exp(-o.d * dt); o.l.intensity = o.k < 0.05 ? 0 : o.k; }

    for (const o of this.tracers) {
      if (!o.s) continue;
      o.at += dt * 210;
      const vis = o.at < o.len;
      o.m.visible = vis;
      if (!vis) { o.s = null; continue; }
      const l = Math.min(5, o.len - o.at, o.at + 0.5);
      o.m.position.copy(o.s).addScaledVector(o.d, o.at + l / 2);
      const dist = o.m.position.distanceTo(camera.position);
      const th = clamp(dist * 0.11, 0.35, 2.2);
      o.m.scale.set(th, th, l);
    }

    let dirty = false;
    this.sh.forEach((s, i) => {
      if (!s || s.t > 2.5) return;
      dirty = true;
      s.t += dt; s.v.y -= 13 * dt;
      s.p.addScaledVector(s.v, dt);
      s.r.x += s.w * dt; s.r.z += s.w * 0.7 * dt;
      const g = s.g ?? (s.g = G.world.groundBelow(s.p.x, s.p.y, s.p.z));
      if (s.p.y < g + 0.008) {
        s.p.y = g + 0.008; s.v.y *= -0.35; s.v.x *= 0.5; s.v.z *= 0.5; s.w *= 0.4;
        if (!s.ping) { s.ping = true; if (Math.random() < 0.5) G.audio?.at('casing', s.p, 0.35); }
      }
      this.shells.setMatrixAt(i, M.compose(s.p, Q.setFromEuler(s.r), ONE));
    });
    if (dirty) this.shells.instanceMatrix.needsUpdate = true;

    for (const [q, g] of this.proj) {
      g.position.set(q.p.x, q.p.y, q.p.z);
      if (q.type === 'knife') {
        g.scale.setScalar(1.5);
        if (!q.rest) g.quaternion.setFromUnitVectors(tmp.set(0, 0, -1), V(q.v.x, q.v.y, q.v.z).normalize());
        if (!q.rest) g.rotateX(q.t * 18);
      } else if (!q.rest && !q.stuck) { g.rotation.x += dt * 9; g.rotation.z += dt * 5; }
      if (q.type === 'sticky' && (q.rest || q.stuck) && Math.sin(q.fuse * 40) > 0) this.fire.add({ p: [q.p.x, q.p.y + 0.05, q.p.z], v: [0, 0, 0], life: 0.04, s0: 0.22, s1: 0.22, c: [5, 0.7, 0.2], a: 1 });
    }

    if (this.flagG.visible) {
      const at = this.cloth.geometry.attributes.position, b = this.clothBase, t = G.time;
      for (let i = 0; i < at.count; i++) {
        const x = b[i * 3] + 0.475;
        at.array[i * 3 + 2] = Math.sin(x * 7 - t * 6) * 0.075 * x + Math.sin(x * 13 - t * 9 + b[i * 3 + 1] * 4) * 0.025 * x;
      }
      at.needsUpdate = true;
      const m = G.match, c = m.contested ? '#ffd23f' : m.capTeam < 0 ? '#e9e4d6' : m.capTeam === myTeam() ? '#6fd0ff' : '#ff6a4d';
      for (const o of [this.cloth, this.ring, this.fill]) o.material.color.set(c);
      this.fill.scale.setScalar(Math.max(0.001, m.capture / 3 || 1));
    }
  }
}
