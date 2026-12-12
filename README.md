# Madder & Indigo

A 2D dyehouse pattern puzzle. A cloth strip hangs on the line; an
order card says exactly what pattern the customer wants. Wax the
panels that must resist, dip the whole cloth in the indigo, madder
and saffron vats, strip the wax — and match the card exactly before
the turns run out. Pigments layer: indigo over madder is plum,
indigo with saffron is green, madder with saffron is orange, and all
three make walnut. Pigment never comes out, so the order you dip in
— and what stays waxed — is the whole craft.

**Status: v0.1.0 (M1 core), built locally, not yet live.** Three
teaching orders (First Stripes, Plum for the Fair, The Dyer's
Sampler). The repository and GitHub Pages site are planned at
`namdev-muse/madder-indigo` / https://namdev-muse.github.io/madder-indigo/
— that link will not work until the first milestone run creates the
repo and uploads this tree.

![Menu over the live dyehouse](docs/screenshots/menu-1280x720.png)
![Dyeing order 1: cream panels waxed, indigo vat waiting](docs/screenshots/gameplay-1280x720.png)
![Order 3, The Dyer's Sampler, two vats in](docs/screenshots/order3-sampler-1280x720.png)

## How to play

- **Tap a panel** (or keys **1–7**) to paint on resist wax, or scrape
  it off — one turn either way.
- **Dip the cloth** in a vat — click the clay vat or its button, or
  **Q** Indigo / **W** Madder / **E** Saffron — every unwaxed panel
  takes that pigment, one turn.
- **Strip wax** (Space) clears every panel at once, one turn.
- Match every panel of the order card within the turn budget.
  **R** restarts instantly; a panel dyed a colour the order never
  asked for means a fresh cloth. **P** pauses, **M** mutes.
- Score rewards matched panels, finishing, and turns to spare. Best
  score and S/A/B rank (S at par, A one over) are saved per order.

The card shows the pattern the customer wants — which panels to wax
and in what order to dip is never shown. Pars are certified by an
exact BFS solver over the public game state (orders 1–3: par 5, 9,
15; budgets 7, 11, 17), and random / one-strategy bots are asserted
to fail every order.

Sealed pages in the order book — dye stock, mordant, market day —
are defined and unit-tested in the sim and open in later orders (M4).

## Tech

Vanilla Canvas 2D, no build step, no dependencies at runtime.
`physics.js` is a pure deterministic sim (no DOM, no canvas, no
`Math.random`) with the solver; `game.js` renders the dyehouse
(order cards pinned with twine, clay vats, hanging cloth with wax
sheen and weave, window light, shelves of dye jars), generative Web
Audio (vat glug, wax tap, completion chime, folk pad), and juice per
event (dip splash + colour bloom, wax drips, denial flinch + named
toast, win flourish). Desktop-first; portrait does not clip.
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
