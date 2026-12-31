// Multi-level grid navigation built directly from collision, with climb and drop links.
import { HALF_X, HALF_Z } from './maps.js';
import { randi } from './g.js';

const C = 0.5, H = 1.75, R = 0.33;
const MAX_CLIMB = 1.45, MAX_DROP = 3.2;

export class Nav {
  constructor(world) {
    this.w = world;
    this.nx = Math.round((HALF_X * 2) / C);
    this.nz = Math.round((HALF_Z * 2) / C);
    this.grid = Array.from({ length: this.nx * this.nz }, () => []);
    this.nodes = [];
    for (let i = 0; i < this.nx; i++)
      for (let j = 0; j < this.nz; j++) {
        const x = -HALF_X + (i + 0.5) * C, z = -HALF_Z + (j + 0.5) * C;
        const tops = new Set();
        for (const b of world.boxes)
          if (b.solid !== false && !b.nostand && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) tops.add(b.y1);
        for (const y of tops)
          if (y < 4 && world.free(x, y, z, H, R)) {
            const n = { id: this.nodes.length, i, j, x, y, z, links: [] };
            this.nodes.push(n);
            this.grid[i * this.nz + j].push(n);
          }
      }
    this.link();
    this.prune();
  }

  cell(i, j) {
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? [] : this.grid[i * this.nz + j];
  }

  link() {
    const walk = (n, i, j) => this.cell(i, j).find((m) => Math.abs(m.y - n.y) <= 0.5);
    for (const n of this.nodes) {
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const m = walk(n, n.i + di, n.j + dj);
        if (m) {
          n.links.push([m, C]);
          continue;
        }
        for (let k = 1; k <= 3; k++) {
          const t = this.cell(n.i + di * k, n.j + dj * k).find((q) => {
            const dy = q.y - n.y;
            // a step whose edge falls between two grid cells
            if (Math.abs(dy) <= 0.5) return k === 2 && [0.25, 0.5, 0.75].every((f) => this.w.free(n.x + (q.x - n.x) * f, Math.max(n.y, q.y), n.z + (q.z - n.z) * f, 1.2, 0.2));
            if (dy > 0.5 && dy <= MAX_CLIMB) return this.w.free(n.x, q.y, n.z, 1.2, R) && this.w.free((n.x + q.x) / 2, q.y, (n.z + q.z) / 2, 1.2, 0.2);
            if (dy < -0.5 && dy >= -MAX_DROP) return this.w.free((n.x + q.x) / 2, n.y, (n.z + q.z) / 2, 1.2, 0.2);
            return false;
          });
          if (t) {
            n.links.push([t, C * k + (Math.abs(t.y - n.y) <= 0.5 ? 0 : t.y > n.y ? 3.5 : 0.8), t.y > n.y + 0.5]);
            break;
          }
        }
      }
      for (const [di, dj] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const m = walk(n, n.i + di, n.j + dj);
        if (m && walk(n, n.i + di, n.j) && walk(n, n.i, n.j + dj)) n.links.push([m, C * 1.414]);
      }
    }
  }

  // Keep only nodes that can be reached from a spawn
  prune() {
    const start = this.nearest({ x: -18.2, y: 1.5, z: -1.5 });
    const seen = new Set([start]), q = [start];
    while (q.length) for (const [m] of q.pop().links) if (!seen.has(m)) { seen.add(m); q.push(m); }
    this.reach = [...seen];
    for (const n of this.nodes) n.ok = seen.has(n);
  }

  nearest(p) {
    const ci = Math.floor((p.x + HALF_X) / C), cj = Math.floor((p.z + HALF_Z) / C);
    for (let r = 0; r < 8; r++) {
      let best = null, bd = 1e9;
      for (let i = ci - r; i <= ci + r; i++)
        for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
          for (const n of this.cell(i, j)) {
            if (n.ok === false || n.y > p.y + 0.6) continue;
            const d = Math.hypot(n.x - p.x, n.z - p.z) + Math.abs(n.y - p.y) * 1.5;
            if (d < bd) { bd = d; best = n; }
          }
        }
      if (best) return best;
    }
    return this.nodes[0];
  }

  random() {
    return this.reach[randi(this.reach.length)];
  }

  // A*. `avoid(node)` may add extra cost, used to vary routes.
  path(from, to, avoid) {
    const s = this.nearest(from), e = this.nearest(to);
    if (s === e) return [e];
    const g = new Map([[s, 0]]), prev = new Map(), done = new Set();
    const heap = [[0, s]];
    const push = (it) => {
      heap.push(it);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
          if (heap[i][0] <= heap[c][0]) break;
          [heap[c], heap[i]] = [heap[i], heap[c]];
          i = c;
        }
      }
      return top;
    };
    while (heap.length) {
      const n = pop()[1];
      if (n === e) break;
      if (done.has(n)) continue;
      done.add(n);
      const gn = g.get(n);
      for (const [m, c] of n.links) {
        if (done.has(m)) continue;
        const ng = gn + c + (avoid ? avoid(m) : 0);
        if (ng < (g.get(m) ?? 1e9)) {
          g.set(m, ng);
          prev.set(m, n);
          push([ng + Math.hypot(m.x - e.x, m.z - e.z), m]);
        }
      }
    }
    if (!prev.has(e)) return null;
    const out = [e];
    let c = e;
    while ((c = prev.get(c)) && c !== s) out.push(c);
    return out.reverse();
  }

  // Can we walk in a straight line from p to node n without a wall, climb or drop?
  straight(p, n) {
    const d = Math.hypot(n.x - p.x, n.z - p.z), steps = Math.ceil(d / 0.25);
    let y = p.y;
    for (let k = 1; k <= steps; k++) {
      const x = p.x + ((n.x - p.x) * k) / steps, z = p.z + ((n.z - p.z) * k) / steps;
      const c = this.cell(Math.floor((x + HALF_X) / C), Math.floor((z + HALF_Z) / C)).find((q) => Math.abs(q.y - y) <= 0.5);
      if (!c) return false;
      y = c.y;
    }
    return Math.abs(y - n.y) < 0.1;
  }
}
