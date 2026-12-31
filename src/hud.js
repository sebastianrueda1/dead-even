// DOM heads-up display.
import * as THREE from 'three';
import { G, DEG, clamp, damp, dirFrom, myTeam } from './g.js';
import { WEAPONS, GEAR } from './weapons.js';
import { spreadOf } from './combat.js';
import { CAPTURE_TIME } from './match.js';
import { TAC_TIME, TAC_MIN } from './actor.js';

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const teamCls = (t) => (t === myTeam() ? 'ally' : 'enemy');
const VERB = { melee: 'KNIFED', knife: 'THROWING KNIFE', frag: 'FRAG', sticky: 'STICKY' };
const v3 = new THREE.Vector3();

export class HUD {
  constructor(icons) {
    this.icons = icons;
    this.cache = new Map();
    this.hits = [];
    this.lagHp = 100;
    this.hitT = 0;
    this.vig = 0;
  }

  set(node, key, val) { // skip redundant DOM writes
    const k = this.cache.get(node) || this.cache.set(node, {}).get(node);
    if (k[key] === val) return;
    k[key] = val;
    if (key === 'text') node.textContent = val;
    else if (key === 'cls') node.className = val;
    else if (key === 'src') node.src = val;
    else if (key.startsWith('--')) node.style.setProperty(key, val);
    else node.style[key] = val;
  }

