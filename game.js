// Madder & Indigo v0.2.0 — a dyehouse pattern puzzle (Canvas 2D).
// Wax the panels that must resist, dip the cloth in indigo / madder /
// saffron vats, strip the wax, and match the order card exactly
// before the turns run out. Sim lives in physics.js (pure, solver-
// certified pars); this file is rendering, input, audio and juice.
import {
  VERSION, LEVELS, VATS, VAT_LABEL, VAT_KEY, COLOUR_NAME, COLOUR_HEX,
  COLOUR_GLYPH, createGame, applyAction, matchingPanels, scoreFor,
  rankFor,
} from './physics.js';

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

// --- Save / settings ----------------------------------------------------
const SAVE_KEY = 'madder-indigo-save-v1';
const params = new URLSearchParams(location.search);
const unlockAll = params.get('unlock') === '1';
let save = { unlocked: 1, best: {}, settings: null };
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) save = { ...save, ...JSON.parse(raw) };
} catch { /* fresh dyehouse */ }
const settings = {
  volume: 80, shake: 100, music: true, sfx: true,
  flash: true, textlarge: false, contrast: false,
  ...(save.settings || {}),
};
function persist() {
  save.settings = settings;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}
const effectiveUnlocked = () => (unlockAll ? LEVELS.length : save.unlocked);

// --- Game state ---------------------------------------------------------
let screen = 'menu'; // menu|orders|howto|settings|pause|playing|complete|gameover
let state = null; // physics state for the current order
let levelIndex = 0;
let hoverPanel = -1;
let hoverVat = null;
let endTimer = 0;
const feedback = { wax: 0, dip: 0, strip: 0, denied: 0, won: 0, lost: 0, restart: 0, start: 0 };
const bloom = new Map(); // panel -> 0..1 colour-bloom flash
let flinch = 0; // denial flinch timer
let flourish = 0; // win cloth flourish timer
let trauma = 0;
const particles = [];
const floaters = [];

// Demo sampler cloth that hangs in the menu dyehouse.
const DEMO = [5, 6, 3, 0, 1, 2, 4];

// --- Audio: generative Web Audio (vat glug, wax tap, chime, pad) -------
let audioCtx = null;
let masterGain = null;
let muted = false;
let nextChordAt = 0;
let chordStep = 0;
function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = muted ? 0 : settings.volume / 100 * 0.9;
    masterGain.connect(audioCtx.destination);
  } catch { audioCtx = null; }
}
function tone(freq, dur, { type = 'sine', gain = 0.2, slideTo = null, delay = 0 } = {}) {
  if (!audioCtx || !settings.sfx) return;
  const t0 = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(masterGain);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}
function noiseBurst(dur, { gain = 0.15, freq = 1200, q = 0.8, delay = 0 } = {}) {
  if (!audioCtx || !settings.sfx) return;
  const t0 = audioCtx.currentTime + delay;
  const len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buf;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = q;
  const g = audioCtx.createGain(); g.gain.value = gain;
  src.connect(filter).connect(g).connect(masterGain);
  src.start(t0);
}
const sfx = {
  waxOn() { tone(340, 0.09, { type: 'triangle', gain: 0.16, slideTo: 210 }); noiseBurst(0.05, { gain: 0.05, freq: 2400 }); },
  waxOff() { tone(520, 0.08, { type: 'triangle', gain: 0.13, slideTo: 760 }); noiseBurst(0.06, { gain: 0.06, freq: 3200 }); },
  dip() {
    tone(190, 0.42, { type: 'sine', gain: 0.3, slideTo: 62 });
    tone(96, 0.5, { type: 'sine', gain: 0.22, slideTo: 48, delay: 0.05 });
    noiseBurst(0.3, { gain: 0.1, freq: 620, q: 0.5 });
    noiseBurst(0.16, { gain: 0.07, freq: 1500, delay: 0.14 });
  },
  strip() { noiseBurst(0.34, { gain: 0.16, freq: 2600, q: 0.4 }); tone(440, 0.16, { type: 'triangle', gain: 0.08, slideTo: 660, delay: 0.08 }); },
  denied() { tone(138, 0.2, { type: 'square', gain: 0.07, slideTo: 104 }); },
  won() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.55, { type: 'triangle', gain: 0.18, delay: i * 0.13 })); },
  lost() { [392, 329.63, 261.63].forEach((f, i) => tone(f, 0.5, { type: 'triangle', gain: 0.15, delay: i * 0.17 })); },
  click() { tone(660, 0.06, { type: 'triangle', gain: 0.08 }); },
};
function musicTick(now) {
  if (!audioCtx || !settings.music || muted) return;
  if (now < nextChordAt) return;
  nextChordAt = now + 3.4;
  // Slow folk pad: D major-ish dyer's hum, lifting a step each chord.
  const roots = [146.83, 174.61, 196.0, 164.81];
  const root = roots[chordStep++ % roots.length];
  for (const mult of [1, 1.5, 2]) {
    const t0 = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 720;
    osc.type = 'triangle'; osc.frequency.value = root * mult;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.035, t0 + 0.9);
    g.gain.linearRampToValueAtTime(0.0001, t0 + 3.6);
    osc.connect(filter).connect(g).connect(masterGain);
    osc.start(t0); osc.stop(t0 + 3.7);
  }
}

// --- Layout -------------------------------------------------------------
let W = 1280, H = 720, DPR = 1;
let layout = null;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  layout = computeLayout();
}
function computeLayout() {
  const portrait = H > W * 1.02;
  const hudH = W <= 760 ? 56 : 64;
  const controlsH = W <= 760 ? 80 : 88;
  const s = Math.max(0.66, Math.min(1.45, Math.min(W / 1280, H / 720) * (portrait ? 1.55 : 1)));
  const n = state ? state.level.panels : DEMO.length;
  let card, clothCx, clothTop, panelW, panelH;
  if (portrait) {
    card = { x: W * 0.06, y: hudH + 62, w: W * 0.88, h: 240 * s };
    panelW = Math.min((W * 0.92) / n, 200);
    panelH = Math.min(panelW * 4.6, H * 0.37);
    clothCx = W / 2;
    clothTop = card.y + card.h + 66 * s;
  } else {
    card = { x: 26, y: hudH + 22, w: 258 * s, h: 356 * s };
    const availW = W - card.x - card.w - 60;
    panelW = Math.min(availW / n, 158 * s);
    panelH = Math.min(panelW * 2.55, H - hudH - controlsH - 250 * s);
    clothCx = card.x + card.w + 34 + (availW - panelW * n) / 2 + (panelW * n) / 2;
    clothTop = hudH + 64 * s;
  }
  const clothW = panelW * n;
  const cloth = {
    x: clothCx - clothW / 2, y: clothTop, w: clothW, h: panelH,
    panelW, panelH, n,
  };
  const vatW = 128 * s, vatH = 96 * s;
  const vatGap = 34 * s;
  const vatsY = H - controlsH - vatH - 16 * s;
  const vatsTotalW = vatW * 3 + vatGap * 2;
  const vats = VATS.map((vat, i) => ({
    vat,
    x: clothCx - vatsTotalW / 2 + i * (vatW + vatGap),
    y: vatsY, w: vatW, h: vatH,
  }));
  return { portrait, hudH, controlsH, s, card, cloth, vats, clothCx };
}

