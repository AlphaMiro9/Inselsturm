// Schießen, Treffer, Hammer
import * as THREE from 'three';
import { G, rand } from './state.js';
import { weaponDamage } from './items.js';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3();

function spreadDir(dir, deg) {
  if (deg <= 0) return dir.clone();
  const r = THREE.MathUtils.degToRad(deg) * Math.sqrt(Math.random());
  const a = Math.random() * Math.PI * 2;
  const up = Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const s = new THREE.Vector3().crossVectors(dir, up).normalize();
  const u = new THREE.Vector3().crossVectors(s, dir).normalize();
  return dir.clone().addScaledVector(s, Math.cos(a) * Math.tan(r)).addScaledVector(u, Math.sin(a) * Math.tan(r)).normalize();
}

// origin/dir: Zielstrahl (Kamera beim Spieler, Augen beim Bot)
export function fireWeapon(actor, origin, dir, ads, extraSpread = 0) {
  const w = actor.weapon;
  if (!w || actor.fireCd > 0 || actor.reloading > 0 || actor.healing) return false;
  if (w.mag <= 0) { if (!actor.startReload() && actor.isPlayer) G.audio.play('empty'); actor.fireCd = 0.3; return false; }
  const d = w.def;
  w.mag--;
  actor.fireCd = 1 / d.rate;
  actor.aimT = 1.2;
  const mp = G.net?.active && actor.isPlayer;
  if (mp) G.net.send({ t: 'shoot', uid: w.uid, o: [+origin.x.toFixed(2), +origin.y.toFixed(2), +origin.z.toFixed(2)], d: [+dir.x.toFixed(4), +dir.y.toFixed(4), +dir.z.toFixed(4)] });
  const moving = Math.hypot(actor.vel.x, actor.vel.z) > 1 ? 1.4 : 1;
  const air = actor.onGround ? 1 : 2;
  const base = (ads ? d.adsSpread : d.spread) * moving * air * (actor.crouch ? 0.75 : 1) + actor.bloom + extraSpread;
  actor.bloom = Math.min(4, actor.bloom + d.bloom);
  const muzzle = actor.muzzleWorld(v1.clone());
  const near = G.player && actor.pos.distanceTo(G.player.pos) < 40;
  G.fx.muzzle(muzzle, near || actor.isPlayer);
  G.audio.playAt(d.sound, actor.pos, actor.isPlayer);
  actor.oneShot('Shoot');
  let hitAny = null;
  for (let k = 0; k < d.pellets; k++) {
    const dd = spreadDir(dir, d.pellets > 1 ? d.spread * (ads ? 0.8 : 1) : base);
    const r = G.physics.raycast(origin, dd, d.range, actor);
    const end = r.point;
    if (k < 3 || Math.random() < 0.3) G.fx.tracer(muzzle, end, d.id === 'fernblick' ? 0x9ff4ff : 0xffe9a0, d.id === 'fernblick' ? 0.04 : 0.022);
    if (r.kind === 'actor' && r.hit.isRemote) {
      // Mehrspieler: Treffer melden, Schaden rechnet der Server
      if (mp) G.net.send({ t: 'hit', to: r.hit.netId, uid: w.uid, part: r.part });
      G.fx.impact(end, 'actor');
      G.hud.hitMarker(r.part === 'kopf', false);
      G.audio.play(r.part === 'kopf' ? 'headshot' : 'hit');
      hitAny = r.hit;
    } else if (r.kind === 'actor') {
      const head = r.part === 'kopf';
      let dmg = weaponDamage(w) * (head ? d.head : 1);
      const falloff = d.pellets > 1 ? Math.max(0.35, 1 - Math.max(0, r.dist - 8) / 30) : Math.max(0.6, 1 - Math.max(0, r.dist - d.range * 0.6) / d.range);
      dmg *= falloff;
      if (!actor.isPlayer && !r.hit.isPlayer) dmg *= 0.18; // Bots untereinander schwächer, damit mehr für den Spieler übrig bleiben
      const res = r.hit.takeDamage(dmg, actor, r.part);
      if (res) {
        actor.damageDealt += res.dmg;
        G.fx.impact(end, 'actor');
        if (actor.isPlayer) {
          G.fx.damageNumber(end, res.dmg, head ? 'kopf' : res.shield ? 'schild' : '');
          G.hud.hitMarker(head, res.killed);
          G.audio.play(head ? 'headshot' : 'hit');
        }
        hitAny = r.hit;
      }
    } else if (r.kind === 'collider') {
      damageCollider(r.hit, weaponDamage(w) * (d.pellets > 1 ? 1 : 1), actor, end);
    } else if (r.kind === 'terrain') {
      G.fx.impact(end, 'terrain');
    }
  }
  return true;
}

