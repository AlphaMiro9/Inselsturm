// Anzeige: Leben, Munition, Plätze, Minikarte, Kompass, Meldungen
import { G, RARITY, clamp } from './state.js';
import { AMMO } from './items.js';
import { World, POIS } from './world.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.el = {
      hud: $('hud'), hp: $('leben-balken'), hpN: $('leben-zahl'), sh: $('schild-balken'), shN: $('schild-zahl'),
      mag: $('mag'), res: $('reserve'), slots: $('slots'), anzahl: $('anzahl'), kills: $('kills'), zt: $('zonenzeit'), ztext: $('zonentext'),
      hint: $('hinweis'), feed: $('killfeed'), msg: $('meldung'), hit: $('treffer'), cross: $('fadenkreuz'), scope: $('zielfernrohr'),
      storm: $('sturmrand'), dmg: $('schaden-vignette'), holz: $('mat-holz'), stein: $('mat-stein'), build: $('baumodus'),
      prog: $('fortschritt'), progB: $('fortschritt-balken'), progT: $('fortschritt-text'), band: $('kompass-band'),
      mini: $('minikarte'), map: $('karte'), camHint: $('kamera-hinweis'),
    };
    this.mctx = this.el.mini.getContext('2d');
    this.slotEls = [];
    for (let i = 0; i < 6; i++) {
      const d = document.createElement('div'); d.className = 'slot';
      this.el.slots.appendChild(d); this.slotEls.push(d);
    }
    // Kompass
    const dirs = { 0: 'N', 45: 'NO', 90: 'O', 135: 'SO', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let html = '';
    for (let k = -360; k <= 720; k += 15) {
      const d = ((k % 360) + 360) % 360;
      html += `<span style="left:${k * 4}px" class="${dirs[d] ? 'h' : ''}">${dirs[d] || (d % 45 ? '·' : d)}</span>`;
    }
    this.el.band.innerHTML = html;
    this.msgT = 0; this.hitT = 0; this.dmgT = 0;
    this.lastSlots = '';
  }

  show(v) { this.el.hud.classList.toggle('hidden', !v); }

  announce(title, sub = '', time = 3) {
    this.el.msg.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
    this.el.msg.style.opacity = 1;
    this.msgT = time;
  }

  hitMarker(head, killed) {
    this.el.hit.className = head ? 'kopf' : '';
    this.el.hit.style.opacity = 1;
    this.el.hit.style.transform = killed ? 'scale(1.6) rotate(45deg)' : 'scale(1)';
    this.hitT = killed ? 0.4 : 0.15;
  }

  damageFlash(amount) { this.dmgT = Math.min(0.8, 0.25 + amount / 60); }

  feed(text, mine) {
    const d = document.createElement('div');
    d.innerHTML = text; if (mine) d.className = 'ich';
    this.el.feed.prepend(d);
    while (this.el.feed.children.length > 5) this.el.feed.lastChild.remove();
    setTimeout(() => d.remove(), 7000);
  }

  slotHTML(i, it, sel) {
    if (i === 0) return `<span class="nr">1</span><span class="sym">🔨</span><span class="nm">Hammer</span>`;
    if (!it) return `<span class="nr">${i + 1}</span>`;
    if (it.kind === 'weapon') return `<span class="nr">${i + 1}</span><span class="sym">${it.def.sym}</span><span class="nm">${it.def.name}</span><span class="anz">${it.mag}</span>`;
    if (it.kind === 'heal') return `<span class="nr">${i + 1}</span><span class="sym">${it.def.sym}</span><span class="nm">${it.def.name}</span><span class="anz">${it.count}</span>`;
    return '';
  }

  update(dt) {
    const p = G.player;
    if (!p) return;
    const e = this.el;
    e.hp.style.width = p.hp + '%'; e.hpN.textContent = Math.ceil(p.hp);
    e.sh.style.width = p.shield + '%'; e.shN.textContent = Math.ceil(p.shield);
    const alive = G.actors.filter((a) => a.alive).length;
    e.anzahl.textContent = alive; e.kills.textContent = p.kills;
    const z = G.zone;
    e.zt.textContent = '⏱ ' + z.timeText();
    const dOut = z.distanceOutside(p.pos);
    e.ztext.textContent = G.phase === 'airship' ? '' : dOut > 0 ? `⚠ Im Sturm! ${Math.round(dOut)} m zur Zone` : z.label();
    e.storm.style.opacity = dOut > 0 && p.state !== 'airship' ? 1 : 0;
    // Waffe/Munition
    const w = p.weapon, it = p.item;
    if (w) { e.mag.textContent = p.reloading > 0 ? '…' : w.mag; e.res.textContent = `/ ${p.ammo[w.def.ammo]} ${AMMO[w.def.ammo].sym}`; }
    else if (it && it.kind === 'heal') { e.mag.textContent = it.count; e.res.textContent = it.def.name; }
    else { e.mag.textContent = '–'; e.res.textContent = p.sel === 0 ? 'Bauhammer' : ''; }
    const key = p.sel + '|' + p.slots.map((s) => s ? (s.kind === 'weapon' ? s.def.id + s.rarity + s.mag : s.def.id + s.count) : '-').join(',');
    if (key !== this.lastSlots) {
      this.lastSlots = key;
      for (let i = 0; i < 6; i++) {
        const s = i === 0 ? null : p.slots[i - 1];
        const el = this.slotEls[i];
        el.innerHTML = this.slotHTML(i, s, p.sel === i);
        el.className = 'slot' + (p.sel === i && !G.ctrl?.buildType ? ' aktiv' : '') + (s ? ' ' + (s.kind === 'weapon' ? RARITY[s.rarity].css : 'r2') : '');
      }
    }
    e.holz.querySelector('b').textContent = p.mats.holz; e.stein.querySelector('b').textContent = p.mats.stein;
    const bm = G.ctrl?.buildMat || 'holz';
    e.holz.classList.toggle('aktiv', bm === 'holz'); e.stein.classList.toggle('aktiv', bm === 'stein');
    const bt = G.ctrl?.buildType;
    e.build.classList.toggle('hidden', !bt);
    if (bt) e.build.textContent = `Baumodus: ${{ wall: 'Wand', ramp: 'Rampe', floor: 'Boden' }[bt]} · ${bm === 'holz' ? 'Holz' : 'Stein'} (10)`;
    // Fortschritt (Heilen / Nachladen)
    if (p.healing) { e.prog.classList.remove('hidden'); e.progB.style.width = (p.healing.t / p.healing.def.time) * 100 + '%'; e.progT.textContent = p.healing.def.name + ' …'; }
    else if (p.reloading > 0 && w) { e.prog.classList.remove('hidden'); e.progB.style.width = (1 - p.reloading / w.def.reload) * 100 + '%'; e.progT.textContent = 'Nachladen …'; }
    else e.prog.classList.add('hidden');
    // Fadenkreuz
    const spread = w ? (G.ctrl?.ads ? w.def.adsSpread : w.def.spread) + p.bloom : 1;
    const gap = 4 + spread * 6;
    const bars = e.cross.children;
    bars[0].style.transform = `translateY(${-gap - 10}px)`; bars[1].style.transform = `translateY(${gap}px)`;
    bars[2].style.transform = `translateX(${-gap - 10}px)`; bars[3].style.transform = `translateX(${gap}px)`;
    const scoped = G.ctrl?.ads && w && w.def.scope;
    e.scope.classList.toggle('hidden', !scoped);
    e.cross.style.opacity = scoped || p.state !== 'ground' ? 0 : 1;
    // Zeitgesteuertes
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) e.msg.style.opacity = 0; }
    if (this.hitT > 0) { this.hitT -= dt; if (this.hitT <= 0) e.hit.style.opacity = 0; }
    this.dmgT = Math.max(0, this.dmgT - dt * 1.5);
    e.dmg.style.opacity = this.dmgT;
    // Kompass
    const heading = ((Math.PI - p.yaw) * 180 / Math.PI % 360 + 360) % 360;
    e.band.style.left = (210 - heading * 4) + 'px';
    this.drawMini();
  }

  hint(html, css = '') { this.el.hint.innerHTML = html ? `<span class="${css}">${html}</span>` : ''; }
  sprint(on, slide) { const e = document.getElementById("sprint-anzeige"); if (!e) return; e.classList.toggle("hidden", !on && !slide); e.textContent = slide ? "💨 RUTSCHEN" : "⚡ SPRINT"; }
  camHint(text) { this.el.camHint.textContent = text || ''; }

  w2m(x, z, size, cx, cz, scale) { return [size / 2 + (x - cx) * scale, size / 2 + (z - cz) * scale]; }

  drawMini() {
    const g = this.mctx, S = 200, p = G.player, map = G.world.mapCanvas, W = World.SIZE;
    const view = G.phase === 'airship' ? 1100 : 170;
    const scale = S / view;
    const cx = G.phase === 'airship' ? 0 : p.pos.x, cz = G.phase === 'airship' ? 0 : p.pos.z;
    g.fillStyle = '#1d6fb8'; g.fillRect(0, 0, S, S);
    const mp = map.width / W;
    g.drawImage(map, (cx - view / 2 + W / 2) * mp, (cz - view / 2 + W / 2) * mp, view * mp, view * mp, 0, 0, S, S);
    this.drawZone(g, S, cx, cz, scale);
    // Flugroute
    if (G.phase === 'airship' && G.airship) {
      const a = this.w2m(G.airship.start.x, G.airship.start.z, S, cx, cz, scale), b = this.w2m(G.airship.end.x, G.airship.end.z, S, cx, cz, scale);
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.setLineDash([6, 5]); g.lineWidth = 2; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
    }
    // Spieler-Pfeil
    const [px, py] = this.w2m(p.pos.x, p.pos.z, S, cx, cz, scale);
    g.save(); g.translate(px, py); g.rotate(Math.PI - p.yaw);
    g.fillStyle = '#ffd84a'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }

  drawZone(g, S, cx, cz, scale) {
    const z = G.zone;
    if (z.radius < 630) {
      const [zx, zy] = this.w2m(z.center.x, z.center.y, S, cx, cz, scale);
      g.save();
      g.fillStyle = 'rgba(110,50,220,.42)';
      g.beginPath(); g.rect(0, 0, S, S); g.arc(zx, zy, z.radius * scale, 0, Math.PI * 2, true); g.fill('evenodd');
      g.strokeStyle = '#c9a8ff'; g.lineWidth = 2; g.beginPath(); g.arc(zx, zy, z.radius * scale, 0, Math.PI * 2); g.stroke();
      g.restore();
    }
    if (z.next) {
      const [nx, ny] = this.w2m(z.next.c.x, z.next.c.y, S, cx, cz, scale);
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(nx, ny, z.next.r * scale, 0, Math.PI * 2); g.stroke();
    }
  }

  drawBigMap() {
    const cv = this.el.map, g = cv.getContext('2d'), S = cv.width, W = World.SIZE, scale = S / W;
    g.fillStyle = '#1d6fb8'; g.fillRect(0, 0, S, S);
    g.drawImage(G.world.mapCanvas, 0, 0, S, S);
    this.drawZone(g, S, 0, 0, scale);
    g.font = 'italic 900 17px Segoe UI'; g.textAlign = 'center';
    for (const poi of POIS) {
      const [x, y] = this.w2m(poi.x, poi.z, S, 0, 0, scale);
      g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(poi.name.toUpperCase(), x, y);
      g.fillStyle = '#fff'; g.fillText(poi.name.toUpperCase(), x, y);
    }
    if (G.phase === 'airship' && G.airship) {
      const a = this.w2m(G.airship.start.x, G.airship.start.z, S, 0, 0, scale), b = this.w2m(G.airship.end.x, G.airship.end.z, S, 0, 0, scale);
      g.strokeStyle = '#fff'; g.setLineDash([10, 8]); g.lineWidth = 3; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
    }
    const p = G.player;
    const [px, py] = this.w2m(p.pos.x, p.pos.z, S, 0, 0, scale);
    g.save(); g.translate(px, py); g.rotate(Math.PI - p.yaw);
    g.fillStyle = '#ffd84a'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }
}
