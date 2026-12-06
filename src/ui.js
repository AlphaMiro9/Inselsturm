// Menüs, Lobby, Pause, Ergebnis, Karte
import * as THREE from 'three';
import { G } from './state.js';
import { SKINS } from './assets.js';

const $ = (id) => document.getElementById(id);
// Seltenheit und Freischalt-Stufe der Outfits
const SKIN_RAR = [1, 2, 2, 3, 3, 4, 4, 5];
const SKIN_LVL = [1, 1, 2, 3, 4, 6, 8, 12];
const RAR_NAME = ['', 'Gewöhnlich', 'Ungewöhnlich', 'Selten', 'Episch', 'Legendär'];
export function playerXP(s) { return s.spiele * 60 + s.kills * 30 + s.siege * 250; }
export function playerLevel(s) { return 1 + Math.floor(playerXP(s) / 300); }
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

const screens = ['laden', 'menu', 'steuerung', 'einstellungen', 'pause', 'ergebnis', 'grosskarte', 'spielerliste', 'klick-start'];

export class UI {
  constructor() {
    this.mapOpen = false;
    this.back = 'menu';
    // Name
    $('spielername').value = G.settings.name;
    $('spielername').addEventListener('input', (e) => { G.settings.name = e.target.value.trim() || 'Spieler'; G.saveSettings(); $('lp-name').textContent = G.settings.name; });
    // Outfits
    const sk = $('skins');
    SKINS.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'skin-karte sk-r' + SKIN_RAR[i];
      b.innerHTML = `<div class="sk-farbe" style="background:linear-gradient(160deg,${hex(s.Armor)} 0 45%,${hex(s.Suit)} 46% 75%,${hex(s.Glow)} 76%)"></div>
        <div class="sk-name">${s.name}</div><div class="sk-sel">${RAR_NAME[SKIN_RAR[i]]}<span class="sk-lvl"></span></div>`;
      b.onclick = () => {
        G.audio.init();
        if (playerLevel(G.stats) < SKIN_LVL[i]) { G.audio.play('deny'); return; }
        G.settings.skin = i; G.saveSettings(); this.markSkin(); this.setMenuSkin(i); G.audio.play('ui');
      };
      sk.appendChild(b);
    });
    if (playerLevel(G.stats) < SKIN_LVL[G.settings.skin]) G.settings.skin = 0;
    this.markSkin();
    // Lobby-Reiter
    this.tab = 'spielen';
    document.querySelectorAll('.lobby-tabs button').forEach((b) => (b.onclick = () => { G.audio.init(); G.audio.play('ui'); this.showTab(b.dataset.tab); }));
    $('btn-netz').onclick = () => { G.audio.init(); G.audio.play('ui'); G.net?.toggle($('netz-adresse').value.trim()); };
    // Standard: der Online-Server bei Render (die alte Heimnetz-Vorgabe wird ersetzt)
    const gemerkt = localStorage.getItem('inselsturm-server');
    $('netz-adresse').value = gemerkt && gemerkt !== '127.0.0.1:5290' ? gemerkt : 'inselsturm-server.onrender.com';
    // In der Windows-App kann man den Server mit einem Klick starten
    if (window.inselsturm?.startServer) {
      $('btn-host').classList.remove('hidden');
      $('btn-host').onclick = async () => {
        const r = await window.inselsturm.startServer();
        if (!r.ok) { G.net.status('Server-Start fehlgeschlagen: ' + r.error, 'fehler'); return; }
        $('btn-host').textContent = 'Server läuft ✔';
        $('netz-adresse').value = '127.0.0.1:5290';
        if (!G.net.connected) G.net.connect('127.0.0.1:5290');
        setTimeout(() => G.net.status('Server läuft! Freunde im WLAN verbinden sich mit: ' + (r.addresses.join(' oder ') || '127.0.0.1:5290'), 'ok'), 600);
      };
      // Übers Internet freigeben (Tunnel)
      $('btn-tunnel').classList.remove('hidden');
      window.inselsturm.onTunnelProgress?.((text) => G.net.status(text));
      $('btn-tunnel').onclick = async () => {
        G.audio.init(); G.audio.play('ui');
        $('btn-tunnel').disabled = true;
        G.net.status('Starte Online-Freigabe …');
        const r = await window.inselsturm.startTunnel();
        $('btn-tunnel').disabled = false;
        if (!r.ok) { G.net.status('Online-Freigabe fehlgeschlagen: ' + r.error, 'fehler'); return; }
        $('btn-tunnel').textContent = '🌍 Online ✔';
        $('btn-host').textContent = 'Server läuft ✔';
        $('netz-online').classList.remove('hidden');
        $('netz-online-adresse').textContent = r.host;
        if (!G.net.connected) G.net.connect('127.0.0.1:5290');
        setTimeout(() => G.net.status('Online! Schicke deinen Freunden die Adresse unten. Sie geben sie ein und drücken VERBINDEN.', 'ok'), 700);
      };
      $('btn-kopieren').onclick = () => { navigator.clipboard?.writeText($('netz-online-adresse').textContent); $('btn-kopieren').textContent = 'Kopiert ✔'; };
    }
    this.choice('schwierigkeit', 'schwierigkeit');
    this.choice('opt-grafik', 'grafik', () => G.applyGraphics());
    if (G.settings.autoSprint === undefined) G.settings.autoSprint = 0;
    this.choice('opt-autosprint', 'autoSprint');
    for (const [id, key] of [['opt-maus', 'maus'], ['opt-sfx', 'sfx'], ['opt-musik', 'musik'], ['opt-fov', 'fov']]) {
      const el = $(id); el.value = G.settings[key];
      el.addEventListener('input', () => { G.settings[key] = parseFloat(el.value); G.saveSettings(); G.audio.applyVolumes(); });
    }
    $('btn-spielen').onclick = () => {
      G.audio.init(); G.audio.play('ui');
      if (G.net.connected) { G.net.send({ t: 'start' }); return; } // Runde für alle im Heimnetz
      this.hideAll(); G.startMatch();
    };
    $('btn-steuerung').onclick = () => { this.back = 'menu'; this.only('steuerung'); };
    $('btn-einstellungen').onclick = () => { this.back = 'menu'; this.only('einstellungen'); };
    $('btn-pause-einstellungen').onclick = () => { this.back = 'pause'; this.only('einstellungen'); };
    document.querySelectorAll('.zurueck').forEach((b) => (b.onclick = () => this.only(this.back)));
    $('btn-weiter').onclick = () => this.resume();
    $('btn-aufgeben').onclick = () => {
      G.paused = false; this.hideAll();
      if (G.net.active) { G.net.send({ t: 'fall', dmg: 999 }); return; }
      if (G.player?.alive) { G.player.takeDamage(999, null, 'koerper', true); }
    };
    $('btn-nochmal').onclick = () => {
      if (G.net.connected) { G.net.send({ t: 'start' }); return; }
      this.hideAll(); G.startMatch();
    };
    $('btn-menu').onclick = () => this.showMenu();
    $('klick-start').onclick = () => this.resume();
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && (G.phase === 'playing' || G.phase === 'airship') && !G.paused && !document.pointerLockElement) this.pause();
    });
    window.addEventListener('pointerdown', () => G.audio.init(), { once: true });
    this.setupMenuScene();
  }

  choice(id, key, after) {
    const box = $(id);
    const btns = [...box.querySelectorAll('button')];
    const mark = () => btns.forEach((b) => b.classList.toggle('aktiv', +b.dataset.v === G.settings[key]));
    btns.forEach((b) => (b.onclick = () => { G.settings[key] = +b.dataset.v; G.saveSettings(); mark(); after && after(); G.audio.init(); G.audio.play('ui'); }));
    mark();
  }
  markSkin() {
    const lvl = playerLevel(G.stats);
    [...$('skins').children].forEach((b, i) => {
      b.classList.toggle('aktiv', i === G.settings.skin);
      b.classList.toggle('gesperrt', lvl < SKIN_LVL[i]);
      b.querySelector('.sk-lvl').textContent = lvl < SKIN_LVL[i] ? ' · ab Stufe ' + SKIN_LVL[i] : '';
    });
  }
  showTab(tab) {
    this.tab = tab;
    document.querySelectorAll('.lobby-tabs button').forEach((b) => b.classList.toggle('aktiv', b.dataset.tab === tab));
    document.querySelectorAll('.lobby-tab').forEach((s) => s.classList.toggle('hidden', s.dataset.tab !== tab));
  }
  updateProfile() {
    const s = G.stats, xp = playerXP(s), lvl = playerLevel(s), inLvl = xp % 300;
    $('lp-name').textContent = G.settings.name;
    $('lp-stufe').textContent = lvl;
    $('lp-xp').style.width = (inLvl / 300 * 100) + '%';
    $('lp-xptext').textContent = `${inLvl} / 300 EP`;
    const kd = s.spiele ? (s.kills / Math.max(1, s.spiele - s.siege)).toFixed(2) : '0.00';
    $('statistik').innerHTML = [
      ['🏆 Siege', s.siege], ['🎮 Spiele', s.spiele], ['💥 Eliminierungen', s.kills],
      ['⭐ Bester Platz', s.besterPlatz ? '#' + s.besterPlatz : '–'], ['📈 Elim. pro Spiel', s.spiele ? (s.kills / s.spiele).toFixed(1) : '0'], ['🎯 Gesamt-EP', xp],
    ].map(([k, v]) => `<div class="stat-karte"><small>${k}</small><b>${v}</b></div>`).join('');
    $('stufen-weg').innerHTML = SKINS.map((sk, i) => `<div class="${lvl >= SKIN_LVL[i] ? 'frei' : ''}">Stufe ${SKIN_LVL[i]}: ${sk.name}</div>`).join('');
    this.markSkin();
  }

  hideAll() { for (const s of screens) $(s).classList.add('hidden'); }
  only(id) { this.hideAll(); $(id).classList.remove('hidden'); }

  // ------------- Lobby-Szene
  setupMenuScene() {
    // Bühne am Strand
    const x = 40, z = 175;
    const y = Math.max(G.world.heightAt(x, z), 0.3);
    this.stage = new THREE.Group();
    this.stage.position.set(x, y, z);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.25, 48), new THREE.MeshStandardMaterial({ color: 0x1c2440, metalness: 0.6, roughness: 0.3 }));
    disc.position.y = 0.12; disc.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.04, 8, 64), new THREE.MeshBasicMaterial({ color: 0x40e8ff }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.25;
    this.ring = ring;
    this.stage.add(disc, ring);
    G.scene.add(this.stage);
    this.menuFocus = this.stage.position.clone();
    this.setMenuSkin(G.settings.skin);
  }

  setMenuSkin(i) {
    if (this.menuChar) this.stage.remove(this.menuChar.root);
    const c = G.assets.character(i);
    c.root.position.y = 0.25;
    const mixer = new THREE.AnimationMixer(c.root);
    mixer.clipAction(G.assets.clips.Idle).play();
    const gun = G.assets.weaponModel('W_Rifle', 0xb85cff);
    gun.rotation.set(-1.657, -0.26, -0.147); gun.position.set(0, 0.075, -0.015);
    c.bones.hand_R.add(gun);
    this.menuChar = { ...c, mixer, t: 0 };
    this.stage.add(c.root);
    this.dancing = false;
  }

  updateMenu(dt) {
    const m = this.menuChar;
    if (!m) return;
    m.t += dt;
    m.mixer.update(dt);
    m.root.rotation.y = Math.sin(m.t * 0.4) * 0.45 + 0.3;
    this.ring.material.color.setHSL(0.52 + Math.sin(m.t) * 0.05, 1, 0.6);
    const s = this.stage.position;
    const cam = G.camera;
    // Im Spielen-Reiter steht die Figur in der Mitte, im Spind rechts von der Liste
    const off = this.tab === 'spind' || this.tab === 'karriere' || this.tab === 'netz' ? -1.45 : 0;
    this.camOff = this.camOff === undefined ? off : this.camOff + (off - this.camOff) * Math.min(1, dt * 5);
    cam.position.set(s.x + this.camOff + Math.sin(m.t * 0.15) * 0.3, s.y + 1.5, s.z + 4.6);
    cam.lookAt(s.x + this.camOff, s.y + 1.05, s.z);
    if (cam.fov !== 45) { cam.fov = 45; cam.updateProjectionMatrix(); }
  }

  showMenu() {
    G.phase = 'menu';
    G.paused = false;
    document.exitPointerLock?.();
    this.only('menu');
    G.hud.show(false);
    this.stage.visible = true;
    if (G.zone) G.zone.wall.visible = false;
    if (G.airshipModel) G.airshipModel.visible = false;
    for (const a of G.actors) a.root.visible = false;
    this.updateProfile();
    if (G.audio.ctx) G.audio.startMusic('menu'); else G.audio.mode = 'menu';
    G.audio.mode = 'menu';
  }

  pause() {
    G.paused = true;
    this.back = 'pause';
    this.only('pause');
  }
  resume() {
    G.paused = false;
    this.hideAll();
    G.ctrl.lock();
  }
  onUnlock() {
    if ((G.phase === 'playing' || G.phase === 'airship') && !this.mapOpen && !G.result && $('pause').classList.contains('hidden') && $('einstellungen').classList.contains('hidden')) {
      this.pause();
    }
  }

  toggleMap() {
    if (G.phase !== 'playing' && G.phase !== 'airship') return;
    this.mapOpen = !this.mapOpen;
    $('grosskarte').classList.toggle('hidden', !this.mapOpen);
  }

  showList(v) {
    const el = $('spielerliste');
    if (!v || (G.phase !== 'playing' && G.phase !== 'airship')) { el.classList.add('hidden'); return; }
    el.innerHTML = G.actors.map((a) => `<div class="${a.alive ? '' : 'tot'} ${a.isPlayer ? 'ich' : ''}">${a.isPlayer ? '⭐ ' : ''}${a.name} · ${a.kills} 💥</div>`).join('');
    el.classList.remove('hidden');
  }

  showResult(r) {
    document.exitPointerLock?.();
    this.only('ergebnis');
    G.hud.show(false);
    const t = $('ergebnis-titel');
    t.textContent = r.won ? '#1 SIEG!' : 'AUSGESCHIEDEN';
    t.className = r.won ? 'sieg' : '';
    $('ergebnis-platz').textContent = `Platz ${r.place} von ${G.actors.length || 40}`;
    const min = Math.floor(r.time / 60), sec = Math.floor(r.time % 60);
    $('ergebnis-werte').innerHTML = `<div>Eliminierungen<b>${r.kills}</b></div><div>Schaden<b>${r.dmg}</b></div><div>Überlebt<b>${min}:${String(sec).padStart(2, '0')}</b></div>`;
    G.phase = 'ergebnis';
  }
}