export function damageCollider(c, dmg, actor, point) {
  if (c.kind === 'build') {
    G.build.damage(c.piece, dmg, actor);
    G.fx.impact(point, c.piece.mat);
  } else if (c.kind === 'harvest' && actor && !actor.isPlayer) {
    G.fx.impact(point, c.mat);
  } else {
    G.fx.impact(point, c.mat || 'stein');
  }
}

// Bauhammer: Abbauen von Bäumen, Steinen, Kisten und Bauteilen
export function swingHammer(actor, origin, dir) {
  if (actor.swingCd > 0) return;
  actor.swingCd = actor.isPlayer ? 0.5 : 1.0;
  actor.aimT = 0.8;
  actor.oneShot('Swing');
  let r = G.physics.raycast(origin, dir, actor.isPlayer ? 4.2 + 3.2 : 3.2, actor);
  // Nahkampf-Hilfe: Gegner direkt vor einem wird auch getroffen, wenn man nicht genau zielt
  if (actor.isPlayer && r.kind !== 'actor') {
    const fx = Math.sin(actor.yaw), fz = Math.cos(actor.yaw);
    let best = null, bd = 3.3;
    for (const a of G.actors) {
      if (a === actor || !a.alive || a.state !== 'ground') continue;
      const dx = a.pos.x - actor.pos.x, dz = a.pos.z - actor.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && Math.abs(a.pos.y - actor.pos.y) < 1.6 && (dx * fx + dz * fz) / (d || 1) > 0.55) { bd = d; best = a; }
    }
    if (best && G.physics.lineOfSight(actor.eye(new THREE.Vector3()), best.eye(new THREE.Vector3()), actor, best)) {
      r = { kind: 'actor', hit: best, part: 'koerper', point: best.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), dist: bd };
    }
  }
  if (actor.isPlayer) G.audio.play('swing');
  if (r.kind === 'collider') {
    const c = r.hit;
    if (c.kind === 'harvest') harvest(c, actor, r.point);
    else if (c.kind === 'build') { G.build.damage(c.piece, 50, actor); G.fx.impact(r.point, c.piece.mat); }
    else G.fx.impact(r.point, 'stein');
  } else if (r.kind === 'actor' && r.hit.isRemote) {
    if (G.net?.active) G.net.send({ t: 'hit', to: r.hit.netId, uid: 'hammer', part: 'koerper' });
    G.hud.hitMarker(false, false); G.audio.play('hit');
  } else if (r.kind === 'actor') {
    const res = r.hit.takeDamage(actor.isPlayer ? 20 : r.hit.isPlayer ? 12 : 3, actor, 'koerper');
    if (res && actor.isPlayer) { G.fx.damageNumber(r.point, res.dmg); G.hud.hitMarker(false, res.killed); G.audio.play('hit'); G.ctrl.shake = Math.min(0.3, G.ctrl.shake + 0.12); }
    // kleiner Rückstoß
    const kb = new THREE.Vector3().subVectors(r.hit.pos, actor.pos).setY(0).normalize();
    r.hit.vel.addScaledVector(kb, 4); if (r.hit.onGround) r.hit.vel.y = Math.max(r.hit.vel.y, 2.5);
  }
}

function harvest(c, actor, point) {
  const gain = c.mat === 'holz' ? 12 : 10;
  actor.mats[c.mat] = Math.min(999, actor.mats[c.mat] + gain);
  c.hp -= 50;
  G.fx.impact(point, c.mat);
  if (actor.isPlayer) {
    G.audio.play(c.mat === 'holz' ? 'woodhit' : 'stonehit');
    G.fx.damageNumber(point, gain, 'schild');
    G.hud.hitMarker(false, false);
  }
  // kleines Wackeln
  if (c.inst) {
    const e = c.inst;
    G.world.setInstanceScale(e, 0.92);
    setTimeout(() => { if (!c.removed) G.world.setInstanceScale(e, 1); }, 90);
  } else if (c.obj) {
    c.obj.scale.setScalar(0.92); setTimeout(() => c.obj && c.obj.scale.setScalar(1), 90);
  }
  if (c.hp <= 0) {
    G.physics.remove(c);
    G.fx.burst(v2.set((c.min.x + c.max.x) / 2, c.min.y + 1, (c.min.z + c.max.z) / 2), c.mat === 'holz' ? 0xc08040 : 0xa0a4b0, 26, 6, 0.35, 0.9);
    if (c.inst) G.world.setInstanceScale(c.inst, 0.0001);
    if (c.obj) c.obj.removeFromParent();
    if (actor.isPlayer) G.audio.play('break');
  }
}

export { spreadDir };
