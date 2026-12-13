// Madder & Indigo v1.0.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, VATS, PIGMENT_BIT, COLOUR_NAME, LEVELS, levelById,
  createGame, applyAction, allActions, solveLevel, matchingPanels,
  isWon, scoreFor, rankFor, denialText,
} from '../physics.js';

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Madder & Indigo ' + VERSION);
check('version is 1.0.0', VERSION === '1.0.0', VERSION);
check('vats are indigo/madder/saffron', VATS.join(',') === 'indigo,madder,saffron');
check('pigment bits are 1/2/4',
  PIGMENT_BIT.indigo === 1 && PIGMENT_BIT.madder === 2 && PIGMENT_BIT.saffron === 4);
check('colour names cover all 8 masks',
  COLOUR_NAME.length === 8 && COLOUR_NAME[0] === 'Undyed cream' &&
  COLOUR_NAME[3] === 'Plum' && COLOUR_NAME[5] === 'Green' &&
  COLOUR_NAME[6] === 'Orange' && COLOUR_NAME[7] === 'Walnut',
  COLOUR_NAME.join(','));

// --- Order data sanity ---------------------------------------------------
check('12 orders defined (M2 level craft)', LEVELS.length === 12);
check('pars are the M4 solver-certified set (sawtooth: systems teach, spike, combine)',
  JSON.stringify(LEVELS.map((l) => l.par)) ===
    JSON.stringify([5, 6, 7, 8, 12, 10, 8, 15, 12, 11, 12, 13]),
  LEVELS.map((l) => l.par).join(','));
check('order names are unique',
  new Set(LEVELS.map((l) => l.name)).size === LEVELS.length);
for (const lv of LEVELS) {
  check(`order ${lv.id} ${lv.name}: target length = panels`,
    lv.target.length === lv.panels);
  check(`order ${lv.id}: budget is par+2 (order 7 par+4 while the wash trick is learned)`,
    lv.budget - lv.par === (lv.id === 7 ? 4 : 2),
    `par ${lv.par} budget ${lv.budget}`);
  if (lv.deadline != null) {
    check(`order ${lv.id}: market deadline is par+1, tighter than budget`,
      lv.deadline === lv.par + 1 && lv.deadline < lv.budget);
  }
  if (lv.stock) {
    check(`order ${lv.id}: stock is one dip per vat`,
      ['indigo', 'madder', 'saffron'].every((v) => lv.stock[v] === 1));
  }
}
check('order 1 teaches one pigment with cream stripes',
  LEVELS[0].target.every((c) => c === 0 || c === 1) &&
  LEVELS[0].target.includes(0) && LEVELS[0].target.includes(1));
check('order 2 has plum overlap + cream heart + indigo',
  [0, 1, 3].every((c) => LEVELS[1].target.includes(c)));
check('order 3 introduces the saffron vat (madder/saffron/orange)',
  [2, 4, 6].every((c) => LEVELS[2].target.includes(c)) &&
  !LEVELS[2].target.some((c) => c & 1));
check('order 4 introduces green + walnut',
  LEVELS[3].target.includes(5) && LEVELS[3].target.includes(7));
check('systems teach one at a time then combine (stock O4, mordant O5, market O6, all O9-12)',
  !LEVELS[0].stock && !LEVELS[0].mordant && LEVELS[0].deadline == null &&
  LEVELS[3].stock && !LEVELS[3].mordant && LEVELS[3].deadline == null &&
  !LEVELS[4].stock && LEVELS[4].mordant && LEVELS[4].deadline == null &&
  LEVELS[5].stock && !LEVELS[5].mordant && LEVELS[5].deadline != null &&
  LEVELS[6].stock && LEVELS[6].mordant && LEVELS[6].deadline == null &&
  LEVELS[7].stock && LEVELS[7].mordant && LEVELS[7].deadline == null &&
  LEVELS.slice(8).every((lv) => lv.stock && lv.mordant && lv.deadline != null));
