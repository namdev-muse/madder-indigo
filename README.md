# Madder & Indigo

A 2D dyehouse pattern puzzle. A cloth strip hangs on the line; an
order card says exactly what pattern the customer wants. Wax the
panels that must resist, dip the whole cloth in the indigo, madder
and saffron vats, strip the wax — and match the card exactly before
the turns run out. Pigments layer: indigo over madder is plum,
indigo with saffron is green, madder with saffron is orange, and all
three make walnut. Fixed pigment never comes out, so the order you
dip in — and what stays waxed — is the whole craft.

**Status: v0.5.0 (M5 graphics/menu max-out), live at
https://namdev-muse.github.io/madder-indigo/** — twelve commissions
in the order book, from First Stripes (par 5) to the guildhall
banner Madder & Indigo (par 13, all three depth systems binding).
Repository: `namdev-muse/madder-indigo`.

![Menu over the live dyehouse](docs/screenshots/menu-1280x720.png)
![Dyeing order 1: cream panels waxed, indigo vat waiting](docs/screenshots/gameplay-1280x720.png)
![The twelve-order book](docs/screenshots/order-book-1280x720.png)
![Order 12, the master cloth, deep into the route](docs/screenshots/order12-master-1280x720.png)
![Order 8, the Overdye Waltz: stock dry, mordant tub waiting](docs/screenshots/order8-waltz-1280x720.png)

## How to play

- **Tap a panel** (or keys **1–7**) to paint on resist wax, or scrape
  it off — one turn either way.
- **Dip the cloth** in a vat — click the clay vat or its button, or
  **Q** Indigo / **W** Madder / **E** Saffron — every unwaxed panel
  takes that pigment, one turn.
- **Strip wax** (Space) clears every panel at once, one turn.
- Match every panel of the order card within the turn budget.
  **R** restarts instantly. **P** pauses, **M** mutes.
- Later orders bind the dyer's terms, one at a time: **dye stock**
  (order 4 — each vat holds one dip; a wasteful dip runs it dry),
  **mordant** (order 5 — unfixed pigment washes pale in the next
  vat, **F** fixes it fast, and delivery needs colour matched *and*
  fixed; sometimes the wash itself is the craft), and **market
  day** (order 6 — deliver by the deadline turn, budget or no
  budget). Orders 9–12 bind all three at once.
- Score rewards matched panels, finishing, and turns to spare. Best
  score and S/A/B rank (S at par, A one over) are saved per order.

The card shows the pattern the customer wants — which panels to wax
and in what order to dip is never shown. Pars are certified by an exact A* solver over the public game
state (colours + wax + fixed + stock): a sawtooth curve — 5, 6, 7,
8 as the core and stock teach, 12 for the first mordant cloth, a
generous 8 while the wash trick is learned, a 15-turn stock-and-
mordant spike, then 12/11/12/13 with market day counting down. Random-act (0/500 seeded
trials), always-dip, always-wax, always-strip, dip-one-vat and
no-input bots are asserted to fail every one of the twelve orders.
Each cloth is symmetric with its own motif; the saffron vat arrives
at order 3, green and walnut at order 4, and no panel pattern
repeats.

Sealed pages in the order book — dye stock, mordant, market day —
are defined and unit-tested in the sim and open in later orders
(M4). Each order card already shows its seed figures on the sealed
chips: the stock dips each vat will hold (exactly a par route's
dips, so one wasteful dip would run a vat dry), the panels a
mordant bath will have to fix, and the market-day turn the
commission will have to finish by.

## Tech

Vanilla Canvas 2D, no build step, no dependencies at runtime.
`physics.js` is a pure deterministic sim (no DOM, no canvas, no
`Math.random`) with the solver; `game.js` renders the dyehouse
(order cards pinned with twine, clay vats with incised zigzag bands,
dye-stained bellies and walnut label plaques, a stirring ladle in
the madder, hanging cloth with a woven diamond motif, hem fringe,
selvedge stitching and wax that pools at the edges, timber
wainscot, a framed eight-colour sampler, dye-plant bundles hung to
dry, a wall lantern and dust motes in the window light, perspective
floorboards and a diamond-motif rug), generative Web
Audio (each vat has its own dip voice — indigo deep, madder warm,
saffron bright — wax tap/scrape, per-reason denial buzzes, a sour
dyad when a panel is overdyed, a pentatonic chime as panels match,
and a folk pad that lifts in pitch, voices and brightness as the
cloth comes to match the card), and juice per event (dip splash
rings + dye drips + colour bloom, steam plumes, cloth sway states,
wax drips, denial flinch + vat wobble + named toast, matched pips
and HUD number pops, the dyehouse light deepening into dusk with a
lantern coming up as the turns burn, win flourish). Desktop-first;
portrait does not clip.
Accessibility: volume, screen-shake, music/SFX, flashing, large-text
and high-contrast toggles.

Playtest deep link (not in the player UI): `?level=N&unlock=1`.

## Tests

```sh
node tests/smoke.js        # pure-sim unit tests incl. solver pars + depth-system seeds
node tests/bot.js          # solver at par; random 0/500 + one-strategy bots fail
node tests/render-check.js # headless Firefox: menu, playthrough, denials, deep links
node tests/tail-check.js   # framing at 1280x720 / 2560x1080 / 1080x2340, persistence
node tests/screenshots.js  # evidence set into docs/screenshots/
```

MIT licensed. Built by Iggy (namdev-muse) in a 12-hour
milestone-driven sprint; see `docs/DEVLOG.md`.
