// Einfache Kollision: Boxen (AABB), Rampen, Gelände und Figuren
import * as THREE from 'three';
import { G } from './state.js';

const CELL = 8;
const key = (i, j) => i * 100003 + j;

export class Physics {
  constructor() {
    this.grid = new Map();
    this.colliders = new Set();
  }

  add(c) {
    // c: { min: Vector3, max: Vector3, kind, ramp?: {axis:'x'|'z', sign:1|-1, y0, h}, ref, solid }
    c.cells = [];
    const i0 = Math.floor(c.min.x / CELL), i1 = Math.floor(c.max.x / CELL);
    const j0 = Math.floor(c.min.z / CELL), j1 = Math.floor(c.max.z / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j);
      let s = this.grid.get(k);
      if (!s) { s = new Set(); this.grid.set(k, s); }
      s.add(c); c.cells.push(k);
    }
    this.colliders.add(c);
    return c;
  }

  remove(c) {
    if (!c || !c.cells) return;
    for (const k of c.cells) this.grid.get(k)?.delete(c);
    this.colliders.delete(c);
    c.removed = true;
  }

  query(minx, minz, maxx, maxz, out = new Set()) {
    const i0 = Math.floor(minx / CELL), i1 = Math.floor(maxx / CELL);
    const j0 = Math.floor(minz / CELL), j1 = Math.floor(maxz / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const s = this.grid.get(key(i, j));
      if (s) for (const c of s) out.add(c);
    }
    return out;
  }

  rampHeight(c, x, z) {
    const r = c.ramp;
    let t;
    if (r.axis === 'x') t = (x - c.min.x) / (c.max.x - c.min.x);
    else t = (z - c.min.z) / (c.max.z - c.min.z);
    if (r.sign < 0) t = 1 - t;
    return r.y0 + Math.max(0, Math.min(1, t)) * r.h;
  }

  // Höchster begehbarer Boden unter den Füßen
  groundAt(x, z, feetY, step = 0.55) {
    let g = G.world.heightAt(x, z);
    const near = this.query(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
    for (const c of near) {
      if (x < c.min.x - 0.05 || x > c.max.x + 0.05 || z < c.min.z - 0.05 || z > c.max.z + 0.05) continue;
      if (c.ramp) {
        const h = this.rampHeight(c, x, z) + 0.12;
        if (h <= feetY + step + 0.35 && h > g) g = h;
      } else if (c.solid !== false) {
        const top = c.max.y;
        if (top <= feetY + step && top > g) g = top;
      }
    }
    return g;
  }

  // Seitliche Kollision einer Figur (Zylinder) gegen Boxen
  collideActor(pos, radius, height) {
    const near = this.query(pos.x - radius - 1, pos.z - radius - 1, pos.x + radius + 1, pos.z + radius + 1);
    let hitWall = false;
    for (const c of near) {
      if (c.ramp || c.solid === false) continue;
      if (c.max.y <= pos.y + 0.56 || c.min.y >= pos.y + height) continue;
      const cx = Math.max(c.min.x, Math.min(pos.x, c.max.x));
      const cz = Math.max(c.min.z, Math.min(pos.z, c.max.z));
      let dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x += (dx / d) * (radius - d);
          pos.z += (dz / d) * (radius - d);
        } else {
          // Mittelpunkt in der Box: entlang der kürzesten Achse hinausschieben
          const ox = Math.min(pos.x - c.min.x, c.max.x - pos.x), oz = Math.min(pos.z - c.min.z, c.max.z - pos.z);
          if (ox < oz) pos.x = pos.x - c.min.x < c.max.x - pos.x ? c.min.x - radius : c.max.x + radius;
          else pos.z = pos.z - c.min.z < c.max.z - pos.z ? c.min.z - radius : c.max.z + radius;
        }
        hitWall = true;
      }
    }
    return hitWall;
  }

  // Decke über dem Kopf?
  ceilingAt(x, z, headY, feetY) {
    const near = this.query(x - 0.3, z - 0.3, x + 0.3, z + 0.3);
    let ceil = Infinity;
    for (const c of near) {
      if (c.ramp || c.solid === false) continue;
      if (x < c.min.x || x > c.max.x || z < c.min.z || z > c.max.z) continue;
      if (c.min.y >= feetY + 0.5 && c.min.y < ceil) ceil = c.min.y;
    }
    return ceil;
  }

  // Strahltest gegen Boxen, Rampen, Figuren und Gelände
  raycast(origin, dir, maxDist, ignore = null, withActors = true) {
    let best = { dist: maxDist, hit: null, kind: null, point: null, part: null };
    // Boxen entlang des Strahls sammeln
    const cand = new Set();
    const steps = Math.ceil(maxDist / (CELL * 0.75));
    for (let s = 0; s <= steps; s++) {
      const t = Math.min(maxDist, s * CELL * 0.75);
      const x = origin.x + dir.x * t, z = origin.z + dir.z * t;
      this.query(x - 1, z - 1, x + 1, z + 1, cand);
    }
    for (const c of cand) {
      if (c.solid === false && !c.ramp) continue;
      const t = c.ramp ? rayRamp(origin, dir, c, this) : rayBox(origin, dir, c.min, c.max);
      if (t !== null && t >= 0 && t < best.dist) best = { dist: t, hit: c, kind: 'collider' };
    }
    if (withActors) {
      for (const a of G.actors) {
        if (a === ignore || !a.alive || a.state === 'airship') continue;
        const parts = a.hitSpheres();
        for (const p of parts) {
          const t = raySphere(origin, dir, p.c, p.r);
          if (t !== null && t < best.dist) best = { dist: t, hit: a, kind: 'actor', part: p.part };
        }
      }
    }
    // Gelände abtasten
    const tt = rayTerrain(origin, dir, Math.min(best.dist, maxDist));
    if (tt !== null && tt < best.dist) best = { dist: tt, hit: null, kind: 'terrain' };
    best.point = origin.clone().addScaledVector(dir, best.dist);
    return best;
  }

  lineOfSight(a, b, ignoreA, ignoreB) {
    const dir = b.clone().sub(a);
    const d = dir.length();
    dir.divideScalar(d);
    const r = this.raycast(a, dir, d, ignoreA, false);
    return r.kind === null || r.dist >= d - 0.3;
  }
}

