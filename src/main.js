// Inselsturm - Hauptprogramm
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { G, rand, randInt, pick } from './state.js';
import { Assets, SKINS } from './assets.js';
import { Physics } from './physics.js';
import { World } from './world.js';
import { FX } from './fx.js';
import { Build } from './build.js';
import { Loot } from './loot.js';
import { Zone } from './zone.js';
import { Audio } from './audio.js';
import { HUD } from './hud.js';
import { Actor } from './actor.js';
import { Bot, BOT_NAMES } from './bots.js';
import { Controls } from './controls.js';
import { makeWeapon } from './items.js';
import { UI } from './ui.js';
import { Net } from './net.js';

const canvas = document.getElementById('spiel');
window.G = G;

function loadSettings() {
  try {
    Object.assign(G.settings, JSON.parse(localStorage.getItem('inselsturm-einstellungen') || '{}'));
    Object.assign(G.stats, JSON.parse(localStorage.getItem('inselsturm-statistik') || '{}'));
  } catch { /* egal */ }
}
export function saveSettings() {
  localStorage.setItem('inselsturm-einstellungen', JSON.stringify(G.settings));
  localStorage.setItem('inselsturm-statistik', JSON.stringify(G.stats));
}
G.saveSettings = saveSettings;

function setupRenderer() {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 0.85;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  G.renderer = r;
  G.scene = new THREE.Scene();
  G.camera = new THREE.PerspectiveCamera(G.settings.fov, innerWidth / innerHeight, 0.1, 3000);
  G.composer = new EffectComposer(r);
  G.composer.addPass(new RenderPass(G.scene, G.camera));
  G.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.3, 10);
  G.composer.addPass(G.bloom);
  G.composer.addPass(new OutputPass());
  applyGraphics();
  addEventListener('resize', onResize);
}

export function applyGraphics() {
  const q = G.settings.grafik;
  const pr = q === 0 ? 0.7 : q === 1 ? Math.min(devicePixelRatio, 1) : Math.min(devicePixelRatio, 2);
  G.renderer.setPixelRatio(pr);
  G.renderer.shadowMap.enabled = q > 0;
  G.bloom.enabled = q > 0;
  if (G.world?.sun) {
    const s = q === 2 ? 4096 : 2048;
    if (G.world.sun.shadow.mapSize.x !== s) { G.world.sun.shadow.mapSize.set(s, s); G.world.sun.shadow.map?.dispose(); G.world.sun.shadow.map = null; }
  }
  if (G.world?.grass) G.world.grass.visible = q > 0;
  onResize();
}
G.applyGraphics = applyGraphics;

function onResize() {
  G.camera.aspect = innerWidth / innerHeight;
  G.camera.updateProjectionMatrix();
  G.renderer.setSize(innerWidth, innerHeight, false);
  G.composer.setSize(innerWidth, innerHeight);
}

async function boot() {
  loadSettings();
  setupRenderer();
  const bar = document.getElementById('ladefortschritt'), txt = document.getElementById('ladetext');
  const prog = (p, t) => { bar.style.width = Math.round(p * 100) + '%'; if (t) txt.textContent = t; };
  const tick = () => new Promise((r) => setTimeout(r, 20));
  G.assets = new Assets();
  await G.assets.load(prog);
  G.physics = new Physics();
  G.world = new World();
  await tick();
  G.world.build(G.scene, G.assets, G.physics, prog);
  await tick();
  prog(0.9, 'Letzte Vorbereitungen …');
  G.fx = new FX(G.scene);
  G.build = new Build(G.scene);
  G.loot = new Loot(G.scene);
  G.zone = new Zone(G.scene);
  G.zone.wall.visible = false;
  G.audio = new Audio();
  G.hud = new HUD();
  G.ctrl = new Controls(canvas);
  G.airshipModel = G.assets.prop('Airship');
  G.airshipModel.visible = false;
  G.scene.add(G.airshipModel);
  applyGraphics();
  // Shader vorab kompilieren, damit es später nicht ruckelt
  G.renderer.compile(G.scene, G.camera);
  prog(1, 'Fertig!');
  G.net = new Net();
  G.ui = new UI();
  G.ui.showMenu();
  G.phase = 'menu';
  requestAnimationFrame(loop);
}

