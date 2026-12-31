// Boot, input, menus and the frame loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { G, clamp, shuffle } from './g.js';
import { MAPS, buildMap } from './maps.js';
import { Nav } from './nav.js';
import { Actor, separate, TAC_MIN } from './actor.js';
import { updateWeapon, updateProjectiles } from './combat.js';
import { Brain, SKILL } from './bots.js';
import { Match } from './match.js';
import { Soldier, buildSoldiers } from './soldier.js';
import { FX } from './fx.js';
import { Audio3D } from './audio.js';
import { View } from './view.js';
import { HUD, renderIcons } from './hud.js';
import { makeGun } from './guns.js';
import { installBroadcast } from './online.js';
import { Lobby } from './lobby.js';

const $ = (s, r = document) => r.querySelector(s);
const DEBUG = new URLSearchParams(location.search).has('debug');
const SAVE = 'dead-even';
const DEFAULTS = { sens: 1, adsSens: 1, fov: 100, volume: 0.7, scale: 100, shadows: true, invert: false, autoSprint: false, name: '', map: 'foundry', skill: 'regular' };
let saved = {};
try { saved = JSON.parse(localStorage.getItem(SAVE)) || {}; } catch { /* first run or storage blocked */ }
const S = (G.settings = { ...DEFAULTS, ...saved });
if (!MAPS[S.map]) S.map = DEFAULTS.map;
if (!SKILL[S.skill]) S.skill = DEFAULTS.skill;
const save = () => { try { localStorage.setItem(SAVE, JSON.stringify(S)); } catch { /* not persisted */ } };

// ---------------------------------------------------------------- renderer
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', alpha: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const icons = renderIcons(renderer, makeGun);
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, 1, 0.05, 600);
const view = (G.view = new View(camera));
G.fx = new FX(scene);
G.audio = new Audio3D();
G.audio.vol = S.volume;
G.hud = new HUD(icons);
G.projectiles = [];
installBroadcast();

