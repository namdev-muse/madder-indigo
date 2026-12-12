// Madder & Indigo v0.2.0 — pure deterministic dyehouse sim.
// No DOM, no canvas, no Math.random: cloth panels, resist wax, dye
// vats, turn budgets, scoring and an exact BFS solver live here so
// smoke/bot tests can certify every order without a browser.
//
// The cloth is a strip of panels. Each panel's colour is a pigment
// bitmask: indigo=1, madder=2, saffron=4. Overdyeing adds bits, so
// indigo+madder=plum, indigo+saffron=green, madder+saffron=orange,
// all three=walnut. Wax resists a dip. One tap = one turn:
//   {type:'wax', panel}   toggle resist wax on one panel
//   {type:'dip', vat}     dip the whole cloth in a vat
//   {type:'strip'}        strip all wax at once
//   {type:'mordant'}      mordant bath (M4 depth system, seeded)
// Win: every panel colour exactly matches the order card within the
// turn budget. Denials are named, free, and change nothing.

export const VERSION = '0.2.0';

export const VATS = ['indigo', 'madder', 'saffron'];
export const PIGMENT_BIT = { indigo: 1, madder: 2, saffron: 4 };
export const VAT_LABEL = { indigo: 'Indigo', madder: 'Madder', saffron: 'Saffron' };
export const VAT_KEY = { indigo: 'Q', madder: 'W', saffron: 'E' };

// Colour names + dyehouse palette per pigment mask (0..7). Icon glyphs
// ride alongside colour so panels never read by colour alone.
export const COLOUR_NAME = [
  'Undyed cream', 'Indigo', 'Madder red', 'Plum',
  'Saffron', 'Green', 'Orange', 'Walnut',
];
export const COLOUR_HEX = [
  '#f0e4c8', '#2e4a7a', '#a63a2e', '#6b3550',
  '#d9a441', '#4a7a4e', '#c96a2e', '#4a3428',
];
export const COLOUR_GLYPH = ['·', 'I', 'M', 'P', 'S', 'G', 'O', 'W'];

export const PALETTE = {
  linen: '#f0e4c8', indigo: '#2e4a7a', madder: '#a63a2e',
  saffron: '#d9a441', walnut: '#4a3428', clay: '#9a5f43',
  timber: '#6e4f33', plaster: '#e6d7b8', ink: '#33261a',
};

