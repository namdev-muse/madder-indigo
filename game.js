// Madder & Indigo v0.5.0 — a dyehouse pattern puzzle (Canvas 2D).
// Wax the panels that must resist, dip the cloth in indigo / madder /
// saffron vats, strip the wax, and match the order card exactly
// before the turns run out. Sim lives in physics.js (pure, solver-
// certified pars); this file is rendering, input, audio and juice.
import {
  VERSION, LEVELS, VATS, VAT_LABEL, VAT_KEY, COLOUR_NAME, COLOUR_HEX,
  COLOUR_GLYPH, createGame, applyAction, matchingPanels, matchedAndFast,
  scoreFor, rankFor,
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
let hoverTub = false;
let endTimer = 0;
const feedback = { wax: 0, dip: 0, strip: 0, denied: 0, won: 0, lost: 0, restart: 0, start: 0, overdyed: 0, match: 0, unmatch: 0, mordant: 0, washed: 0 };
// M3 feel state: dusk deepens as turns burn, the cloth carries sway
// energy from every tug/dip/strip, vats steam harder right after a
// dip (and wobble when a dip is denied), splash rings expand on dips.
let dusk = 0; // smoothed 0..1 light-deepening
let swayEnergy = 0;
let dipBob = 0;
const steamBoost = { indigo: 0, madder: 0, saffron: 0 };
const vatWobble = { indigo: 0, madder: 0, saffron: 0 };
const rings = [];
const musicState = { lift: 0, voices: 3, chords: 0, matchedRatio: 0 };
const matchedRatio = () => (state ? matchingPanels(state) / state.level.panels : 0);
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
  dip(vat) {
    // Each vat has its own voice: indigo deep, madder warm, saffron bright.
    const base = { indigo: 148, madder: 196, saffron: 247 }[vat] || 190;
    tone(base, 0.42, { type: 'sine', gain: 0.3, slideTo: base * 0.34 });
    tone(base / 2, 0.5, { type: 'sine', gain: 0.22, slideTo: base / 4, delay: 0.05 });
    noiseBurst(0.3, { gain: 0.1, freq: 620, q: 0.5 });
    noiseBurst(0.16, { gain: 0.07, freq: 1500, delay: 0.14 });
    tone(base * 3, 0.18, { type: 'triangle', gain: 0.05, delay: 0.1 });
  },
  strip() {
    noiseBurst(0.34, { gain: 0.16, freq: 2600, q: 0.4 });
    [440, 554, 659].forEach((f, i) => tone(f, 0.16, { type: 'triangle', gain: 0.07, delay: 0.06 + i * 0.07 }));
  },
  denied(reason) {
    // Denials sound like their reason: a dry/all-waxed vat thuds low
    // twice, no-wax ticks high, an unknown panel/vat knocks hollow.
    const pitch = {
      'all-waxed': 104, 'vat-dry': 92, 'already-dyed': 156, 'no-wax': 208,
      'nothing-to-fix': 175,
      'unknown-panel': 98, 'unknown-vat': 98, 'order-over': 124,
    }[reason] || 138;
    tone(pitch, 0.2, { type: 'square', gain: 0.07, slideTo: pitch * 0.76 });
    if (reason === 'all-waxed' || reason === 'vat-dry') {
      tone(pitch * 0.9, 0.22, { type: 'square', gain: 0.06, slideTo: pitch * 0.68, delay: 0.14 });
    }
  },
  overdyed() {
    // A sour dyad: pigment went where the order never asked.
    tone(233.1, 0.4, { type: 'triangle', gain: 0.13, slideTo: 220 });
    tone(246.9, 0.4, { type: 'triangle', gain: 0.13, slideTo: 207.7, delay: 0.03 });
    noiseBurst(0.18, { gain: 0.05, freq: 900, q: 0.6 });
  },
  match(n) {
    // Pentatonic chime climbing with the matched count.
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7];
    tone(scale[Math.min(scale.length - 1, Math.max(0, n - 1))], 0.34,
      { type: 'triangle', gain: 0.12 });
  },
  mordant() {
    // Alum bath: a milky rinse arpeggio, settling low.
    noiseBurst(0.4, { gain: 0.07, freq: 900, q: 0.4 });
    [659.25, 587.33, 493.88].forEach((f, i) =>
      tone(f, 0.34, { type: 'sine', gain: 0.11, delay: i * 0.09 }));
  },
  washed() {
    // Pigment rinsing pale: a falling watery gliss.
    tone(880, 0.34, { type: 'sine', gain: 0.09, slideTo: 440 });
    noiseBurst(0.26, { gain: 0.06, freq: 2000, q: 0.5 });
  },
  restart() {
    noiseBurst(0.28, { gain: 0.1, freq: 1800, q: 0.35 });
    tone(392, 0.22, { type: 'triangle', gain: 0.09, slideTo: 587, delay: 0.05 });
  },
  won() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.55, { type: 'triangle', gain: 0.18, delay: i * 0.13 })); },
  lost() { [392, 329.63, 261.63].forEach((f, i) => tone(f, 0.5, { type: 'triangle', gain: 0.15, delay: i * 0.17 })); },
  click() { tone(660, 0.06, { type: 'triangle', gain: 0.08 }); },
};
function musicTick(now) {
  // The pad lifts as the cloth comes to match the card: up to a major
  // third of transpose, extra harmony voices at 1/3 and 2/3 matched,
  // a brighter filter and plucked notes joining in. Menu idles at a
  // gentle third of the lift so the room still hums.
  const ratio = state && screen !== 'menu' ? matchedRatio() : 0.34;
  musicState.matchedRatio = +ratio.toFixed(3);
  musicState.lift = +(ratio * 4).toFixed(2); // semitones
  musicState.voices = 3 + (ratio >= 0.34 ? 1 : 0) + (ratio >= 0.67 ? 1 : 0) + (ratio >= 0.99 ? 1 : 0);
  if (!audioCtx || !settings.music || muted) return;
  if (now < nextChordAt) return;
  nextChordAt = now + (3.4 - ratio * 0.7);
  musicState.chords++;
  const roots = [146.83, 174.61, 196.0, 164.81];
  const root = roots[chordStep++ % roots.length] * Math.pow(2, musicState.lift / 12);
  const mults = [1, 1.5, 2];
  if (ratio >= 0.34) mults.push(2.5);
  if (ratio >= 0.67) mults.push(3);
  if (ratio >= 0.99) mults.push(4);
  for (const mult of mults) {
    const t0 = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 650 + ratio * 1500;
    osc.type = 'triangle'; osc.frequency.value = root * mult;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.03 + ratio * 0.013, t0 + 0.9);
    g.gain.linearRampToValueAtTime(0.0001, t0 + 3.6);
    osc.connect(filter).connect(g).connect(masterGain);
    osc.start(t0); osc.stop(t0 + 3.7);
  }
  // Plucked dyer's hum over the pad, denser as more panels match.
  if (ratio > 0) {
    const plucks = 1 + Math.floor(ratio * 3);
    const scale = [2, 2.25, 2.5, 3, 3.375, 4];
    for (let i = 0; i < plucks; i++) {
      tone(root * scale[(chordStep + i * 2) % scale.length], 0.5,
        { type: 'triangle', gain: 0.045, delay: 0.4 + i * 0.55 });
    }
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
  // The mordant tub stands at the end of the vat row on orders
  // where the bath binds (M4); the row re-centres around it.
  const hasTub = !!(state && state.level.mordant);
  const tubW = hasTub ? 112 * s : 0;
  const vatsTotalW = vatW * 3 + vatGap * 2 + (hasTub ? vatGap + tubW : 0);
  const rowX = clothCx - vatsTotalW / 2;
  const vats = VATS.map((vat, i) => ({
    vat,
    x: rowX + i * (vatW + vatGap),
    y: vatsY, w: vatW, h: vatH,
  }));
  const tub = hasTub
    ? { x: rowX + 3 * (vatW + vatGap), y: vatsY + 10 * s, w: tubW, h: vatH - 10 * s }
    : null;
  return { portrait, hudH, controlsH, s, card, cloth, vats, tub, clothCx };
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
  // Plaster texture: rain streaks, speckle and hairline cracks so
  // the wall reads as limewash over stone, never a flat fill.
  ctx.strokeStyle = 'rgba(150,118,78,0.10)';
  ctx.lineWidth = 5 * s;
  for (let i = 0; i < 22; i++) {
    const sx = ((i * 457 + 90) % 1000) / 1000 * W;
    const sy = ((i * 271) % 1000) / 1000 * H * 0.5;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 3 * s, sy + (70 + (i % 4) * 34) * s); ctx.stroke();
  }
  for (let i = 0; i < 150; i++) {
    const sx = ((i * 389 + 41) % 1000) / 1000 * W;
    const sy = ((i * 617 + 17) % 1000) / 1000 * H * 0.82;
    ctx.fillStyle = i % 3 ? 'rgba(140,108,70,0.10)' : 'rgba(255,248,228,0.12)';
    ctx.beginPath(); ctx.arc(sx, sy, (0.8 + (i % 3) * 0.7) * s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(120,92,60,0.20)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    let cx = ((i * 733 + 160) % 1000) / 1000 * W;
    let cy = H * (0.18 + (i % 3) * 0.16);
    ctx.beginPath(); ctx.moveTo(cx, cy);
    for (let k = 0; k < 5; k++) { cx += ((k * 37 + i * 13) % 21 - 10) * s; cy += 17 * s; ctx.lineTo(cx, cy); }
    ctx.stroke();
  }
  // Timber beams, grain showing
  ctx.fillStyle = '#6e4f33';
  ctx.fillRect(0, 0, W, 20 * s);
  for (let i = 0; i < 6; i++) {
    const bx = (W / 5) * i;
    ctx.fillRect(bx - 9 * s, 0, 18 * s, H * 0.16);
    ctx.strokeStyle = 'rgba(46,32,18,0.35)'; ctx.lineWidth = 1.4;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath(); ctx.moveTo(bx + k * 5 * s, 0); ctx.lineTo(bx + k * 5 * s, H * 0.16); ctx.stroke();
    }
  }
  ctx.strokeStyle = 'rgba(46,32,18,0.30)';
  for (const gy of [6, 13]) {
    ctx.beginPath(); ctx.moveTo(0, gy * s); ctx.lineTo(W, gy * s); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,240,205,0.14)';
  ctx.fillRect(0, 19 * s, W, 2 * s);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 20 * s, W, 5 * s);

  drawWindow(t, s, portrait);
  drawSampler(s, portrait);
  drawWainscotFloor(s, portrait, controlsH);
  drawShelves(s, portrait);
  drawHangingCloths(t, s, portrait);
  drawHerbBundles(t, s, portrait);
}


