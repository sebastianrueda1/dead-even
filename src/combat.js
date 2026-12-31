// Weapon handling, hitscan bullets, melee, thrown gear and damage.
import { G, DEG, clamp, lerp, damp, rand, seeded, dirFrom, dist3 } from './g.js';
import { GEAR } from './weapons.js';
import { tell } from './cues.js';

export function spreadOf(a) {
  const d = a.wep.def;
  let hip = d.hip * (1 + clamp(a.speed() / 6, 0, 1) * 0.45);
  if (!a.grounded) hip *= 1.6;
  else if (a.slideT <= 0 && a.stance === 'crouch') hip *= 0.8;
  else if (a.slideT <= 0 && a.stance === 'prone') hip *= 0.7;
  const aim = d.aim * (a.grounded ? 1 : 4);
  const t = a.adsT * a.adsT;
  return lerp(hip + a.bloom * 2.2, aim + a.bloom * 0.12, t);
}

const damageAt = (d, dist) => lerp(d.dmg[0], d.dmg[1], clamp((dist - d.range[0]) / (d.range[1] - d.range[0]), 0, 1));

export function updateWeapon(a, dt, frozen) {
  const i = a.input, w = a.wep, d = w.def;
  a.cool -= dt; a.meleeT -= dt; a.semiBuf -= dt; a.cycleT -= dt;
  a.bloom = damp(a.bloom, 0, 7, dt);
  a.flash = Math.max(0, a.flash - dt);

  // recoil: feed the kick in smoothly, then hand back part of it
  const ks = 1 - Math.exp(-28 * dt), kp = a.kickP * ks, ky = a.kickY * ks;
  a.pitch += kp; a.yaw += ky; a.kickP -= kp; a.kickY -= ky;
  a.recover += kp * 0.55;
  if (G.time - a.shotT > 0.1 && a.recover > 0) {
    const r = a.recover * (1 - Math.exp(-9 * dt));
    a.pitch -= r; a.recover -= r;
  }
  a.pitch = clamp(a.pitch, -1.5, 1.5);

  if (a.stimT > 0) {
    a.stimT -= dt;
    a.health = Math.min(100, a.health + (40 * dt) / 0.8);
  }

  // weapon swap
  if (i.swap >= 0 && i.swap !== a.cur && a.swapTo !== i.swap && a.weapons[i.swap] && !a.throwing) {
    a.swapTo = i.swap; a.swapT = 0.42; a.reloadT = 0; a.burst = 0;
    G.audio?.of(a, 'swap');
  }
  if (a.swapT > 0) {
    a.swapT -= dt;
    if (a.swapTo >= 0 && a.swapT < 0.22) { a.cur = a.swapTo; a.swapTo = -1; a.adsT = 0; a.cool = 0; a.cycleT = 0; }
  }

  const busy = a.swapT > 0 || a.mantle || a.throwing || a.meleeT > 0 || a.stimT > 0;
  const canAds = i.ads && !busy && a.reloadT <= 0 && !a.diveT && a.sprintT < 0.5;
  a.adsT = clamp(a.adsT + (canAds ? dt / d.ads : -dt / (d.ads * 0.8)), 0, 1);

  // melee
  if (i.melee && a.meleeT <= 0 && !a.mantle && !a.throwing && a.swapT <= 0 && !frozen) {
    a.meleeT = 0.62; a.meleeHit = false; a.reloadT = 0; a.burst = 0;
    G.audio?.of(a, 'swing');
  }
  if (a.meleeT > 0 && a.meleeT < 0.48 && !a.meleeHit) { a.meleeHit = true; meleeStrike(a); }

  // gear
  if (!frozen && !busy) {
    if (i.lethal && a.lethal.count > 0) beginThrow(a, 'lethal');
    else if (i.tactical && a.tactical.count > 0) beginThrow(a, 'tactical');
  }
  if (a.throwing) updateThrow(a, dt);

  // reload
  const firing = i.fire && !frozen;
  if ((i.reload || (w.mag === 0 && a.cool <= 0)) && a.reloadT <= 0 && !busy && w.mag < d.mag && w.reserve > 0) {
    a.reloadT = d.reload + (d.shell ? 0.25 : 0); a.burst = 0;
    if (!d.shell) G.audio?.reload(a, d);
  }
  if (a.reloadT > 0) {
    if (d.shell && firing && w.mag > 0) a.reloadT = 0;
    else {
      a.reloadT -= dt;
      if (a.reloadT <= 0) {
        if (d.shell) {
          w.mag++; w.reserve--;
          G.audio?.of(a, 'shell');
          if (w.mag < d.mag && w.reserve > 0) a.reloadT = d.reload;
        } else {
          const n = Math.min(d.mag - w.mag, w.reserve);
          w.mag += n; w.reserve -= n;
        }
      }
    }
  }

  // trigger
  const tapped = firing && !a.latch;
  a.latch = firing;
  if (tapped) a.semiBuf = 0.14;
  const ready = !busy && a.reloadT <= 0 && a.sprintT < 0.15 && !frozen && !a.diveT;
  if (!ready) return;
  if (tapped && w.mag === 0) G.audio?.of(a, 'dry');
  if (w.mag <= 0) { a.burst = 0; return; }

  if (d.mode === 'auto') {
    let n = 0;
    while (firing && a.cool <= 0 && w.mag > 0 && n++ < 3) { shoot(a); a.cool = Math.max(a.cool, -dt) + 60 / d.rpm; }
  } else if (d.mode === 'burst') {
    if (a.burst <= 0 && a.semiBuf > 0 && a.cool <= 0) { a.burst = d.burst; a.semiBuf = 0; }
    if (a.burst > 0 && a.cool <= 0) { shoot(a); a.burst--; a.cool = a.burst > 0 ? 60 / d.rpm : d.burstGap; }
  } else if (a.semiBuf > 0 && a.cool <= 0) {
    a.semiBuf = 0;
    shoot(a);
    a.cool = 60 / d.rpm;
    if (d.mode === 'pump' || d.mode === 'bolt') {
      a.cycleT = a.cool;
      G.audio?.cycle(a, d);
    }
  }
}

