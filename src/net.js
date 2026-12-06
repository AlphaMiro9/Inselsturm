// Mehrspieler: Verbindung zum Inselsturm-Server im Heimnetz
import * as THREE from 'three';
import { G, RARITY } from './state.js';
import { Actor } from './actor.js';
import { makeWeapon, unpackItem, HEALS } from './items.js';

const $ = (id) => document.getElementById(id);
const VERSION = 1;

// Adresse in eine WebSocket-URL umwandeln:
// 192.168.1.5 / 192.168.1.5:5290 / localhost → ws:// (Heimnetz)
// name.trycloudflare.com / name.onrender.com / https://… → wss:// (Internet, verschlüsselt)
export function serverUrl(addr) {
  let a = addr.trim();
  if (/^wss?:\/\//i.test(a)) return a;
  if (/^https:\/\//i.test(a)) return 'wss://' + a.slice(8).replace(/\/+$/, '');
  if (/^http:\/\//i.test(a)) return 'ws://' + a.slice(7).replace(/\/+$/, '');
  a = a.replace(/\/+$/, '');
  const host = a.split(':')[0];
  const local = host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  if (local) return 'ws://' + (a.includes(':') ? a : a + ':5290');
  return (a.includes(':') ? 'ws://' : 'wss://') + a;
}

// Andere Spieler: Figur ohne eigene Steuerung, Position kommt vom Server
export class RemoteActor extends Actor {
  constructor(id, name, skin) {
    super(name, skin, false);
    this.isRemote = true; this.netId = id;
    this.target = new THREE.Vector3(); this.hasTarget = false;
    this.wKey = '';
  }
  applySnap(s) {
    const [, x, y, z, yaw, pitch, state, wId, wR, crouch, vx, vz] = s;
    this.target.set(x, y, z);
    if (!this.hasTarget) { this.pos.copy(this.target); this.hasTarget = true; }
    this.yaw = yaw; this.pitch = pitch; this.state = state; this.crouch = !!crouch;
    this.vel.set(vx, 0, vz);
    this.onGround = state === 'ground';
    const key = wId ? wId + ':' + wR : '';
    if (key !== this.wKey) {
      this.wKey = key;
      this.slots[0] = wId ? makeWeapon(wId, wR) : null;
      this.sel = wId ? 1 : 0;
      this.showHeld();
    }
  }
  update(dt) {
    if (this.hasTarget && this.alive) {
      const d = this.pos.distanceTo(this.target);
      if (d > 12) this.pos.copy(this.target);
      else this.pos.lerp(this.target, Math.min(1, dt * 14));
    }
    super.update(dt);
  }
}

export class Net {
  constructor() {
    this.ws = null; this.connected = false; this.active = false;
    this.id = 0; this.remotes = new Map(); this.sendT = 0; this.seed = 0; this.lobby = [];
  }

  status(text, cls = '') {
    const el = $('netz-status');
    if (el) { el.textContent = text; el.className = 'netz-status ' + cls; }
  }

  toggle(addr) {
    if (this.ws) { this.disconnect(); return; }
    this.connect(addr);
  }

  connect(addr) {
    if (!addr) return;
    localStorage.setItem('inselsturm-server', addr);
    const url = serverUrl(addr);
    this.online = url.startsWith('wss://');
    this.status('Verbinde mit ' + addr + ' …');
    let ws;
    try { ws = new WebSocket(url); } catch (e) { this.status('Adresse ungültig', 'fehler'); return; }
    this.ws = ws;
    ws.onopen = () => { this.send({ t: 'hello', v: VERSION, name: G.settings.name, skin: G.settings.skin }); };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.onMessage(m); };
    ws.onclose = () => {
      const wasActive = this.active;
      this.ws = null; this.connected = false; this.active = false;
      this.status(this.kickReason || 'Nicht verbunden', this.kickReason ? 'fehler' : '');
      this.kickReason = null;
      $('btn-netz').textContent = 'VERBINDEN';
      this.updateModeText();
      if (wasActive && !G.result) { G.ui.showMenu(); }
    };
    ws.onerror = () => this.status(this.online
      ? 'Online-Server nicht erreichbar. Ein schlafender Cloud-Server braucht bis zu 1 Minute zum Aufwachen – bitte gleich nochmal VERBINDEN drücken.'
      : 'Server nicht erreichbar. Läuft er? Stimmt die Adresse?', 'fehler');
  }

  disconnect() { this.ws?.close(); }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }

  updateModeText() {
    const mp = this.connected;
    $('modus-name').textContent = mp ? (this.online ? 'Mehrspieler · Online' : 'Mehrspieler · Heimnetz') : 'Solo · Insel-Battle';
    $('modus-info').textContent = mp ? `${this.lobby.length} Spieler verbunden · Sturm · Bauen` : '40 Spieler · Sturm · Bauen';
  }

  actorById(id) { return id === this.id ? G.player : this.remotes.get(id) || null; }

  onMessage(m) {
    switch (m.t) {
      case 'welcome':
        this.id = m.id; this.connected = true;
        this.status($('netz-online') && !$('netz-online').classList.contains('hidden')
          ? 'Online ✔ – schicke deinen Freunden die Adresse unten. Wenn alle da sind: SPIELEN drücken.'
          : 'Verbunden ✔ – drücke SPIELEN, um die Runde für alle zu starten', 'ok');
        $('btn-netz').textContent = 'TRENNEN';
        this.updateModeText();
        break;
      case 'lobby':
        this.lobby = m.players;
        $('netz-liste').innerHTML = m.players.map((p) => `<span>${p.id === this.id ? '⭐ ' : ''}${p.name}</span>`).join('');
        if (m.running && !this.active) this.status('Eine Runde läuft gerade – du bist in der nächsten dabei', 'ok');
        this.updateModeText();
        break;
      case 'kick': this.kickReason = 'Getrennt: ' + m.reason; break;
      case 'start': this.startMatch(m); break;
      case 'snap': this.onSnap(m); break;
      case 'fix': if (G.player) { G.player.pos.fromArray(m.p); G.player.vel.set(0, 0, 0); } break;
      case 'hp': this.onHp(m); break;
      case 'elim': this.onElim(m); break;
      case 'end': this.onEnd(m); break;
      case 'taken': this.onTaken(m); break;
      case 'spawn': {
        const it = unpackItem(m.item);
        const p = G.loot.spawn(it, new THREE.Vector3().fromArray(m.p), new THREE.Vector3((Math.random() - 0.5) * 3, 3, (Math.random() - 0.5) * 3));
        p.uid = m.uid;
        break;
      }
      case 'chest': {
        const c = G.loot.chests.find((x) => x.idx === m.i);
        if (c) { c.bonus = m.b; G.loot.openChest(c, this.actorById(m.by), this.seed); }
        break;
      }
      case 'shot': this.onShot(m); break;
      case 'build': {
        const a = this.remotes.get(m.by);
        G.build.placePlan(m.type, m.pl, m.mat, a || null);
        break;
      }
      case 'bhit': { const piece = G.build.occupied.get(m.key); if (piece) G.build.damage(piece, m.dmg, null, true); break; }
      case 'deny':
        if (m.what === 'shoot') { const w = G.player?.slots.find((s) => s && s.uid === m.uid); if (w) w.mag = m.mag; }
        break;
    }
  }

  startMatch(m) {
    this.seed = m.seed; this.active = true;
    for (const r of this.remotes.values()) r.remove();
    this.remotes.clear();
    G.startMatch({ seed: m.seed, a: m.a, off: m.off, plan: m.plan });
    for (const pl of m.players) {
      if (pl.id === this.id) continue;
      const r = new RemoteActor(pl.id, pl.name, pl.skin);
      this.remotes.set(pl.id, r);
      G.actors.push(r);
    }
    G.hud.announce('Mehrspieler-Runde!', `${m.players.length} Spieler · Leertaste zum Abspringen`, 4);
  }

  onSnap(m) {
    const seen = new Set();
    for (const s of m.ps) {
      seen.add(s[0]);
      const r = this.remotes.get(s[0]);
      if (r && r.alive) r.applySnap(s);
    }
    // Sturm mit dem Server abgleichen
    const Z = G.zone;
    if (Z && this.active) {
      while (Z.phase < m.zp && Z.state !== 'end') {
        if (Z.state === 'shrink' || Z.state === 'start') { if (Z.next) { Z.center.copy(Z.next.c); Z.radius = Z.next.r; } Z.pickNext(); }
        else { Z.state = 'shrink'; Z.from = { c: Z.center.clone(), r: Z.radius }; }
      }
      if (Z.phase === m.zp) {
        if (m.zs === 'shrink' && Z.state === 'wait') { Z.state = 'shrink'; Z.from = { c: Z.center.clone(), r: Z.radius }; }
        if (Z.state === m.zs) Z.timer = m.zt;
      }
    }
  }

  onHp(m) {
    const a = this.actorById(m.id);
    if (!a) return;
    const before = a.hp + a.shield;
    a.hp = m.hp; a.shield = m.sh;
    if (a === G.player) {
      if (!m.heal && m.dmg > 0) { G.hud.damageFlash(m.dmg); G.audio.play(m.storm ? 'hurt' : m.sh > 0 && before - m.sh <= m.dmg ? 'shieldhit' : 'hurt', m.storm ? 0.5 : 1); a.healing = null; }
    } else if (m.from === this.id && m.dmg > 0) {
      // Bestätigter Treffer: Schadenszahl über dem Gegner
      const head = m.part === 'kopf';
      G.fx.damageNumber(a.pos.clone().add(new THREE.Vector3(0, head ? 1.9 : 1.4, 0)), m.dmg, head ? 'kopf' : m.sh > 0 ? 'schild' : '');
      G.player.damageDealt += m.dmg;
    }
  }

  onElim(m) {
    const v = this.actorById(m.v), k = this.actorById(m.k);
    if (v && v.alive) {
      v.alive = false; v.state = 'dead'; v.hp = 0;
      v.play('Death', 0.1); v.glider.visible = false;
      v.placement = m.place;
    }
    const kn = k ? k.name : m.storm ? 'Der Sturm' : m.note ? '' : 'Die Schwerkraft';
    G.hud.feed(m.note ? `${v?.name || '?'} ${m.note}` : `${kn} 💥 ${v?.name || '?'}`, m.v === this.id || m.k === this.id);
    if (m.k === this.id && m.v !== this.id) {
      G.player.kills++; G.player.shield = m.ksh;
      G.audio.play('kill');
      G.hud.announce(`${v?.name || '?'} ausgeschaltet`, `${G.actors.filter((a) => a.alive).length} Spieler übrig`, 2);
    }
    const at = new THREE.Vector3(m.p.x, m.p.y + 0.8, m.p.z);
    m.drops.forEach((d, i) => {
      const a = (i / Math.max(1, m.drops.length)) * Math.PI * 2;
      const p = G.loot.spawn(unpackItem(d.item), at, new THREE.Vector3(Math.cos(a) * 2.2, 4, Math.sin(a) * 2.2));
      p.uid = d.uid;
    });
    if (m.v === this.id) {
      G.audio.play('defeat');
      G.ctrl.buildType = null; G.build.showGhost(null);
      setTimeout(() => G.endMatch(false), 3200);
    } else if (v) setTimeout(() => { v.root.visible = false; v.hiddenCorpse = true; }, 12000);
  }

  onEnd(m) {
    if (m.winner === this.id && G.player.alive) G.endMatch(true);
    else if (G.player.alive) G.hud.announce(`${m.name} hat gewonnen`, '', 4);
    this.active = false;
  }

  onTaken(m) {
    const p = G.loot.byUid(m.uid);
    if (!p) return;
    G.loot.remove(p);
    if (m.by === this.id) {
      const it = p.item;
      if (it.kind === 'weapon') it.uid = m.uid;
      if (!G.player.addItem(it)) { /* Platz wurde vorher frei gemacht – sollte nicht passieren */ }
      G.audio.play('pickup');
    }
  }

  // Aufheben anfragen – bei vollem Inventar zuerst den aktuellen Platz ablegen
  requestPickup(p) {
    const me = G.player, it = p.item;
    if (!p.uid) return;
    const stackable = it.kind === 'heal' && me.slots.some((s) => s && s.kind === 'heal' && s.def.id === it.def.id);
    const needsSlot = (it.kind === 'weapon' || it.kind === 'heal') && !stackable;
    if (needsSlot && !me.slots.some((s) => !s)) {
      if (me.sel === 0) return;
      this.dropSlot(me.sel - 1);
    }
    this.send({ t: 'take', uid: p.uid });
  }
  dropSlot(i) {
    const me = G.player, it = me.slots[i];
    if (!it) return;
    if (it.kind === 'weapon') this.send({ t: 'drop', kind: 'weapon', uid: it.uid });
    else if (it.kind === 'heal') this.send({ t: 'drop', kind: 'heal', id: it.def.id });
    me.dropSlot(i);
  }

  onShot(m) {
    const a = this.remotes.get(m.by);
    if (!a || !a.alive) return;
    const def = (a.weapon && a.weapon.def) || null;
    a.oneShot('Shoot'); a.aimT = 1.2;
    const muzzle = a.muzzleWorld(new THREE.Vector3());
    const near = G.player && a.pos.distanceTo(G.player.pos) < 40;
    G.fx.muzzle(muzzle, near);
    if (def) G.audio.playAt(def.sound, a.pos, false);
    const o = new THREE.Vector3().fromArray(m.o), d = new THREE.Vector3().fromArray(m.d).normalize();
    const r = G.physics.raycast(o, d, def ? def.range : 120, a, false);
    G.fx.tracer(muzzle, r.point || o.clone().addScaledVector(d, 120), m.w === 'fernblick' ? 0x9ff4ff : 0xffe9a0, m.w === 'fernblick' ? 0.04 : 0.022);
  }

  // Eigenen Zustand 20-mal pro Sekunde senden
  update(dt) {
    if (!this.active || !G.player) return;
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = 0.05;
    const p = G.player;
    if (!p.alive) return;
    const w = p.weapon;
    this.send({
      t: 'st', p: [+p.pos.x.toFixed(2), +p.pos.y.toFixed(2), +p.pos.z.toFixed(2)], v: [+p.vel.x.toFixed(1), +p.vel.y.toFixed(1), +p.vel.z.toFixed(1)],
      y: +p.yaw.toFixed(3), pi: +p.pitch.toFixed(3), s: p.state, c: p.crouch, w: w ? { id: w.def.id, r: w.rarity } : null,
    });
  }

  leaveMatch() {
    for (const r of this.remotes.values()) r.remove();
    this.remotes.clear();
    this.active = false;
  }
}

export { RARITY, HEALS };
