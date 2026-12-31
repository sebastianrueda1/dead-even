// A combatant. The player and the bots run through exactly the same movement code;
// they only differ in who fills in `input`.
import { G, clamp, damp, lerp, smooth } from './g.js';
import { sweep, rayCapsule, RADIUS } from './physics.js';
import { WEAPONS } from './weapons.js';

const GRAVITY = 19, JUMP = 6.1;
const WALK = 4.5, SPRINT = 6.4, TAC = 8, CROUCH = 2.5, PRONE = 1.2, SLIDE = 9.4, TAC_SLIDE = 10.8, DIVE = 7.4;
export const TAC_TIME = 3.5, TAC_MIN = 1; // seconds of tactical run, and how much is needed to start one
const HEIGHT = { stand: 1.8, crouch: 1.25, slide: 0.95, prone: 0.6 };

// Joint heights/offsets in body space (y up, -z forward). Hitboxes and the visible rig both use these.
export const POSES = {
  stand: { head: [0, 1.66, -0.05], neck: [0, 1.45, 0], hip: [0, 0.95, 0.02], foot: [0, 0.05, 0.02] },
  crouch: { head: [0, 1.12, -0.2], neck: [0, 0.94, -0.1], hip: [0, 0.48, 0.14], foot: [0, 0.05, 0.1] },
  prone: { head: [0, 0.4, -0.12], neck: [0, 0.27, 0.06], hip: [0, 0.16, 0.6], foot: [0, 0.08, 1.4] },
  slide: { head: [0, 0.86, 0.06], neck: [0, 0.69, 0.16], hip: [0, 0.25, -0.02], foot: [0, 0.08, -0.82] },
};

export class Actor {
  constructor(id, name, team, isPlayer) {
    Object.assign(this, { id, name, team, isPlayer });
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.stats = { kills: 0, deaths: 0, damage: 0, shots: 0, hits: 0, captures: 0 };
    this.input = {};
    this.weapons = [];
    this.clearInput();
    this.reset(0, 0, 0, 0);
  }

  clearInput() {
    Object.assign(this.input, { fwd: 0, side: 0, sprint: false, tac: false, jump: false, crouch: false, dive: false, stand: false, fire: false, ads: false, reload: false, melee: false, swap: -1, lethal: false, tactical: false });
  }

  reset(x, y, z, yaw) {
    Object.assign(this.pos, { x, y, z });
    Object.assign(this.vel, { x: 0, y: 0, z: 0 });
    Object.assign(this, {
      yaw, pitch: 0, health: 100, alive: true, grounded: true, stance: 'stand', height: 1.8, eye: 1.66,
      slideT: 0, diveT: 0, mantle: null, sprinting: false, tac: TAC_TIME, tacOn: false, tacT: 0, slideBuf: 0, sprintT: 0, stepOff: 0, landDip: 0, airT: 0,
      adsT: 0, bloom: 0, cool: 0, reloadT: 0, swapT: 0, swapTo: -1, meleeT: 0, burst: 0, throwing: null,
      latch: false, semiBuf: 0, kickP: 0, kickY: 0, recover: 0, shotT: -9, shotN: 0, cycleT: 0, cur: 0,
      flash: 0, stimT: 0, stepD: 0, phase: 0, hurtT: -9, deathT: 0, jumpHeld: false, slideCd: 0, noiseT: -9,
      w: { stand: 1, crouch: 0, slide: 0, prone: 0 }, held: {},
    });
  }

  equip(kit) {
    this.weapons = [kit[0], kit[1]].map((id) => ({ def: WEAPONS[id], mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve }));
    this.lethal = { type: kit[2], count: 1 };
    this.tactical = { type: kit[3], count: 1 };
    this.cur = 0;
  }

  get wep() { return this.weapons[this.cur]; }
  get eyeY() { return this.pos.y + this.eye; }
  speed() { return Math.hypot(this.vel.x, this.vel.z); }

