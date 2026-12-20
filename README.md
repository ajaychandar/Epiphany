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

Headless flags: `--path endurance|dominance|patronage|influence|fidelity|mixed`, `--length campaign1|long`, `--control open|moderate|high|mixed` (how much control the autoplayer's leadership reaches for).

Playtest build: every push to the development branch is built by `.github/workflows/pages.yml` and published to the `gh-pages` branch. Turn it on once in the repository's Settings → Pages → "Deploy from a branch" → `gh-pages` / root; the game is then at https://ajaychandar.github.io/Epiphany/.

## Names

At founding you can name the faith and its members, or press **Suggest a name**. **Names of people and places** gives the world one of six sets of names: invented (the original Vael Basin), South Asia, East Asia, North America, South America or Europe. Each realm takes a different regional style within the set (for example Hindustani, Tamil, Bengali, Punjabi and Marathi). Realms, regions, towns, characters and their titles are all renamed from the seed, so the same seed and set always give the same names. Characters keep their gender, and descriptive places such as "the Docks" keep their names. The lists live in `content/cultures.json`.

## Reading the world

In the Realms tab, each region opens into **Towns and people**: each town's size, classes, what kinds of people mostly live there, faith shares, hunger and fear, who would be drawn to the faith and who is wary, and the named people who live there. When a ruler is uneasy, **What you can do about this court** lists the responses that address what is actually worrying it.

## Economy

`src/engine/economy.ts`. Members give by their means, the faith's strictness and their fervor, but the treasury only collects from as many followers as organisers and institutions can reach; past that, growth brings in less and less. A bigger faith costs more to keep (care of the flock per 1,000 followers, stipends for people in roles; unpaid, fervor and goodwill suffer). Alms scale with the region, retreats with the flock, gifts at court with the favour already won. Hoards above 200 coin leak, and rulers levy a rich faith harder. "Give everything" multiplies tithes. Every coin change goes through `coinFlow`, and the Faith tab shows last year's accounts.

## Control (after Janja Lalich)

Practices (`content/practices.json`) add points to the four dimensions Lalich uses to describe high-control groups in *Bounded Choice* (2004): charismatic authority, transcendent belief, systems of control and systems of influence. Their total is the faith's Control. It holds members (exit costs), raises fervor and deters betrayal, but outsiders recoil, rulers see a cult, members carry hidden Strain, the loyalty you see becomes performed, and ex-members testify. Heavy strain plus a shock (the leader's death, a testimony, terror) breaks into an exodus. Hearing grievances and abandoning practices let the pressure out at the cost of some departures.

High control is a strategy, not only a trap. Outsiders react to what is *known* (notoriety), not to the real grip, so a quiet cult recruits freely. Fervent members of a total cause recruit on their own, hold through purges, resist poaching and talk less under arrest. Renewal retreats let strain out without opening the door, courting the ruler turns coin into protection, and anointing an heir carries the charisma across a succession. Against an open faith it grows somewhat smaller, with the highest fervor and fewest schisms and betrayals. It is the riskiest path: notoriety, rulers' hostility and exodus when strain finds a crack. Model: `src/engine/control.ts`; yearly step and actions: `src/engine/practices.ts`.

**Cohesion.** A faith that meets, votes, works and gives as one is weighed as if it were larger. Cohesion is about ×1 for an open faith and ×2 or more under heavy control. It rises with Control past 20 and is scaled by fervor, since control over the half-hearted holds nothing together. It works in five places:
- **Patronage:** the share a ruler sees is share × cohesion.
- **Influence:** elite members count × cohesion.
- **Dominance:** a region is held with a majority, or with a disciplined bloc of at least 30% whose share × cohesion passes 50%.
- **Becoming the custom:** a disciplined bloc tips a town as if it were that much larger.
- **Succession:** fewer close rivals contest, and the movement falls in line behind an anointed heir. An unplanned death is still a crisis.

**Front organisations.** "Found a front organisation" sets up a charity, study circle or business that recruits for the faith under another name. It costs coin to found, scaled to the region's size, plus yearly upkeep; at most 4 can run at once. Each front adds steady recruiting and charity in its region. People there meet the friendly front, not the group, so control and notoriety put off only half as many. Each year a front may be exposed as deceptive recruitment, which is likelier with notoriety and Heat above 50 and rarer under a secretive doctrine. Exposure closes it and adds notoriety and Heat. An open faith has little to hide, so fronts do most for a controlling one, and they give the coin from "give everything" somewhere to go. Model: `src/engine/fronts.ts`.

