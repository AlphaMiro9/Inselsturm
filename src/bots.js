// Computergegner mit einfacher Entscheidungslogik
import * as THREE from 'three';
import { G, rand, pick, angleDiff, clamp } from './state.js';
import { Actor, bestWeaponSlot } from './actor.js';
import { fireWeapon, swingHammer } from './combat.js';
import { POIS } from './world.js';

export const BOT_NAMES = ['Blitzkopf', 'Nebelwolf', 'Krabbe77', 'Donnerfaust', 'Kometa', 'Panzerpaul', 'Zapp', 'Schattenfuchs', 'Moosbart',
  'Turbo_Tina', 'Pixelpirat', 'Funkenflug', 'Eisenherz', 'Wirbelwind', 'Lavalinda', 'Knallfrosch', 'Sternschnuppe', 'Glutauge',
  'Bummelbär', 'Raketenrudi', 'Nachtfalke', 'Kaktus', 'Sturmvogel', 'Muschelmax', 'Zackig', 'Brummer', 'Flinkfuß', 'Orkan_Olli',
  'Riffhai', 'Quarzkopf', 'Tornado', 'Seeigel', 'Kugelblitz', 'Wellenreiter', 'Ziegelzahn', 'Feuerfee', 'Kiesel', 'Sturmhexe',
  'Polarpanda', 'Dampfwalze', 'Neonnixe', 'Kraterkönig', 'Wolkenwal'];

const tv = new THREE.Vector3(), tv2 = new THREE.Vector3();

export class Bot extends Actor {
  constructor(name, skin, skill) {
    super(name, skin, false);
    this.skill = clamp(skill, 0.05, 0.98);
    this.goal = null; this.goalKind = null;
    this.target = null; this.thinkT = rand(0, 0.3); this.losT = 0; this.hasLos = false;
    this.reactT = 0; this.strafe = 1; this.strafeT = 0; this.stuckT = 0; this.avoidT = 0; this.avoidDir = 1; this.stuckN = 0; this.detour = null; this.detourT = 0;
    this.buildCd = 0; this.jumpAt = rand(0.12, 0.85);
    const poi = Math.random() < 0.45 ? pick(POIS) : null;
    this.landing = poi ? new THREE.Vector2(poi.x + rand(-poi.r, poi.r) * 0.8, poi.z + rand(-poi.r, poi.r) * 0.8) : new THREE.Vector2(rand(-340, 340), rand(-340, 340));
    this.wanderT = 0;
    this.aimErr = new THREE.Vector3();
    this.onDamaged = (from) => {
      if (from && from !== this && from.alive) { this.target = from; this.reactT = Math.min(this.reactT, 0.15); this.hasLos = true; }
      if (this.mats.holz + this.mats.stein >= 10 && this.buildCd <= 0 && Math.random() < 0.25 + this.skill * 0.35 && from) {
        this.buildCd = 2.5;
        this.yaw = Math.atan2(from.pos.x - this.pos.x, from.pos.z - this.pos.z);
        G.build.place('wall', this, 0, this.mats.stein >= 10 ? 'stein' : 'holz');
      }
    };
  }