function drawWainscotFloor(s, portrait, controlsH) {
  const floorY = H - controlsH - 118 * s;
  // Timber wainscot: rail, stiles and inset panels fill the wall
  // band between cloth hem and floorboards.
  const wTop = floorY - 56 * s;
  const wGrad = ctx.createLinearGradient(0, wTop, 0, floorY);
  wGrad.addColorStop(0, '#7d5a38'); wGrad.addColorStop(1, '#5f4128');
  ctx.fillStyle = wGrad;
  ctx.fillRect(0, wTop, W, floorY - wTop);
  for (let x = 26 * s; x < W - 60 * s; x += 148 * s) {
    ctx.strokeStyle = 'rgba(40,26,14,0.45)'; ctx.lineWidth = 2;
    ctx.strokeRect(x, wTop + 20 * s, 116 * s, floorY - wTop - 30 * s);
    ctx.strokeStyle = 'rgba(255,238,200,0.13)'; ctx.lineWidth = 1.4;
    ctx.strokeRect(x + 4 * s, wTop + 24 * s, 108 * s, floorY - wTop - 38 * s);
    ctx.fillStyle = 'rgba(46,32,18,0.5)';
    ctx.fillRect(x + 122 * s, wTop + 12 * s, 5 * s, floorY - wTop - 12 * s);
  }
  ctx.fillStyle = '#6e4f33';
  ctx.fillRect(0, wTop, W, 13 * s);
  ctx.fillStyle = 'rgba(255,240,205,0.20)';
  ctx.fillRect(0, wTop, W, 2.5 * s);
  const railShadow = ctx.createLinearGradient(0, wTop + 13 * s, 0, wTop + 30 * s);
  railShadow.addColorStop(0, 'rgba(30,20,10,0.35)');
  railShadow.addColorStop(1, 'rgba(30,20,10,0)');
  ctx.fillStyle = railShadow;
  ctx.fillRect(0, wTop + 13 * s, W, 17 * s);
  ctx.fillStyle = 'rgba(40,26,14,0.55)';
  ctx.fillRect(0, floorY - 7 * s, W, 7 * s);

  // Floorboards in perspective: rows widen toward the viewer and
  // seams converge under the cloth, grain streaked along each plank.
  const fGrad = ctx.createLinearGradient(0, floorY, 0, H);
  fGrad.addColorStop(0, '#8a6844'); fGrad.addColorStop(1, '#6a4c2e');
  ctx.fillStyle = fGrad;
  ctx.fillRect(0, floorY, W, H - floorY);
  const baseShadow = ctx.createLinearGradient(0, floorY, 0, floorY + 22 * s);
  baseShadow.addColorStop(0, 'rgba(30,20,10,0.38)');
  baseShadow.addColorStop(1, 'rgba(30,20,10,0)');
  ctx.fillStyle = baseShadow;
  ctx.fillRect(0, floorY, W, 22 * s);
  ctx.strokeStyle = 'rgba(52,34,18,0.55)';
  ctx.lineWidth = 2;
  for (let i = 1; i <= 6; i++) {
    const y = floorY + (H - floorY) * Math.pow(i / 6, 1.35);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,238,200,0.10)';
    ctx.beginPath(); ctx.moveTo(0, y + 2); ctx.lineTo(W, y + 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(52,34,18,0.55)';
  }
  for (let i = -8; i <= 16; i++) {
    const xTop = layout.clothCx + i * 128 * s;
    const xBot = layout.clothCx + i * 176 * s;
    ctx.beginPath(); ctx.moveTo(xTop, floorY); ctx.lineTo(xBot, H); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(60,40,22,0.20)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 42; i++) {
    const gx = ((i * 331 + 70) % 1000) / 1000 * W;
    const gy = floorY + ((i * 197) % 1000) / 1000 * (H - floorY - 8 * s);
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + (26 + (i % 4) * 14) * s, gy + 2 * s); ctx.stroke();
  }

  // Woven rug: banded borders, diamond motif field, end fringe.
  const rugW = Math.min(W * 0.62, 860 * s), rugH = 74 * s;
  const rugX = layout.clothCx - rugW / 2, rugY = H - controlsH - rugH - 6;
  ctx.fillStyle = 'rgba(30,20,10,0.30)';
  ctx.beginPath();
  ctx.ellipse(layout.clothCx, rugY + rugH + 3 * s, rugW * 0.52, 9 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  const rugCols = ['#a63a2e', '#2e4a7a', '#d9a441', '#6b3550', '#4a7a4e'];
  for (let i = 0; i < rugCols.length; i++) {
    ctx.fillStyle = rugCols[i];
    ctx.fillRect(rugX + i * 7 * s, rugY + i * 5 * s, rugW - i * 14 * s, rugH - i * 10 * s);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(rugX + 35 * s, rugY + 25 * s, rugW - 70 * s, rugH - 50 * s);
  ctx.clip();
  const motifCols = ['#d9a441', '#a63a2e', '#f0e4c8'];
  let row = 0;
  for (let y = rugY + 25 * s; y < rugY + rugH - 18 * s; y += 15 * s, row++) {
    let col = 0;
    for (let x = rugX + 42 * s + (row % 2) * 23 * s; x < rugX + rugW - 40 * s; x += 46 * s, col++) {
      ctx.strokeStyle = 'rgba(240,228,200,0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y - 6.5 * s); ctx.lineTo(x + 13 * s, y);
      ctx.lineTo(x, y + 6.5 * s); ctx.lineTo(x - 13 * s, y);
      ctx.closePath(); ctx.stroke();
      ctx.fillStyle = motifCols[(row + col) % 3];
      ctx.beginPath();
      ctx.moveTo(x, y - 3.4 * s); ctx.lineTo(x + 6.5 * s, y);
      ctx.lineTo(x, y + 3.4 * s); ctx.lineTo(x - 6.5 * s, y);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
  ctx.fillStyle = weavePattern;
  ctx.fillRect(rugX, rugY, rugW, rugH);
  ctx.strokeStyle = 'rgba(240,228,200,0.65)';
  ctx.lineWidth = 2;
  for (let y = rugY + 4 * s; y < rugY + rugH - 2 * s; y += 7 * s) {
    ctx.beginPath(); ctx.moveTo(rugX - 11 * s, y); ctx.lineTo(rugX, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(rugX + rugW, y); ctx.lineTo(rugX + rugW + 11 * s, y); ctx.stroke();
  }
}

function drawSampler(s, portrait) {
  // A framed woven sampler: the dyer's eight colours in diamond
  // rows, hung where the wall has room for it.
  const clothRight = layout.cloth.x + layout.cloth.w;
  const rightSpace = W - clothRight;
  let x, y, w;
  if (portrait) {
    w = Math.min(250 * s, W * 0.34); x = W * 0.355; y = H * 0.595;
  } else if (rightSpace > 170 * s) {
    w = Math.min(200 * s, rightSpace - 36 * s);
    x = clothRight + (rightSpace - w) / 2; y = layout.hudH + 330 * s;
  } else {
    w = 196 * s; x = 36 * s; y = layout.hudH + 118 * s;
  }
  const h = w * 0.78;
  ctx.save();
  ctx.shadowColor = 'rgba(40,26,14,0.4)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 7;
  ctx.fillStyle = '#5d422a';
  roundRect(x, y, w, h, 5 * s); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255,238,200,0.18)'; ctx.lineWidth = 2;
  roundRect(x + 4 * s, y + 4 * s, w - 8 * s, h - 8 * s, 4 * s); ctx.stroke();
  const ix = x + 12 * s, iy = y + 12 * s, iw = w - 24 * s, ih = h - 24 * s;
  ctx.fillStyle = '#f0e4c8';
  ctx.fillRect(ix, iy, iw, ih);
  ctx.fillStyle = weavePattern;
  ctx.fillRect(ix, iy, iw, ih);
  // Border stripes in the three vat colours
  const stripeCols = ['#2e4a7a', '#a63a2e', '#d9a441'];
  stripeCols.forEach((c, i) => {
    ctx.strokeStyle = c; ctx.lineWidth = 3 * s;
    ctx.strokeRect(ix + (5 + i * 6) * s, iy + (5 + i * 6) * s,
      iw - (10 + i * 12) * s, ih - (10 + i * 12) * s);
  });
  // Diamond rows, one colour per diamond, all eight masks
  const cols = 4, rows = 2;
  const cw = (iw - 44 * s) / cols, ch = (ih - 44 * s) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = ix + 22 * s + cw * (c + 0.5);
      const cy = iy + 22 * s + ch * (r + 0.5);
      const mask = r * cols + c;
      ctx.fillStyle = COLOUR_HEX[mask];
      ctx.beginPath();
      ctx.moveTo(cx, cy - ch * 0.42); ctx.lineTo(cx + cw * 0.42, cy);
      ctx.lineTo(cx, cy + ch * 0.42); ctx.lineTo(cx - cw * 0.42, cy);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(51,38,26,0.45)'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = mask === 0 ? '#5d4630' : 'rgba(253,243,221,0.92)';
      ctx.font = `bold ${13 * s}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillText(COLOUR_GLYPH[mask], cx, cy + 4.5 * s);
    }
  }
  ctx.restore();
}

function drawHerbBundle(x, topY, s, t, phase, kind) {
  // Dye plants hung to dry: stems fanning from a twine wrap,
  // leaves / flower heads / madder roots by kind.
  const sway = Math.sin(t * 0.8 + phase) * 3 * s;
  ctx.save();
  ctx.translate(x, topY);
  ctx.strokeStyle = 'rgba(90,64,40,0.85)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -topY + 18 * s); ctx.lineTo(sway * 0.4, 0); ctx.stroke();
  ctx.translate(sway, 0);
  const leafCols = ['#5a7a42', '#6d8a4c', '#4a6b3a'];
  for (let i = -3; i <= 3; i++) {
    const tipX = i * 8.5 * s, tipY = (58 + Math.abs(i) * -4 + (i % 2) * 9) * s;
    ctx.strokeStyle = 'rgba(96,110,62,0.9)'; ctx.lineWidth = 2.2 * s;
    ctx.beginPath();
    ctx.moveTo(0, 6 * s);
    ctx.quadraticCurveTo(tipX * 0.4, tipY * 0.55, tipX, tipY);
    ctx.stroke();
    for (let k = 1; k <= 3; k++) {
      const f = k / 3.4;
      const lx = tipX * f + (k % 2 ? 5 : -5) * s;
      const ly = 6 * s + (tipY - 6 * s) * f;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate((k % 2 ? 0.7 : -0.7) + i * 0.12);
      ctx.fillStyle = leafCols[(i + k + 6) % 3];
      ctx.beginPath();
      ctx.ellipse(0, 0, 8.5 * s, 3.6 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (kind === 'flower') {
      ctx.fillStyle = '#d9a441';
      ctx.beginPath(); ctx.arc(tipX, tipY + 3 * s, 4.6 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a63a2e';
      ctx.beginPath(); ctx.arc(tipX, tipY + 3 * s, 2 * s, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'root') {
      ctx.strokeStyle = 'rgba(140,74,52,0.9)'; ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.quadraticCurveTo(tipX + 3 * s, tipY + 13 * s, tipX - 2 * s, tipY + 24 * s);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(70,96,120,0.85)';
      ctx.beginPath(); ctx.arc(tipX, tipY + 3 * s, 3.6 * s, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Twine wrap
  ctx.fillStyle = '#a8845c';
  roundRect(-8 * s, -4 * s, 16 * s, 13 * s, 3 * s); ctx.fill();
  ctx.strokeStyle = 'rgba(90,64,40,0.7)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(-8 * s, (i * 4) * s); ctx.lineTo(8 * s, (i * 4 + 2) * s); ctx.stroke();
  }
  ctx.restore();
}

function drawHerbBundles(t, s, portrait) {
  const topY = (portrait ? layout.hudH + 46 : 74) * (portrait ? 1 : s);
  if (portrait) {
    drawHerbBundle(34 * s, layout.hudH + 52 * s, s, t, 0.4, 'flower');
    drawHerbBundle(W - 34 * s, layout.hudH + 52 * s, s, t, 2.2, 'root');
    return;
  }
  const cardRight = layout.card.x + layout.card.w;
  const leftGap = layout.cloth.x - cardRight;
  const lx = leftGap > 70 * s ? cardRight + leftGap / 2 : cardRight + 16 * s;
  drawHerbBundle(lx, topY, s, t, 0.4, 'flower');
  drawHerbBundle(20 * s, topY, s, t, 2.2, 'root');
}

function drawWallLantern(t) {
  // The dyer's wall lantern: always hung at the bench end, its
  // warm pool deepening as dusk comes on with the spent turns.
  const { s } = layout;
  const lx = W - 48 * s;
  const ly = layout.hudH + (layout.portrait ? 42 : 74) * s;
  const flicker = 0.92 + Math.sin(t * 11) * 0.04 + Math.sin(t * 23.7) * 0.04;
  ctx.save();
  const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 240 * s);
  glow.addColorStop(0, `rgba(255,196,106,${((0.13 + dusk * 0.42) * flicker).toFixed(3)})`);
  glow.addColorStop(1, 'rgba(255,196,106,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(lx - 250 * s, ly - 250 * s, 500 * s, 500 * s);
  ctx.strokeStyle = 'rgba(51,38,26,0.85)';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath(); ctx.moveTo(lx, 18 * s); ctx.lineTo(lx, ly - 22 * s); ctx.stroke();
  ctx.fillStyle = '#6e3f28';
  ctx.beginPath();
  ctx.moveTo(lx - 20 * s, ly - 6 * s);
  ctx.lineTo(lx + 20 * s, ly - 6 * s);
  ctx.lineTo(lx + 11 * s, ly - 24 * s);
  ctx.lineTo(lx - 11 * s, ly - 24 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,160,0.35)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(lx - 20 * s, ly - 6 * s); ctx.lineTo(lx + 20 * s, ly - 6 * s); ctx.stroke();
  ctx.fillStyle = `rgba(255,214,140,${(0.55 + dusk * 0.45).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(lx, ly + 4 * s, 10 * s, 14 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(255,248,225,${(0.5 + dusk * 0.5).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(lx, ly + 6 * s, 4.5 * s, 8 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(78,55,34,0.9)';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.ellipse(lx, ly + 4 * s, 13 * s, 17 * s, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(lx - 13 * s, ly + 4 * s); ctx.lineTo(lx + 13 * s, ly + 4 * s);
  ctx.stroke();
  ctx.restore();
}

function drawDustMotes(t) {
  // Dust drifting in the window light, thinning as dusk deepens.
  const { s, portrait, controlsH } = layout;
  const x0 = portrait ? W * 0.04 : W * 0.52;
  const x1 = portrait ? W * 0.52 : W * 0.99;
  const y0 = portrait ? H * 0.5 : layout.hudH + 30 * s;
  const y1 = portrait ? H * 0.76 : H - controlsH - 110 * s;
  ctx.save();
  for (let i = 0; i < 34; i++) {
    const fx = ((i * 419 + 61) % 1000) / 1000;
    const fy = ((i * 281 + 37) % 1000) / 1000;
    const drift = Math.sin(t * 0.24 + i * 1.9) * 14 * s;
    const fall = ((t * 4.5 * s + i * 53 * s) % Math.max(1, y1 - y0));
    const x = x0 + fx * (x1 - x0) + drift;
    const y = y0 + ((fy * (y1 - y0) + fall) % Math.max(1, y1 - y0));
    const tw = 0.55 + 0.45 * Math.sin(t * 1.3 + i * 2.7);
    ctx.fillStyle = `rgba(255,240,200,${(0.27 * tw * (1 - dusk * 0.55)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, (1 + (i % 3) * 0.7) * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWindow(t, s, portrait) {
  const wx = portrait ? W * 0.06 : W - 252 * s;
  const wy = portrait ? H * 0.565 : 108 * s;
  const ww = 168 * s, wh = 224 * s;
  // Light shaft
  const shaft = ctx.createLinearGradient(wx, wy, wx - 260 * s, wy + wh + 190 * s);
  shaft.addColorStop(0, `rgba(255,236,180,${(0.34 * (1 - dusk * 0.78)).toFixed(3)})`);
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
  ctx.fillStyle = `rgba(255,250,220,${(0.9 - dusk * 0.55).toFixed(3)})`;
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
      : H - layout.controlsH - 166 * s - row * 108 * s;
    if (!portrait && sy < layout.card.y + layout.card.h + 18 * s) continue;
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
    // Matched dot: colour right and (on mordant orders) fixed fast.
    // Shows where the cloth IS, never what to do next.
    if (state.colours[i] === lv.target[i] && state.turns > 0 &&
        (!lv.mordant || state.fixed[i] === state.colours[i])) {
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
  // Depth-system chips (M4): live figures where the system binds
  // on this order, a sealed "?" where its page has not opened yet.
  const fixedCount = state.colours.filter(
    (c, i) => c !== 0 && state.fixed[i] === c).length;
  const dyedCount = state.colours.filter((c) => c !== 0).length;
  const chips = [
    lv.stock
      ? { label: `stock ${state.stock.indigo}·${state.stock.madder}·${state.stock.saffron}`, live: true }
      : { label: '? dye stock', live: false },
    lv.mordant
      ? { label: dyedCount ? `fixed ${fixedCount}/${dyedCount}` : 'fixed \u2013', live: true }
      : { label: '? mordant', live: false },
    lv.deadline != null
      ? { label: `market ≤${lv.deadline}`, live: true,
          urgent: state.status === 'playing' && lv.deadline - state.turns <= 2 }
      : { label: '? market day', live: false },
  ];
  const chipY = card.h - 40 * s;
  const chipW = (card.w - 48 * s) / 3;
  ctx.font = `${11.5 * s}px Georgia, serif`;
  chips.forEach((chip, i) => {
    const x = 16 * s + i * (chipW + 8 * s);
    ctx.fillStyle = chip.urgent ? 'rgba(166,58,46,0.28)'
      : chip.live ? 'rgba(46,74,122,0.16)' : 'rgba(110,79,51,0.16)';
    roundRect(x, chipY, chipW, 26 * s, 6 * s); ctx.fill();
    ctx.strokeStyle = chip.urgent ? '#a63a2e'
      : chip.live ? 'rgba(46,74,122,0.65)' : 'rgba(110,79,51,0.55)';
    if (!chip.live) ctx.setLineDash([4, 3]);
    roundRect(x, chipY, chipW, 26 * s, 6 * s); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = chip.urgent ? '#6e2118' : '#5d4630';
    ctx.fillText(chip.label, x + chipW / 2, chipY + 17.5 * s);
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
  // Sway states: idle breath, tug/dip/strip energy, win flourish, and
  // a taut near-stillness when the turns run low.
  const lowTurns = inGame && state.status === 'playing' &&
    state.level.budget - state.turns <= 2;
  const swayAmp = (flourish > 0 ? 0.03 + flourish * 0.05 : 0.008) +
    swayEnergy * 0.034 - (lowTurns ? 0.004 : 0);
  const sway = Math.sin(t * (1.1 + swayEnergy * 1.7)) * Math.max(0.002, swayAmp);
  const flinchX = flinch > 0 ? Math.sin(t * 55) * 6 * s * flinch : 0;
  const bobY = Math.sin(Math.min(1, dipBob) * Math.PI) * 11 * s;

  ctx.save();
  ctx.translate(cloth.x + cloth.w / 2 + flinchX, cloth.y + bobY);
  ctx.rotate(sway);
  ctx.translate(-cloth.w / 2, 0);

  // Soft drop-shadow on the plaster behind the cloth
  ctx.save();
  ctx.translate(9 * s, 13 * s);
  ctx.shadowColor = 'rgba(58,38,20,0.30)';
  ctx.shadowBlur = 26 * s;
  ctx.fillStyle = 'rgba(58,38,20,0.13)';
  roundRect(0, 0, cloth.w, cloth.h, 10 * s);
  ctx.fill();
  ctx.restore();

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
      (1 + swayEnergy * 1.5 + (flourish > 0 ? flourish * 2.2 : 0));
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
    // Woven motif: a diamond-and-dot lattice in lighter thread,
    // stronger where the panel has taken dye.
    const dyed = colours[i] !== 0;
    ctx.strokeStyle = dyed ? 'rgba(253,243,221,0.17)' : 'rgba(146,110,64,0.15)';
    ctx.fillStyle = dyed ? 'rgba(253,243,221,0.20)' : 'rgba(146,110,64,0.18)';
    ctx.lineWidth = 1.4 * s;
    let mRow = 0;
    for (let my = 30 * s; my < h - 24 * s; my += 38 * s, mRow++) {
      for (let mx = x + 20 * s + (mRow % 2) * 19 * s; mx < x + panelW - 8 * s; mx += 38 * s) {
        ctx.beginPath();
        ctx.moveTo(mx, my - 12 * s); ctx.lineTo(mx + 9 * s, my);
        ctx.lineTo(mx, my + 12 * s); ctx.lineTo(mx - 9 * s, my);
        ctx.closePath(); ctx.stroke();
        ctx.beginPath(); ctx.arc(mx, my, 1.7 * s, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Top hem band + stitch line
    ctx.fillStyle = 'rgba(51,38,26,0.13)';
    ctx.fillRect(x, 0, panelW, 9 * s);
    ctx.strokeStyle = dyed ? 'rgba(253,243,221,0.5)' : 'rgba(93,70,48,0.45)';
    ctx.setLineDash([5 * s, 5 * s]);
    ctx.beginPath(); ctx.moveTo(x + 4 * s, 15 * s); ctx.lineTo(x + panelW - 4 * s, 15 * s); ctx.stroke();
    ctx.setLineDash([]);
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
      // Wax pooling thicker along the panel edges and top hem
      const poolL = ctx.createLinearGradient(x, 0, x + 9 * s, 0);
      poolL.addColorStop(0, 'rgba(217,164,65,0.55)');
      poolL.addColorStop(1, 'rgba(217,164,65,0)');
      ctx.fillStyle = poolL;
      ctx.fillRect(x, 0, 9 * s, h + 8 * s);
      const poolR = ctx.createLinearGradient(x + panelW, 0, x + panelW - 9 * s, 0);
      poolR.addColorStop(0, 'rgba(217,164,65,0.55)');
      poolR.addColorStop(1, 'rgba(217,164,65,0)');
      ctx.fillStyle = poolR;
      ctx.fillRect(x + panelW - 9 * s, 0, 9 * s, h + 8 * s);
      ctx.fillStyle = 'rgba(217,164,65,0.38)';
      ctx.fillRect(x, 0, panelW, 7 * s);
      // Small teardrop drips where the wax ran before it set
      ctx.fillStyle = 'rgba(217,164,65,0.75)';
      for (let dI = 0; dI < 4; dI++) {
        const dx = x + panelW * (0.18 + dI * 0.22) + ((i * 11 + dI * 7) % 9 - 4) * s;
        const dl = (13 + ((i * 7 + dI * 13) % 19)) * s;
        const dy = (20 + ((i * 17 + dI * 29) % 46)) * s;
        ctx.beginPath();
        ctx.ellipse(dx, dy + dl / 2, 2.3 * s, dl / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(dx, dy + dl + 1.5 * s, 3 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    // Hem fringe: knotted threads along the waving hem
    ctx.strokeStyle = wax[i] ? 'rgba(201,162,78,0.85)' : shade(COLOUR_HEX[colours[i]], -34);
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 2 * s;
    ctx.lineCap = 'round';
    for (let fx = x + 6 * s; fx < x + panelW - 3 * s; fx += 9 * s) {
      const frac = (fx - x) / panelW;
      const hemY = h - 6 * s + Math.sin(Math.PI * frac) * 11 * s;
      const swayF = Math.sin(t * 2.1 + i + frac * 5) * 2 * s;
      ctx.beginPath();
      ctx.moveTo(fx, hemY - 2 * s);
      ctx.lineTo(fx + swayF, hemY + 12 * s);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(fx, hemY - 1 * s, 1.8 * s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Seam stitching
    ctx.strokeStyle = 'rgba(51,38,26,0.4)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h - 4 * s); ctx.stroke();
    ctx.strokeStyle = 'rgba(253,243,221,0.55)';
    ctx.setLineDash([5 * s, 5 * s]);
    ctx.beginPath(); ctx.moveTo(x + 7 * s, 6 * s); ctx.lineTo(x + 7 * s, h - 12 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + panelW - 7 * s, 6 * s); ctx.lineTo(x + panelW - 7 * s, h - 12 * s); ctx.stroke();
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
      // Mordant state: a walnut stitch-knot where pigment is fixed
      // fast, a hollow ring where it is still unfixed and would
      // wash pale in the next vat.
      if (state.level.mordant && colours[i] !== 0) {
        const my = h - 38 * s;
        if (state.fixed[i] === colours[i]) {
          ctx.strokeStyle = 'rgba(253,243,221,0.95)';
          ctx.lineWidth = 2.6 * s;
          ctx.beginPath();
          ctx.moveTo(pinX - 6 * s, my - 6 * s); ctx.lineTo(pinX + 6 * s, my + 6 * s);
          ctx.moveTo(pinX + 6 * s, my - 6 * s); ctx.lineTo(pinX - 6 * s, my + 6 * s);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(253,243,221,0.75)';
          ctx.lineWidth = 2 * s;
          ctx.setLineDash([3.5 * s, 3.5 * s]);
          ctx.beginPath();
          ctx.arc(pinX, my, 7 * s, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
  }
  ctx.restore();
}

function drawVats(t) {
  const { vats, s } = layout;
  for (const v of vats) {
    const hover = hoverVat === v.vat && screen === 'playing';
    const lift = hover ? -5 * s : 0;
    const boost = steamBoost[v.vat];
    const wob = vatWobble[v.vat] > 0 ? Math.sin(t * 46) * 4 * s * vatWobble[v.vat] : 0;
    ctx.save();
    ctx.translate(wob, lift);
    // Steam states: idle wisps, a hover stir, and a tall plume in the
    // seconds after this vat takes a dip.
    const wisps = 3 + Math.round(boost * 5) + (hover ? 2 : 0);
    ctx.strokeStyle = `rgba(253,243,221,${(0.3 + boost * 0.24 + (hover ? 0.12 : 0)).toFixed(3)})`;
    ctx.lineWidth = (2.6 + boost * 1.5) * s;
    ctx.lineCap = 'round';
    for (let i = 0; i < wisps; i++) {
      const sx = v.x + v.w * (0.18 + (i / Math.max(1, wisps - 1)) * 0.64);
      const phase = t * (1.6 + boost * 1.3) + i * 2.1 + v.x;
      const tall = (42 + boost * 52 + (hover ? 10 : 0)) * s;
      ctx.beginPath();
      ctx.moveTo(sx, v.y + 6 * s);
      ctx.quadraticCurveTo(sx + Math.sin(phase) * 15 * s, v.y - tall * 0.48,
        sx + Math.sin(phase + 1.2) * 21 * s, v.y - tall);
      ctx.stroke();
    }
    const stockLeft = state && state.stock ? state.stock[v.vat] : null;
    const dry = stockLeft !== null && stockLeft <= 0;
    const dyeHex = dry ? '#8a7a63'
      : COLOUR_HEX[{ indigo: 1, madder: 2, saffron: 4 }[v.vat]];
    // Ground shadow on the rug
    ctx.fillStyle = 'rgba(30,20,10,0.36)';
    ctx.beginPath();
    ctx.ellipse(v.x + v.w / 2, v.y + v.h + 3 * s, v.w * 0.54, 10 * s, 0, 0, Math.PI * 2);
    ctx.fill();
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
    // Clay detail clipped to the belly: speckle, an incised zigzag
    // band between two scored lines, dye drip stains from the rim.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(v.x + 6 * s, v.y + 14 * s);
    ctx.quadraticCurveTo(v.x - 4 * s, v.y + v.h * 0.62, v.x + v.w * 0.2, v.y + v.h);
    ctx.lineTo(v.x + v.w * 0.8, v.y + v.h);
    ctx.quadraticCurveTo(v.x + v.w + 4 * s, v.y + v.h * 0.62, v.x + v.w - 6 * s, v.y + 14 * s);
    ctx.closePath(); ctx.clip();
    for (let i = 0; i < 52; i++) {
      const sx = v.x + ((i * 173 + v.x * 7) % 1000) / 1000 * v.w;
      const sy = v.y + 18 * s + ((i * 307) % 1000) / 1000 * (v.h - 22 * s);
      ctx.fillStyle = i % 3 ? 'rgba(60,36,20,0.16)' : 'rgba(255,232,196,0.15)';
      ctx.beginPath(); ctx.arc(sx, sy, (0.9 + (i % 3) * 0.6) * s, 0, Math.PI * 2); ctx.fill();
    }
    const bandY = v.y + v.h * 0.40;
    ctx.strokeStyle = 'rgba(60,36,20,0.5)';
    ctx.lineWidth = 2.2 * s;
    for (const off of [-13, 13]) {
      ctx.beginPath();
      ctx.moveTo(v.x + 4 * s, bandY + off * s);
      ctx.quadraticCurveTo(v.x + v.w / 2, bandY + off * s + 9 * s, v.x + v.w - 4 * s, bandY + off * s);
      ctx.stroke();
    }
    ctx.beginPath();
    let zx = v.x + 8 * s, up = true;
    ctx.moveTo(zx, bandY + 6 * s);
    while (zx < v.x + v.w - 10 * s) {
      zx += 13 * s; up = !up;
      const sag = 9 * s * (1 - Math.pow((zx - v.x - v.w / 2) / (v.w / 2), 2));
      ctx.lineTo(zx, bandY + sag + (up ? -6 : 6) * s);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,196,0.22)';
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.moveTo(v.x + 8 * s, bandY + 9 * s);
    ctx.lineTo(v.x + v.w - 8 * s, bandY + 9 * s);
    ctx.stroke();
    // Dye that ran over the rim and dried down the belly
    ctx.fillStyle = dyeHex;
    ctx.globalAlpha = dry ? 0.16 : 0.34;
    for (let i = 0; i < 3; i++) {
      const dx = v.x + v.w * (0.24 + i * 0.26) + ((v.x + i * 31) % 13 - 6) * s;
      const dl = (30 + ((i * 23 + v.x) % 26)) * s;
      ctx.beginPath();
      ctx.moveTo(dx - 3.2 * s, v.y + 15 * s);
      ctx.quadraticCurveTo(dx - 4 * s, v.y + 15 * s + dl * 0.6, dx, v.y + 15 * s + dl);
      ctx.quadraticCurveTo(dx + 4 * s, v.y + 15 * s + dl * 0.6, dx + 3.2 * s, v.y + 15 * s);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.arc(dx, v.y + 17 * s + dl, 3.4 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // Rim + dye surface with ripples
    ctx.fillStyle = '#8a5a3c';
    ctx.beginPath();
    ctx.ellipse(v.x + v.w / 2, v.y + 14 * s, v.w / 2 - 2 * s, 15 * s, 0, 0, Math.PI * 2);
    ctx.fill();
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
    for (let r = 0; r < (dry ? 0 : 2); r++) {
      const rr = ((t * 0.35 + r * 0.5 + v.x * 0.001) % 1);
      ctx.globalAlpha = 0.5 * (1 - rr);
      ctx.beginPath();
      ctx.ellipse(v.x + v.w / 2, v.y + 14 * s,
        (v.w / 2 - 14 * s) * rr + 6 * s, 10 * s * rr + 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // A stirring ladle resting in the madder vat
    if (v.vat === 'madder') {
      const cx = v.x + v.w / 2;
      ctx.strokeStyle = '#8a6844';
      ctx.lineWidth = 6 * s; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx + 12 * s, v.y + 12 * s);
      ctx.lineTo(cx + 56 * s, v.y - 36 * s);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,238,200,0.4)';
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 14 * s, v.y + 9 * s);
      ctx.lineTo(cx + 55 * s, v.y - 36 * s);
      ctx.stroke();
      ctx.fillStyle = '#6e4f33';
      ctx.beginPath(); ctx.arc(cx + 57 * s, v.y - 38 * s, 5 * s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(dyeHex, -14);
      ctx.beginPath();
      ctx.ellipse(cx + 10 * s, v.y + 13 * s, 14 * s, 5.5 * s, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6e4f33'; ctx.lineWidth = 2.4 * s;
      ctx.stroke();
    }
    // Label on a walnut plaque, clear of the rug fringe
    const plaqueW = 98 * s, plaqueH = 45 * s;
    const plaqueX = v.x + v.w / 2 - plaqueW / 2;
    const plaqueY = v.y + v.h * 0.74 - plaqueH / 2;
    ctx.fillStyle = 'rgba(62,42,26,0.62)';
    roundRect(plaqueX, plaqueY, plaqueW, plaqueH, 7 * s); ctx.fill();
    ctx.strokeStyle = 'rgba(240,228,200,0.4)'; ctx.lineWidth = 1.6;
    roundRect(plaqueX, plaqueY, plaqueW, plaqueH, 7 * s); ctx.stroke();
    ctx.fillStyle = '#fdf3dd';
    ctx.font = `bold ${19 * s}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
    ctx.fillText(VAT_LABEL[v.vat], v.x + v.w / 2, plaqueY + 21 * s);
    ctx.shadowColor = 'transparent';
    ctx.font = `${13 * s}px Georgia, serif`;
    ctx.fillStyle = 'rgba(253,243,221,0.85)';
    ctx.fillText(dry ? 'run dry' : `dip · ${VAT_KEY[v.vat]}`,
      v.x + v.w / 2, plaqueY + 39 * s);
    // Stock pips on the rim: one bead per dip the vat still holds.
    if (stockLeft !== null) {
      const total = state.level.stock[v.vat];
      for (let i = 0; i < total; i++) {
        const px = v.x + v.w / 2 + (i - (total - 1) / 2) * 17 * s;
        ctx.beginPath();
        ctx.arc(px, v.y + 2 * s, 5.5 * s, 0, Math.PI * 2);
        if (i < stockLeft) {
          ctx.fillStyle = COLOUR_HEX[{ indigo: 1, madder: 2, saffron: 4 }[v.vat]];
          ctx.fill();
          ctx.strokeStyle = 'rgba(253,243,221,0.9)';
        } else {
          ctx.strokeStyle = 'rgba(93,70,48,0.7)';
        }
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  if (layout.tub) drawTub(t);
}

function drawTub(t) {
  // The mordant tub: a pale alum bath in a timber-bound bucket at
  // the end of the vat row, milky surface, steam of its own.
  const { tub, s } = layout;
  const hover = hoverTub && screen === 'playing';
  ctx.save();
  ctx.translate(0, hover ? -5 * s : 0);
  ctx.strokeStyle = `rgba(253,243,221,${hover ? 0.5 : 0.32})`;
  ctx.lineWidth = 2.4 * s;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const sx = tub.x + tub.w * (0.28 + i * 0.22);
    const phase = t * 1.5 + i * 2.4;
    ctx.beginPath();
    ctx.moveTo(sx, tub.y + 4 * s);
    ctx.quadraticCurveTo(sx + Math.sin(phase) * 12 * s, tub.y - 24 * s,
      sx + Math.sin(phase + 1.1) * 17 * s, tub.y - 44 * s);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(30,20,10,0.36)';
  ctx.beginPath();
  ctx.ellipse(tub.x + tub.w / 2, tub.y + tub.h + 3 * s, tub.w * 0.54, 9 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  // Bucket staves
  const body = ctx.createLinearGradient(tub.x, tub.y, tub.x + tub.w, tub.y);
  body.addColorStop(0, '#7a5a38');
  body.addColorStop(0.5, '#9a7648');
  body.addColorStop(1, '#6b4c2c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(tub.x + 4 * s, tub.y + 12 * s);
  ctx.lineTo(tub.x + tub.w - 4 * s, tub.y + 12 * s);
  ctx.lineTo(tub.x + tub.w * 0.86, tub.y + tub.h);
  ctx.lineTo(tub.x + tub.w * 0.14, tub.y + tub.h);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,22,0.55)';
  ctx.lineWidth = 1.6;
  for (let i = 1; i < 5; i++) {
    const fx = tub.x + (tub.w / 5) * i;
    ctx.beginPath();
    ctx.moveTo(fx, tub.y + 14 * s);
    ctx.lineTo(tub.x + tub.w / 2 + (fx - tub.x - tub.w / 2) * 0.72, tub.y + tub.h);
    ctx.stroke();
  }
  // Iron hoops
  ctx.strokeStyle = '#4a4238';
  ctx.lineWidth = 4.5 * s;
  for (const fy of [0.3, 0.78]) {
    const y = tub.y + tub.h * fy;
    const inset = tub.w * 0.14 * fy;
    ctx.beginPath();
    ctx.moveTo(tub.x + 4 * s + inset, y);
    ctx.lineTo(tub.x + tub.w - 4 * s - inset, y);
    ctx.stroke();
  }
  // Milky alum surface
  ctx.fillStyle = '#6e5638';
  ctx.beginPath();
  ctx.ellipse(tub.x + tub.w / 2, tub.y + 12 * s, tub.w / 2 - 2 * s, 13 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  const milk = ctx.createRadialGradient(
    tub.x + tub.w / 2, tub.y + 10 * s, 3,
    tub.x + tub.w / 2, tub.y + 12 * s, tub.w / 2);
  milk.addColorStop(0, '#f4ecd4');
  milk.addColorStop(1, '#cfc09c');
  ctx.fillStyle = milk;
  ctx.beginPath();
  ctx.ellipse(tub.x + tub.w / 2, tub.y + 12 * s, tub.w / 2 - 10 * s, 10 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  const tPlaqueW = 90 * s, tPlaqueH = 42 * s;
  const tPlaqueX = tub.x + tub.w / 2 - tPlaqueW / 2;
  const tPlaqueY = tub.y + tub.h * 0.64 - tPlaqueH / 2;
  ctx.fillStyle = 'rgba(62,42,26,0.62)';
  roundRect(tPlaqueX, tPlaqueY, tPlaqueW, tPlaqueH, 7 * s); ctx.fill();
  ctx.strokeStyle = 'rgba(240,228,200,0.4)'; ctx.lineWidth = 1.6;
  roundRect(tPlaqueX, tPlaqueY, tPlaqueW, tPlaqueH, 7 * s); ctx.stroke();
  ctx.fillStyle = '#fdf3dd';
  ctx.font = `bold ${16.5 * s}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 2;
  ctx.fillText('Mordant', tub.x + tub.w / 2, tPlaqueY + 20 * s);
  ctx.shadowColor = 'transparent';
  ctx.font = `${12.5 * s}px Georgia, serif`;
  ctx.fillStyle = 'rgba(253,243,221,0.88)';
  ctx.fillText('bath · F', tub.x + tub.w / 2, tPlaqueY + 37 * s);
  ctx.restore();
}

function drawParticles(dt) {
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.life -= dt * 1.9;
    if (r.life <= 0) { rings.splice(i, 1); continue; }
    const k = 1 - r.life;
    ctx.globalAlpha = Math.max(0, r.life) * 0.75;
    ctx.strokeStyle = r.colour;
    ctx.lineWidth = 3.2 * (1 - k) + 0.8;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, 14 + k * r.max, 4 + k * r.max * 0.26, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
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
    ctx.fillText(f.text, Math.max(76, Math.min(W - 76, f.x)), f.y);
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
  // Light deepens as the turns burn; a delivered order lets the
  // evening back in, a failed one leaves the room at full dusk.
  const duskTarget = !state || screen === 'menu' ? 0
    : state.status === 'won' ? Math.min(1, state.turns / state.level.budget) * 0.3
    : state.status === 'lost' ? 1
    : Math.min(1, state.turns / state.level.budget);
  dusk += (duskTarget - dusk) * Math.min(1, dt * 1.6);
  swayEnergy = Math.max(0, swayEnergy - dt * 0.55);
  dipBob = Math.max(0, dipBob - dt * 1.5);
  for (const vat of VATS) {
    steamBoost[vat] = Math.max(0, steamBoost[vat] - dt * 0.34);
    vatWobble[vat] = Math.max(0, vatWobble[vat] - dt * 2.6);
  }
  drawDyehouse(t);
  if (screen !== 'menu' && state) drawOrderCard(t);
  drawCloth(t);
  drawVats(t);
  drawDustMotes(t);
  if (dusk > 0.015) drawDusk(t);
  drawWallLantern(t);
  drawParticles(dt);
  // Warm vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(43,32,24,0)');
  vg.addColorStop(1, 'rgba(43,32,24,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(-20, -20, W + 40, H + 40);
}

function drawDusk(t) {
  const { s } = layout;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, `rgba(66,42,74,${(dusk * 0.34).toFixed(3)})`);
  grad.addColorStop(0.6, `rgba(88,48,52,${(dusk * 0.17).toFixed(3)})`);
  grad.addColorStop(1, `rgba(34,28,54,${(dusk * 0.3).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(-24, -24, W + 48, H + 48);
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
      `<span class="oc-seed">${[
        lv.stock ? `stock ${lv.stock.indigo}·${lv.stock.madder}·${lv.stock.saffron}` : '? stock',
        lv.mordant ? 'mordant' : '? mordant',
        lv.deadline != null ? `market ≤${lv.deadline}` : '? market',
      ].join(' · ')}</span>`;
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

const hudCache = { turns: null, match: null, score: null, level: null };
function popHud(el) {
  el.classList.remove('pop');
  void el.offsetWidth; // restart the animation
  el.classList.add('pop');
}
function updateHud() {
  if (!state) return;
  const lv = state.level;
  const left = Math.max(0, lv.budget - state.turns);
  const matched = matchedAndFast(state);
  const score = scoreFor(state);
  $('hud-order').textContent = `Order ${lv.id} — ${lv.name}`;
  const matchEl = $('hud-match');
  matchEl.textContent = `Ready ${matched}/${lv.panels}`;
  if (hudCache.match !== null && hudCache.match !== matched && hudCache.level === lv.id) popHud(matchEl);
  // Matched pips: one bead per panel, filled as the cloth comes right.
  const pips = $('hud-pips');
  if (pips.childElementCount !== lv.panels) {
    pips.innerHTML = '';
    for (let i = 0; i < lv.panels; i++) {
      const bead = document.createElement('span');
      bead.className = 'pip';
      pips.appendChild(bead);
    }
  }
  [...pips.children].forEach((bead, i) => {
    const on = state.colours[i] === lv.target[i] && state.turns > 0 &&
      (!lv.mordant || state.fixed[i] === state.colours[i]);
    if (on && !bead.classList.contains('on')) popHud(bead);
    bead.classList.toggle('on', on);
  });
  const turnsEl = $('hud-turns');
  turnsEl.textContent = `Turns left ${left}`;
  if (hudCache.turns !== null && hudCache.turns !== left && hudCache.level === lv.id) popHud(turnsEl);
  turnsEl.classList.toggle('low', left <= 2 && state.status === 'playing');
  const fill = $('hud-turns-fill');
  fill.style.width = `${(left / lv.budget) * 100}%`;
  fill.classList.toggle('low', left <= 2 && state.status === 'playing');
  const scoreEl = $('hud-score');
  scoreEl.textContent = `Score ${score}`;
  if (hudCache.score !== null && hudCache.score !== score && hudCache.level === lv.id) popHud(scoreEl);
  hudCache.turns = left; hudCache.match = matched;
  hudCache.score = score; hudCache.level = lv.id;
  // Market-day countdown + live stock on the vat buttons.
  const market = $('hud-market');
  if (lv.deadline != null) {
    const inTurns = Math.max(0, lv.deadline - state.turns);
    market.textContent = state.status === 'playing'
      ? `Market day in ${inTurns}` : `Market day was turn ${lv.deadline}`;
    market.classList.toggle('low', inTurns <= 2 && state.status === 'playing');
    market.classList.remove('hidden');
  } else {
    market.classList.add('hidden');
  }
  for (const vat of VATS) {
    const btn = $(`btn-vat-${vat}`);
    const leftStock = state.stock ? state.stock[vat] : null;
    btn.innerHTML = `${VAT_LABEL[vat]} <span class="vat-key">${{ indigo: 'Q', madder: 'W', saffron: 'E' }[vat]}</span>` +
      (leftStock !== null ? ` <span class="vat-stock">${leftStock > 0 ? '●'.repeat(leftStock) : 'dry'}</span>` : '');
    btn.classList.toggle('dry', leftStock !== null && leftStock <= 0);
  }
  $('btn-mordant').classList.toggle('hidden', !lv.mordant);
}

function startLevel(idx) {
  levelIndex = Math.max(0, Math.min(LEVELS.length - 1, idx));
  state = createGame(LEVELS[levelIndex]);
  hoverPanel = -1; hoverVat = null; hoverTub = false;
  bloom.clear();
  flourish = 0; flinch = 0;
  dusk = 0; swayEnergy = 0.35; dipBob = 0;
  rings.length = 0; floaters.length = 0;
  for (const vat of VATS) { steamBoost[vat] = 0; vatWobble[vat] = 0; }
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
  const fastOf = (st, i) => st.colours[i] === st.level.target[i] &&
    (!st.level.mordant || st.fixed[i] === st.colours[i]);
  const matchedBefore = before.colours.map((_, i) => fastOf(before, i));
  const overBefore = new Set(before.colours
    .map((c, i) => ((c & ~before.level.target[i]) !== 0 ? i : -1)).filter((i) => i >= 0));
  const res = applyAction(state, action);
  if (!res.ok) {
    feedback.denied++;
    flinch = 1;
    trauma = Math.max(trauma, 0.18);
    sfx.denied(res.reason);
    if (action.type === 'dip' && steamBoost[action.vat] !== undefined) {
      vatWobble[action.vat] = 1;
      steamBoost[action.vat] = Math.max(steamBoost[action.vat], 0.3);
    }
    toast(res.reason === 'vat-dry' && action.vat
      ? `The ${VAT_LABEL[action.vat]} vat has run dry — no dips left in it.`
      : res.message, 'denial');
    return res;
  }
  state = res.state;
  for (const ev of res.events) {
    if (ev.type === 'wax-on' || ev.type === 'wax-off') {
      feedback.wax++;
      const c = panelCenter(ev.panel);
      swayEnergy = Math.min(1, swayEnergy + 0.28);
      if (ev.type === 'wax-on') {
        sfx.waxOn();
        burst(c.x, c.y - layout.cloth.h * 0.3, '#e8c46a', 10, 90, 3.4, 380);
        floaters.push({ text: 'waxed', x: c.x, y: layout.cloth.y + 26 * layout.s, life: 0.9, colour: '#f4d488', size: 16 * layout.s });
        toast(`Panel ${ev.panel + 1} waxed — it will resist the next dip.`);
      } else {
        sfx.waxOff();
        burst(c.x, c.y, '#e8c46a', 8, 110, 3, 420);
        floaters.push({ text: 'scraped', x: c.x, y: layout.cloth.y + 26 * layout.s, life: 0.9, colour: '#fdf3dd', size: 16 * layout.s });
        toast(`Wax scraped from panel ${ev.panel + 1}.`);
      }
    } else if (ev.type === 'dip') {
      feedback.dip++;
      sfx.dip(ev.vat);
      trauma = Math.max(trauma, 0.22);
      swayEnergy = Math.min(1, swayEnergy + 0.75);
      dipBob = 1;
      steamBoost[ev.vat] = 1;
      const vat = layout.vats.find((v) => v.vat === ev.vat);
      const dyeHex = COLOUR_HEX[{ indigo: 1, madder: 2, saffron: 4 }[ev.vat]];
      if (vat) {
        burst(vat.x + vat.w / 2, vat.y + 12, dyeHex, 34, 240, 4.4, 640);
        rings.push({ x: vat.x + vat.w / 2, y: vat.y + 14 * layout.s, max: vat.w * 0.85, colour: dyeHex, life: 1 });
        rings.push({ x: vat.x + vat.w / 2, y: vat.y + 14 * layout.s, max: vat.w * 0.55, colour: '#fdf3dd', life: 0.8 });
      }
      for (const i of ev.dyed) {
        bloom.set(i, 1);
        const c = panelCenter(i);
        burst(c.x, layout.cloth.y + layout.cloth.h * 0.92, dyeHex, 7, 80, 3.6, 560);
        // Dye drips off the hem of every panel that took pigment.
        for (let d = 0; d < 4; d++) {
          particles.push({
            x: c.x + (Math.random() - 0.5) * layout.cloth.panelW * 0.7,
            y: layout.cloth.y + layout.cloth.h * 0.98,
            vx: (Math.random() - 0.5) * 24, vy: 30 + Math.random() * 60,
            life: 0.7 + Math.random() * 0.5, maxLife: 1.2,
            colour: dyeHex, size: 3.2, grav: 720,
          });
        }
      }
      if (ev.washed && ev.washed.length) {
        feedback.washed += ev.washed.length;
        sfx.washed();
        for (const i of ev.washed) {
          const c = panelCenter(i);
          burst(c.x, c.y, '#e8dcc0', 10, 90, 3.2, 380);
          floaters.push({ text: 'washed pale', x: c.x, y: c.y - layout.cloth.h * 0.3, life: 1.1, colour: '#f4ecd4', size: 17 * layout.s });
        }
      }
      const over = state.colours
        .map((c, i) => ((c & ~state.level.target[i]) !== 0 ? i : -1))
        .filter((i) => i >= 0);
      // Washable wrong pigment (unfixed, mordant order) is craft,
      // not disaster: only permanent overdye fires the alarm.
      const newlyOver = over.filter((i) => !overBefore.has(i) &&
        !(state.level.mordant &&
          ((state.colours[i] & ~state.level.target[i]) & ~state.fixed[i]) !== 0));
      if (newlyOver.length) {
        feedback.overdyed++;
        sfx.overdyed();
        trauma = Math.max(trauma, 0.3);
        for (const i of newlyOver) {
          const c = panelCenter(i);
          burst(c.x, c.y, '#6e2118', 16, 150, 4, 480);
          floaters.push({ text: 'overdyed!', x: c.x, y: c.y - layout.cloth.h * 0.28, life: 1.3, colour: '#ffb59d', size: 21 * layout.s });
        }
      }
      if (state.status === 'playing' && over.length) {
        const i = over[0];
        const washable = state.level.mordant &&
          ((state.colours[i] & ~state.level.target[i]) & ~state.fixed[i]) !== 0;
        toast(washable
          ? `Panel ${i + 1} holds unfixed colour the order never asked for — the next dip can wash it pale.`
          : `Panel ${i + 1} now holds a colour the order never asked for — R for a fresh cloth.`,
          washable ? '' : 'denial');
      } else if (state.status === 'playing' && ev.washed && ev.washed.length) {
        toast(`Dipped in ${VAT_LABEL[ev.vat]} — unfixed pigment washed pale off ${ev.washed.length} panel${ev.washed.length > 1 ? 's' : ''}.`);
      } else if (state.status === 'playing') {
        const colourMatched = matchingPanels(state);
        const fast = matchedAndFast(state);
        toast(state.level.mordant && colourMatched > fast
          ? `Dipped in ${VAT_LABEL[ev.vat]} — colours match on ${colourMatched} panels; mordant (F) fixes them fast.`
          : `Dipped in ${VAT_LABEL[ev.vat]} — ${fast} of ${state.level.panels} panels match.`);
      }
    } else if (ev.type === 'strip') {
      feedback.strip++;
      sfx.strip();
      swayEnergy = Math.min(1, swayEnergy + 0.55);
      for (const i of ev.panels) {
        const c = panelCenter(i);
        burst(c.x, c.y, '#e8c46a', 6, 130, 3, 460);
      }
      floaters.push({ text: 'wax stripped', x: layout.clothCx, y: layout.cloth.y + 24 * layout.s, life: 1, colour: '#f4d488', size: 18 * layout.s });
      toast('All wax stripped — the whole cloth will take the next dip.');
    } else if (ev.type === 'mordant') {
      feedback.mordant++;
      sfx.mordant();
      swayEnergy = Math.min(1, swayEnergy + 0.4);
      dipBob = 1;
      for (let i = 0; i < state.level.panels; i++) {
        if (state.colours[i] === 0) continue;
        const c = panelCenter(i);
        burst(c.x, c.y, '#f4ecd4', 8, 80, 3.2, 300);
        bloom.set(i, Math.max(bloom.get(i) || 0, 0.55));
      }
      floaters.push({ text: 'fixed fast', x: layout.clothCx, y: layout.cloth.y + 24 * layout.s, life: 1.1, colour: '#f4ecd4', size: 19 * layout.s });
      if (state.status === 'playing') {
        toast(`Mordant bath — the pigment is fixed fast. ${matchedAndFast(state)} of ${state.level.panels} panels ready.`);
      }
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
      toast(ev.reason === 'market-day'
        ? 'Market day came and the cloth was not ready — the commission is lost.'
        : 'Out of turns — the customer takes their custom elsewhere.', 'denial');
      finishOrder(false);
    }
  }
  // Panels that newly match the card sparkle and chime up the scale;
  // panels a dip knocked out of match are counted for the log.
  const newlyMatched = state.colours
    .map((_, i) => (fastOf(state, i) && !matchedBefore[i] ? i : -1))
    .filter((i) => i >= 0);
  const newlyUnmatched = state.colours
    .map((_, i) => (!fastOf(state, i) && matchedBefore[i] ? i : -1))
    .filter((i) => i >= 0);
  if (newlyUnmatched.length) feedback.unmatch += newlyUnmatched.length;
  if (newlyMatched.length && state.status === 'playing') {
    feedback.match += newlyMatched.length;
    sfx.match(matchedAndFast(state));
    for (const i of newlyMatched) {
      const c = panelCenter(i);
      burst(c.x, c.y - layout.cloth.h * 0.18, '#a8c69a', 12, 110, 3.4, 300);
      floaters.push({ text: '✓', x: c.x, y: layout.cloth.y + layout.cloth.h * 0.16, life: 1, colour: '#cfe3bd', size: 24 * layout.s });
    }
  } else if (newlyMatched.length) {
    feedback.match += newlyMatched.length;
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
        `${state.dips.indigo} indigo, ${state.dips.madder} madder, ${state.dips.saffron} saffron dips` +
        (lv.mordant ? `, ${state.baths} mordant bath${state.baths === 1 ? '' : 's'}.` : '.');
      $('btn-next').textContent = levelIndex + 1 < LEVELS.length ? 'Next order' : 'Back to the order book';
      showScreen('complete');
    } else {
      const market = state.failReason === 'market-day';
      $('gameover-title').textContent = market ? 'Market day came' : 'Out of turns';
      $('gameover-detail').textContent =
        `${matchedAndFast(state)} of ${state.level.panels} panels were ready for the card. ` +
        (market
          ? 'The commission had to be delivered by market day — the economical route, not the leisurely one.'
          : 'Wax is cheap and cloth is plentiful — plan the dip order, then go.');
      showScreen('gameover');
    }
  }, 1150);
}

function restart() {
  if (!state) return;
  feedback.restart++;
  ensureAudio();
  sfx.restart();
  startLevel(levelIndex);
  swayEnergy = 0.85;
  const { cloth } = layout;
  for (let i = 0; i < 26; i++) {
    burst(cloth.x + Math.random() * cloth.w, cloth.y + cloth.h * (0.2 + Math.random() * 0.6),
      '#f0e4c8', 1, 120, 3.6, 260);
  }
  floaters.push({ text: 'fresh cloth', x: layout.clothCx, y: cloth.y + cloth.h * 0.3, life: 1.1, colour: '#fdf3dd', size: 22 * layout.s });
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
function tubAt(x, y) {
  const tub = layout.tub;
  return !!tub && x >= tub.x - 8 && x <= tub.x + tub.w + 8 &&
    y >= tub.y - 30 && y <= tub.y + tub.h + 8;
}
canvas.addEventListener('pointermove', (ev) => {
  if (screen !== 'playing') return;
  const { x, y } = canvasPos(ev);
  hoverPanel = panelAt(x, y);
  hoverVat = vatAt(x, y);
  hoverTub = tubAt(x, y);
  canvas.style.cursor = (hoverPanel >= 0 || hoverVat || hoverTub) ? 'pointer' : 'default';
});
canvas.addEventListener('pointerdown', (ev) => {
  ensureAudio();
  if (screen !== 'playing') return;
  const { x, y } = canvasPos(ev);
  if (tubAt(x, y)) { act({ type: 'mordant' }); return; }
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
    else if (key === 'f') act({ type: 'mordant' });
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
wire('btn-mordant', () => act({ type: 'mordant' }));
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
      matched: state ? matchedAndFast(state) : null,
      colourMatched: state ? matchingPanels(state) : null,
      fixed: state ? state.fixed.slice() : null,
      stock: state && state.stock ? { ...state.stock } : null,
      mordant: state ? !!state.level.mordant : null,
      deadline: state && state.level.deadline != null ? state.level.deadline : null,
      baths: state ? state.baths : null,
      failReason: state ? state.failReason : null,
      score: state ? scoreFor(state) : null,
      dips: state ? { ...state.dips } : null,
      unlocked: effectiveUnlocked(),
      best: JSON.parse(JSON.stringify(save.best)),
      feedback: { ...feedback },
      dusk: +dusk.toFixed(3),
      sway: +swayEnergy.toFixed(3),
      steam: { ...steamBoost },
      music: { ...musicState },
      settings: { ...settings },
      fps,
    };
  },
  act(action) { return act(action); },
  wax(panel) { return act({ type: 'wax', panel }); },
  dip(vat) { return act({ type: 'dip', vat }); },
  strip() { return act({ type: 'strip' }); },
  mordant() { return act({ type: 'mordant' }); },
  startLevel(id) { startLevel(id - 1); },
  restart() { restart(); },
  showScreen(name) { showScreen(name); },
  layout() { return JSON.parse(JSON.stringify(layout)); },
};
