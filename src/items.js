// Waffen, Heilgegenstände und Beute
import { RARITY, rand, mulberry32 } from './state.js';

const pickR = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

export const AMMO = {
  leicht: { name: 'Leichte Munition', sym: '🔹' },
  mittel: { name: 'Mittlere Munition', sym: '🔸' },
  schwer: { name: 'Schwere Munition', sym: '🔺' },
  schrot: { name: 'Schrotpatronen', sym: '🟥' },
};

export const WEAPONS = {
  funke: { id: 'funke', name: 'Funke', art: 'Pistole', model: 'W_Pistol', sym: '🔫', dmg: 24, rate: 6.5, mag: 16, reload: 1.3,
    ammo: 'leicht', auto: false, spread: 1.4, adsSpread: 0.5, range: 120, pellets: 1, head: 2, sound: 'pistol', zoom: 1.25, bloom: 0.9 },
  summer: { id: 'summer', name: 'Summer', art: 'Maschinenpistole', model: 'W_SMG', sym: '🔫', dmg: 16, rate: 11, mag: 30, reload: 1.9,
    ammo: 'leicht', auto: true, spread: 2.4, adsSpread: 1.3, range: 110, pellets: 1, head: 1.75, sound: 'smg', zoom: 1.25, bloom: 0.45 },
  sturm: { id: 'sturm', name: 'Sturmblaster', art: 'Sturmgewehr', model: 'W_Rifle', sym: '🔫', dmg: 30, rate: 5.5, mag: 30, reload: 2.2,
    ammo: 'mittel', auto: true, spread: 1.7, adsSpread: 0.35, range: 180, pellets: 1, head: 1.6, sound: 'rifle', zoom: 1.5, bloom: 0.55 },
  donner: { id: 'donner', name: 'Donnerbüchse', art: 'Schrotflinte', model: 'W_Shotgun', sym: '🔫', dmg: 10, rate: 1.1, mag: 5, reload: 4.2,
    ammo: 'schrot', auto: false, spread: 5.5, adsSpread: 4.5, range: 40, pellets: 9, head: 1.8, sound: 'shotgun', zoom: 1.15, bloom: 0, perShell: true },
  fernblick: { id: 'fernblick', name: 'Fernblick', art: 'Scharfschützengewehr', model: 'W_Sniper', sym: '🎯', dmg: 98, rate: 0.55, mag: 1, reload: 2.4,
    ammo: 'schwer', auto: false, spread: 5, adsSpread: 0.0, range: 400, pellets: 1, head: 2.5, sound: 'sniper', zoom: 4, scope: true, bloom: 0 },
};

export const HEALS = {
  verband: { id: 'verband', name: 'Verband', sym: '🩹', model: 'Bandage', time: 3, hp: 15, max: 75, stack: 15, amount: 5 },
  medikit: { id: 'medikit', name: 'Medikit', sym: '➕', model: 'Medkit', time: 7, hp: 100, max: 100, stack: 3, amount: 1 },
  schildtrank: { id: 'schildtrank', name: 'Schildtrank', sym: '🧪', model: 'Potion', time: 4, shield: 50, max: 100, stack: 3, amount: 1 },
};

export function makeWeapon(id, rarity) {
  const def = WEAPONS[id];
  return { kind: 'weapon', def, rarity, mag: def.mag, cooldown: 0 };
}
export function weaponDamage(w) { return w.def.dmg * RARITY[w.rarity].mult; }

// Seltenheit nach Fundort: Kiste gibt bessere Beute
export function rollRarity(bonus = 0, rng = Math.random) {
  const r = rng() + bonus;
  if (r > 1.02) return 4;
  if (r > 0.9) return 3;
  if (r > 0.7) return 2;
  if (r > 0.42) return 1;
  return 0;
}
export function rollWeapon(bonus = 0, rng = Math.random) {
  const id = pickR(['funke', 'funke', 'summer', 'sturm', 'sturm', 'sturm', 'donner', 'donner', 'fernblick'], rng);
  return makeWeapon(id, rollRarity(bonus, rng));
}
export function rollHeal(rng = Math.random) {
  const id = pickR(['verband', 'verband', 'medikit', 'schildtrank', 'schildtrank'], rng);
  return { kind: 'heal', def: HEALS[id], count: HEALS[id].amount };
}
export function ammoFor(id) {
  const a = WEAPONS[id].ammo;
  const n = { leicht: 30, mittel: 30, schwer: 6, schrot: 8 }[a];
  return { kind: 'ammo', ammo: a, count: n };
}
export function randomAmmo(rng = Math.random) { return ammoFor(pickR(Object.keys(WEAPONS), rng)); }