// --- Drawing helpers ----------------------------------------------------
const weavePattern = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 8, 8);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.fillRect(0, 0, 8, 2); g.fillRect(0, 4, 8, 2);
  g.fillStyle = 'rgba(0,0,0,0.05)';
  g.fillRect(0, 2, 8, 2); g.fillRect(0, 6, 8, 2);
  g.fillStyle = 'rgba(0,0,0,0.03)';
  g.fillRect(0, 0, 2, 8); g.fillRect(4, 0, 2, 8);
  return ctx.createPattern(c, 'repeat');
})();

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function wrapText(text, x, y, maxW, lineH, maxLines = 4) {
  const words = text.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    if (ctx.measureText(trial).width > maxW && line) {
      ctx.fillText(line, x, y + lines * lineH);
      lines++; line = word;
      if (lines >= maxLines) return y + lines * lineH;
    } else line = trial;
  }
  if (line) { ctx.fillText(line, x, y + lines * lineH); lines++; }
  return y + lines * lineH;
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
  return `rgb(${r},${g},${b})`;
}

// --- Scene --------------------------------------------------------------
function drawDyehouse(t) {
  const { s, portrait, controlsH } = layout;
  // Plaster wall
  const wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#e9d9b4');
  wall.addColorStop(0.55, '#dfc99c');
  wall.addColorStop(1, '#c8ab76');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);
  // Plaster mottling (deterministic blobs)
  ctx.fillStyle = 'rgba(160,125,80,0.06)';
  for (let i = 0; i < 26; i++) {
    const bx = ((i * 379) % 1000) / 1000 * W;
    const by = ((i * 613) % 1000) / 1000 * H * 0.8;
    ctx.beginPath();
    ctx.ellipse(bx, by, 60 + (i % 5) * 26, 34 + (i % 4) * 18, i, 0, Math.PI * 2);
    ctx.fill();
  }
  // Timber beams
  ctx.fillStyle = '#6e4f33';
  ctx.fillRect(0, 0, W, 20 * s);
  for (let i = 0; i < 6; i++) {
    const bx = (W / 5) * i;
    ctx.fillRect(bx - 9 * s, 0, 18 * s, H * 0.16);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 20 * s, W, 5 * s);

  drawWindow(t, s, portrait);
  drawShelves(s, portrait);
  drawHangingCloths(t, s, portrait);

  // Floor planks + woven rug
  const floorY = H - controlsH - 118 * s;
  ctx.fillStyle = '#8a6844';
  ctx.fillRect(0, floorY, W, H - floorY);
  ctx.strokeStyle = 'rgba(60,40,22,0.5)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const y = floorY + i * 16 * s;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  for (let i = 0; i < 14; i++) {
    const x = ((i * 271) % 1000) / 1000 * W;
    ctx.beginPath(); ctx.moveTo(x, floorY); ctx.lineTo(x - 30 * s, H); ctx.stroke();
  }
  const rugW = Math.min(W * 0.62, 860 * s), rugH = 74 * s;
  const rugX = layout.clothCx - rugW / 2, rugY = H - controlsH - rugH - 6;
  const rugCols = ['#a63a2e', '#2e4a7a', '#d9a441', '#6b3550', '#4a7a4e'];
  for (let i = 0; i < rugCols.length; i++) {
    ctx.fillStyle = rugCols[i];
    ctx.fillRect(rugX + i * 7 * s, rugY + i * 5 * s, rugW - i * 14 * s, rugH - i * 10 * s);
  }
  ctx.fillStyle = weavePattern;
  ctx.fillRect(rugX, rugY, rugW, rugH);
}

