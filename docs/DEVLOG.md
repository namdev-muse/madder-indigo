# Madder & Indigo — devlog

## v0.3.0 — M3 feel & juice (2026-12-13)

Every event now answers in under a second, in the dyehouse's own
voice. Each vat dips at its own pitch (indigo deep, madder warm,
saffron bright) with splash rings on the dye surface, dye dripping
off the hem, a tall steam plume and the cloth bobbing on its line;
waxing/scraping tugs the cloth and floats its name; stripping shakes
the wax off in a sparkle. Denials sound like their reason (a dry or
all-waxed vat thuds twice and wobbles, no-wax ticks high) and still
name it in the toast. A panel dyed a colour the order never asked
for gets a sour dyad, a dark burst and an "overdyed!" floater the
moment it happens — once, not on every later dip. Panels that newly
match the card sparkle with a ✓ and chime up a pentatonic scale;
the HUD matched pips fill bead by bead and the turns/matched/score
numbers pop as they change, the turns bar turning madder-red when
two turns remain.

The room itself keeps time: as turns burn the window light fades,
the dyehouse deepens into dusk and the dyer's lantern comes up with
a flickering warm pool — a delivered order lets the evening back
in, a failed one leaves full dusk, and restarting is morning again.
The generative folk pad lifts with the cloth: up to a major third
of transpose, extra harmony voices at a third and two-thirds
matched (all six on a delivered cloth), a brighter filter and
plucked notes joining as more panels match. Cloth sway has states —
idle breath, tug/dip/strip energy, win flourish, taut stillness on
the last turns — and vat steam idles, stirs on hover and plumes
after a dip. Rank stamps onto the complete card; toasts slide in
like pinned notes; reduced-motion preferences disable the pops.

Tests: smoke 138/138, bot 96/96 (random-act 0/500 on all twelve),
render-check 43/43 (dusk, music lift, pips, match/overdyed/restart
bundles asserted through the public hooks), tail-check 27/27,
screenshots 17/17 including a dusk state, size sweep eye-inspected
(steam plume softened and the lantern tucked to the wall from the
captures).

## v0.2.0 — M2 level craft (2026-12-13)

Twelve commissions in the order book. M1's teaching trio (pars
5/9/15) was re-tuned honestly: a 15-par sampler as order 3 left no
room for the curve to rise, so pars now climb one turn per order,
5 → 16 (budgets par + 2), every par certified by the exact BFS
solver and replayed through public inputs. Order 2's plum cloth is
gentler (par 6, cream heart), the saffron vat arrives at order 3
(The Saffron Steps, orange over madder, strip taught by the route),
green and walnut at order 4 (The Green Heart), and the sampler
identity returns as order 11 (par 15) before the guildhall banner
Madder & Indigo (par 16). Every cloth is symmetric with its own
motif and customer; no pattern repeats.

Depth-system seeds are now figures, not just "?" chips: each order
carries seed stock (exactly the dips a par route uses per vat — one
wasteful dip would run a vat dry when stock binds at M4), a fix
count (dyed panels a mordant bath must set) and a market-day turn
(par + 1, tighter than the budget). The figures show on the sealed
order-card chips and in the order book; nothing binds yet.

Also: the order book is a 4-across grid that fits 720p with all
twelve cards, card name/customer/meta lines no longer run together,
and the menu carries a version label. Tests: smoke 138/138, bot
96/96 (random-act 0/500 on all twelve), render-check 35/35,
tail-check 27/27, screenshots 16/16, size sweep eye-inspected.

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

(M1 closed live at v0.1.0 in the 04:20 run: repo created, Pages
live, all three orders playtested GO at par, Rank S.)