check('order 11 is the sampler (indigo/saffron/green/madder)',
  [1, 4, 5, 2].every((c) => LEVELS[10].target.includes(c)));
check('every cloth is symmetric (folded-strip motif)',
  LEVELS.every((lv) => lv.target.every((c, i) => c === lv.target[lv.panels - 1 - i])));
check('every order has its own pattern identity',
  new Set(LEVELS.map((l) => l.target.join(','))).size === LEVELS.length);

// --- Core verb: wax / dip / strip ---------------------------------------
{
  let s = createGame(LEVELS[0]);
  check('fresh cloth is undyed, unwaxed, turn 0',
    s.colours.every((c) => c === 0) && s.wax.every((w) => !w) && s.turns === 0);
  let r = applyAction(s, { type: 'wax', panel: 1 });
  check('wax toggle costs 1 turn and waxes the panel',
    r.ok && r.state.turns === 1 && r.state.wax[1] === true);
  check('applyAction does not mutate the input state',
    s.turns === 0 && s.wax[1] === false);
  s = r.state;
  r = applyAction(s, { type: 'wax', panel: 1 });
  check('wax toggles back off', r.ok && r.state.wax[1] === false && r.state.turns === 2);
  // Wax the cream panels (1,3,5,7 -> idx 0,2,4,6), dip indigo: win at par.
  s = createGame(LEVELS[0]);
  for (const p of [0, 2, 4, 6]) s = applyAction(s, { type: 'wax', panel: p }).state;
  r = applyAction(s, { type: 'dip', vat: 'indigo' });
  s = r.state;
  check('dip dyes every unwaxed panel and only those',
    JSON.stringify(s.colours) === JSON.stringify([0, 1, 0, 1, 0, 1, 0]),
    s.colours.join(','));
  check('matching the card wins immediately (wax state irrelevant)',
    s.status === 'won' && isWon(s) && s.turns === LEVELS[0].par);
  check('win event carries turns + score',
    r.events.some((e) => e.type === 'won' && e.turns === 5 && e.score === scoreFor(s)));
  check('score = 7*100 matched + 500 + 40*2 spare',
    scoreFor(s) === 700 + 500 + 80, String(scoreFor(s)));
  check('rank S at par, A at par+1, B beyond',
    rankFor(LEVELS[0], 5) === 'S' && rankFor(LEVELS[0], 6) === 'A' &&
    rankFor(LEVELS[0], 7) === 'B');
}
{
  // Overdye layering: indigo then madder on the same panel = plum.
  let s = createGame({ id: 99, name: 't', panels: 2, target: [3, 0], par: 4, budget: 9 });
  s = applyAction(s, { type: 'wax', panel: 1 }).state;
  s = applyAction(s, { type: 'dip', vat: 'indigo' }).state;
  check('first dip: indigo panel', s.colours[0] === 1);
  s = applyAction(s, { type: 'dip', vat: 'madder' }).state;
  check('overdye indigo+madder = plum (3) and wins', s.colours[0] === 3 && s.status === 'won');
  // Strip clears all wax in one turn.
  let s2 = createGame(LEVELS[0]);
  s2 = applyAction(s2, { type: 'wax', panel: 0 }).state;
  s2 = applyAction(s2, { type: 'wax', panel: 2 }).state;
  const r = applyAction(s2, { type: 'strip' });
  check('strip clears every waxed panel for 1 turn',
    r.ok && r.state.wax.every((w) => !w) && r.state.turns === 3 &&
    r.events[0].panels.length === 2);
}

