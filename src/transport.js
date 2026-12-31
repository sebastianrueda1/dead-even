// Browser-to-browser links over WebRTC. PeerJS's free public server only introduces the
// two browsers; match data then travels directly (or through its relay on strict networks).
const LIB = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const SRI = 'sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';
// raise the version whenever network messages change, so old and new copies never mix
const PREFIX = 'dead-even-v2-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // nothing that reads like something else

// Pretend network for testing: ?debug&lag=80&jitter=20&loss=3
const q = new URLSearchParams(location.search), num = (k) => (q.has('debug') && +q.get(k)) || 0;
export const SIM = { lag: num('lag'), jitter: num('jitter'), loss: num('loss') };

let lib = null;
const load = () => (lib ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = LIB; s.integrity = SRI; s.crossOrigin = 'anonymous';
  s.onload = ok;
  s.onerror = () => { lib = null; no(new Error('Could not load the connection library. Check your internet connection.')); };
  document.head.append(s);
}));

export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % ALPHABET.length]).join('');

const problem = (e) => new Error({
  'peer-unavailable': 'No open game with that code. Check it, or ask the host if their game is still open.',
  network: 'Could not reach the matchmaking service. Check your internet connection.',
  'server-error': 'The matchmaking service is not answering. Try again in a minute.',
  'browser-incompatible': 'This browser cannot make direct connections. Use Chrome, Edge or Firefox.',
}[e.type] || 'Could not connect. One of your networks may be blocking direct connections.');

// One remote player: an ordered channel for things that must arrive in order,
// and an unordered one for constant updates where only the newest matters.
class Link {
  constructor(id, meta) {
    Object.assign(this, { id, meta, chan: {}, open: false, closed: false, heard: performance.now(), queue: [], onmsg: null, onclose: null });
  }
  add(conn, ready) {
    this.chan[conn.label] = conn;
    conn.on('data', (d) => this.receive(d, conn.label === 'fast'));
    conn.on('close', () => this.close());
    conn.on('error', () => this.close());
    conn.on('open', () => {
      if (this.open || !this.chan.ctl?.open || !this.chan.fast?.open) return;
      this.open = true;
      this.beat = setInterval(() => {
        this.ctl({ k: 'hb' });
        if (performance.now() - this.heard > 15000) this.close();
      }, 2000);
      ready(this);
    });
  }
  receive(raw, fast) {
    if (typeof raw !== 'string' || raw.length > 60000) return;
    if (fast && Math.random() * 100 < SIM.loss) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    this.heard = performance.now();
    if (m.k === 'hb') return;
    if (!SIM.lag) { this.onmsg?.(m); return; }
    const deliver = (o) => { if (!this.closed) this.onmsg?.(o); };
    const wait = SIM.lag + Math.random() * SIM.jitter;
    if (fast) { setTimeout(() => deliver(m), wait); return; }
    this.queue.push(m); // like the real channel: may be late, never out of order
    setTimeout(() => deliver(this.queue.shift()), wait);
  }
  ctl(o) { if (this.open && !this.closed) this.chan.ctl.send(JSON.stringify(o)); }
  fast(s) {
    // if the line is clogged, skip this update: a newer one is right behind it
    if (this.open && !this.closed && this.chan.fast.dataChannel.bufferedAmount < 32000) this.chan.fast.send(s);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.beat);
    for (const c of Object.values(this.chan)) try { c.close(); } catch { /* already gone */ }
    this.onclose?.();
  }
}

// Opens a room. Resolves to { code, close }.
export async function openRoom(onLink) {
  await load();
  return new Promise((ok, no) => {
    let tries = 0, done = false;
    const attempt = () => {
      const code = makeCode(), peer = new window.Peer(PREFIX + code), links = new Map();
      peer.on('open', () => {
        if (done) return;
        done = true;
        ok({ code, close: () => { for (const l of links.values()) l.close(); peer.destroy(); } });
      });
      peer.on('connection', (c) => {
        if (c.label !== 'ctl' && c.label !== 'fast') { c.close(); return; }
        let l = links.get(c.peer);
        if (!l || l.closed) links.set(c.peer, (l = new Link(c.peer, c.metadata || {})));
        l.add(c, onLink);
      });
      // losing the matchmaking service doesn't affect friends already connected
      peer.on('disconnected', () => { if (done && !peer.destroyed) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); });
      peer.on('error', (e) => {
        if (done) return;
        peer.destroy();
        if (e.type === 'unavailable-id' && ++tries < 5) attempt();
        else { done = true; no(problem(e)); }
      });
    };
    attempt();
  });
}

// Joins a room. Resolves to a Link to the host.
export async function joinRoom(code, meta) {
  await load();
  return new Promise((ok, no) => {
    const peer = new window.Peer();
    let done = false;
    const fail = (e) => { if (done) return; done = true; clearTimeout(timer); peer.destroy(); no(e); };
    const timer = setTimeout(() => fail(problem({})), 20000);
    peer.on('error', (e) => fail(problem(e)));
    peer.on('open', () => {
      if (done) return;
      const l = new Link(PREFIX + code, meta);
      for (const label of ['ctl', 'fast'])
        l.add(peer.connect(PREFIX + code, { label, reliable: label === 'ctl', serialization: 'raw', metadata: meta }), () => {
          if (done) { l.close(); return; }
          done = true;
          clearTimeout(timer);
          const close = l.close.bind(l);
          l.close = () => { close(); peer.destroy(); };
          ok(l);
        });
    });
  });
}
