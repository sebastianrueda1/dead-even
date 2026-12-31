// Procedural gun and gear models. Origin = top of the grip, barrel along -z, metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const std = (color, roughness, metalness, extra) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
export const MAT = {
  steel: std('#43474b', 0.36, 0.85),
  dark: std('#1c1e20', 0.5, 0.55),
  poly: std('#26282a', 0.74, 0.05),
  tan: std('#8b7658', 0.72, 0.05),
  green: std('#4b5340', 0.74, 0.05),
  wood: std('#6e3d1e', 0.5, 0.0),
  bright: std('#a9adb0', 0.25, 0.95),
  brass: std('#b98b3a', 0.3, 0.9),
  red: std('#a02a1c', 0.6, 0.1),
  mark: new THREE.MeshBasicMaterial({ color: '#e8ffe0' }),
  glass: new THREE.MeshStandardMaterial({ color: '#7fb4c4', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.13, depthWrite: false }),
  lens: std('#1b2c4a', 0.05, 0.9),
};
const dotMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0.5, 0.25), depthTest: false, transparent: true, toneMapped: false });

class Kit {
  constructor() { this.parts = { body: {}, mag: {}, bolt: {} }; this.info = {}; }
  put(geo, mat, to) { (this.parts[to][mat] ||= []).push(geo); return this; }
  box(w, h, d, x, y, z, mat = 'poly', o = {}) {
    const r = Math.min(w, h, d) * 0.22;
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, 0.006));
    if (o.rx) g.rotateX(o.rx);
    if (o.rz) g.rotateZ(o.rz);
    g.translate(x, y, z);
    return this.put(g, mat, o.to || 'body');
  }
  // cylinder along z; r2 = radius at the muzzle end
  cyl(r, l, x, y, z, mat = 'steel', o = {}) {
    const g = new THREE.CylinderGeometry(o.r2 ?? r, r, l, o.seg || 16);
    g.rotateX(-Math.PI / 2);
    if (o.rx) g.rotateX(o.rx);
    g.translate(x, y, z);
    return this.put(g, mat, o.to || 'body');
  }
  ring(r, tube, x, y, z, mat = 'dark') {
    const g = new THREE.TorusGeometry(r, tube, 8, 24);
    g.translate(x, y, z);
    return this.put(g, mat, 'body');
  }
  rail(z0, z1, y, mat = 'dark') {
    this.box(0.021, 0.008, z0 - z1, 0, y, (z0 + z1) / 2, mat);
    for (let z = z0 - 0.008; z > z1; z -= 0.014) this.box(0.023, 0.006, 0.007, 0, y + 0.006, z, mat);
    return this;
  }
  done() {
    const g = new THREE.Group();
    const out = { group: g, ...this.info };
    for (const p of ['body', 'mag', 'bolt']) {
      const sub = new THREE.Group();
      for (const [m, list] of Object.entries(this.parts[p])) {
        const mesh = new THREE.Mesh(mergeGeometries(list.map((q) => { const n = q.index ? q.toNonIndexed() : q; return n; })), MAT[m]);
        mesh.castShadow = m !== 'glass';
        mesh.receiveShadow = true;
        sub.add(mesh);
      }
      sub.name = p;
      g.add(sub);
      out[p] = sub;
    }
    return out;
  }
}