// --- Named denials: free, state unchanged, reason named ------------------
{
  const s0 = createGame(LEVELS[0]);
  const cases = [
    [{ type: 'wax', panel: 99 }, 'unknown-panel'],
    [{ type: 'wax', panel: -1 }, 'unknown-panel'],
    [{ type: 'dip', vat: 'purple' }, 'unknown-vat'],
    [{ type: 'strip' }, 'no-wax'],
    [{ type: 'dance' }, 'unknown-action'],
    [null, 'unknown-action'],
  ];
  for (const [action, reason] of cases) {
    const r = applyAction(s0, action);
    check(`denial ${reason} is named, free, state untouched`,
      !r.ok && r.reason === reason && r.state === s0 && r.state.turns === 0 &&
      typeof r.message === 'string' && r.message.length > 8);
  }
  // All waxed -> dip denied.
  let s = createGame({ id: 98, name: 't', panels: 3, target: [1, 0, 1], par: 2, budget: 9 });
  for (let i = 0; i < 3; i++) s = applyAction(s, { type: 'wax', panel: i }).state;
  let r = applyAction(s, { type: 'dip', vat: 'indigo' });
  check('dip with all panels waxed is denied (all-waxed)',
    !r.ok && r.reason === 'all-waxed' && r.state.turns === 3);
  // Already dyed -> re-dip denied.
  s = applyAction(createGame(LEVELS[0]), { type: 'dip', vat: 'indigo' }).state;
  r = applyAction(s, { type: 'dip', vat: 'indigo' });
  check('re-dip when every unwaxed panel holds the pigment is denied',
    !r.ok && r.reason === 'already-dyed' && r.state.turns === 1);
  // Acting after the order ends.
  let w = createGame(LEVELS[0]);
  for (const p of [0, 2, 4, 6]) w = applyAction(w, { type: 'wax', panel: p }).state;
  w = applyAction(w, { type: 'dip', vat: 'indigo' }).state;
  r = applyAction(w, { type: 'wax', panel: 0 });
  check('acting after a win is denied (order-over)',
    !r.ok && r.reason === 'order-over' && r.state === w);
  check('every denial reason has player-facing text',
    ['order-over', 'unknown-panel', 'unknown-vat', 'unknown-action',
     'all-waxed', 'already-dyed', 'vat-dry', 'no-wax', 'nothing-to-fix']
      .every((reason) => denialText(reason).length > 8));
}

// --- Budget / failure -----------------------------------------------------
{
  let s = createGame(LEVELS[0]);
  for (let i = 0; i < LEVELS[0].budget; i++) {
    s = applyAction(s, { type: 'wax', panel: 0 }).state;
  }
  check('budget exhausted without a match loses (out-of-turns)',
    s.status === 'lost' && s.failReason === 'out-of-turns' && s.turns === LEVELS[0].budget);
  check('matchingPanels counts exact colour matches',
    matchingPanels(createGame(LEVELS[0])) === 4); // the four cream panels
}

// --- Solver certifies par exactly ----------------------------------------
for (const lv of LEVELS) {
  const t0 = Date.now();
  const solved = solveLevel(lv);
  const ms = Date.now() - t0;
  check(`order ${lv.id} solver par = ${lv.par} (certified, ${ms}ms)`,
    solved.par === lv.par, `solver said ${solved.par}`);
  let s = createGame(lv);
  let allOk = true;
  for (const a of solved.actions) {
    const r = applyAction(s, a);
    if (!r.ok) allOk = false;
    s = r.state;
  }
  check(`order ${lv.id} solver route replays through public inputs to a win at par`,
    allOk && s.status === 'won' && s.turns === lv.par);
  if (lv.stock) {
    check(`order ${lv.id} par route dips each vat at most its stock`,
      ['indigo', 'madder', 'saffron'].every((v) => s.dips[v] <= lv.stock[v]),
      JSON.stringify(s.dips));
  }
  if (lv.mordant) {
    check(`order ${lv.id} par route ends fixed fast (baths taken: ${s.baths})`,
      s.baths >= 1 && s.fixed.every((f, i) => f === s.colours[i]));
  }
}

