// Gemeinsame Spielfigur für Spieler und Computergegner
import * as THREE from 'three';
import { G, RARITY, clamp, angleDiff, rand } from './state.js';
import { WEAPONS, HEALS } from './items.js';

const GRAVITY = 24;
let nextId = 1;

export class Actor {
  constructor(name, skin, isPlayer = false) {
    this.id = nextId++;
    this.name = name; this.isPlayer = isPlayer; this.skinIndex = skin;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.bodyYaw = 0;
    this.hp = 100; this.shield = 0; this.alive = true;
    this.state = 'airship';
    this.onGround = false; this.crouch = false; this.sprint = false;
    this.slots = [null, null, null, null, null];
    this.sel = 0; // 0 = Hammer, 1..5 = Plätze
    this.ammo = { leicht: 0, mittel: 0, schwer: 0, schrot: 0 };
    this.mats = { holz: 0, stein: 0 };
    this.kills = 0; this.damageDealt = 0;
    this.reloading = 0; this.healing = null; this.fireCd = 0; this.swingCd = 0; this.bloom = 0;
    this.lastHit = 0; this.lastDamager = null;
    this.aimT = 0; this.slideT = 0; this.slideDir = new THREE.Vector3();

    const c = G.assets.character(skin);
    this.root = new THREE.Group();
    this.model = c.root; this.bones = c.bones;
    this.root.add(this.model);
    G.scene.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const [n, clip] of Object.entries(G.assets.clips)) {
      const a = this.mixer.clipAction(clip);
      this.actions[n] = a;
      if (['Shoot', 'Swing', 'Death'].includes(n)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
    }
    this.base = null;
    this.play('Idle', 0);

    this.hand = this.bones['hand_R'];
    this.held = null;
    this.glider = G.assets.prop('Glider');
    this.glider.visible = false;
    this.root.add(this.glider);
    this.hammer = G.assets.weaponModel('W_Hammer', 0x40c0ff);
    this.showHeld();
  }

  get weapon() { const it = this.sel > 0 ? this.slots[this.sel - 1] : null; return it && it.kind === 'weapon' ? it : null; }
  get item() { return this.sel > 0 ? this.slots[this.sel - 1] : null; }

  play(name, fade = 0.2) {
    if (this.base === name) return;
    const next = this.actions[name];
    if (!next) return;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (this.base) this.actions[this.base].fadeOut(fade);
    this.base = name;
  }
  oneShot(name) {
    const a = this.actions[name];
    if (!a) return;
    a.reset().setEffectiveWeight(1).play();
  }

  // Waffe in der Hand anzeigen
  showHeld() {
    if (this.held) { this.held.removeFromParent(); this.held = null; }
    const it = this.item;
    let m = null;
    if (this.sel === 0) m = this.hammer;
    else if (it && it.kind === 'weapon') {
      it.model = it.model || G.assets.weaponModel(it.def.model, RARITY[it.rarity].color);
      m = it.model;
    } else if (it && it.kind === 'heal') {
      it.model = it.model || G.assets.prop(it.def.model);
      m = it.model;
    }
    if (m) {
      if (this.sel === 0) { m.rotation.set(0, 0, 0); m.position.set(0, 0.08, 0); m.rotation.x = Math.PI * 0.1; }
      else if (it.kind === 'heal') { m.rotation.set(0, 0, 0); m.position.set(0, 0.1, -0.03); m.scale.setScalar(0.8); }
      else { m.rotation.set(-1.657, -0.26, -0.147); m.position.set(0, 0.075, -0.015); }
      this.hand.add(m);
      this.held = m;
      this.muzzle = null;
      if (it && it.kind === 'weapon') {
        const box = new THREE.Box3().setFromObject(m.clone());
        this.muzzleLen = Math.max(box.max.z, 0.3);
      }
    }
  }

  select(i) {
    if (i === this.sel || !this.alive) return;
    this.sel = i; this.reloading = 0; this.healing = null;
    this.fireCd = Math.max(this.fireCd, 0.25);
    this.showHeld();
    if (this.isPlayer) G.audio?.play('switch');
  }

