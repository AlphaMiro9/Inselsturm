// Lädt die in Blender gebauten Modelle und bereitet sie für das Spiel vor
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonGradient } from './textures.js';

export const SKINS = [
  { name: "Falke", Armor: 0xe8ebf0, Armor2: 0x2a2f38, Suit: 0x16181d, Glow: 0x35e6ff },
  { name: "Nova", Armor: 0x7b3fe0, Armor2: 0x1d1830, Suit: 0x121018, Glow: 0xff4fd2 },
  { name: "Viper", Armor: 0x3d8f3a, Armor2: 0x2c3320, Suit: 0x1a1d14, Glow: 0xb4ff3a },
  { name: "Glut", Armor: 0xc8281e, Armor2: 0x221a1a, Suit: 0x140f0f, Glow: 0xffa020 },
  { name: "Sand", Armor: 0xd9b980, Armor2: 0x5a4630, Suit: 0x2a241c, Glow: 0xffe04a },
  { name: "Tiefsee", Armor: 0x1e5fb8, Armor2: 0x14223a, Suit: 0x0e141f, Glow: 0x40fff0 },
  { name: "Schatten", Armor: 0x2b2d33, Armor2: 0x111215, Suit: 0x0b0b0d, Glow: 0xff2a2a },
  { name: "Gold", Armor: 0xe0b040, Armor2: 0x2a2418, Suit: 0x15120c, Glow: 0xfff2a0 },
];

export class Assets {
  constructor() {
    this.gradient = toonGradient();
    this.props = {};
    this.toonCache = new Map();
  }

  async load(onProgress) {
    const loader = new GLTFLoader();
    const get = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));
    const base = import.meta.env.BASE_URL;
    onProgress(0.1, 'Held wird geladen …');
    this.hero = await get(base + 'models/held.glb');
    onProgress(0.35, 'Requisiten werden geladen …');
    const props = await get(base + 'models/requisiten.glb');
    props.scene.updateMatrixWorld(true);
    for (const child of [...props.scene.children]) {
      child.position.set(0, 0, 0);
      this.toonify(child);
      this.props[child.name] = child;
    }
    this.clips = {};
    for (const c of this.hero.animations) this.clips[c.name] = c;
    // Schuss-Animation nur für den Oberkörper
    const upper = ['upperarm', 'forearm', 'hand', 'chest'];
    for (const n of ['Shoot', 'Swing']) {
      const c = this.clips[n];
      this.clips[n] = new THREE.AnimationClip(n, c.duration, c.tracks.filter((t) => upper.some((u) => t.name.startsWith(u))));
    }
    onProgress(0.5, 'Modelle bereit');
  }

  toonMat(src, overrideColor) {
    const key = src.name + "|" + (overrideColor ?? "");
    if (this.toonCache.has(key)) return this.toonCache.get(key);
    const m = src.clone();
    if (overrideColor !== undefined) {
      m.color = new THREE.Color(overrideColor);
      if (src.emissive && src.emissive.getHex() !== 0) m.emissive = new THREE.Color(overrideColor);
    }
    if (m.emissive && m.emissive.getHex() !== 0) m.emissiveIntensity = Math.max(1.5, m.emissiveIntensity);
    m.envMapIntensity = 1.0;
    this.toonCache.set(key, m);
    return m;
  }

  toonify(obj) {
    obj.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        o.material = Array.isArray(o.material) ? o.material.map((m) => this.toonMat(m)) : this.toonMat(o.material);
      }
    });
  }

  prop(name) {
    const p = this.props[name];
    if (!p) throw new Error('Modell fehlt: ' + name);
    return p.clone();
  }

  // Modell mit einem Teil pro Material (viel weniger Zeichenaufrufe)
  mergedProp(name) {
    this.mergedCache = this.mergedCache || new Map();
    let proto = this.mergedCache.get(name);
    if (!proto) {
      const src = this.props[name];
      if (!src) throw new Error('Modell fehlt: ' + name);
      src.updateMatrixWorld(true);
      const inv = src.matrixWorld.clone().invert();
      const byMat = new Map();
      src.traverse((o) => {
        if (!o.isMesh || Array.isArray(o.material)) return;
        const g = o.geometry.clone().applyMatrix4(inv.clone().multiply(o.matrixWorld));
        if (!byMat.has(o.material)) byMat.set(o.material, []);
        byMat.get(o.material).push(g);
      });
      proto = new THREE.Group();
      let ok = true;
      for (const [mat, list] of byMat) {
        const common = Object.keys(list[0].attributes).filter((k) => ['position', 'normal', 'uv'].includes(k) && list.every((g) => g.attributes[k]));
        const prepared = list.map((g) => {
          let x = g.index ? g.toNonIndexed() : g;
          for (const k of Object.keys(x.attributes)) if (!common.includes(k)) x.deleteAttribute(k);
          x.morphAttributes = {};
          return x;
        });
        const merged = mergeGeometries(prepared, false);
        if (!merged) { ok = false; break; }
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = true; mesh.receiveShadow = true;
        proto.add(mesh);
      }
      if (!ok) proto = src;
      this.mergedCache.set(name, proto);
    }
    return proto.clone();
  }

  // Liefert eine einzige Geometrie + Materialliste eines Modells (für InstancedMesh)
  merged(name) {
    const p = this.props[name];
    let mesh = null;
    p.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    const meshes = [];
    p.traverse((o) => { if (o.isMesh) meshes.push(o); });
    return meshes;
  }

  weaponModel(name, rarityColor) {
    const m = this.prop(name);
    m.traverse((o) => {
      if (o.isMesh) {
        o.material = (Array.isArray(o.material) ? o.material : [o.material]).map((mt) =>
          mt.name === 'Accent' ? this.toonMat(mt, rarityColor) : mt);
        if (o.material.length === 1) o.material = o.material[0];
      }
    });
    return m;
  }

  character(skinIndex) {
    const skin = SKINS[skinIndex % SKINS.length];
    const root = SkeletonUtils.clone(this.hero.scene);
    const bones = {};
    root.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
        const src = o.material;
        o.material = this.toonMat(src, skin[src.name]);
      }
    });
    return { root, bones, skin };
  }
}
