// Madder & Indigo v0.3.0 — bot harness through the public sim inputs.
// Solver bot must clear every order at exactly par; random-act,
// always-dip, always-wax, always-strip and no-input bots must fail
// every order (anti-slop gate: no flailing into a win).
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
  // Wax-everything-then-dip: protect all, dip, strip, dip — a plausible
  // lazy strategy that must not accidentally match any card.
  const lazy = runBot(lv, (st, step) => {
    if (step < lv.panels) return { type: 'wax', panel: step };
    if (step === lv.panels) return { type: 'strip' };
    return { type: 'dip', vat: VATS[(step - lv.panels - 1) % 3] };
  });
  check(`order ${lv.id}: wax-all/strip/dip bot fails`, lazy.status !== 'won');
}

console.log(`\nbot: ${passed}/${passed + failed} passed`);
if (failed) process.exit(1);