  muzzleWorld(out = new THREE.Vector3()) {
    if (this.held && this.weapon) {
      out.set(0, 0.09, this.muzzleLen || 0.6);
      return this.held.localToWorld(out);
    }
    return out.copy(this.pos).add(new THREE.Vector3(0, 1.45, 0));
  }

  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + (this.crouch ? 1.15 : 1.62), this.pos.z); }

  hitSpheres() {
    const p = this.pos, cr = this.crouch ? 0.45 : 0;
    if (!this._hs) this._hs = [{ c: new THREE.Vector3(), r: 0.17, part: 'kopf' }, { c: new THREE.Vector3(), r: 0.3, part: 'koerper' }, { c: new THREE.Vector3(), r: 0.3, part: 'koerper' }, { c: new THREE.Vector3(), r: 0.24, part: 'beine' }];
    if (this.state === 'dead') return [];
    this._hs[0].c.set(p.x, p.y + 1.7 - cr, p.z);
    this._hs[1].c.set(p.x, p.y + 1.33 - cr, p.z);
    this._hs[2].c.set(p.x, p.y + 1.02 - cr * 0.7, p.z);
    this._hs[3].c.set(p.x, p.y + 0.55 - cr * 0.3, p.z);
    return this._hs;
  }

  // Inventar
  addItem(it) {
    if (it.kind === 'ammo') { this.ammo[it.ammo] = Math.min(999, this.ammo[it.ammo] + it.count); return true; }
    if (it.kind === 'mat') { this.mats[it.mat] = Math.min(999, this.mats[it.mat] + it.count); return true; }
    if (it.kind === 'heal') {
      for (const s of this.slots) if (s && s.kind === 'heal' && s.def.id === it.def.id && s.count < s.def.stack) {
        const add = Math.min(it.count, s.def.stack - s.count); s.count += add; it.count -= add;
        if (it.count <= 0) return true;
      }
    }
    const free = this.slots.findIndex((s) => !s);
    if (free < 0) return false;
    this.slots[free] = it;
    if (it.kind === 'weapon' && (this.sel === 0 || !this.weapon) && !this.isPlayer) this.select(free + 1);
    if (this.isPlayer && this.sel === free + 1) this.showHeld();
    return true;
  }

  dropSlot(i) {
    const it = this.slots[i];
    if (!it) return null;
    this.slots[i] = null;
    if (it.model) { it.model.removeFromParent(); }
    if (this.sel === i + 1) this.showHeld();
    return it;
  }

  takeDamage(amount, from, part = 'koerper', isStorm = false) {
    if (!this.alive) return null;
    let toShield = 0;
    if (!isStorm && this.shield > 0) { toShield = Math.min(this.shield, amount); this.shield -= toShield; amount -= toShield; }
    this.hp -= amount;
    this.lastHit = G.time;
    if (from) this.lastDamager = from;
    this.healing = null;
    if (this.onDamaged) this.onDamaged(from, amount + toShield);
    const res = { dmg: amount + toShield, shield: toShield > 0 && amount <= 0, killed: false };
    if (this.hp <= 0) { this.hp = 0; this.die(from, isStorm); res.killed = true; }
    return res;
  }

  die(killer, storm) {
    this.alive = false; this.state = 'dead';
    this.play('Death', 0.1);
    this.glider.visible = false;
    G.onElimination(this, killer, storm);
  }

  // Bewegung: wish = gewünschte Richtung (Welt, Länge 0..1)
  move(dt, wish, wantJump) {
    const p = this.pos;
    if (this.state === 'skydive' || this.state === 'glide') {
      const glide = this.state === 'glide';
      const sp = glide ? 13 : 20;
      this.vel.x += (wish.x * sp - this.vel.x) * Math.min(1, dt * 2);
      this.vel.z += (wish.z * sp - this.vel.z) * Math.min(1, dt * 2);
      const fall = glide ? -6.5 : -(28 + Math.max(0, -this.pitch) * 18);
      this.vel.y += (fall - this.vel.y) * Math.min(1, dt * 3);
      p.addScaledVector(this.vel, dt);
      const g = G.physics.groundAt(p.x, p.z, p.y);
      if (this.state === 'skydive' && (p.y - g < 55 || wantJump === 'glide')) this.state = 'glide';
      G.physics.collideActor(p, 0.4, 1.8);
      if (p.y <= g) { p.y = g; this.vel.set(0, 0, 0); this.state = 'ground'; this.onGround = true; if (this.isPlayer) G.audio?.play('land'); }
      return;
    }
    if (this.state !== 'ground') return;
    if (this.slideT > 0) {
      // Rutschen: schnell in eine feste Richtung, wird langsamer
      this.slideT -= dt;
      const s = 4 + 8 * Math.max(0, this.slideT) / 0.9;
      this.vel.x += (this.slideDir.x * s - this.vel.x) * Math.min(1, dt * 8);
      this.vel.z += (this.slideDir.z * s - this.vel.z) * Math.min(1, dt * 8);
    } else {
      const speed = this.crouch ? 3.0 : this.sprint ? 9.2 : 6.2;
      const accel = this.onGround ? (wish.lengthSq() > 0 ? 14 : 10) : 3.5;
      this.vel.x += (wish.x * speed - this.vel.x) * Math.min(1, dt * accel);
      this.vel.z += (wish.z * speed - this.vel.z) * Math.min(1, dt * accel);
    }
    if (wantJump && this.onGround) { this.vel.y = 8.2; this.onGround = false; if (this.isPlayer) G.audio?.play('jump'); }
    this.vel.y -= GRAVITY * dt;
    const oldY = p.y;
    p.x += this.vel.x * dt; p.z += this.vel.z * dt;
    const hitWall = G.physics.collideActor(p, 0.4, this.crouch ? 1.3 : 1.85);
    p.y += this.vel.y * dt;
    const ceil = G.physics.ceilingAt(p.x, p.z, p.y + 1.85, oldY);
    if (p.y + 1.85 > ceil && this.vel.y > 0) { p.y = ceil - 1.85; this.vel.y = 0; }
    const g = G.physics.groundAt(p.x, p.z, Math.max(oldY, p.y));
    if (p.y <= g) {
      if (!this.onGround && this.vel.y < -19) this.fallDamage(-this.vel.y);
      p.y = g; this.vel.y = Math.max(0, this.vel.y); this.onGround = true;
    } else if (this.onGround && this.vel.y <= 0 && p.y - g < 0.55) {
      p.y = g; this.vel.y = 0; // auf Hängen und Rampen bleiben
    } else {
      this.onGround = false;
    }
    // Wasser: langsam, kein Ertrinken, aber nicht tiefer als Schwimmhöhe
    if (p.y < -1.2) { p.y = -1.2; this.vel.y = Math.max(this.vel.y, 0); this.onGround = true; this.vel.x *= 0.96; this.vel.z *= 0.96; }
    // Inselrand
    const r = Math.hypot(p.x, p.z);
    if (r > 560) { p.x *= 560 / r; p.z *= 560 / r; }
    return hitWall;
  }

  fallDamage(v) {
    const d = Math.round((v - 18) * 6);
    if (G.net?.active && this.isPlayer) { if (d > 0) G.net.send({ t: 'fall', dmg: d }); return; }
    if (d > 0) this.takeDamage(d, null, 'koerper', true);
  }

  update(dt) {
    // Animation passend zum Zustand
    if (this.state === 'airship') { this.root.visible = false; return; }
    this.root.visible = !this.hideForScope && !this.farAway;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.state === 'dead') { /* bleibt */ }
    else if (this.state === 'skydive') this.play('Skydive', 0.3);
    else if (this.state === 'glide') this.play('Glide', 0.3);
    else if (!this.onGround && this.pos.y > -1.1) this.play('Jump', 0.15);
    else if (this.slideT > 0) this.play('Idle', 0.15);
    else if (hs > 7.5) this.play('Run', 0.2);
    else if (hs > 0.6) this.play(this.crouch ? 'Walk' : 'Run', 0.2);
    else this.play('Idle', 0.25);
    if (this.base === 'Run') this.actions.Run.timeScale = clamp(hs / 6.6, 0.6, 1.55);
    if (this.base === 'Walk') this.actions.Walk.timeScale = clamp(hs / 2.6, 0.6, 1.4);
    this.glider.visible = this.state === 'glide';
    if (this.held) this.held.visible = this.state === 'ground' || this.state === 'dead';
    // Körper dreht sich zur Blickrichtung (beim Laufen ohne Waffe zur Laufrichtung)
    // Beim Laufen schaut die Figur in Laufrichtung, beim Schießen/Zielen in Blickrichtung
    this.aimT -= dt;
    let targetYaw = this.yaw;
    if ((this.state === 'skydive' || this.state === 'glide') && hs > 1) targetYaw = Math.atan2(this.vel.x, this.vel.z);
    else if (this.state === 'ground' && hs > 1.2 && this.aimT <= 0) targetYaw = Math.atan2(this.vel.x, this.vel.z);
    this.bodyYaw += angleDiff(this.bodyYaw, targetYaw) * Math.min(1, dt * 14);
    this.root.position.copy(this.pos);
    if (this.crouch && this.state === 'ground') this.root.position.y -= 0.0;
    this.model.rotation.y = this.bodyYaw;
    this.model.position.y = (this.crouch || this.slideT > 0) && this.state === 'ground' ? -0.35 : 0;
    this.mixer.update(dt);
    // Oberkörper folgt dem Blick nach oben/unten
    if (this.state === 'ground' && this.alive) {
      const p = clamp(this.pitch, -1.2, 1.2);
      this.bones.spine.rotation.x += p * 0.35;
      this.bones.chest.rotation.x += p * 0.45;
      this.bones.head.rotation.x -= p * 0.2;
      // Beim Sprinten nach vorn lehnen, beim Rutschen nach hinten
      const lean = this.slideT > 0 ? 0.35 : this.sprint && hs > 7 ? -0.18 : 0;
      this.lean = (this.lean || 0) + (lean - (this.lean || 0)) * Math.min(1, dt * 8);
      this.bones.spine.rotation.x += this.lean;
    }
    if (this.healing) {
      this.healing.t += dt;
      if (this.healing.t >= this.healing.def.time) this.finishHeal();
    }
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) this.finishReload();
    }
    this.fireCd -= dt; this.swingCd -= dt;
    this.bloom = Math.max(0, this.bloom - dt * 2.2);
  }

  startReload() {
    const w = this.weapon;
    if (!w || this.reloading > 0 || w.mag >= w.def.mag || this.ammo[w.def.ammo] <= 0) return false;
    this.reloading = w.def.reload;
    if (this.isPlayer) G.audio?.play('reload');
    if (this.isPlayer && G.net?.active) G.net.send({ t: 'reload', uid: w.uid });
    return true;
  }
  finishReload() {
    const w = this.weapon;
    if (!w) return;
    const need = w.def.perShell ? Math.min(w.def.mag - w.mag, this.ammo[w.def.ammo]) : Math.min(w.def.mag - w.mag, this.ammo[w.def.ammo]);
    w.mag += need; this.ammo[w.def.ammo] -= need;
  }

  canHeal(def) {
    if (def.shield) return this.shield < def.max;
    return this.hp < def.max;
  }
  startHeal() {
    const it = this.item;
    if (!it || it.kind !== 'heal' || this.healing || !this.canHeal(it.def)) return false;
    this.healing = { def: it.def, t: 0, slot: this.sel - 1 };
    if (this.isPlayer) G.audio?.play('heal');
    if (this.isPlayer && G.net?.active) G.net.send({ t: 'heal', id: it.def.id });
    return true;
  }
  finishHeal() {
    const h = this.healing; this.healing = null;
    const it = this.slots[h.slot];
    if (!it || it.kind !== 'heal') return;
    if (this.isPlayer && G.net?.active) G.net.send({ t: 'healdone', id: h.def.id }); // Leben setzt der Server
    else if (h.def.shield) this.shield = Math.min(h.def.max, this.shield + h.def.shield);
    else this.hp = Math.min(h.def.max, this.hp + h.def.hp);
    it.count--;
    if (it.count <= 0) { this.dropSlot(h.slot); }
    if (this.isPlayer) G.audio?.play('healed');
  }

  remove() { G.scene.remove(this.root); }
}

export function bestWeaponSlot(actor, dist) {
  let best = -1, score = -1;
  actor.slots.forEach((s, i) => {
    if (!s || s.kind !== 'weapon') return;
    if (s.mag <= 0 && actor.ammo[s.def.ammo] <= 0) return;
    const d = s.def;
    let sc = d.dmg * d.rate * d.pellets * RARITY[s.rarity].mult;
    if (dist < 12 && d.id === 'donner') sc *= 2.2;
    if (dist > 60 && d.id === 'fernblick') sc *= 4;
    if (dist > 50 && d.range < 60) sc *= 0.1;
    if (s.mag <= 0) sc *= 0.3;
    if (sc > score) { score = sc; best = i; }
  });
  return best;
}
export { rand, WEAPONS, HEALS };
