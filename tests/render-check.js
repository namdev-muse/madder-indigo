// Madder & Indigo v0.3.0 — headless render check: showpiece menu over
// the live dyehouse, order book / how-to / settings screens, a full
// solver playthrough of order 1 through public inputs at par, named
// denials with visible toast, keyboard play, canvas clicks, pause /
// restart, out-of-turns fail + retry, deep links, accessibility
// toggles, zero console errors.
// Run: node tests/render-check.js
import { launchGame, makeChecker } from './browser-harness.js';
import { LEVELS, solveLevel } from '../physics.js';

const { check, summary } = makeChecker('render-check');
const game = await launchGame({ width: 1280, height: 720 });
const { page } = game;
const info = () => page.evaluate(() => window.__madder.info());

try {
  await game.goto();
  let inf = await info();
  check('menu screen over live dyehouse', inf.screen === 'menu', JSON.stringify(inf));
  check('version is 0.3.0', inf.version === '0.3.0');
  const menuText = await page.locator('#menu').innerText();
  check('menu title is MADDER & INDIGO', /MADDER/.test(menuText) && /INDIGO/.test(menuText));
  check('primary action is Take up the wax pot',
    /Take up the wax pot/.test(await page.locator('#btn-play').innerText()));
  check('menu fits 720p without scrolling',
    await page.evaluate(() => {
      const el = document.querySelector('.panel-menu');
      return el.scrollHeight <= el.clientHeight + 2 &&
        el.getBoundingClientRect().bottom <= window.innerHeight;
    }));

  // Order book: 12 cards, later orders sealed before unlock.
  await page.click('#btn-orders');
  await page.waitForTimeout(350);
  check('order book opens', (await info()).screen === 'orders');
  check('12 order cards', await page.locator('.order-card').count() === 12);
  check('orders 2-12 sealed before unlock',
    await page.locator('.order-card:disabled').count() === 11);
  check('order book fits 720p without scrolling (12 cards, 4 across)',
    await page.evaluate(() => {
      const el = document.querySelector('.panel.book');
      return el.scrollHeight <= el.clientHeight + 2 &&
        el.getBoundingClientRect().bottom <= window.innerHeight;
    }));
  await page.click('#btn-orders-back');
  await page.waitForTimeout(300);

  // How-to + settings.
  await page.click('#btn-howto');
  await page.waitForTimeout(350);
  const howText = await page.locator('#howto').innerText();
  check('how-to teaches wax/dip/strip + layering + win condition',
    /wax/i.test(howText) && /plum/.test(howText) && /walnut/.test(howText) &&
    /order card/.test(howText) && /Strip wax/.test(howText));
  check('how-to names the sealed depth pages',
    /dye stock/.test(howText) && /mordant/.test(howText) && /market day/.test(howText));
  await page.click('#btn-howto-back');
  await page.waitForTimeout(300);
  await page.click('#btn-settings');
  await page.waitForTimeout(350);
  check('settings opens', (await info()).screen === 'settings');
  await page.check('#set-textlarge');
  await page.check('#set-contrast');
  await page.uncheck('#set-flash');
  inf = await info();
  check('accessibility toggles apply (large text / contrast / flashing)',
    inf.settings.textlarge === true && inf.settings.contrast === true &&
    inf.settings.flash === false &&
    await page.evaluate(() => document.body.classList.contains('large-text') &&
      document.body.classList.contains('contrast')));
  await page.uncheck('#set-textlarge');
  await page.uncheck('#set-contrast');
  await page.check('#set-flash');
  await page.click('#btn-settings-back');
  await page.waitForTimeout(300);

  // Play order 1: denial first (strip with no wax), toast visible.
  await page.click('#btn-play');
  await page.waitForTimeout(500);
  inf = await info();
  check('play starts order 1', inf.screen === 'playing' && inf.level === 1);
  check('HUD + vat controls visible',
    await page.locator('#hud').isVisible() && await page.locator('#controls').isVisible());
  check('hint toast shows at first contact',
    await page.locator('#hud-toast').isVisible());
  await page.click('#btn-strip');
  await page.waitForTimeout(250);
  inf = await info();
  check('strip with no wax is a named, free denial',
    inf.turns === 0 && inf.feedback.denied === 1);
  check('denial toast is visibly rendered with the reason',
    await page.evaluate(() => {
      const el = document.querySelector('#hud-toast');
      return !el.classList.contains('hidden') &&
        el.classList.contains('denial') &&
        /no wax/.test(el.textContent) &&
        el.getBoundingClientRect().height > 10;
    }));

  // Keyboard play: wax cream panels 1,3,5,7 then Q dip = win at par.
  for (const key of ['1', '3', '5', '7']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(140);
  }
  inf = await info();
  check('keys 1/3/5/7 wax the cream panels',
    JSON.stringify(inf.wax) === JSON.stringify([true, false, true, false, true, false, true]),
    JSON.stringify(inf.wax));
  // M3: light deepens as turns burn (4 of 7 spent), music already
  // lifted by the cream panels that match, sway carries the tugs.
  await page.waitForTimeout(700);
  inf = await info();
  check('dusk deepens as turns burn', inf.dusk > 0.3, 'dusk=' + inf.dusk);
  check('music lift tracks matched panels', inf.music.lift > 1.5 && inf.music.voices >= 4,
    JSON.stringify(inf.music));
  check('matched pips fill per panel (4 cream beads on)',
    await page.evaluate(() => document.querySelectorAll('#hud-pips .pip.on').length) === 4);
  await page.keyboard.press('q');
  await page.waitForTimeout(400);
  inf = await info();
  check('Q dips indigo and wins order 1 at par 5, rank-worthy',
    inf.status === 'won' && inf.turns === LEVELS[0].par &&
    JSON.stringify(inf.colours) === JSON.stringify(LEVELS[0].target),
    JSON.stringify(inf));
  check('feedback fired for wax + dip + won',
    inf.feedback.wax === 4 && inf.feedback.dip === 1 && inf.feedback.won === 1);
  check('newly matched panels fired the match bundle (3 indigo)',
    inf.feedback.match === 3, JSON.stringify(inf.feedback));
  check('music at full lift on a delivered cloth (all voices in)',
    inf.music.lift >= 3.9 && inf.music.voices === 6, JSON.stringify(inf.music));
  check('dip left the indigo vat steaming + cloth swaying',
    inf.steam.indigo > 0.5 && inf.sway > 0.3,
    JSON.stringify({ steam: inf.steam, sway: inf.sway }));
  await page.waitForTimeout(1300);
  inf = await info();
  check('complete screen shows rank S + score',
    inf.screen === 'complete' &&
    /RANK S/.test(await page.locator('#complete-rank').innerText()));
  check('best + unlock saved (order 2 open)',
    inf.best[1] && inf.best[1].rank === 'S' && inf.unlocked === 2,
    JSON.stringify(inf.best) + ' unlocked=' + inf.unlocked);

  // Next order: solver route through public hooks wins at par.
  await page.click('#btn-next');
  await page.waitForTimeout(500);
  inf = await info();
  check('next order starts order 2', inf.level === 2 && inf.screen === 'playing');
  const route2 = solveLevel(LEVELS[1]).actions;
  await page.evaluate((acts) => { for (const a of acts) window.__madder.act(a); }, route2);
  await page.waitForTimeout(400);
  inf = await info();
  check('order 2 solver route wins at par 6 through public inputs',
    inf.status === 'won' && inf.turns === LEVELS[1].par, JSON.stringify(inf));

  // Pause / restart / fail path on order 3 via deep link.
  await game.goto('?level=3&unlock=1');
  inf = await info();
  check('deep link ?level=3&unlock=1 starts order 3, all unlocked',
    inf.level === 3 && inf.unlocked === 12 && inf.screen === 'playing');
  await page.keyboard.press('p');
  await page.waitForTimeout(300);
  check('P pauses', (await info()).screen === 'pause');
  await page.click('#btn-resume');
  await page.waitForTimeout(300);
  check('resume returns to play', (await info()).screen === 'playing');
  // Burn the budget toggling panel 1 -> out of turns.
  for (let i = 0; i < LEVELS[2].budget; i++) {
    await page.keyboard.press('1');
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(400);
  inf = await info();
  check('budget exhausted loses the order',
    inf.status === 'lost' && inf.turns === LEVELS[2].budget);
  await page.waitForTimeout(1300);
  check('game-over screen shows', (await info()).screen === 'gameover');
  await page.click('#btn-retry');
  await page.waitForTimeout(400);
  inf = await info();
  check('retry restarts fresh (turn 0, undyed)',
    inf.screen === 'playing' && inf.turns === 0 &&
    inf.colours.every((c) => c === 0));
  check('restart fired its feedback bundle + dusk reset to morning',
    inf.feedback.restart >= 1 && inf.dusk < 0.1,
    JSON.stringify({ restart: inf.feedback.restart, dusk: inf.dusk }));

  // Canvas click on a panel waxes it; click on a drawn vat dips.
  const lay = await page.evaluate(() => window.__madder.layout());
  const pw = lay.cloth.w / LEVELS[2].panels;
  await page.mouse.click(lay.cloth.x + pw * 0.5, lay.cloth.y + lay.cloth.h * 0.5);
  await page.waitForTimeout(250);
  inf = await info();
  check('canvas click waxes panel 1', inf.wax[0] === true && inf.turns === 1);
  const vat = lay.vats.find((v) => v.vat === 'saffron');
  await page.mouse.click(vat.x + vat.w / 2, vat.y + vat.h / 2);
  await page.waitForTimeout(300);
  inf = await info();
  check('canvas click on the saffron vat dips (waxed panel resists)',
    inf.dips.saffron === 1 && inf.colours[0] === 0 && inf.colours[1] === 4,
    JSON.stringify(inf.colours));
  check('overdye warning toast names the wrong panel',
    await page.evaluate(() => /never asked for/.test(
      document.querySelector('#hud-toast').textContent)));
  inf = await info();
  check('overdyed bundle fired once (sour dyad + floater + burst)',
    inf.feedback.overdyed === 1,
    JSON.stringify(inf.feedback));

  check('zero console errors', game.errors.length === 0, game.errors.join(' | '));
} finally {
  await game.close();
}
summary();
