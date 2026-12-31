// Playing with friends. The host's browser runs the one true match using the normal game
// code. Each client sends its inputs, predicts its own character immediately, and draws
// everyone else slightly in the past so they move smoothly.
import { G, clamp, lerp, angDiff, dist3 } from './g.js';
import { WEAPONS, LOADOUTS } from './weapons.js';
import { updateWeapon, ageSmokes, addSmoke } from './combat.js';
import { Brain } from './bots.js';
import { CUES } from './cues.js';
import { MAPS } from './maps.js';

const SNAP = 1 / 30; // host -> client updates
const SEND = 1 / 60; // client -> host inputs
const DELAY = 0.1; // how far in the past clients draw other players
const REWIND = 0.35; // most lag the host will compensate when judging a shot
const MAX_DT = 0.05;

const STATES = ['idle', 'pre', 'live', 'ot', 'end', 'over'];
const STANCES = ['stand', 'crouch', 'prone'];
const BITS = ['sprint', 'jump', 'crouch', 'dive', 'stand', 'fire', 'ads', 'reload', 'melee', 'lethal', 'tactical'];
const FROZEN = 1 << 15, HOLSTERED = 1 << 16, TACTICAL = 1 << 17;
const r3 = (v) => Math.round(v * 1e3) / 1e3, r4 = (v) => Math.round(v * 1e4) / 1e4, r5 = (v) => Math.round(v * 1e5) / 1e5;
export const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 14) || 'Player';

const packInput = (i) => BITS.reduce((b, k, n) => b | (i[k] ? 1 << n : 0), 0) | ((Math.sign(i.fwd) + 1) << 11) | ((Math.sign(i.side) + 1) << 13) | (i.tac ? TACTICAL : 0);
const unpackInput = (b, swap, i) => {
  BITS.forEach((k, n) => { i[k] = !!(b & (1 << n)); });
  i.fwd = ((b >> 11) & 3) - 1;
  i.side = ((b >> 13) & 3) - 1;
  i.tac = !!(b & TACTICAL);
  i.swap = swap;
};

// ---------------------------------------------------------------- broadcasting effects
// While hosting, calls to these are repeated on every client.
const SHARED = {
  audio: ['at', 'of', 'step', 'shot', 'reload', 'cycle', 'explosion', 'flashPop', 'beep', 'tick', 'overtime', 'stinger'],
  fx: ['muzzle', 'blood', 'impact', 'tracer', 'explosion', 'flashPop', 'smokeCloud', 'die', 'showFlag', 'hideFlag'],
  hud: ['kill', 'roundLive', 'overtime', 'roundEnd', 'matchOver', 'feedText'],
};
let depth = 0;
export function installBroadcast() {
  for (const ns in SHARED)
    for (const m of SHARED[ns]) {
      const real = G[ns][m].bind(G[ns]);
      G[ns][m] = (...a) => {
        if (!depth && !G.mute && a[0] !== 'casing') G.online?.record?.(ns, m, a);
        depth++;
        try { return real(...a); } finally { depth--; }
      };
    }
}

const enc = (v) => {
  if (typeof v === 'number') return r3(v);
  if (v === null || v === undefined || typeof v !== 'object') return v ?? null;
  if (Array.isArray(v)) return v.map(enc);
  if (v === G.match) return { $m: 1 };
  if (v.stats && v.input) return { $a: v.id };
  if (v.rpm) return { $w: v.id };
  if (v.box) return { x: r3(v.x), y: r3(v.y), z: r3(v.z), nx: v.nx, ny: v.ny, nz: v.nz, box: { mat: v.box.mat } };
  const own = G.actors.find((a) => a.pos === v);
  if (own) return { $p: own.id };
  if ('x' in v) return { x: r3(v.x), y: r3(v.y), z: r3(v.z) };
  return v;
};
const dec = (v) => {
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(dec);
  if ('$m' in v) return G.match;
  if ('$a' in v) return G.actors.find((a) => a.id === v.$a) || null;
  if ('$p' in v) return G.actors.find((a) => a.id === v.$p)?.pos || { x: 0, y: 0, z: 0 };
  if ('$w' in v) return WEAPONS[v.$w];
  return v;
};