function shoot(a) {
  const d = a.wep.def, spread = spreadOf(a) * DEG;
  a.wep.mag--;
  a.shotN++;
  a.stats.shots++;
  const o = [a.pos.x, a.eyeY, a.pos.z];
  const n = d.pellets || 1;
  let hitAny = false;
  const rnd = seeded((a.id + 1) * 7919 + a.shotN * 104729 + (G.match?.epoch || 0) * 31337);
  for (let k = 0; k < n; k++) {
    const r = spread * Math.sqrt(rnd()), t = rnd() * Math.PI * 2;
    const pitch = a.pitch + Math.sin(t) * r, yaw = a.yaw + (Math.cos(t) * r) / Math.max(0.3, Math.cos(a.pitch));
    if (trace(a, o, dirFrom(yaw, pitch), d, k)) hitAny = true;
  }
  if (hitAny) a.stats.hits++;
  a.shotT = G.time;
  a.noiseT = G.time;
  a.bloom = Math.min(a.bloom + d.bloom, 2);
  const steady = a.stance === 'prone' ? 0.65 : a.stance === 'crouch' ? 0.85 : 1;
  a.kickP += d.kick[0] * DEG * steady * (0.85 + rnd() * 0.3);
  a.kickY += d.kick[1] * DEG * steady * (Math.sin(a.shotN * 0.9) * 0.6 + rnd() * 1.4 - 0.7);
  G.fx?.muzzle(a, d);
  G.audio?.shot(a, d);
  if (a.isPlayer) G.view?.fired(d);
}

