// Geräusche und Musik, komplett im Browser erzeugt (WebAudio)
import { G } from './state.js';

export class Audio {
  constructor() {
    this.ctx = null;
    this.musicOn = false;
  }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.connect(this.master);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.sfx.disconnect(); this.sfx.connect(comp); comp.connect(this.master);
    // Halleffekt
    this.reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 1.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.reverb.buffer = ir;
    this.revGain = ctx.createGain(); this.revGain.gain.value = 0.18;
    this.reverb.connect(this.revGain); this.revGain.connect(this.master);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = this.noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    this.sfx.gain.value = G.settings.sfx;
    this.music.gain.value = G.settings.musik * 0.5;
  }

  noise(t, dur, { freq = 1000, q = 1, type = 'bandpass', gain = 0.5, attack = 0.002, decay = dur, out = this.sfx, sweep = null } = {}) {
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
    return g;
  }

  tone(t, dur, { freq = 440, to = null, type = 'sine', gain = 0.3, attack = 0.005, out = this.sfx } = {}) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
    return g;
  }

  playAt(name, pos, isLocal = false) {
    if (!this.ctx || !G.player) return;
    if (isLocal) return this.play(name);
    const d = pos.distanceTo(G.player.pos);
    if (d > 160) return;
    const vol = Math.max(0.03, 1 / (1 + d * 0.06));
    // Richtung (links/rechts)
    const dx = pos.x - G.player.pos.x, dz = pos.z - G.player.pos.z;
    const ang = Math.atan2(dx, dz) - G.player.yaw;
    const pan = Math.max(-1, Math.min(1, -Math.sin(ang)));
    this.play(name, vol, pan, d > 50);
  }

  play(name, vol = 1, pan = 0, far = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain(); out.gain.value = vol;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    out.connect(p);
    if (far) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; p.connect(lp); lp.connect(this.sfx); lp.connect(this.reverb); }
    else { p.connect(this.sfx); }
    if (vol > 0.3 && ['rifle', 'pistol', 'smg', 'shotgun', 'sniper', 'build', 'chest', 'break'].includes(name)) p.connect(this.reverb);
    const N = (d, o) => this.noise(t, d, { ...o, out }), T = (d, o) => this.tone(t, d, { ...o, out });
    switch (name) {
      case 'pistol': N(0.18, { freq: 2200, q: 0.8, gain: 0.7, sweep: 500 }); T(0.08, { freq: 300, to: 80, type: 'square', gain: 0.2 }); break;
      case 'smg': N(0.1, { freq: 2600, q: 0.9, gain: 0.55, sweep: 700 }); T(0.05, { freq: 260, to: 90, type: 'square', gain: 0.15 }); break;
      case 'rifle': N(0.22, { freq: 1500, q: 0.7, gain: 0.8, sweep: 300 }); T(0.12, { freq: 180, to: 50, type: 'sawtooth', gain: 0.3 }); N(0.06, { freq: 5000, type: 'highpass', gain: 0.3 }); break;
      case 'shotgun': N(0.45, { freq: 900, q: 0.5, gain: 1.0, sweep: 150 }); T(0.25, { freq: 120, to: 40, type: 'sawtooth', gain: 0.5 }); break;
      case 'sniper': N(0.7, { freq: 1200, q: 0.4, gain: 1.0, sweep: 120 }); T(0.4, { freq: 1600, to: 200, type: 'triangle', gain: 0.25 }); T(0.3, { freq: 90, to: 30, type: 'sine', gain: 0.6 }); break;
      case 'empty': T(0.05, { freq: 1800, type: 'square', gain: 0.12 }); break;
      case 'reload': N(0.06, { freq: 3000, gain: 0.3 }); setTimeout(() => this.play('click2'), 350); break;
      case 'click2': N(0.07, { freq: 2200, gain: 0.35 }); T(0.04, { freq: 900, type: 'square', gain: 0.1 }); break;
      case 'switch': N(0.05, { freq: 2500, gain: 0.25 }); break;
      case 'hit': T(0.07, { freq: 1500, to: 1100, type: 'triangle', gain: 0.25 }); break;
      case 'headshot': T(0.12, { freq: 2200, to: 2600, type: 'triangle', gain: 0.3 }); T(0.12, { freq: 3300, type: 'sine', gain: 0.15 }); break;
      case 'kill': [660, 880, 1320].forEach((f, i) => this.tone(t + i * 0.06, 0.25, { freq: f, type: 'triangle', gain: 0.22, out })); break;
      case 'hurt': N(0.15, { freq: 400, q: 0.6, gain: 0.5 }); T(0.12, { freq: 160, to: 90, type: 'sawtooth', gain: 0.2 }); break;
      case 'shieldhit': T(0.12, { freq: 1200, to: 700, type: 'sine', gain: 0.25 }); N(0.1, { freq: 4000, gain: 0.2 }); break;
      case 'jump': N(0.1, { freq: 600, gain: 0.15 }); break;
      case 'land': N(0.15, { freq: 300, gain: 0.35, type: 'lowpass' }); break;
      case 'step': N(0.06, { freq: 500 + Math.random() * 300, q: 1.2, gain: 0.12 }); break;
      case 'swing': N(0.18, { freq: 800, sweep: 2400, q: 2, gain: 0.25 }); break;
      case 'woodhit': N(0.12, { freq: 500, q: 3, gain: 0.6 }); T(0.1, { freq: 220, to: 160, type: 'triangle', gain: 0.35 }); break;
      case 'stonehit': N(0.1, { freq: 2500, q: 2, gain: 0.5 }); T(0.08, { freq: 900, to: 600, type: 'square', gain: 0.12 }); break;
      case 'break': N(0.5, { freq: 700, q: 0.6, gain: 0.7, sweep: 200 }); break;
      case 'build': N(0.12, { freq: 400, q: 2, gain: 0.5 }); T(0.12, { freq: 330, to: 220, type: 'triangle', gain: 0.3 }); break;
      case 'pickup': T(0.08, { freq: 700, to: 1100, type: 'triangle', gain: 0.25 }); break;
      case 'chest': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(t + i * 0.07, 0.5, { freq: f, type: 'triangle', gain: 0.18, out })); N(0.6, { freq: 6000, type: 'highpass', gain: 0.15 }); break;
      case 'heal': T(0.6, { freq: 400, to: 800, type: 'sine', gain: 0.12 }); break;
      case 'healed': T(0.3, { freq: 880, to: 1320, type: 'sine', gain: 0.2 }); break;
      case 'alarm': [0, 0.35].forEach((d) => this.tone(t + d, 0.3, { freq: 520, to: 380, type: 'sawtooth', gain: 0.1, out })); break;
      case 'wind': N(1.2, { freq: 600, q: 0.3, gain: 0.25, attack: 0.3 }); break;
      case 'victory': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(t + i * 0.13, 0.5, { freq: f, type: 'triangle', gain: 0.25, out })); break;
      case 'defeat': [392, 330, 262, 196].forEach((f, i) => this.tone(t + i * 0.22, 0.6, { freq: f, type: 'triangle', gain: 0.2, out })); break;
      case 'ui': T(0.06, { freq: 900, type: 'triangle', gain: 0.15 }); break;
      case 'deny': T(0.12, { freq: 220, type: 'square', gain: 0.12 }); break;
    }
  }

  // ---------- Musik: einfacher Sequenzer
  startMusic(mode = 'menu') {
    if (!this.ctx) return;
    this.mode = mode;
    if (this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.nextT = this.ctx.currentTime + 0.1;
    this.timerId = setInterval(() => this.schedule(), 50);
  }
  stopMusic() { this.musicOn = false; clearInterval(this.timerId); }

  schedule() {
    const ctx = this.ctx;
    const bpm = this.mode === 'menu' ? 104 : 120;
    const spb = 60 / bpm / 4;
    const chords = this.mode === 'menu'
      ? [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
      : [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52]];
    const mf = (n) => 440 * Math.pow(2, (n - 69) / 12);
    while (this.nextT < ctx.currentTime + 0.2) {
      const s = this.step, t = this.nextT, bar = Math.floor(s / 16) % 4, ch = chords[bar];
      const out = this.music;
      const intense = this.mode === 'kampf';
      if (s % 16 === 0) ch.forEach((n) => this.tone(t, spb * 15, { freq: mf(n), type: 'triangle', gain: 0.05, attack: 0.3, out }));
      if (s % 4 === 0) this.tone(t, spb * 3, { freq: mf(ch[0] - 24), type: 'sawtooth', gain: 0.07, out });
      if (s % 2 === 0) { const arp = ch[(s / 2) % 3] + 12 * ((s / 8) % 2 | 0); this.tone(t, spb * 1.5, { freq: mf(arp), type: 'square', gain: intense ? 0.025 : 0.02, out }); }
      if (s % 8 === 0) this.tone(t, 0.25, { freq: 120, to: 40, type: 'sine', gain: 0.35, out });
      if (s % 8 === 4) this.noise(t, 0.18, { freq: 1800, q: 0.7, gain: 0.18, out });
      if (s % 2 === 1 || intense) this.noise(t, 0.04, { freq: 8000, type: 'highpass', gain: 0.05, out });
      this.nextT += spb;
      this.step++;
    }
  }
}
