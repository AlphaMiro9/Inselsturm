// Bauen: Wand, Rampe, Boden auf einem 4-Meter-Raster
import * as THREE from 'three';
import { G } from './state.js';
import { woodPlanks, stoneBricks, blueprint } from './textures.js';

const S = 4, COST = 10;
const HP = { holz: { max: 150, start: 40 }, stein: { max: 300, start: 70 } };

export class Build {
  constructor(scene) {
    this.scene = scene;
    this.pieces = new Set();
    this.occupied = new Map();
    const wood = woodPlanks(), stone = stoneBricks();
    this.mats = {
      holz: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.85 }),
      stein: new THREE.MeshStandardMaterial({ map: stone, roughness: 0.9 }),
    };
    this.geo = {
      wall: new THREE.BoxGeometry(S, S, 0.25),
      floor: new THREE.BoxGeometry(S, 0.22, S),
      ramp: new THREE.BoxGeometry(S, 0.22, S * Math.SQRT2),
    };
    // UV der Rampe strecken
    this.ghostMat = new THREE.MeshBasicMaterial({ map: blueprint(), transparent: true, opacity: 0.55, depthWrite: false, color: 0xffffff });
    this.ghost = new THREE.Mesh(this.geo.wall, this.ghostMat);
    this.ghost.visible = false;
    this.ghost.renderOrder = 5;
    scene.add(this.ghost);
    this.rotOffset = 0;
  }

  // Berechnet Lage eines Bauteils vor einer Figur
  plan(type, actor, pitch = 0) {
    const fx = Math.sin(actor.yaw), fz = Math.cos(actor.yaw);
    let axis, sign, rot = this.rotOffset;
    if (Math.abs(fx) > Math.abs(fz)) { axis = 'x'; sign = Math.sign(fx); } else { axis = 'z'; sign = Math.sign(fz); }
    if (type === 'ramp' && rot) {
      const dirs = [['z', 1], ['x', 1], ['z', -1], ['x', -1]];
      let i = dirs.findIndex((d) => d[0] === axis && d[1] === sign);
      [axis, sign] = dirs[(i + rot) % 4];
    }
    const p = actor.pos;
    const lv = Math.round(p.y / S) * S;
    const base = Math.abs(p.y - lv) < 0.9 ? lv : Math.round(p.y * 10) / 10;
    let pl = { type, axis, sign };
    if (type === 'wall') {
      const along = axis === 'x' ? p.x : p.z;
      const fwdAxis = axis === 'x' ? fx : fz;
      let edge = Math.round((along + fwdAxis * 1.6) / S) * S;
      if ((edge - along) * sign < 0.6) edge += S * sign;
      const other = axis === 'x' ? p.z : p.x;
      const c0 = Math.floor(other / S) * S;
      pl.y = base;
      if (axis === 'x') { pl.cx = edge; pl.cz = c0 + S / 2; } else { pl.cz = edge; pl.cx = c0 + S / 2; }
      pl.key = `w:${axis}:${pl.cx}:${pl.cz}:${pl.y}`;
    } else {
      const ax = p.x + fx * 2.6, az = p.z + fz * 2.6;
      pl.cx = Math.floor(ax / S) * S + S / 2; pl.cz = Math.floor(az / S) * S + S / 2;
      if (type === 'floor') pl.y = pitch < -0.25 ? base : base + S;
      else pl.y = base;
      pl.key = `${type[0]}:${pl.cx}:${pl.cz}:${pl.y}`;
    }
    return pl;
  }

  applyTransform(mesh, pl) {
    mesh.geometry = this.geo[pl.type];
    mesh.rotation.set(0, 0, 0);
    mesh.rotation.order = "YXZ";
    if (pl.type === 'wall') {
      mesh.position.set(pl.cx, pl.y + S / 2, pl.cz);
      mesh.rotation.y = pl.axis === 'x' ? Math.PI / 2 : 0;
    } else if (pl.type === 'floor') {
      mesh.position.set(pl.cx, pl.y + 0.0, pl.cz);
    } else {
      mesh.position.set(pl.cx, pl.y + S / 2, pl.cz);
      // Rampe steigt in Richtung axis*sign
      if (pl.axis === 'z') mesh.rotation.x = -Math.PI / 4 * pl.sign;
      else { mesh.rotation.y = Math.PI / 2; mesh.rotation.x = -Math.PI / 4 * pl.sign; }
    }
  }

  showGhost(type, actor, pitch, matType) {
    if (!type) { this.ghost.visible = false; return null; }
    const pl = this.plan(type, actor, pitch);
    this.applyTransform(this.ghost, pl);
    const ok = !this.occupied.has(pl.key) && actor.mats[matType] >= COST;
    this.ghostMat.color.set(ok ? 0xffffff : 0xff6060);
    this.ghost.visible = true;
    return pl;
  }

  place(type, actor, pitch, matType) {
    const pl = this.plan(type, actor, pitch);
    if (this.occupied.has(pl.key) || actor.mats[matType] < COST) return null;
    actor.mats[matType] -= COST;
    if (G.net?.active && actor.isPlayer) G.net.send({ t: 'build', type, mat: matType, pl: { type: pl.type, cx: pl.cx, cz: pl.cz, y: pl.y, axis: pl.axis, sign: pl.sign, key: pl.key } });
    return this.placePlan(type, pl, matType, actor);
  }

  // Bauteil an einer fertigen Stelle setzen (auch für andere Spieler im Mehrspieler)
  placePlan(type, pl, matType, actor) {
    if (this.occupied.has(pl.key)) return null;
    if (!pl.type) pl.type = type;
    const mesh = new THREE.Mesh(this.geo[type], this.mats[matType]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.applyTransform(mesh, pl);
    this.scene.add(mesh);
    const piece = { type, mat: matType, hp: HP[matType].start, max: HP[matType].max, mesh, key: pl.key, grow: 0, owner: actor };
    // Kollision
    let c;
    if (type === 'wall') {
      const half = 0.14;
      if (pl.axis === 'x') c = { min: new THREE.Vector3(pl.cx - half, pl.y, pl.cz - S / 2), max: new THREE.Vector3(pl.cx + half, pl.y + S, pl.cz + S / 2) };
      else c = { min: new THREE.Vector3(pl.cx - S / 2, pl.y, pl.cz - half), max: new THREE.Vector3(pl.cx + S / 2, pl.y + S, pl.cz + half) };
    } else if (type === 'floor') {
      c = { min: new THREE.Vector3(pl.cx - S / 2, pl.y - 0.11, pl.cz - S / 2), max: new THREE.Vector3(pl.cx + S / 2, pl.y + 0.11, pl.cz + S / 2) };
    } else {
      c = { min: new THREE.Vector3(pl.cx - S / 2, pl.y, pl.cz - S / 2), max: new THREE.Vector3(pl.cx + S / 2, pl.y + S, pl.cz + S / 2), ramp: { axis: pl.axis, sign: pl.sign, y0: pl.y, h: S } };
    }
    c.kind = 'build'; c.solid = true; c.piece = piece;
    piece.collider = G.physics.add(c);
    this.occupied.set(pl.key, piece);
    this.pieces.add(piece);
    mesh.scale.setScalar(0.3);
    G.audio.playAt('build', mesh.position, !!actor?.isPlayer);
    return piece;
  }

  damage(piece, dmg, actor, fromNet = false) {
    if (!this.pieces.has(piece)) return;
    if (G.net?.active && !fromNet) G.net.send({ t: 'bhit', key: piece.key, dmg });
    piece.hp -= dmg;
    piece.hitT = 0.12;
    if (actor?.isPlayer) G.fx.damageNumber(piece.mesh.position.clone().add(new THREE.Vector3(0, 0.5, 0)), dmg, '');
    if (piece.hp <= 0) this.destroy(piece);
  }

  destroy(piece) {
    this.pieces.delete(piece);
    this.occupied.delete(piece.key);
    G.physics.remove(piece.collider);
    this.scene.remove(piece.mesh);
    G.fx.burst(piece.mesh.position, piece.mat === 'holz' ? 0xc08040 : 0x9aa0b0, 30, 6, 0.4, 0.9);
    G.audio.playAt('break', piece.mesh.position, false);
  }

  update(dt) {
    for (const p of this.pieces) {
      if (p.grow < 1) {
        p.grow = Math.min(1, p.grow + dt * 4);
        const s = 0.3 + 0.7 * (1 - Math.pow(1 - p.grow, 3));
        p.mesh.scale.setScalar(s);
      }
      if (!p.builtUp) { p.hp += dt * (p.max - HP[p.mat].start) / 4; if (p.hp >= p.max) { p.hp = p.max; p.builtUp = true; } }
      if (!p.basePos) p.basePos = p.mesh.position.clone();
      if (p.hitT > 0) { p.hitT -= dt; p.mesh.position.copy(p.basePos).add(new THREE.Vector3((Math.random() - 0.5) * 0.06, 0, (Math.random() - 0.5) * 0.06)); }
      else if (p.hitT !== undefined) { p.mesh.position.copy(p.basePos); p.hitT = undefined; }
    }
  }

  clear() {
    for (const p of [...this.pieces]) { this.scene.remove(p.mesh); G.physics.remove(p.collider); }
    this.pieces.clear(); this.occupied.clear();
  }
}