// ================================================================ HOST
export class Host {
  constructor(hooks, name, token) {
    this.hooks = hooks;
    this.client = false;
    this.inGame = false;
    this.seats = [0, 1, 2, 3].map(() => ({ kind: 'bot', name: 'Bot' }));
    this.seats[0] = { kind: 'host', name: cleanName(name), token };
    this.map = G.settings.map;
    this.skill = G.settings.skill;
    this.events = [];
    this.hist = [];
    this.acc = 0;
  }

  // ---- lobby
  accept(link) {
    link.onmsg = (m) => { try { this.receive(link, m); } catch (e) { console.warn('Dropped a bad message', e); } };
    link.onclose = () => this.dropped(link);
  }
  seatOf(link) { return this.seats.findIndex((s) => s.link === link); }
  links() { return this.seats.filter((s) => s.link).map((s) => s.link); }
  all(o) { for (const l of this.links()) l.ctl(o); }

  view(seat) {
    return { k: 'lobby', map: this.map, skill: this.skill, me: seat, playing: this.inGame, seats: this.seats.map((s) => ({ kind: s.kind, name: s.name })) };
  }
  lobbyChanged() {
    this.seats.forEach((s, i) => s.link?.ctl(this.view(i)));
    this.hooks.lobby(this.view(this.seats.findIndex((s) => s.kind === 'host')));
  }

  receive(link, m) {
    if (m.k === 'hi') {
      if (this.seatOf(link) >= 0) return;
      const token = String(m.token || '').slice(0, 40), name = cleanName(m.name);
      // someone coming back gets their old seat; otherwise balance the teams
      const free = [0, 1, 2, 3].filter((i) => this.seats[i].kind === 'bot');
      if (!free.length) { link.ctl({ k: 'full' }); setTimeout(() => link.close(), 500); return; }
      const humans = (t) => this.seats.filter((s, i) => (i < 2 ? 0 : 1) === t && s.kind !== 'bot').length;
      const i = free.find((n) => token && this.seats[n].token === token) ?? free.sort((a, b) => humans(a < 2 ? 0 : 1) - humans(b < 2 ? 0 : 1) || a - b)[0];
      this.seats[i] = { kind: 'peer', name, token, link };
      this.lobbyChanged();
      if (this.inGame) this.takeOver(i);
      return;
    }
    const i = this.seatOf(link);
    if (i < 0) return;
    if (m.k === 'c') this.commands(i, m);
    else if (m.k === 'seat' && !this.inGame) this.moveSeat(i, m.i);
  }

  moveSeat(from, to) {
    if (![0, 1, 2, 3].includes(to) || this.seats[to].kind !== 'bot' || this.inGame) return;
    this.seats[to] = this.seats[from];
    this.seats[from] = { kind: 'bot', name: 'Bot' };
    this.lobbyChanged();
  }

  setOption(key, v) { this[key] = v; this.lobbyChanged(); }

  dropped(link) {
    const i = this.seatOf(link);
    if (i < 0) return;
    const s = this.seats[i];
    this.seats[i] = { kind: 'bot', name: this.inGame ? cleanName(s.name.slice(0, 8) + ' (bot)') : 'Bot', token: s.token };
    if (this.inGame) {
      const a = G.actors[i];
      a.net = null; a.afk = false;
      a.name = this.seats[i].name;
      a.clearInput();
      a.brain = new Brain(a, this.skill);
      this.names();
      G.hud.feedText(`${s.name} left`);
    }
    this.lobbyChanged();
  }

  names() { this.all({ k: 'names', n: G.actors.map((a) => a.name) }); }

  // ---- starting and joining matches
  startMessage(you) {
    return { k: 'start', map: this.map, you, players: this.seats.map((s, i) => ({ id: i, name: G.actors[i]?.name || s.name, team: i < 2 ? 0 : 1 })) };
  }