// --- Orders (M2: twelve commissions, par staircase 5..16) ------------
// target: pigment mask per panel. par is solver-certified (asserted in
// tests, never trusted from a formula); budget = par + 2.
// M1's teaching trio (pars 5/9/15) was re-tuned honestly for M2: a
// 15-par sampler as order 3 left no room to rise, so the curve now
// climbs one turn per order — order 2's plum cloth is gentler, the
// saffron vat arrives at order 3, green/walnut at order 4, and the
// sampler identity returns as order 11. Every cloth is symmetric
// (a folded, dipped strip reads that way) with its own motif.
// Depth-system SEEDS (M4 unlocks them; nothing binds yet):
//   seed.stock  — dips per vat on a solver par route: exactly enough,
//                 so one wasteful dip would run a vat dry at M4.
//   seed.fix    — dyed panels a mordant bath would have to fix.
//   seed.market — market-day deadline turn (par + 1, tighter than the
//                 budget's par + 2 slack).
// The order card shows the seed figures on its sealed "?" chips.
export const LEVELS = [
  {
    id: 1, name: 'First Stripes', customer: 'Widow Hart’s table runner',
    panels: 7, target: [0, 1, 0, 1, 0, 1, 0], par: 5, budget: 7,
    hint: 'Wax resists the dye. Protect the cream, then dip Indigo (Q).',
    seed: { stock: { indigo: 1, madder: 0, saffron: 0 }, fix: 3, market: 6 },
  },
  {
    id: 2, name: 'Plum for the Fair', customer: 'A fair-day sash with a cream heart',
    panels: 6, target: [1, 3, 0, 0, 3, 1], par: 6, budget: 8,
    hint: 'Plum is indigo over madder. The cream heart must never touch a vat.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 0 }, fix: 4, market: 7 },
  },
  {
    id: 3, name: 'The Saffron Steps', customer: 'A hearth cloth, warm at the centre',
    panels: 6, target: [2, 4, 6, 6, 4, 2], par: 7, budget: 9,
    hint: 'Saffron over madder makes orange. Strip (Space) clears every waxed panel at once.',
    seed: { stock: { indigo: 0, madder: 1, saffron: 1 }, fix: 6, market: 8 },
  },
  {
    id: 4, name: 'The Green Heart', customer: 'A christening cloth, green at the heart',
    panels: 7, target: [0, 0, 7, 5, 7, 0, 0], par: 8, budget: 10,
    hint: 'Green is indigo with saffron; walnut takes all three vats.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 3, market: 9 },
  },
  {
    id: 5, name: 'Harvest Band', customer: 'A harvest-supper runner, gold at the edges',
    panels: 7, target: [4, 4, 5, 7, 5, 4, 4], par: 9, budget: 11,
    hint: 'Every vat earns its keep here — the walnut centre takes all three.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 10 },
  },
  {
    id: 6, name: 'The Market Awning', customer: 'An awning strip for the market stall',
    panels: 7, target: [6, 5, 7, 0, 7, 5, 6], par: 10, budget: 12,
    hint: 'One cream panel in a busy cloth — guard it from the first dip.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 6, market: 11 },
  },
  {
    id: 7, name: 'Ember & Indigo', customer: 'A fireside hanging with one indigo heart',
    panels: 7, target: [6, 4, 6, 1, 6, 4, 6], par: 11, budget: 13,
    hint: 'Orange panels want madder and saffron — never indigo.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 12 },
  },
  {
    id: 8, name: 'The Overdye Waltz', customer: 'Dance-hall bunting, no plain panels',
    panels: 7, target: [3, 5, 6, 5, 6, 5, 3], par: 12, budget: 14,
    hint: 'Every panel is two pigments deep. Stripping wax beats scraping panel by panel.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 13 },
  },
  {
    id: 9, name: 'Garland for the Fair', customer: 'A garland cloth for the fair-day pole',
    panels: 7, target: [1, 3, 4, 5, 4, 3, 1], par: 13, budget: 15,
    hint: 'Indigo at the edges, green at the heart — mind which layers each panel carries.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 14 },
  },
  {
    id: 10, name: 'Crossed Threads', customer: 'A wedding cloth, plum crossed with saffron',
    panels: 7, target: [3, 4, 1, 2, 1, 4, 3], par: 14, budget: 16,
    hint: 'The single-pigment panels are the strict ones: one vat only, ever.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 15 },
  },
  {
    id: 11, name: 'The Dyer’s Sampler', customer: 'Every vat on one cloth, for the shop window',
    panels: 7, target: [1, 4, 5, 2, 5, 4, 1], par: 15, budget: 17,
    hint: 'Green wants two vats; the madder heart wants only one.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 16 },
  },
  {
    id: 12, name: 'Madder & Indigo', customer: 'The guildhall banner — the master’s own cloth',
    panels: 7, target: [2, 1, 4, 6, 4, 1, 2], par: 16, budget: 18,
    hint: 'The master cloth. Every panel has exactly one right history.',
    seed: { stock: { indigo: 1, madder: 1, saffron: 1 }, fix: 7, market: 17 },
  },
];

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

// --- State --------------------------------------------------------------
export function createGame(level) {
  const lv = typeof level === 'number' ? levelById(level) : level;
  if (!lv) throw new Error('unknown level: ' + level);
  return {
    level: lv,
    colours: new Array(lv.panels).fill(0),
    wax: new Array(lv.panels).fill(false),
    fixed: new Array(lv.panels).fill(0), // mordant-fixed pigment mask
    stock: lv.stock ? { ...lv.stock } : null, // dips left per vat
    dips: { indigo: 0, madder: 0, saffron: 0 },
    turns: 0,
    status: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null,
  };
}

function clone(state) {
  return {
    level: state.level,
    colours: state.colours.slice(),
    wax: state.wax.slice(),
    fixed: state.fixed.slice(),
    stock: state.stock ? { ...state.stock } : null,
    dips: { ...state.dips },
    turns: state.turns,
    status: state.status,
    failReason: state.failReason,
  };
}

export function matchingPanels(state) {
  let n = 0;
  for (let i = 0; i < state.level.panels; i++) {
    if (state.colours[i] === state.level.target[i]) n++;
  }
  return n;
}

