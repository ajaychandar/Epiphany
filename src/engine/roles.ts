// What each role does, which traits make someone good at it, and who in the faith suits which role.
import { STATS, type Character, type Role, type StatName } from './state';

export interface RoleInfo {
  label: string;
  /** One plain sentence: what this person does for the faith each year. */
  does: string;
  /** Stats that matter, most important first. */
  stats: StatName[];
  /** Hint on who should hold it and what it risks. */
  note: string;
}

export const ROLE_INFO: Record<Exclude<Role, 'founder'>, RoleInfo> = {
  preacher: { label: 'Preacher', does: 'Preaches openly in their town and the villages beside it, winning converts every year.', stats: ['cha'], note: 'Best from a charismatic, well-connected member. Preachers are seen: they add Heat each year and are the first the authorities notice.' },
  recruiter: { label: 'Recruiter', does: 'Quietly brings in people through personal ties in their own town. Slower than a preacher, but draws no attention.', stats: ['cha'], note: 'Good for a popular member under a hostile ruler.' },
  missionary: { label: 'Missionary', does: 'Opens new ground. Post them to a region where you have no followers; there they preach in their town and help you court its chiefs and stewards.', stats: ['cha', 'res'], note: 'Needs charm and staying power for a long, risky journey. A failed approach to a chief adds Heat. Recall them for free.' },
  organiser: { label: 'Organiser', does: 'Runs the faith\'s practical work: collects tithes and fees, keeps halls open, notices trouble inside the faith. More organisers means more income.', stats: ['int'], note: 'Give it to the clever and orderly, not the fiery.' },
  theologian: { label: 'Theologian', does: 'Guards and shapes the teaching: slows drift from the founding doctrine, and decides how doctrine changes are understood.', stats: ['int', 'dev'], note: 'Needs both mind and devotion. A theologian with a different view will pull the creed their way.' },
  healer: { label: 'Healer', does: 'Tends the sick and poor of their town: eases hunger and insecurity, so people stay and others come.', stats: ['emp'], note: 'Empathy decides it. Costs nothing and draws no suspicion.' },
  envoy: { label: 'Envoy', does: 'Send them with "Send an envoy to a ruler\'s court". They then work that court: each year they win the ruler\'s favour, the road to patronage, and build your grip on the court for state capture. Does not convert townsfolk.', stats: ['cun', 'cha'], note: 'Needs cunning and charm; the rich and high-born do better. Also the best hand for a strike on a rival.' },
  spymaster: { label: 'Spymaster', does: 'Watches for informers and saboteurs near them, gathering evidence against enemy agents.', stats: ['cun'], note: 'Needs cunning. Also watches your own people for disloyalty.' },
  crier: { label: 'Town crier / street preacher', does: 'Carries the word to people who cannot read: shouts the news and the teaching in the square, reads tracts aloud, and reaches the villages beside the town. The best carrier of tracts in a land where few read.', stats: ['cha'], note: 'Loud and likeable beats learned. Seen and heard: adds Heat, and a hostile ruler may silence them.' },
  patron: { label: 'Patron', does: 'A wealthy or high-born member who gives: brings in coin every year, more if rich, and opens doors among the elite.', stats: [], note: 'Role depends on class, not skill: only the elite and wealthy give much.' },
};

export const ROLE_ORDER = Object.keys(ROLE_INFO) as Exclude<Role, 'founder'>[];

/** 0..100: how well this person suits the role. */
export function roleFit(c: Character, role: Exclude<Role, 'founder'>): number {
  const info = ROLE_INFO[role];
  if (role === 'patron') return c.cls === 'elite' ? 90 : c.cls === 'wealthy' ? 65 : c.cls === 'middling' ? 25 : 8;
  const avg = info.stats.reduce((a, k) => a + c.stats[k], 0) / info.stats.length;
  let fit = ((avg - 4) / 14) * 100;
  if (role === 'healer' || role === 'recruiter') fit += c.stats.hea >= 10 ? 0 : -5;
  return Math.max(0, Math.min(100, Math.round(fit)));
}

export function fitWord(fit: number): string {
  return fit >= 70 ? 'excellent' : fit >= 50 ? 'good' : fit >= 30 ? 'fair' : 'poor';
}

/** The best open suggestion for this person, favouring roles nobody holds yet. */
export function suggestRole(c: Character, taken: Set<Role>): Exclude<Role, 'founder'> {
  const scored = ROLE_ORDER.map((r) => ({ r, v: roleFit(c, r) + (taken.has(r) ? -12 : 8) })).sort((a, b) => b.v - a.v);
  return scored[0].r;
}

export const STAT_KEYS = STATS;
