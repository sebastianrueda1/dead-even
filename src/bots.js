// Bot brain: sees, remembers, picks a spot, aims like a person, and fills in the
// same `input` object the player uses.
import { G, DEG, clamp, damp, rand, pick, angDiff, dirFrom, dist3, dist2d } from './g.js';

// react: seconds before responding to a new sighting. err: settled aim error (deg).
// first: extra error on a fresh target. turn: aim stiffness. head: chance to go for the head.
export const SKILL = {
  recruit: { react: 0.75, err: 4.6, first: 9, settle: 1.2, turn: 6, head: 0.03, gear: 0.25, slide: 0.1, burst: 0.8 },
  regular: { react: 0.5, err: 3.3, first: 7, settle: 1.9, turn: 9, head: 0.1, gear: 0.5, slide: 0.3, burst: 1 },
  hardened: { react: 0.35, err: 2.2, first: 5, settle: 2.8, turn: 13, head: 0.2, gear: 0.75, slide: 0.55, burst: 1.2 },
  veteran: { react: 0.24, err: 1.4, first: 3.6, settle: 4, turn: 18, head: 0.35, gear: 0.9, slide: 0.8, burst: 1.5 },
};

const RANGE = { 'Pump shotgun': 4, 'Submachine gun': 8, 'Sniper rifle': 22, 'Marksman rifle': 18, Pistol: 9, Revolver: 11 };

export class Brain {
  constructor(actor, skill) {
    this.a = actor;
    this.s = SKILL[skill];
    this.reset();
  }

  reset() {
    this.mem = new Map(); // enemy -> { x,y,z, t, seen, vis }
    this.target = null;
    this.path = null;
    this.pi = 0;
    this.goal = null;
    this.goalKind = '';
    this.repath = 0;
    this.scan = rand(0.1);
    this.errX = this.errY = 0;
    this.jx = this.jy = this.jgx = this.jgy = this.jT = 0;
    this.strafe = pick([-1, 1]);
    this.strafeT = 0;
    this.burst = 0;
    this.pause = 0;
    this.stuck = 0;
    this.hold = 0;
    this.decide = 0;
    this.gearT = rand(2, 5);
    this.useHead = false;
    this.click = 0;
    this.lane = pick([-8, 0, 8]);
    this.style = Math.random(); // low = patient, high = aggressive
    this.lookYaw = this.a.yaw;
    this.crouchFight = false;
  }

  hurt(by) {
    if (!by || by.team === this.a.team) return;
    const m = this.note(by);
    m.x = by.pos.x + rand(-1, 1); m.y = by.pos.y; m.z = by.pos.z + rand(-1, 1); m.t = G.time;
    this.hold = 0;
  }

  note(e) {
    let m = this.mem.get(e);
    if (!m) this.mem.set(e, (m = { x: 0, y: 0, z: 0, t: -99, seen: 0, vis: false }));
    return m;
  }

  sense(dt) {
    const a = this.a;
    for (const e of G.actors) {
      if (e.team === a.team) continue;
      if (!e.alive) { this.mem.delete(e); continue; }
      const m = this.note(e), d = dist3(a.pos, e.pos);
      let vis = false;
      if (a.flash < 0.5) {
        const f = dirFrom(a.yaw, a.pitch);
        const facing = ((e.pos.x - a.pos.x) * f[0] + (e.eyeY - a.eyeY) * f[1] + (e.pos.z - a.pos.z) * f[2]) / (d || 1);
        if (facing > 0.42 || d < 2.5) {
          const h = e.jointWorld('head'), c = e.jointWorld('neck');
          m.head = G.world.los(a.pos.x, a.eyeY, a.pos.z, h[0], h[1], h[2]);
          m.chest = G.world.los(a.pos.x, a.eyeY, a.pos.z, c[0], c[1] - 0.2, c[2]);
          vis = m.head || m.chest;
        }
      }
      if (vis && !m.vis) {
        const fresh = G.time - m.t > 1.5;
        m.seen = fresh ? 0 : Math.min(m.seen, this.s.react * 0.6);
        if (this.target === e || !this.target) this.kickAim(fresh ? 1 : 0.5);
      }
      m.vis = vis;
      if (vis) {
        m.seen += dt * (d > 25 ? 0.7 : 1);
        m.x = e.pos.x; m.y = e.pos.y; m.z = e.pos.z; m.t = G.time;
      } else if (G.time - e.noiseT < 0.15 && d < (G.time - e.shotT < 0.15 ? 30 : 11)) {
        // heard, not seen: approximate position only
        const j = d * 0.12;
        m.x = e.pos.x + rand(-j, j); m.y = e.pos.y; m.z = e.pos.z + rand(-j, j); m.t = G.time - 0.3;
      }
    }
    // callouts from the teammate
    for (const f of G.actors)
      if (f !== a && f.team === a.team && f.alive && f.brain)
        for (const [e, fm] of f.brain.mem) {
          if (!e.alive) continue;
          const m = this.note(e);
          if (fm.t > m.t + 0.8) { m.x = fm.x; m.y = fm.y; m.z = fm.z; m.t = fm.t - 0.4; }
        }
  }

