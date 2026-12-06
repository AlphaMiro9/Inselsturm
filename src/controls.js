// Steuerung des Spielers und Kamera
import * as THREE from 'three';
import { G, clamp, lerp } from './state.js';
import { fireWeapon, swingHammer } from './combat.js';

export class Controls {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { left: false, right: false, leftPressed: false };
    this.dx = 0; this.dy = 0; this.wheel = 0;
    this.buildType = null; this.buildMat = 'holz';
    this.ads = false; this.adsT = 0;
    this.camDist = 3.4;
    this.stepAcc = 0;
    this.camPos = new THREE.Vector3();
    this.shake = 0;
    this.locked = false;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Tab') e.preventDefault();
      this.keys.add(e.code);
      this.onKey(e.code);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (e.code === 'Tab') G.ui?.showList(false); });
    addEventListener('mousemove', (e) => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) this.mouse.right = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.left = false; if (e.button === 2) this.mouse.right = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.mouse.left = false; this.mouse.right = false; this.keys.clear(); G.ui?.onUnlock(); }
    });
  }

  lock() { try { const r = this.canvas.requestPointerLock?.(); r?.catch?.(() => {}); } catch { /* z. B. im Testbrowser */ } }

  onKey(code) {
    const p = G.player;
    if (code === 'Escape') return;
    if (code === 'KeyM') { G.ui?.toggleMap(); return; }
    if (code === 'Tab') { G.ui?.showList(true); return; }
    if (!p || !p.alive || (G.phase !== 'playing' && G.phase !== 'airship')) return;
    if (code === 'Space' && G.phase === 'airship' && p.state === 'airship') { G.jumpPlayer(); return; }
    if (code === 'Space' && p.state === 'skydive') { p.state = 'glide'; G.audio.play('wind'); return; }
    const digit = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5 }[code];
    if (digit !== undefined) { this.buildType = null; p.select(digit); return; }
    if (code === 'KeyZ') this.toggleBuild('wall');
    if (code === 'KeyX') this.toggleBuild('ramp');
    if (code === 'KeyC') this.toggleBuild('floor');
    if (code === 'KeyQ' && this.buildType) G.build.rotOffset = (G.build.rotOffset + 1) % 4;
    if (code === 'KeyT') { this.buildMat = this.buildMat === 'holz' ? 'stein' : 'holz'; G.audio.play('ui'); }
    if (code === 'KeyR') p.startReload();
    if (code === 'KeyE') { const n = G.loot.nearest(p); if (n) G.loot.interact(p, n); }
    if (code === 'KeyF') this.quickMelee = true; // Schlagen mit jedem Platz
    // Rutschen: beim Sprinten ducken
    if (code === 'ControlLeft' && p.state === 'ground' && p.onGround && p.sprint && p.slideT <= 0) {
      const v = new THREE.Vector3(p.vel.x, 0, p.vel.z);
      if (v.lengthSq() > 30) { p.slideDir.copy(v.normalize()); p.slideT = 0.9; G.audio.play('wind', 0.5); }
    }
  }

  toggleBuild(t) {
    this.buildType = this.buildType === t ? null : t;
    G.build.rotOffset = 0;
    G.audio.play('ui');
  }

  update(dt) {
    const p = G.player;
    const sens = 0.0022 * G.settings.maus * (this.ads ? 0.6 / (p.weapon?.def.zoom || 1) ** 0.5 : 1);
    p.yaw -= this.dx * sens;
    p.pitch = clamp(p.pitch - this.dy * sens, -1.35, 1.25);
    this.dx = this.dy = 0;
    if (this.wheel) {
      const n = (((p.sel + this.wheel) % 6) + 6) % 6;
      this.buildType = null;
      p.select(n);
      this.wheel = 0;
    }
    if (!p.alive) return;

    if (p.state === 'airship') { this.updateCamera(dt); return; }
    if (p.state === 'ground' && !this.landHint) {
      this.landHint = true;
      G.hud.camHint('Linke Maustaste mit Hammer (1) oder F: Schlagen · Shift: Sprinten · Strg beim Sprinten: Rutschen');
      setTimeout(() => G.hud.camHint(''), 8000);
    }
    // Bewegung
    const k = this.keys;
    const fwd = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    if (k.has('KeyW')) wish.add(fwd);
    if (k.has('KeyS')) wish.sub(fwd);
    if (k.has('KeyD')) wish.add(right);
    if (k.has('KeyA')) wish.sub(right);
    if (wish.lengthSq() > 0) wish.normalize();
    p.crouch = k.has('ControlLeft') && p.state === 'ground' && p.slideT <= 0;
    // Sprinten mit Shift in jede Richtung außer rückwärts
    const shift = k.has('ShiftLeft') || k.has('ShiftRight');
    const sprintKey = G.settings.autoSprint ? !shift : shift;
    p.sprint = sprintKey && wish.lengthSq() > 0 && wish.dot(fwd) > -0.2 && !this.ads && !p.crouch && !p.healing && p.reloading <= 0;
    if (p.healing && wish.lengthSq() > 0) wish.multiplyScalar(0.45);
    const jump = k.has('Space') && p.state === 'ground';
    p.move(dt, wish, jump);
    // Schritte
    const hs = Math.hypot(p.vel.x, p.vel.z);
    if (p.onGround && hs > 1) { this.stepAcc += hs * dt; if (this.stepAcc > (p.sprint ? 2.9 : 2.1)) { this.stepAcc = 0; G.audio.play('step', p.crouch ? 0.4 : 1); } }

    // Zielen
    this.ads = this.mouse.right && p.weapon && p.state === 'ground' && !this.buildType;
    if (this.ads || this.buildType) p.aimT = Math.max(p.aimT, 0.25);
    G.hud.sprint?.(p.sprint && Math.hypot(p.vel.x, p.vel.z) > 7, p.slideT > 0);
    this.adsT = lerp(this.adsT, this.ads ? 1 : 0, Math.min(1, dt * 12));
    this.updateCamera(dt);

    // Aktionen
    const camDir = new THREE.Vector3(); G.camera.getWorldDirection(camDir);
    const origin = G.camera.position.clone().addScaledVector(camDir, this.camActual);
    if (this.buildType && p.state === 'ground') {
      G.build.showGhost(this.buildType, p, p.pitch, this.buildMat);
      if (this.mouse.left && (this.mouse.leftPressed || !this.lastBuildT || G.time - this.lastBuildT > 0.12)) {
        if (G.build.place(this.buildType, p, p.pitch, this.buildMat)) this.lastBuildT = G.time;
      }
    } else {
      G.build.showGhost(null);
      if (p.state === 'ground') {
        const it = p.item;
        const melee = this.quickMelee || (this.mouse.left && (p.sel === 0 || !it));
        if (melee) swingHammer(p, origin, camDir);
        else if (p.weapon && this.mouse.left && (p.weapon.def.auto || this.mouse.leftPressed)) {
          if (fireWeapon(p, origin, camDir, this.ads)) {
            const kick = { sniper: 0.06, shotgun: 0.05, rifle: 0.012, smg: 0.008, pistol: 0.015 }[p.weapon.def.sound] || 0.01;
            p.pitch += kick * (this.ads ? 0.6 : 1); this.shake = Math.min(0.3, this.shake + kick * 2);
          }
        } else if (it && it.kind === 'heal' && this.mouse.leftPressed) p.startHeal();
      }
    }
    this.mouse.leftPressed = false;
    this.quickMelee = false;
    // Hinweis
    const n = p.state === 'ground' ? G.loot.nearest(p) : null;
    const lab = G.loot.label(n);
    G.hud.hint(lab ? `<kbd>E</kbd>${lab.text}` : '', lab?.css);
  }

  updateCamera(dt) {
    const p = G.player, cam = G.camera;
    let pivot, dist;
    if (p.state === 'airship' && G.airship) {
      pivot = G.airship.pos.clone().add(new THREE.Vector3(0, 4, 0)); dist = 26;
    } else {
      const ground = p.state === 'ground' || p.state === 'dead';
      const sh = ground ? lerp(0.62, 0.48, this.adsT) : 0;
      const rightV = new THREE.Vector3(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
      pivot = p.pos.clone().add(new THREE.Vector3(0, p.crouch ? 1.25 : 1.68, 0)).addScaledVector(rightV, sh);
      dist = ground ? lerp(3.3, 1.7, this.adsT) : p.state === 'glide' ? 6.5 : 5.5;
    }
    this.camDist = lerp(this.camDist, dist, Math.min(1, dt * 8));
    const dir = new THREE.Vector3(Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch));
    // Kamerakollision
    let d = this.camDist;
    if (p.state !== 'airship') {
      const back = dir.clone().negate();
      const r = G.physics.raycast(pivot, back, d + 0.3, p, false);
      if (r.kind) d = Math.max(0.6, r.dist - 0.3);
    }
    this.camActual = d;
    cam.position.copy(pivot).addScaledVector(dir, -d);
    const minY = G.world.heightAt(cam.position.x, cam.position.z) + 0.3;
    if (cam.position.y < minY) cam.position.y = minY;
    if (cam.position.y < 0.4 && p.state !== 'airship') cam.position.y = 0.4;
    cam.lookAt(cam.position.clone().add(dir));
    if (this.shake > 0) { cam.rotation.z += (Math.random() - 0.5) * this.shake * 0.1; this.shake = Math.max(0, this.shake - dt * 2); }
    const zoom = this.ads && p.weapon ? p.weapon.def.zoom : 1;
    const fast = p.state === 'ground' && Math.hypot(p.vel.x, p.vel.z) > 7.5;
    const fov = G.settings.fov / lerp(1, zoom, this.adsT) + (fast ? 9 : 0) + (p.slideT > 0 ? 6 : 0) + (p.state === 'skydive' ? 10 : 0);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = lerp(cam.fov, fov, Math.min(1, dt * 12)); cam.updateProjectionMatrix(); }
    // Spieler beim Zielen mit Zielfernrohr ausblenden
    p.hideForScope = !!(this.ads && p.weapon?.def.scope && this.adsT > 0.7);
  }
}
