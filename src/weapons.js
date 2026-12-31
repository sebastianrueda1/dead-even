// All weapon balance lives here. Angles in degrees, times in seconds, distances in metres.
// dmg: [near, far], range: [start of falloff, end of falloff]
export const WEAPONS = {
  kestrel: {
    name: 'KESTREL 556', cls: 'Assault rifle', mode: 'auto', rpm: 720, dmg: [27, 20], range: [18, 34], head: 1.5,
    mag: 30, reserve: 60, reload: 1.9, ads: 0.23, sprintOut: 0.17, move: 0.95, adsMove: 0.62,
    hip: 2.6, aim: 0.1, bloom: 0.22, kick: [0.52, 0.2], zoom: 1.35, optic: 'dot',
    snd: { body: 135, crack: 1, tail: 0.5, len: 0.2, vol: 0.85 },
  },
  marrow: {
    name: 'MARROW 74', cls: 'Assault rifle', mode: 'auto', rpm: 590, dmg: [36, 27], range: [20, 36], head: 1.4,
    mag: 30, reserve: 60, reload: 2.2, ads: 0.26, sprintOut: 0.2, move: 0.93, adsMove: 0.58,
    hip: 3.0, aim: 0.12, bloom: 0.3, kick: [0.82, 0.34], zoom: 1.35, optic: 'iron',
    snd: { body: 105, crack: 1.1, tail: 0.65, len: 0.24, vol: 0.95 },
  },
  hornet: {
    name: 'HORNET 9', cls: 'Submachine gun', mode: 'auto', rpm: 860, dmg: [25, 15], range: [9, 20], head: 1.35,
    mag: 32, reserve: 64, reload: 1.6, ads: 0.17, sprintOut: 0.11, move: 1, adsMove: 0.78,
    hip: 1.7, aim: 0.22, bloom: 0.16, kick: [0.42, 0.28], zoom: 1.25, optic: 'holo',
    snd: { body: 190, crack: 0.75, tail: 0.3, len: 0.14, vol: 0.7 },
  },
  sable: {
    name: 'SABLE PDW', cls: 'Submachine gun', mode: 'auto', rpm: 1050, dmg: [21, 14], range: [10, 22], head: 1.35,
    mag: 40, reserve: 80, reload: 2.0, ads: 0.19, sprintOut: 0.13, move: 0.99, adsMove: 0.74,
    hip: 1.9, aim: 0.25, bloom: 0.13, kick: [0.4, 0.34], zoom: 1.25, optic: 'dot',
    snd: { body: 215, crack: 0.7, tail: 0.25, len: 0.12, vol: 0.65 },
  },
  breaker: {
    name: 'BREAKER 12', cls: 'Pump shotgun', mode: 'pump', rpm: 72, dmg: [19, 4], range: [5, 15], head: 1.15, pellets: 8,
    mag: 6, reserve: 18, reload: 0.52, shell: true, ads: 0.22, sprintOut: 0.15, move: 0.98, adsMove: 0.75,
    hip: 3.4, aim: 2.3, bloom: 0, kick: [3.4, 0.7], zoom: 1.15, optic: 'iron',
    snd: { body: 78, crack: 0.9, tail: 0.95, len: 0.34, vol: 1.1 },
  },
  longbow: {
    name: 'LONGBOW .338', cls: 'Sniper rifle', mode: 'bolt', rpm: 46, dmg: [120, 105], range: [40, 80], head: 2, leg: 0.75,
    mag: 5, reserve: 15, reload: 2.7, ads: 0.42, sprintOut: 0.26, move: 0.9, adsMove: 0.42,
    hip: 6.5, aim: 0, bloom: 0, kick: [4.2, 0.8], zoom: 4, optic: 'scope',
    snd: { body: 62, crack: 1.5, tail: 1.3, len: 0.42, vol: 1.2 },
  },
  ranger: {
    name: 'RANGER DMR', cls: 'Marksman rifle', mode: 'semi', rpm: 330, dmg: [51, 45], range: [25, 45], head: 2,
    mag: 14, reserve: 42, reload: 2.1, ads: 0.29, sprintOut: 0.21, move: 0.93, adsMove: 0.55,
    hip: 3.6, aim: 0.03, bloom: 0.5, kick: [1.6, 0.4], zoom: 2, optic: 'dot',
    snd: { body: 95, crack: 1.25, tail: 0.9, len: 0.28, vol: 1 },
  },
  anvil: {
    name: 'ANVIL MG', cls: 'Light machine gun', mode: 'auto', rpm: 640, dmg: [33, 27], range: [24, 40], head: 1.35,
    mag: 75, reserve: 75, reload: 4.1, ads: 0.36, sprintOut: 0.26, move: 0.87, adsMove: 0.45,
    hip: 3.8, aim: 0.16, bloom: 0.2, kick: [0.6, 0.36], zoom: 1.35, optic: 'holo',
    snd: { body: 98, crack: 1.05, tail: 0.7, len: 0.24, vol: 1 },
  },
  triad: {
    name: 'TRIAD BR', cls: 'Burst rifle', mode: 'burst', rpm: 950, burst: 3, burstGap: 0.19, dmg: [36, 27], range: [20, 36], head: 1.35,
    mag: 27, reserve: 54, reload: 1.95, ads: 0.24, sprintOut: 0.18, move: 0.95, adsMove: 0.6,
    hip: 2.8, aim: 0.08, bloom: 0.2, kick: [0.6, 0.18], zoom: 1.5, optic: 'dot',
    snd: { body: 125, crack: 1.1, tail: 0.5, len: 0.18, vol: 0.88 },
  },
  p9: {
    name: 'P9 SERVICE', cls: 'Pistol', mode: 'semi', rpm: 430, dmg: [30, 19], range: [10, 24], head: 1.5, pistol: true,
    mag: 15, reserve: 30, reload: 1.4, ads: 0.14, sprintOut: 0.08, move: 1.03, adsMove: 0.85,
    hip: 1.9, aim: 0.18, bloom: 0.5, kick: [1.0, 0.3], zoom: 1.15, optic: 'iron',
    snd: { body: 175, crack: 0.85, tail: 0.3, len: 0.15, vol: 0.72 },
  },
  judge: {
    name: 'WARDEN .44', cls: 'Revolver', mode: 'semi', rpm: 175, dmg: [58, 38], range: [14, 28], head: 1.75, pistol: true,
    mag: 6, reserve: 18, reload: 2.3, ads: 0.18, sprintOut: 0.1, move: 1.01, adsMove: 0.8,
    hip: 2.4, aim: 0.1, bloom: 1, kick: [3.1, 0.6], zoom: 1.2, optic: 'iron',
    snd: { body: 88, crack: 1.2, tail: 0.9, len: 0.28, vol: 1 },
  },
};
for (const [id, d] of Object.entries(WEAPONS)) d.id = id;

