import { symbolHidden, symbolSvg, type FaithSymbol } from '../engine/symbols';
// Tiny DOM helpers (UI only).

type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

/** A faith's symbol as a small inline SVG (veiled while the faith teaches in secret). */
export function symbolEl(f: { symbol?: FaithSymbol; colour: string; isPlayer?: boolean; doctrine: { secrecy: number } }, size = 18): HTMLElement {
  const el = document.createElement('span');
  el.className = 'sym';
  const secret = symbolHidden(f.doctrine.secrecy);
  if (f.symbol) el.innerHTML = symbolSvg(f.symbol, f.colour, size, secret && !f.isPlayer);
  if (secret) el.title = f.isPlayer ? 'Our symbol is kept from outsiders' : 'Their symbol is kept secret';
  else el.textContent = '◉';
  return el;
}

/** A small link that renames something (a faith, a realm, a town) and redraws. */
export function renamer(target: { name: string }, what: string, onChange: () => void): HTMLElement {
  return h('button', { class: 'link', title: `Rename ${target.name}`, onclick: () => {
    const n = window.prompt(`Rename ${what}`, target.name);
    if (n && n.trim()) {
      target.name = n.trim();
      onChange();
    }
  } }, 'rename');
}

export function h(tag: string, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Turn [[ref|Name]] tokens into tappable spans. */
export function richText(text: string, onRef: (ref: string) => void): DocumentFragment {
  const frag = document.createDocumentFragment();
  const re = /\[\[([^|\]]*)\|([^\]]*)\]\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    const ref = m[1];
    frag.append(h('span', { class: 'ref', role: 'link', tabindex: 0, onclick: () => onRef(ref) }, m[2]));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

export function select(options: { value: string; label: string }[], value: string, onChange: (v: string) => void): HTMLSelectElement {
  const el = h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value) }) as HTMLSelectElement;
  for (const o of options) el.append(h('option', { value: o.value }, o.label));
  el.value = value;
  return el;
}

/** Short text shows as is; long explanations fold away behind a one-line prompt. */
export function sub(text: string): HTMLElement {
  return text.length <= 70
    ? h('div', { class: 'sub' }, text)
    : h('details', { class: 'more' }, h('summary', {}, 'What does this do?'), h('div', { class: 'sub' }, text));
}
