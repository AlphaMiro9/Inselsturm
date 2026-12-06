// Die Insel: Gelände, Wasser, Himmel, Orte, Pflanzen, Kisten und Beute-Punkte
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { G, ISLAND_RADIUS, fbm, smoothstep, lerp, mulberry32, clamp } from './state.js';
import { boxCollider } from './physics.js';
import { groundDetail } from './textures.js';

const SIZE = 1120, N = 448;

export const POIS = [
  { name: 'Leuchtturmklippe', x: 300, z: -250, r: 36 },
  { name: 'Mühlenhof', x: -190, z: 110, r: 42 },
  { name: 'Palmenbucht', x: 110, z: 320, r: 38 },
  { name: 'Turmruine', x: 185, z: 75, r: 26 },
  { name: 'Kistendorf', x: -80, z: -190, r: 48 },
  { name: 'Kiefernhain', x: -320, z: -110, r: 42 },
  { name: 'Lager Mitte', x: 10, z: 10, r: 34 },
  { name: 'Sturmhafen', x: -240, z: 300, r: 32 },
  { name: 'Glanzstadt', x: 250, z: -40, r: 72 },
  { name: 'Felsenfort', x: 40, z: -330, r: 40 },
  { name: 'Sumpfwinkel', x: -320, z: 150, r: 34 },
  { name: 'Kraterbucht', x: -170, z: -330, r: 40 },
];

function rawHeight(x, z) {
  const d = Math.hypot(x, z) / ISLAND_RADIUS;
  const n = fbm(x * 0.006, z * 0.006);
  const coast = 1 - smoothstep(0.74, 1.0, d + n * 0.12);
  const rolling = (fbm(x * 0.003 + 5, z * 0.003 - 3) * 0.5 + 0.5) * 10;
  const hills = Math.pow(Math.max(0, fbm(x * 0.0045 + 20, z * 0.0045 - 7)), 1.4) * 32;
  const mountain = 48 * Math.exp(-((x - 185) ** 2 + (z - 75) ** 2) / (2 * 50 ** 2));
  const cliff = 16 * Math.exp(-((x - 300) ** 2 + (z + 250) ** 2) / (2 * 40 ** 2));
  const land = 1.6 + rolling + hills + mountain + cliff + fbm(x * 0.05, z * 0.05) * 0.8;
  return lerp(-10, land, coast);
}

export class World {
  constructor() {
    this.group = new THREE.Group();
    this.anim = [];
    this.lootSpots = [];
    this.chestSpots = [];
    this.instanced = {};
    this.cull = []; this.cullT = 0;
  }

  build(scene, assets, physics, onProgress) {
    this.assets = assets; this.physics = physics;
    scene.add(this.group);
    // POI-Höhen bestimmen
    for (const p of POIS) p.h = Math.max(2.2, rawHeight(p.x, p.z));
    POIS.find((p) => p.name === 'Turmruine').h = rawHeight(185, 75) - 2;
    POIS.find((p) => p.name === 'Leuchtturmklippe').h = rawHeight(300, -250) - 1;
    this.computeHeights();
    onProgress(0.6, 'Gelände wird geformt …');
    this.buildTerrain();
    this.buildWater();
    this.buildSky(scene);
    onProgress(0.7, 'Orte werden gebaut …');
    this.buildPOIs();
    onProgress(0.8, 'Bäume wachsen …');
    this.buildNature();
    this.buildGrass();
    this.buildClouds();
    this.mapCanvas = this.makeMap();
  }