function addOptic(k, kind, y, z) {
  if (kind === 'dot') {
    k.box(0.026, 0.02, 0.06, 0, y + 0.011, z, 'dark').ring(0.021, 0.0032, 0, y + 0.042, z - 0.026).ring(0.021, 0.0032, 0, y + 0.042, z + 0.026);
    const t = new THREE.CylinderGeometry(0.0225, 0.0225, 0.052, 24, 1, true); // tube shell
    t.rotateX(Math.PI / 2); t.translate(0, y + 0.042, z);
    k.put(t, 'dark', 'body');
    const inner = new THREE.CylinderGeometry(0.0205, 0.0205, 0.052, 24, 1, true);
    inner.scale(-1, 1, 1); inner.rotateX(Math.PI / 2); inner.translate(0, y + 0.042, z);
    k.put(inner, 'poly', 'body');
    k.box(0.012, 0.012, 0.014, 0.027, y + 0.042, z, 'dark');
    k.info.sight = [0, y + 0.042, z]; k.info.dot = 0.00085;
  } else if (kind === 'holo') {
    k.box(0.036, 0.014, 0.075, 0, y + 0.008, z, 'dark');
    k.box(0.004, 0.046, 0.026, -0.021, y + 0.034, z - 0.012, 'dark').box(0.004, 0.046, 0.026, 0.021, y + 0.034, z - 0.012, 'dark');
    k.box(0.046, 0.004, 0.026, 0, y + 0.058, z - 0.012, 'dark');
    k.box(0.038, 0.04, 0.0015, 0, y + 0.036, z - 0.012, 'glass');
    k.info.sight = [0, y + 0.036, z - 0.012]; k.info.dot = 0.0011; k.info.halo = true;
  } else if (kind === 'scope') {
    k.cyl(0.0165, 0.2, 0, y + 0.045, z, 'dark', { seg: 24 });
    k.cyl(0.0165, 0.05, 0, y + 0.045, z - 0.12, 'dark', { r2: 0.027, seg: 24 }).cyl(0.027, 0.05, 0, y + 0.045, z - 0.168, 'dark', { seg: 24 });
    k.cyl(0.022, 0.06, 0, y + 0.045, z + 0.125, 'dark', { seg: 24 });
    k.cyl(0.024, 0.002, 0, y + 0.045, z - 0.194, 'lens', { seg: 24 }).cyl(0.019, 0.002, 0, y + 0.045, z + 0.156, 'lens', { seg: 24 });
    k.cyl(0.012, 0.022, 0, y + 0.07, z, 'dark', { rx: Math.PI / 2 }).box(0.024, 0.016, 0.02, 0.024, y + 0.045, z, 'dark');
    k.box(0.02, 0.03, 0.018, 0, y + 0.02, z - 0.06, 'dark').box(0.02, 0.03, 0.018, 0, y + 0.02, z + 0.06, 'dark');
    k.info.sight = [0, y + 0.045, z + 0.16];
  }
}

function irons(k, y, zr, zf, h = 0.034) {
  k.box(0.007, h, 0.01, -0.0105, y + h / 2, zr, 'dark').box(0.007, h, 0.01, 0.0105, y + h / 2, zr, 'dark').box(0.026, h * 0.55, 0.01, 0, y + h * 0.27, zr, 'dark');
  k.box(0.0035, h - 0.002, 0.006, 0, y + h / 2 - 0.001, zf, 'dark').box(0.02, 0.012, 0.014, 0, y + 0.006, zf, 'dark');
  k.box(0.0024, 0.0024, 0.001, 0, y + h - 0.004, zf + 0.0036, 'mark');
  k.info.sight = [0, y + h - 0.003, zr];
}

