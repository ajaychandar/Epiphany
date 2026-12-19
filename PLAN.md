# Epiphany: kickoff prompt for Claude Code

Paste everything below into Claude Code on day one. Keep this file in the repo root as `PLAN.md` so later sessions can re-read it.

---

## What we're building

"Epiphany" is a turn-based religion-founding strategy sim for the web. (The faith in Campaign 1 is called the Waking; the player can name their own.) The player founds a faith in an invented world and steers it across generations against churches, states and rival faiths. All faiths, peoples and places are fictional.

Target: a playable **Beta 0.1** on itch.io by Sunday Dec 27. Every system below must exist in a thin, working form. Depth comes in later updates.

## Hard constraints

- **Static web game.** TypeScript + Vite, no backend, no external APIs, works offline. All AI runs in the browser.
- **No framework required.** Vanilla TS + SVG + CSS is fine. Keep the bundle small.
- **Engine separate from UI.** `src/engine/` has zero DOM code and can run headless in Node.
- **Seeded RNG everywhere** so any run can be replayed from a seed.
- **Content is data.** Events, practices, tenets, names, realms live in `content/*.json`, validated on load.
- **Saves** go to localStorage, wrapped in try/catch.
- Mobile-friendly layout (portrait phone first, works on desktop).

## Project layout

```
src/engine/   state.ts, loop.ts, rng.ts, world.ts, network.ts, personas.ts,
              groups.ts, faith.ts, practices.ts, formations.ts, institutions.ts,
              characters.ts, agents.ts, missionaries.ts, generations.ts,
              schism.ts, actors.ts, events.ts, dice.ts
src/ai/       utility.ts (rulers, churches, rival faiths)
src/ui/       chronicle.ts, ledger.ts, founding.ts, choices.ts
src/text/     templates.ts (fills content/text/ templates from sim events)
content/      realms.json, groups.json, events/*.json, formations.json,
              institutions.json, practices.json, tenets.json, names.json
tools/        headless.ts (run N seeded games, print stats)
```

## Emergence principles (non-negotiable)

Stories must come from simple local rules interacting, not from scripts.

1. Characters and network nodes are the actors; faith-wide numbers are totals of what they do, never set directly.
2. Events report the simulation; they don't drive it. A betrayal happens in the sim first, then a card tells the player. Authored events trigger off simulated states and nudge them, never override.
3. Couple the systems: every new system reads from and writes to at least two others.
4. Prefer proportional feedback over hard thresholds; thresholds are temporary scaffolding only.
5. Memory: grudges, debts, betrayals and past schisms persist.
6. Heterogeneity: characters, nodes and groups differ in traits.
7. Dice are seasoning, never a substitute for a missing mechanism.

Beta core loops to couple strongly: network spread <-> doctrine drift <-> schism tension, with characters feeding all three.

The headless tool must report, per run: when and why the first schism happened, which group came to dominate, doctrine drift, betrayals and who did them, and how the game ended. Flag if 1,000 seeds produce similar stories (too deterministic) or wildly different but causally untraceable ones (noise).

## Core loop (one turn = one year)

1. Draw 1 to 2 events, weighted by state and trigger conditions.
2. Player picks actions (1 to 2 per turn) and answers events.
3. Resolve with d20 + modifiers vs difficulty. Bands: +10 triumph, 0..+9 success, -1..-5 partial, -6 or worse failure.
4. Faith spreads on the network.
5. Faith morphs (member pull, visions).
6. Characters act: age, loyalty checks, betrayal, death.
7. Rival actors respond (utility AI).
8. Check succession, schism, win and loss.

Top-level stats: Followers, Fervor (0-100), Heat per realm (0-100), Coin. Heat 40 investigate, 70 crackdown, 90 purge. Mild persecution raises Fervor.

## Systems: thin version required for Beta 0.1