export function isWon(state) {
  if (matchingPanels(state) !== state.level.panels) return false;
  // On a mordant order the colour must also be fixed, or it is not
  // fast and the customer will not take it.
  if (state.level.mordant) {
    for (let i = 0; i < state.level.panels; i++) {
      if (state.fixed[i] !== state.colours[i]) return false;
    }
  }
  return true;
}

export function scoreFor(state) {
  const match = matchingPanels(state);
  let score = match * 100;
  if (state.status === 'won') {
    score += 500 + 40 * Math.max(0, state.level.budget - state.turns);
  }
  return score;
}

export function rankFor(level, turns) {
  if (turns <= level.par) return 'S';
  if (turns <= level.par + 1) return 'A';
  return 'B';
}

// Every action a player could attempt from this state (denials are
// decided by applyAction). Bots and the solver share this list.
export function allActions(state) {
  const acts = [];
  for (let i = 0; i < state.level.panels; i++) acts.push({ type: 'wax', panel: i });
  for (const vat of VATS) acts.push({ type: 'dip', vat });
  acts.push({ type: 'strip' });
  if (state.level.mordant) acts.push({ type: 'mordant' });
  return acts;
}

const DENIAL_TEXT = {
  'order-over': 'The order is finished — restart (R) to dye it again.',
  'unknown-panel': 'There is no such panel on this cloth.',
  'unknown-vat': 'There is no such vat in the dyehouse.',
  'unknown-action': 'The dyer does not know that move.',
  'all-waxed': 'Every panel is waxed — the dye would touch nothing.',
  'already-dyed': 'Every unwaxed panel already holds that pigment.',
  'vat-dry': 'That vat has run dry.',
  'no-wax': 'There is no wax on the cloth to strip.',
  'nothing-to-fix': 'Nothing unfixed to mordant — dip first.',
};
export function denialText(reason) {
  return DENIAL_TEXT[reason] || reason;
}

function denied(state, reason) {
  return { state, ok: false, reason, message: denialText(reason), events: [] };
}

// Apply one action. Returns {state, ok, reason?, message?, events}.
// Denials return the SAME state object, cost no turn, and name why.
export function applyAction(state, action) {
  if (!action || typeof action.type !== 'string') return denied(state, 'unknown-action');
  if (state.status !== 'playing') return denied(state, 'order-over');
  const lv = state.level;

  if (action.type === 'wax') {
    const i = action.panel;
    if (!Number.isInteger(i) || i < 0 || i >= lv.panels) return denied(state, 'unknown-panel');
    const next = clone(state);
    next.wax[i] = !next.wax[i];
    next.turns++;
    return finish(next, [{ type: next.wax[i] ? 'wax-on' : 'wax-off', panel: i }]);
  }

  if (action.type === 'dip') {
    const vat = action.vat;
    if (!VATS.includes(vat)) return denied(state, 'unknown-vat');
    const bit = PIGMENT_BIT[vat];
    const unwaxed = [];
    for (let i = 0; i < lv.panels; i++) if (!state.wax[i]) unwaxed.push(i);
    if (unwaxed.length === 0) return denied(state, 'all-waxed');
    if (unwaxed.every((i) => (state.colours[i] & bit) !== 0)) {
      return denied(state, 'already-dyed');
    }
    if (state.stock && state.stock[vat] <= 0) return denied(state, 'vat-dry');
    const next = clone(state);
    const dyed = [];
    const washed = [];
    for (const i of unwaxed) {
      if (lv.mordant) {
        // Overdyeing unfixed pigment washes it pale: any unfixed bit
        // other than the new one leaves the cloth.
        const unfixed = next.colours[i] & ~next.fixed[i];
        const lost = unfixed & ~bit;
        if (lost) { next.colours[i] &= ~lost; washed.push(i); }
      }
      if ((next.colours[i] & bit) === 0) dyed.push(i);
      next.colours[i] |= bit;
    }
    if (next.stock) next.stock[vat]--;
    next.dips[vat]++;
    next.turns++;
    return finish(next, [{ type: 'dip', vat, dyed, washed }]);
  }

  if (action.type === 'strip') {
    if (!state.wax.some(Boolean)) return denied(state, 'no-wax');
    const next = clone(state);
    const stripped = [];
    for (let i = 0; i < lv.panels; i++) if (next.wax[i]) { next.wax[i] = false; stripped.push(i); }
    next.turns++;
    return finish(next, [{ type: 'strip', panels: stripped }]);
  }

  if (action.type === 'mordant') {
    if (!lv.mordant) return denied(state, 'unknown-action');
    const anyUnfixed = state.colours.some((c, i) => (c & ~state.fixed[i]) !== 0);
    if (!anyUnfixed) return denied(state, 'nothing-to-fix');
    const next = clone(state);
    for (let i = 0; i < lv.panels; i++) next.fixed[i] = next.colours[i];
    next.turns++;
    return finish(next, [{ type: 'mordant' }]);
  }

  return denied(state, 'unknown-action');
}