  think() {
    const me = this.pos;
    // Ziel suchen
    if (!this.target || !this.target.alive || this.target.pos.distanceTo(me) > 95) {
      this.target = null;
      const armed = this.weapon || this.slots.some((s) => s && s.kind === 'weapon');
      let best = null, bd = armed ? 38 + this.skill * 22 : 3.5;
      for (const a of G.actors) {
        if (a === this || !a.alive || a.state !== 'ground') continue;
        if (!armed && !a.isPlayer) continue; // ohne Waffe keine Prügeleien unter Bots
        const d = a.pos.distanceTo(me) * (a.isPlayer ? 1 : 2.4);
        if (d < bd) { bd = d; best = a; }
      }
      if (best) { this.target = best; this.reactT = rand(0.6, 1.4) * (1.4 - this.skill); this.losT = 0; }
    }
    // Nicht im Kampf: Beute oder Zone
    if (!this.target) {
      const hasWeapon = this.slots.some((s) => s && s.kind === 'weapon');
      const z = G.zone;
      const outside = z.distanceOutside(me) > -8;
      const nextFar = z.next && Math.hypot(me.x - z.next.c.x, me.z - z.next.c.y) > z.next.r * 0.8;
      if (outside || (nextFar && z.state !== 'start' && (hasWeapon || z.timer < 25))) {
        const c = z.next && z.state !== 'start' ? z.next.c : z.center;
        this.goal = new THREE.Vector3(c.x + rand(-6, 6), 0, c.y + rand(-6, 6)); this.goalKind = 'zone';
      } else if (!hasWeapon || this.slots.filter(Boolean).length < 4 || Math.random() < 0.3) {
        const n = this.findLoot(hasWeapon ? 45 : 90);
        if (n) { this.goal = n.pos.clone(); this.goalKind = n; }
        else this.wander();
      } else if (!this.goal || this.goalKind === 'loot-none') this.wander();
      // Abbauen, wenn Material fehlt
      if (this.mats.holz < 30 && !this.goal && Math.random() < 0.3) this.goalKind = 'harvest';
    }
  }

  // Freie Richtung suchen, die dem Ziel am nächsten kommt
  findDetour() {
    const me = this.pos, o = new THREE.Vector3(me.x, me.y + 0.9, me.z), dir = new THREE.Vector3();
    const goal = this.goal || new THREE.Vector3(G.zone.center.x, 0, G.zone.center.y);
    const toGoal = Math.atan2(goal.x - me.x, goal.z - me.z);
    let best = null, bestScore = -Infinity;
    for (let k = 0; k < 16; k++) {
      const a = toGoal + (k / 16) * Math.PI * 2 + rand(-0.1, 0.1);
      dir.set(Math.sin(a), 0, Math.cos(a));
      const r = G.physics.raycast(o, dir, 14, this, false);
      const free = r.hit || r.kind ? r.dist : 14;
      if (free < 4) continue;
      const score = free * 0.6 + Math.cos(angleDiff(a, toGoal)) * 6;
      if (score > bestScore) { bestScore = score; best = new THREE.Vector3(me.x + dir.x * (free - 1.2), 0, me.z + dir.z * (free - 1.2)); }
    }
    if (best) { this.detour = best; this.detourT = 3.5; }
    else { this.avoidT = 1.5; this.avoidDir = -this.avoidDir; }
  }

  wander() {
    const z = G.zone;
    const r = Math.max(10, z.radius * 0.6);
    const a = rand(0, Math.PI * 2), d = rand(0, r);
    this.goal = new THREE.Vector3(z.center.x + Math.cos(a) * d, 0, z.center.y + Math.sin(a) * d);
    this.goalKind = 'wander';
  }

  findLoot(maxD) {
    let best = null, bd = maxD;
    for (const c of G.loot.chests) {
      if (c.opened) continue;
      const d = c.pos.distanceTo(this.pos);
      if (d < bd) { bd = d; best = { pos: c.pos, chest: c }; }
    }
    for (const p of G.loot.pickups) {
      if (p.vel) continue;
      const it = p.item;
      const useful = it.kind === 'weapon' ? !this.slots.some((s) => s && s.kind === 'weapon' && s.def.id === it.def.id && s.rarity >= it.rarity)
        : it.kind === 'heal' || it.kind === 'ammo' || it.kind === 'mat';
      if (!useful) continue;
      const d = p.pos.distanceTo(this.pos) * (it.kind === 'weapon' ? 0.7 : 1);
      if (d < bd) { bd = d; best = { pos: p.pos, pickup: p }; }
    }
    return best;
  }

