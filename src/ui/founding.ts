// Founding screen: name the faith, set the doctrine, see who will listen.

import { loadContent } from '../engine/content';
import { listenReadout } from '../engine/personas';
import { AXES, type Axis, type CampaignLength, type Doctrine, type VictoryPath } from '../engine/state';
import { createGame, type NewGameOptions } from '../engine/world';
import { h, select } from './dom';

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
  let length: CampaignLength = 'campaign1';
  // A preview world to score appeal against (Vael only).
  let preview = createGame({ seed: opts.seed });
  const readout = h('div', { class: 'readout' });

  const updateReadout = () => {
    const faith = preview.faiths.find((f) => f.isPlayer)!;
    faith.doctrine = { ...doctrine };
    const vael = preview.nodes.filter((n) => preview.regions.find((r) => r.id === n.regionId)!.realmId === 'vael');
    const rows = listenReadout(preview, loadContent(), faith, vael).sort((a, b) => b.delta - a.delta);
    readout.replaceChildren(
      h('h3', {}, 'Who will listen in Vael'),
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

  const text = (label: string, key: keyof typeof opts) =>
    h(
      'label',
      { class: 'field' },
      label,
      h('input', {
        type: key === 'colour' ? 'color' : 'text',
        value: opts[key],
        oninput: (e: Event) => {
          opts[key] = (e.target as HTMLInputElement).value;
          if (key === 'seed') {
            preview = createGame({ seed: opts.seed || 'seed' });
            updateReadout();
          }
        },
      }),
    );

  root.replaceChildren(
    h(
      'div',
      { class: 'founding' },
      h('h1', { class: 'title' }, 'Epiphany'),
      h('p', { class: 'lede' }, 'In the Duchy of Vael, three bad harvests have emptied the granaries. In a flooded quarry in Hollin Reach, a disgraced priest keeps a Vigil. Found a faith; steer it across the generations.'),
      canContinue ? h('button', { class: 'primary', onclick: onContinue }, 'Continue the saved chronicle') : null,
      h('h2', {}, 'Found a faith'),
      text('Name of the faith', 'faithName'),
      text('Its members are called', 'memberName'),
      text('Faith colour', 'colour'),
      text('World seed', 'seed'),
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
          ],
          victory,
          (v) => (victory = v as VictoryPath),
        ),
      ),
      h(
        'label',
        { class: 'field' },
        'Length',
        select(
          [
            { value: 'campaign1', label: `Campaign 1: the Vael Basin (${camp.lengths.campaign1} years)` },
            { value: 'long', label: `The long chronicle (${camp.lengths.long} years)` },
          ],
          length,
          (v) => (length = v as CampaignLength),
        ),
      ),
      h('h2', {}, 'Doctrine'),
      h('div', { class: 'sliders' }, ...sliders),
      readout,
      h('button', { class: 'primary', onclick: () => onStart({ ...opts, seed: opts.seed || 'seed', doctrine: { ...doctrine }, victory, length }) }, 'Begin the chronicle'),
    ),
  );
  updateReadout();
}