  kickAim(k) {
    const r = this.s.first * k * rand(0.6, 1.2), t = rand(6.28);
    this.errX = Math.cos(t) * r; this.errY = Math.sin(t) * r * 0.6;
    this.useHead = Math.random() < this.s.head;
  }

  think(dt, live) {
    const a = this.a, i = a.input;
    a.clearInput();
    if (!live) { this.aimAt(this.lookYaw, 0, dt, 5); return; }

    this.scan -= dt;
    if (this.scan <= 0) { this.sense(0.07 - this.scan); this.scan = 0.07; }

    // choose target
    let best = null, bs = 1e9;
    for (const [e, m] of this.mem) {
      if (!e.alive || !m.vis || m.seen < this.s.react) continue;
      const sc = dist3(a.pos, e.pos) + (e === this.target ? -4 : 0) + e.health * 0.04;
      if (sc < bs) { bs = sc; best = e; }
    }
    if (best !== this.target) { this.target = best; if (best) this.kickAim(0.6); }
    let recent = null;
    for (const [e, m] of this.mem) if (e.alive && (!recent || m.t > recent.t)) recent = m;
    const age = recent ? G.time - recent.t : 99;

    if (best) this.fight(best, dt);
    else this.roam(recent, age, dt);

    this.steer(dt);
    this.useGear(best, recent, age, dt);

    const w = a.wep;
    if (!best && w.mag < w.def.mag * 0.55 && w.reserve > 0 && age > 1.4) i.reload = true;
    if (!best && a.cur === 1 && a.weapons[0].mag + a.weapons[0].reserve > 0 && age > 1) i.swap = 0;
    if (a.cur === 0 && w.mag + w.reserve === 0) i.swap = 1;
    if (a.tactical.type === 'stim' && a.tactical.count && a.health < 65 && !best) i.tactical = true;
  }

  // ---------------------------------------------------------------- combat