const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const gunPass = new RenderPass(view.scene, view.vcam);
gunPass.clear = false;
gunPass.clearDepth = true;
composer.addPass(gunPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.55, 1.05);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, dead: { value: 0 }, time: { value: 0 } },
  vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float dead,time; varying vec2 u;
    void main(){ vec3 c=texture2D(tDiffuse,u).rgb; float l=dot(c,vec3(.3,.59,.11));
      c=mix(vec3(l),c,mix(.94,.2,dead)); c=mix(c,c*c*(3.-2.*c),.3);
      c+=vec3(-.008,.0,.012)*(1.-l)+vec3(.012,.004,-.01)*l;
      vec2 p=u-.5; c*=1.-dot(p,p)*.42;
      c+=(fract(sin(dot(u*vec2(917.,613.)+time,vec2(12.9898,78.233)))*43758.5453)-.5)*.016;
      gl_FragColor=vec4(c,1.); }`,
});
composer.addPass(grade);

function resize() {
  const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio, 2) * (S.scale / 100);
  renderer.setPixelRatio(r); renderer.setSize(w, h, false);
  composer.setPixelRatio(r); composer.setSize(w, h);
  camera.aspect = view.vcam.aspect = w / h;
  camera.updateProjectionMatrix(); view.vcam.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- map and match
let built = null;
function loadMap(id) {
  if (built?.id === id) return;
  if (built) {
    scene.remove(built.group);
    built.group.traverse((o) => { o.geometry?.dispose(); o.shadow?.map?.dispose(); });
    built.env.dispose();
  }
  built = G.map = buildMap(id, renderer);
  G.world = built.world;
  G.nav = new Nav(built.world);
  scene.add(built.group);
  scene.environment = built.env;
  scene.environmentIntensity = built.def.night ? 0.7 : built.def.indoor ? 0.5 : 0.55;
  scene.fog = new THREE.Fog(...built.def.fog);
  renderer.toneMappingExposure = built.def.exposure;
  built.group.traverse((o) => { if (o.isDirectionalLight) o.castShadow = S.shadows; });
  view.setMap(built);
}

const NAMES = ['Ruiz', 'Okafor', 'Lindqvist', 'Tanaka', 'Voss', 'Hale', 'Mbeki', 'Kovac', 'Dray', 'Sorel', 'Aziz', 'Pike', 'Moreau', 'Castellan'];
let mode = 'menu', paused = false;

function clearActors() {
  for (const a of G.actors) if (a.rig) scene.remove(a.rig.root);
  G.actors = [];
  G.player = null;
}

const botNames = () => shuffle(NAMES).slice(0, 4);

// players: [{ id, name, team }]; setup(actor) attaches a bot brain or a remote player
function begin({ map, players, you }, setup) {
  loadMap(map);
  clearActors();
  G.fx.clearRound();
  G.actors = players.map((p) => new Actor(p.id, p.name, p.team, p.id === you));
  G.player = G.actors[you];
  for (const a of G.actors) {
    a.rig = new Soldier(a, scene);
    if (!a.isPlayer) setup(a);
  }
  if (DEBUG && window.DE?.autoplay) G.player.brain = new Brain(G.player, S.skill);
  G.time = 0;
  mode = 'game';
  paused = false;
  G.match = new Match(!!G.online?.client);
  document.body.classList.remove('menu');
  closePanel();
  G.audio.start();
  capture();
}

function startMatch() {
  const n = botNames();
  begin({ map: S.map, you: 0, players: ['You', n[0], n[1], n[2]].map((name, id) => ({ id, name, team: id < 2 ? 0 : 1 })) }, (a) => {
    a.brain = new Brain(a, a.team === 0 && S.skill === 'recruit' ? 'regular' : S.skill);
  });
}

function toMenu() {
  mode = 'menu';
  paused = false;
  if (G.online) { const o = G.online; G.online = null; o.close(); }
  G.match = null;
  G.fx.clearRound();
  G.world.smokes.length = 0;
  for (const q of G.projectiles) G.fx.removeProjectile(q);
  G.projectiles.length = 0;
  clearActors();
  closePanel();
  document.body.classList.add('menu');
  document.exitPointerLock?.();
}

// ---------------------------------------------------------------- input
const keys = new Set(), once = {};
let run = 0, still = 0, wasTac = false, runEpoch = 0; // run: 0 walk, 1 run, 2 tactical run
let mouseL = false, mouseR = false;
const locked = () => document.pointerLockElement === canvas;

// Grab the mouse, then let the match run. Browsers refuse a new lock for about a
// second after Esc, so keep the match frozen and retry before giving up.
async function capture() {
  if (DEBUG) { paused = false; return; }
  paused = true;
  if (G.online && !navigator.userActivation?.isActive) { pause(); return; } // needs a click first
  for (let n = 0; n < 5; n++) {
    try { await canvas.requestPointerLock(n % 2 ? undefined : { unadjustedMovement: true }); } catch { /* retry */ }
    await new Promise((ok) => setTimeout(ok, locked() ? 0 : 350));
    if (mode !== 'game') return;
    if (locked()) { paused = false; return; }
  }
  pause();
}
document.addEventListener('pointerlockchange', () => { if (!locked() && mode === 'game' && G.match?.state !== 'over') pause(); });
addEventListener('blur', () => { keys.clear(); mouseL = mouseR = false; if (mode === 'game' && G.match?.state !== 'over' && !DEBUG) pause(); });

addEventListener('mousemove', (e) => {
  if (!locked() || mode !== 'game' || paused || !G.player.alive) return;
  const p = G.player, z = view.zoomed || 1, k = 0.0021 * S.sens * (p.adsT > 0.5 ? S.adsSens / z : 1);
  // ignore the occasional huge spike some browsers report
  const dx = clamp(e.movementX, -400, 400), dy = clamp(e.movementY, -400, 400);
  p.yaw -= dx * k;
  const before = p.pitch;
  p.pitch = clamp(p.pitch - dy * k * (S.invert ? -1 : 1), -1.5, 1.5);
  if (p.pitch < before) p.recover = Math.max(0, p.recover - (before - p.pitch)); // manual recoil control counts
});
addEventListener('mousedown', (e) => {
  if (mode !== 'game' || paused) return;
  if (e.button === 0) mouseL = true;
  if (e.button === 2) mouseR = true;
  if (e.button === 3 || e.button === 4) { e.preventDefault(); once.melee = true; }
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouseL = false; if (e.button === 2) mouseR = false; if (e.button > 2) e.preventDefault(); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', () => { if (mode === 'game' && !paused && G.player) once.swap = 1 - G.player.cur; }, { passive: true });
addEventListener('keydown', (e) => {
  if (mode !== 'game' || paused) return;
  if (['Tab', 'Space', 'KeyF', 'KeyR', 'KeyG', 'KeyS', 'KeyD', 'Slash', 'Quote'].includes(e.code) || e.altKey) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  switch (e.code) {
    case 'ShiftLeft': case 'ShiftRight': pressRun(); break;
    case 'KeyC': case 'ControlLeft': once.crouch = true; break;
    case 'KeyX': case 'KeyZ': once.dive = true; break;
    case 'KeyR': once.reload = true; break;
    case 'KeyV': case 'KeyF': once.melee = true; break;
    case 'Digit1': once.swap = 0; break;
    case 'Digit2': once.swap = 1; break;
    case 'Tab': G.hud.scoreboard(true); break;
  }
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Tab') G.hud.scoreboard(false); });
addEventListener('beforeunload', (e) => { if (mode === 'game' && !DEBUG && G.match?.state !== 'over') e.preventDefault(); });

// Shift: walk -> run -> tactical run -> walk
function pressRun() {
  const p = G.player;
  if (!p?.alive) return;
  if (run === 0) run = 1;
  else if (run === 1) { if (p.tac >= TAC_MIN) run = 2; } // still catching breath: keep running
  else run = 0;
}

function readInput(dt) {
  const p = G.player, i = p.input, k = (c) => (keys.has(c) ? 1 : 0);
  p.clearInput();
  i.fwd = k('KeyW') - k('KeyS'); i.side = k('KeyD') - k('KeyA');
  i.jump = !!k('Space');
  i.fire = mouseL; i.ads = mouseR;
  i.lethal = !!k('KeyG'); i.tactical = !!k('KeyQ');
  Object.assign(i, once);
  for (const q in once) delete once[q];

  // running switches off when you stop, shoot, aim, or drop to the ground
  still = i.fwd || i.side ? 0 : still + dt;
  if (S.autoSprint && run === 0 && i.fwd > 0) run = 1;
  if (still > 0.15 || i.fire || i.ads || i.dive || (i.crouch && !p.sprinting) || runEpoch !== G.match.epoch) run = 0;
  if (run === 2 && wasTac && !p.tacOn && p.sprinting) run = 1; // out of breath
  wasTac = p.tacOn;
  runEpoch = G.match.epoch;
  i.sprint = run > 0;
  i.tac = run === 2;
}

// ---------------------------------------------------------------- simulation
function tick(dt) {
  const m = G.match;
  if (G.online?.client) { G.online.tick(dt, readInput); return; }
  G.time += dt;
  m.update(dt);
  if (m.state === 'over') { G.online?.afterTick(dt); return; }
  for (const a of G.actors) {
    if (a.net && !a.brain) { G.online.runRemote(a, dt); continue; }
    if (!a.alive) continue;
    if (a.brain) a.brain.think(dt, m.damageOn);
    else readInput(dt);
    a.move(dt, m.frozen);
    if (!a.alive) continue;
    const act = () => updateWeapon(a, dt, m.frozen || m.state === 'end');
    if (G.online && a.isPlayer) G.online.rewind(a, G.time - 0.02, act, true); // match the smoothing on remote players
    else act();
  }
  separate(G.actors);
  updateProjectiles(dt);
  G.online?.afterTick(dt);
}

let last = performance.now(), menuA = 0.6;
const fwd = new THREE.Vector3(), up = new THREE.Vector3();

function present(dt) {
  if (mode === 'game' && G.match.epoch) { // a friend's copy waits for the host's first round
    for (const a of G.actors) {
      a.rig.update(dt);
      a.rig.visible = a.alive ? !a.isPlayer : !!a.rig.rag;
    }
    view.update(dt, G.player, S.fov);
    G.fx.update(dt, camera, canvas.height);
    G.hud.update(dt, camera);
    grade.uniforms.dead.value += ((G.player.alive ? 0 : 1) - grade.uniforms.dead.value) * Math.min(1, dt * 3);
    camera.updateMatrixWorld();
    camera.getWorldDirection(fwd);
    G.audio.listen(camera.position, fwd, up.set(0, 1, 0).applyQuaternion(camera.quaternion));
  } else {
    menuA += dt * 0.045;
    view.holder.visible = view.flash.visible = false;
    camera.position.set(Math.cos(menuA) * 17.5, built.def.indoor ? 4.2 : 6.6, Math.sin(menuA) * 9.4);
    camera.lookAt(Math.cos(menuA + 2.6) * 4, 0.8, Math.sin(menuA + 2.6) * 3);
    camera.fov = 58;
    camera.updateProjectionMatrix();
    G.fx.update(dt, camera, canvas.height);
    grade.uniforms.dead.value = 0;
  }
  for (const f of built.anim) f(performance.now() / 1000);
  grade.uniforms.time.value = (performance.now() % 1000) / 1000;
  composer.render(dt);
}

// Move the game forward to `now`
function advance(now) {
  const raw = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (mode !== 'game') return raw;
  if (paused && !G.online) return 0; // online matches carry on behind the menu
  const dt = raw * G.match.slowmo;
  // split long frames so nothing tunnels
  for (let left = dt; left > 1e-5; ) { const s = Math.min(left, 1 / 40); tick(s); left -= s; if (mode !== 'game' || G.match.state === 'over') break; }
  return dt;
}

function frame(now) {
  requestAnimationFrame(frame);
  if (DEBUG && window.DE?.manual) return;
  present(advance(now));
}

// Browsers stop drawing hidden tabs. If the host tabs out, a worker keeps their match running.
const ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 16)'], { type: 'text/javascript' })));
ticker.onmessage = () => { if (document.hidden && G.online && !G.online.client && mode === 'game' && !window.DE?.manual) advance(performance.now()); };

// ---------------------------------------------------------------- panels
const panel = $('#panel');
function openPanel(title, body, acts, cls = '') {
  $('h2', panel).textContent = title;
  $('h2', panel).className = cls;
  const b = $('.body', panel);
  if (typeof body === 'string') b.innerHTML = body; else b.replaceChildren(body);
  $('.acts', panel).replaceChildren(...acts.map(([label, fn, main]) => {
    const q = document.createElement('button');
    q.textContent = label; if (main) q.className = 'main';
    q.onclick = () => { G.audio.uiClick(); fn(); };
    return q;
  }));
  panel.hidden = false;
  $('.acts button', panel)?.focus();
}
const closePanel = () => { panel.hidden = true; };

function pause() {
  if (mode !== 'game' || G.match?.state === 'over') return;
  paused = true;
  keys.clear(); mouseL = mouseR = false;
  G.hud.scoreboard(false);
  const on = !!G.online;
  openPanel(on ? 'Match menu' : 'Paused', `<p class="note" style="margin:0">${on ? 'The match keeps going while this is open.' : 'The match is frozen until you come back.'}</p>`, [
    [on ? 'Play' : 'Resume', () => { closePanel(); G.audio.start(); capture(); }, true],
    ['Settings', () => settingsPanel(pause)], ['Controls', () => keysPanel(pause)], ['Leave match', toMenu],
  ]);
}

function settingsPanel(back) {
  const box = document.createElement('div');
  const row = (label, key, min, max, step, fmt = (v) => v) => {
    const l = document.createElement('label');
    l.className = 'set';
    l.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${S[key]}"><output>${fmt(S[key])}</output>`;
    $('input', l).oninput = (e) => { S[key] = +e.target.value; $('output', l).textContent = fmt(S[key]); apply(key); };
    box.append(l);
  };
  const chk = (label, key) => {
    const l = document.createElement('label');
    l.className = 'set';
    l.innerHTML = `<span>${label}</span><input type="checkbox" ${S[key] ? 'checked' : ''}>`;
    $('input', l).onchange = (e) => { S[key] = e.target.checked; apply(key); };
    box.append(l);
  };
  const apply = (key) => {
    if (key === 'volume') G.audio.setVolume(S.volume);
    if (key === 'scale') resize();
    if (key === 'shadows') built.group.traverse((o) => { if (o.isDirectionalLight) o.castShadow = S.shadows; });
    save();
  };
  row('Mouse sensitivity', 'sens', 0.1, 4, 0.05, (v) => v.toFixed(2));
  row('Aiming sensitivity', 'adsSens', 0.2, 2, 0.05, (v) => v.toFixed(2));
  row('Field of view', 'fov', 80, 120, 1);
  row('Volume', 'volume', 0, 1, 0.05, (v) => Math.round(v * 100) + '%');
  row('Render scale', 'scale', 50, 100, 5, (v) => v + '%');
  chk('Shadows', 'shadows'); chk('Always run (Shift for tactical run)', 'autoSprint'); chk('Invert mouse', 'invert');
  openPanel('Settings', box, [['Done', back, true]]);
}

