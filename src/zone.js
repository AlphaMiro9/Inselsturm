// Der Sturm: schrumpfende Zone
import * as THREE from 'three';
import { G, rand, lerp } from './state.js';
import { stormTexture } from './textures.js';
import { PHASES, ZONE_START_R, ZONE_START_T } from './items.js';

// Phasen stehen in items.js (gemeinsam mit dem Server)

export class Zone {
  constructor(scene) {
    const tex = stormTexture();
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(8, 1);
    this.tex = tex;
    this.mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, color: 0xb090ff });
    this.wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 420, 96, 1, true), this.mat);
    this.wall.position.y = 150;
    this.wall.renderOrder = 4;
    scene.add(this.wall);
    this.reset();
  }

  reset() {
    this.center = new THREE.Vector2(0, 0);
    this.radius = ZONE_START_R;
    this.from = { c: this.center.clone(), r: this.radius };
    this.next = null;
    this.phase = -1;
    this.state = 'start';
    this.plan = null; // im Mehrspieler: feste Mittelpunkte vom Server
    this.timer = ZONE_START_T; // Zeit bis der Sturm sich das erste Mal zeigt
    this.dmg = 1;
    this.wall.scale.set(this.radius, 1, this.radius);
    this.wall.position.x = 0; this.wall.position.z = 0;
  }

  pickNext() {
    this.phase++;
    if (this.phase >= PHASES.length) { this.state = 'end'; return; }
    const ph = PHASES[this.phase];
    const maxOff = Math.max(0, this.radius - ph.r) * 0.8;
    let c;
    if (this.plan) { const p = this.plan[this.phase]; c = new THREE.Vector2(p.x, p.z); }
    else for (let k = 0; k < 40; k++) {
      const a = rand(0, Math.PI * 2), d = rand(0, maxOff);
      c = new THREE.Vector2(this.center.x + Math.cos(a) * d, this.center.y + Math.sin(a) * d);
      if (G.world.heightAt(c.x, c.y) > 1 && Math.hypot(c.x, c.y) < 380) break;
    }
    this.next = { c, r: ph.r };
    this.state = 'wait';
    this.timer = ph.wait;
    this.dmg = ph.dmg;
    G.hud?.announce('Der Sturm zieht auf!', 'Neue sichere Zone auf der Karte');
    G.audio?.play('alarm');
  }

  update(dt) {
    this.timer -= dt;
    if (this.state === 'start' && this.timer <= 0) this.pickNext();
    else if (this.state === 'wait' && this.timer <= 0) {
      this.state = 'shrink';
      this.from = { c: this.center.clone(), r: this.radius };
      this.timer = PHASES[this.phase].shrink;
      G.hud?.announce('Der Sturm schrumpft!', '');
    } else if (this.state === 'shrink') {
      const T = PHASES[this.phase].shrink;
      const k = 1 - Math.max(0, this.timer) / T;
      this.center.lerpVectors(this.from.c, this.next.c, k);
      this.radius = lerp(this.from.r, this.next.r, k);
      if (this.timer <= 0) { this.center.copy(this.next.c); this.radius = this.next.r; this.pickNext(); }
    }
    this.wall.visible = this.state !== 'start' && G.phase !== 'menu';
    const r = Math.max(0.5, this.radius);
    this.wall.scale.set(r, 1, r);
    this.wall.position.x = this.center.x; this.wall.position.z = this.center.y;
    this.tex.offset.x += dt * 0.02; this.tex.offset.y = Math.sin(G.time * 0.3) * 0.05;
  }

  outside(p) { return Math.hypot(p.x - this.center.x, p.z - this.center.y) > this.radius; }
  distanceOutside(p) { return Math.hypot(p.x - this.center.x, p.z - this.center.y) - this.radius; }
  timeText() {
    const t = Math.max(0, Math.ceil(this.timer));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }
  label() {
    if (this.state === 'start') return 'Sturm bildet sich';
    if (this.state === 'wait') return 'Sturm schrumpft in';
    if (this.state === 'shrink') return 'Sturm schrumpft';
    return 'Letzte Zone';
  }
}