export const GEAR = {
  frag: { name: 'FRAG', desc: 'Hold to cook', fuse: 2.6 },
  sticky: { name: 'STICKY', desc: 'Clings to surfaces', fuse: 1.7 },
  knife: { name: 'THROWING KNIFE', desc: 'One hit, one kill' },
  flash: { name: 'FLASH', desc: 'Blinds on sight', fuse: 1.1 },
  smoke: { name: 'SMOKE', desc: 'Blocks sight for 9 s', fuse: 1.2 },
  stim: { name: 'STIM', desc: 'Restores 40 health' },
};

// Everyone in the match gets the same kit; it changes every two rounds.
export const LOADOUTS = [
  ['kestrel', 'p9', 'frag', 'flash'],
  ['hornet', 'judge', 'sticky', 'stim'],
  ['longbow', 'p9', 'knife', 'smoke'],
  ['breaker', 'judge', 'frag', 'flash'],
  ['marrow', 'p9', 'sticky', 'smoke'],
  ['ranger', 'p9', 'knife', 'flash'],
  ['sable', 'p9', 'frag', 'stim'],
  ['triad', 'judge', 'sticky', 'flash'],
  ['anvil', 'p9', 'knife', 'smoke'],
  ['judge', 'p9', 'knife', 'stim'],
];
