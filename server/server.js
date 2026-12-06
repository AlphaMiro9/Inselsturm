// Inselsturm-Server: Mehrspieler im Heimnetz.
// Der Server entscheidet über Leben, Schaden, Munition, Beute und den Sturm.
// Die Spiele schicken nur Wünsche („ich schieße“, „ich hebe auf“) – der Server prüft sie (Anti-Cheat).
import { WebSocketServer } from 'ws';
import http from 'node:http';
import os from 'node:os';
import { WEAPONS, HEALS, groundItems, chestItems, packItem, unpackItem, PHASES, ZONE_START_R, ZONE_START_T, zonePlan } from '../src/items.js';
import { RARITY } from '../src/state.js';

const VERSION = 1;
const MAX_PLAYERS = 16;
const SPEED = { ground: 12, glide: 14, skydive: 24, dead: 0 };
const AIRSHIP_SPEED = 32 / 1240;
const now = () => performance.now();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function startServer({ port = 5290, log = console.log } = {}) {
  // Kleine Webseite (Cloud-Anbieter prüfen damit, ob der Server läuft) + WebSocket auf demselben Port
  const web = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Inselsturm-Server läuft. Spieler: ${players.size}${match ? ' (Runde läuft)' : ''}`);
  });
  const wss = new WebSocketServer({ server: web });
  const ready = new Promise((res, rej) => { web.once('listening', res); web.once('error', rej); });
  web.listen(port);
  web.on('error', (e) => log('Serverfehler: ' + (e.code === 'EADDRINUSE' ? 'Port ' + port + ' ist schon belegt (läuft der Server schon?)' : e.message)));
  const players = new Map();
  let nextId = 1;
  let match = null;

  const send = (p, o) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(o)); };
  const all = (o, except = null) => { const s = JSON.stringify(o); for (const p of players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(s); };
  const lobbyInfo = () => ({ t: 'lobby', running: !!match, players: [...players.values()].map((p) => ({ id: p.id, name: p.name, skin: p.skin })) });

  // Verstoß zählen; bei zu vielen fliegt der Spieler raus
  function strike(p, why) {
    p.strikes++;
    if (p.strikes % 5 === 1) log(`[Anti-Cheat] ${p.name}: ${why} (${p.strikes})`);
    if (p.strikes > 30) { send(p, { t: 'kick', reason: 'Zu viele ungültige Aktionen (Anti-Cheat).' }); p.ws.close(); }
  }

  // Verstöße verfallen langsam (Internet-Ruckler sollen niemanden rauswerfen)
  const decay = setInterval(() => { for (const p of players.values()) if (p.strikes > 0) p.strikes--; }, 10000);

  function resetPlayer(p) {
    Object.assign(p, {
      alive: true, hp: 100, shield: 0, state: 'airship', pos: { x: 0, y: 180, z: 0 }, lastSt: 0,
      weapons: new Map(), ammo: { leicht: 0, mittel: 0, schwer: 0, schrot: 0 }, heals: {}, mats: { holz: 0, stein: 0 },
      healing: null, lastSwing: 0, lastTake: 0, kills: 0, strikes: 0, builds: [], place: 0,
    });
  }
  const usedSlots = (p) => p.weapons.size + Object.values(p.heals).filter((n) => n > 0).length;

  wss.on('connection', (ws) => {
    const p = { id: nextId++, ws, name: 'Spieler', skin: 0, joined: false, msgT: now(), msgN: 0 };
    resetPlayer(p);
    p.alive = false;
    ws.on('message', (raw) => {
      // Nachrichten-Flut abwehren
      const t = now();
      if (t - p.msgT > 1000) { p.msgT = t; p.msgN = 0; }
      if (++p.msgN > 150) return strike(p, 'zu viele Nachrichten');
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m.t !== 'string') return;
      try { handle(p, m); } catch (e) { log('Fehler bei Nachricht', m.t, e.message); }
    });
    ws.on('close', () => {
      players.delete(p.id);
      if (match && p.alive) eliminate(p, null, false, 'hat das Spiel verlassen');
      all(lobbyInfo());
      log(`${p.name} hat den Server verlassen`);
      if (match && ![...players.values()].some((x) => x.inMatch)) match = null;
    });
  });

  function handle(p, m) {
    if (m.t === 'hello') {
      if (players.size >= MAX_PLAYERS) { send(p, { t: 'kick', reason: 'Server ist voll.' }); return p.ws.close(); }
      if (m.v !== VERSION) { send(p, { t: 'kick', reason: 'Andere Spielversion.' }); return p.ws.close(); }
      p.name = String(m.name || 'Spieler').replace(/[<>&"]/g, '').slice(0, 14) || 'Spieler';
      p.skin = clamp(m.skin | 0, 0, 7);
      p.joined = true;
      players.set(p.id, p);
      send(p, { t: 'welcome', id: p.id });
      all(lobbyInfo());
      log(`${p.name} ist beigetreten (${players.size} Spieler)`);
      return;
    }
    if (!p.joined) return;
    if (m.t === 'start') { if (!match) startMatch(); return; }
    if (!match || !p.inMatch) return;
    const H = HANDLERS[m.t];
    if (H) H(p, m);
  }

  // ---------------- Runde
  function startMatch() {
    const seed = (Math.random() * 2 ** 31) | 0;
    const a = Math.random() * Math.PI * 2, off = (Math.random() * 2 - 1) * 120;
    const dir = { x: Math.cos(a), z: Math.sin(a) }, side = { x: -dir.z * off, z: dir.x * off };
    match = {
      seed, a, off, t0: now(), taken: new Set(), dyn: new Map(), dynN: 0, chests: new Map(), plan: zonePlan(seed),
      air: { sx: -dir.x * 620 + side.x, sz: -dir.z * 620 + side.z, ex: dir.x * 620 + side.x, ez: dir.z * 620 + side.z },
      zone: { cx: 0, cz: 0, r: ZONE_START_R, phase: -1, state: 'start', timer: ZONE_START_T, from: null, next: null, dmg: 1 },
      stormT: 1, ended: false,
    };
    for (const pl of players.values()) { resetPlayer(pl); pl.inMatch = true; }
    all({ t: 'start', seed, a, off, plan: match.plan, players: [...players.values()].map((x) => ({ id: x.id, name: x.name, skin: x.skin })) });
    log(`Runde gestartet mit ${players.size} Spielern`);
  }

  function airshipPos(t) {
    const A = match.air, k = Math.min(1, t * AIRSHIP_SPEED);
    return { x: lerp(A.sx, A.ex, k), z: lerp(A.sz, A.ez, k) };
  }

  function itemByUid(uid) {
    if (match.taken.has(uid)) return null;
    if (match.dyn.has(uid)) return unpackItem(match.dyn.get(uid).item);
    let r = /^g(\d+)_(\d+)$/.exec(uid);
    if (r) return groundItems(match.seed, +r[1])[+r[2]] || null;
    r = /^c(\d+)_(\d+)$/.exec(uid);
    if (r && match.chests.has(+r[1])) return chestItems(match.seed, +r[1], match.chests.get(+r[1]))[+r[2]] || null;
    return null;
  }

  function spawnDyn(item, pos) {
    const uid = 'd' + (++match.dynN);
    const packed = packItem(item);
    match.dyn.set(uid, { item: packed, pos: { ...pos } });
    return { uid, item: packed };
  }

  function giveItem(p, it, uid) {
    if (it.kind === 'ammo') p.ammo[it.ammo] = Math.min(999, p.ammo[it.ammo] + it.count);
    else if (it.kind === 'mat') p.mats[it.mat] = Math.min(999, p.mats[it.mat] + it.count);
    else if (it.kind === 'heal') p.heals[it.def.id] = (p.heals[it.def.id] || 0) + it.count;
    else if (it.kind === 'weapon') p.weapons.set(uid, { id: it.def.id, rarity: it.rarity, mag: it.mag, lastShot: 0, pellets: 0, reloadUntil: 0 });
  }

  function applyDamage(target, amount, from, part, storm) {
    if (!target.alive || target.state === 'airship') return;
    let toShield = 0;
    if (!storm && target.shield > 0) { toShield = Math.min(target.shield, amount); target.shield -= toShield; amount -= toShield; }
    target.hp -= amount;
    target.healing = null;
    const dmg = Math.round(amount + toShield);
    all({ t: 'hp', id: target.id, hp: Math.max(0, Math.round(target.hp)), sh: Math.round(target.shield), from: from ? from.id : 0, dmg, part, storm: !!storm });
    if (target.hp <= 0) eliminate(target, from, storm);
  }

  function eliminate(v, killer, storm, note = '') {
    if (!v.alive) return;
    v.alive = false; v.hp = 0; v.state = 'dead';
    const alive = [...players.values()].filter((x) => x.inMatch && x.alive);
    v.place = alive.length + 1;
    if (killer && killer !== v) { killer.kills++; killer.shield = Math.min(100, killer.shield + 15); }
    // Alles fallen lassen – vom Server erzeugt, nicht vom Spiel
    const drops = [];
    for (const [, w] of v.weapons) drops.push(spawnDyn({ kind: 'weapon', def: WEAPONS[w.id], rarity: w.rarity, mag: w.mag }, v.pos));
    for (const [id, n] of Object.entries(v.heals)) if (n > 0) drops.push(spawnDyn({ kind: 'heal', def: HEALS[id], count: n }, v.pos));
    for (const [k, n] of Object.entries(v.ammo)) if (n > 0) drops.push(spawnDyn({ kind: 'ammo', ammo: k, count: n }, v.pos));
    for (const [k, n] of Object.entries(v.mats)) if (n > 0) drops.push(spawnDyn({ kind: 'mat', mat: k, count: Math.min(n, 200) }, v.pos));
    v.weapons.clear(); v.heals = {}; v.ammo = { leicht: 0, mittel: 0, schwer: 0, schrot: 0 };
    all({ t: 'elim', v: v.id, k: killer ? killer.id : 0, storm: !!storm, place: v.place, note, p: v.pos, drops, ksh: killer ? killer.shield : 0 });
    if (alive.length <= 1 && !match.ended) {
      match.ended = true;
      const w = alive[0];
      all({ t: 'end', winner: w ? w.id : 0, name: w ? w.name : '' });
      log(`Runde vorbei. Sieger: ${w ? w.name : 'niemand'}`);
      setTimeout(() => { match = null; for (const x of players.values()) x.inMatch = false; all(lobbyInfo()); }, 8000);
    }
  }

  const HANDLERS = {
    // Bewegung: Geschwindigkeit, Teleport und Zustandswechsel prüfen
    st(p, m) {
      if (!p.alive || !Array.isArray(m.p)) return;
      const [x, y, z] = m.p.map(Number);
      if (![x, y, z].every(Number.isFinite)) return;
      const t = now(), dt = p.lastSt ? Math.min(1, (t - p.lastSt) / 1000) : 0.05;
      p.lastSt = t;
      const state = ['airship', 'skydive', 'glide', 'ground'].includes(m.s) ? m.s : p.state;
      const order = { airship: 0, skydive: 1, glide: 2, ground: 3 };
      let ok = order[state] >= order[p.state];
      if (state === 'airship') {
        const a = airshipPos((t - match.t0) / 1000);
        ok = ok && Math.hypot(x - a.x, z - a.z) < 40;
      } else if (p.state !== 'airship') {
        const max = (SPEED[state] || 10) * 1.35 * dt + 1.6;
        if (Math.hypot(x - p.pos.x, z - p.pos.z) > max) ok = false;
        if (y - p.pos.y > 16 * dt + 2.5) ok = false; // zu schnell nach oben
      } else {
        // Absprung: muss in der Nähe des Luftschiffs passieren
        const a = airshipPos((t - match.t0) / 1000);
        if (Math.hypot(x - a.x, z - a.z) > 45) ok = false;
      }
      if (Math.hypot(x, z) > (state === 'ground' ? 600 : 700)) ok = false; // Luftschiff startet weit draußen
      if (!ok) { strike(p, 'unmögliche Bewegung'); send(p, { t: 'fix', p: [p.pos.x, p.pos.y, p.pos.z], s: p.state }); return; }
      p.pos = { x, y, z }; p.state = state;
      p.yaw = +m.y || 0; p.pitch = +m.pi || 0; p.crouch = !!m.c; p.vx = +m.v?.[0] || 0; p.vz = +m.v?.[2] || 0;
      p.w = m.w && WEAPONS[m.w.id] ? { id: m.w.id, r: clamp(m.w.r | 0, 0, 4) } : null;
    },
    take(p, m) {
      if (!p.alive || p.state !== 'ground') return;
      const t = now();
      if (t - p.lastTake < 120) return strike(p, 'zu schnell aufgehoben');
      p.lastTake = t;
      const uid = String(m.uid);
      const it = itemByUid(uid);
      if (!it) return send(p, { t: 'deny', what: 'take', uid });
      const d = match.dyn.get(uid);
      if (d && Math.hypot(d.pos.x - p.pos.x, d.pos.z - p.pos.z) > 8) return strike(p, 'Gegenstand zu weit weg');
      if ((it.kind === 'weapon' || (it.kind === 'heal' && !p.heals[it.def.id])) && usedSlots(p) >= 5) return send(p, { t: 'deny', what: 'take', uid });
      match.taken.add(uid); match.dyn.delete(uid);
      giveItem(p, it, uid);
      all({ t: 'taken', uid, by: p.id });
    },
    drop(p, m) {
      if (!p.alive) return;
      let it = null;
      if (m.kind === 'weapon') { const w = p.weapons.get(String(m.uid)); if (!w) return; p.weapons.delete(String(m.uid)); it = { kind: 'weapon', def: WEAPONS[w.id], rarity: w.rarity, mag: w.mag }; }
      else if (m.kind === 'heal') { const n = p.heals[m.id] || 0; if (!n) return; p.heals[m.id] = 0; it = { kind: 'heal', def: HEALS[m.id], count: n }; }
      if (!it) return;
      const d = spawnDyn(it, p.pos);
      all({ t: 'spawn', ...d, p: [p.pos.x, p.pos.y + 0.3, p.pos.z], by: p.id });
    },
    chest(p, m) {
      const i = m.i | 0;
      if (!p.alive || match.chests.has(i)) return;
      const bonus = clamp(+m.b || 0.12, 0, 0.3);
      match.chests.set(i, bonus);
      all({ t: 'chest', i, b: bonus, by: p.id });
    },
    // Schuss: Waffe muss dem Spieler gehören, Magazin und Feuerrate werden geprüft
    shoot(p, m) {
      if (!p.alive || p.state !== 'ground') return;
      const w = p.weapons.get(String(m.uid));
      if (!w) return strike(p, 'Schuss mit fremder Waffe');
      const def = WEAPONS[w.id], t = now();
      if (t < w.reloadUntil || w.mag <= 0) { strike(p, 'Schuss ohne Munition'); return send(p, { t: 'deny', what: 'shoot', uid: m.uid, mag: w.mag }); }
      // Feuerrate über ein Zeitfenster prüfen (Internet-Verzögerungen können Schüsse bündeln)
      w.shots = (w.shots || []).filter((x) => t - x < 2000);
      const inBurst = w.shots.filter((x) => t - x < 300).length;
      if (w.shots.length >= Math.ceil(def.rate * 2 * 1.1) + 1 || inBurst >= Math.ceil(def.rate * 0.3) + 2) { strike(p, 'zu hohe Feuerrate'); return send(p, { t: 'deny', what: 'shoot', uid: m.uid, mag: w.mag }); }
      w.shots.push(t);
      w.pellets = (t - w.lastShot < 600 ? w.pellets : 0) + def.pellets;
      w.mag--; w.lastShot = t;
      all({ t: 'shot', by: p.id, w: w.id, o: m.o, d: m.d }, p);
    },
    reload(p, m) {
      const w = p.weapons.get(String(m.uid));
      if (!w) return;
      const def = WEAPONS[w.id];
      const need = Math.min(def.mag - w.mag, p.ammo[def.ammo]);
      if (need <= 0) return;
      w.mag += need; p.ammo[def.ammo] -= need;
      w.reloadUntil = now() + def.reload * 1000 * 0.8;
    },
    // Treffer: Schaden rechnet der Server selbst aus (Waffe, Seltenheit, Entfernung)
    hit(p, m) {
      const target = players.get(m.to | 0);
      if (!p.alive || !target || target === p || !target.inMatch) return;
      const dist = Math.hypot(target.pos.x - p.pos.x, target.pos.y - p.pos.y, target.pos.z - p.pos.z);
      const part = m.part === 'kopf' ? 'kopf' : m.part === 'beine' ? 'beine' : 'koerper';
      const t = now();
      if (m.uid === 'hammer') {
        if (t - p.lastSwing < 300) return strike(p, 'Hammer zu schnell');
        if (dist > 8.5) return strike(p, 'Hammer zu weit');
        p.lastSwing = t;
        return applyDamage(target, 20, p, 'koerper', false);
      }
      const w = p.weapons.get(String(m.uid));
      if (!w) return strike(p, 'Treffer mit fremder Waffe');
      const def = WEAPONS[w.id];
      if (t - w.lastShot > 1500 || w.pellets <= 0) return strike(p, 'Treffer ohne Schuss');
      if (dist > def.range + 10) return strike(p, 'Treffer außer Reichweite');
      w.pellets--;
      let dmg = def.dmg * RARITY[w.rarity].mult * (part === 'kopf' ? def.head : 1);
      dmg *= def.pellets > 1 ? Math.max(0.35, 1 - Math.max(0, dist - 8) / 30) : Math.max(0.6, 1 - Math.max(0, dist - def.range * 0.6) / def.range);
      applyDamage(target, dmg, p, part, false);
    },
    heal(p, m) {
      if (!p.alive || !HEALS[m.id] || !(p.heals[m.id] > 0)) return;
      p.healing = { id: m.id, start: now() };
    },
    healdone(p, m) {
      const h = p.healing, def = HEALS[m.id];
      if (!p.alive || !h || h.id !== m.id || !def || !(p.heals[m.id] > 0)) return;
      if (now() - h.start < def.time * 1000 * 0.85) return strike(p, 'Heilen zu schnell');
      p.healing = null; p.heals[m.id]--;
      if (def.shield) p.shield = Math.min(def.max, p.shield + def.shield);
      else p.hp = Math.max(p.hp, Math.min(def.max, p.hp + def.hp));
      all({ t: 'hp', id: p.id, hp: Math.round(p.hp), sh: Math.round(p.shield), from: 0, dmg: 0, heal: true });
    },
    fall(p, m) { if (p.alive) applyDamage(p, clamp(+m.dmg || 0, 0, 250), null, 'koerper', true); },
    build(p, m) {
      const t = now();
      p.builds = p.builds.filter((x) => t - x < 1000);
      if (p.builds.length >= 10) return strike(p, 'zu schnell gebaut');
      p.builds.push(t);
      const pl = m.pl || {};
      if (![pl.cx, pl.cz, pl.y].every(Number.isFinite) || Math.hypot(pl.cx - p.pos.x, pl.cz - p.pos.z) > 12) return strike(p, 'Bauteil zu weit weg');
      all({ t: 'build', by: p.id, type: m.type, mat: m.mat === 'stein' ? 'stein' : 'holz', pl }, p);
    },
    bhit(p, m) { if (p.alive) all({ t: 'bhit', key: String(m.key).slice(0, 60), dmg: clamp(+m.dmg || 0, 0, 120) }, p); },
  };

  // ---------------- Sturm und Positionen (20-mal pro Sekunde)
  let last = now();
  const timer = setInterval(() => {
    const t = now(), dt = (t - last) / 1000; last = t;
    if (!match) return;
    const Z = match.zone;
    Z.timer -= dt;
    if (Z.state === 'start' && Z.timer <= 0) nextPhase();
    else if (Z.state === 'wait' && Z.timer <= 0) { Z.state = 'shrink'; Z.from = { cx: Z.cx, cz: Z.cz, r: Z.r }; Z.timer = PHASES[Z.phase].shrink; }
    else if (Z.state === 'shrink') {
      const T = PHASES[Z.phase].shrink, k = 1 - Math.max(0, Z.timer) / T;
      Z.cx = lerp(Z.from.cx, Z.next.x, k); Z.cz = lerp(Z.from.cz, Z.next.z, k); Z.r = lerp(Z.from.r, Z.next.r, k);
      if (Z.timer <= 0) { Z.cx = Z.next.x; Z.cz = Z.next.z; Z.r = Z.next.r; nextPhase(); }
    }
    match.stormT -= dt;
    if (match.stormT <= 0) {
      match.stormT = 1;
      if (Z.state !== 'start') for (const p of players.values()) {
        if (p.inMatch && p.alive && p.state === 'ground' && Math.hypot(p.pos.x - Z.cx, p.pos.z - Z.cz) > Z.r) applyDamage(p, Z.dmg, null, 'koerper', true);
      }
    }
    const ps = [];
    for (const p of players.values()) if (p.inMatch && p.alive) ps.push([p.id, +p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2), +(p.yaw || 0).toFixed(3), +(p.pitch || 0).toFixed(3), p.state, p.w ? p.w.id : '', p.w ? p.w.r : 0, p.crouch ? 1 : 0, +(p.vx || 0).toFixed(1), +(p.vz || 0).toFixed(1)]);
    all({ t: 'snap', ps, zt: +Z.timer.toFixed(2), zs: Z.state, zp: Z.phase });
  }, 50);

  function nextPhase() {
    const Z = match.zone;
    Z.phase++;
    if (Z.phase >= PHASES.length) { Z.state = 'end'; return; }
    Z.next = match.plan[Z.phase]; Z.state = 'wait'; Z.timer = PHASES[Z.phase].wait; Z.dmg = PHASES[Z.phase].dmg;
  }

  const addrs = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  log(`Inselsturm-Server läuft auf Port ${port}. Adresse für Freunde: ${addrs.map((a) => a + ':' + port).join(' oder ') || '127.0.0.1:' + port}`);
  return { ready, addresses: addrs.map((a) => a + ':' + port), close: () => { clearInterval(timer); clearInterval(decay); wss.close(); web.close(); } };
}

// Direkt gestartet (npm run server)
const direkt = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (direkt) startServer({ port: +process.env.PORT || 5290 });