  start(botNames) {
    this.inGame = true;
    this.events.length = this.hist.length = 0;
    this.lastRound = null;
    this.seats.forEach((s, i) => { if (s.kind === 'bot') s.name = botNames[i]; });
    const players = this.seats.map((s, i) => ({ id: i, name: s.name, team: i < 2 ? 0 : 1 }));
    this.seats.forEach((s, i) => s.link?.ctl({ k: 'start', map: this.map, you: i, players }));
    this.hooks.begin({ map: this.map, players, you: this.seats.findIndex((s) => s.kind === 'host') }, (a) => {
      const s = this.seats[a.id];
      if (s.kind === 'peer') a.net = this.newNet(s.link);
      else if (s.kind === 'bot') a.brain = new Brain(a, this.skill);
    });
  }

  newNet(link) { return { link, q: [], seq: 0, bank: 0, gap: 0, heard: performance.now(), stamp: 0, stampAt: 0 }; }

  takeOver(i) {
    const a = G.actors[i], s = this.seats[i];
    a.name = s.name;
    a.brain = null;
    a.clearInput();
    a.net = this.newNet(s.link);
    s.link.ctl(this.startMessage(i));
    if (this.lastRound) s.link.ctl({ k: 'round', d: { ...this.lastRound, score: G.match.score, history: G.match.history }, i: this.info() });
    if (G.match.flagOn) s.link.ctl({ k: 'e', l: [['fx', 'showFlag', [enc(G.match.flag)], -1]] });
    this.names();
    G.hud.feedText(`${s.name} joined`);
  }

  roundStarts(data) {
    this.flush();
    this.hist.length = 0;
    this.lastRound = data;
    this.all({ k: 'round', d: data });
  }

  toLobby() {
    this.inGame = false;
    this.seats.forEach((s) => { if (s.kind === 'bot') s.name = 'Bot'; });
    this.all({ k: 'tolobby' });
    this.hooks.leave();
    this.lobbyChanged();
  }

  close() { this.closed = true; this.room?.close(); }

  // ---- running remote players
  commands(i, m) {
    const a = G.actors[i], n = a?.net;
    if (!this.inGame || !n || !Array.isArray(m.c)) return;
    n.heard = performance.now();
    if (Number.isFinite(m.p) && m.p > n.stamp) { n.stamp = m.p; n.stampAt = n.heard; }
    for (const c of m.c.slice(0, 80)) {
      if (!Array.isArray(c) || c.length !== 7 || !c.every(Number.isFinite)) continue;
      if (c[0] <= n.seq || n.q.some((o) => o.seq === c[0])) continue;
      n.q.push({ seq: c[0], ep: m.e, dt: clamp(c[1], 0, MAX_DT), yaw: c[2], pitch: clamp(c[3], -1.5, 1.5), bits: c[4] | 0, swap: c[5] === 0 || c[5] === 1 ? c[5] : -1, rt: c[6] });
    }
    n.q.sort((x, y) => x.seq - y.seq);
    if (n.q.length > 400) n.q.splice(0, n.q.length - 400);
    if (a.afk && m.c.length) { a.afk = false; a.brain = null; a.clearInput(); }
  }

  runRemote(a, dt) {
    const n = a.net, m = G.match;
    // time credit: a client can catch up after a hiccup but cannot run faster than real time
    n.bank = Math.min(n.bank + dt * 1.03, 0.4);
    while (n.q.length) {
      const c = n.q[0];
      if (c.seq > n.seq + 1 && (n.gap += dt) < 0.06) break; // wait briefly for a missing one
      n.gap = 0;
      if (c.ep !== m.epoch || !a.alive) { n.seq = c.seq; n.q.shift(); continue; }
      if (n.bank < c.dt) break;
      n.bank -= c.dt;
      n.q.shift();
      a.yaw = c.yaw; a.pitch = c.pitch;
      unpackInput(c.bits, c.swap, a.input);
      G.acting = a;
      a.move(c.dt, m.frozen || !!(c.bits & FROZEN));
      if (a.alive) this.rewind(a, c.rt, () => updateWeapon(a, c.dt, m.frozen || m.state === 'end' || !!(c.bits & HOLSTERED)));
      G.acting = null;
      n.seq = c.seq;
    }
  }