  height(x, z) {
    let h = rawHeight(x, z);
    for (const p of POIS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r) h = lerp(h, p.h, smoothstep(p.r, p.r * 0.55, d));
    }
    return h;
  }

  computeHeights() {
    this.hgrid = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = -SIZE / 2 + (i / N) * SIZE, z = -SIZE / 2 + (j / N) * SIZE;
      this.hgrid[j * (N + 1) + i] = this.height(x, z);
    }
  }

  heightAt(x, z) {
    const fx = clamp(((x + SIZE / 2) / SIZE) * N, 0, N - 0.0001), fz = clamp(((z + SIZE / 2) / SIZE) * N, 0, N - 0.0001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const H = this.hgrid, W = N + 1;
    const a = H[j * W + i], b = H[j * W + i + 1], c = H[(j + 1) * W + i], d = H[(j + 1) * W + i + 1];
    // gleiche Dreiecksaufteilung wie PlaneGeometry
    if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  normalAt(x, z) {
    const e = 1;
    return new THREE.Vector3(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }

  groundColor(x, z, h, slope) {
    const n = fbm(x * 0.04 + 3, z * 0.04) * 0.5 + 0.5;
    const n2 = fbm(x * 0.15, z * 0.15) * 0.5 + 0.5;
    const c = new THREE.Color();
    const sand = new THREE.Color(0xe9d39a), wetSand = new THREE.Color(0xb59a62);
    const grass1 = new THREE.Color(0x5fae3c), grass2 = new THREE.Color(0x3e8a30), grass3 = new THREE.Color(0x8cc04a);
    const dirt = new THREE.Color(0x8a6a43), rock = new THREE.Color(0x7d7f86), rockD = new THREE.Color(0x5d6068);
    if (h < -0.2) c.copy(wetSand).lerp(new THREE.Color(0x7a6a4a), clamp(-h / 8, 0, 1));
    else if (h < 1.9 + n * 1.2) c.copy(sand).lerp(wetSand, clamp(1 - h / 0.6, 0, 1) * 0.6);
    else {
      c.copy(grass1).lerp(grass2, n).lerp(grass3, clamp(n2 - 0.55, 0, 1) * 1.5);
      if (n2 < 0.25) c.lerp(dirt, (0.25 - n2) * 2.5);
      if (h > 28) c.lerp(rock, clamp((h - 28) / 10, 0, 0.6));
    }
    if (slope < 0.8) c.lerp(n2 > 0.5 ? rock : rockD, clamp((0.8 - slope) * 4, 0, 1));
    for (const p of POIS) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r * 0.7 && h > 1.5) c.lerp(new THREE.Color(0xa58c64), smoothstep(p.r * 0.7, p.r * 0.3, d) * 0.35 * (n2 + 0.3));
    }
    return c;
  }

  buildTerrain() {
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, N, N);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      const i = k % (N + 1), j = Math.floor(k / (N + 1));
      const h = this.hgrid[j * (N + 1) + i];
      pos.setY(k, h);
    }
    geo.computeVertexNormals();
    const nor = geo.attributes.normal;
    for (let k = 0; k < pos.count; k++) {
      const c = this.groundColor(pos.getX(k), pos.getZ(k), pos.getY(k), nor.getY(k));
      colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: groundDetail(), roughness: 0.95, metalness: 0, envMapIntensity: 0.4 });
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.group.add(this.terrain);
    // Meeresboden weit draußen
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x6e6448 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -10.5;
    this.group.add(sea);
  }

  buildWater() {
    // Höhenkarte für Schaum an der Küste
    const R = 256, data = new Uint8Array(R * R * 4);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const x = -SIZE / 2 + (i / (R - 1)) * SIZE, z = -SIZE / 2 + (j / (R - 1)) * SIZE;
      const h = clamp((this.heightAt(x, z) + 12) / 40, 0, 1);
      data[(j * R + i) * 4] = h * 255; data[(j * R + i) * 4 + 3] = 255;
    }
    const htex = new THREE.DataTexture(data, R, R, THREE.RGBAFormat);
    htex.magFilter = htex.minFilter = THREE.LinearFilter; htex.needsUpdate = true;
    this.waterUniforms = {
      uTime: { value: 0 }, uHeight: { value: htex }, uSize: { value: SIZE },
      uSun: { value: new THREE.Vector3(0.5, 0.6, 0.3).normalize() },
      uDeep: { value: new THREE.Color(0x0a4f8f) }, uShallow: { value: new THREE.Color(0x2ad4d0) },
      uSky: { value: new THREE.Color(0x9ad4ff) },
      fogColor: { value: new THREE.Color() }, fogNear: { value: 0 }, fogFar: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms, transparent: true, fog: true,
      vertexShader: /* glsl */`
        uniform float uTime; varying vec3 vW; varying vec3 vN; varying float vFogDepth;
        void main(){
          vec3 p = position;
          vec4 w = modelMatrix * vec4(p,1.0);
          float a = sin(w.x*0.08 + uTime*1.1)*0.18 + sin(w.z*0.11 - uTime*0.9)*0.14 + sin((w.x+w.z)*0.21 + uTime*1.7)*0.06;
          w.y += a;
          vN = normalize(vec3(-cos(w.x*0.08+uTime*1.1)*0.0144 - cos((w.x+w.z)*0.21+uTime*1.7)*0.0126, 1.0, cos(w.z*0.11-uTime*0.9)*0.0154 - cos((w.x+w.z)*0.21+uTime*1.7)*0.0126));
          vW = w.xyz;
          vec4 mv = viewMatrix * w; vFogDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform sampler2D uHeight; uniform float uSize; uniform vec3 uSun; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky;
        uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
        varying vec3 vW; varying vec3 vN; varying float vFogDepth;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 uv = (vW.xz + uSize*0.5)/uSize;
          float ground = -12.0 + texture2D(uHeight, uv).r*40.0;
          if (uv.x<0.0||uv.x>1.0||uv.y<0.0||uv.y>1.0) ground = -12.0;
          float depth = max(0.0, vW.y - ground);
          vec2 q = vW.xz*0.35;
          float n1 = noise(q + vec2(uTime*0.4, uTime*0.3)), n2 = noise(q*2.3 - vec2(uTime*0.5, -uTime*0.2));
          vec3 N = normalize(vN + vec3((n1-0.5)*0.25, 0.0, (n2-0.5)*0.25));
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 7.0, depth));
          col = mix(col, uSky, fres*0.55);
          vec3 H = normalize(uSun + V);
          float spec = pow(max(dot(N, H), 0.0), 180.0)*2.2;
          float caust = smoothstep(0.55, 0.9, noise(vW.xz*0.6 + uTime*0.3)*noise(vW.xz*0.45 - uTime*0.25)*2.0) * (1.0 - smoothstep(0.0, 3.0, depth));
          float foamLine = 1.0 - smoothstep(0.0, 1.3 + n1*0.8, depth);
          float waves = smoothstep(0.6, 1.0, sin(depth*3.0 - uTime*2.2 + n2*3.0)) * (1.0 - smoothstep(0.0, 2.5, depth));
          float foam = clamp(foamLine*0.9 + waves*0.5, 0.0, 1.0) * step(0.02, depth+0.02);
          col += caust*0.18;
          col = mix(col, vec3(1.0), foam*0.85);
          col += spec;
          float alpha = mix(0.55, 0.93, smoothstep(0.0, 4.0, depth)) + foam*0.3;
          float f = smoothstep(fogNear, fogFar, vFogDepth);
          gl_FragColor = vec4(mix(col, fogColor, f), clamp(alpha,0.0,1.0));
        }`,
    });
    const geo = new THREE.PlaneGeometry(4000, 4000, 320, 320);
    geo.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(geo, mat);
    this.water.renderOrder = 2;
    this.group.add(this.water);
  }

  buildSky(scene) {
    const sky = new Sky();
    sky.scale.setScalar(4500);
    const u = sky.material.uniforms;
    u.turbidity.value = 4; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.85;
    const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(48), THREE.MathUtils.degToRad(140));
    u.sunPosition.value.copy(sun);
    this.sunDir = sun.clone();
    this.waterUniforms.uSun.value.copy(sun);
    this.sky = sky;
    scene.add(sky);
    // Umgebungslicht aus dem Himmel (Spiegelungen)
    const pm = new THREE.PMREMGenerator(G.renderer);
    const envScene = new THREE.Scene();
    envScene.add(sky.clone());
    scene.environment = pm.fromScene(envScene, 0, 1, 5000).texture;
    scene.environmentIntensity = 0.3;
    scene.fog = new THREE.Fog(0xbfe0f5, 300, 1600);
    this.waterUniforms.fogColor.value.copy(scene.fog.color);
    this.waterUniforms.fogNear.value = scene.fog.near; this.waterUniforms.fogFar.value = scene.fog.far;

    const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x5a7040, 0.55);
    scene.add(hemi);
    const dl = new THREE.DirectionalLight(0xfff1d6, 2.2);
    dl.position.copy(sun).multiplyScalar(200);
    dl.castShadow = true;
    dl.shadow.mapSize.set(2048, 2048);
    const s = dl.shadow.camera; s.left = -70; s.right = 70; s.top = 70; s.bottom = -70; s.near = 10; s.far = 500;
    dl.shadow.bias = -0.0004; dl.shadow.normalBias = 0.04;
    scene.add(dl); scene.add(dl.target);
    this.sun = dl;
  }

  // ---------- Bauwerke
  addModel(name, x, y, z, rotY = 0, scale = 1) {
    const m = this.assets.mergedProp(name);
    m.position.set(x, y, z); m.rotation.y = rotY; m.scale.setScalar(scale);
    this.group.add(m);
    const big = { House: 1, Tower: 1, Lighthouse: 1, Windmill: 1, WindmillBlades: 1, Dock: 1 };
    this.cull.push({ obj: m, x, z, max: big[name] ? 900 : 280 });
    return m;
  }

  // Lokale Box (Mitte+Größe) mit Drehung in Vierteln in die Welt bringen
  addBox(x, y, z, rotQ, lc, ls, extra = {}) {
    const c = Math.round(Math.cos(rotQ)), s = Math.round(Math.sin(rotQ));
    const wx = x + lc[0] * c + lc[2] * s, wz = z - lc[0] * s + lc[2] * c;
    const sx = c !== 0 ? ls[0] : ls[2], sz = c !== 0 ? ls[2] : ls[0];
    return this.physics.add(boxCollider(wx, y + lc[1], wz, sx, ls[1], sz, { kind: 'static', ...extra }));
  }

  house(x, z, rot) {
    const y = this.heightAt(x, z) - 0.05;
    this.addModel('House', x, y, z, rot);
    const B = (c, s) => this.addBox(x, y, z, rot, c, s);
    B([0, 0.15, 0], [6, 0.3, 5]);
    B([0, 1.9, -2.35], [6, 3.2, 0.3]);
    B([2.85, 1.9, 0], [0.3, 3.2, 5]); B([-2.85, 1.9, 0], [0.3, 3.2, 5]);
    B([1.9, 1.9, 2.35], [2.2, 3.2, 0.3]); B([-1.9, 1.9, 2.35], [2.2, 3.2, 0.3]);
    B([0, 3.0, 2.35], [1.6, 1.0, 0.3]);
    B([0, 4.05, 0], [6.6, 1.1, 5.6]);
    const loc = (lx, lz) => { const c = Math.round(Math.cos(rot)), s = Math.round(Math.sin(rot)); return [x + lx * c + lz * s, z - lx * s + lz * c]; };
    const [cx, cz] = loc(-1.6, -1.4);
    this.chestSpots.push({ x: cx, y: y + 0.3, z: cz, rot: rot + Math.PI, chance: 0.75 });
    const [lx, lz] = loc(1.4, 0.4);
    this.lootSpots.push({ x: lx, y: y + 0.3, z: lz });
    const [ox, oz] = loc(0, 4.2);
    this.lootSpots.push({ x: ox, y: this.heightAt(ox, oz), z: oz });
  }

  buildPOIs() {
    const P = Object.fromEntries(POIS.map((p) => [p.name, p]));
    // Leuchtturmklippe
    { const p = P['Leuchtturmklippe']; const y = this.heightAt(p.x, p.z);
      this.addModel('Lighthouse', p.x, y - 0.2, p.z);
      this.physics.add(boxCollider(p.x, y + 7.2, p.z, 3.6, 15, 3.6, { kind: 'static' }));
      const beam = new THREE.Mesh(new THREE.ConeGeometry(3, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.geometry.translate(0, -20, 0); beam.geometry.rotateX(-Math.PI / 2);
      const piv = new THREE.Group(); piv.position.set(p.x, y + 15.3, p.z); piv.add(beam); this.group.add(piv);
      this.anim.push((t) => { piv.rotation.y = t * 0.6; });
      this.house(p.x - 12, p.z + 6, Math.PI / 2);
      this.chestSpots.push({ x: p.x + 2.8, y: y, z: p.z + 2.6, rot: 0.6, chance: 1 });
      for (let i = 0; i < 5; i++) this.lootSpots.push({ x: p.x + Math.cos(i) * 7, y: 0, z: p.z + Math.sin(i) * 7 });
    }
    // Mühlenhof
    { const p = P['Mühlenhof']; const y = this.heightAt(p.x, p.z);
      this.addModel('Windmill', p.x, y, p.z);
      this.physics.add(boxCollider(p.x, y + 3.5, p.z, 2.4, 7, 2.4, { kind: 'static' }));
      const blades = this.addModel('WindmillBlades', p.x, y + 6.3, p.z + 1.45);
      this.anim.push((t, dt) => { blades.rotation.z -= dt * 0.8; });
      this.house(p.x + 14, p.z - 6, 0); this.house(p.x - 13, p.z + 10, Math.PI); this.house(p.x + 6, p.z + 17, -Math.PI / 2);
      for (let i = 0; i < 6; i++) this.addCrate(p.x - 8 + (i % 3) * 1.1, p.z - 12 + Math.floor(i / 3) * 1.1);
      this.chestSpots.push({ x: p.x - 2.5, y: y, z: p.z - 2.5, rot: 0.3, chance: 1 });
    }
    // Palmenbucht
    { const p = P['Palmenbucht'];
      for (let i = 0; i < 4; i++) { const a = i * 1.5; const x = p.x + Math.cos(a) * 12, z = p.z + Math.sin(a) * 10;
        this.addModel('Tent', x, this.heightAt(x, z), z, a);
        this.physics.add(boxCollider(x, this.heightAt(x, z) + 1, z, 2.2, 2, 2.2, { kind: 'static' }));
        this.lootSpots.push({ x: x + 2.5, y: 0, z: z + 1 }); }
      this.house(p.x - 4, p.z - 16, 0);
      this.chestSpots.push({ x: p.x, y: this.heightAt(p.x, p.z), z: p.z, rot: 1, chance: 1 });
      for (let i = 0; i < 5; i++) this.addBarrel(p.x + 6 + i * 0.9, p.z - 4 + (i % 2) * 0.9);
    }
    // Turmruine auf dem Berg
    { const p = P['Turmruine']; const y = this.heightAt(p.x, p.z);
      this.addModel('Tower', p.x, y - 0.3, p.z);
      this.physics.add(boxCollider(p.x, y + 4.6, p.z, 3.8, 9.8, 3.8, { kind: 'static' }));
      this.chestSpots.push({ x: p.x, y: y + 9.5, z: p.z, rot: 0, chance: 1, bonus: 0.25 });
      this.chestSpots.push({ x: p.x + 4, y: y, z: p.z - 3.5, rot: 2, chance: 1 });
      for (let i = 0; i < 4; i++) this.lootSpots.push({ x: p.x + Math.cos(i * 1.6) * 8, y: 0, z: p.z + Math.sin(i * 1.6) * 8 });
    }
    // Kistendorf
    { const p = P['Kistendorf'];
      const spots = [[-14, -12, 0], [0, -16, 0], [14, -12, 0], [-16, 8, Math.PI], [0, 12, Math.PI], [16, 8, Math.PI], [-26, -2, Math.PI / 2], [26, -2, -Math.PI / 2]];
      for (const [dx, dz, r] of spots) this.house(p.x + dx, p.z + dz, r);
      for (let i = 0; i < 10; i++) this.addCrate(p.x - 5 + (i % 5) * 1.2, p.z - 2 + Math.floor(i / 5) * 1.8);
      this.chestSpots.push({ x: p.x + 6, y: 0, z: p.z + 1, rot: 0, chance: 1 });
    }
    // Kiefernhain: dichte Bäume, Hütten
    { const p = P['Kiefernhain'];
      this.house(p.x + 8, p.z + 6, Math.PI / 2); this.house(p.x - 10, p.z - 8, -Math.PI / 2);
      this.chestSpots.push({ x: p.x, y: 0, z: p.z, rot: 0, chance: 1 });
    }
    // Lager Mitte
    { const p = P['Lager Mitte'];
      for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4; const x = p.x + Math.cos(a) * 10, z = p.z + Math.sin(a) * 10;
        this.addModel('Tent', x, this.heightAt(x, z), z, a); this.physics.add(boxCollider(x, this.heightAt(x, z) + 1, z, 2.2, 2, 2.2, { kind: 'static' })); }
      this.house(p.x + 16, p.z - 12, -Math.PI / 2);
      for (let i = 0; i < 8; i++) this.addCrate(p.x - 3 + (i % 4) * 1.2, p.z + 3 + Math.floor(i / 4) * 1.2);
      this.chestSpots.push({ x: p.x, y: 0, z: p.z - 3, rot: 0, chance: 1 });
      for (let i = 0; i < 6; i++) this.lootSpots.push({ x: p.x + Math.cos(i) * 16, y: 0, z: p.z + Math.sin(i) * 16 });
    }
    // Sturmhafen mit Stegen
    { const p = P['Sturmhafen'];
      this.house(p.x + 6, p.z - 8, Math.PI / 4 * 0); this.house(p.x - 8, p.z - 6, 0);
      const dir = Math.atan2(p.x, p.z); // vom Zentrum weg
      for (const off of [-6, 6]) {
        const x = p.x + Math.cos(dir) * off + Math.sin(dir) * 6, z = p.z - Math.sin(dir) * off + Math.cos(dir) * 6;
        const d = this.addModel('Dock', x, 0.1, z, dir + Math.PI);
        d.scale.set(1.4, 1, 2.2);
      }
      for (let i = 0; i < 6; i++) this.addBarrel(p.x - 2 + i, p.z + 2);
      this.chestSpots.push({ x: p.x, y: 0, z: p.z - 1, rot: 0, chance: 1 });
    }
    // Glanzstadt: große Stadt mit Straßenraster und Turm in der Mitte
    { const p = P['Glanzstadt']; const y = this.heightAt(p.x, p.z);
      this.addModel('Tower', p.x, y - 0.3, p.z);
      this.physics.add(boxCollider(p.x, y + 4.6, p.z, 3.8, 9.8, 3.8, { kind: 'static' }));
      this.chestSpots.push({ x: p.x, y: y + 9.5, z: p.z, rot: 0, chance: 1, bonus: 0.3 });
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        if (i === 0 && j === 0) continue;
        if (Math.abs(i) + Math.abs(j) > 3) continue;
        this.house(p.x + i * 13, p.z + j * 12, j < 0 ? Math.PI : 0);
      }
      for (let i = 0; i < 12; i++) this.addCrate(p.x - 6 + (i % 6) * 1.1, p.z + 6.5 + Math.floor(i / 6) * 1.1);
      for (let i = 0; i < 8; i++) this.addBarrel(p.x + 6 + (i % 4), p.z - 6.5 - Math.floor(i / 4));
      for (let i = 0; i < 4; i++) this.chestSpots.push({ x: p.x + Math.cos(i * 1.57) * 30, y: 0, z: p.z + Math.sin(i * 1.57) * 30, rot: i, chance: 1 });
    }
    // Felsenfort: Turm mit Häuserring
    { const p = P['Felsenfort']; const y = this.heightAt(p.x, p.z);
      this.addModel('Tower', p.x, y - 0.3, p.z);
      this.physics.add(boxCollider(p.x, y + 4.6, p.z, 3.8, 9.8, 3.8, { kind: 'static' }));
      this.chestSpots.push({ x: p.x, y: y + 9.5, z: p.z, rot: 0, chance: 1, bonus: 0.25 });
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; this.house(p.x + Math.round(Math.cos(a)) * 16, p.z + Math.round(Math.sin(a)) * 16, a + Math.PI / 2 * 0); }
      for (let i = 0; i < 8; i++) this.addCrate(p.x + 5 + (i % 4) * 1.1, p.z + 5 + Math.floor(i / 4) * 1.1);
    }
    // Sumpfwinkel: Zelte, Stege, Fässer
    { const p = P['Sumpfwinkel'];
      for (let i = 0; i < 5; i++) { const a = i * 1.25; const x = p.x + Math.cos(a) * 11, z = p.z + Math.sin(a) * 11;
        this.addModel('Tent', x, this.heightAt(x, z), z, a); this.physics.add(boxCollider(x, this.heightAt(x, z) + 1, z, 2.2, 2, 2.2, { kind: 'static' }));
        this.lootSpots.push({ x: x + 2.4, y: 0, z: z + 1 }); }
      this.house(p.x + 4, p.z - 4, 0);
      for (let i = 0; i < 8; i++) this.addBarrel(p.x - 4 + (i % 4) * 0.9, p.z + 4 + Math.floor(i / 4) * 0.9);
      this.chestSpots.push({ x: p.x - 3, y: 0, z: p.z - 3, rot: 1, chance: 1 });
    }
    // Kraterbucht: Häuserkreis um einen Platz
    { const p = P['Kraterbucht'];
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; this.house(p.x + Math.cos(a) * 20, p.z + Math.sin(a) * 20, Math.round(a / (Math.PI / 2)) * Math.PI / 2); }
      for (let i = 0; i < 6; i++) this.addCrate(p.x - 3 + (i % 3) * 1.1, p.z - 1 + Math.floor(i / 3) * 1.1);
      this.chestSpots.push({ x: p.x + 3, y: 0, z: p.z + 3, rot: 0, chance: 1 });
    }
    // Verstreute Häuser in der Landschaft
    const rng = mulberry32(42);
    let placed = 0;
    for (let k = 0; k < 1500 && placed < 34; k++) {
      const a = rng() * Math.PI * 2, r = 40 + rng() * 320;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = this.heightAt(x, z);
      if (h < 3 || this.normalAt(x, z).y < 0.93 || POIS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 12)) continue;
      // Boden ebnen ist nicht nötig: Haus hat Sockel
      this.house(x, z, Math.floor(rng() * 4) * Math.PI / 2); placed++;
    }
    // Truhen draußen
    for (let k = 0; k < 3000 && this.chestSpots.length < 150; k++) {
      const a = rng() * Math.PI * 2, r = rng() * 360;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.heightAt(x, z) < 2 || this.normalAt(x, z).y < 0.9) continue;
      this.chestSpots.push({ x, y: 0, z, rot: rng() * 6, chance: 0.7 });
    }
    for (const c of this.chestSpots) if (!c.y) c.y = this.heightAt(c.x, c.z);
    for (let k = 0; k < 4000 && this.lootSpots.length < 460; k++) {
      const a = rng() * Math.PI * 2, r = rng() * 370;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.heightAt(x, z) < 1.5) continue;
      this.lootSpots.push({ x, y: 0, z });
    }
    for (const l of this.lootSpots) if (!l.y) l.y = this.heightAt(l.x, l.z);
  }

  addCrate(x, z) {
    const y = this.heightAt(x, z);
    const m = this.addModel('Crate', x, y, z, 0);
    const c = this.physics.add(boxCollider(x, y + 0.5, z, 1, 1, 1, { kind: 'harvest', mat: 'holz', hp: 90, obj: m }));
    m.userData.collider = c;
  }
  addBarrel(x, z) {
    const y = this.heightAt(x, z);
    const m = this.addModel('Barrel', x, y, z, Math.random() * 6);
    this.physics.add(boxCollider(x, y + 0.5, z, 0.76, 1, 0.76, { kind: 'harvest', mat: 'stein', hp: 120, obj: m }));
  }

  // ---------- Natur (instanziert)
  // Natur wird in Gebiets-Stücke (Chunks) aufgeteilt, damit nur Sichtbares gezeichnet wird
  makeInstanced(name) {
    const proto = this.assets.props[name];
    const parts = [];
    proto.updateMatrixWorld(true);
    proto.traverse((o) => { if (o.isMesh) parts.push({ geometry: o.geometry, material: o.material, local: o.matrixWorld.clone() }); });
    const inst = { name, parts, n: 0, list: [] };
    this.instanced[name] = inst;
    return inst;
  }
  placeInstance(inst, x, y, z, rot, scale) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(scale, scale, scale));
    inst.n++;
    const entry = { inst, i: -1, ims: null, matrix: m, x, y, z, scale };
    inst.list.push(entry);
    return entry;
  }
  finishInstanced(inst, maxDist) {
    const CH = 110, cells = new Map();
    for (const e of inst.list) {
      const k = Math.floor(e.x / CH) + ',' + Math.floor(e.z / CH);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(e);
    }
    const tmp = new THREE.Matrix4();
    for (const list of cells.values()) {
      const ims = inst.parts.map((p) => {
        const im = new THREE.InstancedMesh(p.geometry, p.material, list.length);
        im.castShadow = true; im.receiveShadow = true;
        im.userData.local = p.local;
        return im;
      });
      let cx = 0, cz = 0;
      list.forEach((e, i) => {
        e.i = i; e.ims = ims; cx += e.x; cz += e.z;
        for (const im of ims) im.setMatrixAt(i, tmp.copy(e.matrix).multiply(im.userData.local));
      });
      cx /= list.length; cz /= list.length;
      for (const im of ims) {
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox();
        this.group.add(im);
        this.cull.push({ obj: im, x: cx, z: cz, max: maxDist + CH * 0.7 });
      }
    }
  }
  setInstanceScale(entry, s) {
    if (!entry.ims) return;
    const base = entry.matrix.clone().scale(new THREE.Vector3(s, s, s));
    for (const im of entry.ims) { im.setMatrixAt(entry.i, base.clone().multiply(im.userData.local)); im.instanceMatrix.needsUpdate = true; }
  }

  buildNature() {
    const rng = mulberry32(99);
    const palms = this.makeInstanced('Palm'), pines = this.makeInstanced('Pine'), oaks = this.makeInstanced('Oak');
    const bushes = this.makeInstanced('Bush'), rocks = this.makeInstanced('Rock');
    const nearPOI = (x, z, pad = 0) => POIS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 0.75 + pad);
    const blocked = (x, z) => this.physics.query(x - 2.5, z - 2.5, x + 2.5, z + 2.5).size > 0;
    const tree = (inst, kind, x, z, s, w, hgt) => {
      const y = this.heightAt(x, z) - 0.15;
      const e = this.placeInstance(inst, x, y, z, rng() * Math.PI * 2, s);
      this.physics.add(boxCollider(x, y + hgt / 2 * s, z, w * s, hgt * s, w * s, { kind: 'harvest', mat: kind, hp: kind === 'holz' ? 160 : 260, inst: e }));
    };
    for (let k = 0; k < 26000; k++) {
      const x = (rng() - 0.5) * SIZE, z = (rng() - 0.5) * SIZE;
      const h = this.heightAt(x, z), slope = this.normalAt(x, z).y;
      if (h < 0.4 || slope < 0.75 || nearPOI(x, z)) continue;
      const forest = fbm(x * 0.012 + 40, z * 0.012) + (Math.hypot(x + 320, z + 110) < 60 ? 0.6 : 0);
      const grove = fbm(x * 0.01 - 70, z * 0.01 + 33);
      if (h < 3.2 && palms.n < 550 && rng() < 0.22) { if (!blocked(x, z)) tree(palms, 'holz', x, z, 0.8 + rng() * 0.5, 0.6, 6); }
      else if (h > 3.5 && forest > 0.12 && pines.n < 980 && rng() < 0.5) { if (!blocked(x, z)) tree(pines, 'holz', x, z, 1 + rng() * 0.7, 0.55, 5); }
      else if (h > 3 && h < 30 && grove > 0.05 && oaks.n < 680 && rng() < 0.4) { if (!blocked(x, z)) tree(oaks, 'holz', x, z, 0.8 + rng() * 0.5, 0.7, 4); }
      else if (h > 2 && bushes.n < 1080 && rng() < 0.12) { const y = this.heightAt(x, z); this.placeInstance(bushes, x, y - 0.1, z, rng() * 6, 0.7 + rng() * 0.6); }
      else if (rocks.n < 410 && rng() < (h > 12 ? 0.12 : 0.025)) {
        if (!blocked(x, z)) { const s = 0.6 + rng() * 1.3; const y = this.heightAt(x, z) - 0.3 * s;
          const e = this.placeInstance(rocks, x, y, z, Math.floor(rng() * 4) * Math.PI / 2, s);
          this.physics.add(boxCollider(x + 0.2 * s, y + 0.65 * s, z, 2.4 * s, 1.3 * s, 2.0 * s, { kind: 'harvest', mat: 'stein', hp: 300, inst: e })); }
      }
    }
    this.finishInstanced(palms, 650); this.finishInstanced(pines, 650); this.finishInstanced(oaks, 650);
    this.finishInstanced(bushes, 220); this.finishInstanced(rocks, 420);
  }

  buildGrass() {
    const g = new THREE.BufferGeometry();
    const v = [], c = [];
    for (let b = 0; b < 5; b++) {
      const a = (b / 5) * Math.PI, ox = Math.cos(a) * 0.12, oz = Math.sin(a) * 0.12, h = 0.35 + (b % 3) * 0.12;
      v.push(-ox, 0, -oz, ox, 0, oz, ox * 0.2 + oz * 0.3, h, oz * 0.2 - ox * 0.3);
      c.push(0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.15, 1.15, 1.15);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.grassTime = { value: 0 };
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        transformed.x += sin(uTime*1.8 + wp.x*0.3 + wp.z*0.2) * 0.08 * position.y;
        transformed.z += cos(uTime*1.5 + wp.z*0.3) * 0.05 * position.y;`);
    };
    const count = 34000;
    const rng = mulberry32(5);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    const blades = [];
    let n = 0;
    for (let k = 0; k < count * 4 && n < count; k++) {
      const x = (rng() - 0.5) * 880, z = (rng() - 0.5) * 880;
      const h = this.heightAt(x, z);
      if (h < 2.4 || h > 30 || this.normalAt(x, z).y < 0.85) continue;
      if (POIS.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 0.45)) continue;
      const s = 0.7 + rng() * 0.9;
      q.setFromEuler(new THREE.Euler(0, rng() * 6.28, 0));
      m.compose(new THREE.Vector3(x, h - 0.05, z), q, new THREE.Vector3(s, s, s));
      col.copy(this.groundColor(x, z, h, 1)).multiplyScalar(0.95 + rng() * 0.25);
      blades.push({ x, z, m: m.clone(), c: col.clone() });
      n++;
    }
    const CH = 40, cells = new Map();
    for (const b of blades) { const k = Math.floor(b.x / CH) + ',' + Math.floor(b.z / CH); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(b); }
    for (const list of cells.values()) {
      const im = new THREE.InstancedMesh(g, mat, list.length);
      let cx = 0, cz = 0;
      list.forEach((b, i) => { im.setMatrixAt(i, b.m); im.setColorAt(i, b.c); cx += b.x; cz += b.z; });
      im.computeBoundingSphere();
      im.receiveShadow = true;
      this.group.add(im);
      this.cull.push({ obj: im, x: cx / list.length, z: cz / list.length, max: 130 });
    }
  }

  buildClouds() {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xb8c8e0, emissiveIntensity: 0.35, flatShading: true });
    const geo = new THREE.IcosahedronGeometry(1, 1);
    this.clouds = [];
    const rng = mulberry32(77);
    for (let i = 0; i < 60; i++) {
      const c = new THREE.Group();
      const n = 5 + Math.floor(rng() * 6);
      for (let k = 0; k < n; k++) {
        const s = 8 + rng() * 10;
        const p = new THREE.Mesh(geo, mat);
        p.position.set((k - n / 2) * 9 + rng() * 6, rng() * 5, rng() * 12 - 6);
        p.scale.set(s * 1.4, s * 0.7, s);
        c.add(p);
      }
      c.position.set((rng() - 0.5) * 2000, 150 + rng() * 80, (rng() - 0.5) * 2000);
      this.group.add(c);
      this.clouds.push(c);
    }
  }

  // Weit entfernte Dinge nicht zeichnen (spart sehr viel Leistung)
  updateCulling(force = false) {
    this.cullT -= 1;
    if (this.cullT > 0 && !force) return;
    this.cullT = 8;
    const cam = G.camera.position, q = G.settings.grafik === 0 ? 0.7 : G.settings.grafik === 2 ? 1.25 : 1;
    for (const c of this.cull) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      c.obj.visible = d < c.max * q;
    }
    for (const a of G.actors) a.farAway = !a.isPlayer && Math.hypot(a.pos.x - cam.x, a.pos.z - cam.z) > 320 * q;
    if (G.loot) {
      for (const p of G.loot.pickups) p.group.visible = Math.hypot(p.pos.x - cam.x, p.pos.z - cam.z) < 170 * q;
      for (const c of G.loot.chests) c.group.visible = Math.hypot(c.pos.x - cam.x, c.pos.z - cam.z) < 320 * q;
    }
  }

  update(dt, t) {
    this.updateCulling();
    this.waterUniforms.uTime.value = t;
    if (this.grassTime) this.grassTime.value = t;
    for (const f of this.anim) f(t, dt);
    for (const c of this.clouds) { c.position.x += dt * 3; if (c.position.x > 1000) c.position.x = -1000; }
  }

  // ---------- Kartenbild für Minikarte und große Karte
  makeMap() {
    const R = 512, cv = document.createElement('canvas'); cv.width = cv.height = R;
    const g = cv.getContext('2d'), img = g.createImageData(R, R);
    const sun = new THREE.Vector3(-1, 1.4, -1).normalize();
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const x = -SIZE / 2 + (i / R) * SIZE, z = -SIZE / 2 + (j / R) * SIZE;
      const h = this.heightAt(x, z);
      let c;
      if (h < 0) c = new THREE.Color(0x1d6fb8).lerp(new THREE.Color(0x45c8d8), clamp(1 + h / 3, 0, 1));
      else { const n = this.normalAt(x, z); c = this.groundColor(x, z, h, n.y).multiplyScalar(0.75 + Math.max(0, n.dot(sun)) * 0.4); }
      const k = (j * R + i) * 4;
      img.data[k] = c.r * 255; img.data[k + 1] = c.g * 255; img.data[k + 2] = c.b * 255; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    // Häuser als Punkte
    g.fillStyle = 'rgba(80,60,40,.8)';
    for (const c of this.physics.colliders) if (c.kind === 'static' && c.max.y - c.min.y > 2.5) {
      const x = ((c.min.x + SIZE / 2) / SIZE) * R, z = ((c.min.z + SIZE / 2) / SIZE) * R;
      g.fillRect(x, z, Math.max(2, ((c.max.x - c.min.x) / SIZE) * R), Math.max(2, ((c.max.z - c.min.z) / SIZE) * R));
    }
    return cv;
  }
  static get SIZE() { return SIZE; }
}