function drawWindow(t, s, portrait) {
  const wx = portrait ? W * 0.06 : W - 252 * s;
  const wy = portrait ? H * 0.565 : 108 * s;
  const ww = 168 * s, wh = 224 * s;
  // Light shaft
  const shaft = ctx.createLinearGradient(wx, wy, wx - 260 * s, wy + wh + 190 * s);
  shaft.addColorStop(0, 'rgba(255,236,180,0.34)');
  shaft.addColorStop(1, 'rgba(255,236,180,0)');
  ctx.fillStyle = shaft;
  ctx.beginPath();
  ctx.moveTo(wx, wy + wh);
  ctx.lineTo(wx + ww, wy + wh);
  ctx.lineTo(wx + ww - 300 * s, wy + wh + 230 * s);
  ctx.lineTo(wx - 300 * s, wy + wh + 230 * s);
  ctx.closePath(); ctx.fill();
  // Frame + panes (late-afternoon sky, rooftops)
  ctx.fillStyle = '#5d422a';
  roundRect(wx - 8 * s, wy - 8 * s, ww + 16 * s, wh + 16 * s, 6 * s); ctx.fill();
  const sky = ctx.createLinearGradient(0, wy, 0, wy + wh);
  sky.addColorStop(0, '#f4d488'); sky.addColorStop(0.6, '#eec27a'); sky.addColorStop(1, '#d99a5b');
  ctx.fillStyle = sky;
  ctx.fillRect(wx, wy, ww, wh);
  ctx.fillStyle = 'rgba(255,250,220,0.9)';
  ctx.beginPath(); ctx.arc(wx + ww * 0.72, wy + wh * 0.3, 21 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a5a3c';
  ctx.beginPath();
  ctx.moveTo(wx, wy + wh);
  ctx.lineTo(wx, wy + wh * 0.78);
  ctx.lineTo(wx + ww * 0.3, wy + wh * 0.64);
  ctx.lineTo(wx + ww * 0.55, wy + wh * 0.78);
  ctx.lineTo(wx + ww * 0.78, wy + wh * 0.68);
  ctx.lineTo(wx + ww, wy + wh * 0.8);
  ctx.lineTo(wx + ww, wy + wh);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#5d422a'; ctx.lineWidth = 7 * s;
  ctx.beginPath();
  ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh);
  ctx.moveTo(wx, wy + wh / 3); ctx.lineTo(wx + ww, wy + wh / 3);
  ctx.moveTo(wx, wy + 2 * wh / 3); ctx.lineTo(wx + ww, wy + 2 * wh / 3);
  ctx.stroke();
  // Sill with a small potted madder plant
  ctx.fillStyle = '#6e4f33';
  ctx.fillRect(wx - 14 * s, wy + wh + 8 * s, ww + 28 * s, 12 * s);
  const px = wx + ww * 0.24, py = wy + wh + 8 * s;
  ctx.fillStyle = '#9a5f43';
  ctx.beginPath();
  ctx.moveTo(px - 15 * s, py); ctx.lineTo(px + 15 * s, py);
  ctx.lineTo(px + 10 * s, py - 24 * s); ctx.lineTo(px - 10 * s, py - 24 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#4a7a4e'; ctx.lineWidth = 3 * s;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(px, py - 22 * s);
    ctx.quadraticCurveTo(px + i * 9 * s, py - 42 * s,
      px + i * 15 * s + Math.sin(t * 1.4 + i) * 2.5 * s, py - 54 * s + Math.abs(i) * 5 * s);
    ctx.stroke();
  }
  ctx.fillStyle = '#a63a2e';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(px + i * 15 * s + Math.sin(t * 1.4 + i) * 2.5 * s,
      py - 56 * s + Math.abs(i) * 5 * s, 4.4 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawShelves(s, portrait) {
  const jarCols = ['#2e4a7a', '#a63a2e', '#d9a441', '#6b3550', '#4a7a4e', '#c96a2e', '#4a3428'];
  const shelfX = portrait ? W - 258 * s : 30;
  for (let row = 0; row < 2; row++) {
    const sy = portrait
      ? H * 0.66 - row * 118 * s
      : H - layout.controlsH - 150 * s - row * 108 * s;
    if (!portrait && sy < layout.card.y + layout.card.h + 30) continue;
    ctx.fillStyle = '#6e4f33';
    ctx.fillRect(shelfX, sy, 228 * s, 11 * s);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(shelfX, sy + 11 * s, 228 * s, 4 * s);
    for (let i = 0; i < 5; i++) {
      const jx = shelfX + 14 * s + i * 45 * s;
      const jh = (44 + ((i + row * 3) % 3) * 12) * s;
      const jw = 32 * s;
      ctx.fillStyle = 'rgba(240,228,200,0.75)';
      roundRect(jx, sy - jh, jw, jh, 5 * s); ctx.fill();
      ctx.fillStyle = jarCols[(i + row * 5) % jarCols.length];
      roundRect(jx + 3 * s, sy - jh * 0.72, jw - 6 * s, jh * 0.72 - 3 * s, 4 * s); ctx.fill();
      ctx.fillStyle = '#8a6844';
      ctx.fillRect(jx + 4 * s, sy - jh - 7 * s, jw - 8 * s, 8 * s);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(jx + 5 * s, sy - jh + 5 * s, 5 * s, jh - 12 * s);
    }
  }
}

function drawHangingCloths(t, s, portrait) {
  // A line of finished dyed cloths along the top wall, swaying.
  const y = (portrait ? layout.hudH + 6 : 34 * s);
  const patterns = [
    [1, 0, 2, 0, 1], [4, 6, 0, 6, 4], [3, 0, 3, 0, 3],
    [5, 1, 0, 1, 5], [2, 6, 4, 6, 2], [0, 7, 0, 7, 0],
  ];
  ctx.strokeStyle = 'rgba(90,64,40,0.8)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-10, y);
  ctx.quadraticCurveTo(W / 2, y + 26 * s, W + 10, y);
  ctx.stroke();
  const cw = 118 * s, ch = 92 * s;
  const count = Math.max(3, Math.floor(W / (cw + 90 * s)));
  for (let i = 0; i < count; i++) {
    const cx = (W / count) * (i + 0.5);
    if (!portrait && screen !== 'menu' && cx > layout.card.x - 40 && cx < layout.card.x + layout.card.w + 40) continue;
    const sag = 26 * s * (1 - Math.pow((cx - W / 2) / (W / 2), 2));
    const sway = Math.sin(t * 0.9 + i * 1.7) * 0.035;
    ctx.save();
    ctx.translate(cx, y + sag);
    ctx.rotate(sway);
    const pat = patterns[i % patterns.length];
    const pw = cw / pat.length;
    for (let p = 0; p < pat.length; p++) {
      ctx.fillStyle = COLOUR_HEX[pat[p]];
      const wave = Math.sin(t * 2 + i + p * 1.3) * 3 * s;
      ctx.fillRect(-cw / 2 + p * pw, 4 * s, pw - 1, ch + wave);
    }
    ctx.fillStyle = weavePattern;
    ctx.fillRect(-cw / 2, 4 * s, cw, ch);
    ctx.strokeStyle = 'rgba(51,38,26,0.35)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-cw / 2, 4 * s, cw, ch);
    ctx.fillStyle = '#8a6844';
    ctx.fillRect(-cw / 2 + 8 * s, -4 * s, 7 * s, 16 * s);
    ctx.fillRect(cw / 2 - 15 * s, -4 * s, 7 * s, 16 * s);
    ctx.restore();
  }
}

function drawOrderCard(t) {
  const { card, s, portrait } = layout;
  const lv = state.level;
  ctx.save();
  ctx.translate(card.x + card.w / 2, card.y + card.h / 2);
  ctx.rotate(portrait ? 0 : -0.012);
  ctx.translate(-card.w / 2, -card.h / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
  const grad = ctx.createLinearGradient(0, 0, 0, card.h);
  grad.addColorStop(0, '#f8efdb'); grad.addColorStop(1, '#efdfba');
  ctx.fillStyle = grad;
  roundRect(0, 0, card.w, card.h, 8); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#c9b183'; ctx.lineWidth = 2;
  roundRect(0, 0, card.w, card.h, 8); ctx.stroke();
  ctx.strokeStyle = 'rgba(166,58,46,0.16)'; ctx.lineWidth = 1;
  for (let y = 34 * s; y < card.h - 8; y += 27 * s) {
    ctx.beginPath(); ctx.moveTo(10, y); ctx.lineTo(card.w - 10, y); ctx.stroke();
  }
  // Twine pin
  ctx.fillStyle = '#7d4a26';
  ctx.beginPath(); ctx.arc(card.w / 2, 2, 9 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c98a5a';
  ctx.beginPath(); ctx.arc(card.w / 2 - 3 * s, -1, 4 * s, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#5d4630';
  ctx.textAlign = 'center';
  ctx.font = `italic ${15 * s}px Georgia, serif`;
  ctx.fillText(`order ${lv.id} · par ${lv.par} · budget ${lv.budget}`, card.w / 2, 30 * s);
  ctx.fillStyle = '#33261a';
  ctx.font = `bold ${portrait ? 26 * s : 25 * s}px Georgia, serif`;
  ctx.fillText(lv.name, card.w / 2, 60 * s);
  ctx.fillStyle = '#5d4630';
  ctx.font = `italic ${14.5 * s}px Georgia, serif`;
  wrapText(lv.customer, card.w / 2, 84 * s, card.w - 36 * s, 19 * s, 2);

  // Target pattern strip
  const stripY = portrait ? 104 * s : 128 * s;
  const stripH = portrait ? 44 * s : 64 * s;
  const stripW = card.w - 40 * s;
  const pw = stripW / lv.panels;
  for (let i = 0; i < lv.panels; i++) {
    const x = 20 * s + i * pw;
    ctx.fillStyle = COLOUR_HEX[lv.target[i]];
    ctx.fillRect(x + 1, stripY, pw - 2, stripH);
    ctx.fillStyle = weavePattern;
    ctx.fillRect(x + 1, stripY, pw - 2, stripH);
    ctx.strokeStyle = 'rgba(51,38,26,0.5)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 1, stripY, pw - 2, stripH);
    ctx.fillStyle = lv.target[i] === 0 ? '#5d4630' : 'rgba(253,243,221,0.95)';
    ctx.font = `bold ${17 * s}px Georgia, serif`;
    ctx.fillText(COLOUR_GLYPH[lv.target[i]], x + pw / 2, stripY + stripH / 2 + 6 * s);
    // Matched dot: shows where the cloth IS, never what to do next.
    if (state.colours[i] === lv.target[i] && state.turns > 0) {
      ctx.fillStyle = '#4a7a4e';
      ctx.beginPath();
      ctx.arc(x + pw / 2, stripY + stripH + 11 * s, 4.5 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#5d4630';
  ctx.font = `italic ${13.5 * s}px Georgia, serif`;
  ctx.fillText('the pattern as ordered', card.w / 2, stripY + stripH + 30 * s);

  if (!portrait) {
    ctx.fillStyle = '#33261a';
    ctx.font = `italic ${15.5 * s}px Georgia, serif`;
    wrapText(lv.hint, card.w / 2, stripY + stripH + 62 * s, card.w - 40 * s, 21 * s, 3);
  }
  // Sealed depth-system chips (M4 opens these pages): the seed
  // figures for this order — stock dips (indigo·madder·saffron),
  // panels a mordant bath would fix, market-day deadline turn.
  const seed = lv.seed;
  const chips = seed ? [
    `? stock ${seed.stock.indigo}·${seed.stock.madder}·${seed.stock.saffron}`,
    `? fix ×${seed.fix}`,
    `? market ≤${seed.market}`,
  ] : ['? dye stock', '? mordant', '? market day'];
  const chipY = card.h - 40 * s;
  const chipW = (card.w - 48 * s) / 3;
  ctx.font = `${11.5 * s}px Georgia, serif`;
  chips.forEach((label, i) => {
    const x = 16 * s + i * (chipW + 8 * s);
    ctx.fillStyle = 'rgba(110,79,51,0.16)';
    roundRect(x, chipY, chipW, 26 * s, 6 * s); ctx.fill();
    ctx.strokeStyle = 'rgba(110,79,51,0.55)';
    ctx.setLineDash([4, 3]);
    roundRect(x, chipY, chipW, 26 * s, 6 * s); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#5d4630';
    ctx.fillText(label, x + chipW / 2, chipY + 17.5 * s);
  });
  ctx.restore();
}

function drawCloth(t) {
  const { cloth, s } = layout;
  const inGame = screen !== 'menu' && state;
  const colours = inGame ? state.colours : DEMO;
  const wax = inGame ? state.wax : DEMO.map(() => false);
  const n = inGame ? state.level.panels : DEMO.length;
  const panelW = cloth.w / n;
  const swayAmp = flourish > 0 ? 0.03 + flourish * 0.05 : 0.008;
  const sway = Math.sin(t * 1.1) * swayAmp;
  const flinchX = flinch > 0 ? Math.sin(t * 55) * 6 * s * flinch : 0;

  ctx.save();
  ctx.translate(cloth.x + cloth.w / 2 + flinchX, cloth.y);
  ctx.rotate(sway);
  ctx.translate(-cloth.w / 2, 0);

  // Rope line
  ctx.strokeStyle = 'rgba(90,64,40,0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-70 * s, -16 * s);
  ctx.quadraticCurveTo(cloth.w / 2, 6 * s, cloth.w + 70 * s, -16 * s);
  ctx.stroke();

  for (let i = 0; i < n; i++) {
    const x = i * panelW;
    const wave = Math.sin(t * 1.8 + i * 1.15) * 4 * s *
      (flourish > 0 ? 1 + flourish * 2.2 : 1);
    const h = cloth.h + wave;
    // Panel body with a gently waving hem
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + panelW, 0);
    ctx.lineTo(x + panelW, h - 6 * s);
    ctx.quadraticCurveTo(x + panelW / 2, h + 7 * s, x, h - 6 * s);
    ctx.closePath();
    const grad = ctx.createLinearGradient(x, 0, x + panelW, 0);
    grad.addColorStop(0, shade(COLOUR_HEX[colours[i]], -9));
    grad.addColorStop(0.5, COLOUR_HEX[colours[i]]);
    grad.addColorStop(1, shade(COLOUR_HEX[colours[i]], -13));
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = weavePattern;
    ctx.fillRect(x, 0, panelW, h + 8 * s);
    // Fold shading
    const fold = ctx.createLinearGradient(x, 0, x + panelW, 0);
    fold.addColorStop(0, 'rgba(0,0,0,0.13)');
    fold.addColorStop(0.28, 'rgba(255,255,255,0.10)');
    fold.addColorStop(0.62, 'rgba(0,0,0,0.05)');
    fold.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = fold;
    ctx.fillRect(x, 0, panelW, h + 8 * s);
    // Colour bloom after a dip
    const b = bloom.get(i) || 0;
    if (b > 0 && settings.flash) {
      ctx.fillStyle = `rgba(255,248,225,${(b * 0.55).toFixed(3)})`;
      ctx.fillRect(x, 0, panelW, h + 8 * s);
    }
    // Wax: amber sheen + hatch + drips
    if (wax[i]) {
      ctx.fillStyle = 'rgba(232,196,106,0.42)';
      ctx.fillRect(x, 0, panelW, h + 8 * s);
      ctx.strokeStyle = 'rgba(160,110,40,0.55)';
      ctx.lineWidth = 2.2 * s;
      for (let d = -h; d < panelW + h; d += 15 * s) {
        ctx.beginPath();
        ctx.moveTo(x + d, h);
        ctx.lineTo(x + d + h * 0.55, 0);
        ctx.stroke();
      }
      const sheen = ctx.createLinearGradient(x, 0, x + panelW, h);
      sheen.addColorStop(0, 'rgba(255,255,240,0.34)');
      sheen.addColorStop(0.45, 'rgba(255,255,240,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(x, 0, panelW, h + 8 * s);
      ctx.fillStyle = 'rgba(217,164,65,0.8)';
      for (let dI = 0; dI < 3; dI++) {
        const dx = x + panelW * (0.24 + dI * 0.27);
        const dl = (26 + ((i * 7 + dI * 13) % 30)) * s;
        ctx.beginPath();
        ctx.ellipse(dx, dl, 4.5 * s, dl * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(dx, dl * 1.55, 5.5 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    // Seam stitching
    ctx.strokeStyle = 'rgba(51,38,26,0.4)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h - 4 * s); ctx.stroke();
    ctx.strokeStyle = 'rgba(253,243,221,0.55)';
    ctx.setLineDash([5 * s, 5 * s]);
    ctx.beginPath(); ctx.moveTo(x + 7 * s, 6 * s); ctx.lineTo(x + 7 * s, h - 12 * s); ctx.stroke();
    ctx.setLineDash([]);
    // Hover outline + key numeral on the pin
    if (inGame && screen === 'playing' && hoverPanel === i) {
      ctx.strokeStyle = '#fdf3dd';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(x + 2, 2, panelW - 4, h - 6 * s);
      ctx.strokeStyle = 'rgba(166,58,46,0.85)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x + 5, 5, panelW - 10, h - 12 * s);
    }
    // Clothespin
    const pinX = x + panelW / 2;
    ctx.fillStyle = '#c9a06a';
    roundRect(pinX - 7 * s, -20 * s, 14 * s, 34 * s, 4 * s); ctx.fill();
    ctx.strokeStyle = 'rgba(90,64,40,0.7)'; ctx.lineWidth = 1.4;
    roundRect(pinX - 7 * s, -20 * s, 14 * s, 34 * s, 4 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pinX, -18 * s); ctx.lineTo(pinX, 12 * s); ctx.stroke();
    if (inGame) {
      ctx.fillStyle = '#4e3722';
      ctx.font = `bold ${14 * s}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), pinX, -26 * s);
      // Glyph at the hem (colour never reads alone)
      ctx.fillStyle = colours[i] === 0 ? 'rgba(93,70,48,0.85)' : 'rgba(253,243,221,0.92)';
      ctx.font = `bold ${17 * s}px Georgia, serif`;
      ctx.fillText(COLOUR_GLYPH[colours[i]], pinX, h - 16 * s);
    }
  }
  ctx.restore();
}

function drawVats(t) {
  const { vats, s } = layout;
  for (const v of vats) {
    const hover = hoverVat === v.vat && screen === 'playing';
    const lift = hover ? -5 * s : 0;
    ctx.save();
    ctx.translate(0, lift);
    // Steam wisps
    ctx.strokeStyle = 'rgba(253,243,221,0.5)';
    ctx.lineWidth = 3 * s;
    for (let i = 0; i < 3; i++) {
      const sx = v.x + v.w * (0.3 + i * 0.2);
      const phase = t * 1.6 + i * 2.1 + v.x;
      ctx.beginPath();
      ctx.moveTo(sx, v.y + 6 * s);
      ctx.quadraticCurveTo(sx + Math.sin(phase) * 9 * s, v.y - 20 * s,
        sx + Math.sin(phase + 1.2) * 13 * s, v.y - 42 * s);
      ctx.stroke();
    }
    // Clay pot body
    const pot = ctx.createLinearGradient(v.x, v.y, v.x + v.w, v.y);
    pot.addColorStop(0, '#7d4a32');
    pot.addColorStop(0.5, '#a9714e');
    pot.addColorStop(1, '#6e3f28');
    ctx.fillStyle = pot;
    ctx.beginPath();
    ctx.moveTo(v.x + 6 * s, v.y + 14 * s);
    ctx.quadraticCurveTo(v.x - 4 * s, v.y + v.h * 0.62, v.x + v.w * 0.2, v.y + v.h);
    ctx.lineTo(v.x + v.w * 0.8, v.y + v.h);
    ctx.quadraticCurveTo(v.x + v.w + 4 * s, v.y + v.h * 0.62, v.x + v.w - 6 * s, v.y + 14 * s);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(60,36,20,0.65)'; ctx.lineWidth = 2;
    ctx.stroke();
    // Incised band
    ctx.strokeStyle = 'rgba(60,36,20,0.45)';
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(v.x + 10 * s, v.y + v.h * 0.55);
    ctx.quadraticCurveTo(v.x + v.w / 2, v.y + v.h * 0.66, v.x + v.w - 10 * s, v.y + v.h * 0.55);
    ctx.stroke();
    // Rim + dye surface with ripples
    ctx.fillStyle = '#8a5a3c';
    ctx.beginPath();
    ctx.ellipse(v.x + v.w / 2, v.y + 14 * s, v.w / 2 - 2 * s, 15 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    const dyeHex = COLOUR_HEX[{ indigo: 1, madder: 2, saffron: 4 }[v.vat]];
    const dye = ctx.createRadialGradient(
      v.x + v.w / 2, v.y + 12 * s, 4,
      v.x + v.w / 2, v.y + 14 * s, v.w / 2);
    dye.addColorStop(0, shade(dyeHex, 42));
    dye.addColorStop(1, shade(dyeHex, -26));
    ctx.fillStyle = dye;
    ctx.beginPath();
    ctx.ellipse(v.x + v.w / 2, v.y + 14 * s, v.w / 2 - 11 * s, 11.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(253,243,221,0.4)';
    ctx.lineWidth = 1.8;
    for (let r = 0; r < 2; r++) {
      const rr = ((t * 0.35 + r * 0.5 + v.x * 0.001) % 1);
      ctx.globalAlpha = 0.5 * (1 - rr);
      ctx.beginPath();
      ctx.ellipse(v.x + v.w / 2, v.y + 14 * s,
        (v.w / 2 - 14 * s) * rr + 6 * s, 10 * s * rr + 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Label
    ctx.fillStyle = '#fdf3dd';
    ctx.font = `bold ${19 * s}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
    ctx.fillText(VAT_LABEL[v.vat], v.x + v.w / 2, v.y + v.h * 0.82);
    ctx.shadowColor = 'transparent';
    ctx.font = `${13 * s}px Georgia, serif`;
    ctx.fillStyle = 'rgba(253,243,221,0.85)';
    ctx.fillText(`dip · ${VAT_KEY[v.vat]}`, v.x + v.w / 2, v.y + v.h * 0.82 + 19 * s);
    ctx.restore();
  }
}

function drawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.vy += p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.fillStyle = p.colour;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt; f.y -= 42 * dt;
    if (f.life <= 0) { floaters.splice(i, 1); continue; }
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life));
    ctx.fillStyle = f.colour;
    ctx.font = `bold ${f.size}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 5;
    ctx.fillText(f.text, f.x, f.y);
    ctx.shadowColor = 'transparent';
  }
  ctx.globalAlpha = 1;
}

function burst(x, y, colour, count, speed, size = 4, grav = 520) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.35,
      life: 0.55 + Math.random() * 0.6, maxLife: 1.1,
      colour, size: size * (0.6 + Math.random() * 0.9), grav,
    });
  }
}

// --- Main loop ----------------------------------------------------------
let lastT = performance.now();
let fpsCount = 0, fpsAt = performance.now(), fps = 0;
function frame(nowMs) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (nowMs - lastT) / 1000);
  lastT = nowMs;
  const t = nowMs / 1000;
  fpsCount++;
  if (nowMs - fpsAt > 1000) { fps = fpsCount; fpsCount = 0; fpsAt = nowMs; }
  musicTick(t);
  if (flinch > 0) flinch = Math.max(0, flinch - dt * 2.4);
  if (flourish > 0) flourish = Math.max(0, flourish - dt * 0.45);
  trauma = Math.max(0, trauma - dt * 2.2);
  for (const [k, v] of bloom) {
    const nv = v - dt * 1.7;
    if (nv <= 0) bloom.delete(k); else bloom.set(k, nv);
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (trauma > 0 && settings.shake > 0) {
    const mag = trauma * trauma * 14 * (settings.shake / 100);
    ctx.translate((Math.random() * 2 - 1) * mag, (Math.random() * 2 - 1) * mag);
  }
  drawDyehouse(t);
  if (screen !== 'menu' && state) drawOrderCard(t);
  drawCloth(t);
  if (screen !== 'menu') drawVats(t);
  else drawVats(t);
  drawParticles(dt);
  // Warm vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(43,32,24,0)');
  vg.addColorStop(1, 'rgba(43,32,24,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(-20, -20, W + 40, H + 40);
}

// --- UI flow ------------------------------------------------------------
const SCREENS = ['menu', 'orders', 'howto', 'settings', 'pause', 'complete', 'gameover'];
function showScreen(name) {
  screen = name;
  for (const id of SCREENS) $(id).classList.toggle('hidden', id !== name);
  const inGame = ['playing', 'pause', 'complete', 'gameover'].includes(name);
  $('hud').classList.toggle('hidden', !inGame);
  $('controls').classList.toggle('hidden', name !== 'playing');
  if (name === 'menu') updateMenuBest();
  if (name === 'orders') buildOrderGrid();
  layout = computeLayout();
}
function updateMenuBest() {
  const done = LEVELS.filter((lv) => save.best[lv.id]).length;
  $('menu-best').textContent = done
    ? `${done} of ${LEVELS.length} orders delivered · ${effectiveUnlocked()} open in the book`
    : 'Twelve commissions wait in the order book.';
  $('btn-play').textContent = done ? 'Back to the vats' : 'Take up the wax pot';
}
function buildOrderGrid() {
  const grid = $('order-grid');
  grid.innerHTML = '';
  LEVELS.forEach((lv, idx) => {
    const locked = idx >= effectiveUnlocked();
    const best = save.best[lv.id];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'order-card';
    btn.disabled = locked;
    const strip = lv.target.map((c) =>
      `<span class="oc-panel${c === 0 ? ' cream' : ''}" style="background:${COLOUR_HEX[c]}">${COLOUR_GLYPH[c]}</span>`).join('');
    btn.innerHTML =
      `<span class="oc-name">Order ${lv.id} — ${lv.name}</span>` +
      `<span class="oc-customer">${locked ? 'Sealed until the order before is delivered.' : lv.customer}</span>` +
      `<span class="oc-strip">${strip}</span>` +
      `<span class="oc-meta">${lv.panels} panels · par ${lv.par} · budget ${lv.budget}` +
      (best ? ` · <span class="oc-best">best ${best.score} · rank ${best.rank}</span>` : '') +
      `</span>` +
      (lv.seed ? `<span class="oc-seed">sealed: stock ${lv.seed.stock.indigo}·${lv.seed.stock.madder}·${lv.seed.stock.saffron} · fix ×${lv.seed.fix} · market ≤${lv.seed.market}</span>` : '');
    btn.addEventListener('click', () => { ensureAudio(); sfx.click(); startLevel(idx); });
    grid.appendChild(btn);
  });
}

let toastTimer = 0;
function toast(message, kind = '') {
  const el = $('hud-toast');
  el.textContent = message;
  el.className = kind;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4200);
}

function updateHud() {
  if (!state) return;
  const lv = state.level;
  const left = Math.max(0, lv.budget - state.turns);
  $('hud-order').textContent = `Order ${lv.id} — ${lv.name}`;
  $('hud-match').textContent = `Matched ${matchingPanels(state)}/${lv.panels}`;
  const turnsEl = $('hud-turns');
  turnsEl.textContent = `Turns left ${left}`;
  turnsEl.classList.toggle('low', left <= 2 && state.status === 'playing');
  $('hud-turns-fill').style.width = `${(left / lv.budget) * 100}%`;
  $('hud-score').textContent = `Score ${scoreFor(state)}`;
}

function startLevel(idx) {
  levelIndex = Math.max(0, Math.min(LEVELS.length - 1, idx));
  state = createGame(LEVELS[levelIndex]);
  hoverPanel = -1; hoverVat = null;
  bloom.clear();
  flourish = 0; flinch = 0;
  clearTimeout(endTimer);
  feedback.start++;
  showScreen('playing');
  updateHud();
  toast(state.level.hint);
}

function panelCenter(i) {
  const { cloth } = layout;
  const pw = cloth.w / state.level.panels;
  return { x: cloth.x + pw * (i + 0.5), y: cloth.y + cloth.h * 0.55 };
}

function act(action) {
  if (!state || screen !== 'playing') return { ok: false, reason: 'not-playing' };
  ensureAudio();
  const before = state;
  const res = applyAction(state, action);
  if (!res.ok) {
    feedback.denied++;
    flinch = 1;
    trauma = Math.max(trauma, 0.18);
    sfx.denied();
    toast(res.message, 'denial');
    return res;
  }
  state = res.state;
  for (const ev of res.events) {
    if (ev.type === 'wax-on' || ev.type === 'wax-off') {
      feedback.wax++;
      const c = panelCenter(ev.panel);
      if (ev.type === 'wax-on') {
        sfx.waxOn();
        burst(c.x, c.y - layout.cloth.h * 0.3, '#e8c46a', 10, 90, 3.4, 380);
        toast(`Panel ${ev.panel + 1} waxed — it will resist the next dip.`);
      } else {
        sfx.waxOff();
        burst(c.x, c.y, '#e8c46a', 8, 110, 3, 420);
        toast(`Wax scraped from panel ${ev.panel + 1}.`);
      }
    } else if (ev.type === 'dip') {
      feedback.dip++;
      sfx.dip();
      trauma = Math.max(trauma, 0.22);
      const vat = layout.vats.find((v) => v.vat === ev.vat);
      const dyeHex = COLOUR_HEX[{ indigo: 1, madder: 2, saffron: 4 }[ev.vat]];
      if (vat) burst(vat.x + vat.w / 2, vat.y + 12, dyeHex, 34, 240, 4.4, 640);
      for (const i of ev.dyed) {
        bloom.set(i, 1);
        const c = panelCenter(i);
        burst(c.x, layout.cloth.y + layout.cloth.h * 0.92, dyeHex, 7, 80, 3.6, 560);
      }
      const over = state.colours
        .map((c, i) => ((c & ~state.level.target[i]) !== 0 ? i : -1))
        .filter((i) => i >= 0);
      if (state.status === 'playing' && over.length) {
        toast(`Panel ${over[0] + 1} now holds a colour the order never asked for — R for a fresh cloth.`, 'denial');
      } else if (state.status === 'playing') {
        toast(`Dipped in ${VAT_LABEL[ev.vat]} — ${matchingPanels(state)} of ${state.level.panels} panels match.`);
      }
    } else if (ev.type === 'strip') {
      feedback.strip++;
      sfx.strip();
      for (const i of ev.panels) {
        const c = panelCenter(i);
        burst(c.x, c.y, '#e8c46a', 6, 130, 3, 460);
      }
      toast('All wax stripped — the whole cloth will take the next dip.');
    } else if (ev.type === 'won') {
      feedback.won++;
      flourish = 1;
      sfx.won();
      const { cloth } = layout;
      for (let i = 0; i < 70; i++) {
        const c = COLOUR_HEX[state.level.target[i % state.level.panels]];
        burst(cloth.x + Math.random() * cloth.w, cloth.y + cloth.h * 0.4, c, 1, 260, 4.2, 500);
      }
      floaters.push({
        text: `+${scoreFor(state)}`, x: layout.clothCx,
        y: cloth.y + cloth.h * 0.34, life: 1.6, colour: '#fdf3dd', size: 34 * layout.s,
      });
      toast('Every panel matches the order card. Beautifully dyed.', 'good');
      finishOrder(true);
    } else if (ev.type === 'lost') {
      feedback.lost++;
      sfx.lost();
      trauma = Math.max(trauma, 0.3);
      toast('Out of turns — the customer takes their custom elsewhere.', 'denial');
      finishOrder(false);
    }
  }
  updateHud();
  return res;
}

function finishOrder(won) {
  if (won) {
    const lv = state.level;
    const score = scoreFor(state);
    const rank = rankFor(lv, state.turns);
    const prev = save.best[lv.id];
    if (!prev || score > prev.score) save.best[lv.id] = { score, rank, turns: state.turns };
    if (levelIndex + 1 < LEVELS.length) {
      save.unlocked = Math.max(save.unlocked, levelIndex + 2);
    }
    persist();
  }
  clearTimeout(endTimer);
  endTimer = setTimeout(() => {
    if (!state) return;
    if (won) {
      const lv = state.level;
      $('complete-title').textContent = `${lv.name} — delivered`;
      $('complete-rank').textContent = `RANK ${rankFor(lv, state.turns)}`;
      $('complete-score').textContent = `Score ${scoreFor(state)}`;
      $('complete-detail').textContent =
        `Dyed in ${state.turns} turns (par ${lv.par}, budget ${lv.budget}) · ` +
        `${state.dips.indigo} indigo, ${state.dips.madder} madder, ${state.dips.saffron} saffron dips.`;
      $('btn-next').textContent = levelIndex + 1 < LEVELS.length ? 'Next order' : 'Back to the order book';
      showScreen('complete');
    } else {
      $('gameover-title').textContent = 'Out of turns';
      $('gameover-detail').textContent =
        `${matchingPanels(state)} of ${state.level.panels} panels matched the card. ` +
        'Wax is cheap and cloth is plentiful — plan the dip order, then go.';
      showScreen('gameover');
    }
  }, 1150);
}

function restart() {
  if (!state) return;
  feedback.restart++;
  ensureAudio();
  sfx.click();
  startLevel(levelIndex);
}

// --- Input --------------------------------------------------------------
function canvasPos(ev) {
  const rect = canvas.getBoundingClientRect();
  return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
}
function panelAt(x, y) {
  if (!state) return -1;
  const { cloth } = layout;
  if (x < cloth.x || x > cloth.x + cloth.w) return -1;
  if (y < cloth.y - 24 || y > cloth.y + cloth.h + 14) return -1;
  return Math.min(state.level.panels - 1,
    Math.floor((x - cloth.x) / (cloth.w / state.level.panels)));
}
function vatAt(x, y) {
  for (const v of layout.vats) {
    if (x >= v.x - 8 && x <= v.x + v.w + 8 && y >= v.y - 30 && y <= v.y + v.h + 8) return v.vat;
  }
  return null;
}
canvas.addEventListener('pointermove', (ev) => {
  if (screen !== 'playing') return;
  const { x, y } = canvasPos(ev);
  hoverPanel = panelAt(x, y);
  hoverVat = vatAt(x, y);
  canvas.style.cursor = (hoverPanel >= 0 || hoverVat) ? 'pointer' : 'default';
});
canvas.addEventListener('pointerdown', (ev) => {
  ensureAudio();
  if (screen !== 'playing') return;
  const { x, y } = canvasPos(ev);
  const vat = vatAt(x, y);
  if (vat) { act({ type: 'dip', vat }); return; }
  const panel = panelAt(x, y);
  if (panel >= 0) act({ type: 'wax', panel });
});

window.addEventListener('keydown', (ev) => {
  const key = ev.key.toLowerCase();
  if (key === 'm') { toggleMute(); return; }
  if (screen === 'playing') {
    if (/^[1-9]$/.test(key)) {
      const panel = Number(key) - 1;
      if (state && panel < state.level.panels) act({ type: 'wax', panel });
      else if (state) act({ type: 'wax', panel }); // named denial for unknown panel
    } else if (key === 'q') act({ type: 'dip', vat: 'indigo' });
    else if (key === 'w') act({ type: 'dip', vat: 'madder' });
    else if (key === 'e') act({ type: 'dip', vat: 'saffron' });
    else if (key === ' ') { ev.preventDefault(); act({ type: 'strip' }); }
    else if (key === 'r') restart();
    else if (key === 'p' || key === 'escape') showScreen('pause');
  } else if (screen === 'pause' && (key === 'p' || key === 'escape')) {
    showScreen('playing');
  } else if ((screen === 'complete' || screen === 'gameover') && key === 'r') {
    restart();
  }
});

function toggleMute() {
  ensureAudio();
  muted = !muted;
  if (masterGain) masterGain.gain.value = muted ? 0 : settings.volume / 100 * 0.9;
  $('btn-mute').textContent = muted ? 'Sound off' : 'Sound on';
}

// --- Buttons / settings -------------------------------------------------
function wire(id, fn) {
  $(id).addEventListener('click', () => { ensureAudio(); fn(); });
}
wire('btn-play', () => {
  sfx.click();
  // Continue at the first undelivered unlocked order.
  let idx = LEVELS.findIndex((lv, i) => i < effectiveUnlocked() && !save.best[lv.id]);
  if (idx < 0) idx = Math.min(effectiveUnlocked() - 1, LEVELS.length - 1);
  startLevel(Math.max(0, idx));
});
wire('btn-orders', () => { sfx.click(); showScreen('orders'); });
wire('btn-orders-back', () => { sfx.click(); showScreen('menu'); });
wire('btn-howto', () => { sfx.click(); showScreen('howto'); });
wire('btn-howto-back', () => { sfx.click(); showScreen('menu'); });
wire('btn-settings', () => { sfx.click(); syncSettingsUi(); showScreen('settings'); });
wire('btn-settings-back', () => { sfx.click(); showScreen(state && screen !== 'menu' ? 'menu' : 'menu'); });
wire('btn-pause', () => { sfx.click(); showScreen('pause'); });
wire('btn-resume', () => { sfx.click(); showScreen('playing'); });
wire('btn-pause-restart', () => restart());
wire('btn-quit', () => { sfx.click(); state = null; showScreen('menu'); });
wire('btn-restart', () => restart());
wire('btn-mute', () => toggleMute());
wire('btn-strip', () => act({ type: 'strip' }));
for (const vat of VATS) wire(`btn-vat-${vat}`, () => act({ type: 'dip', vat }));
wire('btn-next', () => {
  sfx.click();
  if (levelIndex + 1 < LEVELS.length) startLevel(levelIndex + 1);
  else showScreen('orders');
});
wire('btn-complete-menu', () => { sfx.click(); state = null; showScreen('menu'); });
wire('btn-retry', () => restart());
wire('btn-gameover-menu', () => { sfx.click(); state = null; showScreen('menu'); });

function applySettings() {
  document.body.classList.toggle('large-text', settings.textlarge);
  document.body.classList.toggle('contrast', settings.contrast);
  if (masterGain && !muted) masterGain.gain.value = settings.volume / 100 * 0.9;
  $('perf-readout').textContent = `Rendering at about ${fps || '—'} fps on this screen.`;
  persist();
}
function syncSettingsUi() {
  $('set-volume').value = settings.volume;
  $('set-shake').value = settings.shake;
  $('set-music').checked = settings.music;
  $('set-sfx').checked = settings.sfx;
  $('set-flash').checked = settings.flash;
  $('set-textlarge').checked = settings.textlarge;
  $('set-contrast').checked = settings.contrast;
  applySettings();
}
$('set-volume').addEventListener('input', (e) => { settings.volume = Number(e.target.value); applySettings(); });
$('set-shake').addEventListener('input', (e) => { settings.shake = Number(e.target.value); applySettings(); });
for (const [id, key] of [
  ['set-music', 'music'], ['set-sfx', 'sfx'], ['set-flash', 'flash'],
  ['set-textlarge', 'textlarge'], ['set-contrast', 'contrast'],
]) {
  $(id).addEventListener('change', (e) => { settings[key] = e.target.checked; applySettings(); });
}

// --- Boot + test hooks --------------------------------------------------
window.addEventListener('resize', resize);
resize();
applySettings();
const deepLevel = Number(params.get('level'));
if (Number.isInteger(deepLevel) && deepLevel >= 1 && deepLevel <= LEVELS.length) {
  startLevel(deepLevel - 1);
} else {
  showScreen('menu');
}
requestAnimationFrame(frame);

window.__madder = {
  version: VERSION,
  info() {
    return {
      version: VERSION,
      screen,
      level: state ? state.level.id : null,
      levelIndex,
      turns: state ? state.turns : null,
      budget: state ? state.level.budget : null,
      par: state ? state.level.par : null,
      status: state ? state.status : null,
      colours: state ? state.colours.slice() : null,
      wax: state ? state.wax.slice() : null,
      target: state ? state.level.target.slice() : null,
      matched: state ? matchingPanels(state) : null,
      score: state ? scoreFor(state) : null,
      dips: state ? { ...state.dips } : null,
      unlocked: effectiveUnlocked(),
      best: JSON.parse(JSON.stringify(save.best)),
      feedback: { ...feedback },
      settings: { ...settings },
      fps,
    };
  },
  act(action) { return act(action); },
  wax(panel) { return act({ type: 'wax', panel }); },
  dip(vat) { return act({ type: 'dip', vat }); },
  strip() { return act({ type: 'strip' }); },
  startLevel(id) { startLevel(id - 1); },
  restart() { restart(); },
  showScreen(name) { showScreen(name); },
  layout() { return JSON.parse(JSON.stringify(layout)); },
};