  // Blended joint position in body space
  joint(name) {
    let x = 0, y = 0, z = 0;
    for (const k in POSES) {
      const w = this.w[k], p = POSES[k][name];
      x += p[0] * w; y += p[1] * w; z += p[2] * w;
    }
    return [x, y, z];
  }
  jointWorld(name) {
    const [x, y, z] = this.joint(name), c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.pos.x + x * c + z * s, this.pos.y + y, this.pos.z - x * s + z * c];
  }

  // Returns { t, part } for a ray hit on this body, or null
  rayHit(o, d, max) {
    // cheap reject
    const cx = this.pos.x - o[0], cy = this.pos.y + 0.8 - o[1], cz = this.pos.z - o[2];
    const along = cx * d[0] + cy * d[1] + cz * d[2];
    if (cx * cx + cy * cy + cz * cz - along * along > 4 || along < -2) return null;
    const head = this.jointWorld('head'), neck = this.jointWorld('neck'), hip = this.jointWorld('hip'), foot = this.jointWorld('foot');
    let best = null;
    for (const [p, q, r, part] of [[head, [head[0], head[1] + 0.05, head[2]], 0.155, 'head'], [neck, hip, 0.24, 'body'], [hip, foot, 0.19, 'leg']]) {
      const t = rayCapsule(o, d, p, q, r, max);
      if (t >= 0 && (!best || t < best.t)) best = { t, part };
    }
    return best;
  }

  canFit(h) {
    return G.world.free(this.pos.x, this.pos.y, this.pos.z, h, RADIUS - 0.01);
  }

  move(dt, frozen) {
    const i = this.input, p = this.pos, v = this.vel, w = G.world;
    this.slideCd -= dt;

    if (this.mantle) {
      const m = this.mantle;
      m.t += dt / m.dur;
      const t = Math.min(m.t, 1), up = smooth(0, 0.65, t), fw = smooth(0.4, 1, t);
      p.x = lerp(m.x0, m.x1, fw); p.y = lerp(m.y0, m.y1, up); p.z = lerp(m.z0, m.z1, fw);
      if (t >= 1) {
        this.mantle = null;
        this.grounded = true;
        const sp = Math.hypot(m.x1 - m.x0, m.z1 - m.z0) || 1;
        v.x = ((m.x1 - m.x0) / sp) * 3; v.z = ((m.z1 - m.z0) / sp) * 3; v.y = 0;
        if (!this.canFit(HEIGHT.stand)) { this.stance = 'crouch'; this.height = HEIGHT.crouch; }
      }
      this.poseBlend(dt);
      return;
    }

    let mx = i.side, mz = i.fwd;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    if (frozen) mx = mz = 0;
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    const wx = mx * c - mz * s, wz = -mx * s - mz * c; // wish direction in world space
    const moving = Math.hypot(wx, wz) > 0.1;

    // stance changes
    const down = this.stance !== 'stand';
    if (!frozen) {
      if (i.crouch) {
        // pressed mid-air or too early: slide as soon as it's possible
        if (this.sprinting) this.slideBuf = 0.35;
        else if (this.slideT <= 0 && !this.diveT) this.setStance(this.stance === 'crouch' ? 'stand' : 'crouch');
      }
      this.slideBuf -= dt;
      if (this.slideBuf > 0 && this.sprinting && this.grounded && this.slideCd <= 0) this.startSlide(wx, wz);
      if (i.dive && !this.diveT) {
        if (moving && this.grounded && this.stance !== 'prone' && (this.sprinting || this.slideT > 0)) {
          v.x = wx * DIVE; v.z = wz * DIVE; v.y = 3.1;
          this.diveT = 0.01; this.slideT = 0; this.grounded = false;
          G.audio?.at('dive', p);
        } else this.setStance(this.stance === 'prone' ? 'stand' : 'prone');
      }
      if (i.stand && down) this.setStance('stand');
    }

    // sprint
    const wantSprint = i.sprint && moving && !frozen && !i.fire && !i.ads && !this.throwing && this.meleeT <= 0 && this.slideT <= 0 && !this.diveT;
    if (wantSprint && this.stance !== 'stand') this.setStance('stand');
    this.sprinting = wantSprint && this.stance === 'stand';
    this.tacOn = this.sprinting && i.tac && (this.tacOn ? this.tac > 0 : this.tac >= TAC_MIN);
    this.tac = clamp(this.tac + (this.tacOn ? -dt : dt * 0.7), 0, TAC_TIME);
    this.tacT = clamp(this.tacT + (this.tacOn ? dt : -dt) / 0.2, 0, 1);
    const d = this.wep?.def;
    this.sprintT = clamp(this.sprintT + (this.sprinting ? dt / 0.18 : -dt / ((d?.sprintOut || 0.15) * (1 + this.tacT * 0.5))), 0, 1);

    // jump / mantle
    const tap = i.jump && !this.jumpHeld;
    this.jumpHeld = i.jump;
    if (!frozen && i.jump && !this.diveT && this.tryMantle(wx, wz, moving)) return;
    if (tap && !frozen && !this.diveT) {
      if (this.stance !== 'stand' && this.slideT <= 0) this.setStance('stand');
      else if (this.grounded || this.airT < 0.1 && v.y <= 0) {
        if (this.slideT > 0) { this.slideT = 0; this.slideCd = 0.35; this.stance = 'stand'; }
        v.y = JUMP;
        this.grounded = false;
        this.airT = 1;
        G.audio?.at('jump', p, 0.5);
      }
    }

    // horizontal velocity
    if (this.slideT > 0) {
      this.slideT -= dt;
      const f = Math.exp(-1.7 * dt);
      v.x = v.x * f + wx * 2.2 * dt; v.z = v.z * f + wz * 2.2 * dt;
      if (this.slideT <= 0 || this.speed() < 3) {
        this.slideT = 0;
        this.slideCd = 0.25;
        this.stance = this.canFit(HEIGHT.stand) && i.sprint ? 'stand' : 'crouch';
      }
    } else if (this.diveT) {
      this.diveT += dt;
      if (this.grounded && this.diveT > 0.12) {
        const f = Math.exp(-6 * dt);
        v.x *= f; v.z *= f;
        this.stance = 'prone';
        if (this.speed() < 1.6) this.diveT = 0;
      }
    } else {
      let sp = this.stance === 'prone' ? PRONE : this.stance === 'crouch' ? CROUCH : this.sprinting ? (this.tacOn ? TAC : SPRINT) : WALK;
      if (d) sp *= d.move * (this.stance === 'stand' ? lerp(1, d.adsMove, this.adsT) : lerp(1, 0.8, this.adsT));
      if (this.reloadT > 0 && !this.sprinting) sp *= 0.95;
      const k = this.grounded ? (moving ? 13 : 16) : 2.2;
      if (this.grounded || moving) { v.x = damp(v.x, wx * sp, k, dt); v.z = damp(v.z, wz * sp, k, dt); }
    }

    // body height
    const target = this.diveT ? HEIGHT.prone : this.slideT > 0 ? HEIGHT.slide : HEIGHT[this.stance];
    if (target < this.height) this.height = Math.max(target, this.height - 7 * dt);
    else if (target > this.height) {
      const nh = Math.min(target, this.height + 6 * dt);
      if (this.canFit(nh)) this.height = nh;
      else if (this.stance === 'stand') this.stance = 'crouch';
    }

    const vy = v.y;
    v.y -= GRAVITY * dt;
    const px = p.x, pz = p.z, wasAir = !this.grounded;
    sweep(w, this, dt);
    if (this.grounded) {
      if (wasAir && vy < -2.5) {
        this.landDip = Math.min(0.16, -vy * 0.014);
        G.audio?.at('land', p, clamp(-vy / 9, 0.2, 1));
        if (vy < -5) this.noiseT = G.time;
      }
      this.airT = 0;
    } else this.airT += dt;

    // footsteps
    const moved = Math.hypot(p.x - px, p.z - pz);
    this.phase += moved * (this.sprinting ? 1.75 : 2.2);
    if (this.grounded && this.slideT <= 0 && !this.diveT) {
      this.stepD += moved;
      if (this.stepD > (this.sprinting ? 2.05 : 1.55)) {
        this.stepD = 0;
        const loud = this.sprinting ? 1 : this.stance === 'stand' && this.adsT < 0.5 ? 0.5 : 0.12;
        G.audio?.step(this, loud);
        if (loud >= 1) this.noiseT = G.time;
      }
    }
    this.stepOff = damp(this.stepOff, 0, 14, dt);
    this.landDip = damp(this.landDip, 0, 9, dt);
    this.poseBlend(dt);
  }

  setStance(s) {
    if (HEIGHT[s] > this.height && !this.canFit(HEIGHT[s])) return;
    this.stance = s;
  }

  startSlide(wx, wz) {
    const l = Math.hypot(wx, wz) || 1, sp = this.tacOn ? TAC_SLIDE : SLIDE;
    this.slideT = 0.75;
    this.slideBuf = 0;
    this.vel.x = (wx / l) * sp; this.vel.z = (wz / l) * sp;
    this.stance = 'crouch';
    this.sprinting = false;
    this.noiseT = G.time;
    G.audio?.at('slide', this.pos);
  }

  tryMantle(wx, wz, moving) {
    if (!moving) return false;
    const w = G.world, p = this.pos;
    for (const reach of [0.62, 0.95]) {
      const x = p.x + wx * reach, z = p.z + wz * reach;
      let top = -1;
      for (const b of w.boxes)
        if (b.solid !== false && !b.nostand && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 > top && b.y0 < p.y + 1.7) top = b.y1;
      const rise = top - p.y;
      if (rise < 0.55 || rise > 1.65) continue;
      if (!w.free(x, top, z, HEIGHT.crouch, 0.25) || !w.free(p.x, top, p.z, 1.1, 0.3)) continue;
      this.mantle = { t: 0, dur: 0.2 + rise * 0.16, x0: p.x, y0: p.y, z0: p.z, x1: x, y1: top, z1: z };
      this.slideT = 0;
      this.sprinting = false;
      this.vel.x = this.vel.y = this.vel.z = 0;
      G.audio?.at('mantle', p, 0.7);
      return true;
    }
    return false;
  }

  poseBlend(dt) {
    const t = this.diveT ? 'prone' : this.slideT > 0 ? 'slide' : this.stance;
    let sum = 0;
    for (const k in this.w) { this.w[k] = damp(this.w[k], k === t ? 1 : 0, 13, dt); sum += this.w[k]; }
    for (const k in this.w) this.w[k] /= sum;
    this.eye = this.joint('head')[1];
  }
}

// Keep bodies from overlapping
export function separate(actors) {
  for (let i = 0; i < actors.length; i++)
    for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i], b = actors[j];
      if (!a.alive || !b.alive || Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 0.01;
      if (d > 0.7) continue;
      const push = (0.7 - d) / 2 / d;
      for (const [o, k] of [[a, -push], [b, push]]) {
        const x = o.pos.x + dx * k, z = o.pos.z + dz * k;
        if (G.world.free(x, o.pos.y, z, o.height)) { o.pos.x = x; o.pos.z = z; }
      }
    }
}