  // Run fn with everyone else placed where the shooter saw them at host time T
  rewind(shooter, T, fn, netOnly = false) {
    const H = this.hist;
    if (H.length < 2) { fn(); return; }
    T = clamp(T, G.time - REWIND, G.time);
    let i = H.length - 1;
    while (i > 0 && H[i].T > T) i--;
    const s0 = H[i], s1 = H[Math.min(i + 1, H.length - 1)], k = s1.T > s0.T ? clamp((T - s0.T) / (s1.T - s0.T), 0, 1) : 0, saved = [];
    for (const b of G.actors) {
      if (b === shooter || b.team === shooter.team || !b.alive || (netOnly && !b.net)) continue;
      const p = s0.A[b.id], q = s1.A[b.id];
      saved.push([b, b.pos.x, b.pos.y, b.pos.z, b.yaw, b.w, b.eye]);
      b.pos.x = lerp(p.x, q.x, k); b.pos.y = lerp(p.y, q.y, k); b.pos.z = lerp(p.z, q.z, k);
      b.yaw = p.yaw + angDiff(p.yaw, q.yaw) * k;
      b.w = { ...(k < 0.5 ? p : q).w };
      b.eye = lerp(p.eye, q.eye, k);
    }
    fn();
    for (const [b, x, y, z, yaw, w, eye] of saved) { b.pos.x = x; b.pos.y = y; b.pos.z = z; b.yaw = yaw; b.w = w; b.eye = eye; }
  }

  // ---- sending
  record(ns, m, args) {
    if (this.inGame) this.events.push([ns, m, args.map(enc), G.acting ? G.acting.id : -1]);
  }
  cue(a, w, args) { a.net.link.ctl({ k: 'cue', w, a: args.map(enc) }); }

  info() {
    const m = G.match;
    return { st: STATES.indexOf(m.state), t: r3(m.t), w: m.winner, r: m.reason || '', s: m.score, h: m.history, p: G.actors.map((a) => { const s = a.stats; return [a.id, s.kills, s.deaths, s.damage, s.shots, s.hits, s.captures]; }) };
  }

  flush() {
    if (!this.events.length) return;
    this.all({ k: 'e', l: this.events, ...(this.events.some((e) => e[0] === 'hud') ? { i: this.info() } : {}) });
    this.events = [];
  }

  afterTick(dt) {
    const now = performance.now();
    this.hist.push({ T: G.time, A: G.actors.map((a) => ({ x: a.pos.x, y: a.pos.y, z: a.pos.z, yaw: a.yaw, w: { ...a.w }, eye: a.eye })) });
    while (this.hist.length > 2 && this.hist[0].T < G.time - REWIND - 0.1) this.hist.shift();
    // a friend who tabs out is covered by a bot until they return
    for (const a of G.actors) if (a.net && !a.afk && now - a.net.heard > 3000) { a.afk = true; a.brain = new Brain(a, this.skill); }
    this.flush();
    this.acc += dt;
    if (this.acc < SNAP) return;
    this.acc %= SNAP;
    const base = JSON.stringify(this.snapshot()).slice(0, -1);
    for (const a of G.actors) if (a.net) a.net.link.fast(`${base},"y":${JSON.stringify(this.own(a, now))}}`);
  }

  snapshot() {
    const m = G.match;
    return {
      k: 's', T: r4(G.time), e: m.epoch, m: [STATES.indexOf(m.state), r3(m.t), r3(m.clock), r3(m.capture), m.capTeam, m.contested ? 1 : 0],
      A: G.actors.map((a) => {
        const p = a.pos, v = a.vel, th = a.throwing;
        const f = (a.alive ? 1 : 0) | (a.grounded ? 2 : 0) | (a.sprinting ? 4 : 0) | (a.slideT > 0 ? 8 : 0) | (a.diveT ? 16 : 0) | (a.mantle ? 32 : 0) | (th?.slot === 'lethal' ? 64 : 0) | (a.tacOn ? 128 : 0);
        return [a.id, r3(p.x), r3(p.y), r3(p.z), r3(v.x), r3(v.y), r3(v.z), r4(a.yaw), r4(a.pitch), f, STANCES.indexOf(a.stance), Math.ceil(a.health), r3(a.adsT), r3(a.sprintT), a.cur, r3(Math.max(0, a.reloadT)), r3(Math.max(0, a.meleeT)), th ? (th.rel < 0 ? -1 : r3(th.rel)) : -2, r3(a.height)];
      }),
      P: G.projectiles.map((q) => [q.id, q.type, r3(q.p.x), r3(q.p.y), r3(q.p.z), q.rest || q.stuck ? 1 : 0, r3(q.fuse)]),
    };
  }