// ---------- Gemeinsame Beute-Regeln (Spiel und Server rechnen gleich)
export function seededRng(seed, key) {
  let h = seed >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 2654435761) >>> 0;
  return mulberry32(h);
}
// Inhalt eines Boden-Beute-Platzes (leer = [])
export function groundItems(seed, i) {
  const rng = seededRng(seed, 'g' + i);
  if (rng() > 0.72) return [];
  const r = rng();
  if (r < 0.45) { const w = rollWeapon(-0.05, rng); return [w, ammoFor(w.def.id)]; }
  if (r < 0.7) return [rollHeal(rng)];
  return [randomAmmo(rng)];
}
export function chestPresent(seed, i, chance) { return seededRng(seed, 'k' + i)() < chance; }
export function chestItems(seed, i, bonus = 0.12) {
  const rng = seededRng(seed, 'c' + i);
  const w = rollWeapon(bonus, rng);
  const items = [w, ammoFor(w.def.id), { kind: 'mat', mat: rng() < 0.6 ? 'holz' : 'stein', count: 30 }];
  if (rng() < 0.65) items.push(rollHeal(rng));
  if (rng() < 0.3) items.push(randomAmmo(rng));
  return items;
}
// Für das Netzwerk: Gegenstand als einfache Daten
export function packItem(it) {
  if (it.kind === 'weapon') return { kind: 'weapon', id: it.def.id, rarity: it.rarity, mag: it.mag };
  if (it.kind === 'heal') return { kind: 'heal', id: it.def.id, count: it.count };
  if (it.kind === 'ammo') return { kind: 'ammo', ammo: it.ammo, count: it.count };
  if (it.kind === 'mat') return { kind: 'mat', mat: it.mat, count: it.count };
  return null;
}
export function unpackItem(d) {
  if (!d) return null;
  if (d.kind === 'weapon') { const w = makeWeapon(d.id, d.rarity); if (d.mag !== undefined) w.mag = d.mag; return w; }
  if (d.kind === 'heal') return { kind: 'heal', def: HEALS[d.id], count: d.count };
  if (d.kind === 'ammo') return { kind: 'ammo', ammo: d.ammo, count: d.count };
  if (d.kind === 'mat') return { kind: 'mat', mat: d.mat, count: d.count };
  return null;
}

// Sturm-Phasen (Spiel und Server)
export const PHASES = [
  { wait: 90, shrink: 70, r: 300, dmg: 1 },
  { wait: 70, shrink: 55, r: 180, dmg: 2 },
  { wait: 55, shrink: 45, r: 100, dmg: 4 },
  { wait: 45, shrink: 35, r: 50, dmg: 6 },
  { wait: 35, shrink: 30, r: 22, dmg: 8 },
  { wait: 25, shrink: 25, r: 6, dmg: 10 },
  { wait: 20, shrink: 25, r: 0, dmg: 12 },
];
export const ZONE_START_R = 640, ZONE_START_T = 40;
// Plan aller Sturm-Mittelpunkte für eine Runde
export function zonePlan(seed, landAt = null) {
  const rng = seededRng(seed, 'zone');
  let cx = 0, cz = 0, r = ZONE_START_R;
  const plan = [];
  for (const ph of PHASES) {
    const maxOff = Math.max(0, r - ph.r) * 0.8;
    let nx = cx, nz = cz;
    for (let k = 0; k < 40; k++) {
      const a = rng() * Math.PI * 2, d = rng() * maxOff;
      nx = cx + Math.cos(a) * d; nz = cz + Math.sin(a) * d;
      if (Math.hypot(nx, nz) < 380 && (!landAt || landAt(nx, nz))) break;
    }
    plan.push({ x: nx, z: nz, r: ph.r });
    cx = nx; cz = nz; r = ph.r;
  }
  return plan;
}
export function itemLabel(it) {
  if (it.kind === 'weapon') return { name: `${it.def.name}`, sub: `${RARITY[it.rarity].name} ${it.def.art}`, css: RARITY[it.rarity].css };
  if (it.kind === 'heal') return { name: `${it.def.name} ×${it.count}`, sub: 'Heilung', css: 'r2' };
  if (it.kind === 'ammo') return { name: `${AMMO[it.ammo].name} ×${it.count}`, sub: 'Munition', css: 'r1' };
  if (it.kind === 'mat') return { name: `${it.mat === 'holz' ? 'Holz' : 'Stein'} ×${it.count}`, sub: 'Baumaterial', css: 'r1' };
  return { name: '?', sub: '', css: 'r1' };
}
export const rarityRandomBot = () => rollRarity(rand(-0.1, 0.1));
