// Shared game state plus the small maths helpers every module uses.
export const G = {
  time: 0,
  actors: [],
  player: null,
  world: null,
  nav: null,
  map: null,
  match: null,
  fx: null,
  audio: null,
  hud: null,
  settings: null,
  online: null, // Host or Client session while playing with friends
  acting: null, // remote player whose commands the host is running right now
  mute: 0, // while > 0 the host does not broadcast effects
};
export const myTeam = () => G.player?.team ?? 0;

export const PI = Math.PI;
export const DEG = PI / 180;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const smooth = (a, b, x) => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randi = (n) => Math.floor(Math.random() * n);
export const pick = (arr) => arr[randi(arr.length)];
export const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randi(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
// small seeded generator, so host and client roll the same spread for the same shot
export const seeded = (s) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const angDiff = (from, to) => {
  let d = (to - from) % (2 * PI);
  if (d > PI) d -= 2 * PI;
  if (d < -PI) d += 2 * PI;
  return d;
};
// yaw 0 looks down -z, positive yaw turns left, positive pitch looks up
export const dirFrom = (yaw, pitch) => {
  const c = Math.cos(pitch);
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
};
export const dist2d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