// ---------------- Spielablauf
// mp = { seed, a, off, plan } im Mehrspieler (vom Server), sonst Einzelspieler mit Bots
G.startMatch = function (mp = null) {
  G.ui.hideAll();
  G.ui.stage.visible = false;
  // Aufräumen
  for (const a of G.actors) a.remove();
  G.actors = []; G.bots = [];
  G.fx.clear(); G.build.clear(); G.loot.clear();
  if (mp) G.loot.populateSeeded(mp.seed); else G.loot.populate();
  G.zone.reset(); G.zone.wall.visible = true;
  if (mp) G.zone.plan = mp.plan;
  G.matchTime = 0;
  G.placement = 0;
  G.result = null;
  // Spieler
  const p = new Actor(G.settings.name || 'Spieler', G.settings.skin, true);
  G.player = p;
  G.actors.push(p);
  // Gegner
  const diff = G.settings.schwierigkeit;
  const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
  for (let i = 0; i < (mp ? 0 : 39); i++) {
    const skill = [0.25, 0.5, 0.72][diff] + rand(-0.18, 0.18);
    const b = new Bot(names[i % names.length], randInt(0, SKINS.length - 1), skill);
    G.bots.push(b); G.actors.push(b);
  }
  // Luftschiff-Route quer über die Insel
  const a = mp ? mp.a : rand(0, Math.PI * 2), off = mp ? mp.off : rand(-120, 120);
  const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(off);
  const start = dir.clone().multiplyScalar(-620).add(side).setY(180), end = dir.clone().multiplyScalar(620).add(side).setY(180);
  G.airship = { start, end, pos: start.clone(), progress: 0, speed: 32 / 1240 };
  G.airshipModel.visible = true;
  G.airshipModel.rotation.y = Math.atan2(dir.x, dir.z);
  p.pos.copy(start); p.pitch = -0.25; p.yaw = Math.atan2(dir.x, dir.z);
  G.phase = 'airship';
  G.hud.show(true);
  G.hud.announce('Willkommen auf der Insel!', 'Drücke Leertaste, um abzuspringen', 4);
  G.audio.startMusic('kampf');
  G.ctrl.buildType = null; G.ctrl.landHint = false;
  G.ctrl.lock();
};

G.jumpPlayer = function () {
  const p = G.player;
  if (p.state !== 'airship') return;
  p.state = 'skydive';
  p.pos.copy(G.airship.pos).add(new THREE.Vector3(0, -4, 0));
  p.vel.set(0, -5, 0);
  G.audio.play('wind');
  G.hud.announce('', '', 0.01);
  G.hud.camHint('Leertaste: Gleiter öffnen · W A S D: Steuern · Maus nach unten: schneller fallen');
  setTimeout(() => G.hud.camHint(''), 6000);
};

G.onElimination = function (victim, killer, storm) {
  const alive = G.actors.filter((a) => a.alive).length;
  victim.placement = alive + 1;
  if (killer && killer !== victim) killer.kills++;
  const kn = killer ? killer.name : storm ? 'Der Sturm' : 'Die Schwerkraft';
  const mine = victim === G.player || killer === G.player;
  G.hud.feed(`${kn} 💥 ${victim.name}`, mine);
  if (killer === G.player) {
    G.audio.play('kill');
    G.hud.announce(`${victim.name} ausgeschaltet`, `${alive} Spieler übrig`, 2);
    // Belohnung: etwas Schild
    G.player.shield = Math.min(100, G.player.shield + 15);
  }
  G.loot.dropAll(victim);
  if (victim === G.player) {
    G.audio.play('defeat');
    G.ctrl.buildType = null; G.build.showGhost(null);
    setTimeout(() => G.endMatch(false), 3200);
  } else if (alive === 1 && G.player.alive) {
    G.endMatch(true);
  }
  // Leichen nach einer Weile entfernen
  setTimeout(() => { if (G.actors.includes(victim) && victim !== G.player) victim.root.visible = false; victim.hiddenCorpse = true; }, 12000);
};

