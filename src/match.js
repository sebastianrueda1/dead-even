// Round flow: countdown -> 40 s live -> overtime flag -> result, first to six.
import { G, shuffle, dist2d } from './g.js';
import { LOADOUTS } from './weapons.js';

export const ROUND_TIME = 40, OT_TIME = 15, CAPTURE_TIME = 3, WIN_SCORE = 6, FREEZE = 4;
const FLAG_RADIUS = 1.7;

export class Match {
  constructor(mirror = false) {
    this.score = [0, 0];
    this.round = 0;
    this.epoch = 0; // counts every start, including replays of a drawn round
    this.history = [];
    this.flag = { x: 0, y: G.world.groundBelow(0, 2.2, 0), z: 0 };
    this.state = 'idle';
    this.t = this.capture = 0;
    this.clock = ROUND_TIME;
    this.capTeam = this.winner = -1;
    if (mirror) return; // a client's copy, filled in from the host
    this.kits = shuffle(LOADOUTS);
    this.nextRound();
  }

  // +1 or -1: which end a team spawns at. Ends swap with the loadout.
  side(team) {
    const flip = Math.floor((this.round - 1) / 2) % 2 ? -1 : 1;
    return (team === 0 ? -1 : 1) * flip;
  }

  get damageOn() { return this.state === 'live' || this.state === 'ot'; }
  get flagOn() { return this.state === 'ot'; }
  get frozen() { return this.state === 'pre'; }
  get slowmo() { return this.state === 'end' && this.t > 3.6 ? 0.35 : 1; }

  health(team) {
    let h = 0;
    for (const a of G.actors) if (a.team === team && a.alive) h += a.health;
    return Math.ceil(h);
  }

  nextRound() {
    this.round++;
    const n = [0, 0], spawns = [];
    for (const a of G.actors) {
      const s = this.side(a.team), sp = G.map.spawns[n[a.team]++];
      const x = sp[0] * -s, z = sp[1] * -s;
      spawns.push([a.id, x, G.world.groundBelow(x, 2.5, z), z, x < 0 ? -Math.PI / 2 : Math.PI / 2]);
    }
    const data = {
      round: this.round, epoch: this.epoch + 1, spawns, score: this.score, history: this.history,
      kit: this.kits[Math.floor((this.round - 1) / 2) % this.kits.length],
      // friends' browsers need a moment to load the map before the first round
      freeze: G.online && !this.epoch ? FREEZE + 3 : FREEZE,
    };
    G.online?.roundStarts?.(data);
    this.applyRound(data);
  }

  // Runs on the host and on every client, so both reset in exactly the same way
  applyRound(d) {
    G.mute++;
    Object.assign(this, { round: d.round, epoch: d.epoch, state: 'pre', t: d.freeze, clock: ROUND_TIME, capture: 0, capTeam: -1, winner: -1, contested: false, lastBeep: 99, lastTick: 99, roundKit: d.kit });
    for (const q of G.projectiles) G.fx?.removeProjectile(q);
    G.projectiles.length = 0;
    G.world.smokes.length = 0;
    G.fx?.clearRound();
    for (const [id, x, y, z, yaw] of d.spawns) {
      const a = G.actors.find((q) => q.id === id);
      a.reset(x, y, z, yaw);
      a.equip(d.kit);
      a.clearInput();
      a.brain?.reset();
      a.rig?.revive();
      a.rig?.setWeapon(a.wep.def.id);
    }
    G.view?.reset();
    G.hud?.roundIntro(this, d.kit, d.round % 2 === 1);
    G.mute--;
  }

  update(dt) {
    this.t -= dt;
    if (this.state === 'pre') {
      const s = Math.ceil(this.t);
      if (s < this.lastBeep && s > 0 && s <= 3) { this.lastBeep = s; G.audio?.beep(false); }
      if (this.t <= 0) {
        this.state = 'live';
        G.hud?.roundLive();
        G.audio?.beep(true);
      }
    } else if (this.state === 'live') {
      this.clock -= dt;
      const s = Math.ceil(this.clock);
      if (s <= 5 && s > 0 && s < this.lastTick) G.audio?.tick();
      this.lastTick = s;
      if (this.clock <= 0) {
        this.state = 'ot';
        this.clock = OT_TIME;
        G.fx?.showFlag(this.flag);
        G.hud?.overtime();
        G.audio?.overtime();
      }
    } else if (this.state === 'ot') {
      this.updateFlag(dt);
      if (this.state !== 'ot') return;
      const contested = this.capTeam >= 0 && this.capture > 0;
      this.clock -= dt;
      if (this.clock <= 0 && (!contested || this.clock < -8)) { // a contested flag buys 8 s at most
        const a = this.health(0), b = this.health(1);
        this.end(a === b ? -1 : a > b ? 0 : 1, a === b ? 'Dead even: round replays' : 'More health remaining');
      }
    } else if (this.state === 'end' && this.t <= 0) {
      if (Math.max(...this.score) >= WIN_SCORE) {
        this.state = 'over';
        G.hud?.matchOver(this);
      } else this.nextRound();
    }
  }

  updateFlag(dt) {
    const on = [0, 0];
    for (const a of G.actors)
      if (a.alive && dist2d(a.pos, this.flag) < FLAG_RADIUS && Math.abs(a.pos.y - this.flag.y) < 1.2) on[a.team]++;
    this.contested = on[0] > 0 && on[1] > 0;
    if (this.contested) return;
    const t = on[0] ? 0 : on[1] ? 1 : -1;
    if (t < 0) { this.capture = Math.max(0, this.capture - dt * 2); if (!this.capture) this.capTeam = -1; return; }
    if (t !== this.capTeam) { this.capTeam = t; this.capture = 0; }
    const before = Math.floor(this.capture * 2);
    this.capture += dt;
    if (Math.floor(this.capture * 2) > before) G.audio?.tick();
    if (this.capture >= CAPTURE_TIME) {
      for (const a of G.actors) if (a.team === t && a.alive && dist2d(a.pos, this.flag) < FLAG_RADIUS) a.stats.captures++;
      this.end(t, 'Flag captured');
    }
  }

  killed(victim, by, info) {
    G.hud?.kill(victim, by, { head: !!info.head, weapon: info.weapon });
    const alive = [0, 0];
    for (const a of G.actors) if (a.alive) alive[a.team]++;
    if (this.state === 'end') return;
    if (!alive[0] || !alive[1]) this.end(!alive[0] && !alive[1] ? -1 : alive[0] ? 0 : 1, !alive[0] && !alive[1] ? 'Both teams down: round replays' : 'Enemy eliminated');
    else if (alive[0] === 1 && alive[1] === 1) G.hud?.feedText('1 V 1');
  }

  end(winner, reason) {
    this.state = 'end';
    this.t = winner < 0 ? 2.8 : 4.2;
    this.winner = winner;
    this.reason = reason;
    if (winner >= 0) this.score[winner]++;
    else this.round--; // replay with the same kit and sides
    this.history.push(winner);
    G.fx?.hideFlag();
    G.hud?.roundEnd(this);
    G.audio?.stinger(winner, Math.max(...this.score) >= WIN_SCORE);
  }
}