function trace(a, o, dir, d, idx) {
  let t0 = 0, power = 1, from = o, hitBody = false, end = null;
  const max = 120;
  for (let pass = 0; pass < 2; pass++) {
    const wall = G.world.ray(from[0], from[1], from[2], dir[0], dir[1], dir[2], max - t0, 'shoot');
    const limit = wall ? wall.t : max - t0;
    let best = null, who = null;
    for (const b of G.actors) {
      if (!b.alive || b.team === a.team) continue;
      const h = b.rayHit(from, dir, limit);
      if (h && (!best || h.t < best.t)) { best = h; who = b; }
    }
    if (best) {
      const dist = t0 + best.t;
      end = [from[0] + dir[0] * best.t, from[1] + dir[1] * best.t, from[2] + dir[2] * best.t];
      const mult = best.part === 'head' ? d.head : best.part === 'leg' ? d.leg || 0.9 : 1;
      damage(who, damageAt(d, dist) * mult * power, a, { head: best.part === 'head', weapon: d.id, dir });
      G.fx?.blood(end, dir);
      hitBody = true;
      break;
    }
    if (!wall) { end = [from[0] + dir[0] * limit, from[1] + dir[1] * limit, from[2] + dir[2] * limit]; break; }
    end = [wall.x, wall.y, wall.z];
    G.fx?.impact(wall, dir, idx);
    if (idx < 2) G.audio?.at('impact', { x: wall.x, y: wall.y, z: wall.z }, 0.5);
    if (!wall.box.pen || pass) break;
    // punch through thin wood
    const e = wall.exit + 0.02;
    t0 += e;
    power *= 0.55;
    from = [from[0] + dir[0] * e, from[1] + dir[1] * e, from[2] + dir[2] * e];
  }
  G.fx?.tracer(a, end, idx);
  return hitBody;
}

function meleeStrike(a) {
  let best = null, bd = 2.3;
  const f = dirFrom(a.yaw, 0);
  for (const b of G.actors) {
    if (!b.alive || b.team === a.team) continue;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, dist = dist3(a.pos, b.pos);
    if (dist < bd && (dx * f[0] + dz * f[2]) / (Math.hypot(dx, dz) || 1) > 0.6 &&
      G.world.los(a.pos.x, a.eyeY, a.pos.z, b.pos.x, b.eyeY - 0.2, b.pos.z)) { best = b; bd = dist; }
  }
  if (!best) return;
  const behind = dirFrom(best.yaw, 0);
  const back = behind[0] * f[0] + behind[2] * f[2] > 0.4;
  G.audio?.at('stab', best.pos);
  G.fx?.blood([best.pos.x, best.eyeY - 0.35, best.pos.z], f);
  damage(best, back ? 150 : 55, a, { weapon: 'melee', dir: f });
}

// ---------------------------------------------------------------- gear

function beginThrow(a, slot) {
  const g = a[slot];
  if (g.type === 'stim') {
    if (a.health >= 100) return;
    g.count--; a.stimT = 0.8; a.reloadT = 0;
    G.audio?.of(a, 'stim');
    return;
  }
  a.throwing = { slot, type: g.type, t: 0, rel: -1 };
  a.reloadT = 0; a.burst = 0;
  G.audio?.of(a, 'pin');
}

function updateThrow(a, dt) {
  const th = a.throwing;
  th.t += dt;
  const cooks = th.type === 'frag';
  if (th.rel < 0) {
    if (!a.input[th.slot] && th.t > 0.18) th.rel = 0;
    else if (cooks && th.t > GEAR.frag.fuse) {
      a[th.slot].count--;
      a.throwing = null;
      explode({ x: a.pos.x, y: a.eyeY - 0.3, z: a.pos.z }, a);
      return;
    }
  } else {
    th.rel += dt;
    if (th.rel > 0.09 && !th.done) {
      th.done = true;
      a[th.slot].count--;
      launch(a, th.type, cooks ? th.t : 0);
    }
    if (th.rel > 0.34) a.throwing = null;
  }
}

