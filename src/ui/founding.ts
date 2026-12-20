// Founding screen: name the faith, set the doctrine, see who will listen.

import { loadContent } from '../engine/content';
import { NameGen } from '../engine/names';
import { listenReadout } from '../engine/personas';
import { Rng } from '../engine/rng';
import { AXES, type Axis, type CampaignLength, type Doctrine, type VictoryPath } from '../engine/state';
import { createGame, type NewGameOptions } from '../engine/world';
import { h, select } from './dom';
import { MARKS, MARK_LABEL, SHAPES, SHAPE_LABEL, symbolSvg, type FaithSymbol, type Mark, type Shape } from '../engine/symbols';

const AXIS_LABEL: Record<Axis, [string, string, string]> = {
  cosmology: ['Cosmology', 'No gods', 'Many gods'],
  presence: ['Divine presence', 'Distant, silent', 'Intervening'],
  afterlife: ['Afterlife', 'None', 'Judgement'],
  ethics: ['Ethics', 'Ascetic', 'Joyful, worldly'],
  authority: ['Authority', 'Flat', 'Hierarchy'],
  revelation: ['Revelation', 'Closed canon', 'Ongoing prophecy'],
  strictness: ['Strictness', 'Few demands', 'Heavy demands'],
  exclusivity: ['Exclusivity', 'Blends', 'One true path'],
  wealth: ['Wealth', 'Holy poverty', 'Prosperity'],
  state: ['State', 'Apart from power', 'Seek the throne'],
  outreach: ['Outreach', 'Closed', 'Proselytising'],
  secrecy: ['Secrecy', 'Open teaching', 'Mysteries'],
};
export { AXIS_LABEL };