// Parametric long gun: receiver, handguard, barrel, stock, magazine, sight
function rifle(o) {
  const k = new Kit(), c = o.furniture || 'poly', rl = o.recv, hl = o.hand, zF = -rl + 0.08, zH = zF - hl;
  k.box(0.042, 0.056, rl, 0, 0.035, 0.08 - rl / 2, o.recvMat || 'dark');
  k.box(0.036, 0.034, rl * 0.98, 0, 0.078, 0.08 - rl / 2, 'dark');
  k.box(0.004, 0.018, 0.062, 0.0195, 0.076, -rl * 0.35, 'steel', { to: 'bolt' }).box(0.022, 0.008, 0.012, 0.032, 0.08, -rl * 0.35 + 0.03, 'steel', { to: 'bolt' });
  k.box(0.046, 0.05, hl, 0, 0.066, zF - hl / 2, c);
  for (let i = 0; i < Math.floor(hl / 0.034); i++)
    for (const sx of [-1, 1]) k.box(0.003, 0.013, 0.022, sx * 0.0232, 0.07, zF - 0.022 - i * 0.034, 'dark');
  k.cyl(0.0085, o.barrel, 0, 0.069, zH - o.barrel / 2, 'steel');
  k.cyl(0.0125, 0.052, 0, 0.069, zH - o.barrel - 0.02, 'dark', { seg: 12 });
  for (let i = 0; i < 3; i++) k.box(0.027, 0.005, 0.007, 0, 0.069, zH - o.barrel - 0.006 - i * 0.013, 'steel');
  if (o.gas) k.cyl(0.0085, hl * 0.95, 0, 0.1, zF - hl / 2, 'steel').box(0.02, 0.05, 0.024, 0, 0.083, zH - 0.02, 'dark');
  k.box(0.03, 0.095, 0.042, 0, -0.038, 0.034, o.gripMat || c, { rx: 0.32 });
  k.box(0.006, 0.004, 0.066, 0, -0.018, -0.026, 'dark').box(0.006, 0.026, 0.004, 0, -0.006, -0.058, 'dark');
  k.box(0.005, 0.024, 0.006, 0, -0.002, -0.018, 'steel', { rx: -0.25 });
  if (o.vert) k.box(0.026, 0.075, 0.03, 0, 0.006, zF - hl * 0.6, c, { rx: -0.12 });

  // magazine
  const mz = o.magZ ?? -0.095;
  if (o.magKind === 'curved')
    for (let i = 0; i < 6; i++) k.box(0.025, 0.044, 0.06, 0, -0.008 - i * 0.029, mz - i * i * 0.0021, o.magMat || 'dark', { rx: i * 0.09, to: 'mag' });
  else if (o.magKind === 'box')
    k.box(0.078, 0.105, 0.11, -0.012, -0.048, mz, o.magMat || 'green', { to: 'mag' }).box(0.084, 0.012, 0.116, -0.012, 0.002, mz, 'dark', { to: 'mag' });
  else
    k.box(o.magW || 0.024, o.magLen, o.magD || 0.056, 0, -o.magLen / 2 + 0.014, mz - 0.006, o.magMat || 'dark', { rx: 0.1, to: 'mag' })
      .box((o.magW || 0.024) + 0.006, 0.012, (o.magD || 0.056) + 0.008, 0, -o.magLen + 0.014, mz - 0.006 - o.magLen * 0.09, 'poly', { rx: 0.1, to: 'mag' });

  // stock
  const sm = o.stockMat || c;
  if (o.stock === 'wood') k.box(0.034, 0.055, 0.1, 0, 0.032, 0.125, sm, { rx: 0.12 }).box(0.034, 0.1, 0.13, 0, 0.008, 0.225, sm, { rx: 0.12 }).box(0.036, 0.112, 0.014, 0, 0.0, 0.296, 'dark', { rx: 0.05 });
  else if (o.stock === 'wire') {
    for (const sx of [-1, 1]) k.cyl(0.0045, 0.19, sx * 0.016, 0.052, 0.17, 'steel');
    k.box(0.044, 0.1, 0.014, 0, 0.022, 0.262, 'poly');
  } else k.cyl(0.015, 0.13, 0, 0.056, 0.135, 'dark').box(0.034, 0.062, 0.12, 0, 0.046, 0.205, sm).box(0.032, 0.05, 0.06, 0, 0.01, 0.238, sm, { rx: -0.5 }).box(0.036, 0.122, 0.018, 0, 0.022, 0.274, 'dark');

  if (o.bipod) for (const sx of [-1, 1]) k.cyl(0.005, 0.17, sx * 0.018, 0.03, zH + 0.1, 'steel');
  k.rail(0.07, o.railTo ?? zF - hl * 0.8, 0.098);
  if (o.optic === 'iron') irons(k, 0.104, o.rearZ ?? 0.02, zH + 0.02, 0.03);
  else addOptic(k, o.optic, 0.108, o.opticZ ?? -0.03);
  Object.assign(k.info, { vert: !!o.vert, muzzle: [0, 0.069, zH - o.barrel - 0.05], grip: [0, -0.035, 0.032], fore: [0, o.vert ? 0.0 : 0.035, o.foreZ ?? zF - hl * 0.55], magPos: [0, -0.07, mz], len: 0.3 - zH + o.barrel });
  return k.done();
}