  // Exact state of the receiving player, so they can check their prediction
  own(a, now) {
    const n = a.net, p = a.pos, v = a.vel;
    if (a.afk) n.q.length = 0;
    return {
      q: n.seq, ps: n.stamp, ph: Math.round(now - n.stampAt), al: a.alive ? 1 : 0, bot: a.afk ? 1 : 0, h: Math.ceil(a.health), fl: r3(a.flash),
      p: [r5(p.x), r5(p.y), r5(p.z), r5(v.x), r5(v.y), r5(v.z)],
      s: MOVE.map((k) => (typeof a[k] === 'number' ? r5(a[k]) : a[k])), ma: a.mantle,
      w: a.weapons.flatMap((w) => [w.mag, w.reserve]), c: a.cur, g: [a.lethal.count, a.tactical.count], n: a.shotN,
    };
  }
}
const MOVE = ['grounded', 'stance', 'height', 'slideT', 'diveT', 'tac', 'airT', 'slideCd', 'jumpHeld', 'sprinting', 'sprintT', 'tacOn', 'tacT', 'slideBuf'];

// ================================================================ CLIENT
export class Client {
  constructor(hooks, link) {
    this.hooks = hooks;
    this.client = true;
    this.link = link;
    this.ping = 0;
    this.stats = { corrections: 0, worst: 0, snaps: 0 };
    this.clear();
    link.onmsg = (m) => { try { this.receive(m); } catch (e) { console.warn('Dropped a bad message', e); } };
    link.onclose = () => { if (!this.closed) hooks.lost(this.full ? 'That game already has four players.' : 'The connection to the host was lost.'); };
  }

  clear() {
    this.buf = [];
    this.pending = [];
    this.seq = this.seq || 0;
    this.marks = [this.seq, this.seq, this.seq];
    this.rt = null;
    this.acc = this.idle = 0;
  }

  close() { this.closed = true; this.link.close(); }

  receive(m) {
    if (m.k === 's') { if (this.inGame) this.snap(m); return; }
    if (m.k === 'lobby') { this.lobby = m; this.hooks.lobby(m); return; }
    if (m.k === 'full') { this.full = true; return; }
    if (m.k === 'start') {
      if (!MAPS[m.map] || !Array.isArray(m.players) || m.players.length !== 4) return;
      this.clear();
      this.inGame = true;
      this.hooks.begin({ map: m.map, you: m.you, players: m.players.map((p, i) => ({ id: i, name: cleanName(p.name), team: i < 2 ? 0 : 1 })) }, () => {});
      return;
    }
    if (m.k === 'tolobby') { this.inGame = false; this.hooks.leave(); return; }
    if (!this.inGame || !G.match) return;
    if (m.k === 'round') {
      const d = m.d;
      if (!LOADOUTS.some((l) => l.join() === d.kit.join())) return;
      G.match.score = d.score; G.match.history = d.history;
      this.clear();
      G.match.applyRound(d);
      if (m.i) this.info(m.i);
    } else if (m.k === 'e') {
      if (m.i) this.info(m.i);
      for (const e of m.l) this.event(e);
    } else if (m.k === 'cue') {
      if (Object.hasOwn(CUES, m.w)) CUES[m.w](...m.a.map(dec));
    } else if (m.k === 'names') m.n.forEach((n, i) => { if (G.actors[i]) G.actors[i].name = cleanName(n); });
  }

