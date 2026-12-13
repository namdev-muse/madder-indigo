// Madder & Indigo v0.5.0 — pure deterministic dyehouse sim.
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

export const VERSION = '0.5.0';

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

// --- Orders (M4: depth systems bind, one at a time, then combined) --
// target: pigment mask per panel. par is solver-certified (asserted in
// tests, never trusted from a formula).
// M2 planted the seeds as "?" chips; M4 opens the pages in teaching
// order (itch rule: one system at a time, cheap failure first):
//   orders 1-3  core wax/dip/strip (pars 5/6/7)
//   order 4     dye STOCK: each vat holds exactly one dip
//   order 5     MORDANT: unfixed pigment washes pale on the next dip,
//               the win needs colour matched AND fixed (par 9 -> 12)
//   order 6     MARKET DAY: deliver by the deadline turn, budget or
//               no budget (stock rides along, already taught)
//   order 7     stock+mordant: the wash itself is the craft — a
//               sacrificial dip dyes some panels and washes pale
//               off the rest, so par DROPS (11 -> 8); budget is
//               generous while the trick is learned
//   order 8     stock+mordant spike: the mordant-only route re-dips
//               a vat, stock forbids it (par 11 -> 15) — the order
//               stock truly gates
//   orders 9-12 all three systems; deadline = par+1 against a
//               budget of par+2, so dawdling fails the commission
// Every cloth is symmetric (a folded, dipped strip reads that way)
// with its own motif. Systems interact: stock decides which dip
// orders are affordable, mordant decides when a layer must be fixed
// (or deliberately washed), the deadline decides how much re-waxing
// a route can afford — all competing for the same turns.
const ONE_DIP_EACH = { indigo: 1, madder: 1, saffron: 1 };
export const LEVELS = [
  {
    id: 1, name: 'First Stripes', customer: 'Widow Hart’s table runner',
    panels: 7, target: [0, 1, 0, 1, 0, 1, 0], par: 5, budget: 7,
    hint: 'Wax resists the dye. Protect the cream, then dip Indigo (Q).',
  },
  {
    id: 2, name: 'Plum for the Fair', customer: 'A fair-day sash with a cream heart',
    panels: 6, target: [1, 3, 0, 0, 3, 1], par: 6, budget: 8,
    hint: 'Plum is indigo over madder. The cream heart must never touch a vat.',
  },
  {
    id: 3, name: 'The Saffron Steps', customer: 'A hearth cloth, warm at the centre',
    panels: 6, target: [2, 4, 6, 6, 4, 2], par: 7, budget: 9,
    hint: 'Saffron over madder makes orange. Strip (Space) clears every waxed panel at once.',
  },
  {
    id: 4, name: 'The Green Heart', customer: 'A christening cloth, green at the heart',
    panels: 7, target: [0, 0, 7, 5, 7, 0, 0], par: 8, budget: 10,
    stock: { ...ONE_DIP_EACH },
    hint: 'Green is indigo with saffron; walnut takes all three. One dip per vat — plan the wax first.',
  },
  {
    id: 5, name: 'Harvest Band', customer: 'A harvest-supper runner, gold at the edges',
    panels: 7, target: [4, 4, 5, 7, 5, 4, 4], par: 12, budget: 14,
    mordant: true,
    hint: 'Mordant (F) fixes pigment fast. Unfixed colour washes pale in the next vat.',
  },
  {
    id: 6, name: 'The Market Awning', customer: 'An awning strip for the market stall',
    panels: 7, target: [6, 5, 7, 0, 7, 5, 6], par: 10, budget: 12,
    stock: { ...ONE_DIP_EACH }, deadline: 11,
    hint: 'Market day: deliver by turn 11. Guard the cream heart from the first dip.',
  },
  {
    id: 7, name: 'Ember & Indigo', customer: 'A fireside hanging with one indigo heart',
    panels: 7, target: [6, 4, 6, 1, 6, 4, 6], par: 8, budget: 12,
    stock: { ...ONE_DIP_EACH }, mordant: true,
    hint: 'Orange wants madder and saffron, never indigo. Unfixed pigment washes pale — sometimes that is the craft.',
  },
  {
    id: 8, name: 'The Overdye Waltz', customer: 'Dance-hall bunting, no plain panels',
    panels: 7, target: [3, 5, 6, 5, 6, 5, 3], par: 15, budget: 17,
    stock: { ...ONE_DIP_EACH }, mordant: true,
    hint: 'Every panel two pigments deep, every vat one dip. Vat order is everything.',
  },
  {
    id: 9, name: 'Garland for the Fair', customer: 'A garland cloth for the fair-day pole',
    panels: 7, target: [1, 3, 4, 5, 4, 3, 1], par: 12, budget: 14,
    stock: { ...ONE_DIP_EACH }, mordant: true, deadline: 13,
    hint: 'Indigo at the edges, green at the heart. The fair will not wait past turn 13.',
  },
  {
    id: 10, name: 'Crossed Threads', customer: 'A wedding cloth, plum crossed with saffron',
    panels: 7, target: [3, 4, 1, 2, 1, 4, 3], par: 11, budget: 13,
    stock: { ...ONE_DIP_EACH }, mordant: true, deadline: 12,
    hint: 'Single-pigment panels are strict: one vat only, ever. Market day is turn 12.',
  },
  {
    id: 11, name: 'The Dyer’s Sampler', customer: 'Every vat on one cloth, for the shop window',
    panels: 7, target: [1, 4, 5, 2, 5, 4, 1], par: 12, budget: 14,
    stock: { ...ONE_DIP_EACH }, mordant: true, deadline: 13,
    hint: 'Green wants two vats; the madder heart one. Due at the window by turn 13.',
  },
  {
    id: 12, name: 'Madder & Indigo', customer: 'The guildhall banner — the master’s own cloth',
    panels: 7, target: [2, 1, 4, 6, 4, 1, 2], par: 13, budget: 15,
    stock: { ...ONE_DIP_EACH }, mordant: true, deadline: 14,
    hint: 'The master cloth — one right history per panel. The bell rings at turn 14.',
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
    baths: 0, // mordant baths taken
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
    baths: state.baths,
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

// Panels that count toward delivery: colour matched and, on a
// mordant order, fixed fast.
export function matchedAndFast(state) {
  let n = 0;
  for (let i = 0; i < state.level.panels; i++) {
    if (state.colours[i] !== state.level.target[i]) continue;
    if (state.level.mordant && state.fixed[i] !== state.colours[i]) continue;
    n++;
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
    // A dry vat names itself first: it is the binding constraint,
    // even when every unwaxed panel also holds the pigment.
    if (state.stock && state.stock[vat] <= 0) return denied(state, 'vat-dry');
    if (unwaxed.every((i) => (state.colours[i] & bit) !== 0)) {
      return denied(state, 'already-dyed');
    }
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
    next.baths++;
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
//  - a panel holding FIXED pigment the target never asked for is dead
//    (fixed pigment never leaves; unfixed pigment can wash out on a
//    later dip, so only the fixed excess prunes under mordant, and
//    any excess prunes without it);
//  - dip a vat only if some unwaxed panel still needs that pigment
//    or carries a wrong unfixed pigment this dip would wash out
//    (otherwise the dip only harms: wrong pigment in, right pigment
//    washed pale);
//  - never unwax a finished panel (staying waxed dominates: dips
//    only add pigment or wash unfixed pigment pale, and a mordant
//    bath fixes through wax);
//  - never mordant while any panel holds wrong pigment (the bath
//    would fix the mistake in for good);
//  - strip only when >=2 waxed panels still need dye or a washout
//    (one panel is cheaper-or-equal by toggling it directly, and
//    the rest stay protected).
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
  // A* with an admissible heuristic (never overestimates, so par
  // stays exact): distinct vats still needed somewhere + mordant
  // baths still owed (a panel taking k more layers over unfixed
  // pigment owes a bath between layers and a final bath) + wax
  // actions already forced (an unwaxed cream panel must be waxed
  // before any further dip; waxed panels that still need dye must
  // be unwaxed or stripped). Ties break toward deeper states.
  const heuristic = (s) => {
    const lv = s.level;
    let neededBits = 0;
    for (let i = 0; i < lv.panels; i++) {
      neededBits |= lv.target[i] & ~s.colours[i];
    }
    let h = [1, 2, 4].filter((b) => neededBits & b).length;
    if (lv.mordant) {
      let baths = 0;
      for (let i = 0; i < lv.panels; i++) {
        const layers = [1, 2, 4].filter(
          (b) => (lv.target[i] & ~s.colours[i]) & b).length;
        // Only unfixed TARGET pigment forces a bath before the next
        // layer (or a wash-and-redip, which costs the same total);
        // wrong unfixed pigment simply washes out on the next dip.
        const unfixedTarget =
          (s.colours[i] & lv.target[i] & ~s.fixed[i]) !== 0;
        const unfixed = (s.colours[i] & ~s.fixed[i]) !== 0;
        baths = Math.max(baths,
          layers + (unfixedTarget && layers > 0 ? 1 : 0),
          unfixed ? 1 : 0);
      }
      h += baths;
    }
    if (neededBits !== 0) {
      for (let i = 0; i < lv.panels; i++) {
        if (!s.wax[i] && lv.target[i] === 0) h++; // cream must resist
      }
      if (s.wax.some((w, i) => w && s.colours[i] !== lv.target[i])) h++;
    }
    return h;
  };
  const parent = new Map([[keyOf(start), null]]);
  const bestG = new Map([[keyOf(start), 0]]);
  // Binary heap of [f, -g, key, state].
  const heap = [[heuristic(start), 0, keyOf(start), start]];
  const heapPush = (item) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (heap[par][0] < heap[i][0] ||
          (heap[par][0] === heap[i][0] && heap[par][1] <= heap[i][1])) break;
      [heap[par], heap[i]] = [heap[i], heap[par]];
      i = par;
    }
  };
  const heapPop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) {
          if (c < heap.length && (heap[c][0] < heap[m][0] ||
              (heap[c][0] === heap[m][0] && heap[c][1] < heap[m][1]))) m = c;
        }
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [, negG, key, state] = heapPop();
    const g = -negG;
    if (g !== bestG.get(key)) continue; // stale heap entry
    if (g >= maxDepth) continue;
    for (const action of solverActions(state)) {
      const res = applyAction(state, action);
      if (!res.ok) continue;
      const s = res.state;
      if (s.status === 'lost') continue;
      const dead = s.level.mordant
        ? s.fixed.some((f, i) => (f & ~s.level.target[i]) !== 0)
        : s.colours.some((c, i) => (c & ~s.level.target[i]) !== 0);
      if (dead) continue;
      // A dry vat whose pigment some panel still needs is dead:
      // that bit can only arrive by dipping that vat.
      if (s.stock && VATS.some((vat) => s.stock[vat] <= 0 &&
          s.colours.some((c, i) =>
            (s.level.target[i] & PIGMENT_BIT[vat]) !== 0 &&
            (c & PIGMENT_BIT[vat]) === 0))) continue;
      const k = keyOf(s);
      if (bestG.has(k) && bestG.get(k) <= g + 1) continue;
      bestG.set(k, g + 1);
      parent.set(k, { prev: key, action });
      if (s.status === 'won') {
        const actions = [];
        for (let cur = k; parent.get(cur); cur = parent.get(cur).prev) {
          actions.push(parent.get(cur).action);
        }
        actions.reverse();
        return { par: g + 1, actions };
      }
      const f = g + 1 + heuristic(s);
      // Winning on the deadline turn itself counts; past it (or
      // past the budget) no route can still deliver.
      const limit = Math.min(s.level.budget,
        s.level.deadline != null ? s.level.deadline : Infinity);
      if (f > limit) continue;
      heapPush([f, -(g + 1), k, s]);
    }
  }
  return { par: null, actions: null };
}

function solverActions(state) {
  const lv = state.level;
  const acts = [];
  for (let i = 0; i < lv.panels; i++) {
    if (state.wax[i] && state.colours[i] === lv.target[i]) continue;
    acts.push({ type: 'wax', panel: i });
  }
  for (const vat of VATS) {
    const bit = PIGMENT_BIT[vat];
    const useful = state.colours.some((c, i) => {
      if (state.wax[i]) return false;
      if ((lv.target[i] & bit) !== 0 && (c & bit) === 0) return true;
      // A dip can also wash out a wrong unfixed pigment.
      const wrongUnfixed = (c & ~lv.target[i]) & ~state.fixed[i] & ~bit;
      return lv.mordant && wrongUnfixed !== 0;
    });
    if (useful) acts.push({ type: 'dip', vat });
  }
  const waxedNeeding = state.wax.filter((w, i) =>
    w && state.colours[i] !== lv.target[i]).length;
  if (waxedNeeding >= 2) acts.push({ type: 'strip' });
  if (lv.mordant &&
      !state.colours.some((c, i) => (c & ~lv.target[i]) !== 0)) {
    acts.push({ type: 'mordant' });
  }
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