const BUILD = {
  kestrel: () => rifle({ recv: 0.24, hand: 0.24, barrel: 0.1, optic: 'dot', magKind: 'straight', magLen: 0.15, vert: true }),
  marrow: () => rifle({ recv: 0.27, hand: 0.19, barrel: 0.17, optic: 'iron', magKind: 'curved', furniture: 'wood', gripMat: 'poly', stock: 'wood', gas: true, recvMat: 'steel', railTo: -0.05, rearZ: -0.1 }),
  hornet: () => rifle({ recv: 0.23, hand: 0.13, barrel: 0.05, optic: 'holo', magKind: 'straight', magLen: 0.19, magW: 0.02, magD: 0.034, stock: 'wire', vert: true, foreZ: -0.22 }),
  sable: () => rifle({ recv: 0.26, hand: 0.1, barrel: 0.04, optic: 'dot', magKind: 'straight', magLen: 0.21, magW: 0.022, magD: 0.036, furniture: 'tan', recvMat: 'tan', stock: 'wire' }),
  ranger: () => rifle({ recv: 0.27, hand: 0.29, barrel: 0.18, optic: 'dot', magKind: 'straight', magLen: 0.1, magD: 0.07, furniture: 'tan', recvMat: 'dark' }),
  anvil: () => rifle({ recv: 0.32, hand: 0.24, barrel: 0.2, optic: 'holo', magKind: 'box', furniture: 'green', gas: true, bipod: true, magZ: -0.1 }),
  triad: () => rifle({ recv: 0.25, hand: 0.27, barrel: 0.08, optic: 'dot', magKind: 'straight', magLen: 0.14, furniture: 'green', recvMat: 'green' }),
  breaker() {
    const k = new Kit();
    k.box(0.042, 0.064, 0.22, 0, 0.04, -0.03, 'steel').box(0.004, 0.02, 0.07, 0.0205, 0.05, -0.05, 'bright', { to: 'bolt' });
    k.cyl(0.0125, 0.46, 0, 0.064, -0.36, 'dark').cyl(0.012, 0.38, 0, 0.033, -0.32, 'steel').cyl(0.0145, 0.02, 0, 0.033, -0.515, 'dark');
    k.box(0.046, 0.046, 0.15, 0, 0.035, -0.29, 'poly', { to: 'bolt' });
    for (let i = 0; i < 6; i++) k.box(0.05, 0.03, 0.008, 0, 0.034, -0.235 - i * 0.022, 'dark', { to: 'bolt' });
    k.box(0.031, 0.092, 0.042, 0, -0.032, 0.04, 'poly', { rx: 0.42 }).box(0.034, 0.055, 0.11, 0, 0.03, 0.12, 'poly', { rx: 0.14 }).box(0.034, 0.1, 0.12, 0, 0.006, 0.215, 'poly', { rx: 0.12 }).box(0.036, 0.112, 0.018, 0, -0.002, 0.284, 'red');
    k.box(0.006, 0.004, 0.066, 0, -0.018, -0.026, 'dark').box(0.005, 0.022, 0.006, 0, -0.002, -0.018, 'steel');
    for (let i = 0; i < 4; i++) { const g = new THREE.CylinderGeometry(0.0095, 0.0095, 0.055, 12); g.translate(-0.031, 0.045, 0.03 - i * 0.022); k.put(g, 'red', 'body'); }
    irons(k, 0.074, -0.02, -0.57, 0.02);
    Object.assign(k.info, { muzzle: [0, 0.064, -0.6], grip: [0, -0.03, 0.036], fore: [0, 0.012, -0.29], magPos: [0, 0, -0.08], pump: true });
    return k.done();
  },
  longbow() {
    const k = new Kit();
    k.box(0.046, 0.05, 0.62, 0, 0.022, -0.17, 'green').cyl(0.018, 0.26, 0, 0.066, -0.03, 'steel', { seg: 20 });
    k.cyl(0.013, 0.56, 0, 0.066, -0.43, 'steel', { r2: 0.0095 }).box(0.034, 0.026, 0.07, 0, 0.066, -0.735, 'dark');
    k.box(0.038, 0.008, 0.012, 0, 0.066, -0.72, 'steel').box(0.038, 0.008, 0.012, 0, 0.066, -0.75, 'steel');
    k.cyl(0.007, 0.06, 0.03, 0.062, 0.06, 'bright', { rx: 0, to: 'bolt' }).cyl(0.012, 0.016, 0.043, 0.05, 0.075, 'dark', { to: 'bolt' }).cyl(0.011, 0.09, 0, 0.066, 0.1, 'bright', { to: 'bolt' });
    k.box(0.03, 0.095, 0.045, 0, -0.04, 0.045, 'green', { rx: 0.3 }).box(0.036, 0.05, 0.13, 0, 0.026, 0.19, 'green').box(0.036, 0.11, 0.1, 0, 0.012, 0.27, 'green').box(0.036, 0.024, 0.13, 0, 0.078, 0.245, 'poly').box(0.038, 0.122, 0.02, 0, 0.014, 0.328, 'dark');
    k.box(0.03, 0.07, 0.085, 0, -0.026, -0.1, 'dark', { to: 'mag' }).box(0.006, 0.004, 0.066, 0, -0.018, -0.016, 'dark').box(0.005, 0.022, 0.006, 0, -0.002, -0.008, 'steel');
    for (const sx of [-1, 1]) k.cyl(0.005, 0.2, sx * 0.02, -0.004, -0.36, 'steel');
    k.rail(0.07, -0.16, 0.084);
    addOptic(k, 'scope', 0.09, -0.03);
    Object.assign(k.info, { muzzle: [0, 0.066, -0.78], grip: [0, -0.035, 0.042], fore: [0, 0.0, -0.3], magPos: [0, -0.04, -0.1], scope: true });
    return k.done();
  },
  p9() {
    const k = new Kit();
    k.box(0.027, 0.034, 0.185, 0, 0.05, -0.06, 'steel', { to: 'bolt' });
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) k.box(0.002, 0.024, 0.0035, s * 0.0138, 0.05, 0.02 - i * 0.008, 'dark', { to: 'bolt' });
    k.box(0.004, 0.012, 0.034, 0.0122, 0.058, -0.05, 'dark', { to: 'bolt' });
    k.box(0.025, 0.02, 0.165, 0, 0.024, -0.055, 'poly').cyl(0.006, 0.01, 0, 0.052, -0.155, 'dark');
    k.box(0.027, 0.098, 0.046, 0, -0.026, 0.016, 'poly', { rx: 0.24 }).box(0.029, 0.066, 0.034, 0, -0.03, 0.018, 'dark', { rx: 0.24 });
    k.box(0.007, 0.004, 0.052, 0, -0.012, -0.038, 'poly').box(0.007, 0.03, 0.005, 0, 0.002, -0.065, 'poly').box(0.005, 0.02, 0.006, 0, 0.004, -0.026, 'steel');
    k.box(0.023, 0.012, 0.044, 0, -0.077, 0.004, 'dark', { rx: 0.24, to: 'mag' }).box(0.02, 0.08, 0.034, 0, -0.03, 0.016, 'steel', { rx: 0.24, to: 'mag' });
    irons(k, 0.066, 0.022, -0.142, 0.011);
    Object.assign(k.info, { muzzle: [0, 0.052, -0.17], grip: [0, -0.03, 0.016], fore: [-0.012, -0.045, 0.004], magPos: [0, -0.08, 0.01], pistol: true });
    return k.done();
  },
  judge() {
    const k = new Kit();
    k.box(0.024, 0.052, 0.1, 0, 0.034, -0.03, 'bright').box(0.02, 0.03, 0.17, 0, 0.046, -0.16, 'bright').box(0.014, 0.012, 0.17, 0, 0.066, -0.16, 'bright').cyl(0.009, 0.02, 0, 0.05, -0.248, 'dark');
    k.cyl(0.0215, 0.05, 0, 0.034, -0.036, 'steel', { seg: 18, to: 'mag' });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; k.cyl(0.0045, 0.052, Math.cos(a) * 0.0135, 0.034 + Math.sin(a) * 0.0135, -0.036, 'brass', { to: 'mag', seg: 8 }); }
    k.box(0.029, 0.1, 0.044, 0, -0.03, 0.03, 'wood', { rx: 0.4 }).box(0.006, 0.026, 0.014, 0, 0.064, 0.028, 'steel', { rx: -0.5, to: 'bolt' });
    k.box(0.007, 0.004, 0.052, 0, -0.012, -0.03, 'bright').box(0.007, 0.026, 0.005, 0, 0.0, -0.057, 'bright').box(0.005, 0.02, 0.006, 0, 0.004, -0.02, 'steel');
    irons(k, 0.066, 0.004, -0.236, 0.013);
    Object.assign(k.info, { muzzle: [0, 0.05, -0.26], grip: [0, -0.03, 0.028], fore: [-0.012, -0.045, 0.014], magPos: [0, 0.03, -0.036], pistol: true, revolver: true });
    return k.done();
  },
};