  info(i) {
    const m = G.match;
    m.state = STATES[i.st] || m.state;
    m.t = +i.t; m.winner = i.w; m.reason = String(i.r); m.score = i.s.map(Number); m.history = i.h.map(Number);
    for (const [id, kills, deaths, damage, shots, hits, captures] of i.p.map((r) => r.map(Number))) if (G.actors[id]) G.actors[id].stats = { kills, deaths, damage, shots, hits, captures };
  }

  event([ns, m, args, skip]) {
    if (skip === G.player.id || !SHARED[ns]?.includes(m)) return; // our own actions were already shown
    const a = args.map(dec);
    if (m === 'feedText' && !/^[\p{L}\p{N} ._()-]{1,40}$/u.test(a[0])) return;
    if (m === 'muzzle') a[0].shotT = G.time;
    if (m === 'die') {
      a[0].alive = false; a[0].health = 0; a[0].deathT = G.time; a[0].throwing = null;
      if (a[0] === G.player) this.pending.length = 0;
    }
    if (m === 'smokeCloud') addSmoke(a[0]);
    G[ns][m](...a);
  }

  // ---- receiving updates
  snap(s) {
    const m = G.match;
    if (!m || s.e !== m.epoch) return;
    const newest = this.buf.at(-1);
    if (newest && s.T <= newest.T) return; // arrived late, already out of date
    this.buf.push(s);
    this.stats.snaps++;
    if (this.buf.length > 40) this.buf.shift();
    if (m.state !== 'over') {
      m.state = STATES[s.m[0]]; m.t = s.m[1]; m.clock = s.m[2];
      m.capture = s.m[3]; m.capTeam = s.m[4]; m.contested = !!s.m[5];
    }
    const y = s.y, a = G.player;
    if (y.ps) { const rtt = performance.now() - y.ps - y.ph; this.ping = this.ping ? lerp(this.ping, rtt, 0.1) : rtt; }
    for (const r of s.A) { const b = G.actors[r[0]]; if (b.alive) b.health = r[11]; }
    if (!y.al) { if (a.alive) { a.alive = false; a.health = 0; } return; }
    if (a.alive) this.reconcile(a, y);
  }

  reconcile(a, y) {
    a.health = y.h;
    a.flash = y.fl;
    let c = null;
    while (this.pending.length && this.pending[0].seq <= y.q) c = this.pending.shift();
    if (y.bot || (c && c.seq !== y.q)) c = null;
    if (!c && this.pending.length && !y.bot && this.synced) return; // nothing to compare against yet
    const err = c ? Math.hypot(c.x - y.p[0], c.y - y.p[1], c.z - y.p[2]) : 9;
    const st = y.s, same = c && c.stance === st[1] && c.slide === st[3] > 0 && c.mantle === !!y.ma;
    this.synced = true;
    if (err > 0.05 || !same) {
      if (c) { this.stats.corrections++; this.stats.worst = Math.max(this.stats.worst, err); }
      const was = { ...a.pos };
      [a.pos.x, a.pos.y, a.pos.z, a.vel.x, a.vel.y, a.vel.z] = y.p;
      MOVE.forEach((k, i) => { a[k] = st[i]; });
      a.mantle = y.ma ? { ...y.ma } : null;
      this.replay(a);
      const d = { x: was.x - a.pos.x, y: was.y - a.pos.y, z: was.z - a.pos.z };
      if (Math.hypot(d.x, d.y, d.z) < 2) G.view.nudge(d); // glide to the corrected spot
    }
    // ammo and gear: shift by whatever the prediction got wrong
    const fix = (have, want, set) => { if (have !== want) set(want - have); };
    if (!c) {
      a.weapons.forEach((w, i) => { w.mag = y.w[i * 2]; w.reserve = y.w[i * 2 + 1]; });
      a.lethal.count = y.g[0]; a.tactical.count = y.g[1]; a.shotN = y.n;
      if (a.swapT <= 0) a.cur = y.c;
      return;
    }
    a.weapons.forEach((w, i) => {
      fix(c.w[i * 2], y.w[i * 2], (d) => { w.mag = clamp(w.mag + d, 0, w.def.mag); this.pending.forEach((p) => { p.w[i * 2] += d; }); });
      fix(c.w[i * 2 + 1], y.w[i * 2 + 1], (d) => { w.reserve = Math.max(0, w.reserve + d); this.pending.forEach((p) => { p.w[i * 2 + 1] += d; }); });
    });
    fix(c.g[0], y.g[0], (d) => { a.lethal.count = Math.max(0, a.lethal.count + d); this.pending.forEach((p) => { p.g[0] += d; }); });
    fix(c.g[1], y.g[1], (d) => { a.tactical.count = Math.max(0, a.tactical.count + d); this.pending.forEach((p) => { p.g[1] += d; }); });
    fix(c.n, y.n, (d) => { a.shotN += d; this.pending.forEach((p) => { p.n += d; }); });
    if (c.cur !== y.c && a.swapT <= 0 && !this.pending.some((p) => p.cur !== c.cur)) a.cur = y.c;
  }

