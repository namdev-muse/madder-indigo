// Madder & Indigo v0.5.0 — capture the README / scorecard evidence
// set into docs/screenshots/: menu over the live dyehouse, the
// 12-order book, active play at three sizes, order 2 plum, order 12
// master cloth, a dip motion pair, complete and game-over states.
// Run: node tests/screenshots.js
import path from 'node:path';
import { launchGame, makeChecker, GAME_DIR } from './browser-harness.js';
import { LEVELS, solveLevel } from '../physics.js';

const OUT = path.join(GAME_DIR, 'docs', 'screenshots');
const { check, summary } = makeChecker('screenshots');

async function snap(game, name) {
  const ok = await game.shot(path.join(OUT, name));
  check(`captured ${name}`, ok);
}

{
  const game = await launchGame({ width: 1280, height: 720 });
  const { page } = game;
  try {
    await game.goto();
    await page.waitForTimeout(1600);
    await snap(game, 'menu-1280x720.png');
    await page.click('#btn-orders');
    await page.waitForTimeout(600);
    await snap(game, 'order-book-1280x720.png');
    await page.click('#btn-orders-back');
    await page.waitForTimeout(400);

    // Active play, order 1 mid-dye: cream waxed, about to dip.
    await page.click('#btn-play');
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const h = window.__madder;
      h.wax(0); h.wax(2); h.wax(4);
    });
    await page.waitForTimeout(700);
    await snap(game, 'gameplay-1280x720.png');

    // Dip motion pair: splash/bloom right after the dip, then settled.
    await page.evaluate(() => { window.__madder.wax(6); window.__madder.dip('indigo'); });
    await page.waitForTimeout(180);
    await snap(game, 'motion-a-dip-1280x720.png');
    await page.waitForTimeout(1500);
    await snap(game, 'motion-b-settled-1280x720.png');
    await page.waitForTimeout(900);
    await snap(game, 'complete-1280x720.png');

    // Order 2 mid-route: madder down, re-waxing for the indigo dip.
    await game.goto('?level=2&unlock=1');
    await page.waitForTimeout(600);
    const route2 = solveLevel(LEVELS[1]).actions;
    await page.evaluate((acts) => {
      for (const a of acts) window.__madder.act(a);
    }, route2.slice(0, 6));
    await page.waitForTimeout(900);
    await snap(game, 'order2-plum-1280x720.png');

    // Order 12 master cloth, deep into the route (late-game state).
    await game.goto('?level=12&unlock=1');
    await page.waitForTimeout(600);
    const route12 = solveLevel(LEVELS[11]).actions;
    await page.evaluate((acts) => {
      for (const a of acts) window.__madder.act(a);
    }, route12.slice(0, 9));
    await page.waitForTimeout(900);
    await snap(game, 'order12-master-1280x720.png');

    // Order 8 stock+mordant spike, deep into the waltz (late-game).
    await game.goto('?level=8&unlock=1');
    await page.waitForTimeout(600);
    const route8 = solveLevel(LEVELS[7]).actions;
    await page.evaluate((acts) => {
      for (const a of acts) window.__madder.act(a);
    }, route8.slice(0, 10));
    await page.waitForTimeout(900);
    await snap(game, 'order8-waltz-1280x720.png');

    // Dusk state: six of seven turns burned, lantern up, light deep.
    await game.goto('?level=1&unlock=1');
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const h = window.__madder;
      h.wax(0); h.wax(2); h.wax(4); h.wax(6); h.wax(6); h.wax(6);
    });
    await page.waitForTimeout(1600);
    await snap(game, 'dusk-1280x720.png');

    // Fail state: budget burned.
    await game.goto('?level=1&unlock=1');
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const h = window.__madder;
      for (let i = 0; i < 7; i++) h.wax(0);
    });
    await page.waitForTimeout(1600);
    await snap(game, 'fail-1280x720.png');
    check('zero console errors (1280x720 set)', game.errors.length === 0,
      game.errors.join(' | '));
  } finally {
    await game.close();
  }
}

for (const [w, h, label] of [[2560, 1080, '2560x1080'], [1080, 2340, '1080x2340']]) {
  const game = await launchGame({ width: w, height: h });
  const { page } = game;
  try {
    await game.goto('?level=12&unlock=1');
    await page.waitForTimeout(700);
    const route12 = solveLevel(LEVELS[11]).actions;
    await page.evaluate((acts) => {
      for (const a of acts) window.__madder.act(a);
    }, route12.slice(0, 9));
    await page.waitForTimeout(900);
    await snap(game, `gameplay-${label}.png`);
    await game.goto();
    await page.waitForTimeout(1400);
    await snap(game, `menu-${label}.png`);
    check(`zero console errors (${label})`, game.errors.length === 0,
      game.errors.join(' | '));
  } finally {
    await game.close();
  }
}
summary();