// --- Depth systems (M4): stock / mordant / market-day units -------------
{
  // (a) Dye stock: dips limited per vat, wasteful dips run it dry.
  const lv = { id: 90, name: 'stock', panels: 2, target: [1, 0], par: 2, budget: 9,
    stock: { indigo: 1, madder: 0, saffron: 2 } };
  let s = createGame(lv);
  check('stock seeds from the level', s.stock.indigo === 1 && s.stock.madder === 0);
  let r = applyAction(s, { type: 'dip', vat: 'madder' });
  check('dipping a dry vat is denied (vat-dry), free',
    !r.ok && r.reason === 'vat-dry' && r.state.turns === 0);
  s = applyAction(s, { type: 'wax', panel: 1 }).state;
  s = applyAction(s, { type: 'dip', vat: 'indigo' }).state;
  check('dip consumes one stock', s.stock.indigo === 0 && s.status === 'won');
  check('solver respects stock', solveLevel(lv).par === 2);

  // (b) Mordant: unfixed pigment washes out on overdye; win needs fixed.
  const mlv = { id: 91, name: 'mordant', panels: 2, target: [3, 0], par: 5, budget: 12,
    mordant: true };
  let m = createGame(mlv);
  check('mordant action is offered only on mordant orders',
    allActions(m).some((a) => a.type === 'mordant') &&
    !allActions(createGame(LEVELS[0])).some((a) => a.type === 'mordant'));
  r = applyAction(m, { type: 'mordant' });
  check('mordant with nothing dyed is denied (nothing-to-fix)',
    !r.ok && r.reason === 'nothing-to-fix');
  m = applyAction(m, { type: 'wax', panel: 1 }).state;
  m = applyAction(m, { type: 'dip', vat: 'indigo' }).state;
  m = applyAction(m, { type: 'dip', vat: 'madder' }).state;
  check('overdyeing unfixed indigo washes it out (madder only remains)',
    m.colours[0] === 2 && m.status === 'playing', m.colours.join(','));
  m = applyAction(m, { type: 'mordant' }).state;
  check('mordant bath fixes current pigment', m.fixed[0] === 2);
  m = applyAction(m, { type: 'dip', vat: 'indigo' }).state;
  check('fixed madder survives the indigo overdye (plum, unfixed indigo)',
    m.colours[0] === 3 && m.status === 'playing');
  m = applyAction(m, { type: 'mordant' }).state;
  check('win requires colour matched AND fixed', m.status === 'won');
  check('solver handles mordant orders', solveLevel(mlv).par === 5,
    String(solveLevel(mlv).par));

  // (c) Market-day deadline: commission fails at the deadline turn.
  const dlv = { id: 92, name: 'deadline', panels: 2, target: [1, 0], par: 2,
    budget: 10, deadline: 3 };
  let d = createGame(dlv);
  d = applyAction(d, { type: 'wax', panel: 0 }).state;
  d = applyAction(d, { type: 'wax', panel: 0 }).state;
  check('still playing before the deadline', d.status === 'playing');
  d = applyAction(d, { type: 'wax', panel: 0 }).state;
  check('deadline turn fails the commission (market-day) despite budget left',
    d.status === 'lost' && d.failReason === 'market-day' && d.turns === 3);
  check('solver beats the deadline when possible', solveLevel(dlv).par === 2);
  // Winning ON the deadline turn counts as delivered.
  let w = createGame({ ...dlv, deadline: 2 });
  w = applyAction(w, { type: 'wax', panel: 1 }).state;
  w = applyAction(w, { type: 'dip', vat: 'indigo' }).state;
  check('winning on the deadline turn itself delivers',
    w.status === 'won' && w.turns === 2);
}

check('levelById finds orders and rejects unknowns',
  levelById(2).name === 'Plum for the Fair' && levelById(99) === null);
check('allActions lists wax per panel + 3 vats + strip',
  allActions(createGame(LEVELS[0])).length === 7 + 3 + 1);

console.log(`\nsmoke: ${passed}/${passed + failed} passed`);
if (failed) process.exit(1);