  // Redo the moves the host has not confirmed yet, from the corrected position
  replay(a) {
    const audio = G.audio, keep = {};
    for (const k of ['phase', 'stepD', 'landDip', 'stepOff', 'eye', 'adsT', 'reloadT', 'throwing', 'meleeT', 'cur', 'yaw', 'pitch', 'noiseT']) keep[k] = a[k];
    const w = { ...a.w }, input = { ...a.input };
    G.audio = null;
    for (const c of this.pending) {
      Object.assign(a, c.aux, { yaw: c.yaw, pitch: c.pitch });
      unpackInput(c.bits, c.swap, a.input);
      a.move(c.dt, !!(c.bits & FROZEN));
      this.mark(c, a);
    }
    G.audio = audio;
    Object.assign(a, keep);
    a.w = w;
    Object.assign(a.input, input);
  }
  mark(c, a) { c.x = a.pos.x; c.y = a.pos.y; c.z = a.pos.z; c.stance = a.stance; c.slide = a.slideT > 0; c.mantle = !!a.mantle; }

  // ---- per frame
  tick(dt, readInput) {
    const m = G.match, a = G.player;
    G.time += dt;
    m.t -= dt;
    if (m.damageOn) m.clock -= dt;
    this.drawOthers(dt);
    ageSmokes(dt);
    dt = r5(Math.min(dt, MAX_DT));
    if (dt > 0 && a.alive && m.epoch && m.state !== 'over') {
      if (a.brain) a.brain.think(dt, m.damageOn); else readInput(dt);
      a.yaw = r5(a.yaw); a.pitch = r5(a.pitch);
      const frozen = m.frozen, off = frozen || m.state === 'end';
      const c = {
        seq: ++this.seq, dt, yaw: a.yaw, pitch: a.pitch, swap: a.input.swap, rt: r3(this.rt ?? 0),
        bits: packInput(a.input) | (frozen ? FROZEN : 0) | (off ? HOLSTERED : 0),
        aux: { adsT: a.adsT, reloadT: a.reloadT, throwing: a.throwing, meleeT: a.meleeT, cur: a.cur },
      };
      unpackInput(c.bits, c.swap, a.input); // use exactly what the host will use
      a.move(dt, frozen);
      this.mark(c, a);
      updateWeapon(a, dt, off);
      c.w = a.weapons.flatMap((w) => [w.mag, w.reserve]);
      c.g = [a.lethal.count, a.tactical.count]; c.n = a.shotN; c.cur = a.cur;
      this.pending.push(c);
      if (this.pending.length > 300) this.pending.shift();
    }
    this.acc += dt; this.idle += dt;
    if (this.acc >= SEND * 0.95) { this.acc = 0; this.send(); }
  }

  // Each packet repeats the previous two, so a lost one costs nothing
  send() {
    const from = this.marks.shift();
    this.marks.push(this.seq);
    const c = this.pending.filter((p) => p.seq > from).slice(-60);
    if (!c.length && this.idle < 0.2) return;
    this.idle = 0;
    this.link.fast(JSON.stringify({ k: 'c', e: G.match.epoch, p: Math.round(performance.now()), c: c.map((p) => [p.seq, p.dt, p.yaw, p.pitch, p.bits, p.swap, p.rt]) }));
  }