  // ---- events
  hitmarker(head, kill) {
    this.hitT = kill ? 0.42 : 0.2;
    this.hitK = kill || (this.hitK && this.hitT > 0.3);
    $('#hit').setAttribute('class', kill ? 'kill' : head ? 'head' : '');
  }
  hurt(by, amount) {
    this.vig = Math.min(1, this.vig + amount / 55);
    if (!by || by === G.player) return;
    let h = this.hits.find((q) => q.by === by);
    if (!h) { h = { by, e: el('i') }; $('#dmg').append(h.e); this.hits.push(h); }
    h.t = 1.1; h.x = by.pos.x; h.z = by.pos.z;
  }
  pop(html, ms = 2100) {
    const d = el('div', '', html), box = $('#pops');
    box.append(d);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => d.remove(), ms);
  }
  feedText(t) { this.pop(`<em>${t}</em>`, 1500); }

  kill(v, by, info) {
    const row = el('div'), ic = WEAPONS[info.weapon] ? `<img src="${this.icons[info.weapon]}" alt="">` : `<em>${VERB[info.weapon] || ''}</em>`;
    row.innerHTML = `${by && by !== v ? `<span class="${teamCls(by.team)}">${by.name}</span>` : ''}${ic}${info.head ? '<em>HEADSHOT</em>' : ''}<span class="${teamCls(v.team)}">${v.name}</span>`;
    $('#feed').append(row);
    setTimeout(() => (row.style.opacity = 0), 5200);
    setTimeout(() => row.remove(), 5700);
    if (by === G.player && v !== by) this.pop(`Eliminated <b>${v.name}</b>${info.head ? '<em>Headshot</em>' : ''}`);
    if (v === G.player) this.pop(by && by !== v ? `Killed by <b>${by.name}</b><em>${by.health} HP left</em>` : 'You blew yourself up', 3000);
  }

  banner(title, sub, cls, ms) {
    const b = $('#banner');
    b.className = 'on ' + cls;
    $('h2', b).textContent = title;
    $('p', b).textContent = sub;
    clearTimeout(this.bt);
    if (ms) this.bt = setTimeout(() => b.classList.remove('on'), ms);
  }

  roundIntro(m, kit, fresh) {
    $('#pops').textContent = ''; $('#feed').textContent = '';
    this.hits.forEach((h) => h.e.remove()); this.hits = [];
    this.vig = 0; this.lagHp = 100; this.cd = -1;
    const card = (i) => {
      const w = WEAPONS[kit[i]], g = GEAR[kit[i]];
      return w ? `<div><img src="${this.icons[kit[i]]}" alt=""><b>${w.name}</b><small>${w.cls}</small></div>` : `<div><b>${g.name}</b><small>${g.desc}</small></div>`;
    };
    $('#kit').innerHTML = kit.map((_, i) => card(i)).join('');
    $('#kit').classList.add('on');
    this.intro = fresh ? 'New loadout, same for everyone' : 'Same loadout, last round with it';
  }
  roundLive() { $('#kit').classList.remove('on'); this.banner('Fight', '', '', 900); }
  overtime() { this.banner('Overtime', 'Capture the flag or wipe them out', 'hot', 2200); }
  roundEnd(m) {
    const w = m.winner;
    this.banner(w < 0 ? 'Draw' : w === myTeam() ? 'Round won' : 'Round lost', m.reason === 'Enemy eliminated' && w !== myTeam() ? 'Your team was eliminated' : m.reason, w < 0 ? '' : teamCls(w));
  }

  table() {
    const rows = [...G.actors].sort((a, b) => (a.team - b.team) * (myTeam() ? -1 : 1) || b.stats.damage - a.stats.damage).map((a) => {
      const s = a.stats;
      return `<tr class="${teamCls(a.team)}${a === G.player ? ' me' : ''}"><td>${a.name}</td><td>${s.kills}</td><td>${s.deaths}</td><td>${Math.round(s.damage)}</td><td>${s.shots ? Math.round((100 * s.hits) / s.shots) : 0}%</td><td>${s.captures}</td></tr>`;
    }).join('');
    return `<table><tr><th>Player</th><th>Kills</th><th>Deaths</th><th>Damage</th><th>Accuracy</th><th>Captures</th></tr>${rows}</table>`;
  }
  matchOver(m) { this.onOver?.(m, `<div class="pips">${m.history.map((h) => `<i class="${h === myTeam() ? 'w' : h < 0 ? 'd' : ''}"></i>`).join('')}</div>${this.table()}`); }

  scoreboard(on) {
    const b = $('#board');
    if (on) b.innerHTML = this.table();
    b.classList.toggle('on', on);
  }

  // ---- per frame
  project(x, y, z, cam) {
    v3.set(x, y, z).project(cam);
    return { x: (v3.x * 0.5 + 0.5) * innerWidth, y: (-v3.y * 0.5 + 0.5) * innerHeight, behind: v3.z > 1 };
  }

  update(dt, cam) {
    const p = G.player, m = G.match;
    if (!p || !m) return;
    const s = this.set.bind(this);

    // top bar
    const clock = $('#clock'), t = Math.max(0, m.clock);
    s($('span', clock), 'text', t < 10 && m.damageOn ? t.toFixed(1) : `0:${String(Math.ceil(t)).padStart(2, '0')}`);
    s($('small', clock), 'text', m.state === 'ot' ? 'OVERTIME' : `ROUND ${Math.max(1, m.round)}`);
    s(clock, 'cls', m.state === 'ot' ? 'ot' : t < 10 && m.state === 'live' ? 'low' : '');
    for (const tm of [0, 1]) {
      const side = $(`.side.${teamCls(tm)}`), h = m.health(tm);
      s($(`.score.${teamCls(tm)}`), 'text', m.score[tm]);
      s($('.tb i', side), 'transform', `scaleX(${h / 200})`);
      s($('.thp', side), 'text', h);
      const key = G.actors.filter((a) => a.team === tm).map((a) => a.name + a.alive).join();
      if (this['n' + tm] !== key) {
        this['n' + tm] = key;
        $('.names', side).innerHTML = G.actors.filter((a) => a.team === tm).map((a) => `<span class="${a.alive ? '' : 'dead'}">${a.name}</span>`).join('');
      }
    }

    // health and weapon
    const hp = Math.ceil(p.health), hb = $('#hp');
    s(hb, 'cls', hp <= 35 ? 'low' : '');
    s($('b', hb), 'text', hp);
    this.lagHp = damp(this.lagHp, hp, 3, dt);
    s($('.bar i', hb), 'transform', `scaleX(${hp / 100})`);
    s($('.bar .lag', hb), 'transform', `scaleX(${Math.max(this.lagHp, hp) / 100})`);
    const w = p.wep, gun = $('#gun'), am = $('.ammo', gun);
    s($('img', gun), 'src', this.icons[w.def.id]);
    s($('b', am), 'text', w.mag); s($('span', am), 'text', w.reserve);
    s(am, 'cls', w.mag <= w.def.mag * 0.25 ? 'ammo low' : 'ammo');
    s($(':scope > small', gun), 'text', w.def.name);
    const [ge, gt] = gun.querySelectorAll('.gear span');
    s(ge, 'text', GEAR[p.lethal.type].name); s(ge, 'cls', p.lethal.count ? '' : 'used');
    s(gt, 'text', GEAR[p.tactical.type].name); s(gt, 'cls', p.tactical.count ? '' : 'used');
    for (const q of [hb, gun]) s(q, 'opacity', p.alive ? 1 : 0);

    const rn = $('#run');
    s(rn, 'opacity', p.alive && (p.sprinting || p.tac < TAC_TIME) ? 1 : 0);
    s(rn, 'cls', p.tacOn ? 'on' : p.tac < TAC_MIN ? 'wait' : '');
    s($('span', rn), 'text', p.tacOn ? 'Tactical run' : p.sprinting ? 'Running' : '');
    s($('i', rn), 'transform', `scaleX(${(p.tac / TAC_TIME).toFixed(3)})`);

    // crosshair
    const cross = $('#cross'), show = p.alive && p.adsT < 0.55 && p.sprintT < 0.6 && !p.mantle;
    s(cross, 'display', show ? '' : 'none');
    if (show) {
      const px = (Math.tan(spreadOf(p) * DEG) / Math.tan((cam.fov * DEG) / 2)) * (innerHeight / 2);
      this.gap = damp(this.gap || 10, px, 22, dt);
      s(cross, '--g', this.gap.toFixed(1) + 'px');
      const o = [p.pos.x, p.eyeY, p.pos.z], d = dirFrom(p.yaw, p.pitch), wall = G.world.ray(...o, ...d, 80, 'see');
      const foe = G.actors.some((a) => a.alive && a.team !== p.team && a.rayHit(o, d, wall ? wall.t : 80) && G.world.los(...o, a.pos.x, a.eyeY, a.pos.z));
      s(cross, 'cls', foe ? 'foe' : '');
    }
    s($('#scope'), 'display', G.view.scoped && p.alive ? 'block' : 'none');

    this.hitT = Math.max(0, this.hitT - dt);
    s($('#hit'), 'opacity', clamp(this.hitT * 7, 0, 1));
    s($('#hit'), 'transform', `scale(${1 + this.hitT * 1.6})`);

    // damage direction
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      h.t -= dt;
      if (h.t <= 0) { h.e.remove(); this.hits.splice(i, 1); continue; }
      const a = Math.atan2(-(h.x - p.pos.x), -(h.z - p.pos.z));
      h.e.style.transform = `rotate(${(p.yaw - a) / DEG}deg)`;
      h.e.style.opacity = Math.min(1, h.t * 1.6);
    }
    this.vig = damp(this.vig, 0, 3.2, dt);
    s($('#vignette'), 'opacity', p.alive ? clamp(this.vig + (hp < 35 ? 0.28 + Math.sin(G.time * 5) * 0.07 : 0), 0, 1).toFixed(2) : 0);
    s($('#flash'), 'opacity', p.alive ? clamp(p.flash / 1.5, 0, 1).toFixed(2) : 0);

    // prompts
    let pr = '';
    if (p.alive && m.damageOn) {
      if (p.reloadT > 0) pr = 'Reloading';
      else if (w.mag === 0) pr = w.reserve ? 'Press R to reload' : 'Empty. Press 2 for your sidearm';
      else if (w.mag <= w.def.mag * 0.2 && w.reserve && w.def.mag > 6) pr = 'Low ammo';
      if (p.throwing?.type === 'frag' && p.throwing.rel < 0) pr = `Fuse ${Math.max(0, GEAR.frag.fuse - p.throwing.t).toFixed(1)}`;
    }
    s($('#prompt'), 'text', pr);

    // countdown
    if (m.state === 'pre') {
      const n = Math.max(1, Math.ceil(m.t));
      if (n !== this.cd) { this.cd = n; this.banner(String(n), this.intro, '', 0); }
    } else if (m.state === 'live' && this.cd > 0) this.cd = -1;

    // overtime
    const cap = $('#cap'), fm = $('#flagmark');
    s(cap, 'display', m.flagOn ? 'block' : 'none');
    s(fm, 'display', 'none');
    if (m.flagOn) {
      s(cap, 'color', m.contested ? 'var(--hot)' : m.capTeam >= 0 && m.capTeam !== myTeam() ? 'var(--enemy)' : 'var(--ally)');
      s($('.p', cap), 'strokeDasharray', `${((100 * m.capture) / CAPTURE_TIME).toFixed(1)} 100`);
      s($('span', cap), 'text', m.contested ? 'Contested' : m.capture > 0 ? (m.capTeam === myTeam() ? 'Capturing' : 'Enemy capturing') : 'Capture the flag');
      const q = this.project(m.flag.x, m.flag.y + 2.9, m.flag.z, cam), d = Math.hypot(p.pos.x, p.pos.z);
      if (!q.behind && d > 2.5) {
        s(fm, 'display', 'block');
        fm.style.transform = `translate(${clamp(q.x, 30, innerWidth - 30)}px,${clamp(q.y, 250, innerHeight - 160)}px) translate(-50%,-100%)`;
        s($('span', fm), 'text', Math.round(d) + ' m');
      }
    }

    // teammate tag
    const mate = G.actors.find((a) => a.team === p.team && a !== p), mt = $('#mate');
    let vis = false;
    if (mate?.alive && G.view.watching !== mate && !G.view.scoped) {
      const q = this.project(mate.pos.x, mate.pos.y + mate.height + 0.22, mate.pos.z, cam);
      if (!q.behind && q.x > 0 && q.x < innerWidth) {
        vis = true;
        mt.style.transform = `translate(${q.x}px,${q.y}px) translate(-50%,-100%)`;
        mt.style.opacity = p.adsT > 0.5 ? 0.4 : 0.9;
        s($('span', mt), 'text', `${mate.name} ${Math.ceil(mate.health)}`);
      }
    }
    s(mt, 'display', vis ? 'block' : 'none');
    const sp = $('#spec');
    s($('#net'), 'text', G.online?.client ? `${Math.round(G.online.ping)} ms` : G.online ? 'Hosting' : '');
    s(sp, 'text', G.view.watching ? `Watching ${G.view.watching.name}` : '');
  }
}

// Side-on silhouettes of every gun, rendered once at load
export function renderIcons(renderer, makeGun) {
  const out = {}, scene = new THREE.Scene(), W = 560, H = 190;
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: '#e9e4d6' });
  const size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio(), tm = renderer.toneMapping;
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  for (const id in WEAPONS) {
    const g = makeGun(id).group;
    scene.add(g);
    const b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const h = Math.max(s.y, (s.z * H) / W) * 0.53, w = (h * W) / H;
    const cam = new THREE.OrthographicCamera(-w, w, h, -h, 0.01, 10);
    cam.position.set(c.x + 3, c.y, c.z);
    cam.lookAt(c);
    renderer.render(scene, cam);
    const src = renderer.domElement, cut = document.createElement('canvas');
    const pw = Math.min(W, Math.ceil((s.z / (2 * w)) * W) + 6);
    cut.width = pw; cut.height = H;
    cut.getContext('2d').drawImage(src, (W - pw) / 2, 0, pw, H, 0, 0, pw, H);
    out[id] = cut.toDataURL();
    scene.remove(g);
  }
  renderer.toneMapping = tm;
  renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y, false);
  return out;
}