export function renderFounding(root: HTMLElement, onStart: (o: NewGameOptions) => void, canContinue: boolean, onContinue: () => void) {
  const camp = loadContent().campaign;
  const doctrine: Doctrine = { ...camp.faith.doctrine };
  const opts = {
    seed: Math.random().toString(36).slice(2, 8),
    faithName: camp.faith.name,
    memberName: camp.faith.memberName,
    colour: camp.faith.colour,
  };
  let victory: VictoryPath = 'endurance';
  // The faith's mark, chosen with a live preview; it starts as one drawn from the seed.
  let symbol: FaithSymbol = { shape: SHAPES[0], mark: MARKS[0] };
  const symbolPreview = h('span', { class: 'sym-preview' });
  const drawSymbol = () => (symbolPreview.innerHTML = symbolSvg(symbol, opts.colour, 56));
  let length: CampaignLength = 'campaign1';
  let culture = 'invented';
  // A preview world to score appeal against (the home realm only), and to show its names.
  let preview = createGame({ seed: opts.seed, culture });
  const readout = h('div', { class: 'readout' });
  const lede = h('p', { class: 'lede' });
  const lengthSelect = h('span', {});
  const homeRealm = () => preview.realms.find((r) => r.id === 'vael')!;
  const homeRegion = () => preview.regions.find((r) => r.id === 'hollin')!;
  // "the Duchy of Vael" -> "Vael"; "the Thanjkottai Empire" -> "Thanjkottai".
  const placeWord = () =>
    homeRealm()
      .name.replace(/^the /, '')
      .replace(/^(Duchy|Free Cities|Kingdom) of /, '')
      .replace(/ (Empire|Clans|Coast)$/, '');
  const updateNames = () => {
    lede.textContent = `In ${homeRealm().name}, three bad harvests have emptied the granaries. In a flooded quarry in ${homeRegion().name}, a disgraced priest keeps a Vigil. Found a faith; steer it across the generations.`;
    lengthSelect.replaceChildren(
      select(
        [
          { value: 'campaign1', label: `Campaign 1: the ${placeWord()} Basin (${camp.lengths.campaign1} years)` },
          { value: 'long', label: `The long chronicle (${camp.lengths.long} years)` },
        ],
        length,
        (v) => (length = v as CampaignLength),
      ),
    );
  };
  const rebuild = () => {
    preview = createGame({ seed: opts.seed || 'seed', culture });
    updateNames();
    updateReadout();
  };

  const updateReadout = () => {
    const faith = preview.faiths.find((f) => f.isPlayer)!;
    faith.doctrine = { ...doctrine };
    const home = preview.nodes.filter((n) => preview.regions.find((r) => r.id === n.regionId)!.realmId === 'vael');
    const rows = listenReadout(preview, loadContent(), faith, home).sort((a, b) => b.delta - a.delta);
    readout.replaceChildren(
      h('h3', {}, `Who will listen in ${placeWord()}`),
      ...rows.map((r) =>
        h(
          'div',
          { class: 'listen-row' },
          h('span', { class: 'listen-label' }, r.persona),
          h('span', { class: `listen-bar ${r.delta >= 0 ? 'pos' : 'neg'}`, style: `width:${Math.min(100, Math.abs(r.delta) * 40)}%` }),
          h('span', { class: 'listen-verdict' }, r.delta > 0.3 ? 'drawn' : r.delta > 0 ? 'curious' : r.delta > -0.6 ? 'wary' : 'hostile'),
        ),
      ),
    );
  };

  const sliders = AXES.map((ax) => {
    const [label, lo, hi] = AXIS_LABEL[ax];
    const val = h('span', { class: 'slider-val' }, String(doctrine[ax]));
    const input = h('input', {
      type: 'range',
      min: -10,
      max: 10,
      step: 1,
      value: doctrine[ax],
      'aria-label': label,
      oninput: (e: Event) => {
        doctrine[ax] = Number((e.target as HTMLInputElement).value);
        val.textContent = String(doctrine[ax]);
        updateReadout();
      },
    });
    return h('label', { class: 'slider' }, h('span', { class: 'slider-name' }, label, ' ', val), input, h('span', { class: 'slider-ends' }, h('span', {}, lo), h('span', {}, hi)));
  });

  const inputs: Partial<Record<keyof typeof opts, HTMLInputElement>> = {};
  const text = (label: string, key: keyof typeof opts) => {
    const input = h('input', {
      type: key === 'colour' ? 'color' : 'text',
      value: opts[key],
      oninput: (e: Event) => {
        opts[key] = (e.target as HTMLInputElement).value;
        if (key === 'colour') drawSymbol();
        if (key === 'seed') rebuild();
      },
    }) as HTMLInputElement;
    inputs[key] = input;
    return h('label', { class: 'field' }, label, input);
  };

  // Suggest a name drawn from the home realm's names in the chosen culture.
  const NAMINGS: [string, string][] = [
    ['the {word} Vigil', 'Watchers'],
    ['the Way of {word}', 'Wayfarers'],
    ['the {word} Circle', 'the Circled'],
    ['the Lamp of {word}', 'Lamplighters'],
    ['the Children of {word}', 'the Children'],
    ['the {word} Awakening', 'the Woken'],
    ['the Wellspring of {word}', 'Drinkers'],
    ['the {word} Fellowship', 'Fellows'],
  ];
  const suggest = () => {
    const rng = Rng.derive(Math.random().toString(36), "faith-name");
    const content = loadContent();
    const home = preview.regions.filter((r) => r.realmId === 'vael');
    const style = content.names[homeRealm().namingStyle];
    const word = culture === 'invented' || !style ? new NameGen(rng).word(style ?? content.names.vael) : rng.pick(home).name;
    const [pattern, members] = rng.pick(NAMINGS);
    opts.faithName = pattern.replace('{word}', word);
    opts.memberName = members;
    inputs.faithName!.value = opts.faithName;
    inputs.memberName!.value = opts.memberName;
  };

  root.replaceChildren(
    h(
      'div',
      { class: 'founding' },
      h('h1', { class: 'title' }, 'Epiphany'),
      lede,
      canContinue ? h('button', { class: 'primary', onclick: onContinue }, 'Continue the saved chronicle') : null,
      h('h2', {}, 'Found a faith'),
      h(
        'label',
        { class: 'field' },
        'Names of people and places',
        select(
          Object.entries(loadContent().cultures).map(([value, c]) => ({ value, label: c.label })),
          culture,
          (v) => {
            culture = v;
            rebuild();
          },
        ),
      ),
      text('Name of the faith', 'faithName'),
      text('Its members are called', 'memberName'),
      h('button', { class: 'secondary', type: 'button', onclick: suggest }, 'Suggest a name'),
      text('Faith colour', 'colour'),
      h(
        'div',
        { class: 'field symbol-field' },
        'Its symbol',
        h('div', { class: 'row' }, symbolPreview, select(SHAPES.map((x) => ({ value: x, label: SHAPE_LABEL[x] })), symbol.shape, (v) => ((symbol.shape = v as Shape), drawSymbol())), select(MARKS.map((x) => ({ value: x, label: MARK_LABEL[x] })), symbol.mark, (v) => ((symbol.mark = v as Mark), drawSymbol()))),
      ),
      text('World seed', 'seed'),
      h('button', { class: 'secondary', type: 'button', onclick: () => ((opts.seed = Math.random().toString(36).slice(2, 8)), (inputs.seed!.value = opts.seed), rebuild()) }, 'Roll a new world (new names and places)'),
      h(
        'label',
        { class: 'field' },
        'Victory path',
        select(
          [
            { value: 'endurance', label: 'Endurance: survive successions of leadership' },
            { value: 'dominance', label: 'Dominance: a majority in 60% of regions' },
            { value: 'patronage', label: 'Patronage: a ruler adopts the faith' },
            { value: 'influence', label: 'Influence: tenets enter the law of 3 realms' },
            { value: 'fidelity', label: 'Fidelity: 20% of the world, drift under 20%' },
            { value: 'capture', label: 'State capture: fill a court, crown a believer, hold the throne' },
          ],
          victory,
          (v) => (victory = v as VictoryPath),
        ),
      ),
      h(
        'label',
        { class: 'field' },
        'Length',
        lengthSelect,
      ),
      h('h2', {}, 'Doctrine'),
      h('div', { class: 'sliders' }, ...sliders),
      readout,
      h('button', { class: 'primary', onclick: () => onStart({ ...opts, seed: opts.seed || 'seed', doctrine: { ...doctrine }, victory, length, culture, symbol: { ...symbol } }) }, 'Begin the chronicle'),
    ),
  );
  updateNames();
  updateReadout();
  drawSymbol();
}