let projId = 0;
export function launch(a, type, cooked) {
  G.audio?.of(a, 'throw');
  if (G.online?.client) return; // the host spawns it
  const knife = type === 'knife', sp = knife ? 34 : 17;
  const d = dirFrom(a.yaw, a.pitch + (knife ? 0.012 : 0.12));
  const p = { x: a.pos.x + d[0] * 0.3, y: a.eyeY, z: a.pos.z + d[2] * 0.3 };
  const v = { x: d[0] * sp + a.vel.x * 0.4, y: d[1] * sp, z: d[2] * sp + a.vel.z * 0.4 };
  const pr = { id: (projId = (projId + 1) % 65536), type, p, v, owner: a, fuse: knife ? 6 : GEAR[type].fuse - (type === 'frag' ? cooked : 0), stuck: null, spin: rand(6), t: 0 };
  G.projectiles.push(pr);
  G.fx?.addProjectile(pr);
}

export function updateProjectiles(dt) {
  const list = G.projectiles;
  for (let i = list.length - 1; i >= 0; i--) {
    const q = list[i], { p, v } = q;
    q.t += dt; q.fuse -= dt;
    if (q.stuck?.alive) { p.x = q.stuck.pos.x + q.off[0]; p.y = q.stuck.pos.y + q.off[1]; p.z = q.stuck.pos.z + q.off[2]; }
    else if (!q.rest) flyProjectile(q, dt);
    if (q.fuse <= 0) {
      if (q.type === 'frag' || q.type === 'sticky') explode(p, q.owner, q.type);
      else if (q.type === 'flash') flashbang(p, q.owner);
      else if (q.type === 'smoke') smokeOut(p);
      G.fx?.removeProjectile(q);
      list.splice(i, 1);
    }
  }
  ageSmokes(dt);
}

export function ageSmokes(dt) {
  for (let i = G.world.smokes.length - 1; i >= 0; i--) {
    const s = G.world.smokes[i];
    s.age += dt;
    s.r = 3 * Math.min(1, s.age / 0.9) * (s.age > 8 ? Math.max(0, 1 - (s.age - 8) / 1.5) : 1);
    if (s.age > 9.5) G.world.smokes.splice(i, 1);
  }
}

function flyProjectile(q, dt) {
  const { p, v } = q;
  v.y -= (q.type === 'knife' ? 7 : 15) * dt;
  const sp = Math.hypot(v.x, v.y, v.z), step = sp * dt;
  if (step < 1e-5) return;
  const d = [v.x / sp, v.y / sp, v.z / sp], o = [p.x, p.y, p.z];
  if (q.type === 'knife' || q.type === 'sticky') {
    for (const b of G.actors) {
      if (!b.alive || b.team === q.owner.team) continue;
      const h = b.rayHit(o, d, step + 0.1);
      if (!h) continue;
      if (q.type === 'knife') {
        G.audio?.at('stab', b.pos);
        G.fx?.blood([p.x, p.y, p.z], d);
        damage(b, 200, q.owner, { weapon: 'knife', dir: d, head: h.part === 'head' });
        q.fuse = 0;
      } else {
        q.stuck = b;
        q.off = [p.x - b.pos.x, p.y - b.pos.y, p.z - b.pos.z];
        G.audio?.at('stick', b.pos);
        tell(q.owner, 'stuck');
      }
      return;
    }
  }
  const h = G.world.ray(p.x, p.y, p.z, d[0], d[1], d[2], step + 0.05, 'solid');
  if (!h) { p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt; return; }
  p.x = h.x + h.nx * 0.05; p.y = h.y + h.ny * 0.05; p.z = h.z + h.nz * 0.05;
  if (q.type === 'knife' || q.type === 'sticky') {
    q.rest = true;
    if (q.type === 'knife') q.fuse = Math.min(q.fuse, 3);
    G.audio?.at('stick', p);
    return;
  }
  const vn = v.x * h.nx + v.y * h.ny + v.z * h.nz;
  v.x = (v.x - 2 * vn * h.nx) * (h.nx ? 0.45 : 0.68);
  v.y = (v.y - 2 * vn * h.ny) * (h.ny ? 0.36 : 0.68);
  v.z = (v.z - 2 * vn * h.nz) * (h.nz ? 0.45 : 0.68);
  if (sp > 1.5) G.audio?.at('bounce', p, clamp(sp / 14, 0.15, 0.8));
  else if (h.ny > 0) q.rest = true;
}