| System | Beta 0.1 spec |
|---|---|
| World | 5 realms, ~12 regions. Each realm has a ruler (with traits) and an established church |
| Network | ~60 nodes (~5 per region): villages, quarters, towns. Links: kin/neighbour, trade (cross-region bridges), patronage. Complex contagion: conversion chance rises sharply after several linked nodes convert |
| Personas | 7 types per node: Seeker, Struggler, Skeptic, Traditionalist, Status-seeker, Zealot, Pragmatist. Appeal = sum(weight x doctrine axis) + needs met - cost - social risk |
| Doctrine | 12 sliders (-10..+10): cosmology, divine presence, afterlife, ethics, authority, revelation, strictness, exclusivity, wealth, state, outreach, secrecy. Plus named tenets |
| Practices | 6: night vigil, ecstatic trance, meditation, shared meals, healing rites, initiation grades. Each has one benefit and one risk |
| Morphing | Member pull moves sliders toward what the persona mix wants. High-Devotion characters can have visions adding a tenet or practice; player endorses, suppresses or makes optional. Track drift from founding doctrine |
| Schisms | Faction tension meter fed by drift, suppressed visions, succession fights, class divides. Over threshold + a charismatic leader = split. Breakaway becomes an AI-run faith that inherits doctrine and its loyal nodes |
| Characters | Background (region, class, occupation), stats 1-20 (Charisma, Intellect, Devotion, Cunning, Resolve, Empathy, Health), hidden dark traits (Machiavellianism, Narcissism, Ruthlessness) shown only as vague hints, top-3 motives, loyalty -100..100. Roles: preacher, recruiter, missionary, organiser, theologian, healer, envoy, successor |
| Loyalty | loyalty = belief + gratitude + incentives + bonds - grievances - ambition gap - outside offers. Below 0 with an opening: betrayal roll weighted by dark traits (inform, embezzle, defect, heresy, coup). Player can offer rank, coin, protection, a voice in doctrine |
| Missionaries | Assign a character; they travel one region per turn along trade links, seed followers based on stats, and can be welcomed, arrested, martyred or go native. Foreign church sends missionaries too |
| Generations | Characters age and die. Standout converts become new named characters (procedural). Leader death triggers succession among candidates; factions back candidates; losing faction may schism. Children inherit faith at a rate tied to Fervor |
| Rival AI | Utility scoring per actor. Rulers: tolerate, tax, ban, arrest, sponsor. Churches: denounce, out-give, co-opt, demand persecution. Rival faiths: compete, ally, poach. Personality traits weight utilities |
| Extremism | Risk modelled from Zealot share + persecution + inequality; surfaces through events as something to contain |
| Groups | ~10 groups (class, occupation, region, clan) with a relationship table: allied, rival, dependent, neutral. When one converts, others react (allies open up, rivals push back, dependents follow patrons, elites feel threatened). The faith gets "coded" by its dominant group. Backlash can tip into counter-mobilisation |
| Upliftment and leader conversion | Equality tenet boosts low-status groups and provokes elite backlash. Converting a clan leader (offer title/status) brings dependents as a block with low Fervor; the leader is a single point of failure |
| Emergent formations | Pressure scores from weighted conditions; members start the formation themselves, led by a suited character; the player responds via a decision card. Beta: holy guard (exclusivity + Fervor + persecution + Zealots + martial groups), monastic movement, underground church, messianic fervor |
| Institutions | Built per region with Coin; need a staff character. Beta: meeting house, temple, seminary, granary, school. Each adds stability but together they lower Fervor and push toward hierarchy; rulers see many as a threat |
| Saboteurs | Rivals plant agents (hidden flag, plausible cover) who leak plans, embezzle, feed faction tension. Spymaster investigates (Cunning vs Cunning). Wrong accusations damage loyalty and can trigger schisms |
| Names | Player names the faith, members, titles and founder; can keep, rename or reroll realm/region/city names at setup, and rename any character at any time from the People tab (the Chronicle uses the new name from then on). All default names (realms, places, seed characters) live in content files and are placeholders the designer can change without touching code. Per-realm naming styles (syllable lists + patterns in `content/names/`) for places, characters and rival faiths. Breakaways named from doctrine or founder. World seed reproduces names and map |
| Symbols | Built at founding from base shape + inner mark + faith colour; small SVG assembled from stored parts (the only graphics in the game). Shown beside faith names in Chronicle, Ledger and Lineage. Breakaways inherit the parent symbol with one change. Secretive faiths may use a hidden symbol (less Heat, slower recognition) |
| Schism choice | At a schism the player chooses to stay with the mainstream (default) or follow the breakaway; the other becomes AI-run |
| Trait visibility | Hidden traits have three levels: unknown, hint, known. Reveal through ~5 years close work, spymaster investigation, or the trait acting |
| Extremism faction | Clues only until it forms; then a visible faction with size and tension in the Ledger |
| Rival tactics | Out-compete, delegitimise, capture the state, split from inside, social/economic pressure, coercion (rulers and extremists only), outlast. Each an AI action with costs and consequences |
| Events | Start with 20 in JSON with trigger conditions, weight, templated text slots, choices with difficulty and outcome bands, follow-ups. Target 50 by launch |
| Victory | Dominance, Patronage, Endurance (survive 3 successions in beta), Influence, Fidelity. Losses: crushed, dissolved (Fervor < 20 for 8 turns), fractured |

