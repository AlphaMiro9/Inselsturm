// Beute: Gegenstände am Boden und Truhen
import * as THREE from 'three';
import { G, RARITY, rand } from './state.js';
import { rollWeapon, rollHeal, ammoFor, randomAmmo, itemLabel, groundItems, chestItems, chestPresent } from './items.js';
import { beamTexture, softDot } from './textures.js';

export class Loot {
  constructor(scene) {
    this.scene = scene;
    this.pickups = [];
    this.chests = [];
    this.beamGeo = new THREE.CylinderGeometry(0.12, 0.2, 3.2, 10, 1, true);
    this.beamGeo.translate(0, 1.6, 0);
    this.beamTex = beamTexture();
    this.beamTex.flipY = false;
    this.beamMats = RARITY.map((r) => new THREE.MeshBasicMaterial({ color: r.color, map: this.beamTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.ringGeo = new THREE.RingGeometry(0.35, 0.5, 32); this.ringGeo.rotateX(-Math.PI / 2);
  }

  // Mehrspieler: alles aus dem gemeinsamen Startwert, jedes Teil hat eine Nummer (uid)
  populateSeeded(seed) {
    G.world.chestSpots.forEach((s, i) => { if (chestPresent(seed, i, s.chance)) { const c = this.addChest(s); c.idx = i; } });
    G.world.lootSpots.forEach((s, i) => {
      const items = groundItems(seed, i);
      items.forEach((it, k) => {
        const p = new THREE.Vector3(s.x, s.y, s.z).add(new THREE.Vector3(k * 0.8, 0, k * 0.3));
        this.spawn(it, p).uid = 'g' + i + '_' + k;
      });
    });
  }
  byUid(uid) { return this.pickups.find((p) => p.uid === uid); }

  populate() {
    for (const s of G.world.chestSpots) if (Math.random() < s.chance) this.addChest(s);
    for (const s of G.world.lootSpots) {
      if (Math.random() > 0.72) continue;
      const r = Math.random();
      const p = new THREE.Vector3(s.x, s.y, s.z);
      if (r < 0.45) {
        const w = rollWeapon(-0.05);
        this.spawn(w, p);
        this.spawn(ammoFor(w.def.id), p.clone().add(new THREE.Vector3(0.8, 0, 0.3)));
      } else if (r < 0.7) this.spawn(rollHeal(), p);
      else this.spawn(randomAmmo(), p);
    }
  }

  modelFor(it) {
    if (it.kind === 'weapon') { const m = G.assets.weaponModel(it.def.model, RARITY[it.rarity].color); m.scale.setScalar(1.3); return m; }
    if (it.kind === 'heal') return G.assets.prop(it.def.model);
    if (it.kind === 'ammo') { const m = G.assets.prop('Ammo'); m.scale.setScalar(0.9); return m; }
    if (it.kind === 'mat') { const m = G.assets.prop(it.mat === 'holz' ? 'Crate' : 'Rock'); m.scale.setScalar(it.mat === 'holz' ? 0.35 : 0.22); return m; }
    return new THREE.Object3D();
  }

  spawn(item, pos, vel = null) {
    const g = new THREE.Group();
    const m = this.modelFor(item);
    const holder = new THREE.Group();
    holder.add(m);
    if (item.kind === 'weapon') { m.rotation.y = Math.PI / 2; m.position.y = 0.1; }
    g.add(holder);
    const rar = item.kind === 'weapon' ? item.rarity : item.kind === 'heal' ? 1 : 0;
    if (item.kind !== 'mat') {
      const beam = new THREE.Mesh(this.beamGeo, this.beamMats[rar]);
      beam.renderOrder = 3;
      g.add(beam);
      const ring = new THREE.Mesh(this.ringGeo, this.beamMats[rar]);
      ring.position.y = 0.05;
      g.add(ring);
    }
    g.position.copy(pos);
    this.scene.add(g);
    const p = { item, group: g, holder, pos: g.position, vel: vel ? vel.clone() : null, t: Math.random() * 6 };
    this.pickups.push(p);
    return p;
  }

  remove(p) {
    this.scene.remove(p.group);
    const i = this.pickups.indexOf(p);
    if (i >= 0) this.pickups.splice(i, 1);
  }

  addChest(s) {
    const g = new THREE.Group();
    const base = G.assets.prop('Chest_Base');
    const lid = G.assets.prop('Chest_Lid');
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.45, -0.275);
    lid.rotation.y = Math.PI;
    pivot.add(lid);
    g.add(base, pivot);
    g.position.set(s.x, s.y, s.z);
    g.rotation.y = s.rot || 0;
    if (!this.glowMat) this.glowMat = new THREE.SpriteMaterial({ map: softDot(), color: 0xffc040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 });
    const light = new THREE.Sprite(this.glowMat.clone());
    light.position.y = 0.55; light.scale.setScalar(2.2);
    g.add(light);
    this.scene.add(g);
    const c = { group: g, pivot, light, pos: g.position, opened: false, openT: 0, bonus: s.bonus || 0.12, spark: 0 };
    this.chests.push(c);
    return c;
  }

  openChest(c, actor, seed = null) {
    if (c.opened) return;
    if (G.net?.active && seed === null) { G.net.send({ t: 'chest', i: c.idx }); return; } // Server entscheidet
    c.opened = true;
    G.audio.playAt('chest', c.pos, actor?.isPlayer);
    const fwd = new THREE.Vector3(Math.sin(c.group.rotation.y), 0, Math.cos(c.group.rotation.y));
    const at = c.pos.clone().add(new THREE.Vector3(0, 0.6, 0));
    let items;
    if (seed !== null) items = chestItems(seed, c.idx, c.bonus);
    else {
      const w = rollWeapon(c.bonus);
      items = [w, ammoFor(w.def.id), { kind: 'mat', mat: Math.random() < 0.6 ? 'holz' : 'stein', count: 30 }];
      if (Math.random() < 0.65) items.push(rollHeal());
      if (Math.random() < 0.3) items.push(randomAmmo());
    }
    items.forEach((it, i) => {
      const a = (i - (items.length - 1) / 2) * 0.7;
      const v = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).multiplyScalar(2.4).add(new THREE.Vector3(0, 4.5, 0));
      const p = this.spawn(it, at, v);
      if (seed !== null) p.uid = 'c' + c.idx + '_' + i;
    });
    G.fx.burst(at, 0xffd860, 30, 4, 0.3, 0.8, 3);
  }

  // Nächster Gegenstand/Truhe in Reichweite
  nearest(actor, maxD = 2.6) {
    let best = null, bd = maxD;
    for (const c of this.chests) {
      if (c.opened) continue;
      const d = c.pos.distanceTo(actor.pos);
      if (d < bd) { bd = d; best = { type: 'chest', ref: c }; }
    }
    for (const p of this.pickups) {
      if (p.vel) continue;
      const d = Math.hypot(p.pos.x - actor.pos.x, p.pos.z - actor.pos.z) + Math.abs(p.pos.y - actor.pos.y) * 0.5;
      if (d < bd) { bd = d; best = { type: 'pickup', ref: p }; }
    }
    return best;
  }

  label(n) {
    if (!n) return null;
    if (n.type === 'chest') return { text: 'Truhe öffnen', css: 'r5' };
    const l = itemLabel(n.ref.item);
    return { text: `${l.name} <small>(${l.sub})</small> aufheben`, css: l.css };
  }

  interact(actor, n) {
    if (!n) return false;
    if (n.type === 'chest') { this.openChest(n.ref, actor); return true; }
    const p = n.ref, it = p.item;
    if (G.net?.active && actor.isPlayer) { G.net.requestPickup(p); return true; } // Server entscheidet
    if (actor.addItem(it)) {
      this.remove(p);
      if (actor.isPlayer) G.audio.play('pickup');
      return true;
    }
    // Inventar voll: aktuellen Platz tauschen
    if (actor.sel > 0) {
      const old = actor.dropSlot(actor.sel - 1);
      actor.slots[actor.sel - 1] = it;
      actor.showHeld();
      this.remove(p);
      if (old) this.spawn(old, actor.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), new THREE.Vector3(Math.sin(actor.yaw) * 2, 3, Math.cos(actor.yaw) * 2));
      if (actor.isPlayer) G.audio.play('pickup');
      return true;
    }
    return false;
  }