G.endMatch = function (won) {
  if (G.result) return;
  const p = G.player;
  const alive = G.actors.filter((a) => a.alive).length;
  const place = won ? 1 : p.placement || alive + 1;
  G.result = { won, place, kills: p.kills, dmg: Math.round(p.damageDealt), time: G.matchTime };
  G.stats.spiele++; G.stats.kills += p.kills;
  if (won) G.stats.siege++;
  if (!G.stats.besterPlatz || place < G.stats.besterPlatz) G.stats.besterPlatz = place;
  saveSettings();
  if (won) {
    G.phase = 'sieg';
    p.play('Dance', 0.3);
    G.audio.play('victory');
    G.hud.announce('#1 SIEG!', 'Du hast die Insel erobert', 5);
    setTimeout(() => G.ui.showResult(G.result), 4500);
  } else {
    G.ui.showResult(G.result);
  }
};

// ---------------- Hauptschleife
const clock = new THREE.Clock();
let stormTick = 0;

function loop() {
  requestAnimationFrame(loop);
  let dt = Math.min(clock.getDelta(), 0.05);
  if (G.paused && !G.net?.active) dt = 0; // im Mehrspieler läuft die Welt weiter
  update(dt);
  G.composer.render();
}

// Für Tests: Spielzeit im Schnelldurchlauf simulieren
G.simulate = function (seconds, step = 1 / 30) {
  for (let t = 0; t < seconds; t += step) update(step);
};

function update(dt) {
  G.time += dt;
  const ph = G.phase;
  if (ph === 'menu') {
    G.ui.updateMenu(dt);
  } else if (ph === 'airship' || ph === 'playing' || ph === 'sieg') {
    G.matchTime += dt;
    // Luftschiff
    const A = G.airship;
    if (A.progress < 1) {
      A.progress = Math.min(1, A.progress + dt * A.speed);
      A.pos.lerpVectors(A.start, A.end, A.progress);
      G.airshipModel.position.copy(A.pos).add(new THREE.Vector3(0, Math.sin(G.time) * 0.5, 0));
      if (G.player.state === 'airship') G.player.pos.copy(A.pos);
      if (A.progress >= 0.97 && G.player.state === 'airship') G.jumpPlayer();
    } else if (G.airshipModel.visible) {
      A.pos.addScaledVector(new THREE.Vector3().subVectors(A.end, A.start).normalize(), dt * 26);
      G.airshipModel.position.copy(A.pos);
      if (A.pos.length() > 1100) G.airshipModel.visible = false;
    }
    if (ph === 'airship' && G.player.state !== 'airship') G.phase = 'playing';
    if (ph !== 'sieg') G.ctrl.update(dt); else G.ctrl.updateCamera(dt);
    for (const b of G.bots) if (b.alive) b.updateAI(dt);
    for (const a of G.actors) if (!a.hiddenCorpse) a.update(dt);
    if (G.phase !== 'airship' || G.net.active) G.zone.update(dt);
    G.net.update(dt);
    // Sturmschaden (im Mehrspieler macht das der Server)
    stormTick -= dt;
    if (stormTick <= 0 && !G.net.active) {
      stormTick = 1;
      for (const a of G.actors) {
        if (!a.alive || a.state !== 'ground') continue;
        if (G.zone.outside(a.pos) && G.zone.state !== 'start') {
          a.takeDamage(G.zone.dmg, null, 'koerper', true);
          if (a === G.player) { G.hud.damageFlash(10); G.audio.play('hurt', 0.5); }
        }
      }
    }
    G.loot.update(dt, G.time);
    G.build.update(dt);
    G.hud.update(dt);
    if (G.ui.mapOpen) G.hud.drawBigMap();
  }
  G.world.update(dt, G.time);
  G.fx.update(dt);
  // Schattenkamera folgt der Kamera
  const sun = G.world.sun, focus = G.phase === 'menu' ? G.ui.menuFocus : G.player?.pos;
  if (focus) {
    sun.target.position.copy(focus);
    sun.position.copy(focus).addScaledVector(G.world.sunDir, 200);
  }
}

// Treffer am Spieler zeigen
const origTakeDamage = Actor.prototype.takeDamage;
Actor.prototype.takeDamage = function (amount, from, part, storm) {
  const res = origTakeDamage.call(this, amount, from, part, storm);
  if (this === G.player && res && !storm) {
    G.hud.damageFlash(res.dmg);
    G.audio.play(res.shield ? 'shieldhit' : 'hurt');
  }
  return res;
};

boot().catch((e) => {
  console.error(e);
  document.getElementById('ladetext').textContent = 'Fehler beim Laden: ' + e.message;
});