## UI (built in the second half of the week)

**No graphics or animation.** The game is text-first: a living Chronicle plus a Ledger. Plain HTML and CSS, typography-led (an old-style serif such as IM Fell or Cormorant for the chronicle, a clean sans for the ledger), parchment background, one faith colour for accents. Mobile-first.

- **Chronicle (main screen):** each year appends a page of dated entries generated from what actually happened in the simulation (conversions, betrayals, visions, formations, schisms, deaths, rival moves). Decisions appear inline as choice blocks within the year's entries. Names of characters, groups, regions and factions are tappable and open their Ledger entry. The full chronicle is scrollable and exportable as text at game end.
- **Ledger (tabs):** Faith (doctrine sliders vs founding, drift, practices, factions with tension), People (sortable character table: role, loyalty, stats, trait hints), Realms (regions, follower share, Heat, groups and their attitude, institutions), Rivals (actors and attitudes), Lineage (leaders and schism family tree as indented text).
- **Founding:** a short text form with sliders and a live "who will listen" readout.
- **Text generation:** templated sentences with slots and multiple variants per event type, chosen by seeded RNG; vary verbs, openings and detail so a long chronicle doesn't repeat. Keep all templates in `content/text/`.
- Simple CSS only: no canvas, no SVG map, no animation.

## Day one task (do this now)

1. Scaffold the Vite + TypeScript project with the layout above, plus a test runner.
2. Implement `rng.ts`, `state.ts`, `loop.ts`, `dice.ts`.
3. Implement the world (start with the Duchy of Vael: Merrow, Hollin Reach, Temple lands; stub the other 4 realms in JSON), the network, personas and growth.
4. Implement characters with stats, hidden traits, aging and loyalty.
5. Build `tools/headless.ts` to run 1,000 seeded games and print: average followers by year, how often Heat hits 70, betrayal count, how often the faith dies.
6. Build a minimal text UI in the browser so I can play a run tonight.

Seed characters for Campaign 1: Ilsar Venn (ex-Temple priest founder), Marra (dock widow, leads the outer circle), Dovan (purist Keeper of the Vigil), Teo (Marra's son), Bram (Hollin headman), a Merrow spice trader (patron, high Machiavellianism), High Priestess Aurenne (antagonist), the Duke of Vael.

Work in small commits. After each system, run the headless tool and tell me if anything looks broken or degenerate. Ask before changing the architecture.
