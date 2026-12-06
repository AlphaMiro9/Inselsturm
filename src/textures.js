// Prozedurale Texturen (auf Canvas gemalt)
import * as THREE from 'three';
import { mulberry32 } from './state.js';

function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, repeat = 1, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Feines Bodenmuster (grau, wird mit Vertexfarben multipliziert)
export function groundDetail() {
  const [c, g] = canvas(512);
  const r = mulberry32(11);
  g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 200 + Math.floor(r() * 55);
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.4})`;
    const x = r() * 512, y = r() * 512;
    g.beginPath(); g.ellipse(x, y, 1 + r() * 4, 1 + r() * 2, r() * 3, 0, 7); g.fill();
  }
  // Grashalme
  g.lineCap = 'round';
  for (let i = 0; i < 3500; i++) {
    const x = r() * 512, y = r() * 512, v = 255 - Math.floor(r() * 60);
    g.strokeStyle = `rgba(${v},${v},${v},0.5)`; g.lineWidth = 1 + r();
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 5, y - 3 - r() * 6); g.stroke();
  }
  return tex(c, 60);
}

export function woodPlanks() {
  const [c, g] = canvas(256);
  const r = mulberry32(5);
  const cols = ['#c98a4b', '#b97a3e', '#d4975a', '#be8245'];
  for (let i = 0; i < 4; i++) {
    g.fillStyle = cols[i]; g.fillRect(0, i * 64, 256, 64);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(90,50,20,${0.08 + r() * 0.15})`; g.lineWidth = 1 + r() * 2;
      const y = i * 64 + r() * 64;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + (r() - .5) * 8, 170, y + (r() - .5) * 8, 256, y); g.stroke();
    }
    g.fillStyle = 'rgba(60,30,10,.75)'; g.fillRect(0, i * 64, 256, 4);
    g.fillStyle = 'rgba(60,30,10,.8)';
    for (const x of [16, 240]) { g.beginPath(); g.arc(x, i * 64 + 32, 4, 0, 7); g.fill(); }
  }
  g.strokeStyle = 'rgba(60,30,10,.9)'; g.lineWidth = 8; g.strokeRect(0, 0, 256, 256);
  return tex(c, 1);
}

export function stoneBricks() {
  const [c, g] = canvas(256);
  const r = mulberry32(9);
  g.fillStyle = '#5d6270'; g.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 6; row++) {
    const off = row % 2 ? -32 : 0;
    for (let col = -1; col < 5; col++) {
      const v = 130 + Math.floor(r() * 50);
      g.fillStyle = `rgb(${v},${v + 4},${v + 14})`;
      const x = col * 64 + off + 3, y = row * 43 + 3;
      g.beginPath(); g.roundRect(x, y, 58, 37, 6); g.fill();
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + 4, y + 3, 50, 5);
      for (let k = 0; k < 20; k++) { g.fillStyle = `rgba(0,0,0,${r() * .12})`; g.fillRect(x + r() * 56, y + r() * 35, 2, 2); }
    }
  }
  return tex(c, 1);
}

export function blueprint() {
  const [c, g] = canvas(128);
  g.fillStyle = 'rgba(80,180,255,0.35)'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(200,240,255,0.9)'; g.lineWidth = 3;
  for (let i = 0; i <= 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); }
  return tex(c, 1, true);
}

export function stormTexture() {
  const [c, g] = canvas(512, 256);
  const r = mulberry32(3);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, 'rgba(150,90,255,0)'); grd.addColorStop(0.5, 'rgba(160,100,255,.8)'); grd.addColorStop(1, 'rgba(90,30,200,1)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${200 + r() * 55},${180 + r() * 75},255,${r() * .25})`;
    g.beginPath(); g.ellipse(r() * 512, r() * 256, 10 + r() * 60, 4 + r() * 16, 0, 0, 7); g.fill();
  }
  return tex(c, 1);
}

export function softDot() {
  const [c, g] = canvas(64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.6)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function beamTexture() {
  const [c, g] = canvas(16, 128);
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = grd; g.fillRect(0, 0, 16, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function toonGradient() {
  const data = new Uint8Array([90, 90, 90, 255, 165, 165, 165, 255, 225, 225, 225, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