const protos = {};
export function makeGun(id) {
  const p = (protos[id] ||= BUILD[id]());
  const g = p.group.clone();
  const out = { ...p, group: g, body: g.getObjectByName('body'), mag: g.getObjectByName('mag'), bolt: g.getObjectByName('bolt') };
  if (p.dot) {
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(new THREE.CircleGeometry(p.dot, 16), dotMat));
    if (p.halo) grp.add(new THREE.Mesh(new THREE.RingGeometry(0.0068, 0.0076, 40), dotMat));
    grp.position.set(...p.sight);
    grp.renderOrder = 10;
    grp.children.forEach((c) => (c.renderOrder = 10));
    grp.visible = false;
    g.add(grp);
    out.reticle = grp;
  }
  return out;
}

export function makeGear(type) {
  const g = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, MAT[mat]); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  if (type === 'frag') {
    add(new THREE.SphereGeometry(0.032, 16, 12), 'green').scale.y = 1.15;
    add(new THREE.CylinderGeometry(0.012, 0.014, 0.022, 12), 'steel', 0, 0.044);
    add(new THREE.BoxGeometry(0.008, 0.052, 0.014), 'steel', 0.024, 0.028).rotation.z = -0.35;
  } else if (type === 'sticky') {
    add(new THREE.SphereGeometry(0.034, 14, 10), 'dark');
    add(new THREE.TorusGeometry(0.034, 0.006, 8, 20), 'red').rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 8), 'steel', 0, 0.04);
  } else if (type === 'knife') {
    add(new THREE.BoxGeometry(0.004, 0.022, 0.13), 'bright', 0, 0, -0.07);
    add(new THREE.BoxGeometry(0.012, 0.02, 0.09), 'dark', 0, 0, 0.04);
  } else {
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.085, 16), type === 'smoke' ? 'green' : 'steel');
    add(new THREE.CylinderGeometry(0.0226, 0.0226, 0.012, 16), type === 'smoke' ? 'bright' : 'tan', 0, 0.014);
    add(new THREE.CylinderGeometry(0.01, 0.013, 0.02, 12), 'dark', 0, 0.052);
    if (type === 'stim') add(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), 'bright', 0, -0.06);
  }
  return g;
}