function explode(p, owner, type = 'frag') {
  if (G.online?.client) return;
  const acting = G.acting;
  G.acting = null; // everyone needs to see this, including whoever caused it
  G.fx?.explosion(p);
  G.audio?.explosion(p);
  const R = 5.8;
  for (const b of G.actors) {
    if (!b.alive || (b.team === owner.team && b !== owner)) continue;
    const c = { x: b.pos.x, y: b.pos.y + b.height * 0.55, z: b.pos.z };
    const d = dist3(p, c);
    if (d > R) continue;
    const open = !G.world.ray(p.x, p.y + 0.12, p.z, (c.x - p.x) / d, (c.y - p.y - 0.12) / d, (c.z - p.z) / d, d, 'shoot') ||
      !G.world.ray(p.x, p.y + 0.12, p.z, (c.x - p.x) / d, (b.eyeY - p.y - 0.12) / d, (c.z - p.z) / d, d, 'shoot');
    if (!open) continue;
    damage(b, lerp(135, 25, clamp((d - 1) / (R - 1), 0, 1)), owner, { weapon: type, dir: [(c.x - p.x) / d, 0.6, (c.z - p.z) / d], blast: true });
  }
  G.acting = acting;
}

function flashbang(p, owner) {
  G.fx?.flashPop(p);
  G.audio?.flashPop(p);
  for (const b of G.actors) {
    if (!b.alive || (b.team === owner.team && b !== owner)) continue;
    const d = Math.hypot(p.x - b.pos.x, p.y - b.eyeY, p.z - b.pos.z);
    if (d > 20 || !G.world.los(b.pos.x, b.eyeY, b.pos.z, p.x, p.y + 0.1, p.z)) continue;
    const f = dirFrom(b.yaw, b.pitch);
    const facing = ((p.x - b.pos.x) * f[0] + (p.y - b.eyeY) * f[1] + (p.z - b.pos.z) * f[2]) / (d || 1);
    const s = (facing > 0.2 ? 1 : facing > -0.4 ? 0.45 : 0.2) * clamp(1.25 - d / 20, 0.2, 1);
    b.flash = Math.max(b.flash, 3.2 * s);
    tell(b, 'ring', s);
    if (b !== owner && s > 0.4) tell(owner, 'blind');
  }
}

export const addSmoke = (p) => G.world.smokes.push({ x: p.x, y: p.y + 1.1, z: p.z, r: 0.1, age: 0 });
function smokeOut(p) {
  addSmoke(p);
  G.fx?.smokeCloud(p);
  G.audio?.at('hiss', p);
}

// ---------------------------------------------------------------- damage

export function damage(b, amount, by, info) {
  if (!b.alive || !G.match?.damageOn || G.online?.client) return;
  const acting = G.acting;
  G.acting = null;
  amount = Math.min(b.health, Math.max(1, Math.round(amount)));
  b.health -= amount;
  b.hurtT = G.time;
  if (by && by !== b) by.stats.damage += amount;
  const dead = b.health <= 0;
  if (by && by !== b) tell(by, 'hit', !!info.head, dead);
  tell(b, 'hurt', by, amount);
  b.brain?.hurt(by);
  if (!dead) { G.acting = acting; return; }
  b.health = 0;
  b.alive = false;
  b.deathT = G.time;
  b.throwing = null;
  b.stats.deaths++;
  if (by && by !== b) by.stats.kills++;
  G.fx?.die(b, info.dir, info.blast ? 7 : info.weapon === 'breaker' || info.weapon === 'longbow' ? 5.5 : 3);
  G.audio?.at('fall', b.pos);
  G.match.killed(b, by, info);
  G.acting = acting;
}
