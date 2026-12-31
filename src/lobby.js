// "Play with friends" screens: create or join a room, pick seats, start.
import { G } from './g.js';
import { MAPS } from './maps.js';
import { SKILL } from './bots.js';
import { Host, Client, cleanName } from './online.js';
import { openRoom, joinRoom, cleanCode } from './transport.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// lets someone who drops out come back to the same seat
const token = () => {
  try {
    let t = sessionStorage.getItem('dead-even-seat');
    if (!t) sessionStorage.setItem('dead-even-seat', (t = crypto.randomUUID()));
    return t;
  } catch { return crypto.randomUUID(); }
};

// ui: { open(title, body, actions), close(), save(), begin(info, setup), leave(), quit(), botNames() }
export class Lobby {
  constructor(ui) {
    this.ui = ui;
    this.code = '';
    this.busy = 0;
    this.hooks = {
      lobby: (v) => { this.v = v; if (!v.playing) this.draw(); },
      begin: (info, setup) => ui.begin(info, setup),
      leave: () => ui.leave(),
      lost: (msg) => { this.end(); this.start(msg); },
    };
  }

  // Leave whatever we're in and go back to the menu
  end() {
    this.busy++;
    const s = G.online;
    G.online = null;
    s?.close();
    this.ui.quit();
  }

  start(error = '', code = cleanCode(new URLSearchParams(location.search).get('join'))) {
    const S = G.settings;
    const name = el('input', { type: 'text', maxLength: 14, value: S.name || '', placeholder: 'Your name', autocomplete: 'off' });
    const join = el('input', { type: 'text', maxLength: 6, value: code, placeholder: 'ABC123', autocomplete: 'off', className: 'code' });
    join.oninput = () => { join.value = cleanCode(join.value); };
    const keep = () => { S.name = cleanName(name.value); this.ui.save(); };
    const doJoin = () => { keep(); if (cleanCode(join.value).length < 6) { this.start('Enter the six-character code from your friend.', join.value); return; } this.join(cleanCode(join.value)); };
    join.onkeydown = (e) => { if (e.key === 'Enter') doJoin(); };
    const body = el('div', {},
      el('label', { className: 'field' }, el('span', { textContent: 'Your name' }), name),
      el('label', { className: 'field' }, el('span', { textContent: 'Join with a code' }), join),
      el('p', { className: 'note', textContent: 'To play together, one person creates a room and shares its code. That person\u2019s browser runs the match, so pick whoever has the best connection. Players connect directly, which means they can see each other\u2019s internet address: play with people you trust.' }));
    if (error) body.prepend(el('p', { className: 'error', textContent: error }));
    this.ui.open('Play with friends', body, code
      ? [['Join room', doJoin, true], ['Create a room', () => { keep(); this.create(); }], ['Back', () => this.ui.close()]]
      : [['Create a room', () => { keep(); this.create(); }, true], ['Join room', doJoin], ['Back', () => this.ui.close()]]);
    if (!S.name) name.focus(); else if (code.length === 6 || !code) name.blur();
  }

  wait(text) { this.ui.open(text, el('p', { className: 'note', textContent: 'This can take a few seconds.' }), [['Cancel', () => { this.busy++; this.start(); }]]); }

  async create() {
    const turn = ++this.busy;
    this.wait('Opening a room');
    try {
      const host = new Host(this.hooks, G.settings.name, token());
      const room = await openRoom((link) => host.accept(link));
      if (turn !== this.busy) { room.close(); return; }
      host.room = room;
      this.code = room.code;
      G.online = host;
      host.lobbyChanged();
    } catch (e) { if (turn === this.busy) this.start(e.message); }
  }

  async join(code) {
    const turn = ++this.busy;
    this.wait('Joining');
    try {
      const link = await joinRoom(code, {});
      if (turn !== this.busy) { link.close(); return; }
      this.code = code;
      G.online = new Client(this.hooks, link);
      link.ctl({ k: 'hi', name: G.settings.name, token: token() });
    } catch (e) { if (turn === this.busy) this.start(e.message, code); }
  }

  draw() {
    const v = this.v, o = G.online;
    if (!o) return;
    const host = !o.client, local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const url = `${location.origin}${location.pathname}?join=${this.code}`;
    const copy = el('button', { textContent: local ? 'Copy code' : 'Copy invite link' });
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(local ? this.code : url); copy.textContent = 'Copied'; } catch { copy.textContent = 'Copy failed'; }
      setTimeout(() => { copy.textContent = local ? 'Copy code' : 'Copy invite link'; }, 1600);
    };
    const mine = v.me < 2 ? 0 : 1;
    const team = (t) => el('div', { className: 'team ' + (t === mine ? 'ally' : 'enemy') },
      el('h3', { textContent: t === mine ? 'Your team' : 'Other team' }),
      ...[0, 1].map((n) => {
        const i = t * 2 + n, s = v.seats[i], me = i === v.me;
        const b = el('button', { disabled: s.kind !== 'bot', className: me ? 'me' : s.kind });
        b.append(el('span', { textContent: s.kind === 'bot' ? 'Bot' : s.name + (me ? ' (you)' : '') }), el('small', { textContent: s.kind === 'host' ? 'Host' : s.kind === 'bot' ? 'Click to sit here' : '' }));
        b.onclick = () => (host ? o.moveSeat(v.me, i) : o.link.ctl({ k: 'seat', i }));
        return b;
      }));
    const opts = (items, key) => {
      const box = el('div', { className: 'opts' + (key === 'map' ? ' maps' : '') });
      for (const [id, label] of items) {
        const b = el('button', { textContent: label, disabled: !host });
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', v[key] === id);
        b.onclick = () => o.setOption(key, id);
        box.append(b);
      }
      return box;
    };
    const body = el('div', {},
      el('div', { className: 'invite' }, el('b', { textContent: this.code }), copy),
      ...(host && local ? [el('p', { className: 'note', textContent: 'You\u2019re running the game from this PC, so there is no link to send. Friends open their own copy of the game, choose Play with friends, and type this code.' })] : []),
      el('div', { className: 'teams' }, team(mine), team(1 - mine)),
      el('h3', { textContent: 'Map' }), opts(Object.entries(MAPS).map(([k, m]) => [k, m.name]), 'map'),
      el('h3', { textContent: 'Bot skill' }), opts(Object.keys(SKILL).map((k) => [k, cap(k)]), 'skill'));
    this.ui.open('Room', body, host
      ? [['Start match', () => o.start(this.ui.botNames()), true], ['Close room', () => { this.end(); this.start(); }]]
      : [['Leave room', () => { this.end(); this.start(); }]]);
    if (!host) body.append(el('p', { className: 'note', textContent: 'Waiting for the host to start.' }));
  }
}