function keysPanel(back) {
  const K = [['Move', 'W A S D'], ['Run on / off', 'Shift'], ['Tactical run', 'Shift again'], ['Jump / climb', 'Space'], ['Crouch', 'C'], ['Slide', 'C while running'], ['Dive to prone', 'X while running'], ['Go prone', 'X'], ['Fire', 'Left mouse'], ['Aim', 'Right mouse'], ['Reload', 'R'], ['Swap weapon', '1, 2 or wheel'], ['Lethal', 'G'], ['Tactical', 'Q'], ['Melee', 'V or F'], ['Scoreboard', 'Tab'], ['Pause', 'Esc']];
  openPanel('Controls', `<div class="keys">${K.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div><p class="note">Tactical run is your fastest speed. It lasts about three seconds, then you drop back to a normal run while it recharges. A slide from a tactical run goes further. Jump out of a slide to keep your speed. Hold Space against a ledge to climb it. If time runs out, a flag appears in the middle: hold it for three seconds to win.</p>`, [['Done', back, true]]);
}

G.hud.onOver = (m, html) => {
  document.exitPointerLock?.();
  const me = G.player.team, won = m.score[me] > m.score[1 - me];
  const o = G.online, leave = ['Leave', toMenu];
  if (o?.client) html += '<p class="note">Waiting for the host to start another match.</p>';
  openPanel(`${won ? 'Victory' : 'Defeat'}  ${m.score[me]}\u2013${m.score[1 - me]}`, html,
    !o ? [['Play again', startMatch, true], ['Main menu', toMenu]]
      : o.client ? [leave] : [['Play again', () => o.start(botNames()), true], ['Back to room', () => o.toLobby()], leave], won ? 'ally' : 'enemy');
};

