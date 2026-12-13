// Madder & Indigo v0.4.0 — tail check: deep links, settings
// persistence across reload, mute, and framing/overflow at
// 1280x720 / 2560x1080 / 1080x2340 (no clipped HUD or controls,
// cloth + order card + vats inside the viewport).
// Run: node tests/tail-check.js
import { launchGame, makeChecker } from './browser-harness.js';

const { check, summary } = makeChecker('tail-check');

async function framing(width, height, label) {
  const game = await launchGame({ width, height });
  try {
    await game.goto('?level=12&unlock=1');
    const inf = await game.page.evaluate(() => window.__madder.info());
    check(`${label}: order 12 (all systems) playing via deep link`,
      inf.screen === 'playing' && inf.level === 12 && inf.mordant === true);
    const geo = await game.page.evaluate(() => {
      const lay = window.__madder.layout();
      const hud = document.querySelector('#hud').getBoundingClientRect();
      const controls = document.querySelector('#controls').getBoundingClientRect();
      return {
        lay, hudBottom: hud.bottom, controlsTop: controls.top,
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth, innerH: window.innerHeight,
      };
    });
    const { lay } = geo;
    check(`${label}: no horizontal overflow`, geo.scrollW <= geo.innerW + 1,
      `${geo.scrollW} vs ${geo.innerW}`);
    check(`${label}: order card inside viewport below HUD`,
      lay.card.x >= 0 && lay.card.y >= geo.hudBottom &&
      lay.card.x + lay.card.w <= geo.innerW &&
      lay.card.y + lay.card.h <= geo.controlsTop,
      JSON.stringify(lay.card));
    check(`${label}: cloth inside viewport, clear of HUD/controls`,
      lay.cloth.x >= 0 && lay.cloth.x + lay.cloth.w <= geo.innerW &&
      lay.cloth.y - 30 >= geo.hudBottom &&
      lay.cloth.y + lay.cloth.h <= geo.controlsTop,
      JSON.stringify(lay.cloth));
    check(`${label}: drawn vats inside viewport above controls`,
      lay.vats.every((v) => v.x >= 0 && v.x + v.w <= geo.innerW &&
        v.y + v.h <= geo.controlsTop + 2),
      JSON.stringify(lay.vats));
    check(`${label}: mordant tub inside viewport above controls`,
      !!lay.tub && lay.tub.x >= 0 && lay.tub.x + lay.tub.w <= geo.innerW &&
        lay.tub.y + lay.tub.h <= geo.controlsTop + 2,
      JSON.stringify(lay.tub));
    check(`${label}: card and cloth do not overlap`,
      lay.card.x + lay.card.w <= lay.cloth.x + 2 ||
      lay.card.y + lay.card.h <= lay.cloth.y - 24,
      `card ${JSON.stringify(lay.card)} cloth ${JSON.stringify(lay.cloth)}`);
    check(`${label}: zero console errors`, game.errors.length === 0,
      game.errors.join(' | '));
  } finally {
    await game.close();
  }
}

await framing(1280, 720, '1280x720');
await framing(2560, 1080, '2560x1080');
await framing(1080, 2340, '1080x2340');

{
  const game = await launchGame({ width: 1280, height: 720 });
  const { page } = game;
  try {
    // ?unlock=1 alone: menu with every order open.
    await game.goto('?unlock=1');
    let inf = await page.evaluate(() => window.__madder.info());
    check('?unlock=1 opens every order from the menu',
      inf.screen === 'menu' && inf.unlocked === 12);
    await page.click('#btn-orders');
    await page.waitForTimeout(350);
    check('no sealed cards under ?unlock=1',
      await page.locator('.order-card:disabled').count() === 0);
    await page.click('#btn-orders-back');
    await page.waitForTimeout(300);

    // Settings persist across reload; mute toggles its label.
    await page.click('#btn-settings');
    await page.waitForTimeout(350);
    await page.check('#set-contrast');
    await page.uncheck('#set-music');
    await page.click('#btn-settings-back');
    await page.waitForTimeout(300);
    await game.goto();
    inf = await page.evaluate(() => window.__madder.info());
    check('settings persist across reload',
      inf.settings.contrast === true && inf.settings.music === false);
    await page.click('#btn-play');
    await page.waitForTimeout(500);
    await page.keyboard.press('m');
    await page.waitForTimeout(200);
    check('M mutes (button label flips)',
      /Sound off/.test(await page.locator('#btn-mute').innerText()));
    await page.keyboard.press('m');
    await page.waitForTimeout(200);
    check('M unmutes',
      /Sound on/.test(await page.locator('#btn-mute').innerText()));
    check('zero console errors (persistence run)', game.errors.length === 0,
      game.errors.join(' | '));
  } finally {
    await game.close();
  }
}
summary();
