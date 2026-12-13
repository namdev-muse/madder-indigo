// Madder & Indigo v0.5.0 — bot harness through the public sim inputs.
// Solver bot must clear every order at exactly par; random-act,
// always-dip, always-wax, always-strip, always-mordant and no-input
// bots must fail every order (anti-slop gate: no flailing into a
// win). Ablation bots that ignore a depth system must fail the
// orders that system gates: stock-blind (order 8), mordant-blind
// (orders 5/7/12), deadline-blind dawdling (orders 6/9/12).
// Run: node tests/bot.js
import {
  VERSION, LEVELS, VATS, createGame, applyAction, allActions,
  solveLevel, mulberry32,
} from '../physics.js';

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('bot: Madder & Indigo ' + VERSION);

function runBot(level, choose, maxSteps = 400) {
  let s = createGame(level);
  let steps = 0;
  while (s.status === 'playing' && steps < maxSteps) {
    const action = choose(s, steps);
    if (!action) break; // no-input bot
    s = applyAction(s, action).state;
    steps++;
  }
  return s;
}

for (const lv of LEVELS) {
  // Solver bot: exact par through public inputs.
  const solved = solveLevel(lv);
  let s = createGame(lv);
  for (const a of solved.actions) s = applyAction(s, a).state;
  check(`order ${lv.id} ${lv.name}: solver bot wins at par ${lv.par}`,
    s.status === 'won' && s.turns === lv.par,
    `status ${s.status} turns ${s.turns}`);

  // Random-act bot: 0/500 seeded trials.
  let wins = 0;
  for (let trial = 0; trial < 500; trial++) {
    const rng = mulberry32(7919 * lv.id + trial);
    const end = runBot(lv, (st) => {
      const acts = allActions(st);
      return acts[Math.floor(rng() * acts.length)];
    });
    if (end.status === 'won') wins++;
  }
  check(`order ${lv.id}: random-act bot 0/500 wins`, wins === 0, `${wins} wins`);

  // One-strategy bots.
  const alwaysDip = runBot(lv, (st, step) => ({ type: 'dip', vat: VATS[step % 3] }));
  check(`order ${lv.id}: always-dip bot fails`, alwaysDip.status !== 'won');
  const alwaysWax = runBot(lv, (st, step) => ({ type: 'wax', panel: step % lv.panels }));
  check(`order ${lv.id}: always-wax bot fails`, alwaysWax.status !== 'won');
  const alwaysStrip = runBot(lv, () => ({ type: 'strip' }));
  check(`order ${lv.id}: always-strip bot fails`, alwaysStrip.status !== 'won');
  const dipOneVat = runBot(lv, () => ({ type: 'dip', vat: 'indigo' }));
  check(`order ${lv.id}: dip-one-vat bot fails`, dipOneVat.status !== 'won');
  const noInput = runBot(lv, () => null);
  check(`order ${lv.id}: no-input bot fails`, noInput.status !== 'won');
  const alwaysMordant = runBot(lv, () => ({ type: 'mordant' }));
  check(`order ${lv.id}: always-mordant bot fails`, alwaysMordant.status !== 'won');
  // Wax-everything-then-dip: protect all, dip, strip, dip — a plausible
  // lazy strategy that must not accidentally match any card.
  const lazy = runBot(lv, (st, step) => {
    if (step < lv.panels) return { type: 'wax', panel: step };
    if (step === lv.panels) return { type: 'strip' };
    return { type: 'dip', vat: VATS[(step - lv.panels - 1) % 3] };
  });
  check(`order ${lv.id}: wax-all/strip/dip bot fails`, lazy.status !== 'won');
}


// --- Ablation bots: ignoring a system fails the orders it gates ---------
function replay(level, actions) {
  let s = createGame(level);
  const denials = [];
  for (const a of actions) {
    const r = applyAction(s, a);
    if (!r.ok) denials.push(r.reason);
    s = r.state;
  }
  return { state: s, denials };
}
{
  // Stock-blind: the mordant-only par route for order 8 re-dips a
  // vat; with stock binding it hits a dry vat and never delivers.
  const o8 = LEVELS[7];
  const blind = solveLevel({ ...o8, stock: null, budget: 99 });
  const { state, denials } = replay(o8, blind.actions);
  check(`stock-blind bot fails order 8 (mordant-only par ${blind.par} route, vat-dry denial)`,
    state.status !== 'won' && denials.includes('vat-dry'),
    `status ${state.status} denials ${denials.join(',')}`);
}
for (const id of [5, 7, 12]) {
  // Mordant-blind: the core wax/dip/strip route washes pale and
  // ends unfixed on a mordant order.
  const lv = LEVELS[id - 1];
  const core = solveLevel({ ...lv, stock: null, mordant: false, deadline: null, budget: 99 });
  const { state } = replay(lv, core.actions);
  check(`mordant-blind bot fails order ${id} (core par ${core.par} route washes pale / unfixed)`,
    state.status !== 'won',
    `status ${state.status} colours ${state.colours.join('')} target ${lv.target.join('')}`);
}
for (const id of [6, 9, 12]) {
  // Deadline-blind: a dawdling route (two wasted toggles, then the
  // par route — inside budget, past market day) loses the commission.
  const lv = LEVELS[id - 1];
  const route = solveLevel(lv).actions;
  const dawdle = [{ type: 'wax', panel: 0 }, { type: 'wax', panel: 0 }, ...route];
  const { state } = replay(lv, dawdle);
  check(`deadline-blind bot fails order ${id} (market-day, turn ${state.turns} vs deadline ${lv.deadline})`,
    state.status === 'lost' && state.failReason === 'market-day',
    `status ${state.status} reason ${state.failReason}`);
}

console.log(`\nbot: ${passed}/${passed + failed} passed`);
if (failed) process.exit(1);