export function rayBox(o, d, min, max) {
  let tmin = -Infinity, tmax = Infinity;
  for (const ax of ['x', 'y', 'z']) {
    if (Math.abs(d[ax]) < 1e-9) {
      if (o[ax] < min[ax] || o[ax] > max[ax]) return null;
    } else {
      let t1 = (min[ax] - o[ax]) / d[ax], t2 = (max[ax] - o[ax]) / d[ax];
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0) return null;
  return tmin >= 0 ? tmin : null;
}

function rayRamp(o, d, c, phys) {
  // Rampe als schräge Ebene innerhalb der Grundfläche
  const t0 = rayBox(o, d, c.min, c.max);
  if (t0 === null) return null;
  for (let t = t0; t < t0 + 8; t += 0.2) {
    const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    if (x < c.min.x - 0.01 || x > c.max.x + 0.01 || z < c.min.z - 0.01 || z > c.max.z + 0.01 || y < c.min.y - 0.01 || y > c.max.y + 0.01) {
      if (t > t0) return null;
      continue;
    }
    if (Math.abs(y - phys.rampHeight(c, x, z)) < 0.25) return t;
  }
  return null;
}

export function raySphere(o, d, c, r) {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - cc;
  if (h < 0) return null;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : null;
}

function rayTerrain(o, d, maxDist) {
  const step = 1.5;
  let prev = 0;
  for (let t = 0; t <= maxDist; t += step) {
    const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    if (y < G.world.heightAt(x, z)) {
      // verfeinern
      let lo = prev, hi = t;
      for (let i = 0; i < 6; i++) {
        const m = (lo + hi) / 2;
        const ym = o.y + d.y * m;
        if (ym < G.world.heightAt(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prev = t;
  }
  return null;
}

export const boxCollider = (cx, cy, cz, sx, sy, sz, extra = {}) => ({
  min: new THREE.Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
  max: new THREE.Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2),
  solid: true, ...extra,
});