  drawOthers(dt) {
    const B = this.buf;
    if (!B.length) return;
    const goal = B.at(-1).T - DELAY;
    if (this.rt === null || Math.abs(goal - this.rt) > 0.35) this.rt = goal;
    else this.rt += dt + (goal - this.rt) * Math.min(1, dt * 3);
    let i = B.length - 1;
    while (i > 0 && B[i].T > this.rt) i--;
    if (i > 2) { B.splice(0, i - 1); i = 1; }
    const s0 = B[i], s1 = B[Math.min(i + 1, B.length - 1)], k = s1.T > s0.T ? clamp((this.rt - s0.T) / (s1.T - s0.T), 0, 1) : 1;
    for (const q of s1.A) {
      const a = G.actors[q[0]], p = s0.A[q[0]];
      if (a === G.player || !a) continue;
      if (!(q[9] & 1)) { a.alive = false; continue; }
      if (!a.alive) continue; // we already saw them die
      const ox = a.pos.x, oz = a.pos.z, jump = Math.hypot(q[1] - p[1], q[3] - p[3]) > 2.5;
      for (const [n, ax] of [[1, 'x'], [2, 'y'], [3, 'z']]) { a.pos[ax] = jump ? q[n] : lerp(p[n], q[n], k); a.vel[ax] = lerp(p[n + 3], q[n + 3], k); }
      a.yaw = p[7] + angDiff(p[7], q[7]) * k;
      a.pitch = lerp(p[8], q[8], k);
      const f = q[9];
      a.grounded = !!(f & 2); a.sprinting = !!(f & 4); a.tacT = clamp(a.tacT + (f & 128 ? dt : -dt) / 0.2, 0, 1); a.slideT = f & 8 ? 0.3 : 0; a.diveT = f & 16 ? 0.2 : 0; a.mantle = f & 32 ? {} : null;
      a.stance = STANCES[q[10]]; a.adsT = lerp(p[12], q[12], k); a.sprintT = lerp(p[13], q[13], k);
      a.cur = q[14]; a.reloadT = q[15]; a.meleeT = q[16]; a.height = q[18];
      a.throwing = q[17] < -1 ? null : { slot: f & 64 ? 'lethal' : 'tactical', type: a[f & 64 ? 'lethal' : 'tactical'].type, rel: q[17], t: 1 };
      a.phase += Math.min(0.5, Math.hypot(a.pos.x - ox, a.pos.z - oz)) * (a.sprinting ? 1.75 : 2.2);
      a.poseBlend(dt);
    }
    // thrown gear
    const live = new Set();
    for (const q of s1.P) {
      const p = s0.P.find((o) => o[0] === q[0]) || q;
      live.add(q[0]);
      let o = G.projectiles.find((n) => n.id === q[0]);
      if (!o) { o = { id: q[0], type: q[1], p: { x: q[2], y: q[3], z: q[4] }, v: { x: 0, y: 0, z: -1 }, t: 0 }; G.projectiles.push(o); G.fx.addProjectile(o); }
      const T = Math.max(s1.T - s0.T, 0.01);
      if (p !== q && dist3({ x: p[2], y: p[3], z: p[4] }, { x: q[2], y: q[3], z: q[4] }) > 0.01) o.v = { x: (q[2] - p[2]) / T, y: (q[3] - p[3]) / T, z: (q[4] - p[4]) / T };
      o.p.x = lerp(p[2], q[2], k); o.p.y = lerp(p[3], q[3], k); o.p.z = lerp(p[4], q[4], k);
      o.rest = !!q[5]; o.fuse = q[6]; o.t += dt;
    }
    for (let n = G.projectiles.length - 1; n >= 0; n--)
      if (!live.has(G.projectiles[n].id)) { G.fx.removeProjectile(G.projectiles[n]); G.projectiles.splice(n, 1); }
  }
}
