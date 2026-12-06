// Gemeinsamer Spielzustand und kleine Hilfsfunktionen
import * as THREE from 'three';

export const G = {
  scene: null, camera: null, renderer: null, composer: null,
  assets: null, world: null, physics: null, player: null,
  bots: [], actors: [], pickups: [], chests: [], builds: [],
  zone: null, fx: null, audio: null, hud: null, input: null,
  phase: 'laden', time: 0, matchTime: 0, paused: false,
  settings: { maus: 1, sfx: 0.8, musik: 0.45, fov: 75, grafik: 1, schwierigkeit: 1, name: 'Spieler', skin: 0 },
  stats: { spiele: 0, siege: 0, kills: 0, besterPlatz: 0 },
  placement: 0,
};

export const ISLAND_RADIUS = 480;
export const WATER_LEVEL = 0;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const angleDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

// Deterministisches Rauschen
export function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y) {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}
export function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * valueNoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}

export const RARITY = [
  { name: 'Gewöhnlich', color: 0xb8b8c0, css: 'r1', mult: 1.0 },
  { name: 'Ungewöhnlich', color: 0x48e058, css: 'r2', mult: 1.06 },
  { name: 'Selten', color: 0x3a9bff, css: 'r3', mult: 1.12 },
  { name: 'Episch', color: 0xb85cff, css: 'r4', mult: 1.18 },
  { name: 'Legendär', color: 0xffb21a, css: 'r5', mult: 1.25 },
];

export const tmpV = new THREE.Vector3();
export const tmpV2 = new THREE.Vector3();