  dropAll(actor) {
    const at = actor.pos.clone().add(new THREE.Vector3(0, 0.8, 0));
    const items = [];
    actor.slots.forEach((s, i) => { if (s) items.push(actor.dropSlot(i)); });
    for (const [k, v] of Object.entries(actor.ammo)) if (v > 0) items.push({ kind: 'ammo', ammo: k, count: v });
    for (const [k, v] of Object.entries(actor.mats)) if (v > 0) items.push({ kind: 'mat', mat: k, count: Math.min(v, 200) });
    items.forEach((it, i) => {
      const a = (i / Math.max(1, items.length)) * Math.PI * 2;
      this.spawn(it, at, new THREE.Vector3(Math.cos(a) * 2.2, 4, Math.sin(a) * 2.2));
    });
  }

  update(dt, t) {
    for (const p of this.pickups) {
      if (p.vel) {
        p.vel.y -= 18 * dt;
        p.pos.addScaledVector(p.vel, dt);
        const g = G.physics.groundAt(p.pos.x, p.pos.z, p.pos.y + 0.3);
        if (p.pos.y <= Math.max(g, -0.9) && p.vel.y < 0) { p.pos.y = Math.max(g, -0.9); p.vel = null; }
      }
      p.t += dt;
      if (!p.group.visible) continue;
      p.holder.position.y = 0.35 + Math.sin(p.t * 2) * 0.1;
      p.holder.rotation.y += dt * 0.9;
    }
    // Truhen glitzern
    for (const c of this.chests) {
      if (c.opened) {
        if (c.openT < 1) { c.openT = Math.min(1, c.openT + dt * 3); c.pivot.rotation.x = -1.9 * (1 - Math.pow(1 - c.openT, 3)); c.light.material.opacity = 0.7 * (1 - c.openT); }
        continue;
      }
      if (!c.group.visible) continue;
      c.light.material.opacity = 0.55 + Math.sin(t * 4 + c.pos.x) * 0.2;
      c.spark -= dt;
      if (c.spark <= 0 && G.player && c.pos.distanceTo(G.player.pos) < 40) {
        c.spark = 0.15;
        G.fx.particle(c.pos.clone().add(new THREE.Vector3(rand(-0.5, 0.5), rand(0.3, 1.0), rand(-0.3, 0.3))), new THREE.Vector3(0, 0.8, 0), 0xffd860, 0.15, 0.9, 0);
      }
    }
  }

  clear() {
    for (const p of this.pickups) this.scene.remove(p.group);
    for (const c of this.chests) this.scene.remove(c.group);
    this.pickups = []; this.chests = [];
  }
}