  fight(e, dt) {
    const a = this.a, i = a.input, m = this.mem.get(e), w = a.wep, d = w.def;
    const dist = dist3(a.pos, e.pos), want = RANGE[d.cls] || 13;
    const reloading = a.reloadT > 0 || (w.mag === 0 && w.reserve > 0);

    // aim point
    const j = this.useHead && m.head ? e.jointWorld('head') : m.chest ? e.jointWorld('neck') : e.jointWorld('head');
    const ty = j[1] - (this.useHead && m.head ? 0 : m.chest ? 0.17 : 0.02);
    const dx = j[0] - a.pos.x, dy = ty - a.eyeY, dz = j[2] - a.pos.z;
    const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));

    // error shrinks as they track, grows with relative movement
    const lateral = Math.abs((e.vel.x - a.vel.x) * Math.cos(yaw) - (e.vel.z - a.vel.z) * Math.sin(yaw)) / Math.max(dist, 3);
    const k = Math.exp(-this.s.settle * dt);
    this.errX *= k; this.errY *= k;
    const noise = this.s.err * (1 + lateral * 2.2) * (a.flash > 0 ? 3 : 1);
    this.jT -= dt;
    if (this.jT <= 0) { this.jT = rand(0.14, 0.34); this.jgx = rand(-1, 1); this.jgy = rand(-0.7, 0.7); }
    this.jx = damp(this.jx, this.jgx * noise, 9, dt);
    this.jy = damp(this.jy, this.jgy * noise, 9, dt);
    const ey = (this.errX + this.jx) * DEG, ep = (this.errY + this.jy) * DEG;
    this.aimAt(yaw + ey, pitch + ep, dt, this.s.turn);

    // sights and trigger
    const scoped = d.mode === 'bolt';
    i.ads = (dist > (d.cls === 'Pump shotgun' ? 7 : 4.5) || scoped) && !reloading;
    const off = Math.hypot(angDiff(a.yaw, yaw), a.pitch - pitch);
    const okay = off < Math.atan2(scoped ? 0.2 : 0.42, dist) + 0.35 * DEG;
    this.pause -= dt; this.click -= dt;
    if (!reloading && okay && !a.throwing && (a.adsT > 0.85 || !i.ads)) {
      if (d.mode === 'auto') {
        if (this.pause <= 0) {
          i.fire = true;
          this.burst += dt;
          const len = (dist < 9 ? 1.2 : dist < 18 ? 0.45 : 0.25) * this.s.burst;
          if (this.burst > len) { this.burst = 0; this.pause = rand(0.1, 0.26) / this.s.burst; }
        }
      } else if (this.click <= 0 && !a.latch && dist < (d.pellets ? 13 : 99)) {
        i.fire = true;
        this.click = Math.max(60 / d.rpm, 0.1) + rand(0.03, 0.22) / this.s.burst;
      }
    }
    // dry primary up close: draw the sidearm
    if (a.cur === 0 && w.mag === 0 && dist < 14 && a.weapons[1].mag > 0 && a.reloadT <= 0) i.swap = 1;
    if (dist < 1.9 && Math.random() < dt * 3) i.melee = true;

    // footwork
    const hurtBad = a.health < 40 && e.health > a.health;
    if ((reloading || (hurtBad && this.style < 0.6)) && dist > 4) {
      if (this.goalKind !== 'cover' || !this.path) this.goTo(this.findCover(e), 'cover');
      this.face = true;
      return;
    }
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafeT = rand(0.35, 1.0);
      this.strafe = scoped ? pick([-1, 0, 0, 1]) : pick([-1, 1, -this.strafe]);
      this.crouchFight = Math.random() < 0.18 && dist > 8;
    }
    const ot = G.match.flagOn;
    if (ot && dist2d(a.pos, G.match.flag) > 1.4 && this.style > 0.35) { this.setGoal(G.match.flag, 'flag'); this.face = true; return; }
    this.path = null;
    this.goalKind = '';
    const near = dist < want * 0.6 ? -0.6 : dist > want * 1.35 ? 0.8 * (0.4 + this.style) : 0;
    let side = this.strafe;
    if (!this.safeStep(side, near)) { this.strafe *= -1; side = this.strafe; }
    if (this.safeStep(side, near)) { i.side = side; i.fwd = near; }
    if (this.crouchFight !== (a.stance === 'crouch') && a.stance !== 'prone') i.crouch = true;
  }

  // avoid strafing off ledges
  safeStep(side, fwd) {
    const a = this.a, c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    const x = a.pos.x + (side * c - fwd * s) * 0.7, z = a.pos.z + (-side * s - fwd * c) * 0.7;
    return G.world.groundBelow(x, a.pos.y + 0.6, z) > a.pos.y - 0.7 && G.world.free(x, a.pos.y + 0.45, z, 1);
  }

  findCover(e) {
    const a = this.a;
    let best = null, bs = 1e9;
    for (let n = 0; n < 45; n++) {
      const q = G.nav.random(), d = dist2d(a.pos, q);
      if (d > 11 || d < 0.8) continue;
      if (G.world.los(e.pos.x, e.eyeY, e.pos.z, q.x, q.y + 1.3, q.z)) continue;
      const toward = dist2d(e.pos, q) < dist2d(e.pos, a.pos) - 1 ? 5 : 0;
      if (d + toward + Math.abs(q.y - a.pos.y) * 2 < bs) { bs = d + toward; best = q; }
    }
    return best || G.nav.random();
  }

  // ---------------------------------------------------------------- moving around

  roam(recent, age, dt) {
    const a = this.a, i = a.input, M = G.match;
    this.face = false;
    this.burst = 0;
    if (a.stance !== 'stand' && this.goalKind !== 'hold') i.stand = true;

    if (M.flagOn) {
      const on = dist2d(a.pos, M.flag) < 1.3 && Math.abs(a.pos.y - M.flag.y) < 1;
      if (!on) this.setGoal(M.flag, 'flag');
      else { this.path = null; if (a.stance === 'stand' && this.style < 0.5) i.crouch = true; }
    } else if (a.reloadT > 0 && age < 2 && this.goalKind === 'cover') {
      // finish the reload behind cover
    } else {
      this.hold -= dt;
      this.decide -= dt;
      if (this.hold > 0) this.path = null;
      else if (!this.path || this.decide <= 0) this.choose(recent, age);
    }

    // where to look
    let yaw = null, pitch = 0;
    if (recent && age < 5) {
      const dx = recent.x - a.pos.x, dz = recent.z - a.pos.z, d = Math.hypot(dx, dz);
      yaw = Math.atan2(-dx, -dz);
      pitch = Math.atan2(recent.y + 1.35 - a.eyeY, Math.max(d, 1));
      if (age < 2.2 && a.reloadT <= 0) { this.face = true; i.ads = age < 1.2 && d > 7; }
    }
    if (this.path && (yaw === null || (!this.face && age > 2.2))) {
      const n = this.path[Math.min(this.pi + 2, this.path.length - 1)];
      if (dist2d(n, a.pos) > 0.6) yaw = Math.atan2(-(n.x - a.pos.x), -(n.z - a.pos.z));
      pitch = 0;
    }
    if (yaw === null) {
      // idle: sweep towards the middle
      yaw = Math.atan2(a.pos.x, a.pos.z) + Math.sin(G.time * 0.8 + a.id) * 0.6;
    }
    this.lookYaw = yaw;
    this.aimAt(yaw, clamp(pitch, -0.7, 0.7), dt, this.s.turn * 0.6);
  }

  choose(recent, age) {
    const a = this.a;
    this.decide = rand(2.5, 5);
    if (recent && age < 9) {
      // patient bots sometimes let the enemy come to them
      if (Math.random() > 0.15 + this.style * 0.55 && this.goalKind !== 'hold') {
        this.hold = rand(1.5, 5);
        this.goalKind = 'hold';
        return;
      }
      const side = rand(-3.5, 3.5);
      this.goTo({ x: recent.x + side, y: recent.y + 0.5, z: recent.z + rand(-3.5, 3.5) }, 'hunt');
      return;
    }
    // nobody located yet: between pushes, patient bots stop and watch an angle
    if (this.goalKind === 'sweep' && Math.random() > 0.15 + this.style * 0.6) {
      this.hold = rand(1.5, 4.5);
      this.goalKind = 'hold';
      return;
    }
    const enemySide = -Math.sign(G.match.side(a.team));
    const depth = G.match.clock > 32 ? rand(-9, -1 + this.style * 4) : G.match.clock > 18 ? rand(-5, 6) : rand(0, 14);
    this.goTo({ x: enemySide * depth, y: 3, z: this.lane + rand(-2, 2) }, 'sweep');
    if (G.match.clock <= 32) this.lane = pick([-8, 0, 8]);
  }

  setGoal(p, kind) {
    if (this.goalKind === kind && this.path && G.time < this.repath) return;
    this.goTo(p, kind);
  }

  goTo(p, kind) {
    if (!p) return;
    const s = Math.random() * 100, wob = this.s.react > 0 ? 0.35 : 0;
    this.path = G.nav.path(this.a.pos, p, (n) => wob * Math.abs(Math.sin(n.i * 0.35 + s) * Math.cos(n.j * 0.35 + s)));
    this.pi = 0;
    this.goalKind = kind;
    this.repath = G.time + 1.6;
    this.stuck = 0;
  }

  steer(dt) {
    const a = this.a, i = a.input;
    if (!this.path || a.mantle) return;
    // drop waypoints we have reached, then cut corners where the way is clear
    while (this.pi < this.path.length && dist2d(a.pos, this.path[this.pi]) < 0.35 && Math.abs(a.pos.y - this.path[this.pi].y) < 0.7) this.pi++;
    if (this.pi >= this.path.length) { this.path = null; return; }
    if (a.grounded)
      for (let k = Math.min(this.pi + 7, this.path.length - 1); k > this.pi; k--)
        if (G.nav.straight(a.pos, this.path[k])) { this.pi = k; break; }
    const n = this.path[this.pi], dx = n.x - a.pos.x, dz = n.z - a.pos.z, d = Math.hypot(dx, dz) || 1;
    const c = Math.cos(a.yaw), s = Math.sin(a.yaw), wx = dx / d, wz = dz / d;
    i.side = wx * c - wz * s;
    i.fwd = -wx * s - wz * c;
    if (n.y - a.pos.y > 0.5 && d < 1.7) i.jump = !a.jumpHeld || a.airT > 0.05;
    const calm = !this.face || this.goalKind === 'cover';
    i.sprint = calm && !this.target && !i.ads && a.reloadT <= 0.2 && this.path.length - this.pi > 1;
    if (this.goalKind === 'cover' && a.health < 100) i.sprint = !this.target || !i.fire;
    if (a.sprinting && a.slideCd <= 0 && a.slideT <= 0 && this.target === null && Math.random() < dt * this.s.slide * 0.5 && d > 2) i.crouch = true;
    i.tac = i.sprint;
    // unstick
    if (a.speed() < 0.5) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 0.5) i.jump = !a.jumpHeld;
    if (this.stuck > 1.1) { this.path = null; this.stuck = 0; this.decide = 0; }
  }

  // ---------------------------------------------------------------- gear

  useGear(target, recent, age, dt) {
    const a = this.a, i = a.input;
    if (a.throwing) {
      const g = this.gearAim;
      if (g) this.aimAt(g[0], g[1], dt, 14);
      i[a.throwing.slot] = a.throwing.t < (g ? 0.4 : 0.1);
      i.fire = i.ads = i.sprint = false;
      return;
    }
    this.gearT -= dt;
    if (this.gearT > 0 || target || !recent || age > 3.5 || age < 0.3 || a.reloadT > 0 || a.sprinting) return;
    this.gearT = rand(2, 5);
    if (Math.random() > this.s.gear) return;
    const d = Math.hypot(recent.x - a.pos.x, recent.z - a.pos.z);
    const slot = a.lethal.count && a.lethal.type !== 'knife' && d > 7 && d < 20 ? 'lethal' : a.tactical.count && a.tactical.type === 'flash' && d > 5 && d < 18 ? 'tactical' : null;
    if (!slot) return;
    // flat ballistic solution, preferring the lower arc
    const v = 17, g = 15, h = recent.y + 0.3 - a.eyeY, disc = v ** 4 - g * (g * d * d + 2 * h * v * v);
    if (disc < 0) return;
    const pitch = Math.atan((v * v - Math.sqrt(disc)) / (g * d)) - 0.12;
    const yaw = Math.atan2(-(recent.x - a.pos.x), -(recent.z - a.pos.z));
    const f = dirFrom(yaw, pitch + 0.12);
    if (G.world.ray(a.pos.x, a.eyeY, a.pos.z, f[0], f[1], f[2], 2.5, 'solid')) return;
    this.gearAim = [yaw + rand(-2, 2) * DEG, pitch];
    i[slot] = true;
  }

  aimAt(yaw, pitch, dt, k) {
    const a = this.a, dy = angDiff(a.yaw, yaw), max = 9 * dt;
    a.yaw += clamp(dy * (1 - Math.exp(-k * dt)), -max, max);
    a.pitch += clamp((pitch - a.pitch) * (1 - Math.exp(-k * dt)), -max, max);
  }
}