## Doctrine drift

The faith changes under you. Every year each movement's doctrine moves toward what its members want: each persona pulls the axes it cares about (`content/personas.json` weights), committed members count more, and so does anyone given *a voice in doctrine*. The members who join pull the doctrine, which changes who joins next. A faith that softens its demands draws lukewarm converts and can fade into folk custom.

Hold on the creed resists the pull: a closed belief system and the leader's word (the control dimensions), a theologian, seminaries, and a closed canon. Ongoing prophecy keeps doctrine fluid. Devout members resent drift past 12%, which feeds betrayal and heresy. Two leadership acts: *call a council to restate the creed* (pulls back toward the founding; those who liked the new ways are slighted) and *bless the new ways* (moves with the members; fervor up, purists slighted). Drift matters for the Fidelity victory (stay under 30%). Chronicle phrases for each axis live in `content/doctrine.json`. 
**Visions.** A devout member (Devotion 14+) of a faith with mystical practices (vigil, meditation, fasting) or ongoing prophecy may see a vision: a named tenet that moves one doctrine axis the seer's way, or a call to take up a practice. Answer it for free: *endorse* (it becomes teaching, the seer a prophet with a voice in doctrine, fervor rises), *make optional* (a gentler change) or *suppress*. Left unanswered for two years, it spreads anyway. Purists welcome a vision that leads back to the founding and resent one that leads away. A silenced prophet keeps believing: they may hold separate gatherings (a warning), then walk out and found a breakaway. A voice in doctrine heals the rift; hearing grievances brings the gatherings back in for a while. Watchful groups and a closed canon make silence cheaper. Tenet wording lives in `content/visions.json`.

**Becoming the custom.** Once a movement holds more than about a third of a place, joining it becomes what respectable people do: the established church's home advantage with Traditionalists, Status-seekers and Pragmatists passes to it, fully at 70%. This is what makes Dominance (a majority in 60% of regions) reachable.

## Regional variants

In each region the faith is practised a little differently. Each year the local practice drifts toward what that region's members want, and absorbs 30% of the local church's teaching (syncretism). Distance from the leader's seat speeds the drift; the hold on the creed, nearness to the seat and named preachers or theologians working there slow it. Past 12% apart, a region is a variant ("the Merrow Waking"). Its tension builds with the gap and with how much of the faith lives there. At 60, warning signs appear (local synods, titles); at 100, with a charismatic local to lead, the region breaks away as its own faith, taking most of its followers.

