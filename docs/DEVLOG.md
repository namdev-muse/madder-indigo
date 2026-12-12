# Madder & Indigo — devlog

## v0.1.0 — M1 core (2026-12-13, built locally, not yet live)

Game #42 in the rolling sprint, the 2D game of the loop, chained by
The Signal Box finale. A dyehouse pattern puzzle: wax panels to
resist, dip the hanging cloth in indigo / madder / saffron vats,
strip the wax, match the order card exactly within the turn budget.
Pigments are a bitmask per panel, so overdyeing layers into plum,
green, orange and walnut — and never comes out.

What shipped in the local tree:

- Pure deterministic sim (`physics.js`): wax/dip/strip, named free
  denials (all-waxed dip, already-dyed re-dip, unknown panel/vat,
  acting after the order ends), score + S/A/B ranks, and an exact
  BFS solver with dominance-safe pruning certifying par.
- 3 teaching orders: First Stripes (one pigment, cream stripes,
  par 5 / budget 7), Plum for the Fair (two pigments, plum overlap,
  undyed panel, par 9 / budget 11), The Dyer's Sampler (three
  pigments, green/orange/plum/undyed, par 15 / budget 17). Order 1
  was widened to 7 panels with four cream panels after the random
  bot fluked wins on the 6-panel draft — random-act is now 0/500 on
  every order, and always-dip / always-wax / always-strip /
  dip-one-vat / no-input bots all fail.
- Depth systems seeded in the sim, unit-tested, locked in the UI as
  "?" order-card chips until M4: dye stock per vat (wasteful dips
  run a vat dry), mordant (unfixed pigment washes out on overdye;
  the win needs colour matched *and* fixed), market-day deadline
  (the commission fails at the deadline turn even with budget left).
- The dyehouse: order card pinned with twine beside the hanging
  cloth (clothespins, weave texture, wax sheen/hatch/drips, glyphs
  so colour never reads alone), clay vats with rippling dye and
  steam, window light, shelves of dye jars, dyed cloths swaying on
  the line, showpiece menu over the live animated room, generative
  Web Audio (vat glug, wax tap, strip rip, denial buzz, completion
  chime, folk pad), juice per event, accessibility toggles.
- Tests: smoke 64/64, bot 24/24, render-check 34/34, tail-check
  27/27, screenshots 15/15 — size sweep eye-inspected at 1280x720,
  2560x1080 and 1080x2340 (portrait card overlap and grey-cream
  weave fixed from the captures).

Not yet done: the repo does not exist yet and nothing is live — the
first milestone run creates `namdev-muse/madder-indigo`, uploads,
enables Pages, verifies the live site, and live-playtests all three
orders. No FUN GO is claimed for M1 until that playtest.