function finish(next, events) {
  if (isWon(next)) {
    next.status = 'won';
    events.push({ type: 'won', turns: next.turns, score: scoreFor(next) });
  } else if (next.level.deadline != null && next.turns >= next.level.deadline) {
    // Market-day deadline: the commission fails at the deadline turn
    // even if the general budget would have allowed more.
    next.status = 'lost';
    next.failReason = 'market-day';
    events.push({ type: 'lost', reason: 'market-day' });
  } else if (next.turns >= next.level.budget) {
    next.status = 'lost';
    next.failReason = 'out-of-turns';
    events.push({ type: 'lost', reason: 'out-of-turns' });
  }
  return { state: next, ok: true, events };
}

// --- Solver -------------------------------------------------------------
// Exact BFS over the public state (colours + wax + fixed + stock).
// Prunes are dominance-safe, so par stays exact:
//  - a panel holding pigment the target never asked for is dead
//    (pigment never leaves, except mordant washout — prune off then);
//  - dip a vat only if some unwaxed panel still needs that pigment
//    (off under mordant, where a dip can also wash a mistake out);
//  - never unwax a finished panel (staying waxed dominates: dips only
//    add pigment); strip only when ≥2 waxed panels still need dye
//    (one panel is cheaper-or-equal by toggling it directly).
export function solveLevel(level, maxDepth = 40) {
  const start = createGame(level);
  if (isWon(start)) return { par: 0, actions: [] };
  const keyOf = (s) => {
    let k = '';
    for (let i = 0; i < s.level.panels; i++) {
      k += s.colours[i].toString(8) + (s.wax[i] ? 'w' : '.') +
        (s.level.mordant ? s.fixed[i].toString(8) : '');
    }
    if (s.stock) k += '|' + VATS.map((v) => s.stock[v]).join(',');
    return k;
  };
  const seen = new Map([[keyOf(start), null]]);
  let frontier = [{ state: start, path: [] }];
  for (let depth = 1; depth <= maxDepth; depth++) {
    const nextFrontier = [];
    for (const { state, path } of frontier) {
      for (const action of solverActions(state)) {
        const res = applyAction(state, action);
        if (!res.ok) continue;
        const s = res.state;
        if (s.status === 'lost') continue;
        if (!s.level.mordant &&
            s.colours.some((c, i) => (c & ~s.level.target[i]) !== 0)) continue;
        const k = keyOf(s);
        if (seen.has(k)) continue;
        const p = path.concat([action]);
        if (s.status === 'won') return { par: depth, actions: p };
        seen.set(k, true);
        nextFrontier.push({ state: s, path: p });
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }
  return { par: null, actions: null };
}

function solverActions(state) {
  const lv = state.level;
  const acts = [];
  for (let i = 0; i < lv.panels; i++) {
    if (state.wax[i]) {
      // Unwax only a panel that still needs pigment (or, under
      // mordant, one whose unfixed mistake a dip could wash out).
      if (state.colours[i] !== lv.target[i] || lv.mordant) {
        acts.push({ type: 'wax', panel: i });
      }
    } else {
      acts.push({ type: 'wax', panel: i });
    }
  }
  for (const vat of VATS) {
    const bit = PIGMENT_BIT[vat];
    const useful = lv.mordant || state.colours.some((c, i) =>
      !state.wax[i] && (lv.target[i] & bit) !== 0 && (c & bit) === 0);
    if (useful) acts.push({ type: 'dip', vat });
  }
  const waxedNeeding = state.wax.filter((w, i) =>
    w && state.colours[i] !== lv.target[i]).length;
  if (waxedNeeding >= 2) acts.push({ type: 'strip' });
  if (lv.mordant) acts.push({ type: 'mordant' });
  return acts;
}

// Deterministic PRNG for seeded bot trials (tests only; the sim
// itself never rolls dice).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