// Clear the match but stay connected, ready for the room screen
function leaveMatch() {
  const o = G.online;
  G.online = null;
  toMenu();
  G.online = o;
}
const lobby = new Lobby({ open: openPanel, close: closePanel, save, begin, leave: leaveMatch, quit: toMenu, botNames });

function radio(box, items, key, onpick) {
  box.replaceChildren(...items.map(([id, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', S[key] === id);
    b.onclick = () => {
      S[key] = id;
      save();
      for (const q of box.children) q.setAttribute('aria-checked', q === b);
      G.audio.start(); G.audio.uiClick();
      onpick?.();
    };
    return b;
  }));
}
const pickMap = () => { $('#blurb').textContent = MAPS[S.map].blurb; requestAnimationFrame(() => loadMap(S.map)); };
radio($('#maps'), Object.entries(MAPS).map(([k, v]) => [k, v.name]), 'map', pickMap);
radio($('#skills'), Object.keys(SKILL).map((k) => [k, k[0].toUpperCase() + k.slice(1)]), 'skill');
$('#play').onclick = startMatch;
$('#friends').onclick = () => { G.audio.start(); lobby.start(); };
$('#openset').onclick = () => settingsPanel(closePanel);
$('#openkeys').onclick = () => keysPanel(closePanel);

$('#blurb').textContent = MAPS[S.map].blurb;
resize();
loadMap(S.map);
requestAnimationFrame(frame);
// sculpt the soldiers piece by piece so the page stays responsive
for (const part of buildSoldiers()) if (part) await new Promise((ok) => setTimeout(ok));
$('#play').disabled = $('#friends').disabled = false;
$('#play').textContent = 'Play';
if (new URLSearchParams(location.search).has('join')) lobby.start();

if (DEBUG) window.DE = { G, S, THREE, tick, present, startMatch, toMenu, lobby, advance, loadMap, renderer, composer, scene, camera, view, once, keys, manual: false, autoplay: false, mouse: (l, r) => { mouseL = l; mouseR = r; } };
