# Epiphany

A text-first, turn-based religion-founding strategy sim for the web. Static site, no backend, no network calls, works offline. See `PLAN.md` for the brief and `docs/design-doc.txt` for the design doc.

## Run

```
npm install
npm run dev          # play in the browser
npm test             # unit tests
npm run typecheck    # includes a DOM-free check of src/engine, src/ai, src/text
npm run build        # static build in dist/ (zip it for itch.io)
npm run headless -- --runs 1000 --years 40                 # Campaign 1 balance report
npm run headless -- --runs 200 --years 200 --length long   # the 200-year chronicle
npm run headless -- --runs 1 --seed abc --verbose          # one run, full chronicle
```

Headless flags: `--path endurance|dominance|patronage|influence|fidelity|mixed`, `--length campaign1|long`.

## Layout

- `src/engine/`: the simulation (no DOM). `loop.ts` runs one year; systems are in their own files.
- `src/ai/`: `utility.ts` (AI-run rival movements), `autoplayer.ts` (headless and "Suggest" player).
- `src/text/`: chronicle templates from `content/text/`.
- `src/ui/`: Chronicle, Ledger, founding screen, choices.
- `content/`: every name, number and template a designer should edit. Validated on load.
