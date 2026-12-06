// Effekte: Leuchtspuren, Mündungsfeuer, Partikel, Schadenszahlen
import * as THREE from 'three';
import { G, rand } from './state.js';
import { softDot } from './textures.js';

const MAXP = 1500;

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
    this.tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    this.tracerGeo.rotateX(Math.PI / 2);
    this.tracerGeo.translate(0, 0, 0.5);
    // Partikel
    const g = new THREE.BufferGeometry();
    this.pPos = new Float32Array(MAXP * 3); this.pCol = new Float32Array(MAXP * 3); this.pSize = new Float32Array(MAXP);
    this.pVel = new Float32Array(MAXP * 3); this.pLife = new Float32Array(MAXP); this.pMax = new Float32Array(MAXP); this.pGrav = new Float32Array(MAXP);
    this.pBase = new Float32Array(MAXP);
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.pSize, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: softDot() }, scale: { value: 600 } },
      vertexShader: `attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size * 600.0 / -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); if (t.a < 0.02) discard; gl_FragColor = vec4(vC * 1.6, t.a); }`,
      transparent: true, depthWrite: false, vertexColors: true, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    this.pi = 0;
    // Mündungsfeuer-Licht
    this.flash = new THREE.PointLight(0xffc070, 0, 8, 2);
    scene.add(this.flash);
    this.flashT = 0;
    this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: 0xffd090, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flashSprite.scale.setScalar(0.6);
    this.flashSprite.visible = false;
    scene.add(this.flashSprite);
    this.numbers = [];
    this.rings = [];
  }

  particle(p, v, color, size, life, grav = 9) {
    const i = this.pi = (this.pi + 1) % MAXP;
    this.pPos[i * 3] = p.x; this.pPos[i * 3 + 1] = p.y; this.pPos[i * 3 + 2] = p.z;
    this.pVel[i * 3] = v.x; this.pVel[i * 3 + 1] = v.y; this.pVel[i * 3 + 2] = v.z;
    const c = color instanceof THREE.Color ? color : new THREE.Color(color);
    this.pCol[i * 3] = c.r; this.pCol[i * 3 + 1] = c.g; this.pCol[i * 3 + 2] = c.b;
    this.pBase[i] = size; this.pSize[i] = size; this.pLife[i] = life; this.pMax[i] = life; this.pGrav[i] = grav;
  }

  burst(p, color, n = 12, speed = 4, size = 0.25, life = 0.5, grav = 9) {
    const v = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      v.set(rand(-1, 1), rand(-0.2, 1.2), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1));
      this.particle(p, v, color, size * rand(0.6, 1.3), life * rand(0.6, 1.2), grav);
    }
  }

  tracer(from, to, color = 0xfff0a0, width = 0.025) {
    const m = new THREE.Mesh(this.tracerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(from);
    m.lookAt(to);
    m.scale.set(width, width, from.distanceTo(to));
    this.scene.add(m);
    this.tracers.push({ m, t: 0.09 });
  }

  muzzle(p, near) {
    this.burst(p, 0xffc060, 4, 2, 0.18, 0.08, 0);
    if (near) {
      this.flash.position.copy(p); this.flash.intensity = 30; this.flashT = 0.05;
      this.flashSprite.position.copy(p); this.flashSprite.visible = true; this.flashSprite.material.rotation = Math.random() * 6;
    }
  }

  impact(p, kind) {
    if (kind === 'actor') this.burst(p, 0x6fe8ff, 10, 3.5, 0.2, 0.35, 4);
    else if (kind === 'holz') this.burst(p, 0xc08040, 8, 4, 0.22, 0.6);
    else if (kind === 'stein') this.burst(p, 0xa0a4b0, 8, 4, 0.22, 0.6);
    else this.burst(p, 0xd8c8a0, 6, 3, 0.2, 0.45);
  }

  ring(p, color, maxR = 3) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.copy(p);
    this.scene.add(m);
    this.rings.push({ m, t: 0, maxR });
  }

  damageNumber(p, n, kind) {
    const el = document.createElement('div');
    el.className = 'schadenszahl ' + (kind || '');
    el.textContent = Math.round(n);
    document.body.appendChild(el);
    this.numbers.push({ el, p: p.clone(), t: 0, vx: rand(-0.6, 0.6) });
  }

  update(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.t -= dt;
      tr.m.material.opacity = Math.max(0, tr.t / 0.09);
      if (tr.t <= 0) { this.scene.remove(tr.m); tr.m.material.dispose(); this.tracers.splice(i, 1); }
    }
    for (let i = 0; i < MAXP; i++) {
      if (this.pLife[i] <= 0) { this.pSize[i] = 0; continue; }
      this.pLife[i] -= dt;
      this.pVel[i * 3 + 1] -= this.pGrav[i] * dt;
      this.pPos[i * 3] += this.pVel[i * 3] * dt; this.pPos[i * 3 + 1] += this.pVel[i * 3 + 1] * dt; this.pPos[i * 3 + 2] += this.pVel[i * 3 + 2] * dt;
      this.pSize[i] = this.pBase[i] * Math.max(0, this.pLife[i] / this.pMax[i]);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true; a.size.needsUpdate = true; a.color.needsUpdate = true;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { this.flash.intensity = 0; this.flashSprite.visible = false; } }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt;
      const s = 0.3 + r.t * r.maxR * 2.5; r.m.scale.setScalar(s); r.m.material.opacity = Math.max(0, 0.8 - r.t * 2);
      if (r.t > 0.4) { this.scene.remove(r.m); this.rings.splice(i, 1); }
    }
    const v = new THREE.Vector3();
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i]; n.t += dt;
      v.copy(n.p); v.y += n.t * 1.2; v.x += n.vx * n.t;
      v.project(G.camera);
      if (v.z > 1 || n.t > 0.9) { n.el.remove(); this.numbers.splice(i, 1); continue; }
      n.el.style.left = ((v.x + 1) / 2) * innerWidth + 'px';
      n.el.style.top = ((1 - v.y) / 2) * innerHeight + 'px';
      n.el.style.opacity = String(1 - Math.max(0, n.t - 0.5) * 2.5);
    }
  }

  clear() {
    for (const n of this.numbers) n.el.remove();
    this.numbers = [];
    for (const t of this.tracers) this.scene.remove(t.m);
    this.tracers = [];
    this.pLife.fill(0);
  }
}