Two answers: *send a visitor to bring a region back into line* (coin; pulls the practice back, eases tension, locals resent it) or *recognise a regional variant* (tension eases and builds at half rate, but each recognised variant loosens the hold on the creed and pulls the whole faith's doctrine toward it). Locals judge the faith, and members their loyalty, by the practice where they live. Sprawling faiths fragment; small, tightly held ones barely vary.

### Sister and hostile breakaways

How a region was treated decides what it becomes when it leaves. Each region holds a **grievance** against the leadership:
- it rises when a visitor comes to correct it (more if the visit fails), when a seer there is silenced, and each year its warning signs go unheard;
- it fades with time, and faster if the region was recognised.

At the split, a recognised region with little grievance leaves as a **sister church**; one corrected, silenced and ignored leaves **hostile**. Other breakaways start from why they left: heresy 60, revelation 55, succession 50.

Hostility (0–100) then moves. Faiths competing for the same towns sour, sisters only slowly. Otherwise relations cool over time, and **Make peace with a breakaway** sends gifts and a delegation to cool them faster.
- **A sister church** (30 or less) stops poaching and courting our people. Where it is strong, it draws off some of the ruler's attention.
- **A hostile faith** (65 or more) denounces us to the authorities, claims to be the true faith in our towns (stealing converts and draining fervor), and at 75+ may send zealots. Zealots make martyrs of our people and bring Heat on their own house.

After 25 years, any breakaway drifts toward what its own people want. Once it is 20% from our doctrine it takes a new name: an independent religion. Model: `src/engine/kin.ts`.

## Long-game victory paths

The 200-year chronicle's paths are meant to be earned, not waited out:

- **Patronage:** win a ruler's favour (95+) with 25% of the realm, then keep them won over for 15 years (2 in Campaign 1). The church's grudge grows through the courtship and lobbies against you. A ruler devout in the established church can't be fully won (favour capped at 100 − 5 × (Devotion − 8)), and a new ruler halves your favour, so each court is won again.
- **Endurance:** 9 successions weathered whole (3 in Campaign 1): a clean handover (accepted, no interregnum, not a coup) that leaves fervor at 45+ and keeps three-quarters of the faithful of five years before.
- **Influence:** each realm's influence settles toward a level set by the share of its elite who belong, schools, endorsed tenets and a visible presence; Heat pushes it back. Reach 100 in 3 realms.
- **Fidelity:** 20% of the world while drift stays under 20%.
- **Dominance:** a majority in 60% of regions (see *becoming the custom*).
- **State capture:** take a realm's state from within, then hold it for 12 years (3 in Campaign 1). See below.

### State capture

Instead of winning the people or the ruler, the faith fills a court with its own. Each realm has a hidden **grip on the court** (0–100, shown under Realms) that settles toward a level set by:
- envoys placed there, by their Charisma and Cunning;
- the share of the realm's elite who belong (capped, because believers in office vote as a bloc only so far);
- the faith's discipline, which scales the total: secrecy, control and a throne-friendly doctrine. A believer on the throne adds a large fixed amount. High Heat drags grip down.

An organised faction (one with envoys at court) can be found out. Being found out raises Heat, damages trust, gets an envoy arrested and halves the grip.

From a grip of 50, a dead ruler's heir may be one of ours. From 60, **Seize the throne** sets our ablest person at court against the ruler. Success crowns them and alarms every other court. Failure kills the claimant, gets the other envoys arrested and wipes out the grip.

A believing ruler sponsors the faith, but the church plots against them every year (harder the deeper its grudge). The years count only while the grip stays at 60 or more. The path suits small, disciplined faiths: it needs no mass membership, but it is the riskiest way to win. Tuning is in `CAPTURE` in `src/engine/capture.ts`.

Parameters live in `content/campaign1.json` under `victoryPaths`.

## Events and aims

Each year the deck may deal an authored event (about 30 in `content/events/*.json`: famine, plague, fire, warrants, raids, informers, scandals, defections, patron offers and demands, disputations, kin raids, prophecies and failed prophecies, miracles, relics, succession and schism warnings, strain). A record holds trigger conditions, a weight that rises with how well the state matches, slotted text, and 2 to 4 choices. A choice can cost coin and roll d20 + the stat of a named role (the best-fitting preacher, healer, organiser...) against a difficulty; the result band (triumph, success, partial, failure) picks the outcome, which nudges the simulation and may queue a follow-up or set a scenario aim ("feed the home region through the famine", "survive the warrant"). Answering is free; an event left alone takes its default after two years. Events report and nudge; they never override the simulation. Add events by adding records; the loader validates them.

## Groups, upliftment and leader conversion

Everyone belongs to one of ten groups (`content/groups.json`): a class in town or in the country, each with a standing in the old order and a relationship table (allied, rival, dependent). One formula sets how each group feels about the faith: its own conversion, allies warming and rivals pushing back as other groups convert, dependents following their patrons either way, an equality tenet (flat authority) pleasing the low and threatening the high, and upliftment promises kept or broken. Mood feeds each node's appeal. The group that is over-represented among us **codes** the faith ("seen as: a tenants' faith"), helping with its allies and hurting with its rivals. Past a threshold a hostile, well-placed group **counter-mobilises** (rallies to the church, radicalises, or backs a rival movement).

**Upliftment** (an action, 20 coin) gives a low-status group a seat in the circle and mutual aid; schools, granaries, meeting houses and shared meals keep the promise, and a broken one breeds disillusion. The powerful take it as a threat.

**Leader conversion:** each region has notables (a village headman or steward, a guild master). Court one with a title, an inner-circle seat or recognition as protector; if they come, their dependents follow along patronage and kin links as a block of nominal converts with little fervor. The block leaves with them if they die or are offended; special status angers purists in a flat faith and rulers dislike a risen leader.

**Connectors:** a well-linked person (many ties in their town, high charisma) carries the word further when preaching or recruiting, and is marked in the People ledger.

## Emergent formations and the extremist wing

Members start movements of their own when conditions build up. Each formation (`content/formations.json`: holy guard, monastic movement, underground church, messianic fervor) has a **pressure score** fed by weighted measures (exclusivity, fervor, persecution, zealot share, famine, mystics, secrecy, and others), so different combinations can reach it. Pressure builds over years; past a formation's level a member whose traits suit it starts it and a **decision card** asks how to answer (sanction, limit, disband, hand to a ruler; embrace, rein in, harness; and so on). The answer settles it into a persistent **state** with yearly effects (Heat, fervor, doctrine drift, growth) and sometimes a yearly risk that its leader breaks away with part of the faith. The same answer plays out differently by circumstance.

The **extremist wing** is a risk, not a tactic: its strength grows from the zealot share, persecution and inequality, and decays slowly. Past 25 it declares itself and a card asks you to contain, concede to, expel or ignore it. Left to grow it strikes (Heat and notoriety), and past 80 it splits away as a hostile faith. Disbanding the guard or suppressing a messiah feeds it. It shows in the Faith ledger under "Forming among us".

## Missionaries

Give someone the missionary role, then post them to a region: they travel one region a year along trade links, then seed followers in its largest town each year (more with Resolve, Charisma and Health). Each year on station the mission is welcomed, rebuffed, or worse: failures raise Heat, may get them arrested, and in a hot realm may kill them. Foreign rulers treat a mission as interference (trust and favour slip), and a missionary who never takes root among strangers may go native. This is the way into a realm where you have no followers. Foreign churches send missionaries too (the Corsin Empire, set by `missions` in `content/realms.json`): they fund alms and schools in the target region, win its elite, report on you and halve the seeding of any mission of yours there.

## Layout

- `src/engine/`: the simulation (no DOM). `loop.ts` runs one year; systems are in their own files.
- `src/ai/`: `utility.ts` (AI-run rival movements), `autoplayer.ts` (headless and "Suggest" player).
- `src/text/`: chronicle templates from `content/text/`.
- `src/ui/`: Chronicle, Ledger, founding screen, choices.
- `content/`: every name, number and template a designer should edit. Validated on load.

### The divine king

"Proclaim the ruler divine" (30 coin) is a bid for patronage. It needs 100 followers in the realm and the ruler's favour at 20 or more. A success lifts favour, trust and Heat relief, and tops favour up each year while that ruler lives. The price is lost fervor among the devout, yearly strain, a growing grudge from the established church, and a creed that bends toward the crown. A failure is taken for blasphemy. A new ruler ends the cult and the old devotion sours (favour falls). A missionary on station in a notable's region can now make the approach when courting that notable, using their Charisma and connector score if those beat the leader's.

### The schism choice

When a breakaway (from a contested succession, a heresy, a revelation or a regional variant) takes at least 8% of the faith, the leadership is asked once, as a free answer: **stay** with the old faith (the breakaway becomes a rival, or a sister if peace is made), or **follow** the breakaway. Following hands control to the breakaway under its leader, with its doctrine and only the members who go along; the old church becomes an AI-run rival that remembers. Left alone for two years, the choice settles as "stay". Not yet built: the tension meter that builds before a schism.

### Denounce and slander

Two actions against a rival faith at a court where it has a foothold (10 coin each). **Denounce** reports what is true (the rival's Heat, notoriety or strain) and needs something real to report. **Slander** invents or inflates a charge: it works against anyone and bites harder, but may be traced home, which costs Heat, notoriety, strain, honest members' faith, the target's goodwill and perhaps the envoy's freedom. The odds shown in the builder come from the envoy's cunning and the ruler's trust in the target.

### Earning coin

Coin comes from tithes (members' means, fervor and strictness, limited by how many organisers and institutions can collect), organisers, patrons, **freewill offerings** (every town with a congregation of 30+ passes the plate, a small steady income that keeps a young faith alive), and **"Take up a collection"**: a one-action burst of coin that grows with flock size and fervor, costs a little fervor, and yields about a third as much if repeated within three years.

### Symbols

Every faith has a symbol: one of seven shapes (circle, ring, triangle, square, diamond, crescent, star) holding one of nine marks (eye, flame, wave, key, hand, tree, dot, line, open door), drawn in the faith's colour as an inline SVG. You choose yours on the founding screen, with a live preview. A breakaway keeps its parent's symbol with one change (the shape or the mark), so the lineage shows its kin at a glance. A faith whose creed leans to mysteries (Secrecy 5 or more) keeps its symbol veiled: others see a dashed outline, while you still see your own. Symbols show in the header, the share-of-world bars, the rivals list and the lineage tree.

### The covert wing

Once the extremist wing has formed (strength 15 or more, with a free leader), **"Send the hard men against a rival"** (15 coin) points it at another faith with followers in a region: break up their gathering (thins their congregation and fervor) or strike at their leader (kills them; the rival names another and turns into an enemy for good). Nothing is signed. The leadership carries a hidden **exposure** instead (shown only as quiet, a few suspect, whispers, dangerous): each strike adds to it, a clumsy one adds a lot and costs the wing's man his freedom, a cunning go-between takes some off, and it fades slowly. At a high level the court connects the violence to us all at once (Heat, notoriety, trust, strain, honest members' faith), and the wing knows what it holds over you. Every blow risks a martyr, violence feeds the wing, and the devout notice who goes out at night. **"Publicly disown the extremist wing"** (free) halves exposure and weakens the wing, but may split it away. The autoplayer never uses either.

### Households

**Belonging** is a need like hunger: the quarters of towns and cities are full of young people with no partner or kin, and they drift to whoever offers a place. A faith meets it through its *fellowship* (shared meals, confession circles, vigils, a meeting house, a festival; "leave the world behind" cuts it), and churches offer parish life. **"Hold a feast and matchmaking"** (12 coin) lifts fellowship in a region for three years and matches a couple of members. A "young men with nowhere to go" event asks how to answer. **Named members marry**, mostly within the faith; a spouse of another faith pulls at a member's belief unless they convert. Couples have children, who come of age at 16 as members or are lost to the church, by how devout the parents were and whether the faith runs a school. Each year a slice of every flock is replaced by newborns who keep the faith by fervor and schooling.

### Rites, fees, decrees and degrees

Besides tithes, a faith is paid for its ceremonies. Each of **weddings, namings of children, funerals and blessings** happens to members at population rates, and the leadership sets a price level for each with "Set the price of a ceremony": free, a customary offering (the default for the first three), a fixed fee, or premium. Richer and more devout members pay more, and income is limited, like tithes, by how many organisers and halls can collect. Fixed and especially premium fees are felt by the poor (fervor falls where they live, strain and notoriety rise, and at premium prices the poorest drift to the old church); free rites earn goodwill. **Household decrees** ("Decree on marriage and children"): encourage early marriage (marriage from fifteen; more weddings, births and rites paid, but strain, notoriety and Heat), arranged matches, dedication of every newborn (more children keep the faith), or marriage only within the faith. **Degrees of initiation** (needs the Initiation practice): each one members pay to enter, the devout and the well-off ascend, the poor are left outside and resent it, and every degree is another secret to keep. The autoplayer sets fees and opens degrees but never issues decrees.

### Lifetime value

**Lifetime value** is what a person, household or community will bring the faith over the years ahead, counted three ways that do not convert: **coin** (their giving, the rites they pay for, any role's income), **devotion** (the conviction and example they carry, in devotion-years) and **people won over** (their ties, charisma and role). It is shown for every member (the Worth column in People, with a tooltip), for every married household (counting children and the children still to come) and for every town (under "Worth over the years ahead" in the town detail). It is an estimate from the current state, discounted and weighted by age, health, loyalty, fervor and ties; it changes nothing by itself. It tells you whom to keep and reward, which families to bind, and where to invest.

### Names, a new world, and changing aim

The faith's name (in the header), each realm, region and town can be **renamed** with the small rename links. On the founding screen, **"Roll a new world"** re-draws the names and places before you begin. Once per chronicle, **"Change the faith's aim"** (40 coin) switches the victory path; the faithful are unsettled and the new aim starts from whatever you have already built.

### Rival pacts, mergers, revival and doubt

When one movement runs far ahead (30% of all followers), two lesser rivals may **swear a pact**: they poach each other's members far less, denounce us to rulers with more force, and the pact lapses after fourteen years or when one fades. **"Merge a sister church back into ours"** (30 coin) takes in a friendly breakaway: its people and leaders become ours and our teaching moves a quarter of the way toward theirs, at some strain. A rival that has died out may **revive** years later: a few gather again in an old town under a new voice. **Secularisation** is a very slow change in who lives in each town: where bellies are full and schools are open, a few traditionalists and zealots become sceptics. It is tuned so that it nudges long games without deciding them.

### Music

The footer has **Music: off/on**: a quiet procedural drone with slow bell notes, made with WebAudio, so it works offline. It is off by default and only starts when you click it.

### Pressure and pacing

The chronicle leads each year with its three most important entries and folds the rest under "smaller happenings". Three scripted trials fall in years 2, 5 and 8 (a hard first winter, a rival preacher, the steward's summons). **Wariness**: each court comes to fear a faith that grows large and loud whatever it does, taxing it, seizing its houses and moving against its leaders; ease it with favour, envoys, lying low or a believer on the throne. Growth is slower than in early builds, and when one faith holds over a third of the world its rivals take a second move every other year. The Faith tab lists **every way the chronicle can end badly** with live status.