  updateAI(dt) {
    const me = this.pos;
    if (this.state === 'airship') {
      if (G.airship && G.airship.progress >= this.jumpAt) {
        this.state = 'skydive';
        me.copy(G.airship.pos).add(new THREE.Vector3(rand(-2, 2), -4, rand(-2, 2)));
      }
      return;
    }
    const wish = tv.set(0, 0, 0);
    if (this.state === 'skydive' || this.state === 'glide') {
      const dx = this.landing.x - me.x, dz = this.landing.y - me.z, d = Math.hypot(dx, dz);
      if (d > 3) { wish.set(dx / d, 0, dz / d); }
      this.yaw = Math.atan2(wish.x, wish.z) || this.yaw;
      this.pitch = d > 60 ? 0 : -1;
      this.move(dt, wish, false);
      return;
    }
    if (this.state !== 'ground') return;
    this.thinkT -= dt; this.buildCd -= dt; this.reactT -= dt;
    if (this.thinkT <= 0) { this.thinkT = 0.35; this.think(); }
    let jump = false;
    this.sprint = false;
    // Sturmschaden vermeiden hat Vorrang
    if (this.target && this.target.alive) {
      const t = this.target;
      const dist = t.pos.distanceTo(me);
      this.losT -= dt;
      if (this.losT <= 0) {
        this.losT = 0.4;
        this.hasLos = G.physics.lineOfSight(this.eye(tv2), t.eye(new THREE.Vector3()), this, t);
      }
      // Waffe wählen
      const slot = bestWeaponSlot(this, dist);
      if (!this.healing) {
        if (slot >= 0 && this.sel !== slot + 1 && !this.reloading) this.select(slot + 1);
        if (slot < 0 && this.sel !== 0) this.select(0);
      }
      const desiredYaw = Math.atan2(t.pos.x - me.x, t.pos.z - me.z);
      const turn = 4 + this.skill * 8;
      this.yaw += clamp(angleDiff(this.yaw, desiredYaw), -turn * dt, turn * dt);
      const dy = (t.pos.y + 1.2) - (me.y + 1.5);
      this.pitch = Math.atan2(dy, Math.hypot(t.pos.x - me.x, t.pos.z - me.z));
      // Bewegung im Kampf: seitlich ausweichen, Abstand halten
      const w = this.weapon;
      const pref = !w ? 1.5 : w.def.id === 'donner' ? 6 : w.def.id === 'fernblick' ? 45 : w.def.id === 'summer' ? 12 : 22;
      const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = rand(0.6, 1.8); this.strafe = Math.random() < 0.5 ? -1 : 1; if (Math.random() < 0.25 * this.skill) jump = true; }
      wish.addScaledVector(side, this.strafe * 0.8);
      if (!this.hasLos) wish.addScaledVector(fwd, 1);
      else if (dist > pref * 1.3) wish.addScaledVector(fwd, 0.8);
      else if (dist < pref * 0.6) wish.addScaledVector(fwd, -0.6);
      // Heilen in Deckung
      if (this.hp < 50 && !this.hasLos && !this.healing) {
        const hi = this.slots.findIndex((s) => s && s.kind === 'heal' && this.canHeal(s.def));
        if (hi >= 0) { this.select(hi + 1); this.startHeal(); }
      }
      if (this.healing) wish.set(0, 0, 0);
      // Schießen
      if (this.hasLos && this.reactT <= 0 && !this.healing) {
        const yawErr = Math.abs(angleDiff(this.yaw, desiredYaw));
        if (this.sel === 0) {
          if (dist < 2.5 && yawErr < 0.5) swingHammer(this, this.eye(tv2), new THREE.Vector3().subVectors(t.pos, me).setY(0.3).normalize());
          wish.addScaledVector(fwd, 1);
        } else if (w && yawErr < 0.25 && dist < w.def.range) {
          if (w.mag <= 0) this.startReload();
          else {
            const eye = this.eye(tv2.clone());
            const aim = t.pos.clone().add(new THREE.Vector3(0, t.crouch ? 0.9 : 1.25 + (Math.random() < this.skill * 0.25 ? 0.42 : 0), 0));
            // vorhalten und Fehler
            aim.addScaledVector(t.vel, dist / 260 * this.skill);
            const errDeg = (1 - this.skill) * 8 + dist * 0.045 + (t.isPlayer ? [2.5, 1.0, 0.2][G.settings.schwierigkeit] : 2.5);
            const dir = aim.sub(eye).normalize();
            const extra = w.def.id === 'fernblick' ? errDeg * 0.6 : errDeg;
            const burst = w.def.auto ? Math.random() < 0.55 : Math.random() < 0.3;
            if (burst) fireWeapon(this, eye, dir, dist > 25, extra);
          }
        }
      }
    } else {
      // Ziel verfolgen
      if (!this.healing && (this.sel === 0 || !this.weapon)) { const s = bestWeaponSlot(this, 30); if (s >= 0) this.select(s + 1); }
      if (this.weapon && this.weapon.mag < this.weapon.def.mag * 0.5 && this.ammo[this.weapon.def.ammo] > 0) this.startReload();
      const stormNear = G.zone.distanceOutside(me) > -5;
      if (!stormNear && (this.hp < 75 || this.shield < 50)) {
        const hi = this.slots.findIndex((s) => s && s.kind === 'heal' && this.canHeal(s.def));
        if (hi >= 0 && !this.healing) { this.select(hi + 1); this.startHeal(); }
      }
      if (this.detour && this.detourT > 0 && !this.healing) {
        // Umweg um ein Hindernis
        this.detourT -= dt;
        const dx = this.detour.x - me.x, dz = this.detour.z - me.z, d = Math.hypot(dx, dz);
        if (d < 1.5) this.detourT = 0;
        else { wish.set(dx / d, 0, dz / d); this.yaw += clamp(angleDiff(this.yaw, Math.atan2(dx, dz)), -8 * dt, 8 * dt); this.sprint = true; }
      } else if (this.goal && !this.healing) {
        const dx = this.goal.x - me.x, dz = this.goal.z - me.z, d = Math.hypot(dx, dz);
        if (d < 1.8) {
          if (this.goalKind?.chest) G.loot.interact(this, { type: 'chest', ref: this.goalKind.chest });
          else if (this.goalKind?.pickup && G.loot.pickups.includes(this.goalKind.pickup)) G.loot.interact(this, { type: 'pickup', ref: this.goalKind.pickup });
          this.goal = null; this.thinkT = 0.1;
        } else {
          wish.set(dx / d, 0, dz / d);
          this.yaw += clamp(angleDiff(this.yaw, Math.atan2(dx, dz)), -6 * dt, 6 * dt);
          this.pitch *= 0.9;
          this.sprint = d > 20;
        }
      }
    }
    // Hindernissen ausweichen
    if (this.avoidT > 0) {
      this.avoidT -= dt;
      const side = new THREE.Vector3(wish.z, 0, -wish.x).multiplyScalar(this.avoidDir);
      wish.add(side.multiplyScalar(1.5));
    }
    if (wish.lengthSq() > 1) wish.normalize();
    const before = me.clone();
    const hitWall = this.move(dt, wish, jump);
    const moved = before.distanceTo(me);
    if (wish.lengthSq() > 0.2 && moved < dt * 1.5) {
      this.stuckT += dt;
      if (this.stuckT > 0.35) {
        this.stuckT = 0;
        if (this.onGround) this.vel.y = 8; // springen
        this.avoidT = rand(0.5, 1.2); this.avoidDir = Math.random() < 0.5 ? -1 : 1;
        this.stuckN++;
        if (this.stuckN >= 3) { this.stuckN = 0; this.findDetour(); }
        else if (Math.random() < 0.3 && this.goalKind !== 'zone') this.goal = null;
        // Hindernis abbauen?
        if (hitWall && Math.random() < 0.4) { this.select(0); swingHammer(this, this.eye(tv2), new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))); }
      }
    } else { this.stuckT = 0; if (moved > dt * 4) this.stuckN = Math.max(0, this.stuckN - dt * 0.5); }
    // Im Wasser schneller ans Land
    if (me.y < -0.5 && !this.goal) this.goal = new THREE.Vector3(me.x * 0.7, 0, me.z * 0.7);
  }
}
