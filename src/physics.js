// Static world made of axis-aligned boxes: overlap tests, raycasts, and character sweeps.
const CELL = 2;
export const RADIUS = 0.34;
export const STEP = 0.5;

export class World {
  constructor() {
    this.boxes = [];
    this.smokes = []; // {x,y,z,r}
    this.cells = new Map();
  }

  add(b) {
    this.boxes.push(b);
    if (b.solid === false) return;
    for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++)
      for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
        const k = i * 1000 + j;
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(b);
      }
  }

  overlap(x0, y0, z0, x1, y1, z1) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const list = this.cells.get(i * 1000 + j);
        if (!list) continue;
        for (const b of list)
          if (x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0 && z0 < b.z1 && z1 > b.z0) return b;
      }
    return null;
  }

  // Is a character of height h standing at (x,y,z) clear of geometry?
  free(x, y, z, h, r = RADIUS) {
    return !this.overlap(x - r, y + 0.01, z - r, x + r, y + h - 0.01, z + r);
  }

  // mode: 'shoot' | 'see' | 'solid' selects which boxes count
  ray(ox, oy, oz, dx, dy, dz, max, mode = 'shoot', skip = null) {
    const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
    let best = max, hit = null, axis = 0, exit = 0;
    for (const b of this.boxes) {
      if (b[mode] === false || b === skip) continue;
      const a1 = (b.x0 - ox) * ix, a2 = (b.x1 - ox) * ix;
      const b1 = (b.y0 - oy) * iy, b2 = (b.y1 - oy) * iy;
      const c1 = (b.z0 - oz) * iz, c2 = (b.z1 - oz) * iz;
      const nx = Math.min(a1, a2), ny = Math.min(b1, b2), nz = Math.min(c1, c2);
      const near = Math.max(nx, ny, nz);
      if (near < 0 || near >= best) continue;
      const far = Math.min(Math.max(a1, a2), Math.max(b1, b2), Math.max(c1, c2));
      if (near > far) continue;
      best = near;
      hit = b;
      exit = far;
      axis = near === nx ? 0 : near === ny ? 1 : 2;
    }
    if (!hit) return null;
    return {
      t: best, exit, box: hit,
      x: ox + dx * best, y: oy + dy * best, z: oz + dz * best,
      nx: axis === 0 ? -Math.sign(dx) : 0,
      ny: axis === 1 ? -Math.sign(dy) : 0,
      nz: axis === 2 ? -Math.sign(dz) : 0,
    };
  }

  // Clear line of sight between two points, including smoke
  los(ax, ay, az, bx, by, bz) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1e-6;
    dx /= len; dy /= len; dz /= len;
    for (const s of this.smokes) {
      const wx = s.x - ax, wy = s.y - ay, wz = s.z - az;
      const t = wx * dx + wy * dy + wz * dz;
      const d2 = wx * wx + wy * wy + wz * wz - t * t;
      const r2 = s.r * s.r;
      if (d2 >= r2) continue;
      const half = Math.sqrt(r2 - d2);
      const chord = Math.min(t + half, len) - Math.max(t - half, 0);
      if (chord > 1.2) return false;
    }
    return !this.ray(ax, ay, az, dx, dy, dz, len, 'see');
  }

  groundBelow(x, y, z) {
    const h = this.ray(x, y, z, 0, -1, 0, 30, 'solid');
    return h ? h.y : 0;
  }
}

// Sweep a character one step. Handles stair stepping and staying glued to stairs going down.
export function sweep(w, a, dt) {
  const p = a.pos, v = a.vel;
  const wasGrounded = a.grounded;
  const h = a.height;

  for (const ax of ['x', 'z']) {
    const was = p[ax];
    p[ax] += v[ax] * dt;
    for (let n = 0; n < 4; n++) {
      const b = w.overlap(p.x - RADIUS, p.y + 0.01, p.z - RADIUS, p.x + RADIUS, p.y + h - 0.01, p.z + RADIUS);
      if (!b) break;
      const rise = b.y1 - p.y;
      if (wasGrounded && rise <= STEP && rise > 0 && w.free(p.x, b.y1, p.z, h)) {
        a.stepOff = (a.stepOff || 0) - rise;
        p.y = b.y1;
        continue;
      }
      const lo = ax === 'x' ? b.x0 : b.z0, hi = ax === 'x' ? b.x1 : b.z1;
      // back out the side we came from; if we were already inside, just don't move
      if (was + RADIUS <= lo + 0.05) p[ax] = lo - RADIUS - 1e-4;
      else if (was - RADIUS >= hi - 0.05) p[ax] = hi + RADIUS + 1e-4;
      else p[ax] = was;
      v[ax] = 0;
    }
  }

  a.grounded = false;
  p.y += v.y * dt;
  for (let n = 0; n < 3; n++) {
    const b = w.overlap(p.x - RADIUS, p.y, p.z - RADIUS, p.x + RADIUS, p.y + h, p.z + RADIUS);
    if (!b) break;
    if (v.y <= 0) {
      p.y = b.y1;
      a.grounded = true;
    } else {
      p.y = b.y0 - h - 1e-4;
    }
    v.y = 0;
    if (a.grounded) break;
  }

  if (wasGrounded && !a.grounded && v.y <= 0) {
    // walking down stairs: snap instead of falling
    const b = w.overlap(p.x - RADIUS, p.y - STEP, p.z - RADIUS, p.x + RADIUS, p.y, p.z + RADIUS);
    if (b && b.y1 <= p.y + 0.01 && w.free(p.x, b.y1, p.z, h)) {
      a.stepOff = (a.stepOff || 0) + (p.y - b.y1);
      p.y = b.y1;
      v.y = 0;
      a.grounded = true;
    }
  }
}

// Closest approach of a ray to a segment; returns hit distance along the ray, or -1
export function rayCapsule(o, d, p, q, r, max) {
  const vx = q[0] - p[0], vy = q[1] - p[1], vz = q[2] - p[2];
  const wx = o[0] - p[0], wy = o[1] - p[1], wz = o[2] - p[2];
  const b = d[0] * vx + d[1] * vy + d[2] * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const dd = d[0] * wx + d[1] * wy + d[2] * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const D = c - b * b;
  let t = D < 1e-6 ? 0 : (e - b * dd) / D;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const s = t * b - dd;
  if (s < 0 || s > max) return -1;
  const cx = wx + s * d[0] - t * vx, cy = wy + s * d[1] - t * vy, cz = wz + s * d[2] - t * vz;
  const m = cx * cx + cy * cy + cz * cz;
  if (m > r * r) return -1;
  return Math.max(0, s - Math.sqrt(r * r - m));
}
